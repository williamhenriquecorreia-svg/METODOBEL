import { USER_AUTH_SELECT_COLUMNS, type AuthUserRow } from '../_lib/auth-helpers';
import { bootstrapDatabase, recordAdminAuditLog } from '../_lib/bootstrap';
import { generateSecureToken, getClientIp, sha256Hex } from '../_lib/crypto';
import { verifyRobotChallengeProof } from '../_lib/robotChallenge';
import {
  checkRateLimitStatus,
  recordRateLimitAttempt,
  resolvePublicAppOrigin,
  sendTransactionalResetEmail,
} from '../_lib/totp';
import {
  errorJsonResponse,
  jsonResponse,
  normalizeUserRole,
  optionsResponse,
  requireDatabase,
  safeHandler,
  type Env,
  type EventContext,
  type PagesFunction,
} from '../_lib/types';

const FORGOT_IP_WINDOW_MS = 15 * 60 * 1000;
const FORGOT_IP_MAX_ATTEMPTS = 10;
const RESET_COOLDOWN_MS = 15 * 60 * 1000;
const RESET_TOKEN_TTL_MS = 30 * 60 * 1000;

const GENERIC_FORGOT_RESPONSE =
  'Se o e-mail informado estiver cadastrado, enviaremos um link para alterar a senha nos próximos instantes.';

export async function onRequestOptions(context: EventContext<Env>): Promise<Response> {
  return optionsResponse(context.request, context.env);
}

/**
 * POST /api/auth/forgot-password
 * Public endpoint requiring valid native anti-bot Proof-of-Work (`forgot-password` action).
 * Throttles reset emails to max 1 every 15 minutes per account and always returns
 * the same generic response whether the email exists or not.
 */
const handlePost: PagesFunction<Env> = safeHandler(async ({ request, env }) => {
  const dbCheck = requireDatabase(env, request);
  if (!dbCheck.ok) return dbCheck.response;

  await bootstrapDatabase(dbCheck.db, env);

  const clientIp = getClientIp(request);
  const ipBucket = `forgot_ip:${clientIp}`;
  const ipLimit = await checkRateLimitStatus(dbCheck.db, ipBucket, FORGOT_IP_WINDOW_MS);
  if (ipLimit.blocked) {
    const minutes = Math.max(1, Math.ceil(ipLimit.retryAfterSeconds / 60));
    return errorJsonResponse(
      `Muitas solicitações de recuperação. Aguarde ${minutes} minuto(s) e tente novamente.`,
      'RATE_LIMIT_EXCEEDED',
      429,
      request,
      env
    );
  }

  let body: { email?: unknown; robotProof?: unknown };
  try {
    body = (await request.json()) as { email?: unknown; robotProof?: unknown };
  } catch {
    return errorJsonResponse('Corpo JSON inválido.', 'INVALID_JSON', 400, request, env);
  }

  const robotCheck = await verifyRobotChallengeProof(
    request,
    env,
    dbCheck.db,
    body.robotProof,
    'forgot-password',
    clientIp
  );
  if (!robotCheck.ok) {
    return errorJsonResponse(
      robotCheck.error,
      robotCheck.code,
      robotCheck.status,
      request,
      env
    );
  }

  await recordRateLimitAttempt(
    dbCheck.db,
    ipBucket,
    FORGOT_IP_MAX_ATTEMPTS,
    FORGOT_IP_WINDOW_MS,
    FORGOT_IP_WINDOW_MS
  );

  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return jsonResponse({ ok: true, message: GENERIC_FORGOT_RESPONSE }, 200, request, env);
  }

  const user = await dbCheck.db
    .prepare(
      `SELECT ${USER_AUTH_SELECT_COLUMNS}
       FROM users
       WHERE LOWER(TRIM(email)) = ?
       ORDER BY totp_enabled DESC, created_at ASC
       LIMIT 1`
    )
    .bind(email)
    .first<AuthUserRow>();

  if (!user) {
    return jsonResponse({ ok: true, message: GENERIC_FORGOT_RESPONSE }, 200, request, env);
  }

  const nowMs = Date.now();
  const lastSentMs = user.last_reset_email_sent_at
    ? Date.parse(user.last_reset_email_sent_at)
    : 0;
  const canSend =
    !Number.isFinite(lastSentMs) || lastSentMs === 0 || nowMs - lastSentMs >= RESET_COOLDOWN_MS;

  if (!canSend) {
    return jsonResponse({ ok: true, message: GENERIC_FORGOT_RESPONSE }, 200, request, env);
  }

  const rawResetToken = generateSecureToken('rst', 24);
  const tokenHash = await sha256Hex(rawResetToken);
  const expiresAtIso = new Date(nowMs + RESET_TOKEN_TTL_MS).toISOString();
  const sentAtIso = new Date(nowMs).toISOString();

  await dbCheck.db.batch([
    dbCheck.db
      .prepare(
        `INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at)
         VALUES (?, ?, ?, ?)`
      )
      .bind(generateSecureToken('prt', 9), user.id, tokenHash, expiresAtIso),
    dbCheck.db
      .prepare(`UPDATE users SET last_reset_email_sent_at = ? WHERE id = ?`)
      .bind(sentAtIso, user.id),
  ]);

  const origin = resolvePublicAppOrigin(request, env);
  const resetUrl = `${origin}/redefinir-senha?token=${encodeURIComponent(rawResetToken)}`;
  const delivery = await sendTransactionalResetEmail(dbCheck.db, env, {
    userId: user.id,
    email: user.email,
    name: user.name,
    resetUrl,
    reason: 'FORGOT_PASSWORD',
  });

  const appRole = normalizeUserRole(user.role, user.email);
  await recordAdminAuditLog(dbCheck.db, {
    actorUserId: user.id,
    actorEmail: user.email,
    actorRole: appRole,
    action:
      delivery.status === 'SENT'
        ? 'FORGOT_PASSWORD_EMAIL_SENT'
        : delivery.status === 'PENDING_CONFIG'
          ? 'FORGOT_PASSWORD_EMAIL_PENDING_CONFIG'
          : 'FORGOT_PASSWORD_EMAIL_FAILED',
    targetUserId: user.id,
    targetEmail: user.email,
    detail: `Solicitação "Esqueci minha senha" registrada com status ${delivery.status}.`,
  });

  return jsonResponse({ ok: true, message: GENERIC_FORGOT_RESPONSE }, 200, request, env);
});

export async function onRequestPost(context: EventContext<Env>): Promise<Response> {
  return handlePost(context);
}
