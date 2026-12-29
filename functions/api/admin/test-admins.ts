import { hasActiveTotp, USER_AUTH_SELECT_COLUMNS, type AuthUserRow } from '../_lib/auth-helpers';
import { bootstrapDatabase, recordAdminAuditLog } from '../_lib/bootstrap';
import {
  generateProvisionalPassword,
  generateSecureToken,
  hashPassword,
  requireAuth,
  type JwtClaims,
} from '../_lib/crypto';
import {
  isTestAccountExpired,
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
  type EventContext,
  type PagesFunction,
} from '../_lib/types';

const TEMP_PASSWORD_TTL_MS = 72 * 60 * 60 * 1000;

export type TestAdminValidityPreset = '7d' | '30d' | '90d' | 'none';

interface TestAdminRow {
  id: string;
  tenant_id: string;
  name: string;
  email: string;
  role: DbUserRole;
  must_change_password: number;
  temp_password_expires_at: string | null;
  is_test: number;
  test_expires_at: string | null;
  test_created_by: string | null;
  last_login_at: string | null;
  totp_enabled: number;
  totp_secret_enc: string | null;
  subscription_status: string;
  token_version: number;
  created_at: string;
  updated_at: string;
}

const TEST_ADMIN_SELECT = `
  id, tenant_id, name, email, role, must_change_password, temp_password_expires_at,
  is_test, test_expires_at, test_created_by, last_login_at,
  totp_enabled, totp_secret_enc, subscription_status, token_version, created_at, updated_at
`;

function resolveValidityExpiresAt(preset: unknown, nowMs = Date.now()): {
  ok: true;
  preset: TestAdminValidityPreset;
  expiresAt: string | null;
} | { ok: false; error: string } {
  const value = typeof preset === 'string' && preset.trim() ? preset.trim().toLowerCase() : '30d';
  if (value === '7d') {
    return {
      ok: true,
      preset: '7d',
      expiresAt: new Date(nowMs + 7 * 24 * 60 * 60 * 1000).toISOString(),
    };
  }
  if (value === '30d') {
    return {
      ok: true,
      preset: '30d',
      expiresAt: new Date(nowMs + 30 * 24 * 60 * 60 * 1000).toISOString(),
    };
  }
  if (value === '90d') {
    return {
      ok: true,
      preset: '90d',
      expiresAt: new Date(nowMs + 90 * 24 * 60 * 60 * 1000).toISOString(),
    };
  }
  if (value === 'none' || value === 'sem_prazo') {
    return { ok: true, preset: 'none', expiresAt: null };
  }
  return {
    ok: false,
    error: 'Prazo de validade inválido. Use 7 dias, 30 dias, 90 dias ou sem prazo.',
  };
}

function computeAdminStatus(
  row: TestAdminRow,
  nowMs = Date.now()
): 'ATIVO' | 'EXPIRADO' | 'DESATIVADO' | 'PENDENTE_PRIMEIRO_ACESSO' {
  if (row.subscription_status === 'SUSPENSA' || row.subscription_status === 'CANCELADA') {
    return 'DESATIVADO';
  }
  if (isTestAccountExpired(row, nowMs)) {
    return 'EXPIRADO';
  }
  const firstAccessDone = Number(row.must_change_password) === 0 && hasActiveTotp(row);
  if (!firstAccessDone) {
    return 'PENDENTE_PRIMEIRO_ACESSO';
  }
  return 'ATIVO';
}

