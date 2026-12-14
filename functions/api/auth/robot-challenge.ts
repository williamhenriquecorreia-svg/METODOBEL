import { bootstrapDatabase } from '../_lib/bootstrap';
import { getClientIp } from '../_lib/crypto';
import { issueRobotChallenge, normalizeRobotAction } from '../_lib/robotChallenge';
import {
  errorJsonResponse,
  jsonResponse,
  optionsResponse,
  requireDatabase,
  safeHandler,
  type Env,
  type EventContext,
  type PagesFunction,
} from '../_lib/types';

export async function onRequestOptions(context: EventContext<Env>): Promise<Response> {
  return optionsResponse(context.request, context.env);
}

/**
 * POST /api/auth/robot-challenge
 * Issues a single-use, HMAC-signed Proof-of-Work challenge for `"login"` or `"forgot-password"`.
 * Rate-limited by IP + action and progressively adjusts difficulty based on recent failures.
 */
const handlePost: PagesFunction<Env> = safeHandler(async ({ request, env }) => {
  const dbCheck = requireDatabase(env, request);
  if (!dbCheck.ok) return dbCheck.response;

  await bootstrapDatabase(dbCheck.db, env);

  let body: { action?: unknown; email?: unknown };
  try {
    body = (await request.json()) as { action?: unknown; email?: unknown };
  } catch {
    return errorJsonResponse('Corpo JSON inválido.', 'INVALID_JSON', 400, request, env);
  }

  const action = normalizeRobotAction(body.action);
  if (!action) {
    return errorJsonResponse(
      'Ação de verificação anti-robô inválida.',
      'INVALID_ROBOT_ACTION',
      400,
      request,
      env
    );
  }

  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : undefined;
  const clientIp = getClientIp(request);

  const issued = await issueRobotChallenge(request, env, dbCheck.db, action, clientIp, email);
  if (!issued.ok) {
    return errorJsonResponse(issued.error, issued.code, issued.status, request, env);
  }

  return jsonResponse({ ok: true, ...issued.challenge }, 200, request, env);
});

export async function onRequestPost(context: EventContext<Env>): Promise<Response> {
  return handlePost(context);
}
