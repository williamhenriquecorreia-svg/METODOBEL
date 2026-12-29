import { bootstrapDatabase } from '../../_lib/bootstrap';
import { loadActorAuthRow, purgeExpiredDeletedCompanies } from '../../_lib/companyLifecycle';
import { requireAuth } from '../../_lib/crypto';
import { requireStepUpTotp } from '../../_lib/trustedDevices';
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
} from '../../_lib/types';

export const onRequestOptions: PagesFunction<Env> = async ({ request, env }) =>
  optionsResponse(request, env);

/**
 * POST /api/admin/deleted-companies/purge
 * Restricted strictly to `founder` (HTTP 403 otherwise).
 * Runs PII anonymization/purge for soft-deleted companies past the 30-day window.
 * Enforces step-up 2FA when executed from a trusted-device session.
 */
export const onRequestPost: PagesFunction<Env> = safeHandler(async ({ request, env }) => {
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

  let totpCode: unknown;
  try {
    const raw = await request.text();
    if (raw.trim()) {
      const parsed = JSON.parse(raw) as { totpCode?: unknown };
      totpCode = parsed.totpCode;
    }
  } catch {
    // empty/non-json body allowed when step-up window is active
  }

  const stepUp = await requireStepUpTotp(dbCheck.db, env, auth.claims, actor, totpCode, {
    actionLabel: 'expurgar operações excluídas há mais de 30 dias',
  });
  if (!stepUp.ok) {
    return errorJsonResponse(stepUp.error, stepUp.code, stepUp.status, request, env);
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
