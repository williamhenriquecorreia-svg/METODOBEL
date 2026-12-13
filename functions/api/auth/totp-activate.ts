import {
  buildPublicUserDto,
  buildSubscriptionDto,
  USER_AUTH_SELECT_COLUMNS,
  type AuthUserRow,
} from '../_lib/auth-helpers';
import { bootstrapDatabase, recordAdminAuditLog } from '../_lib/bootstrap';
import { generateSecureToken, requireAuth, signJwt } from '../_lib/crypto';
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
 * POST /api/auth/totp-activate
 * Confirms the first valid 6-digit code against `totp_pending_enc`, activates 2FA,
 * generates 10 single-use recovery codes (stored salted-hashed, returned once),
 * and emits a `full` JWT session.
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

  let body: { code?: unknown };
  try {
    body = (await request.json()) as { code?: unknown };
  } catch {
    return errorJsonResponse('Corpo JSON inválido.', 'INVALID_JSON', 400, request, env);
  }

  const code = typeof body.code === 'string' ? body.code.trim() : '';
  if (!/^\d{6}$/.test(code.replace(/\s+/g, ''))) {
    return errorJsonResponse(
      'Informe os 6 dígitos exibidos no Google Authenticator.',
      'INVALID_TOTP_FORMAT',
      400,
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

  if (!user.totp_pending_enc) {
    return errorJsonResponse(
      'Gere o QR Code do autenticador antes de confirmar o código.',
      'TOTP_SETUP_REQUIRED',
      400,
      request,
      env
    );
  }

  const secretBase32 = await decryptTotpSecret(user.totp_pending_enc, encKey);
  const check = await verifyTotpCode(secretBase32, code, 1);
  if (!check.valid || check.matchedStep === null) {
    return errorJsonResponse(
      'Código incorreto ou expirado. Confira o relógio do celular e digite os 6 dígitos atuais.',
      'INVALID_TOTP_CODE',
      401,
      request,
      env
    );
  }

  const wasReconfig = Number(user.totp_enabled) === 1;
  const nextStatus =
    user.subscription_status === 'PENDENTE_PRIMEIRO_ACESSO' ? 'ATIVA' : user.subscription_status;
  const nextTokenVersion = Number(user.token_version ?? 1) + 1;

  const recoveryCodes = generateRecoveryCodes(10);
  const recoveryStatements = await Promise.all(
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
        `UPDATE users
         SET totp_secret_enc = ?,
             totp_pending_enc = NULL,
             totp_enabled = 1,
             totp_last_step = ?,
             subscription_status = ?,
             token_version = ?,
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ?`
      )
      .bind(user.totp_pending_enc, check.matchedStep, nextStatus, nextTokenVersion, user.id),
    dbCheck.db.prepare(`DELETE FROM recovery_codes WHERE user_id = ?`).bind(user.id),
    ...recoveryStatements,
  ]);

  const appRole = normalizeUserRole(user.role, user.email);
  await recordAdminAuditLog(dbCheck.db, {
    actorUserId: user.id,
    actorEmail: user.email,
    actorRole: appRole,
    action: wasReconfig ? 'TOTP_RECONFIGURED' : 'TOTP_ACTIVATED',
    targetUserId: user.id,
    targetEmail: user.email,
    detail: wasReconfig
      ? 'Autenticador Google Authenticator reconfigurado e 10 códigos de recuperação renovados.'
      : 'Google Authenticator (2FA) ativado e 10 códigos de recuperação gerados.',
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
    },
    env.JWT_SECRET!.trim(),
    8 * 60 * 60
  );

  const updatedUser: AuthUserRow = {
    ...user,
    totp_enabled: 1,
    totp_last_step: check.matchedStep,
    subscription_status: nextStatus,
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
    env
  );
});
