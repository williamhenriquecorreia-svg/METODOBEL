import {
  buildPublicUserDto,
  buildSubscriptionDto,
  hasAnyConfiguredTotp,
  USER_AUTH_SELECT_COLUMNS,
  type AuthUserRow,
} from '../_lib/auth-helpers';
import { bootstrapDatabase, recordAdminAuditLog } from '../_lib/bootstrap';
import { generateSecureToken, requireAuth, signJwt } from '../_lib/crypto';
import {
  decryptTotpSecretWithContext,
  encryptTotpSecretWithContext,
  generateRecoveryCodes,
  hashSaltedToken,
  normalizeRecoveryCode,
  resolveTotpEncryptionContext,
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
  type EventContext,
  type PagesFunction,
} from '../_lib/types';

export async function onRequestOptions(context: EventContext<Env>): Promise<Response> {
  return optionsResponse(context.request, context.env);
}

/**
 * POST /api/auth/totp-activate
 * Strictly onboarding-only initial 2FA activation confirmation.
 * Confirms the first valid 6-digit code against `totp_pending_enc` and atomically persists:
 *   - encrypted `totp_secret_enc`
 *   - `totp_pending_enc = NULL`
 *   - `totp_enabled = 1`
 *   - `totp_activated_at` timestamp
 *   - `totp_last_step`
 *   - `token_version = token_version + 1`
 *   - 10 salted-hashed single-use `recovery_codes`
 *
 * Any attempt on an account that already has TOTP enabled/configured returns HTTP 403,
 * touches zero secrets, and records an audit log entry.
 */
