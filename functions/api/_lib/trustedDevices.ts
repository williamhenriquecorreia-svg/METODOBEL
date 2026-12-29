/**
 * Edge-native Trusted Device & Step-Up 2FA helpers for Cloudflare Pages Functions + D1.
 * Zero Node.js dependencies — 100% Web Crypto API.
 */

import { hasActiveTotp, type AuthUserRow } from './auth-helpers';
import { recordAdminAuditLog } from './bootstrap';
import {
  generateSecureToken,
  getClientIp,
  sha256Hex,
  type JwtClaims,
} from './crypto';
import {
  checkRateLimitStatus,
  decryptTotpSecretWithContext,
  recordRateLimitAttempt,
  resolveTotpEncryptionContext,
  verifyTotpCode,
} from './totp';
import { normalizeUserRole, type D1Database, type Env } from './types';

export type TrustedDeviceTrustMode = 'none' | '30_days' | 'permanent';

export const TRUST_30_DAYS_SECONDS = 30 * 24 * 60 * 60;
export const TRUST_PERMANENT_COOKIE_MAX_AGE = 400 * 24 * 60 * 60;
export const STEP_UP_WINDOW_SECONDS = 10 * 60;

const TRUSTED_COOKIE_INVALID_WINDOW_MS = 15 * 60 * 1000;
const TRUSTED_COOKIE_INVALID_MAX_ATTEMPTS = 20;

export interface TrustedDeviceRow {
  id: string;
  user_id: string;
  token_hash: string;
  device_label: string;
  user_agent_hash: string | null;
  ip_hash: string | null;
  trust_mode: '30_days' | 'permanent';
  created_at: string;
  last_used_at: string;
  expires_at: string | null;
  revoked_at: string | null;
}

export function isTestAccountExpired(
  user: { is_test?: number | null; test_expires_at?: string | null } | null | undefined,
  nowMs = Date.now()
): boolean {
  if (!user || Number(user.is_test) !== 1) return false;
  if (typeof user.test_expires_at !== 'string' || !user.test_expires_at.trim()) return false;
  const expiresMs = Date.parse(user.test_expires_at);
  return Number.isFinite(expiresMs) && expiresMs <= nowMs;
}

export function normalizeTrustMode(value: unknown): TrustedDeviceTrustMode {
  if (value === '30_days' || value === 'permanent' || value === 'none') {
    return value;
  }
  return 'none';
}

/**
 * Generates an independent, non-PII cookie name per account derived strictly from `userId`.
 * Founder and master_admin accounts in the same browser never share or overwrite each other's trust.
 */
export async function getTrustedDeviceCookieName(userId: string): Promise<string> {
  const hash = await sha256Hex(`buffetech-trusted-device-cookie-v1:${userId}`);
  return `bt_td_${hash.slice(0, 16)}`;
}

export function parseCookieHeader(request: Request): Map<string, string> {
  const map = new Map<string, string>();
  const raw = request.headers.get('Cookie') || '';
  if (!raw) return map;

  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        map.set(key, decodeURIComponent(val));
      } catch {
        map.set(key, val);
      }
    }
  }
  return map;
}

export async function extractTrustedDeviceCookie(
  request: Request,
  userId: string
): Promise<{ cookieName: string; token: string | null }> {
  const cookieName = await getTrustedDeviceCookieName(userId);
  const cookies = parseCookieHeader(request);
  const raw = cookies.get(cookieName) || '';
  const token = raw.trim();
  return {
    cookieName,
    token: token.length >= 24 && token.length <= 256 ? token : null,
  };
}

export function isSecureCookieContext(request: Request): boolean {
  try {
    if (new URL(request.url).protocol === 'https:') return true;
  } catch {
    // ignore malformed url
  }
  const forwardedProto = (request.headers.get('X-Forwarded-Proto') || '').toLowerCase();
  return forwardedProto === 'https';
}

