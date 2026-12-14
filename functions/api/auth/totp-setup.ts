import {
  hasAnyConfiguredTotp,
  USER_AUTH_SELECT_COLUMNS,
  type AuthUserRow,
} from '../_lib/auth-helpers';
import { bootstrapDatabase, recordAdminAuditLog } from '../_lib/bootstrap';
import { requireAuth } from '../_lib/crypto';
import {
  buildOtpAuthUri,
  encryptTotpSecretWithContext,
  generateTotpSecret,
  resolveTotpEncryptionContext,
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
 * POST /api/auth/totp-setup
 * Strictly onboarding-only initial activation route.
 * Generates a pending RFC 6238 secret encrypted with AES-256-GCM (`totp_pending_enc`)
 * ONLY when:
 *   1. Session scope is strictly `onboarding`.
 *   2. Password change is already completed (`must_change_password === 0`).
 *   3. Account does NOT already have TOTP enabled or an existing `totp_secret_enc` in D1.
 *
 * Any attempt on an account that already has Google Authenticator enabled returns
 * a generic HTTP 403, writes ZERO secrets, and records an audit trail entry.
 * Rotating an already-active Authenticator is ONLY allowed via `/api/auth/totp-rotate-start`
 * inside Configurações while authenticated with a `full` session.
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

  // Hard server-authoritative gate: once 2FA is configured/enabled in D1, initial setup is permanently locked (HTTP 403)
  if (hasAnyConfiguredTotp(user)) {
    await recordAdminAuditLog(dbCheck.db, {
      actorUserId: user.id,
      actorEmail: user.email,
      actorRole: appRole,
      action: 'TOTP_SETUP_DENIED_ALREADY_ENABLED',
      targetUserId: user.id,
      targetEmail: user.email,
      detail: `Tentativa bloqueada de acessar /api/auth/totp-setup com Google Authenticator já ativo (escopo: ${auth.claims.scope}). Nenhum segredo foi gerado ou alterado.`,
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
      detail: `Tentativa bloqueada de acessar /api/auth/totp-setup fora de sessão restrita de primeiro acesso (escopo: ${auth.claims.scope}).`,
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
      'Não foi possível preparar o Google Authenticator no momento. Tente novamente em instantes.',
      'TOTP_CRYPTO_UNAVAILABLE',
      503,
      request,
      env
    );
  }

  const secretBase32 = generateTotpSecret(20);
  const encryptedPending = await encryptTotpSecretWithContext(secretBase32, cryptoCtx);

  const updateRes = await dbCheck.db
    .prepare(
      `UPDATE users
       SET totp_pending_enc = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE id = ? AND totp_enabled = 0 AND (totp_secret_enc IS NULL OR TRIM(totp_secret_enc) = '')`
    )
    .bind(encryptedPending, user.id)
    .run();

  if (Number(updateRes.meta?.changes ?? 0) !== 1) {
    await recordAdminAuditLog(dbCheck.db, {
      actorUserId: user.id,
      actorEmail: user.email,
      actorRole: appRole,
      action: 'TOTP_SETUP_DENIED_ALREADY_ENABLED',
      targetUserId: user.id,
      targetEmail: user.email,
      detail: 'Concorrência bloqueada em /api/auth/totp-setup: conta já possuía Authenticator configurado.',
    });

    return errorJsonResponse(
      'Acesso negado: esta conta já possui Google Authenticator ativo.',
      'TOTP_ALREADY_ENABLED',
      403,
      request,
      env
    );
  }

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

export async function onRequestPost(context: EventContext<Env>): Promise<Response> {
  return handlePost(context);
}
