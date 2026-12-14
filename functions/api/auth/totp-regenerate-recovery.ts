import { USER_AUTH_SELECT_COLUMNS, type AuthUserRow } from '../_lib/auth-helpers';
import { bootstrapDatabase, recordAdminAuditLog } from '../_lib/bootstrap';
import { generateSecureToken, requireAuth, verifyPassword } from '../_lib/crypto';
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
 * POST /api/auth/totp-regenerate-recovery
 * Requires `full` JWT + current password + current 6-digit TOTP code.
 * Replaces all existing recovery codes with 10 fresh single-use codes.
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
  if (!cryptoCtx) {
    return errorJsonResponse(
      'Não foi possível validar sua verificação em dois fatores no momento. Tente novamente em instantes.',
      'TOTP_CRYPTO_UNAVAILABLE',
      503,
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

  let decrypted: Awaited<ReturnType<typeof decryptTotpSecretWithContext>>;
  try {
    decrypted = await decryptTotpSecretWithContext(user.totp_secret_enc, cryptoCtx);
  } catch (err) {
    console.error(
      '[BuffeTech TOTP] Falha ao decifrar segredo TOTP em totp-regenerate-recovery:',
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

  const check = await verifyTotpCode(decrypted.secret, totpCode, 1);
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

  const migratedEnc = decrypted.needsMigration
    ? await encryptTotpSecretWithContext(decrypted.secret, cryptoCtx)
    : null;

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
    migratedEnc
      ? dbCheck.db
          .prepare(
            `UPDATE users SET totp_last_step = ?, totp_secret_enc = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?`
          )
          .bind(check.matchedStep, migratedEnc, user.id)
      : dbCheck.db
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

export async function onRequestPost(context: EventContext<Env>): Promise<Response> {
  return handlePost(context);
}
