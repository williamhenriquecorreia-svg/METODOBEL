import { bootstrapDatabase, recordAdminAuditLog } from '../_lib/bootstrap';
import {
  generateProvisionalPassword,
  generateSecureToken,
  hashPassword,
  requireAuth,
} from '../_lib/crypto';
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

interface AccountRow {
  id: string;
  tenant_id: string;
  name: string;
  email: string;
  role: DbUserRole;
  phone: string | null;
  company_name: string | null;
  must_change_password: number;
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
    .prepare(
      `SELECT id, tenant_id, name, email, role, subscription_status, created_at
       FROM users WHERE id = ? LIMIT 1`
    )
    .bind(auth.claims.sub)
    .first<{
      id: string;
      tenant_id: string;
      name: string;
      email: string;
      role: DbUserRole;
      subscription_status: string;
      created_at: string;
    }>();

  if (!actor || !isFounderRole(actor.role, actor.email)) {
    return {
      ok: false as const,
      response: errorJsonResponse(
        'Acesso exclusivo do Fundador (Soberania do Fundador).',
        'FOUNDER_ONLY',
        403,
        request,
        env
      ),
    };
  }

  return { ok: true as const, db: dbCheck.db, founder: actor };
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
 * Returns founder status, list of `master_admin` users, all non-founder accounts for emergency control,
 * and immutable `admin_audit_logs`.
 */
export const onRequestGet: PagesFunction<Env> = safeHandler(async ({ request, env }) => {
  const check = await requireFounderActor(request, env);
  if (!check.ok) return check.response;

  const { db, founder } = check;

  const accountsRes = await db
    .prepare(
      `SELECT id, tenant_id, name, email, role, phone, company_name, must_change_password,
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

  const serialized = (accountsRes.results || []).map(serializeAccount);
  const masterAdmins = serialized.filter((a) => a.role === 'master_admin');
  const allAccounts = serialized.filter((a) => a.role !== 'founder');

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
    },
    200,
    request,
    env
  );
});

/**
 * POST /api/admin/sovereignty
 * Strictly restricted to `role === 'founder'`.
 * Actions:
 *  - CREATE_MASTER_ADMIN
 *  - TOGGLE_MASTER_STATUS
 *  - DELETE_MASTER_ADMIN
 *  - EMERGENCY_LOCK (suspends + increments token_version to revoke active JWTs immediately)
 *  - EMERGENCY_RECOVER (reactivates + rotates provisional recovery password + increments token_version)
 */
export const onRequestPost: PagesFunction<Env> = safeHandler(async ({ request, env }) => {
  const check = await requireFounderActor(request, env);
  if (!check.ok) return check.response;

  const { db, founder } = check;

  let body: {
    action?: unknown;
    name?: unknown;
    email?: unknown;
    phone?: unknown;
    targetUserId?: unknown;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return errorJsonResponse('Corpo JSON inválido.', 'INVALID_JSON', 400, request, env);
  }

  const action = typeof body.action === 'string' ? body.action.trim().toUpperCase() : '';

  if (action === 'CREATE_MASTER_ADMIN') {
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const phone = typeof body.phone === 'string' ? body.phone.trim().slice(0, 32) : null;

    if (name.length < 2 || name.length > 120) {
      return errorJsonResponse('Nome do Admin Mestre inválido.', 'INVALID_NAME', 400, request, env);
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
      return errorJsonResponse('E-mail do Admin Mestre inválido.', 'INVALID_EMAIL', 400, request, env);
    }

    const existing = await db
      .prepare(`SELECT id FROM users WHERE email = ? LIMIT 1`)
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

    const userId = generateSecureToken('adm', 9);
    const tenantId = generateSecureToken('tenant', 9);
    const provisionalPassword = generateProvisionalPassword();
    const passwordHash = await hashPassword(provisionalPassword);
    const fullModules = parseActiveModulesToAddonMap(null, true);

    await db
      .prepare(
        `INSERT INTO users (
           id, tenant_id, name, email, password_hash, role, phone,
           must_change_password, active_modules_json, subscription_status, plan_name, token_version
         ) VALUES (?, ?, ?, ?, ?, 'master_admin', ?, 1, ?, 'PENDENTE_PRIMEIRO_ACESSO', 'Admin Mestre BuffeTech', 1)`
      )
      .bind(userId, tenantId, name, email, passwordHash, phone, JSON.stringify(fullModules))
      .run();

    await recordAdminAuditLog(db, {
      actorUserId: founder.id,
      actorEmail: founder.email,
      actorRole: 'founder',
      action: 'CREATE_MASTER_ADMIN',
      targetUserId: userId,
      targetEmail: email,
      detail: `Novo Admin Mestre (${name}) criado pelo Fundador com tenant ${tenantId}.`,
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
        provisionalPassword,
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
      `SELECT id, tenant_id, name, email, role, subscription_status, token_version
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
    }>();

  if (!target) {
    return errorJsonResponse('Conta alvo não encontrada.', 'USER_NOT_FOUND', 404, request, env);
  }

  // Garantia do Criador: even sovereignty mutations cannot lock/delete/alter a founder account
  const founderBlocked = guardFounderImmutability(target, request, env);
  if (founderBlocked) return founderBlocked;

  if (action === 'TOGGLE_MASTER_STATUS') {
    const nextStatus = target.subscription_status === 'SUSPENSA' ? 'ATIVA' : 'SUSPENSA';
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

  if (action === 'EMERGENCY_RECOVER') {
    const recoveryPassword = generateProvisionalPassword();
    const recoveryHash = await hashPassword(recoveryPassword);
    const nextTokenVersion = Number(target.token_version ?? 1) + 1;

    await db
      .prepare(
        `UPDATE users
         SET subscription_status = 'ATIVA',
             password_hash = ?,
             must_change_password = 1,
             token_version = ?,
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ?`
      )
      .bind(recoveryHash, nextTokenVersion, target.id)
      .run();

    await recordAdminAuditLog(db, {
      actorUserId: founder.id,
      actorEmail: founder.email,
      actorRole: 'founder',
      action: 'EMERGENCY_RECOVER',
      targetUserId: target.id,
      targetEmail: target.email,
      detail: `Recuperação de emergência acionada: conta reativada com senha temporária obrigatória e tokens revogados (v${nextTokenVersion}).`,
    });

    return jsonResponse(
      {
        ok: true,
        action,
        targetUserId: target.id,
        subscriptionStatus: 'ATIVA',
        recoveryPassword,
        tokenVersion: nextTokenVersion,
      },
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
