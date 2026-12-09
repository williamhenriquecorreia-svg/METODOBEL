import { bootstrapDatabase } from '../_lib/bootstrap';
import { hashPassword, requireAuth, signJwt, verifyPassword } from '../_lib/crypto';
import {
  errorJsonResponse,
  jsonResponse,
  normalizeUserRole,
  optionsResponse,
  requireDatabase,
  safeHandler,
  type DbUserRole,
  type Env,
  type PagesFunction,
} from '../_lib/types';

interface UserPasswordRow {
  id: string;
  name: string;
  email: string;
  password_hash: string;
  role: DbUserRole;
  must_change_password: number;
  subscription_status: string;
  created_at: string;
}

export const onRequestOptions: PagesFunction<Env> = async ({ request, env }) =>
  optionsResponse(request, env);

/**
 * POST /api/auth/change-password
 * Requires Bearer JWT. Enforces password policy, hashes with Web Crypto PBKDF2-SHA256,
 * clears `must_change_password = 0`, and rotates the session JWT.
 */
export const onRequestPost: PagesFunction<Env> = safeHandler(async ({ request, env }) => {
  const dbCheck = requireDatabase(env, request);
  if (!dbCheck.ok) return dbCheck.response;

  await bootstrapDatabase(dbCheck.db, env);

  const auth = await requireAuth(request, env);
  if (!auth.ok) {
    return errorJsonResponse(auth.error, auth.code, auth.status, request, env);
  }

  let body: { currentPassword?: unknown; newPassword?: unknown };
  try {
    body = (await request.json()) as { currentPassword?: unknown; newPassword?: unknown };
  } catch {
    return errorJsonResponse('Corpo JSON inválido.', 'INVALID_JSON', 400, request, env);
  }

  const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
  const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';

  if (
    newPassword.length < 8 ||
    newPassword.length > 128 ||
    !/[A-Za-z]/.test(newPassword) ||
    !/\d/.test(newPassword)
  ) {
    return errorJsonResponse(
      'A nova senha deve ter no mínimo 8 caracteres, incluindo letras e números.',
      'WEAK_PASSWORD',
      400,
      request,
      env
    );
  }

  const user = await dbCheck.db
    .prepare(
      `SELECT id, name, email, password_hash, role, must_change_password, subscription_status, created_at
       FROM users WHERE id = ? LIMIT 1`
    )
    .bind(auth.claims.sub)
    .first<UserPasswordRow>();

  if (!user) {
    return errorJsonResponse('Usuário não encontrado.', 'USER_NOT_FOUND', 404, request, env);
  }

  if (!user.must_change_password) {
    if (!currentPassword) {
      return errorJsonResponse(
        'Informe sua senha atual para confirmar a alteração.',
        'MISSING_CURRENT_PASSWORD',
        400,
        request,
        env
      );
    }
    const matches = await verifyPassword(currentPassword, user.password_hash);
    if (!matches) {
      return errorJsonResponse(
        'Senha atual incorreta.',
        'INVALID_CURRENT_PASSWORD',
        401,
        request,
        env
      );
    }
  }

  const newHash = await hashPassword(newPassword);
  const nextStatus =
    user.subscription_status === 'PENDENTE_PRIMEIRO_ACESSO' ? 'ATIVA' : user.subscription_status;

  await dbCheck.db
    .prepare(
      `UPDATE users
       SET password_hash = ?,
           must_change_password = 0,
           subscription_status = ?,
           updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE id = ?`
    )
    .bind(newHash, nextStatus, user.id)
    .run();

  const appRole = normalizeUserRole(user.role);
  const refreshedToken = await signJwt(
    {
      sub: user.id,
      email: user.email,
      role: appRole,
      name: user.name,
    },
    env.JWT_SECRET!.trim()
  );

  return jsonResponse(
    {
      ok: true,
      token: refreshedToken,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: appRole,
        mustChangePassword: false,
        createdAt: user.created_at,
      },
    },
    200,
    request,
    env
  );
});
