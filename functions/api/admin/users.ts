import { USER_AUTH_SELECT_COLUMNS, type AuthUserRow } from '../_lib/auth-helpers';
import { bootstrapDatabase, recordAdminAuditLog } from '../_lib/bootstrap';
import {
  generateProvisionalPassword,
  generateSecureToken,
  hashPassword,
  requireAuth,
  sha256Hex,
} from '../_lib/crypto';
import { resolvePublicAppOrigin } from '../_lib/totp';
import {
  requireStepUpTotp,
  revokeAllTrustedDevicesForUser,
} from '../_lib/trustedDevices';
import {
  errorJsonResponse,
  guardFounderImmutability,
  isAdminRole,
  isFounderRole,
  jsonResponse,
  normalizeUserRole,
  optionsResponse,
  parseActiveModulesToAddonMap,
  requireDatabase,
  safeHandler,
  type DbUserRole,
  type Env,
  type PagesFunction,
} from '../_lib/types';

const TEMP_PASSWORD_TTL_MS = 72 * 60 * 60 * 1000;
const RESET_TOKEN_TTL_MS = 30 * 60 * 1000;

interface AdminUserRow {
  id: string;
  tenant_id: string;
  name: string;
  email: string;
  role: DbUserRole;
  phone: string | null;
  company_name: string | null;
  company_type: string | null;
  city_state: string | null;
  must_change_password: number;
  temp_password_expires_at: string | null;
  temp_password_used: number;
  is_test: number;
  totp_enabled: number;
  active_modules_json: string;
  subscription_status: string;
  plan_name: string;
  token_version: number;
  created_at: string;
  updated_at: string;
}

const ADMIN_USER_SELECT = `
  id, tenant_id, name, email, role, phone, company_name, company_type, city_state,
  must_change_password, temp_password_expires_at, temp_password_used, is_test, totp_enabled,
  active_modules_json, subscription_status, plan_name, token_version, created_at, updated_at
`;

const ALLOWED_STATUSES = [
  'ATIVA',
  'TRIAL',
  'ATRASADA',
  'SUSPENSA',
  'PENDENTE_PRIMEIRO_ACESSO',
  'CANCELADA',
] as const;

export const onRequestOptions: PagesFunction<Env> = async ({ request, env }) =>
  optionsResponse(request, env);

async function resolveAdminActor(request: Request, env: Env) {
  const dbCheck = requireDatabase(env, request);
  if (!dbCheck.ok) return { ok: false as const, response: dbCheck.response };

  await bootstrapDatabase(dbCheck.db, env);

  const auth = await requireAuth(request, env);
  if (!auth.ok) {
    return {
      ok: false as const,
      response: errorJsonResponse(auth.error, auth.code, auth.status, request, env),
    };
  }

  const actor = await dbCheck.db
    .prepare(`SELECT ${USER_AUTH_SELECT_COLUMNS} FROM users WHERE id = ? LIMIT 1`)
    .bind(auth.claims.sub)
    .first<AuthUserRow>();

  if (!actor || !isAdminRole(actor.role, actor.email)) {
    return {
      ok: false as const,
      response: errorJsonResponse(
        'Acesso restrito a administradores da plataforma.',
        'ADMIN_ONLY',
        403,
        request,
        env
      ),
    };
  }

  const actorRole = normalizeUserRole(actor.role, actor.email);
  return { ok: true as const, db: dbCheck.db, actor, actorRole, claims: auth.claims };
}

