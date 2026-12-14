import {
  hasActiveTotp,
  USER_AUTH_SELECT_COLUMNS,
  type AuthUserRow,
} from '../_lib/auth-helpers';
import { bootstrapDatabase } from '../_lib/bootstrap';
import { getClientIp, requireAuth, verifyPassword } from '../_lib/crypto';
import {
  buildOtpAuthUri,
  checkRateLimitStatus,
  clearRateLimit,
  decryptTotpSecretWithContext,
  encryptTotpSecretWithContext,
  generateTotpSecret,
  normalizeRecoveryCode,
  recordRateLimitAttempt,
  resolveTotpEncryptionContext,
  signTotpRotationToken,
  verifySaltedToken,
  verifyTotpCode,
} from '../_lib/totp';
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

const ROTATE_WINDOW_MS = 15 * 60 * 1000;
const ROTATE_MAX_ATTEMPTS = 8;

export async function onRequestOptions(context: EventContext<Env>): Promise<Response> {
  return optionsResponse(context.request, context.env);
}

/**
 * POST /api/auth/totp-rotate-start
 * Authenticated Settings-only endpoint (`scope === 'full'`) to initiate rotating
 * Google Authenticator on an already-activated account.
 *
 * Mandatory requirements:
 *  1. Valid `full` JWT session.
 *  2. Reinforced confirmation (`confirmed === true`).
 *  3. Valid `currentPassword`.
 *  4. Valid current 6-digit `currentTotpCode` (with replay guard) OR valid single-use `currentRecoveryCode`.
 *
 * Leaves existing `totp_secret_enc`, `totp_enabled`, and `recovery_codes` untouched until
 * `/api/auth/totp-rotate-confirm` succeeds with the signed `rotationToken` + new 6-digit code.
 */
