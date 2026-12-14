import { bootstrapDatabase } from '../../../_lib/bootstrap';
import { loadActorAuthRow, restoreDeletedCompanyForAdmin } from '../../../_lib/companyLifecycle';
import { requireAuth } from '../../../_lib/crypto';
import {
  errorJsonResponse,
  isAdminRole,
  jsonResponse,
  optionsResponse,
  requireDatabase,
  safeHandler,
  type Env,
  type PagesFunction,
} from '../../../_lib/types';

export const onRequestOptions: PagesFunction<Env> = async ({ request, env }) =>
  optionsResponse(request, env);

/**
 * POST /api/admin/deleted-companies/:id/restore
 * Restricted strictly to `founder` and `master_admin` (HTTP 403 otherwise).
 * Restores a soft-deleted company within the 30-day retention window.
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
  if (!actor || !isAdminRole(actor.role, actor.email)) {
    return errorJsonResponse(
      'Acesso restrito a administradores da plataforma para restaurar operações.',
      'ADMIN_ONLY',
      403,
      request,
      env
    );
  }

  const companyId = typeof params.id === 'string' ? params.id.trim() : '';
  if (!companyId) {
    return errorJsonResponse('Operação não encontrada.', 'COMPANY_NOT_FOUND', 404, request, env);
  }

  const outcome = await restoreDeletedCompanyForAdmin({
    db: dbCheck.db,
    companyId,
    actor: {
      id: actor.id,
      email: actor.email,
      role: actor.role,
    },
  });

  if (!outcome.ok) {
    return errorJsonResponse(outcome.error, outcome.code, outcome.status, request, env);
  }

  return jsonResponse(
    {
      ok: true,
      alreadyActive: outcome.alreadyActive,
      company: outcome.company,
      message: 'Operação restaurada com sucesso.',
    },
    200,
    request,
    env
  );
});
