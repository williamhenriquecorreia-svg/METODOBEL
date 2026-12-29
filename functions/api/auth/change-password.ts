import {
  buildPublicUserDto,
  hasActiveTotp,
  USER_AUTH_SELECT_COLUMNS,
  validateNewPasswordPolicy,
  type AuthUserRow,
} from '../_lib/auth-helpers';
import { bootstrapDatabase, recordAdminAuditLog } from '../_lib/bootstrap';
import {
  generateSecureToken,
  hashPassword,
  requireAuth,
  signJwt,
  verifyPassword,
} from '../_lib/crypto';
import {
  buildClearTrustedDeviceCookie,
  getTrustedDeviceCookieName,
  requireStepUpTotp,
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
 * POST /api/auth/change-password
 * Accepts `onboarding` or `full` scope.
 * Enforces 12+ character policy, differs from email and current/temp password,
 * invalidates temporary password immediately, rotates `token_version`.
 * If 2FA is not enabled yet, emits refreshed `onboarding` JWT (never skips 2FA).
 */
const handlePost: PagesFunction<Env> = safeHandler(async ({ request, env }) => {
  const dbCheck = requireDatabase(env, request);
  if (!dbCheck.ok) return dbCheck.response;

  await bootstrapDatabase(dbCheck.db, env);

  const auth = await requireAuth(request, env, { allowedScopes: ['onboarding', 'full'] });
  if (!auth.ok) {
    return errorJsonResponse(auth.error, auth.code, auth.status, request, env);
  }

  let body: { currentPassword?: unknown; newPassword?: unknown; totpCode?: unknown };
  try {
    body = (await request.json()) as {
      currentPassword?: unknown;
      newPassword?: unknown;
      totpCode?: unknown;
    };
  } catch {
    return errorJsonResponse('Corpo JSON inválido.', 'INVALID_JSON', 400, request, env);
  }

  const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
  const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';

  const user = await dbCheck.db
    .prepare(`SELECT ${USER_AUTH_SELECT_COLUMNS} FROM users WHERE id = ? LIMIT 1`)
    .bind(auth.claims.sub)
    .first<AuthUserRow>();

  if (!user) {
    return errorJsonResponse('Usuário não encontrado.', 'USER_NOT_FOUND', 404, request, env);
  }

  const policy = validateNewPasswordPolicy(newPassword, user.email);
  if (!policy.ok) {
    return errorJsonResponse(policy.error, policy.code, 400, request, env);
  }

  if (Number(user.must_change_password) !== 1) {
    if (!currentPassword) {
      return errorJsonResponse(
        'Informe sua senha atual para confirmar a alteração.',
        'MISSING_CURRENT_PASSWORD',
        400,
        request,
        env
      );
    }
    const matchesCurrent = await verifyPassword(currentPassword, user.password_hash);
    if (!matchesCurrent) {
      return errorJsonResponse('Senha atual incorreta.', 'INVALID_CURRENT_PASSWORD', 401, request, env);
    }
  }

  // Step-up 2FA enforcement for active logged-in sessions (including trusted-device logins)
  if (auth.claims.scope === 'full') {
    const stepUp = await requireStepUpTotp(dbCheck.db, env, auth.claims, user, body.totpCode, {
      actionLabel: 'trocar senha',
    });
    if (!stepUp.ok) {
      return errorJsonResponse(stepUp.error, stepUp.code, stepUp.status, request, env);
    }
  }

  // New password MUST differ from temporary/current password
  const sameAsOld = await verifyPassword(newPassword, user.password_hash);
  if (sameAsOld) {
    return errorJsonResponse(
      'A nova senha deve ser diferente da senha temporária ou atual.',
      'PASSWORD_REUSE_FORBIDDEN',
      400,
      request,
      env
    );
  }

  const newHash = await hashPassword(newPassword);
  const totpAlreadyEnabled = hasActiveTotp(user);
  const nextStatus =
    totpAlreadyEnabled && user.subscription_status === 'PENDENTE_PRIMEIRO_ACESSO'
      ? 'ATIVA'
      : user.subscription_status;
  const nextTokenVersion = Number(user.token_version ?? 1) + 1;

  await dbCheck.db
    .prepare(
      `UPDATE users
       SET password_hash = ?,
           must_change_password = 0,
           temp_password_used = 1,
           temp_password_expires_at = NULL,
           subscription_status = ?,
           token_version = ?,
           updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE id = ?`
    )
    .bind(newHash, nextStatus, nextTokenVersion, user.id)
    .run();

  const appRole = normalizeUserRole(user.role, user.email);
  await revokeAllTrustedDevicesForUser(dbCheck.db, user.id, 'alteração de senha da conta.', {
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
    action: 'PASSWORD_CHANGED',
    targetUserId: user.id,
    targetEmail: user.email,
    detail:
      Number(user.must_change_password) === 1
        ? 'Senha temporária substituída por nova senha pessoal no primeiro acesso.'
        : 'Senha alterada pelo próprio usuário (dispositivos confiáveis revogados).',
  });

  if (!totpAlreadyEnabled) {
    const onboardingToken = await signJwt(
      {
        sub: user.id,
        scope: 'onboarding',
        email: user.email,
        role: appRole,
        name: user.name,
        token_version: nextTokenVersion,
      },
      env.JWT_SECRET!.trim(),
      15 * 60
    );

    return jsonResponse(
      {
        ok: true,
        authStage: 'ONBOARDING',
        token: onboardingToken,
        pendingSteps: {
          mustChangePassword: false,
          mustSetupTotp: true,
        },
        user: buildPublicUserDto({ ...user, must_change_password: 0 }, true),
      },
      200,
      request,
      env
    );
  }

  // Never issue a `full` session from an `onboarding` token without passing the 6-digit TOTP challenge
  if (auth.claims.scope !== 'full') {
    const challengeTtlSeconds = 5 * 60;
    const challengeId = generateSecureToken('chl', 16);
    const challengeExpiresIso = new Date(Date.now() + challengeTtlSeconds * 1000).toISOString();

    await dbCheck.db
      .prepare(
        `INSERT INTO totp_challenges (id, user_id, attempts, expires_at)
         VALUES (?, ?, 0, ?)`
      )
      .bind(challengeId, user.id, challengeExpiresIso)
      .run();

    const challengeToken = await signJwt(
      {
        sub: user.id,
        scope: 'totp_challenge',
        challenge_id: challengeId,
        email: user.email,
        role: appRole,
        name: user.name,
        token_version: nextTokenVersion,
      },
      env.JWT_SECRET!.trim(),
      challengeTtlSeconds
    );

    return jsonResponse(
      {
        ok: true,
        authStage: 'TOTP_CHALLENGE',
        token: challengeToken,
        expiresInSeconds: challengeTtlSeconds,
      },
      200,
      request,
      env
    );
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

  return jsonResponse(
    {
      ok: true,
      authStage: 'AUTHENTICATED',
      token: fullToken,
      user: buildPublicUserDto({ ...user, must_change_password: 0 }, false),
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
