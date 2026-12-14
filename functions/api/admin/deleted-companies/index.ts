import { bootstrapDatabase } from '../../_lib/bootstrap';
import {
  listDeletedCompaniesForAdmin,
  loadActorAuthRow,
  purgeExpiredDeletedCompanies,
} from '../../_lib/companyLifecycle';
import { requireAuth } from '../../_lib/crypto';
import {
  errorJsonResponse,
  isAdminRole,
  jsonResponse,
  optionsResponse,
  requireDatabase,
  safeHandler,
  type Env,
  type EventContext,
  type PagesFunction,
} from '../../_lib/types';

export async function onRequestOptions(context: EventContext<Env>): Promise<Response> {
  return optionsResponse(context.request, context.env);
}

/**
 * GET /api/admin/deleted-companies
 * Restricted strictly to `founder` and `master_admin` (HTTP 403 otherwise).
 * Runs opportunistic post-30-day purge before returning deleted companies.
 */
const handleGet: PagesFunction<Env> = safeHandler(async ({ request, env }) => {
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

  const purgeSummary = await purgeExpiredDeletedCompanies(dbCheck.db, {
    id: actor.id,
    email: actor.email,
    role: actor.role,
  });

  const deletedCompanies = await listDeletedCompaniesForAdmin(dbCheck.db);

  return jsonResponse(
    {
      ok: true,
      deletedCompanies,
      autoPurgedCount: purgeSummary.purgedCount,
    },
    200,
    request,
    env
  );
});

export async function onRequestGet(context: EventContext<Env>): Promise<Response> {
  return handleGet(context);
}