function serializeAdminSummary(row: TestAdminRow, nowMs = Date.now()) {
  const firstAccessCompleted = Number(row.must_change_password) === 0 && hasActiveTotp(row);
  return {
    id: row.id,
    tenantId: row.tenant_id,
    name: row.name,
    email: row.email,
    role: normalizeUserRole(row.role, row.email),
    isTest: Boolean(row.is_test),
    testExpiresAt: row.test_expires_at || null,
    testCreatedBy: row.test_created_by || null,
    firstAccessCompleted,
    mustChangePassword: Boolean(row.must_change_password),
    tempPasswordExpiresAt: row.temp_password_expires_at || null,
    totpEnabled: hasActiveTotp(row),
    lastLoginAt: row.last_login_at || null,
    subscriptionStatus: row.subscription_status,
    status: computeAdminStatus(row, nowMs),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function requireFounderActor(
  request: Request,
  env: Env
): Promise<
  | {
      ok: true;
      db: NonNullable<Env['DB']>;
      founder: AuthUserRow;
      claims: JwtClaims;
    }
  | { ok: false; response: Response }
> {
  const dbCheck = requireDatabase(env, request);
  if (!dbCheck.ok) return { ok: false, response: dbCheck.response };

  await bootstrapDatabase(dbCheck.db, env);

  const auth = await requireAuth(request, env, { allowedScopes: ['full'] });
  if (!auth.ok) {
    return {
      ok: false,
      response: errorJsonResponse(auth.error, auth.code, auth.status, request, env),
    };
  }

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
      action: 'TEST_ADMINS_ACCESS_DENIED',
      targetUserId: actor?.id || auth.claims.sub,
      targetEmail: actor?.email || auth.claims.email,
      detail: `Acesso bloqueado (HTTP 403) a /api/admin/test-admins (${request.method}) para perfil ${actorRole}.`,
    });
    return {
      ok: false,
      response: errorJsonResponse(
        'Acesso restrito ao Fundador da plataforma.',
        'FOUNDER_ONLY',
        403,
        request,
        env
      ),
    };
  }

  return { ok: true, db: dbCheck.db, founder: actor, claims: auth.claims };
}

export async function onRequestOptions(context: EventContext<Env>): Promise<Response> {
  return optionsResponse(context.request, context.env);
}

/**
 * GET /api/admin/test-admins
 * Strictly Founder-only. Returns:
 * - `testAdmins`: all `master_admin` accounts with `is_test = 1`
 * - `adminInventory`: all non-founder `master_admin` accounts (test & regular)
 */
const handleGet: PagesFunction<Env> = safeHandler(async ({ request, env }) => {
  const check = await requireFounderActor(request, env);
  if (!check.ok) return check.response;

  const { db } = check;
  const rowsRes = await db
    .prepare(
      `SELECT ${TEST_ADMIN_SELECT}
       FROM users
       WHERE LOWER(role) IN ('master_admin', 'mentor_admin', 'admin')
       ORDER BY created_at DESC`
    )
    .all<TestAdminRow>();

  const nowMs = Date.now();
  const nonFounderAdmins = (rowsRes.results || [])
    .filter((row) => !isFounderRole(row.role, row.email))
    .map((row) => serializeAdminSummary(row, nowMs));

  const testAdmins = nonFounderAdmins.filter((acc) => acc.isTest);

  return jsonResponse(
    {
      ok: true,
      testAdmins,
      adminInventory: nonFounderAdmins,
    },
    200,
    request,
    env
  );
});

/**
 * POST /api/admin/test-admins
 * Strictly Founder-only. Creates a new test admin account (`role='master_admin', is_test=1`)
 * with server-generated single-use 72h temporary password (returned ONCE; only hash persisted).
 * Refuses duplicate email with HTTP 409 without overwriting anything.
 */
