import {
  generateProvisionalPassword,
  generateSecureToken,
  hashPassword,
  verifyWebhookKey,
} from '../_lib/crypto';
import {
  ALL_ADDON_MODULES,
  errorJsonResponse,
  jsonResponse,
  optionsResponse,
  requireDatabase,
  safeHandler,
  type AddonModuleId,
  type Env,
  type PagesFunction,
} from '../_lib/types';

function normalizeModulesMap(planModules: unknown): Record<AddonModuleId, boolean> {
  const result: Record<AddonModuleId, boolean> = {
    financeiro: false,
    juridico: false,
    comercial: false,
    operacional: false,
    equipe: false,
    acervo: false,
  };

  if (Array.isArray(planModules)) {
    for (const item of planModules) {
      if (typeof item === 'string' && ALL_ADDON_MODULES.includes(item as AddonModuleId)) {
        result[item as AddonModuleId] = true;
      }
    }
  } else if (planModules && typeof planModules === 'object') {
    const obj = planModules as Record<string, unknown>;
    for (const mod of ALL_ADDON_MODULES) {
      result[mod] = Boolean(obj[mod]);
    }
  }

  return result;
}

export const onRequestOptions: PagesFunction<Env> = async ({ request, env }) =>
  optionsResponse(request, env);

/**
 * POST /api/webhook/provision-user
 * Protected by `env.WEBHOOK_API_KEY`.
 * Receives `{ name, email, phone, planModules, planName }` from checkout/marketing site,
 * generates a CSPRNG provisional password, stores Web Crypto PBKDF2 hash in D1 with
 * `must_change_password = 1`, and returns onboarding credentials for automated delivery.
 */
export const onRequestPost: PagesFunction<Env> = safeHandler(async ({ request, env }) => {
  const dbCheck = requireDatabase(env, request);
  if (!dbCheck.ok) return dbCheck.response;

  const webhookAuth = verifyWebhookKey(request, env);
  if (!webhookAuth.ok) {
    return errorJsonResponse(webhookAuth.error, webhookAuth.code, webhookAuth.status, request, env);
  }

  let body: {
    name?: unknown;
    email?: unknown;
    phone?: unknown;
    planModules?: unknown;
    planName?: unknown;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return errorJsonResponse('Payload JSON inválido.', 'INVALID_JSON', 400, request, env);
  }

  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const phone = typeof body.phone === 'string' ? body.phone.trim().slice(0, 32) : null;
  const planName =
    typeof body.planName === 'string' && body.planName.trim().length > 0
      ? body.planName.trim().slice(0, 100)
      : 'Plano Aceleração BuffeTech';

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
  const provisionalPassword = generateProvisionalPassword();
  const passwordHash = await hashPassword(provisionalPassword);
  const activeModules = normalizeModulesMap(body.planModules);

  await dbCheck.db
    .prepare(
      `INSERT INTO users (
         id, name, email, password_hash, role, phone,
         must_change_password, active_modules_json, subscription_status, plan_name
       ) VALUES (?, ?, ?, ?, 'CLIENT', ?, 1, ?, 'PENDENTE_PRIMEIRO_ACESSO', ?)`
    )
    .bind(userId, name, email, passwordHash, phone, JSON.stringify(activeModules), planName)
    .run();

  const appUrl = (env.APP_URL || 'https://app.buffetech.com.br').replace(/\/+$/, '');

  return jsonResponse(
    {
      ok: true,
      provisioned: true,
      userId,
      name,
      email,
      phone,
      provisionalPassword,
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
