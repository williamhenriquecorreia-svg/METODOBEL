/**
 * 100% Edge-Native Web Crypto Helpers for Cloudflare Pages Functions / Workers.
 * Uses strictly `crypto.subtle`, `crypto.getRandomValues`, and `TextEncoder`
 * (zero Node.js modules such as `node:crypto`, `node:stream`, `jsonwebtoken`, or `bcryptjs`).
 */

import type { Env } from './types';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

// Cloudflare Workers Web Crypto PBKDF2 maximum supported iterations is 100,000.
const PBKDF2_ITERATIONS = 100_000;
const PBKDF2_KEY_BITS = 256;
const PBKDF2_SALT_BYTES = 16;

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(input: string): Uint8Array<ArrayBuffer> {
  const padded =
    input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (input.length % 4)) % 4);
  const binary = atob(padded);
  const buffer = new ArrayBuffer(binary.length);
  const out = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function timingSafeBytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

export function timingSafeStringEqual(a: string, b: string): boolean {
  const bytesA = encoder.encode(a);
  const bytesB = encoder.encode(b);
  if (bytesA.length !== bytesB.length) return false;
  return timingSafeBytesEqual(bytesA, bytesB);
}

/**
 * Derives a salted PBKDF2-SHA-256 password hash compatible with Cloudflare Workers Edge runtime.
 * Format: `pbkdf2_sha256$<iterations>$<salt_b64url>$<hash_b64url>`
 */
export async function hashPassword(password: string): Promise<string> {
  const salt = new Uint8Array(PBKDF2_SALT_BYTES);
  crypto.getRandomValues(salt);

  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );

  const derived = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    PBKDF2_KEY_BITS
  );

  const hashBytes = new Uint8Array(derived);
  return `pbkdf2_sha256$${PBKDF2_ITERATIONS}$${bytesToBase64Url(salt)}$${bytesToBase64Url(hashBytes)}`;
}

/**
 * Verifies a password against a PBKDF2-SHA-256 stored hash using constant-time comparison.
 * Safely returns `false` on malformed hashes without throwing uncaught exceptions.
 */
export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  if (typeof storedHash !== 'string' || !storedHash) return false;

  const parts = storedHash.split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2_sha256') {
    return false;
  }

  const iterations = Number(parts[1]);
  if (!Number.isInteger(iterations) || iterations < 10_000 || iterations > 100_000) {
    return false;
  }

  let salt: Uint8Array<ArrayBuffer>;
  let expectedHash: Uint8Array<ArrayBuffer>;
  try {
    salt = base64UrlToBytes(parts[2]);
    expectedHash = base64UrlToBytes(parts[3]);
  } catch {
    return false;
  }

  try {
    const keyMaterial = await crypto.subtle.importKey(
      'raw',
      encoder.encode(password),
      { name: 'PBKDF2' },
      false,
      ['deriveBits']
    );

    const derived = await crypto.subtle.deriveBits(
      {
        name: 'PBKDF2',
        salt,
        iterations,
        hash: 'SHA-256',
      },
      keyMaterial,
      expectedHash.length * 8
    );

    return timingSafeBytesEqual(new Uint8Array(derived), expectedHash);
  } catch {
    return false;
  }
}

export type AuthScope = 'full' | 'onboarding' | 'totp_challenge';

export interface JwtClaims {
  sub: string;
  scope: AuthScope;
  tenant_id?: string;
  challenge_id?: string;
  email: string;
  role: 'founder' | 'master_admin' | 'client' | 'team_member';
  name: string;
  token_version?: number;
  totp_verified_at?: number;
  trusted_login?: boolean;
  iat: number;
  exp: number;
}

export interface AuthenticatedDbUser {
  id: string;
  tenant_id: string;
  email: string;
  name: string;
  role: string;
  subscription_status: string;
  token_version: number;
  must_change_password: number;
  totp_enabled: number;
  totp_secret_enc: string | null;
  totp_last_step: number | null;
  is_test: number;
  test_expires_at: string | null;
  last_totp_verified_at: string | null;
}

async function importHmacKey(secret: string, usages: KeyUsage[]): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    usages
  );
}

/**
 * Signs an HS256 JWT using native Web Crypto HMAC-SHA256.
 * Restricted tokens (`onboarding` / `totp_challenge`) do NOT carry `tenant_id`.
 */
