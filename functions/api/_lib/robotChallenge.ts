/**
 * Native BuffeTech Anti-Bot Verification (HMAC Challenge + Web Crypto Proof-of-Work).
 *
 * 100% Edge-Native (Web Crypto API only, zero Node.js imports, zero external widgets,
 * zero external API keys, zero additional environment variables).
 *
 * Security model:
 * - Derives an HMAC-SHA256 signing key via HKDF-SHA256 from `env.JWT_SECRET`
 *   using domain-separation info `"buffetech-robot-challenge"`.
 * - Stores ONLY SHA-256 hashes of challenge IDs, client IP, and User-Agent in D1.
 * - Atomically marks challenges as used (`UPDATE ... WHERE used_at IS NULL`) to
 *   prevent parallel and sequential replay attacks.
 * - Escalates PoW difficulty progressively (16 -> up to 20 bits) on recent failures
 *   and resets smoothly to 16 bits after the 15-minute cooldown window expires.
 */

import { generateSecureToken, sha256Hex } from './crypto';
import { checkRateLimitStatus, recordRateLimitAttempt } from './totp';
import type { D1Database, Env } from './types';

const encoder = new TextEncoder();

export type RobotChallengeAction = 'login' | 'forgot-password';

export interface RobotChallengeEnvelope {
  challengeId: string;
  nonce: string;
  action: RobotChallengeAction;
  difficulty: number;
  expiresAt: string;
  expiresInSeconds: number;
  signature: string;
}

export interface RobotProofSubmission {
  challengeId: string;
  nonce: string;
  difficulty: number;
  expiresAt: string;
  signature: string;
  counter: number;
  honeypot?: string;
  elapsedMs?: number;
}

export interface RobotVerificationResult {
  ok: boolean;
  status: number;
  code: string;
  error: string;
}

export const ROBOT_CHALLENGE_TTL_MS = 2 * 60 * 1000;
export const ROBOT_BASE_DIFFICULTY = 16;
export const ROBOT_MAX_DIFFICULTY = 20;
const ROBOT_MIN_PLAUSIBLE_ELAPSED_MS = 400;
const ROBOT_ISSUE_WINDOW_MS = 10 * 60 * 1000;
const ROBOT_ISSUE_MAX_ATTEMPTS = 24;
const ROBOT_ISSUE_LOCK_MS = 5 * 60 * 1000;
const FAILURE_WINDOW_MS = 15 * 60 * 1000;
const CLEANUP_GRACE_MS = 5 * 60 * 1000;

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

export function normalizeRobotAction(action: unknown): RobotChallengeAction | null {
  if (typeof action !== 'string') return null;
  const trimmed = action.trim().toLowerCase();
  if (trimmed === 'login') return 'login';
  if (trimmed === 'forgot-password') return 'forgot-password';
  return null;
}

export function hasLeadingZeroBits(bytes: Uint8Array, requiredBits: number): boolean {
  if (!Number.isInteger(requiredBits) || requiredBits < 0) return false;
  if (requiredBits === 0) return true;
  const fullBytes = Math.floor(requiredBits / 8);
  const remainingBits = requiredBits % 8;
  if (bytes.length < fullBytes + (remainingBits > 0 ? 1 : 0)) {
    return false;
  }

  for (let i = 0; i < fullBytes; i += 1) {
    if (bytes[i] !== 0) return false;
  }

  if (remainingBits > 0) {
    const mask = (0xff << (8 - remainingBits)) & 0xff;
    if ((bytes[fullBytes] & mask) !== 0) return false;
  }

  return true;
}

async function deriveChallengeHmacKey(
  jwtSecret: string,
  usages: KeyUsage[]
): Promise<CryptoKey> {
  const baseKey = await crypto.subtle.importKey(
    'raw',
    encoder.encode(jwtSecret),
    'HKDF',
    false,
    ['deriveKey']
  );

  return crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: encoder.encode('buffetech-robot-challenge-salt-v1'),
      info: encoder.encode('buffetech-robot-challenge'),
    },
    baseKey,
    { name: 'HMAC', hash: 'SHA-256', length: 256 },
    false,
    usages
  );
}

