import { bootstrapDatabase } from '../../_lib/bootstrap';
import {
  executeSoftDeleteCompany,
  loadActorAuthRow,
  serializeCompanyDto,
  type CompanyDbRow,
} from '../../_lib/companyLifecycle';
import { requireAuth } from '../../_lib/crypto';
import {
  errorJsonResponse,
  isAdminRole,
  isTeamMemberRole,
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
 * GET /api/companies/:id
 */
const handleGet: PagesFunction<Env> = safeHandler(async ({ request, env, params }) => {
  const dbCheck = requireDatabase(env, request);
  if (!dbCheck.ok) return dbCheck.response;

  await bootstrapDatabase(dbCheck.db, env);

  const auth = await requireAuth(request, env);
  if (!auth.ok) {
    return errorJsonResponse(auth.error, auth.code, auth.status, request, env);
  }

  const companyId = typeof params.id === 'string' ? params.id.trim() : '';
  if (!companyId) {
    return errorJsonResponse('Operação não encontrada.', 'COMPANY_NOT_FOUND', 404, request, env);
  }

  const row = await dbCheck.db
    .prepare(
      `SELECT id, tenant_id, owner_id, type, legal_name, trade_name, document, tax_regime,
              whatsapp, city_state, pix_key, active, deleted_at, deleted_by, purge_after, purged_at,
              created_at, updated_at
       FROM companies
       WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL
       LIMIT 1`
    )
    .bind(companyId, auth.claims.tenant_id!)
    .first<CompanyDbRow>();

  if (!row) {
    return errorJsonResponse('Operação não encontrada.', 'COMPANY_NOT_FOUND', 404, request, env);
  }

  return jsonResponse({ ok: true, company: serializeCompanyDto(row) }, 200, request, env);
});

export async function onRequestGet(context: EventContext<Env>): Promise<Response> {
  return handleGet(context);
}

/**
 * PATCH /api/companies/:id
 */
const handlePatch: PagesFunction<Env> = safeHandler(async ({ request, env, params }) => {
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
      'Usuários da equipe operacional não têm permissão para alterar operações.',
      'FORBIDDEN_ROLE',
      403,
      request,
      env
    );
  }

  const companyId = typeof params.id === 'string' ? params.id.trim() : '';
  const authoritativeTenantId = auth.claims.tenant_id!;
  const existing = await dbCheck.db
    .prepare(
      `SELECT id, tenant_id, owner_id, type, legal_name, trade_name, document, tax_regime,
              whatsapp, city_state, pix_key, active, deleted_at, deleted_by, purge_after, purged_at,
              created_at, updated_at
       FROM companies WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL LIMIT 1`
    )
    .bind(companyId, authoritativeTenantId)
    .first<CompanyDbRow>();

  if (!existing) {
    return errorJsonResponse('Operação não encontrada.', 'COMPANY_NOT_FOUND', 404, request, env);
  }

  if (!isAdminRole(actor.role, actor.email) && existing.owner_id !== actor.id) {
    return errorJsonResponse(
      'Você não tem permissão para alterar esta operação.',
      'FORBIDDEN_COMPANY_UPDATE',
      403,
      request,
      env
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return errorJsonResponse('Corpo JSON inválido.', 'INVALID_JSON', 400, request, env);
  }

  const nextType = body.type === 'PF' ? 'PF' : body.type === 'PJ' ? 'PJ' : existing.type;
  const nextLegalName =
    nextType === 'PF'
      ? typeof body.fullName === 'string'
        ? body.fullName.trim().slice(0, 160)
        : existing.legal_name
      : typeof body.legalName === 'string'
        ? body.legalName.trim().slice(0, 160)
        : existing.legal_name;

  const nextTradeName =
    nextType === 'PF'
      ? body.commercialName !== undefined
        ? typeof body.commercialName === 'string'
          ? body.commercialName.trim().slice(0, 160) || null
          : null
        : existing.trade_name
      : body.tradeName !== undefined
        ? typeof body.tradeName === 'string'
          ? body.tradeName.trim().slice(0, 160) || null
          : null
        : existing.trade_name;

  const nextDocument =
    nextType === 'PF'
      ? typeof body.cpf === 'string'
        ? body.cpf.trim().slice(0, 32)
        : existing.document
      : typeof body.cnpj === 'string'
        ? body.cnpj.trim().slice(0, 32)
        : existing.document;

  const nextTaxRegime =
    nextType === 'PJ'
      ? typeof body.taxRegime === 'string' &&
        ['MEI', 'SIMPLES_NACIONAL', 'LUCRO_PRESUMIDO'].includes(body.taxRegime)
        ? body.taxRegime
        : existing.tax_regime || 'SIMPLES_NACIONAL'
      : null;

  const nextWhatsapp =
    typeof body.whatsapp === 'string' ? body.whatsapp.trim().slice(0, 32) : existing.whatsapp;
  const nextCityState =
    typeof body.cityState === 'string' ? body.cityState.trim().slice(0, 80) : existing.city_state;
  const nextPixKey =
    body.pixKey !== undefined
      ? typeof body.pixKey === 'string'
        ? body.pixKey.trim().slice(0, 140) || null
        : null
      : existing.pix_key;
  const nextActive =
    typeof body.active === 'boolean' ? (body.active ? 1 : 0) : Number(existing.active);
  const nowIso = new Date().toISOString();

  await dbCheck.db
    .prepare(
      `UPDATE companies
       SET type = ?, legal_name = ?, trade_name = ?, document = ?, tax_regime = ?,
           whatsapp = ?, city_state = ?, pix_key = ?, active = ?, updated_at = ?
       WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL`
    )
    .bind(
      nextType,
      nextLegalName,
      nextTradeName,
      nextDocument,
      nextTaxRegime,
      nextWhatsapp,
      nextCityState,
      nextPixKey,
      nextActive,
      nowIso,
      existing.id,
      authoritativeTenantId
    )
    .run();

  const updated = await dbCheck.db
    .prepare(
      `SELECT id, tenant_id, owner_id, type, legal_name, trade_name, document, tax_regime,
              whatsapp, city_state, pix_key, active, deleted_at, deleted_by, purge_after, purged_at,
              created_at, updated_at
       FROM companies WHERE id = ? AND tenant_id = ? LIMIT 1`
    )
    .bind(existing.id, authoritativeTenantId)
    .first<CompanyDbRow>();

  return jsonResponse(
    {
      ok: true,
      company: updated ? serializeCompanyDto(updated) : null,
    },
    200,
    request,
    env
  );
});

export async function onRequestPatch(context: EventContext<Env>): Promise<Response> {
  return handlePatch(context);
}

/**
 * DELETE /api/companies/:id
 * Reinforced 3-lock soft deletion with strict validation order & idempotency.
 */
const handleDelete: PagesFunction<Env> = safeHandler(async ({ request, env, params }) => {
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
  } = {};
  try {
    const raw = await request.text();
    if (raw.trim()) {
      body = JSON.parse(raw) as typeof body;
    }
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

export async function onRequestDelete(context: EventContext<Env>): Promise<Response> {
  return handleDelete(context);
}
