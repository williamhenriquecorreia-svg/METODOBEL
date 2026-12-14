import { bootstrapDatabase, recordAdminAuditLog } from '../_lib/bootstrap';
import { requireAuth } from '../_lib/crypto';
import { buildAdminConfigDiagnostics } from '../_lib/diagnostics';
import {
  errorJsonResponse,
  isFounderRole,
  jsonResponse,
  normalizeUserRole,
  optionsResponse,
  requireDatabase,
  safeHandler,
  type DbUserRole,
  type Env,
  type PagesFunction,
} from '../_lib/types';

export const onRequestOptions: PagesFunction<Env> = async ({ request, env }) =>
  optionsResponse(request, env);

/**
 * GET /api/admin/config-diagnostics
 * Strictly restricted to `role === 'founder'` (verified JWT role + live D1 role).
 * Returns HTTP 401 when unauthenticated, HTTP 403 generic (zero config payload) for any non-founder,
 * and logs denied access attempts in `admin_audit_logs` without sensitive data.
 */
export const onRequestGet: PagesFunction<Env> = safeHandler(async ({ request, env }) => {
  const dbCheck = requireDatabase(env, request);
  if (!dbCheck.ok) return dbCheck.response;

  await bootstrapDatabase(dbCheck.db, env);

  const auth = await requireAuth(request, env);
  if (!auth.ok) {
    return errorJsonResponse(auth.error, auth.code, auth.status, request, env);
  }

  const jwtRole = normalizeUserRole(auth.claims.role, auth.claims.email);
  const actor = await dbCheck.db
    .prepare(`SELECT id, email, role FROM users WHERE id = ? LIMIT 1`)
    .bind(auth.claims.sub)
    .first<{ id: string; email: string; role: DbUserRole }>();

  const isFounder =
    jwtRole === 'founder' && Boolean(actor && isFounderRole(actor.role, actor.email));

  if (!isFounder) {
    const deniedRole = actor ? normalizeUserRole(actor.role, actor.email) : jwtRole;
    await recordAdminAuditLog(dbCheck.db, {
      actorUserId: actor?.id || auth.claims.sub,
      actorEmail: actor?.email || auth.claims.email,
      actorRole: deniedRole,
      action: 'CONFIG_DIAGNOSTICS_ACCESS_DENIED',
      targetUserId: null,
      targetEmail: null,
      detail: `Tentativa negada de acesso ao diagnóstico de configuração por perfil ${deniedRole}.`,
    });

    return errorJsonResponse(
      'Acesso restrito ao Fundador autenticado.',
      'FOUNDER_ONLY',
      403,
      request,
      env
    );
  }

  const configDiagnostics = await buildAdminConfigDiagnostics(dbCheck.db, env);
  return jsonResponse({ ok: true, configDiagnostics }, 200, request, env);
});