function buildCanonicalChallengeMessage(params: {
  challengeId: string;
  nonce: string;
  action: RobotChallengeAction;
  difficulty: number;
  expiresAt: string;
}): string {
  return `${params.challengeId}|${params.nonce}|${params.action}|${params.difficulty}|${params.expiresAt}`;
}

async function signChallengeEnvelope(
  params: {
    challengeId: string;
    nonce: string;
    action: RobotChallengeAction;
    difficulty: number;
    expiresAt: string;
  },
  jwtSecret: string
): Promise<string> {
  const key = await deriveChallengeHmacKey(jwtSecret, ['sign']);
  const sig = await crypto.subtle.sign(
    'HMAC',
    key,
    encoder.encode(buildCanonicalChallengeMessage(params))
  );
  return bytesToBase64Url(new Uint8Array(sig));
}

async function verifyChallengeSignature(
  params: {
    challengeId: string;
    nonce: string;
    action: RobotChallengeAction;
    difficulty: number;
    expiresAt: string;
    signature: string;
  },
  jwtSecret: string
): Promise<boolean> {
  try {
    const sigBytes = base64UrlToBytes(params.signature);
    const key = await deriveChallengeHmacKey(jwtSecret, ['verify']);
    return crypto.subtle.verify(
      'HMAC',
      key,
      sigBytes,
      encoder.encode(buildCanonicalChallengeMessage(params))
    );
  } catch {
    return false;
  }
}

async function getActiveBucketAttempts(
  db: D1Database,
  bucketKey: string,
  windowMs: number,
  nowMs = Date.now()
): Promise<number> {
  const row = await db
    .prepare(
      `SELECT attempts, window_started_at, locked_until
       FROM auth_rate_limits WHERE bucket_key = ? LIMIT 1`
    )
    .bind(bucketKey)
    .first<{ attempts: number; window_started_at: string; locked_until: string | null }>();

  if (!row) return 0;

  if (row.locked_until) {
    const lockedUntilMs = Date.parse(row.locked_until);
    if (Number.isFinite(lockedUntilMs)) {
      if (lockedUntilMs > nowMs) {
        return Math.max(1, Number(row.attempts ?? 0));
      }
      // Pause period ended cleanly -> difficulty returns to baseline
      return 0;
    }
  }

  const windowStartMs = Date.parse(row.window_started_at);
  if (!Number.isFinite(windowStartMs) || nowMs - windowStartMs > windowMs) {
    return 0;
  }

  return Math.max(0, Number(row.attempts ?? 0));
}

export async function computeProgressiveDifficulty(
  db: D1Database,
  action: RobotChallengeAction,
  clientIp: string,
  email?: string
): Promise<number> {
  const nowMs = Date.now();
  const ipHash = await sha256Hex(clientIp || 'unknown');

  const ipFailures = await getActiveBucketAttempts(
    db,
    action === 'login' ? `login_ip:${clientIp}` : `forgot_ip:${clientIp}`,
    FAILURE_WINDOW_MS,
    nowMs
  );
  const riskSignals = await getActiveBucketAttempts(
    db,
    `robot_risk_ip:${ipHash}`,
    FAILURE_WINDOW_MS,
    nowMs
  );

  let acctFailures = 0;
  const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (cleanEmail && action === 'login') {
    const emailHash = await sha256Hex(cleanEmail);
    acctFailures = await getActiveBucketAttempts(
      db,
      `login_acct_fail:${emailHash}`,
      FAILURE_WINDOW_MS,
      nowMs
    );
  }

  const effectivePressure = Math.max(ipFailures, acctFailures) + riskSignals;
  let difficulty = ROBOT_BASE_DIFFICULTY;

  if (effectivePressure >= 9) {
    difficulty = 20;
  } else if (effectivePressure >= 6) {
    difficulty = 19;
  } else if (effectivePressure >= 4) {
    difficulty = 18;
  } else if (effectivePressure >= 2) {
    difficulty = 17;
  }

  return Math.min(ROBOT_MAX_DIFFICULTY, Math.max(ROBOT_BASE_DIFFICULTY, difficulty));
}