export async function signJwt(
  claims: Omit<JwtClaims, 'iat' | 'exp'>,
  secret: string,
  expiresInSeconds = 60 * 60 * 8
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const headerB64 = bytesToBase64Url(encoder.encode(JSON.stringify({ alg: 'HS256', typ: 'JWT' })));
  const payload: JwtClaims = {
    ...claims,
    iat: now,
    exp: now + expiresInSeconds,
  };
  const payloadB64 = bytesToBase64Url(encoder.encode(JSON.stringify(payload)));
  const signingInput = `${headerB64}.${payloadB64}`;

  const key = await importHmacKey(secret, ['sign']);
  const sigBuffer = await crypto.subtle.sign('HMAC', key, encoder.encode(signingInput));
  const sigB64 = bytesToBase64Url(new Uint8Array(sigBuffer));
  return `${signingInput}.${sigB64}`;
}

export async function verifyJwt(token: string, secret: string): Promise<JwtClaims | null> {
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  try {
    const header = JSON.parse(decoder.decode(base64UrlToBytes(parts[0]))) as {
      alg?: string;
      typ?: string;
    };
    if (header.alg !== 'HS256') return null;

    const signingInput = `${parts[0]}.${parts[1]}`;
    const signature = base64UrlToBytes(parts[2]);

    const key = await importHmacKey(secret, ['verify']);
    const valid = await crypto.subtle.verify(
      'HMAC',
      key,
      signature,
      encoder.encode(signingInput)
    );
    if (!valid) return null;

    const payload = JSON.parse(decoder.decode(base64UrlToBytes(parts[1]))) as JwtClaims;
    const now = Math.floor(Date.now() / 1000);
    if (!payload.sub || !payload.exp || payload.exp <= now) {
      return null;
    }

    if (
      payload.scope !== 'full' &&
      payload.scope !== 'onboarding' &&
      payload.scope !== 'totp_challenge'
    ) {
      return null;
    }

    if (payload.scope === 'full' && !payload.tenant_id) {
      return null;
    }

    if (payload.scope === 'totp_challenge' && !payload.challenge_id) {
      return null;
    }

    return payload;
  } catch {
    return null;
  }
}

export async function requireAuth(
  request: Request,
  env: Env,
  options?: { allowedScopes?: AuthScope[] }
): Promise<
  | { ok: true; claims: JwtClaims; dbUser?: AuthenticatedDbUser }
  | { ok: false; status: number; code: string; error: string }
> {
  const allowedScopes = options?.allowedScopes ?? ['full'];
  const secret = typeof env?.JWT_SECRET === 'string' ? env.JWT_SECRET.trim() : '';
  if (!secret) {
    console.error('[BuffeTech Auth] JWT_SECRET não configurado no ambiente.');
    return {
      ok: false,
      status: 500,
      code: 'MISSING_JWT_SECRET',
      error: 'Serviço de autenticação temporariamente indisponível. Tente novamente em alguns minutos.',
    };
  }

  const authHeader = request.headers.get('Authorization') || '';
  if (!authHeader.startsWith('Bearer ')) {
    return {
      ok: false,
      status: 401,
      code: 'MISSING_AUTH_TOKEN',
      error: 'Token de autenticação ausente.',
    };
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    return {
      ok: false,
      status: 401,
      code: 'EMPTY_AUTH_TOKEN',
      error: 'Token Bearer vazio.',
    };
  }

  const claims = await verifyJwt(token, secret);
  if (!claims) {
    return {
      ok: false,
      status: 401,
      code: 'INVALID_OR_EXPIRED_TOKEN',
      error: 'Sessão inválida ou expirada.',
    };
  }

  if (!allowedScopes.includes(claims.scope)) {
    return {
      ok: false,
      status: 403,
      code: 'FORBIDDEN_SESSION_SCOPE',
      error: 'Sessão restrita: conclua a troca de senha e o Google Authenticator antes de acessar a plataforma.',
    };
  }

  let resolvedDbUser: AuthenticatedDbUser | undefined;

  // Enforce live D1 status, token_version revocation, 2FA state, and authoritative tenant_id/role
  if (env?.DB && typeof env.DB.prepare === 'function') {
    const dbUser = await env.DB
      .prepare(
        `SELECT id, tenant_id, email, name, role, subscription_status, token_version,
                must_change_password, totp_enabled, totp_secret_enc, totp_last_step,
                is_test, test_expires_at, last_totp_verified_at
         FROM users WHERE id = ? LIMIT 1`
      )
      .bind(claims.sub)
      .first<AuthenticatedDbUser>();

    if (!dbUser) {
      return {
        ok: false,
        status: 401,
        code: 'USER_NOT_FOUND',
        error: 'Sessão encerrada: usuário não encontrado.',
      };
    }

    if (dbUser.subscription_status === 'SUSPENSA' || dbUser.subscription_status === 'CANCELADA') {
      return {
        ok: false,
        status: 403,
        code: 'ACCOUNT_SUSPENDED',
        error: 'Sua conta está bloqueada ou suspensa. Contate o suporte.',
      };
    }

    if (
      Number(dbUser.is_test) === 1 &&
      typeof dbUser.test_expires_at === 'string' &&
      dbUser.test_expires_at.trim().length > 0
    ) {
      const expiresMs = Date.parse(dbUser.test_expires_at);
      if (Number.isFinite(expiresMs) && expiresMs <= Date.now()) {
        return {
          ok: false,
          status: 401,
          code: 'SESSION_EXPIRED',
          error: 'Sessão inválida ou expirada.',
        };
      }
    }

    const dbTokenVersion = Number(dbUser.token_version ?? 1);
    const claimTokenVersion = Number(claims.token_version ?? 1);
    if (dbTokenVersion !== claimTokenVersion) {
      return {
        ok: false,
        status: 401,
        code: 'SESSION_REVOKED',
        error: 'Sessão revogada por medida de segurança. Faça login novamente.',
      };
    }

    if (claims.scope === 'full') {
      if (dbUser.tenant_id !== claims.tenant_id) {
        return {
          ok: false,
          status: 401,
          code: 'TENANT_MISMATCH',
          error: 'Inconsistência de tenant na sessão. Faça login novamente.',
        };
      }

      if (
        Number(dbUser.must_change_password) === 1 ||
        Number(dbUser.totp_enabled) !== 1 ||
        !dbUser.totp_secret_enc ||
        !dbUser.totp_secret_enc.trim()
      ) {
        return {
          ok: false,
          status: 403,
          code: 'ONBOARDING_INCOMPLETE',
          error: 'Sessão bloqueada até concluir a troca de senha e ativar o Google Authenticator.',
        };
      }
    }

    resolvedDbUser = dbUser;
  }

  return { ok: true, claims, dbUser: resolvedDbUser };
}

