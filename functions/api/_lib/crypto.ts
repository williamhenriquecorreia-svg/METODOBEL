/**
 * Edge-Native Web Crypto Helpers for Cloudflare Pages Functions / Workers.
 * Uses strictly `crypto.subtle` and `crypto.getRandomValues` (zero Node.js dependencies).
 */

import type { Env } from './types';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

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
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (input.length % 4)) % 4);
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

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2_sha256') {
    return false;
  }

  const iterations = Number(parts[1]);
  if (!Number.isInteger(iterations) || iterations < 10_000 || iterations > 500_000) {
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
}

export interface JwtClaims {
  sub: string;
  email: string;
  role: 'CLIENT' | 'MENTOR_ADMIN';
  name: string;
  iat: number;
  exp: number;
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
 * Signs an HS256 JWT using Web Crypto HMAC-SHA256.
 */
export async function signJwt(
  claims: Omit<JwtClaims, 'iat' | 'exp'>,
  secret: string,
  expiresInSeconds = 60 * 60 * 24 * 7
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

    return payload;
  } catch {
    return null;
  }
}

export async function requireAuth(
  request: Request,
  env: Env
): Promise<{ ok: true; claims: JwtClaims } | { ok: false; status: number; error: string }> {
  if (!env.JWT_SECRET || env.JWT_SECRET.length < 16) {
    return {
      ok: false,
      status: 503,
      error: 'JWT_SECRET não configurado no ambiente do servidor Cloudflare.',
    };
  }

  const authHeader = request.headers.get('Authorization') || '';
  if (!authHeader.startsWith('Bearer ')) {
    return { ok: false, status: 401, error: 'Token de autenticação ausente.' };
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    return { ok: false, status: 401, error: 'Token Bearer vazio.' };
  }

  const claims = await verifyJwt(token, env.JWT_SECRET);
  if (!claims) {
    return { ok: false, status: 401, error: 'Sessão inválida ou expirada.' };
  }

  return { ok: true, claims };
}

export function verifyWebhookKey(
  request: Request,
  env: Env
): { ok: true } | { ok: false; status: number; error: string } {
  const expected = env.WEBHOOK_API_KEY;
  if (!expected || expected.length < 16) {
    return {
      ok: false,
      status: 503,
      error: 'WEBHOOK_API_KEY não configurada nas variáveis secretas do Cloudflare.',
    };
  }

  const headerKey =
    request.headers.get('X-Webhook-Key') ||
    request.headers.get('x-api-key') ||
    (request.headers.get('Authorization')?.startsWith('Bearer ')
      ? request.headers.get('Authorization')!.slice(7).trim()
      : '');

  if (!headerKey || !timingSafeStringEqual(headerKey, expected)) {
    return { ok: false, status: 401, error: 'Chave de webhook inválida ou ausente.' };
  }

  return { ok: true };
}

export function generateSecureToken(prefix: string, byteLength = 12): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return `${prefix}-${bytesToBase64Url(bytes)}`;
}

export function generateProvisionalPassword(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const bytes = new Uint8Array(10);
  crypto.getRandomValues(bytes);
  let body = '';
  for (let i = 0; i < bytes.length; i += 1) {
    body += alphabet[bytes[i] % alphabet.length];
  }
  return `BT-${body.slice(0, 5)}-${body.slice(5)}`;
}

export async function sha256Hex(content: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(content));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}
