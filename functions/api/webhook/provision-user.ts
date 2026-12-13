import { bootstrapDatabase, recordAdminAuditLog } from '../_lib/bootstrap';
import {
  generateProvisionalPassword,
  generateSecureToken,
  hashPassword,
  verifyWebhookKey,
} from '../_lib/crypto';
import { resolvePublicAppOrigin } from '../_lib/totp';
import {
  errorJsonResponse,
  jsonResponse,
  optionsResponse,
  parseActiveModulesToAddonMap,
  requireDatabase,
  safeHandler,
  type Env,
  type PagesFunction,
} from '../_lib/types';

const TEMP_PASSWORD_TTL_MS = 72 * 60 * 60 * 1000;

export const onRequestOptions: PagesFunction<Env> = async ({ request, env }) =>
  optionsResponse(request, env);

/**
 * POST /api/webhook/provision-user
 * Protected by `env.WEBHOOK_API_KEY`.
 * Auto-bootstraps D1 if needed, generates a unique `tenant_id` and 72h single-use temp password,
 * requires first-access password change + Google Authenticator activation.
 */
export const onRequestPost: PagesFunction<Env> = safeHandler(async ({ request, env }) => {
  const dbCheck = requireDatabase(env, request);
  if (!dbCheck.ok) return dbCheck.response;

  const webhookAuth = verifyWebhookKey(request, env);
  if (!webhookAuth.ok) {
    return errorJsonResponse(webhookAuth.error, webhookAuth.code, webhookAuth.status, request, env);
  }

  await bootstrapDatabase(dbCheck.db, env);

  let body: {
    name?: unknown;
    email?: unknown;
    phone?: unknown;
    companyName?: unknown;
    companyType?: unknown;
    cityState?: unknown;
    planModules?: unknown;
    planName?: unknown;
    isTest?: unknown;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return errorJsonResponse('Payload JSON inválido.', 'INVALID_JSON', 400, request, env);
  }

  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const phone = typeof body.phone === 'string' ? body.phone.trim().slice(0, 32) : null;
  const companyName =
    typeof body.companyName === 'string' && body.companyName.trim().length > 0
      ? body.companyName.trim().slice(0, 120)
      : null;
  const companyType = body.companyType === 'PF' ? 'PF' : 'PJ';
  const cityState =
    typeof body.cityState === 'string' && body.cityState.trim().length > 0
      ? body.cityState.trim().slice(0, 80)
      : null;
  const planName =
    typeof body.planName === 'string' && body.planName.trim().length > 0
      ? body.planName.trim().slice(0, 100)
      : 'Plano Aceleração BuffeTech';
  const isTest = body.isTest === true ? 1 : 0;

  if (name.length < 2 || name.length > 120) {
    return errorJsonResponse('Nome do assinante inválido.', 'INVALID_NAME', 400, request, env);
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    return errorJsonResponse('E-mail do assinante inválido.', 'INVALID_EMAIL', 400, request, env);
  }

  const existing = await dbCheck.db
    .prepare('SELECT id FROM users WHERE email = ? LIMIT 1')
    .bind(email)
    .first<{ id: string }>();

  if (existing) {
    return jsonResponse(
      {
        ok: false,
        code: 'USER_ALREADY_EXISTS',
        error: 'Já existe uma conta provisionada para este e-mail.',
        userId: existing.id,
      },
      409,
      request,
      env
    );
  }

  const userId = generateSecureToken('usr', 9);
  const tenantId = generateSecureToken('tenant', 9);
  const provisionalPassword = generateProvisionalPassword();
  const passwordHash = await hashPassword(provisionalPassword);
  const tempExpiresAt = new Date(Date.now() + TEMP_PASSWORD_TTL_MS).toISOString();
  const activeModules = parseActiveModulesToAddonMap(body.planModules, false);

  await dbCheck.db
    .prepare(
      `INSERT INTO users (
         id, tenant_id, name, email, password_hash, role, phone,
         company_name, company_type, city_state,
         must_change_password, temp_password_expires_at, temp_password_used, is_test, totp_enabled,
         active_modules_json, subscription_status, plan_name, token_version
       ) VALUES (?, ?, ?, ?, ?, 'client', ?, ?, ?, ?, 1, ?, 0, ?, 0, ?, 'PENDENTE_PRIMEIRO_ACESSO', ?, 1)`
    )
    .bind(
      userId,
      tenantId,
      name,
      email,
      passwordHash,
      phone,
      companyName,
      companyType,
      cityState,
      tempExpiresAt,
      isTest,
      JSON.stringify(activeModules),
      planName
    )
    .run();

  await recordAdminAuditLog(dbCheck.db, {
    actorUserId: 'system-webhook',
    actorEmail: 'webhook@buffetech.com.br',
    actorRole: 'system',
    action: 'WEBHOOK_PROVISION_USER',
    targetUserId: userId,
    targetEmail: email,
    detail: `Assinante provisionado via webhook com senha temporária de 72h${isTest ? ' (teste)' : ''}.`,
  });

  const appUrl = resolvePublicAppOrigin(request, env).replace(/\/+$/, '');

  return jsonResponse(
    {
      ok: true,
      provisioned: true,
      userId,
      tenantId,
      name,
      email,
      phone,
      isTest: Boolean(isTest),
      provisionalPassword,
      tempPasswordExpiresAt: tempExpiresAt,
      mustChangePassword: true,
      activeModules,
      planName,
      loginUrl: `${appUrl}/login`,
    },
    201,
    request,
    env
  );
});
