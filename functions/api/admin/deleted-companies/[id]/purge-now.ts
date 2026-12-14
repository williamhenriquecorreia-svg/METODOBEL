import { bootstrapDatabase } from '../../../_lib/bootstrap';
import {
  executeImmediatePurgeCompanyForFounder,
  loadActorAuthRow,
} from '../../../_lib/companyLifecycle';
import { requireAuth } from '../../../_lib/crypto';
import {
  errorJsonResponse,
  isFounderRole,
  jsonResponse,
  normalizeUserRole,
  optionsResponse,
  requireDatabase,
  safeHandler,
  type Env,
  type PagesFunction,
} from '../../../_lib/types';

export const onRequestOptions: PagesFunction<Env> = async ({ request, env }) =>
  optionsResponse(request, env);

/**
 * POST /api/admin/deleted-companies/:id/purge-now
 * Strictly restricted to `founder` (verified JWT role + live D1 founder role; HTTP 403 otherwise).
 * Immediately executes the same PII anonymization/purge routine used after 30 days,
 * requiring 3 simultaneous confirmations (exact name, acknowledgment, valid non-reused TOTP).
 */
export const onRequestPost: PagesFunction<Env> = safeHandler(async ({ request, env, params }) => {
  const dbCheck = requireDatabase(env, request);
  if (!dbCheck.ok) return dbCheck.response;

  await bootstrapDatabase(dbCheck.db, env);

  const auth = await requireAuth(request, env);
  if (!auth.ok) {
    return errorJsonResponse(auth.error, auth.code, auth.status, request, env);
  }

  const jwtRole = normalizeUserRole(auth.claims.role, auth.claims.email);
  const actor = await loadActorAuthRow(dbCheck.db, auth.claims.sub);
  if (jwtRole !== 'founder' || !actor || !isFounderRole(actor.role, actor.email)) {
    return errorJsonResponse(
      'Acesso restrito ao Fundador autenticado.',
      'FOUNDER_ONLY',
      403,
      request,
      env
    );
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

  const outcome = await executeImmediatePurgeCompanyForFounder({
    db: dbCheck.db,
    env,
    actor,
    companyId,
    body,
  });

  if (!outcome.ok) {
    return errorJsonResponse(outcome.error, outcome.code, outcome.status, request, env);
  }

  return jsonResponse(outcome, 200, request, env);
});
