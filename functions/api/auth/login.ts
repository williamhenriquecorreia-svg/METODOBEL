import {
  buildPublicUserDto,
  buildSubscriptionDto,
  DUMMY_PBKDF2_HASH,
  hasActiveTotp,
  USER_AUTH_SELECT_COLUMNS,
  type AuthUserRow,
} from '../_lib/auth-helpers';
import { bootstrapDatabase, recordAdminAuditLog } from '../_lib/bootstrap';
import {
  generateSecureToken,
  getClientIp,
  requireAuth,
  sha256Hex,
  signJwt,
  verifyPassword,
} from '../_lib/crypto';
import { verifyRobotChallengeProof } from '../_lib/robotChallenge';
import {
  checkRateLimitStatus,
  clearRateLimit,
  recordRateLimitAttempt,
  resolvePublicAppOrigin,
  sendTransactionalResetEmail,
} from '../_lib/totp';
import {
  isTestAccountExpired,
  validateTrustedDeviceOnLogin,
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

const LOCKOUT_DURATION_MS = 15 * 60 * 1000;
const RESET_EMAIL_COOLDOWN_MS = 15 * 60 * 1000;
const RESET_TOKEN_TTL_MS = 30 * 60 * 1000;
const IP_RATE_WINDOW_MS = 15 * 60 * 1000;
const IP_RATE_MAX_ATTEMPTS = 15;
const ONBOARDING_TTL_SECONDS = 15 * 60;
const TOTP_CHALLENGE_TTL_SECONDS = 5 * 60;

export async function onRequestOptions(context: EventContext<Env>): Promise<Response> {
  return optionsResponse(context.request, context.env);
}

/**
 * GET /api/auth/login — Validates active `full` or `onboarding` Bearer JWT.
 * Returns zero tenant/subscription data for `onboarding` tokens.
 */
const handleGet: PagesFunction<Env> = safeHandler(async ({ request, env }) => {
  const dbCheck = requireDatabase(env, request);
  if (!dbCheck.ok) return dbCheck.response;

  await bootstrapDatabase(dbCheck.db, env);

  const auth = await requireAuth(request, env, { allowedScopes: ['full', 'onboarding'] });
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

  if (user.subscription_status === 'SUSPENSA' || user.subscription_status === 'CANCELADA') {
    return errorJsonResponse(
      'Assinatura suspensa ou cancelada. Contate o suporte da BuffeTech.',
      'SUBSCRIPTION_INACTIVE',
      403,
      request,
      env
    );
  }

  const mustChangePassword = Number(user.must_change_password) === 1;
  const totpActive = hasActiveTotp(user);
  const mustSetupTotp = !totpActive;

  if (auth.claims.scope === 'onboarding') {
    if (!mustChangePassword && totpActive) {
      return errorJsonResponse(
        'O Google Authenticator já está ativo nesta conta. Faça login novamente e informe o código de 6 dígitos.',
        'TOTP_CHALLENGE_REQUIRED',
        403,
        request,
        env
      );
    }
    return jsonResponse(
      {
        ok: true,
        authStage: 'ONBOARDING',
        pendingSteps: {
          mustChangePassword,
          mustSetupTotp,
        },
        user: buildPublicUserDto(user, true),
      },
      200,
      request,
      env
    );
  }

  if (mustChangePassword || mustSetupTotp) {
    return jsonResponse(
      {
        ok: true,
        authStage: 'ONBOARDING',
        pendingSteps: {
          mustChangePassword,
          mustSetupTotp,
        },
        user: buildPublicUserDto(user, true),
      },
      200,
      request,
      env
    );
  }

  return jsonResponse(
    {
      ok: true,
      authStage: 'AUTHENTICATED',
      user: buildPublicUserDto(user, false),
      subscription: buildSubscriptionDto(user),
    },
    200,
    request,
    env
  );
});

export async function onRequestGet(context: EventContext<Env>): Promise<Response> {
  return handleGet(context);
}

/**
 * POST /api/auth/login
 * 1. Rate limit by IP.
 * 2. Mandatory native anti-bot Proof-of-Work verification BEFORE checking password.
 * 3. PBKDF2 password verification with constant-time dummy hash for unknown accounts.
 * 4. Account lockout (15m) + single-use 30m email reset link after 3 consecutive failures.
 * 5. Never returns `full` session here: returns either `onboarding` (15m) or `totp_challenge` (5m).
 */
const handlePost: PagesFunction<Env> = safeHandler(async ({ request, env }) => {
  const dbCheck = requireDatabase(env, request);
  if (!dbCheck.ok) return dbCheck.response;

  const jwtSecret = typeof env?.JWT_SECRET === 'string' ? env.JWT_SECRET.trim() : '';
  if (!jwtSecret) {
    console.error('[BuffeTech Security] JWT_SECRET não configurado no servidor Cloudflare Pages.');
    return errorJsonResponse(
      'Serviço de autenticação temporariamente indisponível. Tente novamente em alguns minutos ou fale com o suporte.',
      'MISSING_JWT_SECRET',
      500,
      request,
      env
    );
  }

  await bootstrapDatabase(dbCheck.db, env);

  const clientIp = getClientIp(request);
  const ipBucket = `login_ip:${clientIp}`;
  const ipLimit = await checkRateLimitStatus(dbCheck.db, ipBucket, IP_RATE_WINDOW_MS);
  if (ipLimit.blocked) {
    const minutes = Math.max(1, Math.ceil(ipLimit.retryAfterSeconds / 60));
    return errorJsonResponse(
      `Muitas tentativas de login a partir deste endereço. Aguarde ${minutes} minuto(s) e tente novamente.`,
      'RATE_LIMIT_EXCEEDED',
      429,
      request,
      env
    );
  }

  let body: { email?: unknown; password?: unknown; robotProof?: unknown };
  try {
    body = (await request.json()) as {
      email?: unknown;
      password?: unknown;
      robotProof?: unknown;
    };
  } catch {
    return errorJsonResponse('Corpo JSON inválido.', 'INVALID_JSON', 400, request, env);
  }

  const robotCheck = await verifyRobotChallengeProof(
    request,
    env,
    dbCheck.db,
    body.robotProof,
    'login',
    clientIp
  );
  if (!robotCheck.ok) {
    return errorJsonResponse(
      robotCheck.error,
      robotCheck.code,
      robotCheck.status,
      request,
      env
    );
  }

  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';

  if (!email || !password || email.length > 254 || password.length > 256) {
    return errorJsonResponse('E-mail ou senha incorretos.', 'INVALID_CREDENTIALS', 401, request, env);
  }

  const acctBucket = `login_acct_fail:${await sha256Hex(email)}`;

  const user = await dbCheck.db
    .prepare(
      `SELECT ${USER_AUTH_SELECT_COLUMNS}
       FROM users
       WHERE LOWER(TRIM(email)) = ?
       ORDER BY totp_enabled DESC, created_at ASC
       LIMIT 1`
    )
    .bind(email)
    .first<AuthUserRow>();

  if (!user) {
    await verifyPassword(password, DUMMY_PBKDF2_HASH);
    await recordRateLimitAttempt(
      dbCheck.db,
      ipBucket,
      IP_RATE_MAX_ATTEMPTS,
      IP_RATE_WINDOW_MS,
      LOCKOUT_DURATION_MS
    );
    await recordRateLimitAttempt(
      dbCheck.db,
      acctBucket,
      3,
      LOCKOUT_DURATION_MS,
      LOCKOUT_DURATION_MS
    );
    return errorJsonResponse('E-mail ou senha incorretos.', 'INVALID_CREDENTIALS', 401, request, env);
  }

  const nowMs = Date.now();
  const lockedUntilMs = user.login_locked_until ? Date.parse(user.login_locked_until) : 0;
  if (Number.isFinite(lockedUntilMs) && lockedUntilMs > nowMs) {
    const minutesLeft = Math.max(1, Math.ceil((lockedUntilMs - nowMs) / 60000));
    await recordRateLimitAttempt(
      dbCheck.db,
      ipBucket,
      IP_RATE_MAX_ATTEMPTS,
      IP_RATE_WINDOW_MS,
      LOCKOUT_DURATION_MS
    );
    return errorJsonResponse(
      `Login por senha pausado temporariamente após tentativas incorretas. Aguarde ${minutesLeft} minuto(s) ou utilize a recuperação por e-mail.`,
      'LOGIN_TEMPORARILY_PAUSED',
      429,
      request,
      env
    );
  }

  const passwordValid = await verifyPassword(password, user.password_hash);
  if (!passwordValid) {
    await recordRateLimitAttempt(
      dbCheck.db,
      ipBucket,
      IP_RATE_MAX_ATTEMPTS,
      IP_RATE_WINDOW_MS,
      LOCKOUT_DURATION_MS
    );
    await recordRateLimitAttempt(
      dbCheck.db,
      acctBucket,
      3,
      LOCKOUT_DURATION_MS,
      LOCKOUT_DURATION_MS
    );

    const prevFails =
      user.login_locked_until && lockedUntilMs <= nowMs
        ? 0
        : Number(user.failed_login_attempts ?? 0);
    const nextFails = prevFails + 1;
    const appRole = normalizeUserRole(user.role, user.email);

    await recordAdminAuditLog(dbCheck.db, {
      actorUserId: user.id,
      actorEmail: user.email,
      actorRole: appRole,
      action: 'LOGIN_FAILED',
      targetUserId: user.id,
      targetEmail: user.email,
      detail: `Tentativa de login com senha incorreta (${nextFails}/3).`,
    });

    if (nextFails >= 3) {
      const lockUntilIso = new Date(nowMs + LOCKOUT_DURATION_MS).toISOString();
      await dbCheck.db
        .prepare(
          `UPDATE users
           SET failed_login_attempts = ?, login_locked_until = ?,
               updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
           WHERE id = ?`
        )
        .bind(nextFails, lockUntilIso, user.id)
        .run();

      await recordAdminAuditLog(dbCheck.db, {
        actorUserId: user.id,
        actorEmail: user.email,
        actorRole: appRole,
        action: 'LOGIN_LOCKED_ATTEMPTS',
        targetUserId: user.id,
        targetEmail: user.email,
        detail: 'Login por senha pausado por 15 minutos após 3 tentativas incorretas seguidas.',
      });

      const lastSentMs = user.last_reset_email_sent_at
        ? Date.parse(user.last_reset_email_sent_at)
        : 0;
      const canSendResetEmail =
        !Number.isFinite(lastSentMs) || lastSentMs === 0 || nowMs - lastSentMs >= RESET_EMAIL_COOLDOWN_MS;

      if (canSendResetEmail) {
        const rawResetToken = generateSecureToken('rst', 24);
        const tokenHash = await sha256Hex(rawResetToken);
        const expiresAtIso = new Date(nowMs + RESET_TOKEN_TTL_MS).toISOString();
        const sentAtIso = new Date(nowMs).toISOString();

        await dbCheck.db
          .prepare(
            `INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at)
             VALUES (?, ?, ?, ?)`
          )
          .bind(generateSecureToken('prt', 9), user.id, tokenHash, expiresAtIso)
          .run();

        await dbCheck.db
          .prepare(`UPDATE users SET last_reset_email_sent_at = ? WHERE id = ?`)
          .bind(sentAtIso, user.id)
          .run();

        const origin = resolvePublicAppOrigin(request, env);
        const resetUrl = `${origin}/redefinir-senha?token=${encodeURIComponent(rawResetToken)}`;
        const delivery = await sendTransactionalResetEmail(dbCheck.db, env, {
          userId: user.id,
          email: user.email,
          name: user.name,
          resetUrl,
          reason: 'LOCKOUT_3_FAILS',
        });

        await recordAdminAuditLog(dbCheck.db, {
          actorUserId: user.id,
          actorEmail: user.email,
          actorRole: appRole,
          action:
            delivery.status === 'SENT'
              ? 'PASSWORD_RESET_EMAIL_SENT'
              : delivery.status === 'PENDING_CONFIG'
                ? 'PASSWORD_RESET_EMAIL_PENDING_CONFIG'
                : 'PASSWORD_RESET_EMAIL_FAILED',
          targetUserId: user.id,
          targetEmail: user.email,
          detail:
            delivery.status === 'SENT'
              ? 'E-mail de alerta e redefinição de senha enviado após 3 falhas consecutivas.'
              : `Envio de redefinição após 3 falhas registrado com status ${delivery.status}.`,
        });
      }

      return errorJsonResponse(
        'Login por senha pausado temporariamente após tentativas incorretas. Aguarde 15 minuto(s) antes de tentar novamente.',
        'LOGIN_TEMPORARILY_PAUSED',
        429,
        request,
        env
      );
    }

    await dbCheck.db
      .prepare(
        `UPDATE users
         SET failed_login_attempts = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ?`
      )
      .bind(nextFails, user.id)
      .run();

    return errorJsonResponse('E-mail ou senha incorretos.', 'INVALID_CREDENTIALS', 401, request, env);
  }

  // Password matched: validate temporary password status (single-use + 72h expiration)
  if (Number(user.must_change_password) === 1) {
    if (Number(user.temp_password_used) === 1) {
      return errorJsonResponse(
        'Senha temporária já utilizada ou invalidada. Solicite uma nova senha temporária ao administrador.',
        'TEMP_PASSWORD_ALREADY_USED',
        401,
        request,
        env
      );
    }
    if (user.temp_password_expires_at) {
      const expiresMs = Date.parse(user.temp_password_expires_at);
      if (Number.isFinite(expiresMs) && nowMs > expiresMs) {
        return errorJsonResponse(
          'Senha temporária expirada (validade de 72 horas). Solicite uma nova ao administrador.',
          'TEMP_PASSWORD_EXPIRED',
          401,
          request,
          env
        );
      }
    }
  }

  // Expired test accounts receive the exact same generic error as invalid credentials
  // (never reveal publicly that the email belongs to an expired test account).
  if (isTestAccountExpired(user, nowMs)) {
    return errorJsonResponse('E-mail ou senha incorretos.', 'INVALID_CREDENTIALS', 401, request, env);
  }

  if (user.subscription_status === 'SUSPENSA' || user.subscription_status === 'CANCELADA') {
    return errorJsonResponse(
      'Sua conta está suspensa ou cancelada. Entre em contato com suporte@buffetech.com.br.',
      'SUBSCRIPTION_INACTIVE',
      403,
      request,
      env
    );
  }

  // Reset lockout counters upon valid password verification
  if (Number(user.failed_login_attempts) > 0 || user.login_locked_until) {
    await dbCheck.db
      .prepare(
        `UPDATE users
         SET failed_login_attempts = 0, login_locked_until = NULL,
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ?`
      )
      .bind(user.id)
      .run();
  }
  await clearRateLimit(dbCheck.db, ipBucket);
  await clearRateLimit(dbCheck.db, acctBucket);

  const appRole = normalizeUserRole(user.role, user.email);
  const mustChangePassword = Number(user.must_change_password) === 1;
  const totpActive = hasActiveTotp(user);
  const mustSetupTotp = !totpActive;

  // Step 2: Mandatory first-access / 2FA activation restricted session (15 minutes, NO tenant_id)
  // Server-authoritative from D1: an account with active TOTP (totp_enabled = 1 AND totp_secret_enc present)
  // NEVER enters TOTP setup on login; if password is already changed it ALWAYS falls through to TOTP_CHALLENGE.
  if (mustChangePassword || mustSetupTotp) {
    const onboardingToken = await signJwt(
      {
        sub: user.id,
        scope: 'onboarding',
        email: user.email,
        role: appRole,
        name: user.name,
        token_version: Number(user.token_version ?? 1),
      },
      jwtSecret,
      ONBOARDING_TTL_SECONDS
    );

    return jsonResponse(
      {
        ok: true,
        authStage: 'ONBOARDING',
        token: onboardingToken,
        expiresInSeconds: ONBOARDING_TTL_SECONDS,
        pendingSteps: {
          mustChangePassword,
          mustSetupTotp,
        },
        user: buildPublicUserDto(user, true),
      },
      200,
      request,
      env
    );
  }

  // Step 3: Check per-account HttpOnly trusted-device cookie (only for active accounts with active 2FA)
  const trustedCheck = await validateTrustedDeviceOnLogin(dbCheck.db, request, user, nowMs);
  if (trustedCheck.valid) {
    const nowIso = new Date(nowMs).toISOString();
    await dbCheck.db
      .prepare(
        `UPDATE users
         SET last_login_at = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ?`
      )
      .bind(nowIso, user.id)
      .run();

    if (Number(user.is_test) === 1) {
      await recordAdminAuditLog(dbCheck.db, {
        actorUserId: user.id,
        actorEmail: user.email,
        actorRole: appRole,
        action: 'TEST_ADMIN_LOGIN',
        targetUserId: user.id,
        targetEmail: user.email,
        detail: 'Login de usuário teste administrador concluído via dispositivo confiável.',
      });
    }

    // IMPORTANT: `trusted_login: true` and NO `totp_verified_at` so sensitive actions
    // still require fresh step-up 6-digit Google Authenticator confirmation!
    const fullToken = await signJwt(
      {
        sub: user.id,
        scope: 'full',
        tenant_id: user.tenant_id,
        email: user.email,
        role: appRole,
        name: user.name,
        token_version: Number(user.token_version ?? 1),
        trusted_login: true,
      },
      jwtSecret,
      8 * 60 * 60
    );

    const setCookies = trustedCheck.refreshCookieHeader ? [trustedCheck.refreshCookieHeader] : undefined;

    return jsonResponse(
      {
        ok: true,
        authStage: 'AUTHENTICATED',
        trustedDeviceUsed: true,
        token: fullToken,
        user: buildPublicUserDto(user, false),
        subscription: buildSubscriptionDto(user),
      },
      200,
      request,
      env,
      false,
      setCookies
    );
  }

  // Step 4: Normal login issues 5-minute TOTP challenge restricted session (NO tenant_id)
  const challengeId = generateSecureToken('chl', 16);
  const challengeExpiresIso = new Date(nowMs + TOTP_CHALLENGE_TTL_SECONDS * 1000).toISOString();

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
      token_version: Number(user.token_version ?? 1),
    },
    jwtSecret,
    TOTP_CHALLENGE_TTL_SECONDS
  );

  const clearCookies = trustedCheck.clearCookieHeader ? [trustedCheck.clearCookieHeader] : undefined;

  return jsonResponse(
    {
      ok: true,
      authStage: 'TOTP_CHALLENGE',
      token: challengeToken,
      expiresInSeconds: TOTP_CHALLENGE_TTL_SECONDS,
    },
    200,
    request,
    env,
    false,
    clearCookies
  );
});

export async function onRequestPost(context: EventContext<Env>): Promise<Response> {
  return handlePost(context);
}
