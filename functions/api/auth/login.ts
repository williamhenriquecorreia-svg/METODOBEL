import { bootstrapDatabase } from '../_lib/bootstrap';
import { requireAuth, signJwt, verifyPassword } from '../_lib/crypto';
import {
  errorJsonResponse,
  isAdminRole,
  jsonResponse,
  normalizeUserRole,
  optionsResponse,
  parseActiveModulesToAddonMap,
  requireDatabase,
  safeHandler,
  type DbUserRole,
  type Env,
  type PagesFunction,
} from '../_lib/types';

interface UserRow {
  id: string;
  tenant_id: string;
  name: string;
  email: string;
  password_hash: string;
  role: DbUserRole;
  must_change_password: number;
  active_modules_json: string;
  subscription_status: string;
  plan_name: string;
  token_version: number;
  created_at: string;
}

export const onRequestOptions: PagesFunction<Env> = async ({ request, env }) =>
  optionsResponse(request, env);

/**
 * GET /api/auth/login — Validates the current Bearer JWT and returns the active user profile.
 */
export const onRequestGet: PagesFunction<Env> = safeHandler(async ({ request, env }) => {
  const dbCheck = requireDatabase(env, request);
  if (!dbCheck.ok) return dbCheck.response;

  await bootstrapDatabase(dbCheck.db, env);

  const auth = await requireAuth(request, env);
  if (!auth.ok) {
    return errorJsonResponse(auth.error, auth.code, auth.status, request, env);
  }

  const user = await dbCheck.db
    .prepare(
      `SELECT id, tenant_id, name, email, role, must_change_password, active_modules_json,
              subscription_status, plan_name, token_version, created_at
       FROM users WHERE id = ? LIMIT 1`
    )
    .bind(auth.claims.sub)
    .first<Omit<UserRow, 'password_hash'>>();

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

  const appRole = normalizeUserRole(user.role, user.email);
  const enabledAddons = parseActiveModulesToAddonMap(
    user.active_modules_json,
    isAdminRole(user.role, user.email)
  );

  return jsonResponse(
    {
      ok: true,
      user: {
        id: user.id,
        tenantId: user.tenant_id,
        name: user.name,
        email: user.email,
        role: appRole,
        mustChangePassword: Boolean(user.must_change_password),
        createdAt: user.created_at,
      },
      subscription: {
        planName: user.plan_name,
        status: user.subscription_status,
        enabledAddons,
      },
    },
    200,
    request,
    env
  );
});

/**
 * POST /api/auth/login — Auto-bootstraps D1 if needed, authenticates user using PBKDF2,
 * and issues HS256 JWT containing authoritative `tenant_id`, `role`, and `token_version`.
 */
export const onRequestPost: PagesFunction<Env> = safeHandler(async ({ request, env }) => {
  const dbCheck = requireDatabase(env, request);
  if (!dbCheck.ok) return dbCheck.response;

  const jwtSecret = typeof env?.JWT_SECRET === 'string' ? env.JWT_SECRET.trim() : '';
  if (!jwtSecret) {
    return errorJsonResponse(
      'Segredo JWT_SECRET não configurado no servidor Cloudflare Pages.',
      'MISSING_JWT_SECRET',
      500,
      request,
      env
    );
  }

  await bootstrapDatabase(dbCheck.db, env);

  let body: { email?: unknown; password?: unknown };
  try {
    body = (await request.json()) as { email?: unknown; password?: unknown };
  } catch {
    return errorJsonResponse('Corpo JSON inválido.', 'INVALID_JSON', 400, request, env);
  }

  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';

  if (!email || !password || email.length > 254 || password.length > 256) {
    return errorJsonResponse(
      'Informe e-mail e senha válidos.',
      'INVALID_CREDENTIALS_INPUT',
      400,
      request,
      env
    );
  }

  const user = await dbCheck.db
    .prepare(
      `SELECT id, tenant_id, name, email, password_hash, role, must_change_password,
              active_modules_json, subscription_status, plan_name, token_version, created_at
       FROM users WHERE email = ? LIMIT 1`
    )
    .bind(email)
    .first<UserRow>();

  if (!user) {
    return errorJsonResponse(
      'E-mail ou senha inválidos. Verifique as credenciais e tente novamente.',
      'INVALID_CREDENTIALS',
      401,
      request,
      env
    );
  }

  const passwordValid = await verifyPassword(password, user.password_hash);
  if (!passwordValid) {
    return errorJsonResponse(
      'E-mail ou senha inválidos. Verifique as credenciais e tente novamente.',
      'INVALID_CREDENTIALS',
      401,
      request,
      env
    );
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

  const appRole = normalizeUserRole(user.role, user.email);
  const enabledAddons = parseActiveModulesToAddonMap(
    user.active_modules_json,
    isAdminRole(user.role, user.email)
  );

  const token = await signJwt(
    {
      sub: user.id,
      tenant_id: user.tenant_id,
      email: user.email,
      role: appRole,
      name: user.name,
      token_version: Number(user.token_version ?? 1),
    },
    jwtSecret
  );

  return jsonResponse(
    {
      ok: true,
      token,
      user: {
        id: user.id,
        tenantId: user.tenant_id,
        name: user.name,
        email: user.email,
        role: appRole,
        mustChangePassword: Boolean(user.must_change_password),
        createdAt: user.created_at,
      },
      subscription: {
        planName: user.plan_name,
        status: user.subscription_status,
        enabledAddons,
      },
    },
    200,
    request,
    env
  );
});
