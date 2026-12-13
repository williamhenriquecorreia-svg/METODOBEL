/**
 * 100% Edge-Native TOTP (RFC 6238), AES-256-GCM Secret Encryption,
 * Recovery Codes, Cloudflare Turnstile Verification, Rate Limiting, and Transactional Email
 * using strictly Web Crypto API and `fetch` (zero Node.js imports).
 */

import { recordEmailDeliveryStatus } from './bootstrap';
import { sha256Hex, timingSafeStringEqual } from './crypto';
import type { D1Database, Env } from './types';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const RECOVERY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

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

export function encodeBase32(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let output = '';

  for (let i = 0; i < bytes.length; i += 1) {
    value = (value << 8) | bytes[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }

  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }

  return output;
}

export function decodeBase32(input: string): Uint8Array<ArrayBuffer> {
  const cleaned = input.toUpperCase().replace(/[\s\-=]+/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];

  for (let i = 0; i < cleaned.length; i += 1) {
    const idx = BASE32_ALPHABET.indexOf(cleaned[i]);
    if (idx === -1) {
      throw new Error('INVALID_BASE32_SECRET');
    }
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }

  const buffer = new ArrayBuffer(bytes.length);
  const out = new Uint8Array(buffer);
  out.set(bytes);
  return out;
}

export function generateTotpSecret(byteLength = 20): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return encodeBase32(bytes);
}

