import { bootstrapDatabase } from '../../_lib/bootstrap';
import {
  canActorManageCompanyDeletion,
  getCompanyDisplayNameFromRow,
  getCompanyLinkCountsAndBlockers,
  loadActorAuthRow,
  type CompanyDbRow,
} from '../../_lib/companyLifecycle';
import { requireAuth } from '../../_lib/crypto';
import {
  errorJsonResponse,
  isTeamMemberRole,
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
 * GET /api/companies/:id/deletion-preview
 * Returns real linked record counts and active dependency blockers from D1.
 */
export const onRequestGet: PagesFunction<Env> = safeHandler(async ({ request, env, params }) => {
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

  if (isTeamMemberRole(actor.role, actor.email)) {
    return errorJsonResponse(
      'Usuários da equipe operacional não têm permissão para excluir operações.',
      'FORBIDDEN_ROLE',
      403,
      request,
      env
    );
  }

  const companyId = typeof params.id === 'string' ? params.id.trim() : '';
  const authoritativeTenantId = auth.claims.tenant_id!;

  const company = await dbCheck.db
    .prepare(
      `SELECT id, tenant_id, owner_id, type, legal_name, trade_name, deleted_at
       FROM companies WHERE id = ? AND tenant_id = ? LIMIT 1`
    )
    .bind(companyId, authoritativeTenantId)
    .first<Pick<CompanyDbRow, 'id' | 'tenant_id' | 'owner_id' | 'type' | 'legal_name' | 'trade_name' | 'deleted_at'>>();

  if (!company) {
    return errorJsonResponse('Operação não encontrada.', 'COMPANY_NOT_FOUND', 404, request, env);
  }

  if (!canActorManageCompanyDeletion(actor, company)) {
    return errorJsonResponse(
      'Você não tem permissão para excluir esta operação.',
      'FORBIDDEN_COMPANY_DELETE',
      403,
      request,
      env
    );
  }

  const displayName = getCompanyDisplayNameFromRow(company);
  const { counts, blockers } = await getCompanyLinkCountsAndBlockers(
    dbCheck.db,
    authoritativeTenantId,
    company.id
  );

  return jsonResponse(
    {
      ok: true,
      preview: {
        companyId: company.id,
        displayName,
        alreadyDeleted: Boolean(company.deleted_at),
        canDelete: !company.deleted_at && blockers.length === 0,
        counts,
        blockers,
      },
    },
    200,
    request,
    env
  );
});
