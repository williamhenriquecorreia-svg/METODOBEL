import { bootstrapDatabase } from '../_lib/bootstrap';
import {
  loadActorAuthRow,
  purgeExpiredDeletedCompanies,
  serializeCompanyDto,
  type CompanyDbRow,
} from '../_lib/companyLifecycle';
import { generateSecureToken, requireAuth } from '../_lib/crypto';
import {
  errorJsonResponse,
  isAdminRole,
  isTeamMemberRole,
  jsonResponse,
  optionsResponse,
  requireDatabase,
  safeHandler,
  type Env,
  type PagesFunction,
} from '../_lib/types';

export const onRequestOptions: PagesFunction<Env> = async ({ request, env }) =>
  optionsResponse(request, env);

/**
 * GET /api/companies
 * Lists all active/non-deleted companies belonging strictly to `auth.claims.tenant_id`.
 * Never returns soft-deleted companies.
 * Only `founder` and real `master_admin` (`is_test = 0`) can see marked PF/PJ test operations (`is_test_data = 1`).
 */
export const onRequestGet: PagesFunction<Env> = safeHandler(async ({ request, env }) => {
  const dbCheck = requireDatabase(env, request);
  if (!dbCheck.ok) return dbCheck.response;

  await bootstrapDatabase(dbCheck.db, env);

  const auth = await requireAuth(request, env);
  if (!auth.ok) {
    return errorJsonResponse(auth.error, auth.code, auth.status, request, env);
  }

  // Opportunistic retention cleanup (post-30-day PII purge)
  try {
    await purgeExpiredDeletedCompanies(dbCheck.db);
  } catch (err) {
    console.warn('[BuffeTech Retention Purge Warning]', err instanceof Error ? err.message : err);
  }

  const actor = await loadActorAuthRow(dbCheck.db, auth.claims.sub);
  const canViewTestData =
    Boolean(actor) &&
    isAdminRole(actor!.role, actor!.email) &&
    Number(actor!.is_test ?? 0) === 0;

  const authoritativeTenantId = auth.claims.tenant_id!;
  const rowsRes = canViewTestData
    ? await dbCheck.db
        .prepare(
          `SELECT id, tenant_id, owner_id, type, legal_name, trade_name, document, tax_regime,
                  whatsapp, city_state, pix_key, active, deleted_at, deleted_by, purge_after, purged_at,
                  COALESCE(is_test_data, 0) AS is_test_data, test_batch_id, created_at, updated_at
           FROM companies
           WHERE (tenant_id = ? OR COALESCE(is_test_data, 0) = 1)
             AND deleted_at IS NULL
           ORDER BY COALESCE(is_test_data, 0) ASC, created_at DESC`
        )
        .bind(authoritativeTenantId)
        .all<CompanyDbRow>()
    : await dbCheck.db
        .prepare(
          `SELECT id, tenant_id, owner_id, type, legal_name, trade_name, document, tax_regime,
                  whatsapp, city_state, pix_key, active, deleted_at, deleted_by, purge_after, purged_at,
                  COALESCE(is_test_data, 0) AS is_test_data, test_batch_id, created_at, updated_at
           FROM companies
           WHERE tenant_id = ?
             AND COALESCE(is_test_data, 0) = 0
             AND deleted_at IS NULL
           ORDER BY created_at DESC`
        )
        .bind(authoritativeTenantId)
        .all<CompanyDbRow>();

  return jsonResponse(
    {
      ok: true,
      companies: (rowsRes.results || []).map(serializeCompanyDto),
    },
    200,
    request,
    env
  );
});

/**
 * POST /api/companies
 * Creates a new PF or PJ company inside the authenticated user's verified `tenant_id`.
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
  if (!actor) {
    return errorJsonResponse('Usuário não encontrado.', 'USER_NOT_FOUND', 401, request, env);
  }

  if (isTeamMemberRole(actor.role, actor.email)) {
    return errorJsonResponse(
      'Usuários da equipe operacional não têm permissão para cadastrar operações.',
      'FORBIDDEN_ROLE',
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

  const type = body.type === 'PF' ? 'PF' : 'PJ';
  const whatsapp = typeof body.whatsapp === 'string' ? body.whatsapp.trim().slice(0, 32) : '';
  const cityState = typeof body.cityState === 'string' ? body.cityState.trim().slice(0, 80) : '';
  const pixKey = typeof body.pixKey === 'string' ? body.pixKey.trim().slice(0, 140) : '';

  const legalName =
    type === 'PF'
      ? typeof body.fullName === 'string'
        ? body.fullName.trim().slice(0, 160)
        : ''
      : typeof body.legalName === 'string'
        ? body.legalName.trim().slice(0, 160)
        : '';

  const tradeNameRaw =
    type === 'PF'
      ? typeof body.commercialName === 'string'
        ? body.commercialName.trim().slice(0, 160)
        : ''
      : typeof body.tradeName === 'string'
        ? body.tradeName.trim().slice(0, 160)
        : '';

  const document =
    type === 'PF'
      ? typeof body.cpf === 'string'
        ? body.cpf.trim().slice(0, 32)
        : ''
      : typeof body.cnpj === 'string'
        ? body.cnpj.trim().slice(0, 32)
        : '';

  const taxRegime =
    type === 'PJ' &&
    typeof body.taxRegime === 'string' &&
    ['MEI', 'SIMPLES_NACIONAL', 'LUCRO_PRESUMIDO'].includes(body.taxRegime)
      ? body.taxRegime
      : type === 'PJ'
        ? 'SIMPLES_NACIONAL'
        : null;

  if (legalName.length < 2) {
    return errorJsonResponse(
      type === 'PF' ? 'Informe o nome completo.' : 'Informe a razão social.',
      'INVALID_COMPANY_NAME',
      400,
      request,
      env
    );
  }
  if (document.length < 11) {
    return errorJsonResponse(
      type === 'PF' ? 'CPF inválido.' : 'CNPJ inválido.',
      'INVALID_DOCUMENT',
      400,
      request,
      env
    );
  }

  const authoritativeTenantId = auth.claims.tenant_id!;
  const companyId = generateSecureToken('comp', 8);
  const nowIso = new Date().toISOString();

  await dbCheck.db
    .prepare(
      `INSERT INTO companies (
         id, tenant_id, owner_id, type, legal_name, trade_name, document, tax_regime,
         whatsapp, city_state, pix_key, active, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
    )
    .bind(
      companyId,
      authoritativeTenantId,
      actor.id,
      type,
      legalName,
      tradeNameRaw || null,
      document,
      taxRegime,
      whatsapp,
      cityState,
      pixKey || null,
      nowIso,
      nowIso
    )
    .run();

  const created = await dbCheck.db
    .prepare(
      `SELECT id, tenant_id, owner_id, type, legal_name, trade_name, document, tax_regime,
              whatsapp, city_state, pix_key, active, deleted_at, deleted_by, purge_after, purged_at,
              created_at, updated_at
       FROM companies WHERE id = ? AND tenant_id = ? LIMIT 1`
    )
    .bind(companyId, authoritativeTenantId)
    .first<CompanyDbRow>();

  return jsonResponse(
    {
      ok: true,
      company: created ? serializeCompanyDto(created) : null,
    },
    201,
    request,
    env
  );
});
