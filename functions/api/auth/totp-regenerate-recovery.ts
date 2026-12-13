import { USER_AUTH_SELECT_COLUMNS, type AuthUserRow } from '../_lib/auth-helpers';
import { bootstrapDatabase, recordAdminAuditLog } from '../_lib/bootstrap';
import { generateSecureToken, requireAuth, verifyPassword } from '../_lib/crypto';
import {
  decryptTotpSecret,
  generateRecoveryCodes,
  hashSaltedToken,
  normalizeRecoveryCode,
  requireTotpEncryptionKey,
  verifyTotpCode,
} from '../_lib/totp';
import {
  errorJsonResponse,
  jsonResponse,
  normalizeUserRole,
  optionsResponse,
  requireDatabase,
  safeHandler,
  type Env,
  type PagesFunction,
} from '../_lib/types';

export const onRequestOptions: PagesFunction<Env> = async ({ request, env }) =>
  optionsResponse(request, env);

/**
 * POST /api/auth/totp-regenerate-recovery
 * Requires `full` JWT + current password + current 6-digit TOTP code.
 * Replaces all existing recovery codes with 10 fresh single-use codes.
 */
export const onRequestPost: PagesFunction<Env> = safeHandler(async ({ request, env }) => {
  const dbCheck = requireDatabase(env, request);
  if (!dbCheck.ok) return dbCheck.response;

  await bootstrapDatabase(dbCheck.db, env);

  const auth = await requireAuth(request, env, { allowedScopes: ['full'] });
  if (!auth.ok) {
    return errorJsonResponse(auth.error, auth.code, auth.status, request, env);
  }

  let encKey: string;
  try {
    encKey = requireTotpEncryptionKey(env);
  } catch {
    return errorJsonResponse(
      'Chave TOTP_ENCRYPTION_KEY não configurada nas variáveis secretas do Cloudflare Pages.',
      'MISSING_TOTP_ENCRYPTION_KEY',
      500,
      request,
      env
    );
  }

  let body: { currentPassword?: unknown; totpCode?: unknown };
  try {
    body = (await request.json()) as { currentPassword?: unknown; totpCode?: unknown };
  } catch {
    return errorJsonResponse('Corpo JSON inválido.', 'INVALID_JSON', 400, request, env);
  }

  const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
  const totpCode = typeof body.totpCode === 'string' ? body.totpCode.trim() : '';

  if (!currentPassword || !totpCode) {
    return errorJsonResponse(
      'Informe sua senha atual e o código atual do Google Authenticator.',
      'CONFIRMATION_REQUIRED',
      400,
      request,
      env
    );
  }

  const user = await dbCheck.db
    .prepare(`SELECT ${USER_AUTH_SELECT_COLUMNS} FROM users WHERE id = ? LIMIT 1`)
    .bind(auth.claims.sub)
    .first<AuthUserRow>();

  if (!user || !user.totp_secret_enc || Number(user.totp_enabled) !== 1) {
    return errorJsonResponse('Autenticador 2FA não está ativo.', 'TOTP_NOT_ENABLED', 400, request, env);
  }

  const passOk = await verifyPassword(currentPassword, user.password_hash);
  if (!passOk) {
    return errorJsonResponse('Senha atual incorreta.', 'INVALID_CURRENT_PASSWORD', 401, request, env);
  }

  const secret = await decryptTotpSecret(user.totp_secret_enc, encKey);
  const check = await verifyTotpCode(secret, totpCode, 1);
  if (
    !check.valid ||
    check.matchedStep === null ||
    (user.totp_last_step !== null && check.matchedStep <= Number(user.totp_last_step))
  ) {
    return errorJsonResponse(
      'Código do Google Authenticator inválido ou já utilizado.',
      'INVALID_TOTP_CODE',
      401,
      request,
      env
    );
  }

  const recoveryCodes = generateRecoveryCodes(10);
  const insertStatements = await Promise.all(
    recoveryCodes.map(async (rc) => {
      const codeHash = await hashSaltedToken(normalizeRecoveryCode(rc));
      return dbCheck.db
        .prepare(`INSERT INTO recovery_codes (id, user_id, code_hash) VALUES (?, ?, ?)`)
        .bind(generateSecureToken('rc', 9), user.id, codeHash);
    })
  );

  await dbCheck.db.batch([
    dbCheck.db
      .prepare(
        `UPDATE users SET totp_last_step = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?`
      )
      .bind(check.matchedStep, user.id),
    dbCheck.db.prepare(`DELETE FROM recovery_codes WHERE user_id = ?`).bind(user.id),
    ...insertStatements,
  ]);

  const appRole = normalizeUserRole(user.role, user.email);
  await recordAdminAuditLog(dbCheck.db, {
    actorUserId: user.id,
    actorEmail: user.email,
    actorRole: appRole,
    action: 'RECOVERY_CODES_REGENERATED',
    targetUserId: user.id,
    targetEmail: user.email,
    detail: 'Usuário regenerou 10 novos códigos de recuperação 2FA em Configurações.',
  });

  return jsonResponse({ ok: true, recoveryCodes }, 200, request, env);
});
