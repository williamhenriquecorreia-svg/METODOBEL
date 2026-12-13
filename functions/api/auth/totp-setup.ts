import { USER_AUTH_SELECT_COLUMNS, type AuthUserRow } from '../_lib/auth-helpers';
import { bootstrapDatabase } from '../_lib/bootstrap';
import { requireAuth, verifyPassword } from '../_lib/crypto';
import {
  buildOtpAuthUri,
  decryptTotpSecret,
  encryptTotpSecret,
  generateTotpSecret,
  requireTotpEncryptionKey,
  verifyTotpCode,
} from '../_lib/totp';
import {
  errorJsonResponse,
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
 * POST /api/auth/totp-setup
 * Generates a pending RFC 6238 secret encrypted with AES-256-GCM (`totp_pending_enc`)
 * and returns the `otpauth://` URI + manual key so the frontend renders the QR locally.
 * - Requires password change to already be completed (`must_change_password === 0`).
 * - When called by an already-authenticated user (`scope === 'full'`) switching devices,
 *   requires BOTH `currentPassword` and current 6-digit `currentTotpCode`.
 */
export const onRequestPost: PagesFunction<Env> = safeHandler(async ({ request, env }) => {
  const dbCheck = requireDatabase(env, request);
  if (!dbCheck.ok) return dbCheck.response;

  await bootstrapDatabase(dbCheck.db, env);

  const auth = await requireAuth(request, env, { allowedScopes: ['onboarding', 'full'] });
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

  const user = await dbCheck.db
    .prepare(`SELECT ${USER_AUTH_SELECT_COLUMNS} FROM users WHERE id = ? LIMIT 1`)
    .bind(auth.claims.sub)
    .first<AuthUserRow>();

  if (!user) {
    return errorJsonResponse('Usuário não encontrado.', 'USER_NOT_FOUND', 404, request, env);
  }

  if (Number(user.must_change_password) === 1) {
    return errorJsonResponse(
      'Conclua a criação da nova senha antes de ativar o Google Authenticator.',
      'PASSWORD_CHANGE_REQUIRED',
      403,
      request,
      env
    );
  }

  // Reconfiguring an already-active 2FA requires current password + current TOTP code
  if (Number(user.totp_enabled) === 1) {
    let body: { currentPassword?: unknown; currentTotpCode?: unknown } = {};
    try {
      body = (await request.json()) as { currentPassword?: unknown; currentTotpCode?: unknown };
    } catch {
      body = {};
    }

    const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
    const currentTotpCode =
      typeof body.currentTotpCode === 'string' ? body.currentTotpCode.trim() : '';

    if (!currentPassword || !currentTotpCode) {
      return errorJsonResponse(
        'Informe sua senha atual e o código atual do Google Authenticator para trocar o autenticador.',
        'CONFIRMATION_REQUIRED',
        400,
        request,
        env
      );
    }

    const passwordOk = await verifyPassword(currentPassword, user.password_hash);
    if (!passwordOk) {
      return errorJsonResponse('Senha atual incorreta.', 'INVALID_CURRENT_PASSWORD', 401, request, env);
    }

    if (!user.totp_secret_enc) {
      return errorJsonResponse('Configuração TOTP atual ausente.', 'TOTP_NOT_CONFIGURED', 400, request, env);
    }

    const currentSecret = await decryptTotpSecret(user.totp_secret_enc, encKey);
    const verification = await verifyTotpCode(currentSecret, currentTotpCode, 1);
    if (
      !verification.valid ||
      verification.matchedStep === null ||
      (user.totp_last_step !== null && verification.matchedStep <= Number(user.totp_last_step))
    ) {
      return errorJsonResponse(
        'Código atual do Google Authenticator inválido ou já utilizado.',
        'INVALID_TOTP_CODE',
        401,
        request,
        env
      );
    }

    await dbCheck.db
      .prepare(`UPDATE users SET totp_last_step = ? WHERE id = ?`)
      .bind(verification.matchedStep, user.id)
      .run();
  }

  const secretBase32 = generateTotpSecret(20);
  const encryptedPending = await encryptTotpSecret(secretBase32, encKey);

  await dbCheck.db
    .prepare(
      `UPDATE users
       SET totp_pending_enc = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE id = ?`
    )
    .bind(encryptedPending, user.id)
    .run();

  const otpauthUri = buildOtpAuthUri(user.email, secretBase32, 'BuffeTech');

  return jsonResponse(
    {
      ok: true,
      issuer: 'BuffeTech',
      account: user.email,
      manualSecret: secretBase32,
      otpauthUri,
    },
    200,
    request,
    env
  );
});
