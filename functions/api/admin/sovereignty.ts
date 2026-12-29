import { USER_AUTH_SELECT_COLUMNS, type AuthUserRow } from '../_lib/auth-helpers';
import { bootstrapDatabase, recordAdminAuditLog } from '../_lib/bootstrap';
import {
  generateProvisionalPassword,
  generateSecureToken,
  hashPassword,
  requireAuth,
  sha256Hex,
} from '../_lib/crypto';
import { buildAdminConfigDiagnostics } from '../_lib/diagnostics';
import { resolvePublicAppOrigin } from '../_lib/totp';
import {
  requireStepUpTotp,
  revokeAllTrustedDevicesForUser,
} from '../_lib/trustedDevices';
import {
  errorJsonResponse,
  guardFounderImmutability,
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

interface AccountRow {
  id: string;
  tenant_id: string;
  name: string;
  email: string;
  role: DbUserRole;
  phone: string | null;
  company_name: string | null;
  must_change_password: number;
  temp_password_expires_at: string | null;
  is_test: number;
  test_expires_at: string | null;
  last_login_at: string | null;
  totp_enabled: number;
  active_modules_json: string;
  subscription_status: string;
  plan_name: string;
  token_version: number;
  created_at: string;
  updated_at: string;
}

interface AuditLogRow {
  id: string;
  actor_user_id: string;
  actor_email: string;
  actor_role: string;
  action: string;
  target_user_id: string | null;
  target_email: string | null;
  detail: string;
  created_at: string;
}

export const onRequestOptions: PagesFunction<Env> = async ({ request, env }) =>
  optionsResponse(request, env);

async function requireFounderActor(request: Request, env: Env) {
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

  // Verify live D1 founder status (never rely solely on JWT claims)
  const actor = await dbCheck.db
    .prepare(`SELECT ${USER_AUTH_SELECT_COLUMNS} FROM users WHERE id = ? LIMIT 1`)
    .bind(auth.claims.sub)
    .first<AuthUserRow>();

  const jwtRole = normalizeUserRole(auth.claims.role, auth.claims.email);
  if (jwtRole !== 'founder' || !actor || !isFounderRole(actor.role, actor.email)) {
    const actorRole = actor
      ? normalizeUserRole(actor.role, actor.email)
      : jwtRole;
    await recordAdminAuditLog(dbCheck.db, {
      actorUserId: actor?.id || auth.claims.sub,
      actorEmail: actor?.email || auth.claims.email,
      actorRole,
      action: 'SOVEREIGNTY_ACCESS_DENIED',
      targetUserId: actor?.id || auth.claims.sub,
      targetEmail: actor?.email || auth.claims.email,
      detail: `Acesso bloqueado (HTTP 403) a /api/admin/sovereignty (${request.method}) para perfil ${actorRole}.`,
    });
    return {
      ok: false as const,
      response: errorJsonResponse(
        'Acesso restrito ao Fundador da plataforma.',
        'FOUNDER_ONLY',
        403,
        request,
        env
      ),
    };
  }

  return { ok: true as const, db: dbCheck.db, founder: actor, claims: auth.claims };
}

function serializeAccount(row: AccountRow) {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    name: row.name,
    email: row.email,
    role: normalizeUserRole(row.role, row.email),
    phone: row.phone || '',
    companyName: row.company_name || '',
    mustChangePassword: Boolean(row.must_change_password),
    tempPasswordExpiresAt: row.temp_password_expires_at || undefined,
    isTest: Boolean(row.is_test),
    testExpiresAt: row.test_expires_at || undefined,
    lastLoginAt: row.last_login_at || undefined,
    totpEnabled: Boolean(row.totp_enabled),
    subscriptionStatus: row.subscription_status,
    planName: row.plan_name,
    tokenVersion: Number(row.token_version ?? 1),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * GET /api/admin/sovereignty
 * Strictly restricted to `role === 'founder'`.
 */
export const onRequestGet: PagesFunction<Env> = safeHandler(async ({ request, env }) => {
  const check = await requireFounderActor(request, env);
  if (!check.ok) return check.response;

  const { db, founder } = check;

  const accountsRes = await db
    .prepare(
      `SELECT id, tenant_id, name, email, role, phone, company_name, must_change_password,
              temp_password_expires_at, is_test, test_expires_at, last_login_at, totp_enabled,
              active_modules_json, subscription_status, plan_name, token_version, created_at, updated_at
       FROM users
       ORDER BY created_at DESC`
    )
    .all<AccountRow>();

  const logsRes = await db
    .prepare(
      `SELECT id, actor_user_id, actor_email, actor_role, action,
              target_user_id, target_email, detail, created_at
       FROM admin_audit_logs
       ORDER BY created_at DESC
       LIMIT 100`
    )
    .all<AuditLogRow>();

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

  const serialized = (accountsRes.results || []).map(serializeAccount);
  const masterAdmins = serialized.filter((a) => a.role === 'master_admin');
  const allAccounts = serialized.filter((a) => a.role !== 'founder');

  const configDiagnostics = await buildAdminConfigDiagnostics(db, env);

  return jsonResponse(
    {
      ok: true,
      founder: {
        id: founder.id,
        tenantId: founder.tenant_id,
        name: founder.name,
        email: founder.email,
        role: 'founder' as const,
        createdAt: founder.created_at,
      },
      masterAdmins,
      allAccounts,
      auditLogs: (logsRes.results || []).map((log) => ({
        id: log.id,
        actorUserId: log.actor_user_id,
        actorEmail: log.actor_email,
        actorRole: log.actor_role,
        action: log.action,
        targetUserId: log.target_user_id,
        targetEmail: log.target_email,
        detail: log.detail,
        createdAt: log.created_at,
      })),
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
      configDiagnostics,
    },
    200,
    request,
    env
  );
});

/**
 * POST /api/admin/sovereignty
 * Strictly restricted to `role === 'founder'`.
 */
export const onRequestPost: PagesFunction<Env> = safeHandler(async ({ request, env }) => {
  const check = await requireFounderActor(request, env);
  if (!check.ok) return check.response;

  const { db, founder, claims } = check;

  let body: {
    action?: unknown;
    name?: unknown;
    email?: unknown;
    phone?: unknown;
    targetUserId?: unknown;
    isTest?: unknown;
    confirmed?: unknown;
    totpCode?: unknown;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return errorJsonResponse('Corpo JSON inválido.', 'INVALID_JSON', 400, request, env);
  }

  const action = typeof body.action === 'string' ? body.action.trim().toUpperCase() : '';
  const providedTotp =
    typeof body.totpCode === 'string' ? body.totpCode.replace(/\s+/g, '') : '';

  // Actions that ALWAYS require both reinforced confirmation + fresh Founder 6-digit TOTP (even within 10m window)
  const strictConfirmedActions = new Set([
    'CREATE_MASTER_ADMIN',
    'DELETE_MASTER_ADMIN',
    'REGENERATE_TEMP_PASSWORD',
  ]);
  // Standard step-up actions (require fresh TOTP on trusted-device sessions or after 10m)
  const standardStepUpActions = new Set([
    'TOGGLE_MASTER_STATUS',
    'EMERGENCY_LOCK',
    'EMERGENCY_RECOVER',
    'RESET_2FA',
  ]);

  if (standardStepUpActions.has(action)) {
    const stepUp = await requireStepUpTotp(db, env, claims, founder, body.totpCode, {
      actionLabel: action,
    });
    if (!stepUp.ok) {
      return errorJsonResponse(stepUp.error, stepUp.code, stepUp.status, request, env);
    }
  }

  if (action === 'CREATE_MASTER_ADMIN') {
    if (!providedTotp) {
      return errorJsonResponse(
        'Informe o código atual de 6 dígitos do Google Authenticator do Fundador para criar um novo master_admin.',
        'TOTP_STEP_UP_REQUIRED',
        403,
        request,
        env
      );
    }
    if (body.confirmed !== true) {
      return errorJsonResponse(
        'Confirme explicitamente a criação do novo master_admin completo.',
        'CONFIRMATION_REQUIRED',
        400,
        request,
        env
      );
    }

    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const phone = typeof body.phone === 'string' ? body.phone.trim().slice(0, 32) : null;
    // Real full master_admin accounts created via Sovereignty NEVER carry test flags or expiration
    const isTest = 0;

    if (name.length < 2 || name.length > 120) {
      return errorJsonResponse('Nome do Admin Mestre inválido.', 'INVALID_NAME', 400, request, env);
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
      return errorJsonResponse('E-mail do Admin Mestre inválido.', 'INVALID_EMAIL', 400, request, env);
    }

    const existing = await db
      .prepare(`SELECT id FROM users WHERE LOWER(TRIM(email)) = ? LIMIT 1`)
      .bind(email)
      .first<{ id: string }>();

    if (existing) {
      return errorJsonResponse(
        'Já existe uma conta cadastrada com este e-mail. Nenhum dado foi sobrescrito.',
        'USER_ALREADY_EXISTS',
        409,
        request,
        env
      );
    }

    const stepUp = await requireStepUpTotp(db, env, claims, founder, providedTotp, {
      alwaysRequireCode: true,
      actionLabel: 'criar master_admin completo',
    });
    if (!stepUp.ok) {
      return errorJsonResponse(stepUp.error, stepUp.code, stepUp.status, request, env);
    }

    const userId = generateSecureToken('adm', 9);
    const tenantId = generateSecureToken('tenant', 9);
    const provisionalPassword = generateProvisionalPassword();
    const passwordHash = await hashPassword(provisionalPassword);
    const tempExpiresAt = new Date(Date.now() + TEMP_PASSWORD_TTL_MS).toISOString();
    const fullModules = parseActiveModulesToAddonMap(null, true);

    await db
      .prepare(
        `INSERT INTO users (
           id, tenant_id, name, email, password_hash, role, phone,
           must_change_password, temp_password_expires_at, temp_password_used,
           is_test, test_expires_at, totp_enabled,
           active_modules_json, subscription_status, plan_name, token_version
         ) VALUES (?, ?, ?, ?, ?, 'master_admin', ?, 1, ?, 0, 0, NULL, 0, ?, 'PENDENTE_PRIMEIRO_ACESSO', 'Admin Mestre BuffeTech', 1)`
      )
      .bind(
        userId,
        tenantId,
        name,
        email,
        passwordHash,
        phone,
        tempExpiresAt,
        JSON.stringify(fullModules)
      )
      .run();

    await recordAdminAuditLog(db, {
      actorUserId: founder.id,
      actorEmail: founder.email,
      actorRole: 'founder',
      action: 'CREATE_MASTER_ADMIN',
      targetUserId: userId,
      targetEmail: email,
      detail: `Novo Admin Mestre completo (${name}) criado pelo Fundador com senha temporária de 72h e tenant ${tenantId}.`,
    });

    return jsonResponse(
      {
        ok: true,
        action,
        userId,
        tenantId,
        name,
        email,
        role: 'master_admin',
        isTest: Boolean(isTest),
        testExpiresAt: null,
        provisionalPassword,
        tempPasswordExpiresAt: tempExpiresAt,
      },
      201,
      request,
      env
    );
  }

  const targetUserId = typeof body.targetUserId === 'string' ? body.targetUserId.trim() : '';
  if (!targetUserId) {
    return errorJsonResponse('targetUserId obrigatório.', 'MISSING_TARGET_USER_ID', 400, request, env);
  }

  const target = await db
    .prepare(
      `SELECT id, tenant_id, name, email, role, subscription_status, token_version,
              must_change_password, totp_enabled, totp_secret_enc
       FROM users WHERE id = ? LIMIT 1`
    )
    .bind(targetUserId)
    .first<{
      id: string;
      tenant_id: string;
      name: string;
      email: string;
      role: DbUserRole;
      subscription_status: string;
      token_version: number;
      must_change_password: number;
      totp_enabled: number;
      totp_secret_enc: string | null;
    }>();

  if (!target) {
    return errorJsonResponse('Conta alvo não encontrada.', 'USER_NOT_FOUND', 404, request, env);
  }

  // Garantia do Criador: even sovereignty mutations cannot lock/delete/alter a founder account
  const founderBlocked = guardFounderImmutability(target, request, env);
  if (founderBlocked) return founderBlocked;

  if (strictConfirmedActions.has(action)) {
    if (!providedTotp) {
      return errorJsonResponse(
        'Informe o código atual de 6 dígitos do Google Authenticator do Fundador para confirmar esta ação.',
        'TOTP_STEP_UP_REQUIRED',
        403,
        request,
        env
      );
    }
    if (body.confirmed !== true) {
      return errorJsonResponse(
        'Confirme explicitamente esta ação administrativa antes de prosseguir.',
        'CONFIRMATION_REQUIRED',
        400,
        request,
        env
      );
    }
    const stepUp = await requireStepUpTotp(db, env, claims, founder, providedTotp, {
      alwaysRequireCode: true,
      actionLabel: action,
    });
    if (!stepUp.ok) {
      return errorJsonResponse(stepUp.error, stepUp.code, stepUp.status, request, env);
    }
  }

  if (action === 'TOGGLE_MASTER_STATUS') {
    const firstAccessDone =
      Number(target.must_change_password) === 0 &&
      Number(target.totp_enabled) === 1 &&
      Boolean(target.totp_secret_enc);
    const nextStatus =
      target.subscription_status === 'SUSPENSA'
        ? firstAccessDone
          ? 'ATIVA'
          : 'PENDENTE_PRIMEIRO_ACESSO'
        : 'SUSPENSA';
    const nextTokenVersion = Number(target.token_version ?? 1) + 1;

    await db
      .prepare(
        `UPDATE users
         SET subscription_status = ?,
             token_version = ?,
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ?`
      )
      .bind(nextStatus, nextTokenVersion, target.id)
      .run();

    if (nextStatus === 'SUSPENSA') {
      await revokeAllTrustedDevicesForUser(db, target.id, 'suspensão de Admin Mestre pelo Fundador.', {
        actorUserId: founder.id,
        actorEmail: founder.email,
        actorRole: 'founder',
        targetEmail: target.email,
      });
    }

    await recordAdminAuditLog(db, {
      actorUserId: founder.id,
      actorEmail: founder.email,
      actorRole: 'founder',
      action: nextStatus === 'SUSPENSA' ? 'SUSPEND_MASTER_ADMIN' : 'REACTIVATE_MASTER_ADMIN',
      targetUserId: target.id,
      targetEmail: target.email,
      detail: `Admin Mestre alterado para ${nextStatus} (sessões anteriores revogadas).`,
    });

    return jsonResponse(
      { ok: true, action, targetUserId: target.id, subscriptionStatus: nextStatus },
      200,
      request,
      env
    );
  }

  if (action === 'DELETE_MASTER_ADMIN') {
    await revokeAllTrustedDevicesForUser(
      db,
      target.id,
      'exclusão definitiva de Admin Mestre pelo Fundador.',
      {
        actorUserId: founder.id,
        actorEmail: founder.email,
        actorRole: 'founder',
        targetEmail: target.email,
      }
    );
    await db.prepare(`DELETE FROM users WHERE id = ?`).bind(target.id).run();

    await recordAdminAuditLog(db, {
      actorUserId: founder.id,
      actorEmail: founder.email,
      actorRole: 'founder',
      action: 'DELETE_MASTER_ADMIN',
      targetUserId: target.id,
      targetEmail: target.email,
      detail: `Admin Mestre (${target.name}) removido permanentemente pelo Fundador.`,
    });

    return jsonResponse({ ok: true, action, targetUserId: target.id, deleted: true }, 200, request, env);
  }

  if (action === 'EMERGENCY_LOCK') {
    const nextTokenVersion = Number(target.token_version ?? 1) + 1;
    await db
      .prepare(
        `UPDATE users
         SET subscription_status = 'SUSPENSA',
             token_version = ?,
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ?`
      )
      .bind(nextTokenVersion, target.id)
      .run();

    await revokeAllTrustedDevicesForUser(db, target.id, 'bloqueio de emergência pelo Fundador.', {
      actorUserId: founder.id,
      actorEmail: founder.email,
      actorRole: 'founder',
      targetEmail: target.email,
    });

    await recordAdminAuditLog(db, {
      actorUserId: founder.id,
      actorEmail: founder.email,
      actorRole: 'founder',
      action: 'EMERGENCY_LOCK',
      targetUserId: target.id,
      targetEmail: target.email,
      detail: `Bloqueio de emergência acionado: conta suspensa e tokens JWT revogados (v${nextTokenVersion}).`,
    });

    return jsonResponse(
      {
        ok: true,
        action,
        targetUserId: target.id,
        subscriptionStatus: 'SUSPENSA',
        tokenVersion: nextTokenVersion,
      },
      200,
      request,
      env
    );
  }

  if (action === 'REGENERATE_TEMP_PASSWORD') {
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

    await revokeAllTrustedDevicesForUser(
      db,
      target.id,
      'emissão de nova senha temporária pelo Fundador.',
      {
        actorUserId: founder.id,
        actorEmail: founder.email,
        actorRole: 'founder',
        targetEmail: target.email,
      }
    );

    await recordAdminAuditLog(db, {
      actorUserId: founder.id,
      actorEmail: founder.email,
      actorRole: 'founder',
      action: 'REGENERATE_TEMP_PASSWORD',
      targetUserId: target.id,
      targetEmail: target.email,
      detail: `Nova senha temporária (72h) emitida pelo Fundador; sessões, dispositivos confiáveis, Google Authenticator e códigos de recuperação anteriores revogados (v${nextTokenVersion}), exigindo novo primeiro acesso completo.`,
    });

    return jsonResponse(
      {
        ok: true,
        action,
        targetUserId: target.id,
        subscriptionStatus:
          target.subscription_status === 'SUSPENSA' || target.subscription_status === 'CANCELADA'
            ? target.subscription_status
            : 'PENDENTE_PRIMEIRO_ACESSO',
        recoveryPassword: provisionalPassword,
        provisionalPassword,
        tempPasswordExpiresAt: tempExpiresAt,
        tokenVersion: nextTokenVersion,
      },
      200,
      request,
      env
    );
  }

  if (action === 'EMERGENCY_RECOVER') {
    const recoveryPassword = generateProvisionalPassword();
    const recoveryHash = await hashPassword(recoveryPassword);
    const tempExpiresAt = new Date(Date.now() + TEMP_PASSWORD_TTL_MS).toISOString();
    const nextTokenVersion = Number(target.token_version ?? 1) + 1;

    await db
      .prepare(
        `UPDATE users
         SET subscription_status = CASE WHEN subscription_status = 'SUSPENSA' THEN 'ATIVA' ELSE subscription_status END,
             password_hash = ?,
             must_change_password = 1,
             temp_password_expires_at = ?,
             temp_password_used = 0,
             failed_login_attempts = 0,
             login_locked_until = NULL,
             token_version = ?,
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ?`
      )
      .bind(recoveryHash, tempExpiresAt, nextTokenVersion, target.id)
      .run();

    await revokeAllTrustedDevicesForUser(db, target.id, 'recuperação emergencial emitida pelo Fundador.', {
      actorUserId: founder.id,
      actorEmail: founder.email,
      actorRole: 'founder',
      targetEmail: target.email,
    });

    await recordAdminAuditLog(db, {
      actorUserId: founder.id,
      actorEmail: founder.email,
      actorRole: 'founder',
      action: 'EMERGENCY_RECOVER',
      targetUserId: target.id,
      targetEmail: target.email,
      detail: `Nova senha temporária de recuperação (72h) emitida pelo Fundador; sessões revogadas (v${nextTokenVersion}).`,
    });

    return jsonResponse(
      {
        ok: true,
        action,
        targetUserId: target.id,
        subscriptionStatus: 'ATIVA',
        recoveryPassword,
        provisionalPassword: recoveryPassword,
        tempPasswordExpiresAt: tempExpiresAt,
        tokenVersion: nextTokenVersion,
      },
      200,
      request,
      env
    );
  }

  if (action === 'RESET_2FA') {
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

    await revokeAllTrustedDevicesForUser(db, target.id, 'reset de 2FA pelo Fundador.', {
      actorUserId: founder.id,
      actorEmail: founder.email,
      actorRole: 'founder',
      targetEmail: target.email,
    });

    await recordAdminAuditLog(db, {
      actorUserId: founder.id,
      actorEmail: founder.email,
      actorRole: 'founder',
      action: 'ADMIN_RESET_2FA',
      targetUserId: target.id,
      targetEmail: target.email,
      detail: `2FA (Google Authenticator) resetado pelo Fundador com obrigação de novo primeiro acesso completo (senha temporária 72h + troca de senha + nova ativação 2FA). Sessões revogadas (v${nextTokenVersion}).`,
    });

    return jsonResponse(
      {
        ok: true,
        action,
        targetUserId: target.id,
        provisionalPassword,
        recoveryPassword: provisionalPassword,
        tempPasswordExpiresAt: tempExpiresAt,
        tokenVersion: nextTokenVersion,
      },
      200,
      request,
      env
    );
  }

  if (action === 'GENERATE_RESET_LINK') {
    const rawResetToken = generateSecureToken('rst', 24);
    const tokenHash = await sha256Hex(rawResetToken);
    const expiresAt = new Date(Date.now() + RESET_TOKEN_TTL_MS).toISOString();

    await db
      .prepare(
        `INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at, created_by_admin_id)
         VALUES (?, ?, ?, ?, ?)`
      )
      .bind(generateSecureToken('prt', 9), target.id, tokenHash, expiresAt, founder.id)
      .run();

    const origin = resolvePublicAppOrigin(request, env);
    const resetUrl = `${origin}/redefinir-senha?token=${encodeURIComponent(rawResetToken)}`;

    await recordAdminAuditLog(db, {
      actorUserId: founder.id,
      actorEmail: founder.email,
      actorRole: 'founder',
      action: 'ADMIN_GENERATED_RESET_LINK',
      targetUserId: target.id,
      targetEmail: target.email,
      detail: 'Link manual de redefinição (30 min, uso único) emitido pelo Fundador.',
    });

    return jsonResponse(
      { ok: true, action, targetUserId: target.id, resetUrl, expiresAt },
      200,
      request,
      env
    );
  }

  return errorJsonResponse(
    'Ação de soberania desconhecida.',
    'INVALID_SOVEREIGNTY_ACTION',
    400,
    request,
    env
  );
});