async function cleanupExpiredRobotChallenges(db: D1Database, nowMs: number): Promise<void> {
  const cutoffIso = new Date(nowMs - CLEANUP_GRACE_MS).toISOString();
  await db
    .prepare(`DELETE FROM robot_challenges WHERE expires_at <= ?`)
    .bind(cutoffIso)
    .run();
}

export async function issueRobotChallenge(
  request: Request,
  env: Env,
  db: D1Database,
  action: RobotChallengeAction,
  clientIp: string,
  email?: string
): Promise<
  | { ok: true; challenge: RobotChallengeEnvelope }
  | { ok: false; status: number; code: string; error: string }
> {
  const jwtSecret = typeof env?.JWT_SECRET === 'string' ? env.JWT_SECRET.trim() : '';
  if (!jwtSecret) {
    console.error('[BuffeTech RobotChallenge] JWT_SECRET não configurado no ambiente.');
    return {
      ok: false,
      status: 503,
      code: 'ROBOT_CHALLENGE_UNAVAILABLE',
      error: 'Verificação de segurança temporariamente indisponível. Tente novamente em alguns minutos.',
    };
  }

  const nowMs = Date.now();
  await cleanupExpiredRobotChallenges(db, nowMs);

  const ipHash = await sha256Hex(clientIp || 'unknown');
  const issueBucket = `robot_issue:${action}:${ipHash}`;
  const issueLimit = await checkRateLimitStatus(db, issueBucket, ROBOT_ISSUE_WINDOW_MS);
  if (issueLimit.blocked) {
    const minutes = Math.max(1, Math.ceil(issueLimit.retryAfterSeconds / 60));
    return {
      ok: false,
      status: 429,
      code: 'ROBOT_CHALLENGE_RATE_LIMITED',
      error: `Muitas solicitações de verificação em sequência. Aguarde ${minutes} minuto(s) e tente novamente.`,
    };
  }

  await recordRateLimitAttempt(
    db,
    issueBucket,
    ROBOT_ISSUE_MAX_ATTEMPTS,
    ROBOT_ISSUE_WINDOW_MS,
    ROBOT_ISSUE_LOCK_MS
  );

  const difficulty = await computeProgressiveDifficulty(db, action, clientIp, email);
  const challengeId = generateSecureToken('rob', 16);
  const nonce = generateSecureToken('nnc', 18);
  const expiresAt = new Date(nowMs + ROBOT_CHALLENGE_TTL_MS).toISOString();
  const signature = await signChallengeEnvelope(
    { challengeId, nonce, action, difficulty, expiresAt },
    jwtSecret
  );

  const challengeHash = await sha256Hex(challengeId);
  const userAgent = (request.headers.get('User-Agent') || 'unknown').slice(0, 512);
  const uaHash = await sha256Hex(userAgent);

  await db
    .prepare(
      `INSERT INTO robot_challenges (
         challenge_hash, action, difficulty, expires_at, ip_hash, ua_hash, issued_at_ms
       ) VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(challengeHash, action, difficulty, expiresAt, ipHash, uaHash, nowMs)
    .run();

  return {
    ok: true,
    challenge: {
      challengeId,
      nonce,
      action,
      difficulty,
      expiresAt,
      expiresInSeconds: Math.floor(ROBOT_CHALLENGE_TTL_MS / 1000),
      signature,
    },
  };
}

export async function verifyRobotChallengeProof(
  request: Request,
  env: Env,
  db: D1Database,
  rawProof: unknown,
  expectedAction: RobotChallengeAction,
  clientIp: string
): Promise<RobotVerificationResult> {
  const jwtSecret = typeof env?.JWT_SECRET === 'string' ? env.JWT_SECRET.trim() : '';
  if (!jwtSecret) {
    console.error('[BuffeTech RobotChallenge] JWT_SECRET não configurado no ambiente.');
    return {
      ok: false,
      status: 503,
      code: 'ROBOT_CHALLENGE_UNAVAILABLE',
      error: 'Verificação de segurança temporariamente indisponível. Tente novamente em alguns minutos.',
    };
  }

  if (!rawProof || typeof rawProof !== 'object') {
    return {
      ok: false,
      status: 400,
      code: 'ROBOT_CHALLENGE_MISSING',
      error: 'Conclua a verificação anti-robô ("Não sou um robô") para continuar.',
    };
  }

  const proof = rawProof as Partial<RobotProofSubmission>;
  const challengeId = typeof proof.challengeId === 'string' ? proof.challengeId.trim() : '';
  const nonce = typeof proof.nonce === 'string' ? proof.nonce.trim() : '';
  const expiresAt = typeof proof.expiresAt === 'string' ? proof.expiresAt.trim() : '';
  const signature = typeof proof.signature === 'string' ? proof.signature.trim() : '';
  const difficulty = typeof proof.difficulty === 'number' ? proof.difficulty : Number(proof.difficulty);
  const counter = typeof proof.counter === 'number' ? proof.counter : Number(proof.counter);

  if (
    !challengeId ||
    !nonce ||
    !expiresAt ||
    !signature ||
    !Number.isInteger(difficulty) ||
    difficulty < ROBOT_BASE_DIFFICULTY ||
    difficulty > ROBOT_MAX_DIFFICULTY ||
    !Number.isInteger(counter) ||
    counter < 0 ||
    counter > Number.MAX_SAFE_INTEGER
  ) {
    return {
      ok: false,
      status: 400,
      code: 'ROBOT_CHALLENGE_MISSING',
      error: 'Conclua a verificação anti-robô ("Não sou um robô") para continuar.',
    };
  }

  // Silent honeypot signal (humans never fill hidden fields)
  if (typeof proof.honeypot === 'string' && proof.honeypot.trim().length > 0) {
    return {
      ok: false,
      status: 403,
      code: 'ROBOT_CHALLENGE_FAILED',
      error: 'Verificação anti-robô inválida ou expirada. Marque a caixinha novamente.',
    };
  }

  // Silent minimum plausible elapsed time measured on the client clock (immune to clock skew)
  if (
    typeof proof.elapsedMs === 'number' &&
    Number.isFinite(proof.elapsedMs) &&
    proof.elapsedMs < ROBOT_MIN_PLAUSIBLE_ELAPSED_MS
  ) {
    return {
      ok: false,
      status: 403,
      code: 'ROBOT_CHALLENGE_FAILED',
      error: 'Verificação anti-robô inválida ou expirada. Marque a caixinha novamente.',
    };
  }

  const sigValid = await verifyChallengeSignature(
    {
      challengeId,
      nonce,
      action: expectedAction,
      difficulty,
      expiresAt,
      signature,
    },
    jwtSecret
  );
  if (!sigValid) {
    return {
      ok: false,
      status: 403,
      code: 'ROBOT_CHALLENGE_INVALID',
      error: 'Verificação anti-robô inválida ou incompatível com esta etapa. Tente novamente.',
    };
  }

  const nowMs = Date.now();
  const expiresMs = Date.parse(expiresAt);
  if (!Number.isFinite(expiresMs) || expiresMs <= nowMs) {
    return {
      ok: false,
      status: 403,
      code: 'ROBOT_CHALLENGE_EXPIRED',
      error: 'Verificação anti-robô expirada. Marque a caixinha novamente para continuar.',
    };
  }

  // Verify SHA-256 Proof-of-Work: SHA-256("challengeId:nonce:counter") starts with `difficulty` zero bits
  const digest = new Uint8Array(
    await crypto.subtle.digest('SHA-256', encoder.encode(`${challengeId}:${nonce}:${counter}`))
  );
  if (!hasLeadingZeroBits(digest, difficulty)) {
    return {
      ok: false,
      status: 403,
      code: 'ROBOT_CHALLENGE_POW_INVALID',
      error: 'Verificação anti-robô inválida. Marque a caixinha novamente para continuar.',
    };
  }

  const challengeHash = await sha256Hex(challengeId);
  const stored = await db
    .prepare(
      `SELECT action, difficulty, expires_at, ip_hash, ua_hash, used_at
       FROM robot_challenges
       WHERE challenge_hash = ? LIMIT 1`
    )
    .bind(challengeHash)
    .first<{
      action: string;
      difficulty: number;
      expires_at: string;
      ip_hash: string;
      ua_hash: string;
      used_at: string | null;
    }>();

  if (!stored || stored.action !== expectedAction || Number(stored.difficulty) !== difficulty) {
    return {
      ok: false,
      status: 403,
      code: 'ROBOT_CHALLENGE_INVALID',
      error: 'Verificação anti-robô inválida ou expirada. Tente novamente.',
    };
  }

  if (stored.used_at) {
    return {
      ok: false,
      status: 403,
      code: 'ROBOT_CHALLENGE_REUSED',
      error: 'Verificação anti-robô já utilizada. Marque a caixinha novamente para continuar.',
    };
  }

  const storedExpiresMs = Date.parse(stored.expires_at);
  if (!Number.isFinite(storedExpiresMs) || storedExpiresMs <= nowMs) {
    return {
      ok: false,
      status: 403,
      code: 'ROBOT_CHALLENGE_EXPIRED',
      error: 'Verificação anti-robô expirada. Marque a caixinha novamente para continuar.',
    };
  }

  // Tolerant IP / User-Agent risk binding:
  // Mobile IP switching during the 2-minute window is allowed, and only blocked upon evident abuse.
  const currentIpHash = await sha256Hex(clientIp || 'unknown');
  const currentUaHash = await sha256Hex(
    (request.headers.get('User-Agent') || 'unknown').slice(0, 512)
  );
  if (currentIpHash !== stored.ip_hash) {
    const destIpFailures = await getActiveBucketAttempts(
      db,
      expectedAction === 'login' ? `login_ip:${clientIp}` : `forgot_ip:${clientIp}`,
      FAILURE_WINDOW_MS,
      nowMs
    );
    const destRisk = await getActiveBucketAttempts(
      db,
      `robot_risk_ip:${currentIpHash}`,
      FAILURE_WINDOW_MS,
      nowMs
    );

    if (currentUaHash !== stored.ua_hash && (destIpFailures >= 3 || destRisk >= 2)) {
      return {
        ok: false,
        status: 403,
        code: 'ROBOT_CHALLENGE_FAILED',
        error: 'Verificação anti-robô inválida ou expirada. Marque a caixinha novamente.',
      };
    }

    await recordRateLimitAttempt(
      db,
      `robot_risk_ip:${currentIpHash}`,
      20,
      FAILURE_WINDOW_MS,
      FAILURE_WINDOW_MS
    );
  }

  // Atomic single-use consumption in D1 (protects against parallel race conditions)
  const nowIso = new Date(nowMs).toISOString();
  const consumeRes = await db
    .prepare(
      `UPDATE robot_challenges
       SET used_at = ?
       WHERE challenge_hash = ?
         AND action = ?
         AND used_at IS NULL
         AND expires_at > ?`
    )
    .bind(nowIso, challengeHash, expectedAction, nowIso)
    .run();

  if (!consumeRes?.meta?.changes || consumeRes.meta.changes !== 1) {
    return {
      ok: false,
      status: 403,
      code: 'ROBOT_CHALLENGE_REUSED',
      error: 'Verificação anti-robô já utilizada. Marque a caixinha novamente para continuar.',
    };
  }

  await cleanupExpiredRobotChallenges(db, nowMs);
  return { ok: true, status: 200, code: 'OK', error: '' };
}
