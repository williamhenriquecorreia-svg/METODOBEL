import { verifyWebhookKey } from '../_lib/crypto';
import {
  ALL_ADDON_MODULES,
  jsonResponse,
  optionsResponse,
  type AddonModuleId,
  type Env,
  type PagesFunction,
} from '../_lib/types';

type AllowedSubscriptionStatus =
  | 'ATIVA'
  | 'TRIAL'
  | 'ATRASADA'
  | 'SUSPENSA'
  | 'PENDENTE_PRIMEIRO_ACESSO'
  | 'CANCELADA';

const VALID_STATUSES: AllowedSubscriptionStatus[] = [
  'ATIVA',
  'TRIAL',
  'ATRASADA',
  'SUSPENSA',
  'PENDENTE_PRIMEIRO_ACESSO',
  'CANCELADA',
];

const EVENT_TO_STATUS: Record<string, AllowedSubscriptionStatus> = {
  PAYMENT_CONFIRMED: 'ATIVA',
  SUBSCRIPTION_ACTIVATED: 'ATIVA',
  PAYMENT_OVERDUE: 'ATRASADA',
  SUBSCRIPTION_SUSPENDED: 'SUSPENSA',
  SUBSCRIPTION_CANCELLED: 'CANCELADA',
  TRIAL_STARTED: 'TRIAL',
};

interface ExistingUserRow {
  id: string;
  email: string;
  active_modules_json: string;
  subscription_status: AllowedSubscriptionStatus;
  plan_name: string;
}

export const onRequestOptions: PagesFunction<Env> = async ({ request, env }) =>
  optionsResponse(request, env);

/**
 * POST /api/webhook/module-subscription
 * Protected by `env.WEBHOOK_API_KEY`.
 * Updates `active_modules_json` and `subscription_status` in D1 based on billing events
 * (payment confirmed, overdue, suspended, cancelled, or add-on module upgrade/downgrade).
 */
export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const webhookAuth = verifyWebhookKey(request, env);
  if (!webhookAuth.ok) {
    return jsonResponse({ error: webhookAuth.error }, webhookAuth.status, request, env);
  }

  let body: {
    userId?: unknown;
    email?: unknown;
    eventType?: unknown;
    subscriptionStatus?: unknown;
    planModules?: unknown;
    enableModules?: unknown;
    disableModules?: unknown;
    planName?: unknown;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return jsonResponse({ error: 'Payload JSON inválido.' }, 400, request, env);
  }

  const userId = typeof body.userId === 'string' ? body.userId.trim() : '';
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';

  if (!userId && !email) {
    return jsonResponse(
      { error: 'Informe userId ou email para identificar o assinante.' },
      400,
      request,
      env
    );
  }

  const user = userId
    ? await env.DB.prepare(
        `SELECT id, email, active_modules_json, subscription_status, plan_name
         FROM users WHERE id = ? LIMIT 1`
      )
        .bind(userId)
        .first<ExistingUserRow>()
    : await env.DB.prepare(
        `SELECT id, email, active_modules_json, subscription_status, plan_name
         FROM users WHERE email = ? LIMIT 1`
      )
        .bind(email)
        .first<ExistingUserRow>();

  if (!user) {
    return jsonResponse({ error: 'Assinante não encontrado no D1.' }, 404, request, env);
  }

  let nextModules: Record<AddonModuleId, boolean> = {
    financeiro: false,
    juridico: false,
    comercial: false,
    operacional: false,
    equipe: false,
    acervo: false,
  };
  try {
    const parsed = JSON.parse(user.active_modules_json || '{}') as Record<string, unknown>;
    for (const mod of ALL_ADDON_MODULES) {
      nextModules[mod] = Boolean(parsed[mod]);
    }
  } catch {
    // start from defaults
  }

  // Full replacement if `planModules` is provided
  if (Array.isArray(body.planModules)) {
    nextModules = {
      financeiro: false,
      juridico: false,
      comercial: false,
      operacional: false,
      equipe: false,
      acervo: false,
    };
    for (const mod of body.planModules) {
      if (typeof mod === 'string' && ALL_ADDON_MODULES.includes(mod as AddonModuleId)) {
        nextModules[mod as AddonModuleId] = true;
      }
    }
  } else if (body.planModules && typeof body.planModules === 'object') {
    const map = body.planModules as Record<string, unknown>;
    for (const mod of ALL_ADDON_MODULES) {
      if (mod in map) {
        nextModules[mod] = Boolean(map[mod]);
      }
    }
  }

  // Incremental toggles if `enableModules` / `disableModules` arrays are provided
  if (Array.isArray(body.enableModules)) {
    for (const mod of body.enableModules) {
      if (typeof mod === 'string' && ALL_ADDON_MODULES.includes(mod as AddonModuleId)) {
        nextModules[mod as AddonModuleId] = true;
      }
    }
  }
  if (Array.isArray(body.disableModules)) {
    for (const mod of body.disableModules) {
      if (typeof mod === 'string' && ALL_ADDON_MODULES.includes(mod as AddonModuleId)) {
        nextModules[mod as AddonModuleId] = false;
      }
    }
  }

  let nextStatus: AllowedSubscriptionStatus = user.subscription_status;
  if (
    typeof body.subscriptionStatus === 'string' &&
    VALID_STATUSES.includes(body.subscriptionStatus as AllowedSubscriptionStatus)
  ) {
    nextStatus = body.subscriptionStatus as AllowedSubscriptionStatus;
  } else if (typeof body.eventType === 'string' && body.eventType in EVENT_TO_STATUS) {
    nextStatus = EVENT_TO_STATUS[body.eventType];
  }

  const nextPlanName =
    typeof body.planName === 'string' && body.planName.trim().length > 0
      ? body.planName.trim().slice(0, 100)
      : user.plan_name;

  await env.DB.prepare(
    `UPDATE users
     SET active_modules_json = ?,
         subscription_status = ?,
         plan_name = ?,
         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
     WHERE id = ?`
  )
    .bind(JSON.stringify(nextModules), nextStatus, nextPlanName, user.id)
    .run();

  return jsonResponse(
    {
      updated: true,
      userId: user.id,
      email: user.email,
      subscriptionStatus: nextStatus,
      planName: nextPlanName,
      activeModules: nextModules,
    },
    200,
    request,
    env
  );
};
