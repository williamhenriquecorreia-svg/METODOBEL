import {
  buildPublicUserDto,
  buildSubscriptionDto,
  USER_AUTH_SELECT_COLUMNS,
  type AuthUserRow,
} from '../_lib/auth-helpers';
import { bootstrapDatabase, recordAdminAuditLog } from '../_lib/bootstrap';
import { getClientIp, requireAuth, signJwt } from '../_lib/crypto';
import {
  checkRateLimitStatus,
  clearRateLimit,
  decryptTotpSecretWithContext,
  encryptTotpSecretWithContext,
  normalizeRecoveryCode,
  recordRateLimitAttempt,
  resolveTotpEncryptionContext,
  verifySaltedToken,
  verifyTotpCode,
} from '../_lib/totp';
import {
  buildClearTrustedDeviceCookie,
  createTrustedDevice,
  extractTrustedDeviceCookie,
  normalizeTrustMode,
} from '../_lib/trustedDevices';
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

const CHALLENGE_MAX_ATTEMPTS = 5;
const TOTP_IP_WINDOW_MS = 15 * 60 * 1000;
const TOTP_IP_MAX_ATTEMPTS = 25;

export async function onRequestOptions(context: EventContext<Env>): Promise<Response> {
  return optionsResponse(context.request, context.env);
}

/**
 * POST /api/auth/totp-verify
 * Requires `totp_challenge` Bearer JWT.
 * Validates either a 6-digit TOTP code (with replay protection via `totp_last_step`)
 * OR a single-use recovery code (deleted on redemption + audit logged).
 * Invalidates the challenge after 5 wrong attempts.
 */
