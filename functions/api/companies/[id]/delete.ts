import { bootstrapDatabase } from '../../_lib/bootstrap';
import { executeSoftDeleteCompany, loadActorAuthRow } from '../../_lib/companyLifecycle';
import { requireAuth } from '../../_lib/crypto';
import {
  errorJsonResponse,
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
 * POST /api/companies/:id/delete
 * Explicit POST equivalent to DELETE /api/companies/:id for proxies/clients that avoid DELETE bodies.
 */
export const onRequestPost: PagesFunction<Env> = safeHandler(async ({ request, env, params }) => {
  const dbCheck = requireDatabase(env, request);
  if (!dbCheck.ok) return dbCheck.response;

  await bootstrapDatabase(dbCheck.db, env);

  const auth = await requireAuth(request, env);
  if (!auth.ok) {
    return errorJsonResponse(auth.error, auth.code, auth.status, request, env);
  }

  const actor = await loadActorAuthRow(dbCheck.db, auth.claims.sub);
  if (!actor) {
    return errorJsonResponse('Usuário não encontrado.', 'USER_NOT_FOUND', 401, request, env);
  }

  let body: {
    typedCompanyName?: unknown;
    acknowledged?: unknown;
    totpCode?: unknown;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return errorJsonResponse('Corpo JSON inválido.', 'INVALID_JSON', 400, request, env);
  }

  const companyId = typeof params.id === 'string' ? params.id.trim() : '';
  if (!companyId) {
    return errorJsonResponse('Operação não encontrada.', 'COMPANY_NOT_FOUND', 404, request, env);
  }

  const outcome = await executeSoftDeleteCompany({
    db: dbCheck.db,
    env,
    actor,
    authoritativeTenantId: auth.claims.tenant_id!,
    companyId,
    body,
  });

  if (!outcome.ok) {
    return jsonResponse(
      {
        ok: false,
        error: outcome.error,
        code: outcome.code,
        ...(outcome.blockers ? { blockers: outcome.blockers } : {}),
        ...(outcome.counts ? { counts: outcome.counts } : {}),
      },
      outcome.status,
      request,
      env
    );
  }

  return jsonResponse(outcome, 200, request, env);
});