export function verifyWebhookKey(
  request: Request,
  env: Env
): { ok: true } | { ok: false; status: number; code: string; error: string } {
  const expected = typeof env?.WEBHOOK_API_KEY === 'string' ? env.WEBHOOK_API_KEY.trim() : '';
  if (!expected) {
    return {
      ok: false,
      status: 500,
      code: 'MISSING_WEBHOOK_API_KEY',
      error: 'Segredo WEBHOOK_API_KEY não configurado nas variáveis secretas do Cloudflare Pages.',
    };
  }

  const headerKey =
    request.headers.get('X-Webhook-Key') ||
    request.headers.get('x-api-key') ||
    (request.headers.get('Authorization')?.startsWith('Bearer ')
      ? request.headers.get('Authorization')!.slice(7).trim()
      : '');

  if (!headerKey || !timingSafeStringEqual(headerKey.trim(), expected)) {
    return {
      ok: false,
      status: 401,
      code: 'INVALID_WEBHOOK_KEY',
      error: 'Chave de webhook inválida ou ausente.',
    };
  }

  return { ok: true };
}

export function generateSecureToken(prefix: string, byteLength = 12): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return `${prefix}-${bytesToBase64Url(bytes)}`;
}

export function generateProvisionalPassword(): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnpqrstuvwxyz';
  const digits = '23456789';
  const symbols = '@#$!*';
  const all = upper + lower + digits + symbols;
  const pick = (pool: string, byte: number) => pool[byte % pool.length];

  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);

  const chars: string[] = [
    pick(upper, bytes[0]),
    pick(lower, bytes[1]),
    pick(digits, bytes[2]),
    pick(symbols, bytes[3]),
  ];

  for (let i = 4; i < bytes.length; i += 1) {
    chars.push(pick(all, bytes[i]));
  }

  // Fisher-Yates shuffle with extra random bytes
  const shuffleBytes = new Uint8Array(chars.length);
  crypto.getRandomValues(shuffleBytes);
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = shuffleBytes[i] % (i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }

  return chars.join('');
}

export async function sha256Hex(content: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(content));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function getClientIp(request: Request): string {
  const cfIp = request.headers.get('CF-Connecting-IP');
  if (cfIp && cfIp.trim()) return cfIp.trim();
  const forwarded = request.headers.get('X-Forwarded-For');
  if (forwarded && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return 'unknown';
}