export function buildOtpAuthUri(
  email: string,
  secretBase32: string,
  issuer = 'BuffeTech'
): string {
  const cleanEmail = email.trim().toLowerCase();
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(cleanEmail)}`;
  const params = new URLSearchParams({
    secret: secretBase32,
    issuer,
    algorithm: 'SHA1',
    digits: '6',
    period: '30',
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}

export async function generateTotpAtStep(
  secretBase32: string,
  step: number
): Promise<string> {
  const keyBytes = decodeBase32(secretBase32);
  const counterBuffer = new ArrayBuffer(8);
  const counterView = new DataView(counterBuffer);
  const high = Math.floor(step / 0x100000000);
  const low = step >>> 0;
  counterView.setUint32(0, high, false);
  counterView.setUint32(4, low, false);

  const hmacKey = await crypto.subtle.importKey(
    'raw',
    keyBytes,
    { name: 'HMAC', hash: 'SHA-1' },
    false,
    ['sign']
  );

  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', hmacKey, counterBuffer));
  const offset = sig[sig.length - 1] & 0x0f;
  const binary =
    ((sig[offset] & 0x7f) << 24) |
    ((sig[offset + 1] & 0xff) << 16) |
    ((sig[offset + 2] & 0xff) << 8) |
    (sig[offset + 3] & 0xff);

  const otp = binary % 1_000_000;
  return String(otp).padStart(6, '0');
}

export async function verifyTotpCode(
  secretBase32: string,
  rawCode: string,
  window = 1,
  nowMs = Date.now()
): Promise<{ valid: boolean; matchedStep: number | null }> {
  const code = rawCode.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(code)) {
    return { valid: false, matchedStep: null };
  }

  const currentStep = Math.floor(nowMs / 1000 / 30);
  let matchedStep: number | null = null;

  for (let delta = -window; delta <= window; delta += 1) {
    const candidateStep = currentStep + delta;
    if (candidateStep < 0) continue;
    const expected = await generateTotpAtStep(secretBase32, candidateStep);
    if (timingSafeStringEqual(code, expected) && matchedStep === null) {
      matchedStep = candidateStep;
    }
  }

  return {
    valid: matchedStep !== null,
    matchedStep,
  };
}

async function deriveAes256Key(
  rawSecret: string,
  usages: KeyUsage[]
): Promise<CryptoKey> {
  const trimmed = rawSecret.trim();
  if (trimmed.length < 16) {
    throw new Error('TOTP_ENCRYPTION_KEY deve ter ao menos 16 caracteres.');
  }
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(trimmed));
  return crypto.subtle.importKey('raw', digest, { name: 'AES-GCM' }, false, usages);
}

export function requireTotpEncryptionKey(env: Env): string {
  const key = typeof env?.TOTP_ENCRYPTION_KEY === 'string' ? env.TOTP_ENCRYPTION_KEY.trim() : '';
  if (!key || key.length < 16) {
    throw new Error('MISSING_TOTP_ENCRYPTION_KEY');
  }
  return key;
}

export async function encryptTotpSecret(
  plaintextSecret: string,
  encryptionKey: string
): Promise<string> {
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  const aesKey = await deriveAes256Key(encryptionKey, ['encrypt']);
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    aesKey,
    encoder.encode(plaintextSecret)
  );
  return `aes256gcm$${bytesToBase64Url(iv)}$${bytesToBase64Url(new Uint8Array(ciphertext))}`;
}

export async function decryptTotpSecret(
  encryptedPayload: string,
  encryptionKey: string
): Promise<string> {
  const parts = encryptedPayload.split('$');
  if (parts.length !== 3 || parts[0] !== 'aes256gcm') {
    throw new Error('INVALID_ENCRYPTED_TOTP_PAYLOAD');
  }
  const iv = base64UrlToBytes(parts[1]);
  const ciphertext = base64UrlToBytes(parts[2]);
  const aesKey = await deriveAes256Key(encryptionKey, ['decrypt']);
  const plainBuf = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv },
    aesKey,
    ciphertext
  );
  return decoder.decode(plainBuf);
}

export function generateRecoveryCodes(count = 10): string[] {
  const codes = new Set<string>();
  while (codes.size < count) {
    const bytes = new Uint8Array(8);
    crypto.getRandomValues(bytes);
    let raw = '';
    for (let i = 0; i < bytes.length; i += 1) {
      raw += RECOVERY_ALPHABET[bytes[i] % RECOVERY_ALPHABET.length];
    }
    codes.add(`${raw.slice(0, 4)}-${raw.slice(4, 8)}`);
  }
  return Array.from(codes);
}

export function normalizeRecoveryCode(input: string): string {
  return input.trim().toUpperCase().replace(/[\s-]+/g, '');
}

export async function hashSaltedToken(rawValue: string): Promise<string> {
  const saltBytes = new Uint8Array(16);
  crypto.getRandomValues(saltBytes);
  const salt = bytesToBase64Url(saltBytes);
  const digest = await sha256Hex(`${salt}:${rawValue}`);
  return `sha256_salted$${salt}$${digest}`;
}

export async function verifySaltedToken(rawValue: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'sha256_salted') return false;
  const computed = await sha256Hex(`${parts[1]}:${rawValue}`);
  return timingSafeStringEqual(computed, parts[2]);
}

export async function checkRateLimitStatus(
  db: D1Database,
  bucketKey: string,
  windowMs: number
): Promise<{ blocked: boolean; retryAfterSeconds: number; attempts: number }> {
  const row = await db
    .prepare(
      `SELECT attempts, window_started_at, locked_until
       FROM auth_rate_limits WHERE bucket_key = ? LIMIT 1`
    )
    .bind(bucketKey)
    .first<{ attempts: number; window_started_at: string; locked_until: string | null }>();

  if (!row) {
    return { blocked: false, retryAfterSeconds: 0, attempts: 0 };
  }

  const now = Date.now();
  if (row.locked_until) {
    const lockedUntilMs = Date.parse(row.locked_until);
    if (Number.isFinite(lockedUntilMs) && lockedUntilMs > now) {
      return {
        blocked: true,
        retryAfterSeconds: Math.max(1, Math.ceil((lockedUntilMs - now) / 1000)),
        attempts: Number(row.attempts ?? 0),
      };
    }
  }

  const windowStartMs = Date.parse(row.window_started_at);
  if (!Number.isFinite(windowStartMs) || now - windowStartMs > windowMs) {
    return { blocked: false, retryAfterSeconds: 0, attempts: 0 };
  }

  return { blocked: false, retryAfterSeconds: 0, attempts: Number(row.attempts ?? 0) };
}

export async function recordRateLimitAttempt(
  db: D1Database,
  bucketKey: string,
  maxAttempts: number,
  windowMs: number,
  lockMs: number
): Promise<{ blocked: boolean; retryAfterSeconds: number; attempts: number }> {
  const now = Date.now();
  const row = await db
    .prepare(
      `SELECT attempts, window_started_at, locked_until
       FROM auth_rate_limits WHERE bucket_key = ? LIMIT 1`
    )
    .bind(bucketKey)
    .first<{ attempts: number; window_started_at: string; locked_until: string | null }>();

  const nowIso = new Date(now).toISOString();

  if (!row) {
    const nextLockedUntil = maxAttempts <= 1 ? new Date(now + lockMs).toISOString() : null;
    await db
      .prepare(
        `INSERT INTO auth_rate_limits (bucket_key, attempts, window_started_at, locked_until, updated_at)
         VALUES (?, 1, ?, ?, ?)`
      )
      .bind(bucketKey, nowIso, nextLockedUntil, nowIso)
      .run();
    return {
      blocked: Boolean(nextLockedUntil),
      retryAfterSeconds: nextLockedUntil ? Math.ceil(lockMs / 1000) : 0,
      attempts: 1,
    };
  }

  if (row.locked_until) {
    const lockedUntilMs = Date.parse(row.locked_until);
    if (Number.isFinite(lockedUntilMs) && lockedUntilMs > now) {
      return {
        blocked: true,
        retryAfterSeconds: Math.max(1, Math.ceil((lockedUntilMs - now) / 1000)),
        attempts: Number(row.attempts ?? 0),
      };
    }
  }

  const windowStartMs = Date.parse(row.window_started_at);
  const expiredWindow = !Number.isFinite(windowStartMs) || now - windowStartMs > windowMs;
  const nextAttempts = expiredWindow ? 1 : Number(row.attempts ?? 0) + 1;
  const nextWindowStart = expiredWindow ? nowIso : row.window_started_at;
  const nextLockedUntil = nextAttempts >= maxAttempts ? new Date(now + lockMs).toISOString() : null;

  await db
    .prepare(
      `UPDATE auth_rate_limits
       SET attempts = ?, window_started_at = ?, locked_until = ?, updated_at = ?
       WHERE bucket_key = ?`
    )
    .bind(nextAttempts, nextWindowStart, nextLockedUntil, nowIso, bucketKey)
    .run();

  return {
    blocked: Boolean(nextLockedUntil),
    retryAfterSeconds: nextLockedUntil ? Math.ceil(lockMs / 1000) : 0,
    attempts: nextAttempts,
  };
}

export async function clearRateLimit(db: D1Database, bucketKey: string): Promise<void> {
  await db.prepare(`DELETE FROM auth_rate_limits WHERE bucket_key = ?`).bind(bucketKey).run();
}

export interface TurnstileVerificationResult {
  ok: boolean;
  status: number;
  code: string;
  error: string;
}

export async function verifyTurnstileToken(
  request: Request,
  env: Env,
  db: D1Database,
  token: string,
  expectedAction: string,
  clientIp: string
): Promise<TurnstileVerificationResult> {
  const secret = typeof env?.TURNSTILE_SECRET_KEY === 'string' ? env.TURNSTILE_SECRET_KEY.trim() : '';
  if (!secret) {
    console.error(
      '[BuffeTech Security] TURNSTILE_SECRET_KEY não configurada no ambiente Cloudflare Pages.'
    );
    return {
      ok: false,
      status: 503,
      code: 'MISSING_TURNSTILE_SECRET',
      error:
        'Verificação de segurança temporariamente indisponível. Tente novamente em alguns minutos ou fale com o suporte.',
    };
  }

  const cleanToken = typeof token === 'string' ? token.trim() : '';
  if (!cleanToken || cleanToken.length < 10) {
    return {
      ok: false,
      status: 400,
      code: 'TURNSTILE_TOKEN_MISSING',
      error: 'Conclua a verificação anti-robô ("Não sou um robô") para continuar.',
    };
  }

  const tokenHash = await sha256Hex(cleanToken);
  const nowIso = new Date().toISOString();

  await db
    .prepare(`DELETE FROM used_turnstile_tokens WHERE expires_at <= ?`)
    .bind(nowIso)
    .run();

  const reused = await db
    .prepare(`SELECT token_hash FROM used_turnstile_tokens WHERE token_hash = ? LIMIT 1`)
    .bind(tokenHash)
    .first<{ token_hash: string }>();

  if (reused) {
    return {
      ok: false,
      status: 403,
      code: 'TURNSTILE_TOKEN_REUSED',
      error: 'Verificação anti-robô já utilizada ou expirada. Atualize o desafio e tente novamente.',
    };
  }

  const formBody = new URLSearchParams({
    secret,
    response: cleanToken,
  });
  if (clientIp && clientIp !== 'unknown') {
    formBody.set('remoteip', clientIp);
  }

  let verifyPayload: {
    success?: boolean;
    action?: string;
    hostname?: string;
    'error-codes'?: string[];
  } | null = null;

  try {
    const resp = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody.toString(),
    });
    if (!resp.ok) {
      return {
        ok: false,
        status: 502,
        code: 'TURNSTILE_VERIFY_HTTP_ERROR',
        error: 'Não foi possível validar a verificação anti-robô no momento. Tente novamente.',
      };
    }
    verifyPayload = (await resp.json()) as {
      success?: boolean;
      action?: string;
      hostname?: string;
      'error-codes'?: string[];
    };
  } catch {
    return {
      ok: false,
      status: 502,
      code: 'TURNSTILE_NETWORK_ERROR',
      error: 'Falha de comunicação ao validar a verificação anti-robô.',
    };
  }

  if (!verifyPayload?.success) {
    return {
      ok: false,
      status: 403,
      code: 'TURNSTILE_FAILED',
      error: 'Verificação anti-robô inválida ou expirada. Tente novamente.',
    };
  }

  if (verifyPayload.action !== expectedAction) {
    return {
      ok: false,
      status: 403,
      code: 'TURNSTILE_ACTION_MISMATCH',
      error: 'Verificação anti-robô incompatível com esta operação.',
    };
  }

  const expectedHosts = new Set<string>();
  try {
    expectedHosts.add(new URL(request.url).hostname.toLowerCase());
  } catch {
    // ignore
  }
  if (env?.APP_URL) {
    try {
      expectedHosts.add(new URL(env.APP_URL).hostname.toLowerCase());
    } catch {
      // ignore
    }
  }

  const verifiedHost =
    typeof verifyPayload.hostname === 'string' ? verifyPayload.hostname.trim().toLowerCase() : '';
  if (!verifiedHost || (expectedHosts.size > 0 && !expectedHosts.has(verifiedHost))) {
    return {
      ok: false,
      status: 403,
      code: 'TURNSTILE_HOSTNAME_MISMATCH',
      error: 'Domínio da verificação anti-robô não autorizado.',
    };
  }

  const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
  await db
    .prepare(
      `INSERT OR IGNORE INTO used_turnstile_tokens (token_hash, expires_at) VALUES (?, ?)`
    )
    .bind(tokenHash, expiresAt)
    .run();

  return { ok: true, status: 200, code: 'OK', error: '' };
}

export async function sendTransactionalResetEmail(
  db: D1Database,
  env: Env,
  params: {
    userId: string;
    email: string;
    name: string;
    resetUrl: string;
    reason: 'LOCKOUT_3_FAILS' | 'FORGOT_PASSWORD';
  }
): Promise<{ sent: boolean; status: 'SENT' | 'PENDING_CONFIG' | 'FAILED' }> {
  const apiKey = typeof env?.EMAIL_API_KEY === 'string' ? env.EMAIL_API_KEY.trim() : '';
  const provider =
    (typeof env?.EMAIL_PROVIDER === 'string' ? env.EMAIL_PROVIDER.trim().toLowerCase() : '') ||
    'resend';
  const fromAddress =
    (typeof env?.EMAIL_FROM === 'string' ? env.EMAIL_FROM.trim() : '') ||
    'BuffeTech Segurança <seguranca@buffetech.com.br>';

  if (!apiKey) {
    await recordEmailDeliveryStatus(db, {
      userId: params.userId,
      recipientEmail: params.email,
      emailType: 'PASSWORD_RESET',
      status: 'PENDING_CONFIG',
      detail: `Envio pendente (${params.reason}): serviço transacional sem EMAIL_API_KEY configurada.`,
    });
    return { sent: false, status: 'PENDING_CONFIG' };
  }

  const subject =
    params.reason === 'LOCKOUT_3_FAILS'
      ? 'Alerta de segurança BuffeTech: redefinição de senha necessária'
      : 'BuffeTech: link para redefinição de senha';

  const html = `
    <div style="font-family: Arial, sans-serif; color: #18181b; max-width: 560px; margin: 0 auto; padding: 24px;">
      <h2 style="margin-bottom: 12px;">BuffeTech Segurança</h2>
      <p>Olá, ${params.name || 'usuário'}.</p>
      <p>${
        params.reason === 'LOCKOUT_3_FAILS'
          ? 'Detectamos 3 tentativas seguidas de senha incorreta na sua conta. Por proteção, o login por senha foi pausado por 15 minutos.'
          : 'Recebemos uma solicitação para alterar a senha da sua conta BuffeTech.'
      }</p>
      <p>Use o link abaixo em até <strong>30 minutos</strong> (uso único) para definir uma nova senha:</p>
      <p style="margin: 24px 0;">
        <a href="${params.resetUrl}" style="background: #18181b; color: #ffffff; padding: 12px 20px; border-radius: 6px; text-decoration: none; display: inline-block;">
          Alterar minha senha
        </a>
      </p>
      <p style="font-size: 13px; color: #52525b;">
        Após redefinir a senha, a verificação pelo Google Authenticator continuará obrigatória para entrar na plataforma.
      </p>
    </div>
  `.trim();

  try {
    if (provider !== 'resend') {
      await recordEmailDeliveryStatus(db, {
        userId: params.userId,
        recipientEmail: params.email,
        emailType: 'PASSWORD_RESET',
        status: 'FAILED',
        detail: `Provedor de e-mail não suportado (${provider}). Configure EMAIL_PROVIDER=resend.`,
      });
      return { sent: false, status: 'FAILED' };
    }

    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromAddress,
        to: [params.email],
        subject,
        html,
      }),
    });

    if (!res.ok) {
      await recordEmailDeliveryStatus(db, {
        userId: params.userId,
        recipientEmail: params.email,
        emailType: 'PASSWORD_RESET',
        status: 'FAILED',
        detail: `Provedor transacional retornou HTTP ${res.status} ao enviar e-mail de redefinição.`,
      });
      return { sent: false, status: 'FAILED' };
    }

    await recordEmailDeliveryStatus(db, {
      userId: params.userId,
      recipientEmail: params.email,
      emailType: 'PASSWORD_RESET',
      status: 'SENT',
      detail: `E-mail transacional de redefinição enviado (${params.reason}).`,
    });
    return { sent: true, status: 'SENT' };
  } catch {
    await recordEmailDeliveryStatus(db, {
      userId: params.userId,
      recipientEmail: params.email,
      emailType: 'PASSWORD_RESET',
      status: 'FAILED',
      detail: 'Falha de rede ao acionar API do provedor transacional de e-mail.',
    });
    return { sent: false, status: 'FAILED' };
  }
}

export function resolvePublicAppOrigin(request: Request, env: Env): string {
  const configured = typeof env?.APP_URL === 'string' ? env.APP_URL.trim() : '';
  if (configured) {
    try {
      return new URL(configured).origin;
    } catch {
      // fall back to request origin
    }
  }
  try {
    return new URL(request.url).origin;
  } catch {
    return 'https://app.buffetech.com.br';
  }
}