const handlePost: PagesFunction<Env> = safeHandler(async ({ request, env }) => {
  const dbCheck = requireDatabase(env, request);
  if (!dbCheck.ok) return dbCheck.response;

  await bootstrapDatabase(dbCheck.db, env);

  const auth = await requireAuth(request, env, { allowedScopes: ['full'] });
  if (!auth.ok) {
    return errorJsonResponse(auth.error, auth.code, auth.status, request, env);
  }

  const cryptoCtx = resolveTotpEncryptionContext(env);
  const jwtSecret = typeof env?.JWT_SECRET === 'string' ? env.JWT_SECRET.trim() : '';
  if (!cryptoCtx || !jwtSecret) {
    return errorJsonResponse(
      'Não foi possível iniciar a troca do Google Authenticator no momento. Tente novamente em instantes.',
      'TOTP_CRYPTO_UNAVAILABLE',
      503,
      request,
      env
    );
  }

  const clientIp = getClientIp(request);
  const rateBucket = `totp_rotate:${auth.claims.sub}:${clientIp}`;
  const rateLimit = await checkRateLimitStatus(dbCheck.db, rateBucket, ROTATE_WINDOW_MS);
  if (rateLimit.blocked) {
    return errorJsonResponse(
      'Muitas tentativas de troca do autenticador. Aguarde alguns minutos antes de tentar novamente.',
      'ROTATE_RATE_LIMITED',
      429,
      request,
      env
    );
  }

  let body: {
    currentPassword?: unknown;
    currentTotpCode?: unknown;
    currentRecoveryCode?: unknown;
    confirmed?: unknown;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return errorJsonResponse('Corpo JSON inválido.', 'INVALID_JSON', 400, request, env);
  }

  if (body.confirmed !== true) {
    return errorJsonResponse(
      'Confirme que está ciente de que a troca encerrará todas as outras sessões e substituirá os códigos de recuperação.',
      'REINFORCED_CONFIRMATION_REQUIRED',
      400,
      request,
      env
    );
  }

  const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
  const currentTotpCode =
    typeof body.currentTotpCode === 'string' ? body.currentTotpCode.trim() : '';
  const currentRecoveryCode =
    typeof body.currentRecoveryCode === 'string' ? body.currentRecoveryCode.trim() : '';

  if (!currentPassword || (!currentTotpCode && !currentRecoveryCode)) {
    return errorJsonResponse(
      'Informe sua senha atual e um código atual do Google Authenticator (ou um código de recuperação).',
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

  if (!user || !hasActiveTotp(user) || !user.totp_secret_enc) {
    return errorJsonResponse(
      'O Google Authenticator não está ativo nesta conta.',
      'TOTP_NOT_ENABLED',
      403,
      request,
      env
    );
  }

  const passwordOk = await verifyPassword(currentPassword, user.password_hash);
  if (!passwordOk) {
    await recordRateLimitAttempt(
      dbCheck.db,
      rateBucket,
      ROTATE_MAX_ATTEMPTS,
      ROTATE_WINDOW_MS,
      ROTATE_WINDOW_MS
    );
    return errorJsonResponse('Senha atual incorreta.', 'INVALID_CURRENT_PASSWORD', 401, request, env);
  }

  let verificationMethod: 'totp' | 'recovery' = 'totp';
  let matchedStep: number | null = null;
  let migratedCurrentSecretEnc: string | null = null;

  if (currentRecoveryCode) {
    verificationMethod = 'recovery';
    const normalizedRecovery = normalizeRecoveryCode(currentRecoveryCode);
    if (!/^[A-Z0-9]{8}$/.test(normalizedRecovery)) {
      await recordRateLimitAttempt(
        dbCheck.db,
        rateBucket,
        ROTATE_MAX_ATTEMPTS,
        ROTATE_WINDOW_MS,
        ROTATE_WINDOW_MS
      );
      return errorJsonResponse(
        'Código de recuperação inválido.',
        'INVALID_RECOVERY_CODE',
        401,
        request,
        env
      );
    }

    const codesRes = await dbCheck.db
      .prepare(`SELECT id, code_hash FROM recovery_codes WHERE user_id = ?`)
      .bind(user.id)
      .all<{ id: string; code_hash: string }>();

    const rows = codesRes.results || [];
    let matchedRowId: string | null = null;
    for (const row of rows) {
      const ok = await verifySaltedToken(normalizedRecovery, row.code_hash);
      if (ok && matchedRowId === null) {
        matchedRowId = row.id;
      }
    }

    if (!matchedRowId) {
      await recordRateLimitAttempt(
        dbCheck.db,
        rateBucket,
        ROTATE_MAX_ATTEMPTS,
        ROTATE_WINDOW_MS,
        ROTATE_WINDOW_MS
      );
      return errorJsonResponse(
        'Código de recuperação inválido ou já utilizado.',
        'INVALID_RECOVERY_CODE',
        401,
        request,
        env
      );
    }
  } else {
    let decrypted: Awaited<ReturnType<typeof decryptTotpSecretWithContext>>;
    try {
      decrypted = await decryptTotpSecretWithContext(user.totp_secret_enc, cryptoCtx);
    } catch (err) {
      console.error(
        '[BuffeTech TOTP] Falha ao decifrar segredo atual em totp-rotate-start:',
        err instanceof Error ? err.message : 'erro desconhecido'
      );
      return errorJsonResponse(
        'Não foi possível validar sua verificação em dois fatores no momento. Tente novamente em instantes.',
        'TOTP_DECRYPTION_FAILED',
        503,
        request,
        env
      );
    }

    const verification = await verifyTotpCode(decrypted.secret, currentTotpCode, 1);
    if (
      !verification.valid ||
      verification.matchedStep === null ||
      (user.totp_last_step !== null && verification.matchedStep <= Number(user.totp_last_step))
    ) {
      await recordRateLimitAttempt(
        dbCheck.db,
        rateBucket,
        ROTATE_MAX_ATTEMPTS,
        ROTATE_WINDOW_MS,
        ROTATE_WINDOW_MS
      );
      return errorJsonResponse(
        'Código atual do Google Authenticator inválido ou já utilizado.',
        'INVALID_TOTP_CODE',
        401,
        request,
        env
      );
    }

    matchedStep = verification.matchedStep;
    if (decrypted.needsMigration) {
      migratedCurrentSecretEnc = await encryptTotpSecretWithContext(decrypted.secret, cryptoCtx);
    }
  }

  const secretBase32 = generateTotpSecret(20);
  const encryptedPending = await encryptTotpSecretWithContext(secretBase32, cryptoCtx);

  if (matchedStep !== null && migratedCurrentSecretEnc) {
    await dbCheck.db
      .prepare(
        `UPDATE users
         SET totp_pending_enc = ?, totp_last_step = ?, totp_secret_enc = ?,
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ?`
      )
      .bind(encryptedPending, matchedStep, migratedCurrentSecretEnc, user.id)
      .run();
  } else if (matchedStep !== null) {
    await dbCheck.db
      .prepare(
        `UPDATE users
         SET totp_pending_enc = ?, totp_last_step = ?,
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ?`
      )
      .bind(encryptedPending, matchedStep, user.id)
      .run();
  } else {
    await dbCheck.db
      .prepare(
        `UPDATE users
         SET totp_pending_enc = ?,
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ?`
      )
      .bind(encryptedPending, user.id)
      .run();
  }

  await clearRateLimit(dbCheck.db, rateBucket);

  const rotationToken = await signTotpRotationToken(
    {
      userId: user.id,
      tokenVersion: Number(user.token_version ?? 1),
      pendingSecretEnc: encryptedPending,
      method: verificationMethod,
    },
    jwtSecret,
    10 * 60
  );

  const otpauthUri = buildOtpAuthUri(user.email, secretBase32, 'BuffeTech');

  return jsonResponse(
    {
      ok: true,
      rotationToken,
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

export async function onRequestPost(context: EventContext<Env>): Promise<Response> {
  return handlePost(context);
}