export function buildTrustedDeviceSetCookie(
  request: Request,
  cookieName: string,
  token: string,
  maxAgeSeconds: number
): string {
  const parts = [
    `${cookieName}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`,
  ];
  if (isSecureCookieContext(request)) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

export function buildClearTrustedDeviceCookie(request: Request, cookieName: string): string {
  const parts = [
    `${cookieName}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
  ];
  if (isSecureCookieContext(request)) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

export function parseDeviceLabel(userAgent: string): string {
  const ua = (userAgent || '').trim();
  if (!ua) return 'Navegador · Dispositivo';

  let browser = 'Navegador';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/OPR\/|Opera/i.test(ua)) browser = 'Opera';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/CriOS\/|Chrome\//i.test(ua)) browser = 'Chrome';
  else if (/Safari\//i.test(ua)) browser = 'Safari';

  let os = 'Dispositivo';
  if (/iPhone/i.test(ua)) os = 'iPhone';
  else if (/iPad/i.test(ua)) os = 'iPad';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/Mac OS X|Macintosh/i.test(ua)) os = 'macOS';
  else if (/Windows NT/i.test(ua)) os = 'Windows';
  else if (/Linux/i.test(ua)) os = 'Linux';

  return `${browser} · ${os}`;
}

/**
 * Creates a new trusted device record in D1 (storing ONLY SHA-256 hash of a 256-bit CSPRNG token)
 * and builds the per-account `HttpOnly` `Set-Cookie` header.
 */
export async function createTrustedDevice(
  db: D1Database,
  request: Request,
  user: Pick<AuthUserRow, 'id' | 'email' | 'role'>,
  mode: '30_days' | 'permanent',
  nowMs = Date.now()
): Promise<{ deviceId: string; cookieHeader: string; expiresAt: string | null }> {
  const cookieName = await getTrustedDeviceCookieName(user.id);
  const rawToken = generateSecureToken('tdk', 32); // 256 bits of Web Crypto entropy
  const tokenHash = await sha256Hex(rawToken);
  const deviceId = generateSecureToken('tdev', 9);

  const userAgent = request.headers.get('User-Agent') || '';
  const clientIp = getClientIp(request);
  const deviceLabel = parseDeviceLabel(userAgent);
  const uaHash = userAgent ? await sha256Hex(userAgent) : null;
  const ipHash = clientIp && clientIp !== 'unknown' ? await sha256Hex(clientIp) : null;

  const nowIso = new Date(nowMs).toISOString();
  const expiresAt =
    mode === '30_days' ? new Date(nowMs + TRUST_30_DAYS_SECONDS * 1000).toISOString() : null;
  const cookieMaxAge = mode === '30_days' ? TRUST_30_DAYS_SECONDS : TRUST_PERMANENT_COOKIE_MAX_AGE;

  await db
    .prepare(
      `INSERT INTO trusted_devices (
         id, user_id, token_hash, device_label, user_agent_hash, ip_hash,
         trust_mode, created_at, last_used_at, expires_at, revoked_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`
    )
    .bind(
      deviceId,
      user.id,
      tokenHash,
      deviceLabel,
      uaHash,
      ipHash,
      mode,
      nowIso,
      nowIso,
      expiresAt
    )
    .run();

  const appRole = normalizeUserRole(user.role, user.email);
  await recordAdminAuditLog(db, {
    actorUserId: user.id,
    actorEmail: user.email,
    actorRole: appRole,
    action: 'TRUSTED_DEVICE_CREATED',
    targetUserId: user.id,
    targetEmail: user.email,
    detail: `Dispositivo confiável registrado (${deviceLabel} · ${mode === 'permanent' ? 'permanente' : '30 dias'}).`,
  });

  return {
    deviceId,
    cookieHeader: buildTrustedDeviceSetCookie(request, cookieName, rawToken, cookieMaxAge),
    expiresAt,
  };
}

/**
 * Validates the per-account trusted-device cookie during `POST /api/auth/login`.
 * - Invalid/tampered/revoked/expired/wrong-account cookies NEVER count as password failures
 *   and ALWAYS fall back silently to the normal 6-digit TOTP challenge.
 * - Valid permanent devices refresh browser cookie `Max-Age` while keeping `expires_at = NULL` in D1.
 */
export async function validateTrustedDeviceOnLogin(
  db: D1Database,
  request: Request,
  user: Pick<AuthUserRow, 'id' | 'email' | 'role'>,
  nowMs = Date.now()
): Promise<
  | {
      valid: true;
      deviceId: string;
      trustMode: '30_days' | 'permanent';
      refreshCookieHeader: string | null;
    }
  | {
      valid: false;
      clearCookieHeader: string | null;
    }
> {
  const { cookieName, token } = await extractTrustedDeviceCookie(request, user.id);
  if (!token) {
    return { valid: false, clearCookieHeader: null };
  }

  const clientIp = getClientIp(request);
  const invalidBucket = `td_invalid_ip:${clientIp}`;
  const rateStatus = await checkRateLimitStatus(db, invalidBucket, TRUSTED_COOKIE_INVALID_WINDOW_MS);
  if (rateStatus.blocked) {
    return { valid: false, clearCookieHeader: null };
  }

  const tokenHash = await sha256Hex(token);
  const row = await db
    .prepare(
      `SELECT id, user_id, token_hash, device_label, user_agent_hash, ip_hash,
              trust_mode, created_at, last_used_at, expires_at, revoked_at
       FROM trusted_devices
       WHERE token_hash = ?
       LIMIT 1`
    )
    .bind(tokenHash)
    .first<TrustedDeviceRow>();

  const clearCookieHeader = buildClearTrustedDeviceCookie(request, cookieName);

  if (!row || row.user_id !== user.id || row.revoked_at) {
    await recordRateLimitAttempt(
      db,
      invalidBucket,
      TRUSTED_COOKIE_INVALID_MAX_ATTEMPTS,
      TRUSTED_COOKIE_INVALID_WINDOW_MS,
      TRUSTED_COOKIE_INVALID_WINDOW_MS
    );
    return { valid: false, clearCookieHeader };
  }

  const nowIso = new Date(nowMs).toISOString();
  const appRole = normalizeUserRole(user.role, user.email);

  if (row.expires_at) {
    const expiresMs = Date.parse(row.expires_at);
    if (Number.isFinite(expiresMs) && expiresMs <= nowMs) {
      await db
        .prepare(
          `UPDATE trusted_devices
           SET revoked_at = COALESCE(revoked_at, ?)
           WHERE id = ?`
        )
        .bind(nowIso, row.id)
        .run();

      await recordAdminAuditLog(db, {
        actorUserId: user.id,
        actorEmail: user.email,
        actorRole: appRole,
        action: 'TRUSTED_DEVICE_EXPIRED',
        targetUserId: user.id,
        targetEmail: user.email,
        detail: `Dispositivo confiável expirado (${row.device_label}); código do Google Authenticator solicitado novamente.`,
      });

      return { valid: false, clearCookieHeader };
    }
  }

  await db
    .prepare(`UPDATE trusted_devices SET last_used_at = ? WHERE id = ?`)
    .bind(nowIso, row.id)
    .run();

  await recordAdminAuditLog(db, {
    actorUserId: user.id,
    actorEmail: user.email,
    actorRole: appRole,
    action: 'TRUSTED_DEVICE_LOGIN',
    targetUserId: user.id,
    targetEmail: user.email,
    detail: `Login autenticado com dispositivo confiável (${row.device_label} · ${row.trust_mode === 'permanent' ? 'permanente' : '30 dias'}).`,
  });

  const refreshCookieHeader =
    row.trust_mode === 'permanent' && !row.expires_at
      ? buildTrustedDeviceSetCookie(request, cookieName, token, TRUST_PERMANENT_COOKIE_MAX_AGE)
      : null;

  return {
    valid: true,
    deviceId: row.id,
    trustMode: row.trust_mode,
    refreshCookieHeader,
  };
}

/**
 * Revokes all active trusted devices for a given user (used on password change/reset,
 * 2FA rotation/reset, account suspension, or admin temp password regeneration).
 */
export async function revokeAllTrustedDevicesForUser(
  db: D1Database,
  userId: string,
  reason: string,
  auditActor?: {
    actorUserId: string;
    actorEmail: string;
    actorRole: string;
    targetEmail?: string | null;
  }
): Promise<number> {
  const nowIso = new Date().toISOString();
  const res = await db
    .prepare(
      `UPDATE trusted_devices
       SET revoked_at = ?
       WHERE user_id = ? AND revoked_at IS NULL`
    )
    .bind(nowIso, userId)
    .run();

  const revokedCount = Number(res.meta?.changes ?? 0);
  if (revokedCount > 0 && auditActor) {
    await recordAdminAuditLog(db, {
      actorUserId: auditActor.actorUserId,
      actorEmail: auditActor.actorEmail,
      actorRole: auditActor.actorRole,
      action: 'TRUSTED_DEVICES_REVOKED_ALL',
      targetUserId: userId,
      targetEmail: auditActor.targetEmail ?? null,
      detail: `${revokedCount} dispositivo(s) confiável(is) revogado(s) automaticamente: ${reason}`,
    });
  }

  return revokedCount;
}

export function encodeStepUpStamp(tokenVersion: number, sessionIat: number, verifiedSec: number): string {
  return `${tokenVersion}:${sessionIat}:${verifiedSec}`;
}

export function parseStepUpStamp(
  raw: string | null | undefined
): { tokenVersion: number; sessionIat: number; verifiedSec: number } | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const parts = raw.trim().split(':');
  if (parts.length !== 3) return null;
  const tokenVersion = Number(parts[0]);
  const sessionIat = Number(parts[1]);
  const verifiedSec = Number(parts[2]);
  if (
    !Number.isFinite(tokenVersion) ||
    !Number.isFinite(sessionIat) ||
    !Number.isFinite(verifiedSec)
  ) {
    return null;
  }
  return { tokenVersion, sessionIat, verifiedSec };
}

/**
 * Enforces Step-Up 2FA for sensitive actions — EVEN when logged in via a trusted device.
 *
 * - If `options.alwaysRequireCode` is true: ALWAYS requires a valid current 6-digit `totpCode`.
 * - Otherwise:
 *   - Allows reuse ONLY if TOTP was verified in THIS exact session within the last 10 minutes
 *     (either at login via 6-digit TOTP when `!claims.trusted_login`, OR via a prior step-up
 *     verification in this exact session recorded in `users.last_totp_verified_at`).
 *   - Trusted-device sessions start with NO step-up confirmation, so their first sensitive action
 *     ALWAYS requires a fresh 6-digit Google Authenticator code!
 */
export async function requireStepUpTotp(
  db: D1Database,
  env: Env,
  claims: JwtClaims,
  user: Pick<
    AuthUserRow,
    | 'id'
    | 'email'
    | 'role'
    | 'totp_enabled'
    | 'totp_secret_enc'
    | 'totp_last_step'
    | 'token_version'
    | 'last_totp_verified_at'
  >,
  rawTotpCode: unknown,
  options?: { alwaysRequireCode?: boolean; actionLabel?: string }
): Promise<
  | { ok: true; verifiedNow: boolean }
  | { ok: false; status: number; code: string; error: string }
> {
  if (!hasActiveTotp(user) || !user.totp_secret_enc) {
    return {
      ok: false,
      status: 403,
      code: 'TOTP_NOT_ENABLED',
      error: 'O Google Authenticator precisa estar ativo para confirmar esta ação sensível.',
    };
  }

  const nowMs = Date.now();
  const nowSec = Math.floor(nowMs / 1000);
  const currentTokenVersion = Number(user.token_version ?? 1);
  const providedCode = typeof rawTotpCode === 'string' ? rawTotpCode.replace(/\s+/g, '') : '';

  if (!options?.alwaysRequireCode && !providedCode) {
    // 1. Recent normal TOTP login within 10 minutes (never true for trusted_login sessions)
    if (
      !claims.trusted_login &&
      typeof claims.totp_verified_at === 'number' &&
      nowSec - claims.totp_verified_at >= 0 &&
      nowSec - claims.totp_verified_at <= STEP_UP_WINDOW_SECONDS
    ) {
      return { ok: true, verifiedNow: false };
    }

    // 2. Recent step-up verification in THIS exact session (same token_version + session iat) within 10 minutes
    const stamp = parseStepUpStamp(user.last_totp_verified_at);
    if (
      stamp &&
      stamp.tokenVersion === currentTokenVersion &&
      stamp.sessionIat === claims.iat &&
      nowSec - stamp.verifiedSec >= 0 &&
      nowSec - stamp.verifiedSec <= STEP_UP_WINDOW_SECONDS
    ) {
      return { ok: true, verifiedNow: false };
    }

    const actionContext = options?.actionLabel ? ` (${options.actionLabel})` : '';
    return {
      ok: false,
      status: 403,
      code: 'TOTP_STEP_UP_REQUIRED',
      error: `Para confirmar esta ação sensível${actionContext}, informe o código atual de 6 dígitos do Google Authenticator.`,
    };
  }

  if (!/^\d{6}$/.test(providedCode)) {
    return {
      ok: false,
      status: providedCode ? 400 : 403,
      code: providedCode ? 'INVALID_TOTP_FORMAT' : 'TOTP_STEP_UP_REQUIRED',
      error: 'Informe o código atual de 6 dígitos do Google Authenticator para confirmar esta ação.',
    };
  }

  const cryptoCtx = resolveTotpEncryptionContext(env);
  if (!cryptoCtx) {
    return {
      ok: false,
      status: 503,
      code: 'TOTP_CRYPTO_UNAVAILABLE',
      error: 'Não foi possível validar o código do Google Authenticator no momento.',
    };
  }

  let decrypted: Awaited<ReturnType<typeof decryptTotpSecretWithContext>>;
  try {
    decrypted = await decryptTotpSecretWithContext(user.totp_secret_enc, cryptoCtx);
  } catch {
    return {
      ok: false,
      status: 503,
      code: 'TOTP_DECRYPTION_FAILED',
      error: 'Não foi possível validar o código do Google Authenticator no momento.',
    };
  }

  const check = await verifyTotpCode(decrypted.secret, providedCode, 1, nowMs);
  if (!check.valid || check.matchedStep === null) {
    return {
      ok: false,
      status: 401,
      code: 'INVALID_TOTP_CODE',
      error: 'Código do Google Authenticator incorreto ou expirado.',
    };
  }

  if (user.totp_last_step !== null && check.matchedStep <= Number(user.totp_last_step)) {
    return {
      ok: false,
      status: 401,
      code: 'TOTP_CODE_REUSED',
      error: 'Este código do Google Authenticator já foi utilizado. Aguarde o próximo código de 30 segundos.',
    };
  }

  const stamp = encodeStepUpStamp(currentTokenVersion, claims.iat, nowSec);
  await db
    .prepare(
      `UPDATE users
       SET totp_last_step = ?,
           last_totp_verified_at = ?,
           updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE id = ?`
    )
    .bind(check.matchedStep, stamp, user.id)
    .run();

  return { ok: true, verifiedNow: true };
}