const handlePost: PagesFunction<Env> = safeHandler(async ({ request, env }) => {
  const dbCheck = requireDatabase(env, request);
  if (!dbCheck.ok) return dbCheck.response;

  await bootstrapDatabase(dbCheck.db, env);

  // Accept all authenticated scopes briefly ONLY so unauthorized attempts from `full`
  // or `totp_challenge` sessions are detected, audit-logged, and rejected with HTTP 403.
  const auth = await requireAuth(request, env, {
    allowedScopes: ['onboarding', 'full', 'totp_challenge'],
  });
  if (!auth.ok) {
    return errorJsonResponse(auth.error, auth.code, auth.status, request, env);
  }

  const user = await dbCheck.db
    .prepare(`SELECT ${USER_AUTH_SELECT_COLUMNS} FROM users WHERE id = ? LIMIT 1`)
    .bind(auth.claims.sub)
    .first<AuthUserRow>();

  if (!user) {
    return errorJsonResponse('Usuário não encontrado.', 'USER_NOT_FOUND', 404, request, env);
  }

  const appRole = normalizeUserRole(user.role, user.email);

  if (hasAnyConfiguredTotp(user)) {
    await recordAdminAuditLog(dbCheck.db, {
      actorUserId: user.id,
      actorEmail: user.email,
      actorRole: appRole,
      action: 'TOTP_SETUP_DENIED_ALREADY_ENABLED',
      targetUserId: user.id,
      targetEmail: user.email,
      detail: `Tentativa bloqueada de confirmar /api/auth/totp-activate com Google Authenticator já ativo (escopo: ${auth.claims.scope}). Segredo atual preservado.`,
    });

    return errorJsonResponse(
      'Acesso negado: esta conta já possui Google Authenticator ativo.',
      'TOTP_ALREADY_ENABLED',
      403,
      request,
      env
    );
  }

  if (auth.claims.scope !== 'onboarding') {
    await recordAdminAuditLog(dbCheck.db, {
      actorUserId: user.id,
      actorEmail: user.email,
      actorRole: appRole,
      action: 'TOTP_SETUP_DENIED_ALREADY_ENABLED',
      targetUserId: user.id,
      targetEmail: user.email,
      detail: `Tentativa bloqueada de acessar /api/auth/totp-activate fora de sessão de primeiro acesso (escopo: ${auth.claims.scope}).`,
    });

    return errorJsonResponse(
      'Acesso negado: a ativação inicial do Google Authenticator só é permitida no primeiro acesso.',
      'FORBIDDEN_SESSION_SCOPE',
      403,
      request,
      env
    );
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

  const cryptoCtx = resolveTotpEncryptionContext(env);
  if (!cryptoCtx) {
    return errorJsonResponse(
      'Não foi possível concluir a ativação do Google Authenticator no momento. Tente novamente em instantes.',
      'TOTP_CRYPTO_UNAVAILABLE',
      503,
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

  if (!user.totp_pending_enc) {
    return errorJsonResponse(
      'Gere o QR Code do autenticador antes de confirmar o código.',
      'TOTP_SETUP_REQUIRED',
      400,
      request,
      env
    );
  }

  let decrypted: Awaited<ReturnType<typeof decryptTotpSecretWithContext>>;
  try {
    decrypted = await decryptTotpSecretWithContext(user.totp_pending_enc, cryptoCtx);
  } catch (err) {
    console.error(
      '[BuffeTech TOTP] Falha ao decifrar totp_pending_enc em totp-activate:',
      err instanceof Error ? err.message : 'erro desconhecido'
    );
    return errorJsonResponse(
      'Não foi possível concluir a ativação do Google Authenticator no momento. Gere um novo QR Code e tente novamente.',
      'TOTP_DECRYPTION_FAILED',
      503,
      request,
      env
    );
  }

  const check = await verifyTotpCode(decrypted.secret, code, 1);
  if (!check.valid || check.matchedStep === null) {
    return errorJsonResponse(
      'Código incorreto ou expirado. Confira o relógio do celular e digite os 6 dígitos atuais.',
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
  const nextStatus =
    user.subscription_status === 'PENDENTE_PRIMEIRO_ACESSO' ? 'ATIVA' : user.subscription_status;
  const nextTokenVersion = Number(user.token_version ?? 1) + 1;

  const recoveryCodes = generateRecoveryCodes(10);
  const recoveryStatements = await Promise.all(
    recoveryCodes.map(async (rc) => {
      const codeHash = await hashSaltedToken(normalizeRecoveryCode(rc));
      return dbCheck.db
        .prepare(
          `INSERT INTO recovery_codes (id, user_id, code_hash)
           SELECT ?, ?, ?
           WHERE EXISTS (
             SELECT 1 FROM users
             WHERE id = ? AND totp_enabled = 1 AND totp_activated_at = ?
           )`
        )
        .bind(generateSecureToken('rc', 9), user.id, codeHash, user.id, activatedAtIso);
    })
  );

  // Atomic activation batch guarded against concurrent overwrite
  const batchResults = await dbCheck.db.batch([
    dbCheck.db
      .prepare(
        `UPDATE users
         SET totp_secret_enc = ?,
             totp_pending_enc = NULL,
             totp_enabled = 1,
             totp_activated_at = ?,
             totp_last_step = ?,
             last_login_at = ?,
             subscription_status = ?,
             token_version = ?,
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ? AND totp_enabled = 0 AND (totp_secret_enc IS NULL OR TRIM(totp_secret_enc) = '')`
      )
      .bind(
        finalSecretEnc,
        activatedAtIso,
        check.matchedStep,
        activatedAtIso,
        nextStatus,
        nextTokenVersion,
        user.id
      ),
    dbCheck.db
      .prepare(
        `DELETE FROM recovery_codes
         WHERE user_id = ?
           AND EXISTS (
             SELECT 1 FROM users
             WHERE id = ? AND totp_enabled = 1 AND totp_activated_at = ?
           )`
      )
      .bind(user.id, user.id, activatedAtIso),
    ...recoveryStatements,
  ]);

  if (Number(batchResults[0]?.meta?.changes ?? 0) !== 1) {
    await recordAdminAuditLog(dbCheck.db, {
      actorUserId: user.id,
      actorEmail: user.email,
      actorRole: appRole,
      action: 'TOTP_SETUP_DENIED_ALREADY_ENABLED',
      targetUserId: user.id,
      targetEmail: user.email,
      detail: 'Concorrência bloqueada em /api/auth/totp-activate: 2FA já havia sido ativado anteriormente.',
    });

    return errorJsonResponse(
      'Acesso negado: esta conta já possui Google Authenticator ativo.',
      'TOTP_ALREADY_ENABLED',
      403,
      request,
      env
    );
  }

  await recordAdminAuditLog(dbCheck.db, {
    actorUserId: user.id,
    actorEmail: user.email,
    actorRole: appRole,
    action: 'TOTP_ACTIVATED',
    targetUserId: user.id,
    targetEmail: user.email,
    detail: 'Google Authenticator (2FA) ativado de forma atômica no primeiro acesso com 10 códigos de recuperação.',
  });

  if (Number(user.is_test) === 1) {
    await recordAdminAuditLog(dbCheck.db, {
      actorUserId: user.id,
      actorEmail: user.email,
      actorRole: appRole,
      action: 'TEST_ADMIN_LOGIN',
      targetUserId: user.id,
      targetEmail: user.email,
      detail: 'Primeiro acesso de usuário teste administrador concluído com Google Authenticator ativo.',
    });
  }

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
    env.JWT_SECRET!.trim(),
    8 * 60 * 60
  );

  const updatedUser: AuthUserRow = {
    ...user,
    totp_secret_enc: finalSecretEnc,
    totp_pending_enc: null,
    totp_enabled: 1,
    totp_activated_at: activatedAtIso,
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

export async function onRequestPost(context: EventContext<Env>): Promise<Response> {
  return handlePost(context);
}