const handlePost: PagesFunction<Env> = safeHandler(async ({ request, env }) => {
  const dbCheck = requireDatabase(env, request);
  if (!dbCheck.ok) return dbCheck.response;

  await bootstrapDatabase(dbCheck.db, env);

  const auth = await requireAuth(request, env, { allowedScopes: ['totp_challenge'] });
  if (!auth.ok) {
    return errorJsonResponse(auth.error, auth.code, auth.status, request, env);
  }

  const cryptoCtx = resolveTotpEncryptionContext(env);
  if (!cryptoCtx) {
    return errorJsonResponse(
      'Não foi possível validar sua verificação em dois fatores no momento. Tente novamente em instantes.',
      'TOTP_CRYPTO_UNAVAILABLE',
      503,
      request,
      env
    );
  }

  const clientIp = getClientIp(request);
  const ipBucket = `totp_ip:${clientIp}`;
  const ipLimit = await checkRateLimitStatus(dbCheck.db, ipBucket, TOTP_IP_WINDOW_MS);
  if (ipLimit.blocked) {
    return errorJsonResponse(
      'Muitas tentativas de verificação em dois fatores. Aguarde alguns minutos e faça login novamente.',
      'TOTP_RATE_LIMITED',
      429,
      request,
      env
    );
  }

  let body: { code?: unknown; recoveryCode?: unknown; trustMode?: unknown };
  try {
    body = (await request.json()) as { code?: unknown; recoveryCode?: unknown; trustMode?: unknown };
  } catch {
    return errorJsonResponse('Corpo JSON inválido.', 'INVALID_JSON', 400, request, env);
  }

  const rawCode = typeof body.code === 'string' ? body.code.trim() : '';
  const rawRecovery = typeof body.recoveryCode === 'string' ? body.recoveryCode.trim() : '';
  const requestedTrustMode = normalizeTrustMode(body.trustMode);

  if (!rawCode && !rawRecovery) {
    return errorJsonResponse(
      'Informe o código de 6 dígitos do Google Authenticator ou um código de recuperação.',
      'MISSING_2FA_CODE',
      400,
      request,
      env
    );
  }

  const challengeId = auth.claims.challenge_id || '';
  const challenge = await dbCheck.db
    .prepare(
      `SELECT id, user_id, attempts, expires_at, consumed_at
       FROM totp_challenges WHERE id = ? AND user_id = ? LIMIT 1`
    )
    .bind(challengeId, auth.claims.sub)
    .first<{
      id: string;
      user_id: string;
      attempts: number;
      expires_at: string;
      consumed_at: string | null;
    }>();

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  if (
    !challenge ||
    challenge.consumed_at ||
    Date.parse(challenge.expires_at) <= nowMs ||
    Number(challenge.attempts) >= CHALLENGE_MAX_ATTEMPTS
  ) {
    return errorJsonResponse(
      'Desafio de verificação expirado ou invalidado. Faça login novamente com e-mail e senha.',
      'TOTP_CHALLENGE_EXPIRED',
      401,
      request,
      env
    );
  }

  const user = await dbCheck.db
    .prepare(`SELECT ${USER_AUTH_SELECT_COLUMNS} FROM users WHERE id = ? LIMIT 1`)
    .bind(auth.claims.sub)
    .first<AuthUserRow>();

  if (!user || Number(user.totp_enabled) !== 1 || !user.totp_secret_enc) {
    return errorJsonResponse(
      'Autenticação em dois fatores não está configurada para esta conta.',
      'TOTP_NOT_ENABLED',
      403,
      request,
      env
    );
  }

  const appRole = normalizeUserRole(user.role, user.email);

  const registerFailedAttempt = async (reasonDetail: string, errorMsg: string, errorCode: string) => {
    const nextAttempts = Number(challenge.attempts) + 1;
    const locked = nextAttempts >= CHALLENGE_MAX_ATTEMPTS;
    await dbCheck.db
      .prepare(
        `UPDATE totp_challenges
         SET attempts = ?, consumed_at = CASE WHEN ? THEN ? ELSE consumed_at END
         WHERE id = ?`
      )
      .bind(nextAttempts, locked ? 1 : 0, nowIso, challenge.id)
      .run();

    await recordRateLimitAttempt(
      dbCheck.db,
      ipBucket,
      TOTP_IP_MAX_ATTEMPTS,
      TOTP_IP_WINDOW_MS,
      TOTP_IP_WINDOW_MS
    );

    await recordAdminAuditLog(dbCheck.db, {
      actorUserId: user.id,
      actorEmail: user.email,
      actorRole: appRole,
      action: locked ? 'TOTP_CHALLENGE_LOCKED' : 'TOTP_VERIFICATION_FAILED',
      targetUserId: user.id,
      targetEmail: user.email,
      detail: reasonDetail,
    });

    if (locked) {
      return errorJsonResponse(
        'Desafio invalidado após 5 códigos incorretos. Faça login novamente com e-mail e senha.',
        'TOTP_CHALLENGE_LOCKED',
        401,
        request,
        env
      );
    }

    const remaining = CHALLENGE_MAX_ATTEMPTS - nextAttempts;
    return errorJsonResponse(
      `${errorMsg} (${remaining} tentativa(s) restante(s)).`,
      errorCode,
      401,
      request,
      env
    );
  };

  let usedRecoveryCode = false;
  let remainingRecoveryCodes: number | undefined;
  let matchedStep: number | null = null;
  let migratedTotpSecretEnc: string | null = null;

  if (rawRecovery) {
    const normalizedRecovery = normalizeRecoveryCode(rawRecovery);
    if (!/^[A-Z0-9]{8}$/.test(normalizedRecovery)) {
      return registerFailedAttempt(
        'Tentativa com código de recuperação em formato inválido.',
        'Código de recuperação inválido.',
        'INVALID_RECOVERY_CODE'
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
      return registerFailedAttempt(
        'Código de recuperação incorreto ou já utilizado.',
        'Código de recuperação inválido ou já utilizado.',
        'INVALID_RECOVERY_CODE'
      );
    }

    await dbCheck.db.prepare(`DELETE FROM recovery_codes WHERE id = ?`).bind(matchedRowId).run();
    usedRecoveryCode = true;
    remainingRecoveryCodes = Math.max(0, rows.length - 1);

    await recordAdminAuditLog(dbCheck.db, {
      actorUserId: user.id,
      actorEmail: user.email,
      actorRole: appRole,
      action: 'RECOVERY_CODE_USED',
      targetUserId: user.id,
      targetEmail: user.email,
      detail: `Código de recuperação de uso único consumido no login. Restam ${remainingRecoveryCodes} código(s).`,
    });
  } else {
    let decrypted: Awaited<ReturnType<typeof decryptTotpSecretWithContext>>;
    try {
      decrypted = await decryptTotpSecretWithContext(user.totp_secret_enc, cryptoCtx);
    } catch (err) {
      console.error(
        '[BuffeTech TOTP] Falha ao decifrar segredo TOTP em totp-verify:',
        err instanceof Error ? err.message : 'erro desconhecido'
      );
      return errorJsonResponse(
        'Não foi possível validar sua verificação em dois fatores no momento. Tente novamente em instantes ou contate o suporte.',
        'TOTP_DECRYPTION_FAILED',
        503,
        request,
        env
      );
    }

    const totpCheck = await verifyTotpCode(decrypted.secret, rawCode, 1, nowMs);

    if (!totpCheck.valid || totpCheck.matchedStep === null) {
      return registerFailedAttempt(
        'Código TOTP de 6 dígitos incorreto.',
        'Código do Google Authenticator incorreto.',
        'INVALID_TOTP_CODE'
      );
    }

    if (user.totp_last_step !== null && totpCheck.matchedStep <= Number(user.totp_last_step)) {
      return registerFailedAttempt(
        'Tentativa de reutilização de código TOTP já aceito anteriormente.',
        'Este código já foi utilizado. Aguarde o próximo código de 30 segundos.',
        'TOTP_CODE_REUSED'
      );
    }

    matchedStep = totpCheck.matchedStep;
    if (decrypted.needsMigration) {
      migratedTotpSecretEnc = await encryptTotpSecretWithContext(decrypted.secret, cryptoCtx);
    }
  }

  await dbCheck.db.batch([
    dbCheck.db
      .prepare(`UPDATE totp_challenges SET consumed_at = ? WHERE id = ?`)
      .bind(nowIso, challenge.id),
    ...(matchedStep !== null
      ? [
          migratedTotpSecretEnc
            ? dbCheck.db
                .prepare(
                  `UPDATE users
                   SET totp_last_step = ?, totp_secret_enc = ?, last_login_at = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                   WHERE id = ?`
                )
                .bind(matchedStep, migratedTotpSecretEnc, nowIso, user.id)
            : dbCheck.db
                .prepare(
                  `UPDATE users
                   SET totp_last_step = ?, last_login_at = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                   WHERE id = ?`
                )
                .bind(matchedStep, nowIso, user.id),
        ]
      : [
          dbCheck.db
            .prepare(
              `UPDATE users
               SET last_login_at = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
               WHERE id = ?`
            )
            .bind(nowIso, user.id),
        ]),
  ]);

  await clearRateLimit(dbCheck.db, ipBucket);

  const setCookies: string[] = [];
  let trustedDeviceCreated = false;
  let trustedDeviceMode: 'none' | '30_days' | 'permanent' = 'none';
  let trustedDeviceNotice: string | undefined;

  if (usedRecoveryCode) {
    // Recovery code MUST NEVER create a trusted device, regardless of requestedTrustMode
    if (requestedTrustMode !== 'none') {
      trustedDeviceNotice =
        'Por segurança, dispositivo confiável só pode ser criado com o código normal do aplicativo.';
    }
  } else if (requestedTrustMode === '30_days' || requestedTrustMode === 'permanent') {
    const created = await createTrustedDevice(dbCheck.db, request, user, requestedTrustMode, nowMs);
    setCookies.push(created.cookieHeader);
    trustedDeviceCreated = true;
    trustedDeviceMode = requestedTrustMode;
  } else {
    // Explicit 'none': clear any stale trusted-device cookie for this account on this browser
    const existingCookie = await extractTrustedDeviceCookie(request, user.id);
    if (existingCookie.token) {
      setCookies.push(buildClearTrustedDeviceCookie(request, existingCookie.cookieName));
    }
  }

  await recordAdminAuditLog(dbCheck.db, {
    actorUserId: user.id,
    actorEmail: user.email,
    actorRole: appRole,
    action: 'LOGIN_SUCCESS',
    targetUserId: user.id,
    targetEmail: user.email,
    detail: usedRecoveryCode
      ? 'Login concluído com código de recuperação 2FA.'
      : migratedTotpSecretEnc
        ? 'Login concluído com senha + Google Authenticator (segredo 2FA migrado automaticamente para chave dedicada).'
        : 'Login concluído com senha + Google Authenticator.',
  });

  if (Number(user.is_test) === 1) {
    await recordAdminAuditLog(dbCheck.db, {
      actorUserId: user.id,
      actorEmail: user.email,
      actorRole: appRole,
      action: 'TEST_ADMIN_LOGIN',
      targetUserId: user.id,
      targetEmail: user.email,
      detail: usedRecoveryCode
        ? 'Login de usuário teste administrador concluído com código de recuperação 2FA.'
        : 'Login de usuário teste administrador concluído com senha + Google Authenticator.',
    });
  }

  const nowSec = Math.floor(nowMs / 1000);
  const fullToken = await signJwt(
    {
      sub: user.id,
      scope: 'full',
      tenant_id: user.tenant_id,
      email: user.email,
      role: appRole,
      name: user.name,
      token_version: Number(user.token_version ?? 1),
      ...(!usedRecoveryCode ? { totp_verified_at: nowSec } : {}),
    },
    env.JWT_SECRET!.trim(),
    8 * 60 * 60
  );

  return jsonResponse(
    {
      ok: true,
      authStage: 'AUTHENTICATED',
      token: fullToken,
      usedRecoveryCode,
      trustedDeviceCreated,
      trustedDeviceMode,
      ...(trustedDeviceNotice ? { trustedDeviceNotice } : {}),
      ...(typeof remainingRecoveryCodes === 'number' ? { remainingRecoveryCodes } : {}),
      ...(usedRecoveryCode
        ? {
            recoveryWarning: `Você entrou usando um código de recuperação de uso único (${remainingRecoveryCodes} restante(s)). Gere novos códigos em Configurações.`,
          }
        : {}),
      user: buildPublicUserDto(user, false),
      subscription: buildSubscriptionDto(user),
    },
    200,
    request,
    env,
    false,
    setCookies.length > 0 ? setCookies : undefined
  );
});

export async function onRequestPost(context: EventContext<Env>): Promise<Response> {
  return handlePost(context);
}
