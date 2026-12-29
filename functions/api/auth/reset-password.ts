import {
  USER_AUTH_SELECT_COLUMNS,
  validateNewPasswordPolicy,
  type AuthUserRow,
} from '../_lib/auth-helpers';
import { bootstrapDatabase, recordAdminAuditLog } from '../_lib/bootstrap';
import {
  getClientIp,
  hashPassword,
  sha256Hex,
  verifyPassword,
} from '../_lib/crypto';
import { checkRateLimitStatus, clearRateLimit, recordRateLimitAttempt } from '../_lib/totp';
import { revokeAllTrustedDevicesForUser } from '../_lib/trustedDevices';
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

const RESET_IP_WINDOW_MS = 15 * 60 * 1000;
const RESET_IP_MAX_ATTEMPTS = 12;

export async function onRequestOptions(context: EventContext<Env>): Promise<Response> {
  return optionsResponse(context.request, context.env);
}

/**
 * POST /api/auth/reset-password
 * Consumes a 30-min single-use password reset token.
 * Validates 12+ char policy, overwrites password, invalidates all open reset tokens & sessions,
 * clears login lockout, and NEVER skips Google Authenticator 2FA.
 */
const handlePost: PagesFunction<Env> = safeHandler(async ({ request, env }) => {
  const dbCheck = requireDatabase(env, request);
  if (!dbCheck.ok) return dbCheck.response;

  await bootstrapDatabase(dbCheck.db, env);

  const clientIp = getClientIp(request);
  const ipBucket = `reset_ip:${clientIp}`;
  const ipLimit = await checkRateLimitStatus(dbCheck.db, ipBucket, RESET_IP_WINDOW_MS);
  if (ipLimit.blocked) {
    return errorJsonResponse(
      'Muitas tentativas de redefinição. Aguarde alguns minutos.',
      'RATE_LIMIT_EXCEEDED',
      429,
      request,
      env
    );
  }

  let body: { token?: unknown; newPassword?: unknown };
  try {
    body = (await request.json()) as { token?: unknown; newPassword?: unknown };
  } catch {
    return errorJsonResponse('Corpo JSON inválido.', 'INVALID_JSON', 400, request, env);
  }

  const rawToken = typeof body.token === 'string' ? body.token.trim() : '';
  const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';

  if (!rawToken || rawToken.length < 16) {
    await recordRateLimitAttempt(
      dbCheck.db,
      ipBucket,
      RESET_IP_MAX_ATTEMPTS,
      RESET_IP_WINDOW_MS,
      RESET_IP_WINDOW_MS
    );
    return errorJsonResponse(
      'Link de redefinição inválido ou expirado.',
      'INVALID_RESET_TOKEN',
      400,
      request,
      env
    );
  }

  const tokenHash = await sha256Hex(rawToken);
  const resetRow = await dbCheck.db
    .prepare(
      `SELECT id, user_id, expires_at, used_at
       FROM password_reset_tokens WHERE token_hash = ? LIMIT 1`
    )
    .bind(tokenHash)
    .first<{ id: string; user_id: string; expires_at: string; used_at: string | null }>();

  const nowMs = Date.now();
  if (!resetRow || resetRow.used_at || Date.parse(resetRow.expires_at) <= nowMs) {
    await recordRateLimitAttempt(
      dbCheck.db,
      ipBucket,
      RESET_IP_MAX_ATTEMPTS,
      RESET_IP_WINDOW_MS,
      RESET_IP_WINDOW_MS
    );
    return errorJsonResponse(
      'Este link de redefinição já foi utilizado ou expirou. Solicite uma nova alteração.',
      'EXPIRED_OR_USED_RESET_TOKEN',
      400,
      request,
      env
    );
  }

  const user = await dbCheck.db
    .prepare(`SELECT ${USER_AUTH_SELECT_COLUMNS} FROM users WHERE id = ? LIMIT 1`)
    .bind(resetRow.user_id)
    .first<AuthUserRow>();

  if (!user) {
    return errorJsonResponse('Conta não encontrada.', 'USER_NOT_FOUND', 404, request, env);
  }

  const policy = validateNewPasswordPolicy(newPassword, user.email);
  if (!policy.ok) {
    return errorJsonResponse(policy.error, policy.code, 400, request, env);
  }

  const sameAsCurrent = await verifyPassword(newPassword, user.password_hash);
  if (sameAsCurrent) {
    return errorJsonResponse(
      'A nova senha deve ser diferente da senha anterior.',
      'PASSWORD_REUSE_FORBIDDEN',
      400,
      request,
      env
    );
  }

  const newHash = await hashPassword(newPassword);
  const nextTokenVersion = Number(user.token_version ?? 1) + 1;
  const nowIso = new Date(nowMs).toISOString();

  await dbCheck.db.batch([
    dbCheck.db
      .prepare(
        `UPDATE users
         SET password_hash = ?,
             must_change_password = 0,
             temp_password_used = 1,
             temp_password_expires_at = NULL,
             failed_login_attempts = 0,
             login_locked_until = NULL,
             token_version = ?,
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ?`
      )
      .bind(newHash, nextTokenVersion, user.id),
    dbCheck.db
      .prepare(
        `UPDATE password_reset_tokens
         SET used_at = ?
         WHERE user_id = ? AND used_at IS NULL`
      )
      .bind(nowIso, user.id),
    dbCheck.db
      .prepare(
        `UPDATE totp_challenges
         SET consumed_at = ?
         WHERE user_id = ? AND consumed_at IS NULL`
      )
      .bind(nowIso, user.id),
  ]);

  await clearRateLimit(dbCheck.db, ipBucket);

  const appRole = normalizeUserRole(user.role, user.email);
  await revokeAllTrustedDevicesForUser(dbCheck.db, user.id, 'redefinição de senha concluída.', {
    actorUserId: user.id,
    actorEmail: user.email,
    actorRole: appRole,
    targetEmail: user.email,
  });

  await recordAdminAuditLog(dbCheck.db, {
    actorUserId: user.id,
    actorEmail: user.email,
    actorRole: appRole,
    action: 'PASSWORD_RESET_COMPLETED',
    targetUserId: user.id,
    targetEmail: user.email,
    detail:
      'Senha redefinida via token seguro de uso único; sessões e dispositivos confiáveis anteriores encerrados. 2FA continua obrigatório.',
  });

  return jsonResponse(
    {
      ok: true,
      message:
        'Senha redefinida com sucesso. Faça login com sua nova senha e o código do Google Authenticator.',
    },
    200,
    request,
    env
  );
});

export async function onRequestPost(context: EventContext<Env>): Promise<Response> {
  return handlePost(context);
}
