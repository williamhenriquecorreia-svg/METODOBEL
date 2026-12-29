import { bootstrapDatabase, recordAdminAuditLog } from '../_lib/bootstrap';
import { requireAuth, sha256Hex } from '../_lib/crypto';
import {
  buildClearTrustedDeviceCookie,
  extractTrustedDeviceCookie,
  revokeAllTrustedDevicesForUser,
  type TrustedDeviceRow,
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
 * GET /api/auth/trusted-devices
 * Lists the authenticated user's own active (non-revoked, non-expired) trusted devices.
 */
const handleGet: PagesFunction<Env> = safeHandler(async ({ request, env }) => {
  const dbCheck = requireDatabase(env, request);
  if (!dbCheck.ok) return dbCheck.response;

  await bootstrapDatabase(dbCheck.db, env);

  const auth = await requireAuth(request, env, { allowedScopes: ['full'] });
  if (!auth.ok) {
    return errorJsonResponse(auth.error, auth.code, auth.status, request, env);
  }

  const userId = auth.claims.sub;
  const { token } = await extractTrustedDeviceCookie(request, userId);
  const currentTokenHash = token ? await sha256Hex(token) : null;

  const rowsRes = await dbCheck.db
    .prepare(
      `SELECT id, user_id, token_hash, device_label, trust_mode, created_at, last_used_at, expires_at, revoked_at
       FROM trusted_devices
       WHERE user_id = ? AND revoked_at IS NULL
       ORDER BY last_used_at DESC, created_at DESC`
    )
    .bind(userId)
    .all<TrustedDeviceRow>();

  const nowMs = Date.now();
  const activeDevices = (rowsRes.results || [])
    .filter((row) => {
      if (!row.expires_at) return true;
      const expMs = Date.parse(row.expires_at);
      return !Number.isFinite(expMs) || expMs > nowMs;
    })
    .map((row) => ({
      id: row.id,
      deviceLabel: row.device_label,
      trustMode: row.trust_mode,
      createdAt: row.created_at,
      lastUsedAt: row.last_used_at,
      expiresAt: row.expires_at,
      isCurrent: Boolean(currentTokenHash && row.token_hash === currentTokenHash),
    }));

  return jsonResponse({ ok: true, devices: activeDevices }, 200, request, env);
});

/**
 * DELETE /api/auth/trusted-devices (also accepts POST with `{ action, deviceId, revokeAll }`)
 * Revokes a specific trusted device belonging to the authenticated user OR all own trusted devices.
 */
const handleRevoke: PagesFunction<Env> = safeHandler(async ({ request, env }) => {
  const dbCheck = requireDatabase(env, request);
  if (!dbCheck.ok) return dbCheck.response;

  await bootstrapDatabase(dbCheck.db, env);

  const auth = await requireAuth(request, env, { allowedScopes: ['full'] });
  if (!auth.ok) {
    return errorJsonResponse(auth.error, auth.code, auth.status, request, env);
  }

  const userId = auth.claims.sub;
  const actorRole = normalizeUserRole(auth.claims.role, auth.claims.email);
  const url = new URL(request.url);

  let body: { deviceId?: unknown; revokeAll?: unknown; action?: unknown } = {};
  try {
    const raw = await request.text();
    if (raw.trim()) {
      body = JSON.parse(raw) as typeof body;
    }
  } catch {
    return errorJsonResponse('Corpo JSON inválido.', 'INVALID_JSON', 400, request, env);
  }

  const revokeAll =
    body.revokeAll === true ||
    (typeof body.action === 'string' && body.action.trim().toUpperCase() === 'REVOKE_ALL') ||
    url.searchParams.get('all') === 'true';

  const deviceId =
    (typeof body.deviceId === 'string' ? body.deviceId.trim() : '') ||
    (url.searchParams.get('deviceId') || '').trim();

  const { cookieName, token } = await extractTrustedDeviceCookie(request, userId);
  const currentTokenHash = token ? await sha256Hex(token) : null;

  if (revokeAll) {
    const revokedCount = await revokeAllTrustedDevicesForUser(
      dbCheck.db,
      userId,
      'revogação manual de todos os dispositivos confiáveis pelo usuário em Configurações.',
      {
        actorUserId: userId,
        actorEmail: auth.claims.email,
        actorRole,
        targetEmail: auth.claims.email,
      }
    );

    const clearCookie = buildClearTrustedDeviceCookie(request, cookieName);
    return jsonResponse(
      {
        ok: true,
        revokedAll: true,
        revokedCount,
        message: 'Todos os dispositivos confiáveis foram revogados.',
      },
      200,
      request,
      env,
      false,
      [clearCookie]
    );
  }

  if (!deviceId) {
    return errorJsonResponse(
      'Informe o dispositivo a revogar ou selecione revogar todos.',
      'MISSING_DEVICE_ID',
      400,
      request,
      env
    );
  }

  const existing = await dbCheck.db
    .prepare(
      `SELECT id, user_id, token_hash, device_label, revoked_at
       FROM trusted_devices
       WHERE id = ? AND user_id = ?
       LIMIT 1`
    )
    .bind(deviceId, userId)
    .first<{
      id: string;
      user_id: string;
      token_hash: string;
      device_label: string;
      revoked_at: string | null;
    }>();

  if (!existing) {
    return errorJsonResponse(
      'Dispositivo confiável não encontrado.',
      'TRUSTED_DEVICE_NOT_FOUND',
      404,
      request,
      env
    );
  }

  const nowIso = new Date().toISOString();
  if (!existing.revoked_at) {
    await dbCheck.db
      .prepare(`UPDATE trusted_devices SET revoked_at = ? WHERE id = ? AND user_id = ?`)
      .bind(nowIso, existing.id, userId)
      .run();

    await recordAdminAuditLog(dbCheck.db, {
      actorUserId: userId,
      actorEmail: auth.claims.email,
      actorRole,
      action: 'TRUSTED_DEVICE_REVOKED',
      targetUserId: userId,
      targetEmail: auth.claims.email,
      detail: `Dispositivo confiável revogado manualmente pelo usuário (${existing.device_label}).`,
    });
  }

  const isCurrent = Boolean(currentTokenHash && existing.token_hash === currentTokenHash);
  const setCookies = isCurrent ? [buildClearTrustedDeviceCookie(request, cookieName)] : undefined;

  return jsonResponse(
    {
      ok: true,
      revokedDeviceId: existing.id,
      wasCurrentDevice: isCurrent,
      message: 'Dispositivo confiável revogado com sucesso.',
    },
    200,
    request,
    env,
    false,
    setCookies
  );
});

export async function onRequestGet(context: EventContext<Env>): Promise<Response> {
  return handleGet(context);
}

export async function onRequestDelete(context: EventContext<Env>): Promise<Response> {
  return handleRevoke(context);
}

export async function onRequestPost(context: EventContext<Env>): Promise<Response> {
  return handleRevoke(context);
}