const handlePost: PagesFunction<Env> = safeHandler(async ({ request, env }) => {
  const check = await requireFounderActor(request, env);
  if (!check.ok) return check.response;

  const { db, founder, claims } = check;

  let body: {
    name?: unknown;
    email?: unknown;
    validity?: unknown;
    totpCode?: unknown;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return errorJsonResponse('Corpo JSON inválido.', 'INVALID_JSON', 400, request, env);
  }

  const stepUp = await requireStepUpTotp(db, env, claims, founder, body.totpCode, {
    actionLabel: 'criar usuário teste administrador',
  });
  if (!stepUp.ok) {
    return errorJsonResponse(stepUp.error, stepUp.code, stepUp.status, request, env);
  }

  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';

  if (name.length < 2 || name.length > 120) {
    return errorJsonResponse(
      'Informe um nome válido para o usuário teste (mínimo 2 caracteres).',
      'INVALID_NAME',
      400,
      request,
      env
    );
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    return errorJsonResponse(
      'Informe um endereço de e-mail válido para o usuário teste.',
      'INVALID_EMAIL',
      400,
      request,
      env
    );
  }

  const nowMs = Date.now();
  const validity = resolveValidityExpiresAt(body.validity, nowMs);
  if (!validity.ok) {
    return errorJsonResponse(validity.error, 'INVALID_VALIDITY', 400, request, env);
  }

  // Never overwrite an existing account
  const existing = await db
    .prepare(
      `SELECT id, role, is_test, email
       FROM users
       WHERE LOWER(TRIM(email)) = ?
       LIMIT 1`
    )
    .bind(email)
    .first<{ id: string; role: DbUserRole; is_test: number; email: string }>();

  if (existing) {
    const existingIsManagedTestAdmin =
      !isFounderRole(existing.role, existing.email) &&
      normalizeUserRole(existing.role, existing.email) === 'master_admin' &&
      Number(existing.is_test) === 1;

    return jsonResponse(
      {
        ok: false,
        code: 'USER_ALREADY_EXISTS',
        error: existingIsManagedTestAdmin
          ? 'Já existe um usuário teste administrador cadastrado com este e-mail. Se desejar, gere uma nova senha temporária na lista abaixo.'
          : 'Já existe uma conta cadastrada com este e-mail. Nenhum dado foi sobrescrito.',
        existingIsTestAdmin: existingIsManagedTestAdmin,
        ...(existingIsManagedTestAdmin ? { existingUserId: existing.id } : {}),
      },
      409,
      request,
      env
    );
  }

  const userId = generateSecureToken('tadm', 9);
  const tenantId = generateSecureToken('tenant-test', 9);
  const provisionalPassword = generateProvisionalPassword();
  const passwordHash = await hashPassword(provisionalPassword);
  const tempExpiresAt = new Date(nowMs + TEMP_PASSWORD_TTL_MS).toISOString();
  const fullModules = parseActiveModulesToAddonMap(null, true);

  await db
    .prepare(
      `INSERT INTO users (
         id, tenant_id, name, email, password_hash, role,
         must_change_password, temp_password_expires_at, temp_password_used,
         is_test, test_expires_at, test_created_by, totp_enabled,
         active_modules_json, subscription_status, plan_name, token_version
       ) VALUES (?, ?, ?, ?, ?, 'master_admin', 1, ?, 0, 1, ?, ?, 0, ?, 'PENDENTE_PRIMEIRO_ACESSO', 'Admin Teste BuffeTech', 1)`
    )
    .bind(
      userId,
      tenantId,
      name,
      email,
      passwordHash,
      tempExpiresAt,
      validity.expiresAt,
      founder.id,
      JSON.stringify(fullModules)
    )
    .run();

  await recordAdminAuditLog(db, {
    actorUserId: founder.id,
    actorEmail: founder.email,
    actorRole: 'founder',
    action: 'TEST_ADMIN_CREATED',
    targetUserId: userId,
    targetEmail: email,
    detail: `Usuário teste administrador (${name}) criado pelo Fundador · validade: ${validity.preset === 'none' ? 'sem prazo' : validity.preset}.`,
  });

  const createdRow = await db
    .prepare(`SELECT ${TEST_ADMIN_SELECT} FROM users WHERE id = ? LIMIT 1`)
    .bind(userId)
    .first<TestAdminRow>();

  const summary = createdRow ? serializeAdminSummary(createdRow, nowMs) : null;

  return jsonResponse(
    {
      ok: true,
      user: summary,
      testAdmin: summary,
      provisionalPassword,
      tempPasswordExpiresAt: tempExpiresAt,
    },
    201,
    request,
    env
  );
});

/**
 * PATCH /api/admin/test-admins
 * Strictly Founder-only actions:
 * - `RENEW`: updates `test_expires_at` (`7d`, `30d`, `90d`, `none`) on a test admin
 * - `DEACTIVATE`: suspends a test admin (or legacy master_admin from Admin Inventory), revoking sessions & trusted devices
 * - `REACTIVATE`: reactivates a suspended admin
 * - `REGENERATE_TEMP_PASSWORD`: ALWAYS requires `confirmed: true` + fresh Founder 6-digit `totpCode`;
 *   invalidates sessions, revokes trusted devices, resets 2FA/recovery codes, and issues new 72h single-use temp password
 */
