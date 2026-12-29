import { bootstrapDatabase, recordAdminAuditLog } from '../_lib/bootstrap';
import { requireAuth } from '../_lib/crypto';
import {
  deleteAllMarkedTestData,
  generateTestDataBatch,
  getTestDataStatus,
  loadMarkedTestDataBundle,
} from '../_lib/testDataGenerator';
import { requireStepUpTotp } from '../_lib/trustedDevices';
import {
  errorJsonResponse,
  isAdminRole,
  jsonResponse,
  normalizeUserRole,
  optionsResponse,
  requireDatabase,
  safeHandler,
  type Env,
  type PagesFunction,
} from '../_lib/types';

export const TEST_DATA_DELETE_CONFIRMATION_PHRASE = 'APAGAR DADOS DE TESTE';

interface AdminActorRow {
  id: string;
  tenant_id: string;
  email: string;
  name: string;
  role: string;
  token_version: number;
  is_test: number;
  totp_enabled: number;
  totp_secret_enc: string | null;
  totp_last_step: number | null;
  last_totp_verified_at: string | null;
}

export async function onRequestOptions(
  context: Parameters<PagesFunction<Env>>[0]
): Promise<Response> {
  return optionsResponse(context.request, context.env);
}

/**
 * Strictly allows ONLY `founder` or real `master_admin` (`is_test = 0`).
 * Clients, team members, and test admins (`is_test = 1`) receive HTTP 403 + audit log.
 */
async function requireRealAdminActor(request: Request, env: Env) {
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

  const actor = await dbCheck.db
    .prepare(
      `SELECT id, tenant_id, email, name, role, COALESCE(token_version, 0) AS token_version,
              COALESCE(is_test, 0) AS is_test,
              totp_enabled, totp_secret_enc, totp_last_step, last_totp_verified_at
       FROM users WHERE id = ? LIMIT 1`
    )
    .bind(auth.claims.sub)
    .first<AdminActorRow>();

  const normalizedRole = actor ? normalizeUserRole(actor.role, actor.email) : 'client';
  const isAllowed =
    Boolean(actor) &&
    isAdminRole(normalizedRole, actor!.email) &&
    (normalizedRole === 'founder' || Number(actor!.is_test) === 0);

  if (!actor || !isAllowed) {
    await recordAdminAuditLog(dbCheck.db, {
      actorUserId: actor?.id || auth.claims.sub,
      actorEmail: actor?.email || auth.claims.email,
      actorRole: normalizedRole,
      action: 'TEST_DATA_ACCESS_DENIED',
      detail: `Tentativa bloqueada (${request.method} /api/admin/test-data) por perfil sem permissão (is_test=${Number(actor?.is_test ?? 0)}).`,
    }).catch(() => undefined);

    return {
      ok: false as const,
      response: errorJsonResponse(
        'Acesso restrito ao Fundador e Administrador Mestre real.',
        'REAL_ADMIN_ONLY',
        403,
        request,
        env
      ),
    };
  }

  return {
    ok: true as const,
    db: dbCheck.db,
    actor,
    actorRole: normalizedRole,
    claims: auth.claims,
  };
}

/**
 * GET /api/admin/test-data
 * Returns current test-data batch status, per-operation & per-module counts, KPI summary,
 * and (when `?includeData=1`) the full marked bundle for syncing screens.
 */
const handleGet: PagesFunction<Env> = safeHandler(async ({ request, env }) => {
  const check = await requireRealAdminActor(request, env);
  if (!check.ok) return check.response;

  const url = new URL(request.url);
  const includeData = url.searchParams.get('includeData') === '1';

  const status = await getTestDataStatus(check.db);
  const bundle = includeData && status.exists ? await loadMarkedTestDataBundle(check.db) : null;

  return jsonResponse(
    {
      ok: true,
      status,
      ...(includeData ? { bundle } : {}),
    },
    200,
    request,
    env
  );
});

export async function onRequestGet(
  context: Parameters<PagesFunction<Env>>[0]
): Promise<Response> {
  return handleGet(context);
}

/**
 * POST /api/admin/test-data
 * Body: `{ mode?: 'generate' | 'recreate' }`
 * - `generate` (default): strictly idempotent — never duplicates if a batch already exists.
 * - `recreate`: deletes ONLY `is_test_data = 1` records and generates a fresh PF/PJ batch.
 */
