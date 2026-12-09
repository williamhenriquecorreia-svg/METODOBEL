import { requireAuth, signJwt, verifyPassword } from '../_lib/crypto';
import {
  jsonResponse,
  optionsResponse,
  type Env,
  type PagesFunction,
} from '../_lib/types';

interface UserRow {
  id: string;
  name: string;
  email: string;
  password_hash: string;
  role: 'CLIENT' | 'MENTOR_ADMIN';
  must_change_password: number;
  active_modules_json: string;
  subscription_status: string;
  plan_name: string;
  created_at: string;
}

export const onRequestOptions: PagesFunction<Env> = async ({ request, env }) =>
  optionsResponse(request, env);

/**
 * GET /api/auth/login — Validates the current Bearer JWT and returns the active user profile.
 */
export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await requireAuth(request, env);
  if (!auth.ok) {
    return jsonResponse({ error: auth.error }, auth.status, request, env);
  }

  const user = await env.DB.prepare(
    `SELECT id, name, email, role, must_change_password, active_modules_json, subscription_status, plan_name, created_at
     FROM users WHERE id = ? LIMIT 1`
  )
    .bind(auth.claims.sub)
    .first<Omit<UserRow, 'password_hash'>>();

  if (!user) {
    return jsonResponse({ error: 'Usuário não encontrado.' }, 404, request, env);
  }

  if (user.subscription_status === 'SUSPENSA' || user.subscription_status === 'CANCELADA') {
    return jsonResponse(
      { error: 'Assinatura suspensa ou cancelada. Contate o suporte da BuffeTech.' },
      403,
      request,
      env
    );
  }

  let enabledAddons: Record<string, boolean> = {};
  try {
    enabledAddons = JSON.parse(user.active_modules_json || '{}');
  } catch {
    enabledAddons = {};
  }

  return jsonResponse(
    {
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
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
};

/**
 * POST /api/auth/login — Authenticates user against Cloudflare D1 using PBKDF2 + issues HS256 JWT.
 */
export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  if (!env.JWT_SECRET || env.JWT_SECRET.length < 16) {
    return jsonResponse(
      { error: 'JWT_SECRET não configurado no servidor Cloudflare.' },
      503,
      request,
      env
    );
  }

  let body: { email?: unknown; password?: unknown };
  try {
    body = (await request.json()) as { email?: unknown; password?: unknown };
  } catch {
    return jsonResponse({ error: 'Corpo JSON inválido.' }, 400, request, env);
  }

  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';

  if (!email || !password || email.length > 254 || password.length > 256) {
    return jsonResponse(
      { error: 'Informe e-mail e senha válidos.' },
      400,
      request,
      env
    );
  }

  const user = await env.DB.prepare(
    `SELECT id, name, email, password_hash, role, must_change_password, active_modules_json, subscription_status, plan_name, created_at
     FROM users WHERE email = ? LIMIT 1`
  )
    .bind(email)
    .first<UserRow>();

  if (!user) {
    return jsonResponse(
      { error: 'E-mail ou senha inválidos. Verifique as credenciais e tente novamente.' },
      401,
      request,
      env
    );
  }

  const passwordValid = await verifyPassword(password, user.password_hash);
  if (!passwordValid) {
    return jsonResponse(
      { error: 'E-mail ou senha inválidos. Verifique as credenciais e tente novamente.' },
      401,
      request,
      env
    );
  }

  if (user.subscription_status === 'SUSPENSA' || user.subscription_status === 'CANCELADA') {
    return jsonResponse(
      { error: 'Sua conta está suspensa ou cancelada. Entre em contato com suporte@buffetech.com.br.' },
      403,
      request,
      env
    );
  }

  const token = await signJwt(
    {
      sub: user.id,
      email: user.email,
      role: user.role,
      name: user.name,
    },
    env.JWT_SECRET
  );

  let enabledAddons: Record<string, boolean> = {};
  try {
    enabledAddons = JSON.parse(user.active_modules_json || '{}');
  } catch {
    enabledAddons = {};
  }

  return jsonResponse(
    {
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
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
};