const handlePatch: PagesFunction<Env> = safeHandler(async ({ request, env }) => {
  const check = await requireFounderActor(request, env);
  if (!check.ok) return check.response;

  const { db, founder, claims } = check;

  let body: {
    action?: unknown;
    userId?: unknown;
    targetUserId?: unknown;
    validity?: unknown;
    confirmed?: unknown;
    totpCode?: unknown;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return errorJsonResponse('Corpo JSON inválido.', 'INVALID_JSON', 400, request, env);
  }

  const action = typeof body.action === 'string' ? body.action.trim().toUpperCase() : '';
  const targetUserId =
    (typeof body.userId === 'string' ? body.userId.trim() : '') ||
    (typeof body.targetUserId === 'string' ? body.targetUserId.trim() : '');

  if (!targetUserId) {
    return errorJsonResponse('userId obrigatório.', 'MISSING_TARGET_USER_ID', 400, request, env);
  }

  const target = await db
    .prepare(`SELECT ${TEST_ADMIN_SELECT} FROM users WHERE id = ? LIMIT 1`)
    .bind(targetUserId)
    .first<TestAdminRow>();

  if (!target) {
    return errorJsonResponse('Conta alvo não encontrada.', 'USER_NOT_FOUND', 404, request, env);
  }

  const founderBlocked = guardFounderImmutability(target, request, env);
  if (founderBlocked) return founderBlocked;

  const targetRole = normalizeUserRole(target.role, target.email);
  if (targetRole !== 'master_admin') {
    return errorJsonResponse(
      'Esta rota gerencia apenas contas de administrador (master_admin).',
      'TARGET_NOT_ADMIN',
      403,
      request,
      env
    );
  }

  const targetIsTest = Number(target.is_test) === 1;
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  if (action === 'RENEW') {
    if (!targetIsTest) {
      return errorJsonResponse(
        'Apenas usuários teste possuem prazo de validade renovável.',
        'NOT_TEST_ADMIN',
        400,
        request,
        env
      );
    }

    const stepUp = await requireStepUpTotp(db, env, claims, founder, body.totpCode, {
      actionLabel: 'renovar validade do usuário teste',
    });
    if (!stepUp.ok) {
      return errorJsonResponse(stepUp.error, stepUp.code, stepUp.status, request, env);
    }

    const validity = resolveValidityExpiresAt(body.validity, nowMs);
    if (!validity.ok) {
      return errorJsonResponse(validity.error, 'INVALID_VALIDITY', 400, request, env);
    }

    await db
      .prepare(
        `UPDATE users
         SET test_expires_at = ?,
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ?`
      )
      .bind(validity.expiresAt, target.id)
      .run();

    await recordAdminAuditLog(db, {
      actorUserId: founder.id,
      actorEmail: founder.email,
      actorRole: 'founder',
      action: 'TEST_ADMIN_RENEWED',
      targetUserId: target.id,
      targetEmail: target.email,
      detail: `Validade do usuário teste renovada pelo Fundador (${validity.preset === 'none' ? 'sem prazo' : validity.preset}).`,
    });

    const updated = await db
      .prepare(`SELECT ${TEST_ADMIN_SELECT} FROM users WHERE id = ? LIMIT 1`)
      .bind(target.id)
      .first<TestAdminRow>();

    const summary = updated ? serializeAdminSummary(updated, nowMs) : null;
    return jsonResponse(
      {
        ok: true,
        action,
        user: summary,
        testAdmin: summary,
      },
      200,
      request,
      env
    );
  }

  if (action === 'DEACTIVATE') {
    const stepUp = await requireStepUpTotp(db, env, claims, founder, body.totpCode, {
      actionLabel: 'desativar administrador',
    });
    if (!stepUp.ok) {
      return errorJsonResponse(stepUp.error, stepUp.code, stepUp.status, request, env);
    }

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

    await revokeAllTrustedDevicesForUser(db, target.id, 'desativação da conta pelo Fundador.', {
      actorUserId: founder.id,
      actorEmail: founder.email,
      actorRole: 'founder',
      targetEmail: target.email,
    });

    await recordAdminAuditLog(db, {
      actorUserId: founder.id,
      actorEmail: founder.email,
      actorRole: 'founder',
      action: targetIsTest ? 'TEST_ADMIN_DEACTIVATED' : 'SUSPEND_MASTER_ADMIN',
      targetUserId: target.id,
      targetEmail: target.email,
      detail: `${targetIsTest ? 'Usuário teste administrador' : 'Admin Mestre'} desativado pelo Fundador; sessões e dispositivos confiáveis revogados (v${nextTokenVersion}).`,
    });

    const updated = await db
      .prepare(`SELECT ${TEST_ADMIN_SELECT} FROM users WHERE id = ? LIMIT 1`)
      .bind(target.id)
      .first<TestAdminRow>();

    const summary = updated ? serializeAdminSummary(updated, nowMs) : null;
    return jsonResponse(
      {
        ok: true,
        action,
        user: summary,
        testAdmin: summary,
      },
      200,
      request,
      env
    );
  }

  if (action === 'REACTIVATE') {
    const stepUp = await requireStepUpTotp(db, env, claims, founder, body.totpCode, {
      actionLabel: 'reativar administrador',
    });
    if (!stepUp.ok) {
      return errorJsonResponse(stepUp.error, stepUp.code, stepUp.status, request, env);
    }

    const firstAccessDone = Number(target.must_change_password) === 0 && hasActiveTotp(target);
    const nextStatus = firstAccessDone ? 'ATIVA' : 'PENDENTE_PRIMEIRO_ACESSO';

    await db
      .prepare(
        `UPDATE users
         SET subscription_status = ?,
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ?`
      )
      .bind(nextStatus, target.id)
      .run();

    await recordAdminAuditLog(db, {
      actorUserId: founder.id,
      actorEmail: founder.email,
      actorRole: 'founder',
      action: targetIsTest ? 'TEST_ADMIN_REACTIVATED' : 'REACTIVATE_MASTER_ADMIN',
      targetUserId: target.id,
      targetEmail: target.email,
      detail: `${targetIsTest ? 'Usuário teste administrador' : 'Admin Mestre'} reativado pelo Fundador (status: ${nextStatus}).`,
    });

    const updated = await db
      .prepare(`SELECT ${TEST_ADMIN_SELECT} FROM users WHERE id = ? LIMIT 1`)
      .bind(target.id)
      .first<TestAdminRow>();

    const summary = updated ? serializeAdminSummary(updated, nowMs) : null;
    return jsonResponse(
      {
        ok: true,
        action,
        user: summary,
        testAdmin: summary,
      },
      200,
      request,
      env
    );
  }

  if (action === 'REGENERATE_TEMP_PASSWORD') {
    if (!targetIsTest) {
      return errorJsonResponse(
        'Esta operação é exclusiva para usuários teste administradores.',
        'NOT_TEST_ADMIN',
        403,
        request,
        env
      );
    }
    if (body.confirmed !== true) {
      return errorJsonResponse(
        'Confirme explicitamente que está ciente de que todas as sessões, dispositivos confiáveis e 2FA do usuário teste serão encerrados.',
        'CONFIRMATION_REQUIRED',
        400,
        request,
        env
      );
    }

    const stepUp = await requireStepUpTotp(db, env, claims, founder, body.totpCode, {
      alwaysRequireCode: true,
      actionLabel: 'gerar nova senha temporária para usuário teste',
    });
    if (!stepUp.ok) {
      return errorJsonResponse(stepUp.error, stepUp.code, stepUp.status, request, env);
    }

    const provisionalPassword = generateProvisionalPassword();
    const passwordHash = await hashPassword(provisionalPassword);
    const tempExpiresAt = new Date(nowMs + TEMP_PASSWORD_TTL_MS).toISOString();
    const nextTokenVersion = Number(target.token_version ?? 1) + 1;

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
      'emissão de nova senha temporária para usuário teste pelo Fundador.',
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
      action: 'TEST_ADMIN_TEMP_PASSWORD_REGENERATED',
      targetUserId: target.id,
      targetEmail: target.email,
      detail: `Nova senha temporária (72h) gerada para usuário teste pelo Fundador; sessões, dispositivos confiáveis e 2FA revogados (v${nextTokenVersion}), exigindo novo primeiro acesso completo.`,
    });

    const updated = await db
      .prepare(`SELECT ${TEST_ADMIN_SELECT} FROM users WHERE id = ? LIMIT 1`)
      .bind(target.id)
      .first<TestAdminRow>();

    const summary = updated ? serializeAdminSummary(updated, nowMs) : null;
    return jsonResponse(
      {
        ok: true,
        action,
        provisionalPassword,
        tempPasswordExpiresAt: tempExpiresAt,
        user: summary,
        testAdmin: summary,
      },
      200,
      request,
      env
    );
  }

  return errorJsonResponse(
    'Ação inválida para gestão de usuário teste administrador.',
    'INVALID_TEST_ADMIN_ACTION',
    400,
    request,
    env
  );
});

