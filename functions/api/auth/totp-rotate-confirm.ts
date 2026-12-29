import {
  buildPublicUserDto,
  buildSubscriptionDto,
  hasActiveTotp,
  USER_AUTH_SELECT_COLUMNS,
  type AuthUserRow,
} from '../_lib/auth-helpers';
import { bootstrapDatabase, recordAdminAuditLog } from '../_lib/bootstrap';
import { generateSecureToken, requireAuth, sha256Hex, signJwt } from '../_lib/crypto';
import {
  decryptTotpSecretWithContext,
  encryptTotpSecretWithContext,
  generateRecoveryCodes,
  hashSaltedToken,
  normalizeRecoveryCode,
  resolveTotpEncryptionContext,
  verifyTotpCode,
  verifyTotpRotationToken,
} from '../_lib/totp';
import {
  buildClearTrustedDeviceCookie,
  getTrustedDeviceCookieName,
  revokeAllTrustedDevicesForUser,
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

export async function onRequestOptions(context: EventContext<Env>): Promise<Response> {
  return optionsResponse(context.request, context.env);
}

/**
 * POST /api/auth/totp-rotate-confirm
 * Authenticated Settings-only endpoint (`scope === 'full'`) to complete rotating
 * Google Authenticator on an already-activated account.
 *
 * Requires the short-lived `rotationToken` returned by `/api/auth/totp-rotate-start`
 * AND a valid 6-digit code from the new Authenticator.
 * Atomically:
 *  - replaces `totp_secret_enc` & `totp_activated_at`
 *  - clears `totp_pending_enc`
 *  - increments `token_version` (immediately revoking all other sessions)
 *  - consumes any open `totp_challenges`
 *  - replaces all recovery codes with 10 fresh single-use codes
 *  - records `TOTP_RECONFIGURED` in `admin_audit_logs`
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
      'Não foi possível concluir a troca do Google Authenticator no momento. Tente novamente em instantes.',
      'TOTP_CRYPTO_UNAVAILABLE',
      503,
      request,
      env
    );
  }

  let body: { rotationToken?: unknown; code?: unknown };
  try {
    body = (await request.json()) as { rotationToken?: unknown; code?: unknown };
  } catch {
    return errorJsonResponse('Corpo JSON inválido.', 'INVALID_JSON', 400, request, env);
  }

  const rotationToken =
    typeof body.rotationToken === 'string' ? body.rotationToken.trim() : '';
  const code = typeof body.code === 'string' ? body.code.trim() : '';

  if (!rotationToken) {
    return errorJsonResponse(
      'Autorização de troca ausente ou expirada. Inicie a troca novamente em Configurações.',
      'ROTATION_TOKEN_REQUIRED',
      403,
      request,
      env
    );
  }

  if (!/^\d{6}$/.test(code.replace(/\s+/g, ''))) {
    return errorJsonResponse(
      'Informe os 6 dígitos exibidos no novo Google Authenticator.',
      'INVALID_TOTP_FORMAT',
      400,
      request,
      env
    );
  }

  const claims = await verifyTotpRotationToken(rotationToken, jwtSecret);
  if (!claims || claims.sub !== auth.claims.sub) {
    return errorJsonResponse(
      'Autorização de troca inválida ou expirada. Inicie a troca novamente em Configurações.',
      'INVALID_ROTATION_TOKEN',
      403,
      request,
      env
    );
  }

  const user = await dbCheck.db
    .prepare(`SELECT ${USER_AUTH_SELECT_COLUMNS} FROM users WHERE id = ? LIMIT 1`)
    .bind(auth.claims.sub)
    .first<AuthUserRow>();

  if (!user || !hasActiveTotp(user)) {
    return errorJsonResponse(
      'O Google Authenticator não está ativo nesta conta.',
      'TOTP_NOT_ENABLED',
      403,
      request,
      env
    );
  }

  if (Number(user.token_version ?? 1) !== claims.tv || !user.totp_pending_enc) {
    return errorJsonResponse(
      'Autorização de troca expirada ou substituída. Inicie novamente em Configurações.',
      'STALE_ROTATION_TOKEN',
      403,
      request,
      env
    );
  }

  const currentPendingHash = await sha256Hex(user.totp_pending_enc);
  if (currentPendingHash !== claims.ph) {
    return errorJsonResponse(
      'O QR Code de troca não corresponde à solicitação atual. Inicie novamente em Configurações.',
      'ROTATION_PENDING_MISMATCH',
      403,
      request,
      env
    );
  }

  let decrypted: Awaited<ReturnType<typeof decryptTotpSecretWithContext>>;
  try {
    decrypted = await decryptTotpSecretWithContext(user.totp_pending_enc, cryptoCtx);
  } catch (err) {
    console.error(
      '[BuffeTech TOTP] Falha ao decifrar totp_pending_enc em totp-rotate-confirm:',
      err instanceof Error ? err.message : 'erro desconhecido'
    );
    return errorJsonResponse(
      'Não foi possível concluir a troca do Google Authenticator no momento. Tente novamente em instantes.',
      'TOTP_DECRYPTION_FAILED',
      503,
      request,
      env
    );
  }

  const check = await verifyTotpCode(decrypted.secret, code, 1);
  if (!check.valid || check.matchedStep === null) {
    return errorJsonResponse(
      'Código incorreto ou expirado. Confira o novo Google Authenticator e digite os 6 dígitos atuais.',
      'INVALID_TOTP_CODE',
      401,
      request,
      env
    );
  }

  const finalSecretEnc = decrypted.needsMigration
    ? await encryptTotpSecretWithContext(decrypted.secret, cryptoCtx)
    : user.totp_pending_enc;

  const activatedAtIso = new Date().toISOString();
  const currentTokenVersion = Number(user.token_version ?? 1);
  const nextTokenVersion = currentTokenVersion + 1;

  const recoveryCodes = generateRecoveryCodes(10);
  const recoveryStatements = await Promise.all(
    recoveryCodes.map(async (rc) => {
      const codeHash = await hashSaltedToken(normalizeRecoveryCode(rc));
      return dbCheck.db
        .prepare(`INSERT INTO recovery_codes (id, user_id, code_hash) VALUES (?, ?, ?)`)
        .bind(generateSecureToken('rc', 9), user.id, codeHash);
    })
  );

  const batchRes = await dbCheck.db.batch([
    dbCheck.db
      .prepare(
        `UPDATE users
         SET totp_secret_enc = ?,
             totp_pending_enc = NULL,
             totp_enabled = 1,
             totp_activated_at = ?,
             totp_last_step = ?,
             token_version = ?,
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ? AND token_version = ?`
      )
      .bind(
        finalSecretEnc,
        activatedAtIso,
        check.matchedStep,
        nextTokenVersion,
        user.id,
        currentTokenVersion
      ),
    dbCheck.db
      .prepare(
        `UPDATE totp_challenges SET consumed_at = ? WHERE user_id = ? AND consumed_at IS NULL`
      )
      .bind(activatedAtIso, user.id),
    dbCheck.db.prepare(`DELETE FROM recovery_codes WHERE user_id = ?`).bind(user.id),
    ...recoveryStatements,
  ]);

  if (Number(batchRes[0]?.meta?.changes ?? 0) !== 1) {
    return errorJsonResponse(
      'Sessão alterada durante a troca do autenticador. Inicie novamente em Configurações.',
      'ROTATION_CONFLICT',
      409,
      request,
      env
    );
  }

  const appRole = normalizeUserRole(user.role, user.email);
  await revokeAllTrustedDevicesForUser(dbCheck.db, user.id, 'troca do Google Authenticator.', {
    actorUserId: user.id,
    actorEmail: user.email,
    actorRole: appRole,
    targetEmail: user.email,
  });

  const cookieName = await getTrustedDeviceCookieName(user.id);
  const clearTrustedCookie = buildClearTrustedDeviceCookie(request, cookieName);

  await recordAdminAuditLog(dbCheck.db, {
    actorUserId: user.id,
    actorEmail: user.email,
    actorRole: appRole,
    action: 'TOTP_RECONFIGURED',
    targetUserId: user.id,
    targetEmail: user.email,
    detail: `Google Authenticator trocado em Configurações (verificação via ${claims.method === 'recovery' ? 'código de recuperação' : 'código TOTP atual'}). Outras sessões e dispositivos confiáveis encerrados (v${nextTokenVersion}) e 10 novos códigos de recuperação emitidos.`,
  });

  const fullToken = await signJwt(
    {
      sub: user.id,
      scope: 'full',
      tenant_id: user.tenant_id,
      email: user.email,
      role: appRole,
      name: user.name,
      token_version: nextTokenVersion,
      totp_verified_at: Math.floor(Date.now() / 1000),
    },
    jwtSecret,
    8 * 60 * 60
  );

  const updatedUser: AuthUserRow = {
    ...user,
    totp_secret_enc: finalSecretEnc,
    totp_pending_enc: null,
    totp_enabled: 1,
    totp_activated_at: activatedAtIso,
    totp_last_step: check.matchedStep,
    token_version: nextTokenVersion,
  };

  return jsonResponse(
    {
      ok: true,
      authStage: 'AUTHENTICATED',
      token: fullToken,
      recoveryCodes,
      user: buildPublicUserDto(updatedUser, false),
      subscription: buildSubscriptionDto(updatedUser),
    },
    200,
    request,
    env,
    false,
    [clearTrustedCookie]
  );
});

export async function onRequestPost(context: EventContext<Env>): Promise<Response> {
  return handlePost(context);
}