const handlePost: PagesFunction<Env> = safeHandler(async ({ request, env }) => {
  const check = await requireRealAdminActor(request, env);
  if (!check.ok) return check.response;

  let body: { mode?: unknown } = {};
  try {
    const raw = await request.text();
    if (raw.trim()) {
      body = JSON.parse(raw) as { mode?: unknown };
    }
  } catch {
    return errorJsonResponse('Corpo JSON inválido.', 'INVALID_JSON', 400, request, env);
  }

  const mode = body.mode === 'recreate' ? 'recreate' : 'generate';
  const currentStatus = await getTestDataStatus(check.db);

  if (mode === 'generate' && currentStatus.exists) {
    const existingBundle = await loadMarkedTestDataBundle(check.db);
    return jsonResponse(
      {
        ok: true,
        alreadyExists: true,
        created: false,
        recreated: false,
        message: 'Os dados de teste PF/PJ já existem. Use "Recriar dados de teste" para substituir o lote atual.',
        status: currentStatus,
        bundle: existingBundle,
      },
      200,
      request,
      env
    );
  }

  let previousRemoved = 0;
  if (mode === 'recreate' && currentStatus.exists) {
    const deleted = await deleteAllMarkedTestData(check.db);
    previousRemoved = deleted.totalRemoved;
  }

  const generated = await generateTestDataBatch(check.db, {
    id: check.actor.id,
    tenant_id: check.actor.tenant_id,
  });

  await recordAdminAuditLog(check.db, {
    actorUserId: check.actor.id,
    actorEmail: check.actor.email,
    actorRole: check.actorRole,
    action: mode === 'recreate' ? 'TEST_DATA_RECREATED' : 'TEST_DATA_GENERATED',
    detail: `Lote ${generated.batchId} (${generated.status.totalMarkedRecords} registros marcados com is_test_data=1 nas operações TESTE PF e TESTE PJ${previousRemoved > 0 ? `; lote anterior removido: ${previousRemoved} registros` : ''}).`,
  });

  return jsonResponse(
    {
      ok: true,
      alreadyExists: false,
      created: mode === 'generate',
      recreated: mode === 'recreate',
      batchId: generated.batchId,
      previousRemoved,
      status: generated.status,
      bundle: generated.bundle,
    },
    201,
    request,
    env
  );
});

export async function onRequestPost(
  context: Parameters<PagesFunction<Env>>[0]
): Promise<Response> {
  return handlePost(context);
}

/**
 * DELETE /api/admin/test-data
 * Requires:
 *  1) `confirmationText === 'APAGAR DADOS DE TESTE'`
 *  2) Fresh 6-digit Google Authenticator `totpCode` of the authenticated founder / real master_admin
 *     (ALWAYS required, even on a trusted device or recent TOTP login).
 * Deletes ONLY records with `is_test_data = 1` in FK order. Never touches real records.
 */
const handleDelete: PagesFunction<Env> = safeHandler(async ({ request, env }) => {
  const check = await requireRealAdminActor(request, env);
  if (!check.ok) return check.response;

  let body: { confirmationText?: unknown; totpCode?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return errorJsonResponse('Corpo JSON inválido.', 'INVALID_JSON', 400, request, env);
  }

  const confirmationText =
    typeof body.confirmationText === 'string' ? body.confirmationText.trim() : '';
  if (confirmationText !== TEST_DATA_DELETE_CONFIRMATION_PHRASE) {
    return errorJsonResponse(
      `Digite exatamente "${TEST_DATA_DELETE_CONFIRMATION_PHRASE}" para confirmar a exclusão dos dados de teste.`,
      'CONFIRMATION_REQUIRED',
      400,
      request,
      env
    );
  }

  const providedTotp =
    typeof body.totpCode === 'string' ? body.totpCode.replace(/\s+/g, '') : '';
  if (!providedTotp) {
    return errorJsonResponse(
      'Informe o código atual de 6 dígitos do Google Authenticator para apagar os dados de teste.',
      'TOTP_STEP_UP_REQUIRED',
      403,
      request,
      env
    );
  }

  const stepUp = await requireStepUpTotp(
    check.db,
    env,
    check.claims,
    {
      id: check.actor.id,
      email: check.actor.email,
      role: check.actorRole,
      token_version: check.actor.token_version,
      totp_enabled: check.actor.totp_enabled,
      totp_secret_enc: check.actor.totp_secret_enc,
      totp_last_step: check.actor.totp_last_step,
      last_totp_verified_at: check.actor.last_totp_verified_at,
    },
    providedTotp,
    { actionLabel: 'DELETE_TEST_DATA', alwaysRequireCode: true }
  );

  if (!stepUp.ok) {
    return errorJsonResponse(stepUp.error, stepUp.code, stepUp.status, request, env);
  }

  const deletion = await deleteAllMarkedTestData(check.db);
  const statusAfter = await getTestDataStatus(check.db);

  await recordAdminAuditLog(check.db, {
    actorUserId: check.actor.id,
    actorEmail: check.actor.email,
    actorRole: check.actorRole,
    action: 'TEST_DATA_DELETED',
    detail: `Exclusão confirmada de ${deletion.totalRemoved} registro(s) com is_test_data=1 (empresas: ${deletion.removedByTable.companies}, clientes: ${deletion.removedByTable.clients}, eventos: ${deletion.removedByTable.events}, cobranças: ${deletion.removedByTable.charges}, despesas: ${deletion.removedByTable.expenses}, contratos: ${deletion.removedByTable.contracts}, propostas: ${deletion.removedByTable.proposals}, acervo: ${deletion.removedByTable.inventory_items}, equipe: ${deletion.removedByTable.freelancers}). Nenhum dado real afetado.`,
  });

  return jsonResponse(
    {
      ok: true,
      deleted: true,
      removedByTable: deletion.removedByTable,
      totalRemoved: deletion.totalRemoved,
      status: statusAfter,
    },
    200,
    request,
    env
  );
});

export async function onRequestDelete(
  context: Parameters<PagesFunction<Env>>[0]
): Promise<Response> {
  return handleDelete(context);
}