/**
 * DELETE /api/admin/test-admins
 * Strictly Founder-only. Permanently deletes a test admin (`is_test = 1 && role = 'master_admin'`).
 * ALWAYS requires reinforced confirmation (`confirmed: true`) AND fresh Founder 6-digit `totpCode`.
 */
const handleDelete: PagesFunction<Env> = safeHandler(async ({ request, env }) => {
  const check = await requireFounderActor(request, env);
  if (!check.ok) return check.response;

  const { db, founder, claims } = check;
  const url = new URL(request.url);

  let body: { userId?: unknown; targetUserId?: unknown; confirmed?: unknown; totpCode?: unknown } =
    {};
  try {
    const raw = await request.text();
    if (raw.trim()) {
      body = JSON.parse(raw) as typeof body;
    }
  } catch {
    return errorJsonResponse('Corpo JSON inválido.', 'INVALID_JSON', 400, request, env);
  }

  const targetUserId =
    (typeof body.userId === 'string' ? body.userId.trim() : '') ||
    (typeof body.targetUserId === 'string' ? body.targetUserId.trim() : '') ||
    (url.searchParams.get('userId') || '').trim() ||
    (url.searchParams.get('targetUserId') || '').trim();

  if (!targetUserId) {
    return errorJsonResponse('userId obrigatório.', 'MISSING_TARGET_USER_ID', 400, request, env);
  }

  const target = await db
    .prepare(`SELECT ${TEST_ADMIN_SELECT} FROM users WHERE id = ? LIMIT 1`)
    .bind(targetUserId)
    .first<TestAdminRow>();

  if (!target) {
    return errorJsonResponse('Conta alvo não encontrada.', 'USER_NOT_FOUND', 404, request, env);
  }

  const founderBlocked = guardFounderImmutability(target, request, env);
  if (founderBlocked) return founderBlocked;

  if (
    normalizeUserRole(target.role, target.email) !== 'master_admin' ||
    Number(target.is_test) !== 1
  ) {
    return errorJsonResponse(
      'Esta rota permite excluir apenas usuários teste administradores.',
      'NOT_TEST_ADMIN',
      403,
      request,
      env
    );
  }

  if (body.confirmed !== true) {
    return errorJsonResponse(
      'Confirme explicitamente a exclusão definitiva do usuário teste administrador.',
      'CONFIRMATION_REQUIRED',
      400,
      request,
      env
    );
  }

  const stepUp = await requireStepUpTotp(db, env, claims, founder, body.totpCode, {
    alwaysRequireCode: true,
    actionLabel: 'excluir usuário teste administrador',
  });
  if (!stepUp.ok) {
    return errorJsonResponse(stepUp.error, stepUp.code, stepUp.status, request, env);
  }

  await revokeAllTrustedDevicesForUser(db, target.id, 'exclusão definitiva do usuário teste.');
  await db.prepare(`DELETE FROM users WHERE id = ?`).bind(target.id).run();

  await recordAdminAuditLog(db, {
    actorUserId: founder.id,
    actorEmail: founder.email,
    actorRole: 'founder',
    action: 'TEST_ADMIN_DELETED',
    targetUserId: target.id,
    targetEmail: target.email,
    detail: `Usuário teste administrador (${target.name}) excluído permanentemente pelo Fundador.`,
  });

  return jsonResponse(
    {
      ok: true,
      deleted: true,
      userId: target.id,
      targetUserId: target.id,
    },
    200,
    request,
    env
  );
});

export async function onRequestGet(context: EventContext<Env>): Promise<Response> {
  return handleGet(context);
}

export async function onRequestPost(context: EventContext<Env>): Promise<Response> {
  return handlePost(context);
}

export async function onRequestPatch(context: EventContext<Env>): Promise<Response> {
  return handlePatch(context);
}

export async function onRequestDelete(context: EventContext<Env>): Promise<Response> {
  return handleDelete(context);
}
