import { bootstrapDatabase } from '../../_lib/bootstrap';
import { loadActorAuthRow, purgeExpiredDeletedCompanies } from '../../_lib/companyLifecycle';
import { requireAuth } from '../../_lib/crypto';
import {
  errorJsonResponse,
  isAdminRole,
  jsonResponse,
  optionsResponse,
  requireDatabase,
  safeHandler,
  type Env,
  type PagesFunction,
} from '../../_lib/types';

export const onRequestOptions: PagesFunction<Env> = async ({ request, env }) =>
  optionsResponse(request, env);

/**
 * POST /api/admin/deleted-companies/purge
 * Restricted strictly to `founder` and `master_admin` (HTTP 403 otherwise).
 * Runs PII anonymization/purge for soft-deleted companies past the 30-day window.
 */
export const onRequestPost: PagesFunction<Env> = safeHandler(async ({ request, env }) => {
  const dbCheck = requireDatabase(env, request);
  if (!dbCheck.ok) return dbCheck.response;

  await bootstrapDatabase(dbCheck.db, env);

  const auth = await requireAuth(request, env);
  if (!auth.ok) {
    return errorJsonResponse(auth.error, auth.code, auth.status, request, env);
  }

  const actor = await loadActorAuthRow(dbCheck.db, auth.claims.sub);
  if (!actor || !isAdminRole(actor.role, actor.email)) {
    return errorJsonResponse(
      'Acesso restrito a administradores da plataforma.',
      'ADMIN_ONLY',
      403,
      request,
      env
    );
  }

  const result = await purgeExpiredDeletedCompanies(dbCheck.db, {
    id: actor.id,
    email: actor.email,
    role: actor.role,
  });

  return jsonResponse(
    {
      ok: true,
      purgedCount: result.purgedCount,
      purgedCompanyIds: result.purgedCompanyIds,
    },
    200,
    request,
    env
  );
});