function serializeAccount(row: AdminUserRow) {
  const role = normalizeUserRole(row.role, row.email);
  return {
    id: row.id,
    tenantId: row.tenant_id,
    name: row.name,
    email: row.email,
    role,
    phone: row.phone || '',
    companyName: row.company_name || '',
    companyType: row.company_type === 'PF' ? 'PF' : 'PJ',
    cityState: row.city_state || '',
    mustChangePassword: Boolean(row.must_change_password),
    tempPasswordExpiresAt: row.temp_password_expires_at || undefined,
    tempPasswordUsed: Boolean(row.temp_password_used),
    isTest: Boolean(row.is_test),
    totpEnabled: Boolean(row.totp_enabled),
    subscriptionStatus: row.subscription_status,
    planName: row.plan_name,
    enabledAddons: parseActiveModulesToAddonMap(
      row.active_modules_json,
      isAdminRole(row.role, row.email)
    ),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * GET /api/admin/users
 * Lists managed client accounts (and admin accounts when caller is `founder`),
 * along with transactional email delivery status.
 */
export const onRequestGet: PagesFunction<Env> = safeHandler(async ({ request, env }) => {
  const resolved = await resolveAdminActor(request, env);
  if (!resolved.ok) return resolved.response;

  const { db, actorRole } = resolved;
  const rows = await db
    .prepare(`SELECT ${ADMIN_USER_SELECT} FROM users ORDER BY created_at DESC`)
    .all<AdminUserRow>();

  const emailQueueRes = await db
    .prepare(
      `SELECT id, recipient_email, email_type, status, detail, created_at
       FROM email_delivery_queue
       ORDER BY created_at DESC
       LIMIT 10`
    )
    .all<{
      id: string;
      recipient_email: string;
      email_type: string;
      status: string;
      detail: string;
      created_at: string;
    }>();

  const pendingRow = await db
    .prepare(
      `SELECT COUNT(*) AS cnt FROM email_delivery_queue WHERE status IN ('PENDING_CONFIG', 'FAILED')`
    )
    .first<{ cnt: number }>();

  const all = (rows.results || []).map(serializeAccount);
  const visible =
    actorRole === 'founder' ? all : all.filter((account) => account.role === 'client');

  return jsonResponse(
    {
      ok: true,
      users: visible,
      emailDeliveryStatus: {
        emailConfigured: Boolean(typeof env?.EMAIL_API_KEY === 'string' && env.EMAIL_API_KEY.trim()),
        pendingCount: Number(pendingRow?.cnt ?? 0),
        recentEvents: (emailQueueRes.results || []).map((ev) => ({
          id: ev.id,
          recipientEmail: ev.recipient_email,
          emailType: ev.email_type,
          status: ev.status,
          detail: ev.detail,
          createdAt: ev.created_at,
        })),
      },
    },
    200,
    request,
    env
  );
});

/**
 * POST /api/admin/users
 * Provisions a new `client` account with a unique `tenant_id`, 72h single-use temp password,
 * mandatory 2FA onboarding, and optional `isTest` flag.
 * Only `founder` can create a `master_admin` account.
 */
export const onRequestPost: PagesFunction<Env> = safeHandler(async ({ request, env }) => {
  const resolved = await resolveAdminActor(request, env);
  if (!resolved.ok) return resolved.response;

  const { db, actor, actorRole, claims } = resolved;

  let body: {
    name?: unknown;
    email?: unknown;
    phone?: unknown;
    companyName?: unknown;
    companyType?: unknown;
    cityState?: unknown;
    planName?: unknown;
    planModules?: unknown;
    role?: unknown;
    isTest?: unknown;
    totpCode?: unknown;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return errorJsonResponse('Corpo JSON inválido.', 'INVALID_JSON', 400, request, env);
  }

  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const phone = typeof body.phone === 'string' ? body.phone.trim().slice(0, 32) : null;
  const companyName =
    typeof body.companyName === 'string' && body.companyName.trim()
      ? body.companyName.trim().slice(0, 120)
      : null;
  const companyType = body.companyType === 'PF' ? 'PF' : 'PJ';
  const cityState =
    typeof body.cityState === 'string' && body.cityState.trim()
      ? body.cityState.trim().slice(0, 80)
      : null;
  const isTest = body.isTest === true ? 1 : 0;

  const requestedRole = typeof body.role === 'string' ? body.role.trim().toLowerCase() : 'client';
  if (requestedRole === 'founder') {
    return errorJsonResponse(
      'Não é permitido criar novas contas com cargo founder.',
      'FOUNDER_ROLE_LOCKED',
      403,
      request,
      env
    );
  }
  if (requestedRole === 'master_admin' && actorRole !== 'founder') {
    return errorJsonResponse(
      'Apenas o Fundador pode criar contas de Admin Mestre (master_admin).',
      'ONLY_FOUNDER_CAN_CREATE_MASTER_ADMIN',
      403,
      request,
      env
    );
  }
  if (isTest === 1 && Number(actor.is_test) === 1 && actorRole !== 'founder') {
    return errorJsonResponse(
      'Usuários teste administradores não podem criar outras contas de teste.',
      'TEST_ADMIN_FORBIDDEN',
      403,
      request,
      env
    );
  }
  const targetRole: 'client' | 'master_admin' =
    requestedRole === 'master_admin' ? 'master_admin' : 'client';

  if (targetRole === 'master_admin' || isTest === 1) {
    const stepUp = await requireStepUpTotp(db, env, claims, actor, body.totpCode, {
      actionLabel: targetRole === 'master_admin' ? 'criar Admin Mestre' : 'criar usuário teste',
    });
    if (!stepUp.ok) {
      return errorJsonResponse(stepUp.error, stepUp.code, stepUp.status, request, env);
    }
  }

  if (name.length < 2 || name.length > 120) {
    return errorJsonResponse('Nome inválido.', 'INVALID_NAME', 400, request, env);
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    return errorJsonResponse('E-mail inválido.', 'INVALID_EMAIL', 400, request, env);
  }

  const existing = await db
    .prepare('SELECT id FROM users WHERE email = ? LIMIT 1')
    .bind(email)
    .first<{ id: string }>();

  if (existing) {
    return errorJsonResponse(
      'Já existe uma conta cadastrada com este e-mail.',
      'USER_ALREADY_EXISTS',
      409,
      request,
      env
    );
  }

  const userId = generateSecureToken('usr', 9);
  const tenantId = generateSecureToken('tenant', 9);
  const provisionalPassword = generateProvisionalPassword();
  const passwordHash = await hashPassword(provisionalPassword);
  const tempExpiresAt = new Date(Date.now() + TEMP_PASSWORD_TTL_MS).toISOString();
  const activeModules = parseActiveModulesToAddonMap(
    body.planModules,
    targetRole === 'master_admin'
  );
  const planName =
    typeof body.planName === 'string' && body.planName.trim()
      ? body.planName.trim().slice(0, 100)
      : targetRole === 'master_admin'
      ? 'Admin Mestre BuffeTech'
      : 'Plano Aceleração BuffeTech';

  await db
    .prepare(
      `INSERT INTO users (
         id, tenant_id, name, email, password_hash, role, phone,
         company_name, company_type, city_state,
         must_change_password, temp_password_expires_at, temp_password_used, is_test, totp_enabled,
         active_modules_json, subscription_status, plan_name, token_version
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, 0, ?, 0, ?, 'PENDENTE_PRIMEIRO_ACESSO', ?, 1)`
    )
    .bind(
      userId,
      tenantId,
      name,
      email,
      passwordHash,
      targetRole,
      phone,
      companyName,
      companyType,
      cityState,
      tempExpiresAt,
      isTest,
      JSON.stringify(activeModules),
      planName
    )
    .run();

  await recordAdminAuditLog(db, {
    actorUserId: actor.id,
    actorEmail: actor.email,
    actorRole,
    action: targetRole === 'master_admin' ? 'CREATE_MASTER_ADMIN' : 'CREATE_CLIENT',
    targetUserId: userId,
    targetEmail: email,
    detail: `Conta ${targetRole}${isTest ? ' (conta de teste individual)' : ''} provisionada com senha temporária de 72h e tenant (${tenantId}).`,
  });

  const created = await db
    .prepare(`SELECT ${ADMIN_USER_SELECT} FROM users WHERE id = ? LIMIT 1`)
    .bind(userId)
    .first<AdminUserRow>();

  return jsonResponse(
    {
      ok: true,
      user: created ? serializeAccount(created) : null,
      provisionalPassword,
      tempPasswordExpiresAt: tempExpiresAt,
    },
    201,
    request,
    env
  );
});

/**
 * PATCH /api/admin/users
 * Updates client modules/status OR executes admin security actions:
 *  - RESET_2FA
 *  - REGENERATE_TEMP_PASSWORD
 *  - GENERATE_RESET_LINK
 * Double-locks `founder` immutability (HTTP 403) and blocks `master_admin` from editing other admins.
 */
export const onRequestPatch: PagesFunction<Env> = safeHandler(async ({ request, env }) => {
  const resolved = await resolveAdminActor(request, env);
  if (!resolved.ok) return resolved.response;

  const { db, actor, actorRole, claims } = resolved;

  let body: {
    userId?: unknown;
    subscriptionStatus?: unknown;
    enabledAddons?: unknown;
    role?: unknown;
    name?: unknown;
    securityAction?: unknown;
    isTest?: unknown;
    testExpiresAt?: unknown;
    totpCode?: unknown;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return errorJsonResponse('Corpo JSON inválido.', 'INVALID_JSON', 400, request, env);
  }

  const userId = typeof body.userId === 'string' ? body.userId.trim() : '';
  if (!userId) {
    return errorJsonResponse('userId obrigatório.', 'MISSING_USER_ID', 400, request, env);
  }

  // Test admins can NEVER remove their own test flag, extend their own expiration, or edit themselves via admin routes
  if (
    Number(actor.is_test) === 1 &&
    actorRole !== 'founder' &&
    (userId === actor.id || body.isTest !== undefined || body.testExpiresAt !== undefined)
  ) {
    return errorJsonResponse(
      'Usuários teste administradores não podem alterar seus próprios limites, marcação de teste ou validade.',
      'TEST_ADMIN_SELF_MODIFICATION_FORBIDDEN',
      403,
      request,
      env
    );
  }

  const target = await db
    .prepare(`SELECT ${ADMIN_USER_SELECT} FROM users WHERE id = ? LIMIT 1`)
    .bind(userId)
    .first<AdminUserRow>();

  if (!target) {
    return errorJsonResponse('Conta não encontrada.', 'USER_NOT_FOUND', 404, request, env);
  }

  // Garantia do Criador: ANY attempt to modify/suspend/demote/reset credentials of a founder returns HTTP 403
  const founderBlocked = guardFounderImmutability(target, request, env);
  if (founderBlocked) return founderBlocked;

  const targetRole = normalizeUserRole(target.role, target.email);
  if ((targetRole === 'master_admin' || Number(target.is_test) === 1) && actorRole !== 'founder') {
    if (targetRole === 'master_admin' || Number(actor.is_test) === 1) {
      return errorJsonResponse(
        'Apenas o Fundador pode editar, suspender ou redefinir credenciais de Admin Mestre ou usuário teste.',
        'ONLY_FOUNDER_CAN_MANAGE_MASTERS',
        403,
        request,
        env
      );
    }
  }

  const securityAction =
    typeof body.securityAction === 'string' ? body.securityAction.trim().toUpperCase() : '';

  if (securityAction === 'RESET_2FA' || securityAction === 'REGENERATE_TEMP_PASSWORD') {
    const stepUp = await requireStepUpTotp(db, env, claims, actor, body.totpCode, {
      actionLabel: securityAction === 'RESET_2FA' ? 'resetar 2FA de outro usuário' : 'gerar senha temporária',
    });
    if (!stepUp.ok) {
      return errorJsonResponse(stepUp.error, stepUp.code, stepUp.status, request, env);
    }
  }

  if (securityAction === 'RESET_2FA') {
    const provisionalPassword = generateProvisionalPassword();
    const passwordHash = await hashPassword(provisionalPassword);
    const tempExpiresAt = new Date(Date.now() + TEMP_PASSWORD_TTL_MS).toISOString();
    const nextTokenVersion = Number(target.token_version ?? 1) + 1;
    const nowIso = new Date().toISOString();

    await db.batch([
      db
        .prepare(
          `UPDATE users
           SET password_hash = ?,
               must_change_password = 1,
               temp_password_expires_at = ?,
               temp_password_used = 0,
               totp_secret_enc = NULL,
               totp_pending_enc = NULL,
               totp_enabled = 0,
               totp_activated_at = NULL,
               totp_last_step = NULL,
               failed_login_attempts = 0,
               login_locked_until = NULL,
               subscription_status = CASE
                 WHEN subscription_status IN ('SUSPENSA', 'CANCELADA') THEN subscription_status
                 ELSE 'PENDENTE_PRIMEIRO_ACESSO'
               END,
               token_version = ?,
               updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
           WHERE id = ?`
        )
        .bind(passwordHash, tempExpiresAt, nextTokenVersion, target.id),
      db.prepare(`DELETE FROM recovery_codes WHERE user_id = ?`).bind(target.id),
      db
        .prepare(
          `UPDATE totp_challenges SET consumed_at = ? WHERE user_id = ? AND consumed_at IS NULL`
        )
        .bind(nowIso, target.id),
      db
        .prepare(
          `UPDATE password_reset_tokens SET used_at = ? WHERE user_id = ? AND used_at IS NULL`
        )
        .bind(nowIso, target.id),
    ]);

    await revokeAllTrustedDevicesForUser(db, target.id, 'reset de 2FA por administrador.', {
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole,
      targetEmail: target.email,
    });

    await recordAdminAuditLog(db, {
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole,
      action: 'ADMIN_RESET_2FA',
      targetUserId: target.id,
      targetEmail: target.email,
      detail: `2FA (Google Authenticator) resetado com obrigação de novo primeiro acesso completo (senha temporária 72h + troca obrigatória de senha + nova ativação 2FA). Sessões revogadas (v${nextTokenVersion}).`,
    });

    const updated = await db
      .prepare(`SELECT ${ADMIN_USER_SELECT} FROM users WHERE id = ? LIMIT 1`)
      .bind(target.id)
      .first<AdminUserRow>();

    return jsonResponse(
      {
        ok: true,
        securityAction,
        provisionalPassword,
        tempPasswordExpiresAt: tempExpiresAt,
        user: updated ? serializeAccount(updated) : null,
      },
      200,
      request,
      env
    );
  }

  if (securityAction === 'REGENERATE_TEMP_PASSWORD') {
    const provisionalPassword = generateProvisionalPassword();
    const passwordHash = await hashPassword(provisionalPassword);
    const tempExpiresAt = new Date(Date.now() + TEMP_PASSWORD_TTL_MS).toISOString();
    const nextTokenVersion = Number(target.token_version ?? 1) + 1;

    await db
      .prepare(
        `UPDATE users
         SET password_hash = ?,
             must_change_password = 1,
             temp_password_expires_at = ?,
             temp_password_used = 0,
             failed_login_attempts = 0,
             login_locked_until = NULL,
             token_version = ?,
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ?`
      )
      .bind(passwordHash, tempExpiresAt, nextTokenVersion, target.id)
      .run();

    await revokeAllTrustedDevicesForUser(db, target.id, 'nova senha temporária gerada por administrador.', {
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole,
      targetEmail: target.email,
    });

    await recordAdminAuditLog(db, {
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole,
      action: 'REGENERATE_TEMP_PASSWORD',
      targetUserId: target.id,
      targetEmail: target.email,
      detail: `Nova senha temporária (validade 72h) gerada; senha anterior invalidada e sessões revogadas (v${nextTokenVersion}).`,
    });

    const updated = await db
      .prepare(`SELECT ${ADMIN_USER_SELECT} FROM users WHERE id = ? LIMIT 1`)
      .bind(target.id)
      .first<AdminUserRow>();

    return jsonResponse(
      {
        ok: true,
        securityAction,
        provisionalPassword,
        tempPasswordExpiresAt: tempExpiresAt,
        user: updated ? serializeAccount(updated) : null,
      },
      200,
      request,
      env
    );
  }

  if (securityAction === 'GENERATE_RESET_LINK') {
    const rawResetToken = generateSecureToken('rst', 24);
    const tokenHash = await sha256Hex(rawResetToken);
    const expiresAt = new Date(Date.now() + RESET_TOKEN_TTL_MS).toISOString();

    await db
      .prepare(
        `INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at, created_by_admin_id)
         VALUES (?, ?, ?, ?, ?)`
      )
      .bind(generateSecureToken('prt', 9), target.id, tokenHash, expiresAt, actor.id)
      .run();

    const origin = resolvePublicAppOrigin(request, env);
    const resetUrl = `${origin}/redefinir-senha?token=${encodeURIComponent(rawResetToken)}`;

    await recordAdminAuditLog(db, {
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole,
      action: 'ADMIN_GENERATED_RESET_LINK',
      targetUserId: target.id,
      targetEmail: target.email,
      detail: 'Link manual de redefinição de senha (30 min, uso único) emitido para o usuário.',
    });

    return jsonResponse(
      {
        ok: true,
        securityAction,
        resetUrl,
        expiresAt,
      },
      200,
      request,
      env
    );
  }

  if (typeof body.role === 'string') {
    if (actorRole !== 'founder') {
      return errorJsonResponse(
        'Apenas o Fundador pode alterar cargos de usuários.',
        'ONLY_FOUNDER_CAN_CHANGE_ROLES',
        403,
        request,
        env
      );
    }
    if (body.role.trim().toLowerCase() === 'founder') {
      return errorJsonResponse(
        'O cargo founder é exclusivo do criador da plataforma.',
        'FOUNDER_ROLE_LOCKED',
        403,
        request,
        env
      );
    }
  }

  const nextStatus =
    typeof body.subscriptionStatus === 'string' &&
    ALLOWED_STATUSES.includes(body.subscriptionStatus as (typeof ALLOWED_STATUSES)[number])
      ? body.subscriptionStatus
      : target.subscription_status;

  const nextModules =
    body.enabledAddons && typeof body.enabledAddons === 'object'
      ? parseActiveModulesToAddonMap(body.enabledAddons, targetRole === 'master_admin')
      : parseActiveModulesToAddonMap(target.active_modules_json, targetRole === 'master_admin');

  const nextName =
    typeof body.name === 'string' && body.name.trim().length >= 2
      ? body.name.trim().slice(0, 120)
      : target.name;

  const nextRole: 'client' | 'master_admin' =
    actorRole === 'founder' && typeof body.role === 'string'
      ? body.role.trim().toLowerCase() === 'master_admin'
        ? 'master_admin'
        : 'client'
      : targetRole === 'master_admin'
      ? 'master_admin'
      : 'client';

  const isPrivilegedAccountChange =
    targetRole === 'master_admin' ||
    nextRole === 'master_admin' ||
    Number(target.is_test) === 1;
  const isSensitiveAccountMutation =
    isPrivilegedAccountChange &&
    (nextStatus !== target.subscription_status || nextRole !== targetRole);

  if (isSensitiveAccountMutation) {
    const stepUp = await requireStepUpTotp(db, env, claims, actor, body.totpCode, {
      actionLabel: 'alterar status ou cargo de administrador/usuário teste',
    });
    if (!stepUp.ok) {
      return errorJsonResponse(stepUp.error, stepUp.code, stepUp.status, request, env);
    }
  }

  const shouldRevokeSessions =
    nextStatus === 'SUSPENSA' || nextStatus === 'CANCELADA' || nextRole !== targetRole;

  await db
    .prepare(
      `UPDATE users
       SET name = ?,
           role = ?,
           subscription_status = ?,
           active_modules_json = ?,
           token_version = CASE WHEN ? = 1 THEN COALESCE(token_version, 1) + 1 ELSE COALESCE(token_version, 1) END,
           updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE id = ?`
    )
    .bind(
      nextName,
      nextRole,
      nextStatus,
      JSON.stringify(nextModules),
      shouldRevokeSessions ? 1 : 0,
      target.id
    )
    .run();

  if (nextStatus === 'SUSPENSA' || nextStatus === 'CANCELADA') {
    await revokeAllTrustedDevicesForUser(
      db,
      target.id,
      `conta alterada para ${nextStatus} por administrador.`,
      {
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole,
        targetEmail: target.email,
      }
    );
  }

  await recordAdminAuditLog(db, {
    actorUserId: actor.id,
    actorEmail: actor.email,
    actorRole,
    action: nextStatus !== target.subscription_status ? 'UPDATE_USER_STATUS' : 'UPDATE_USER_MODULES',
    targetUserId: target.id,
    targetEmail: target.email,
    detail: `Status: ${nextStatus} · Cargo: ${nextRole}`,
  });

  const updated = await db
    .prepare(`SELECT ${ADMIN_USER_SELECT} FROM users WHERE id = ? LIMIT 1`)
    .bind(target.id)
    .first<AdminUserRow>();

  return jsonResponse(
    { ok: true, user: updated ? serializeAccount(updated) : null },
    200,
    request,
    env
  );
});

/**
 * DELETE /api/admin/users?userId=...
 * Deletes a non-founder user account.
 * Double-locks `founder` immutability (HTTP 403) and blocks `master_admin` from deleting other admins.
 */
export const onRequestDelete: PagesFunction<Env> = safeHandler(async ({ request, env }) => {
  const resolved = await resolveAdminActor(request, env);
  if (!resolved.ok) return resolved.response;

  const { db, actor, actorRole, claims } = resolved;

  const url = new URL(request.url);
  let userId = url.searchParams.get('userId')?.trim() || '';
  let totpCode: unknown;
  try {
    const raw = await request.text();
    if (raw.trim()) {
      const body = JSON.parse(raw) as { userId?: unknown; totpCode?: unknown };
      if (!userId && typeof body.userId === 'string') {
        userId = body.userId.trim();
      }
      totpCode = body.totpCode;
    }
  } catch {
    // ignore empty/non-json delete body
  }

  if (!userId) {
    return errorJsonResponse('userId obrigatório.', 'MISSING_USER_ID', 400, request, env);
  }

  const target = await db
    .prepare(`SELECT id, email, role, is_test FROM users WHERE id = ? LIMIT 1`)
    .bind(userId)
    .first<{ id: string; email: string; role: DbUserRole; is_test: number }>();

  if (!target) {
    return errorJsonResponse('Conta não encontrada.', 'USER_NOT_FOUND', 404, request, env);
  }

  // Garantia do Criador: never allow deleting a founder account
  const founderBlocked = guardFounderImmutability(target, request, env);
  if (founderBlocked) return founderBlocked;

  if (target.id === actor.id) {
    return errorJsonResponse(
      'Não é permitido excluir a própria conta administrativa.',
      'CANNOT_DELETE_SELF',
      403,
      request,
      env
    );
  }

  const targetRole = normalizeUserRole(target.role, target.email);
  if (
    (targetRole === 'master_admin' || (Number(target.is_test) === 1 && Number(actor.is_test) === 1)) &&
    !isFounderRole(actor.role, actor.email)
  ) {
    return errorJsonResponse(
      'Apenas o Fundador pode excluir contas de Admin Mestre ou usuários teste.',
      'ONLY_FOUNDER_CAN_MANAGE_MASTERS',
      403,
      request,
      env
    );
  }

  if (targetRole === 'master_admin' || Number(target.is_test) === 1) {
    const stepUp = await requireStepUpTotp(db, env, claims, actor, totpCode, {
      actionLabel: targetRole === 'master_admin' ? 'excluir Admin Mestre' : 'excluir usuário teste',
    });
    if (!stepUp.ok) {
      return errorJsonResponse(stepUp.error, stepUp.code, stepUp.status, request, env);
    }
  }

  await db.prepare(`DELETE FROM users WHERE id = ?`).bind(target.id).run();

  await recordAdminAuditLog(db, {
    actorUserId: actor.id,
    actorEmail: actor.email,
    actorRole,
    action: 'DELETE_USER',
    targetUserId: target.id,
    targetEmail: target.email,
    detail: `Conta (${targetRole}) removida permanentemente.`,
  });

  return jsonResponse({ ok: true, deleted: true, userId: target.id }, 200, request, env);
});
