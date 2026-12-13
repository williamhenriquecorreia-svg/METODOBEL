/**
 * Browser Web Crypto RFC 6238 TOTP & Recovery Code helpers
 * used exclusively in local preview mode when `VITE_API_BASE_URL` is unset.
 */

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const RECOVERY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const encoder = new TextEncoder();

export function encodeBase32Client(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    value = (value << 8) | bytes[i];
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

export function decodeBase32Client(input: string): Uint8Array<ArrayBuffer> {
  const cleaned = input.toUpperCase().replace(/[\s\-=]+/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (let i = 0; i < cleaned.length; i += 1) {
    const idx = BASE32_ALPHABET.indexOf(cleaned[i]);
    if (idx === -1) throw new Error('Segredo Base32 inválido.');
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

export function generateTotpSecretClient(): string {
  const bytes = new Uint8Array(20);
  crypto.getRandomValues(bytes);
  return encodeBase32Client(bytes);
}

export function buildOtpAuthUriClient(email: string, secretBase32: string, issuer = 'BuffeTech'): string {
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

export async function generateTotpAtStepClient(secretBase32: string, step: number): Promise<string> {
  const keyBytes = decodeBase32Client(secretBase32);
  const counterBuffer = new ArrayBuffer(8);
  const view = new DataView(counterBuffer);
  view.setUint32(0, Math.floor(step / 0x100000000), false);
  view.setUint32(4, step >>> 0, false);

  const key = await crypto.subtle.importKey(
    'raw',
    keyBytes,
    { name: 'HMAC', hash: 'SHA-1' },
    false,
    ['sign']
  );
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, counterBuffer));
  const offset = sig[sig.length - 1] & 0x0f;
  const binary =
    ((sig[offset] & 0x7f) << 24) |
    ((sig[offset + 1] & 0xff) << 16) |
    ((sig[offset + 2] & 0xff) << 8) |
    (sig[offset + 3] & 0xff);
  return String(binary % 1_000_000).padStart(6, '0');
}

export async function verifyTotpCodeClient(
  secretBase32: string,
  rawCode: string,
  window = 1,
  nowMs = Date.now()
): Promise<{ valid: boolean; matchedStep: number | null }> {
  const code = rawCode.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(code)) return { valid: false, matchedStep: null };
  const currentStep = Math.floor(nowMs / 1000 / 30);
  for (let d = -window; d <= window; d += 1) {
    const step = currentStep + d;
    if (step < 0) continue;
    const expected = await generateTotpAtStepClient(secretBase32, step);
    if (expected === code) return { valid: true, matchedStep: step };
  }
  return { valid: false, matchedStep: null };
}

export function generateRecoveryCodesClient(count = 10): string[] {
  const set = new Set<string>();
  while (set.size < count) {
    const bytes = new Uint8Array(8);
    crypto.getRandomValues(bytes);
    let raw = '';
    for (let i = 0; i < bytes.length; i += 1) {
      raw += RECOVERY_ALPHABET[bytes[i] % RECOVERY_ALPHABET.length];
    }
    set.add(`${raw.slice(0, 4)}-${raw.slice(4, 8)}`);
  }
  return Array.from(set);
}

export function normalizeRecoveryCodeClient(input: string): string {
  return input.trim().toUpperCase().replace(/[\s-]+/g, '');
}

export async function sha256HexClient(content: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(content));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}
