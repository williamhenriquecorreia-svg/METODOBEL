import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import type {
  D1Database,
  D1PreparedStatement,
  Env,
  PagesFunction,
} from '../functions/api/_lib/types';
import {
  bootstrapDatabase,
  resetBootstrapCacheForTests,
} from '../functions/api/_lib/bootstrap';
import { hashPassword } from '../functions/api/_lib/crypto';
import { buildAdminConfigDiagnostics } from '../functions/api/_lib/diagnostics';
import {
  ROBOT_BASE_DIFFICULTY,
  type RobotChallengeAction,
  type RobotChallengeEnvelope,
  type RobotProofSubmission,
} from '../functions/api/_lib/robotChallenge';
import {
  decryptTotpSecretWithContext,
  generateTotpAtStep,
  resolveTotpEncryptionContext,
} from '../functions/api/_lib/totp';
import { solvePowMainThreadAsync } from '../src/utils/robotPow';
import { onRequestPost as robotChallengePost } from '../functions/api/auth/robot-challenge';
import { onRequestGet as loginGet, onRequestPost as loginPost } from '../functions/api/auth/login';
import { onRequestPost as changePasswordPost } from '../functions/api/auth/change-password';
import { onRequestPost as totpSetupPost } from '../functions/api/auth/totp-setup';
import { onRequestPost as totpActivatePost } from '../functions/api/auth/totp-activate';
import { onRequestPost as totpVerifyPost } from '../functions/api/auth/totp-verify';
import { onRequestPost as totpRotateStartPost } from '../functions/api/auth/totp-rotate-start';
import { onRequestPost as totpRotateConfirmPost } from '../functions/api/auth/totp-rotate-confirm';
import { onRequestPost as totpRegenerateRecoveryPost } from '../functions/api/auth/totp-regenerate-recovery';
import {
  onRequestGet as trustedDevicesGet,
  onRequestDelete as trustedDevicesDelete,
  onRequestPost as trustedDevicesPost,
} from '../functions/api/auth/trusted-devices';
import { onRequestPost as forgotPasswordPost } from '../functions/api/auth/forgot-password';
import { onRequestPost as resetPasswordPost } from '../functions/api/auth/reset-password';
import {
  onRequestGet as adminUsersGet,
  onRequestPost as adminUsersPost,
  onRequestPatch as adminUsersPatch,
  onRequestDelete as adminUsersDelete,
} from '../functions/api/admin/users';
import {
  onRequestGet as sovereigntyGet,
  onRequestPost as sovereigntyPost,
} from '../functions/api/admin/sovereignty';
import {
  onRequestGet as testAdminsGet,
  onRequestPost as testAdminsPost,
  onRequestPatch as testAdminsPatch,
  onRequestDelete as testAdminsDelete,
} from '../functions/api/admin/test-admins';
import {
  onRequestGet as testDataGet,
  onRequestPost as testDataPost,
  onRequestDelete as testDataDelete,
} from '../functions/api/admin/test-data';
import {
  onRequestGet as companiesGet,
  onRequestPost as companiesPost,
} from '../functions/api/companies/index';
import { TEST_DATA_TABLES } from '../functions/api/_lib/testDataGenerator';
import { onRequestPost as purgeNowPost } from '../functions/api/admin/deleted-companies/[id]/purge-now';
import { onRequestPost as bulkPurgePost } from '../functions/api/admin/deleted-companies/purge';
import { onRequestGet as configDiagnosticsGet } from '../functions/api/admin/config-diagnostics';
import { onRequestPost as splitChargePost } from '../functions/api/payments/create-split-charge';
import { onRequest as apiMiddlewareOnRequest } from '../functions/api/_middleware';
import {
  buildApiEndpointUrl,
  resolveRuntimeApiBaseUrl,
} from '../src/services/apiClient';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { DatabaseSync } = require('node:sqlite') as {
  DatabaseSync: new (path: string) => {
    exec: (sql: string) => void;
    prepare: (sql: string) => {
      run: (...params: unknown[]) => { changes: number; lastInsertRowid: number };
      all: (...params: unknown[]) => unknown[];
      get: (...params: unknown[]) => unknown;
    };
  };
};

class InMemoryD1Database implements D1Database {
  private sqlite = new DatabaseSync(':memory:');

  constructor() {
    this.sqlite.exec('PRAGMA foreign_keys = ON;');
  }

  prepare(query: string): D1PreparedStatement {
    const stmt = this.sqlite.prepare(query);
    const makeBound = (args: unknown[]): D1PreparedStatement => ({
      bind: (...next: unknown[]) => makeBound(next),
      first: async <T = Record<string, unknown>>(colName?: string): Promise<T | null> => {
        const row = stmt.get(...(args as never[])) as Record<string, unknown> | undefined;
        if (!row) return null;
        if (colName) {
          return (colName in row ? row[colName] : null) as T | null;
        }
        return row as T;
      },
      all: async <T = Record<string, unknown>>(): Promise<{ results: T[]; success: boolean }> => {
        const results = stmt.all(...(args as never[])) as T[];
        return { results, success: true };
      },
      run: async (): Promise<{
        success: boolean;
        meta: { changes?: number; last_row_id?: number };
      }> => {
        const info = stmt.run(...(args as never[]));
        return {
          success: true,
          meta: {
            changes: info.changes,
            last_row_id: info.lastInsertRowid,
          },
        };
      },
    });
    return makeBound([]);
  }

  async batch<T = unknown>(statements: D1PreparedStatement[]): Promise<T[]> {
    const out: T[] = [];
    for (const s of statements) {
      out.push((await s.run()) as T);
    }
    return out;
  }

  async exec(query: string): Promise<unknown> {
    this.sqlite.exec(query);
    return { ok: true };
  }
}

function createTestHarness(options?: {
  withEmailApiKey?: boolean;
  withoutTotpKey?: boolean;
  withoutAppUrl?: boolean;
}) {
  resetBootstrapCacheForTests();
  const db = new InMemoryD1Database();
  const sentEmails: Array<{ to: string[]; subject: string; html: string; from: string }> = [];

  const env: Env = {
    DB: db,
    JWT_SECRET: 'test-jwt-secret-buffetech-64chars-000111222333444555666777888999',
    ...(options?.withoutTotpKey
      ? {}
      : { TOTP_ENCRYPTION_KEY: 'test-totp-aes-gcm-key-buffetech-32bytes-minimum' }),
    INITIAL_ADMIN_PASSWORD: 'TestFounderInit#2026!',
    INITIAL_MASTER_ADMIN_PASSWORD: 'TestMasterInit#2026!',
    ...(options?.withoutAppUrl ? {} : { APP_URL: 'https://app.buffetech.com.br' }),
    EMAIL_PROVIDER: 'resend',
    EMAIL_FROM: 'BuffeTech Segurança <seguranca@buffetech.com.br>',
    ...(options?.withEmailApiKey ? { EMAIL_API_KEY: 're_test_key_buffetech' } : {}),
  };

  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString();
    if (url === 'https://api.resend.com/emails') {
      const payload = JSON.parse(String(init?.body || '{}')) as {
        from: string;
        to: string[];
        subject: string;
        html: string;
      };
      sentEmails.push(payload);
      return new Response(JSON.stringify({ id: `email_${sentEmails.length}` }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    throw new Error(`Unexpected external fetch in test: ${url}`);
  }) as typeof fetch;

  const call = async (
    handler: PagesFunction<Env>,
    url: string,
    opts?: {
      method?: string;
      body?: unknown;
      token?: string;
      ip?: string;
      userAgent?: string;
      cookie?: string;
      params?: Record<string, string>;
    }
  ) => {
    const headers: Record<string, string> = {
      Origin: 'https://app.buffetech.com.br',
      'CF-Connecting-IP': opts?.ip || '198.51.100.10',
      'User-Agent': opts?.userAgent || 'BuffeTech-Mobile-Safari/17.0',
    };
    if (opts?.body !== undefined) headers['Content-Type'] = 'application/json';
    if (opts?.token) headers.Authorization = `Bearer ${opts.token}`;
    if (opts?.cookie) headers.Cookie = opts.cookie;
    const request = new Request(url, {
      method: opts?.method || 'POST',
      headers,
      body: opts?.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    const res = await handler({
      request,
      env,
      params: opts?.params || {},
      waitUntil: () => {},
      next: async () => new Response('Not Found', { status: 404 }),
    });
    const data = (await res.json()) as Record<string, unknown>;
    const setCookies =
      typeof res.headers.getSetCookie === 'function'
        ? res.headers.getSetCookie()
        : res.headers.get('Set-Cookie')
          ? [res.headers.get('Set-Cookie')!]
          : [];
    return { status: res.status, data, headers: res.headers, setCookies };
  };

  const requestRobotChallenge = async (
    action: RobotChallengeAction,
    opts?: { email?: string; ip?: string; userAgent?: string }
  ) => {
    const res = await call(
      robotChallengePost,
      'https://app.buffetech.com.br/api/auth/robot-challenge',
      {
        body: { action, email: opts?.email },
        ip: opts?.ip,
        userAgent: opts?.userAgent,
      }
    );
    return res as { status: number; data: Record<string, unknown> & Partial<RobotChallengeEnvelope> };
  };

  const solveRobot = async (
    action: RobotChallengeAction,
    opts?: { email?: string; ip?: string; userAgent?: string; honeypot?: string; elapsedMs?: number }
  ): Promise<RobotProofSubmission> => {
    const issued = await requestRobotChallenge(action, opts);
    assert.equal(issued.status, 200);
    const challenge = issued.data as unknown as RobotChallengeEnvelope;
    const counter = await solvePowMainThreadAsync(
      challenge.challengeId,
      challenge.nonce,
      challenge.difficulty
    );
    return {
      challengeId: challenge.challengeId,
      nonce: challenge.nonce,
      difficulty: challenge.difficulty,
      expiresAt: challenge.expiresAt,
      signature: challenge.signature,
      counter,
      honeypot: opts?.honeypot ?? '',
      elapsedMs: opts?.elapsedMs ?? 1200,
    };
  };

  const restore = () => {
    globalThis.fetch = originalFetch;
  };

  return {
    db,
    env,
    sentEmails,
    call,
    requestRobotChallenge,
    solveRobot,
    restore,
  };
}

async function activateAdminWithTotp(
  harness: ReturnType<typeof createTestHarness>,
  email: string,
  initialPassword: string
): Promise<{ token: string; totpSecret: string; recoveryCodes: string[] }> {
  const loginRes = await harness.call(loginPost, 'https://app.buffetech.com.br/api/auth/login', {
    body: {
      email,
      password: initialPassword,
      robotProof: await harness.solveRobot('login', { email }),
    },
  });
  assert.equal(loginRes.status, 200);
  assert.equal(loginRes.data.authStage, 'ONBOARDING');
  let onboardingToken = String(loginRes.data.token);
  const steps = loginRes.data.pendingSteps as {
    mustChangePassword: boolean;
    mustSetupTotp: boolean;
  };
  if (steps.mustChangePassword) {
    const chgRes = await harness.call(
      changePasswordPost,
      'https://app.buffetech.com.br/api/auth/change-password',
      { token: onboardingToken, body: { newPassword: `${initialPassword}Updated99` } }
    );
    assert.equal(chgRes.status, 200);
    onboardingToken = String(chgRes.data.token);
  }

  const setupRes = await harness.call(
    totpSetupPost,
    'https://app.buffetech.com.br/api/auth/totp-setup',
    { token: onboardingToken, body: {} }
  );
  assert.equal(setupRes.status, 200);
  const totpSecret = String(setupRes.data.manualSecret);

  const step = Math.floor(Date.now() / 1000 / 30);
  const code = await generateTotpAtStep(totpSecret, step);
  const activateRes = await harness.call(
    totpActivatePost,
    'https://app.buffetech.com.br/api/auth/totp-activate',
    { token: onboardingToken, body: { code } }
  );
  assert.equal(activateRes.status, 200);
  assert.equal(activateRes.data.authStage, 'AUTHENTICATED');
  return {
    token: String(activateRes.data.token),
    totpSecret,
    recoveryCodes: activateRes.data.recoveryCodes as string[],
  };
}

test('Section 7.1 + 7.2 + 7.7: mandatory onboarding, scope enforcement (403), temp password expiry/reuse, and pre-existing admin 2FA gate', async () => {
  const harness = createTestHarness({ withEmailApiKey: true });
  try {
    // Seed founder login attempt WITHOUT 2FA activated yet -> must be forced into ONBOARDING
    const founderPreTotp = await harness.call(
      loginPost,
      'https://app.buffetech.com.br/api/auth/login',
      {
        body: {
          email: 'willian.correia@buffetech.com.br',
          password: 'TestFounderInit#2026!',
          robotProof: await harness.solveRobot('login'),
        },
      }
    );
    assert.equal(founderPreTotp.status, 200);
    assert.equal(founderPreTotp.data.authStage, 'ONBOARDING');
    assert.deepEqual(founderPreTotp.data.pendingSteps, {
      mustChangePassword: true,
      mustSetupTotp: true,
    });
    const founderPassChanged = await harness.call(
      changePasswordPost,
      'https://app.buffetech.com.br/api/auth/change-password',
      {
        token: String(founderPreTotp.data.token),
        body: { newPassword: 'FounderStrongPass#2026!' },
      }
    );
    assert.equal(founderPassChanged.status, 200);
    const restrictedFounderJwt = String(founderPassChanged.data.token);

    // Calling data/admin routes with onboarding token (even after changing password) must fail with 403 until 2FA activated
    const blockedAdmin = await harness.call(
      adminUsersGet,
      'https://app.buffetech.com.br/api/admin/users',
      { method: 'GET', token: restrictedFounderJwt }
    );
    assert.equal(blockedAdmin.status, 403);

    // Newly bootstrapped master_admin starts with mustChangePassword=true and mustSetupTotp=true
    const masterPreTotp = await harness.call(
      loginPost,
      'https://app.buffetech.com.br/api/auth/login',
      {
        body: {
          email: 'adm.mestre@buffetech.com.br',
          password: 'TestMasterInit#2026!',
          robotProof: await harness.solveRobot('login'),
        },
      }
    );
    assert.equal(masterPreTotp.status, 200);
    assert.equal(masterPreTotp.data.authStage, 'ONBOARDING');
    assert.deepEqual(masterPreTotp.data.pendingSteps, {
      mustChangePassword: true,
      mustSetupTotp: true,
    });

    // Simulate pre-existing legacy master_admin (already changed password, no 2FA) -> still forced into ONBOARDING
    await harness.db
      .prepare(`UPDATE users SET must_change_password = 0 WHERE email = ?`)
      .bind('adm.mestre@buffetech.com.br')
      .run();
    const legacyMasterPreTotp = await harness.call(
      loginPost,
      'https://app.buffetech.com.br/api/auth/login',
      {
        body: {
          email: 'adm.mestre@buffetech.com.br',
          password: 'TestMasterInit#2026!',
          robotProof: await harness.solveRobot('login'),
        },
      }
    );
    assert.equal(legacyMasterPreTotp.status, 200);
    assert.equal(legacyMasterPreTotp.data.authStage, 'ONBOARDING');
    assert.deepEqual(legacyMasterPreTotp.data.pendingSteps, {
      mustChangePassword: false,
      mustSetupTotp: true,
    });

    // Complete Founder 2FA activation
    const founderSetup = await harness.call(
      totpSetupPost,
      'https://app.buffetech.com.br/api/auth/totp-setup',
      { token: restrictedFounderJwt, body: {} }
    );
    assert.equal(founderSetup.status, 200);
    const founderSecret = String(founderSetup.data.manualSecret);
    const founderCode = await generateTotpAtStep(founderSecret, Math.floor(Date.now() / 1000 / 30));
    const founderActivated = await harness.call(
      totpActivatePost,
      'https://app.buffetech.com.br/api/auth/totp-activate',
      { token: restrictedFounderJwt, body: { code: founderCode } }
    );
    assert.equal(founderActivated.status, 200);
    assert.equal(founderActivated.data.authStage, 'AUTHENTICATED');
    const founderFullJwt = String(founderActivated.data.token);

    // Provision a new client -> gets unique random 16-char temp password (72h)
    const createdClient = await harness.call(
      adminUsersPost,
      'https://app.buffetech.com.br/api/admin/users',
      {
        token: founderFullJwt,
        body: {
          name: 'Marina Costa',
          email: 'marina@buffetcosta.com.br',
          companyName: 'Buffet Costa',
          isTest: true,
        },
      }
    );
    assert.equal(createdClient.status, 201);
    const tempPass = String(createdClient.data.provisionalPassword);
    assert.ok(tempPass.length >= 16);

    // Check DB: secret/password never stored in plaintext
    const storedRow = await harness.db
      .prepare(`SELECT password_hash, must_change_password, is_test FROM users WHERE email = ?`)
      .bind('marina@buffetcosta.com.br')
      .first<{ password_hash: string; must_change_password: number; is_test: number }>();
    assert.ok(storedRow);
    assert.ok(storedRow.password_hash.startsWith('pbkdf2_sha256$'));
    assert.notEqual(storedRow.password_hash, tempPass);
    assert.equal(storedRow.must_change_password, 1);
    assert.equal(storedRow.is_test, 1);

    // Client logs in with temp password -> ONBOARDING (no tenant_id)
    const clientLogin = await harness.call(
      loginPost,
      'https://app.buffetech.com.br/api/auth/login',
      {
        body: {
          email: 'marina@buffetcosta.com.br',
          password: tempPass,
          robotProof: await harness.solveRobot('login'),
        },
      }
    );
    assert.equal(clientLogin.status, 200);
    assert.equal(clientLogin.data.authStage, 'ONBOARDING');
    const clientOnbJwt = String(clientLogin.data.token);

    // Data/payment route MUST return 403 while in onboarding
    const blockedPayment = await harness.call(
      splitChargePost,
      'https://app.buffetech.com.br/api/payments/create-split-charge',
      { token: clientOnbJwt, body: {} }
    );
    assert.equal(blockedPayment.status, 403);

    // Weak password (< 12 chars) rejected
    const weakChange = await harness.call(
      changePasswordPost,
      'https://app.buffetech.com.br/api/auth/change-password',
      { token: clientOnbJwt, body: { newPassword: 'Short@2026' } }
    );
    assert.equal(weakChange.status, 400);

    // Same as email rejected
    const emailChange = await harness.call(
      changePasswordPost,
      'https://app.buffetech.com.br/api/auth/change-password',
      { token: clientOnbJwt, body: { newPassword: 'marina@buffetcosta.com.br' } }
    );
    assert.equal(emailChange.status, 400);

    // Valid 12+ char password succeeds -> still ONBOARDING because 2FA not yet activated!
    const validPass = 'CostaForte#2026!';
    const passChanged = await harness.call(
      changePasswordPost,
      'https://app.buffetech.com.br/api/auth/change-password',
      { token: clientOnbJwt, body: { newPassword: validPass } }
    );
    assert.equal(passChanged.status, 200);
    assert.equal(passChanged.data.authStage, 'ONBOARDING');
    const postPassOnbJwt = String(passChanged.data.token);

    // Abandon & resume via GET /api/auth/login -> still ONBOARDING, mustSetupTotp=true
    const resumed = await harness.call(loginGet, 'https://app.buffetech.com.br/api/auth/login', {
      method: 'GET',
      token: postPassOnbJwt,
    });
    assert.equal(resumed.status, 200);
    assert.equal(resumed.data.authStage, 'ONBOARDING');
    assert.deepEqual(resumed.data.pendingSteps, {
      mustChangePassword: false,
      mustSetupTotp: true,
    });

    // Data route STILL blocked (403) before 2FA activation
    const blockedPaymentMid = await harness.call(
      splitChargePost,
      'https://app.buffetech.com.br/api/payments/create-split-charge',
      { token: postPassOnbJwt, body: {} }
    );
    assert.equal(blockedPaymentMid.status, 403);

    // Old temp password can NEVER work again
    const reuseTemp = await harness.call(
      loginPost,
      'https://app.buffetech.com.br/api/auth/login',
      {
        body: {
          email: 'marina@buffetcosta.com.br',
          password: tempPass,
          robotProof: await harness.solveRobot('login'),
        },
      }
    );
    assert.equal(reuseTemp.status, 401);

    // Setup & activate TOTP -> emits 10 recovery codes & FULL JWT
    const clientTotpSetup = await harness.call(
      totpSetupPost,
      'https://app.buffetech.com.br/api/auth/totp-setup',
      { token: postPassOnbJwt, body: {} }
    );
    assert.equal(clientTotpSetup.status, 200);
    assert.ok(String(clientTotpSetup.data.otpauthUri).startsWith('otpauth://totp/BuffeTech:'));

    // Check DB stores encrypted secret (AES-256-GCM), NEVER plaintext Base32
    const encRow = await harness.db
      .prepare(`SELECT totp_pending_enc FROM users WHERE email = ?`)
      .bind('marina@buffetcosta.com.br')
      .first<{ totp_pending_enc: string }>();
    assert.ok(encRow);
    assert.ok(encRow.totp_pending_enc.startsWith('aes256gcm$'));
    assert.notEqual(encRow.totp_pending_enc, String(clientTotpSetup.data.manualSecret));

    const clientStep = Math.floor(Date.now() / 1000 / 30);
    const clientCode = await generateTotpAtStep(
      String(clientTotpSetup.data.manualSecret),
      clientStep
    );
    const activated = await harness.call(
      totpActivatePost,
      'https://app.buffetech.com.br/api/auth/totp-activate',
      { token: postPassOnbJwt, body: { code: clientCode } }
    );
    assert.equal(activated.status, 200);
    assert.equal(activated.data.authStage, 'AUTHENTICATED');
    assert.equal((activated.data.recoveryCodes as string[]).length, 10);

    // Full JWT passes auth middleware (split-charge fails on missing fields 400, NOT 401/403!)
    const fullCheck = await harness.call(
      splitChargePost,
      'https://app.buffetech.com.br/api/payments/create-split-charge',
      { token: String(activated.data.token), body: {} }
    );
    assert.equal(fullCheck.status, 400);

    // Expired temp password (72h exceeded) test
    const expiredClient = await harness.call(
      adminUsersPost,
      'https://app.buffetech.com.br/api/admin/users',
      {
        token: founderFullJwt,
        body: {
          name: 'Expirado Teste',
          email: 'expirado@buffet.com.br',
          companyName: 'Buffet Expirado',
        },
      }
    );
    assert.equal(expiredClient.status, 201);
    const expiredTempPass = String(expiredClient.data.provisionalPassword);
    await harness.db
      .prepare(`UPDATE users SET temp_password_expires_at = ? WHERE email = ?`)
      .bind(new Date(Date.now() - 60_000).toISOString(), 'expirado@buffet.com.br')
      .run();

    const expiredAttempt = await harness.call(
      loginPost,
      'https://app.buffetech.com.br/api/auth/login',
      {
        body: {
          email: 'expirado@buffet.com.br',
          password: expiredTempPass,
          robotProof: await harness.solveRobot('login'),
        },
      }
    );
    assert.equal(expiredAttempt.status, 401);
    assert.equal(expiredAttempt.data.code, 'TEMP_PASSWORD_EXPIRED');
  } finally {
    harness.restore();
  }
});

test('Section 7.3 + 7.4 + 7.5: TOTP challenge replay & 5-attempt lockout, single-use recovery code, and PoW replay guard', async () => {
  const harness = createTestHarness();
  try {
    const { totpSecret, recoveryCodes } = await activateAdminWithTotp(
      harness,
      'adm.mestre@buffetech.com.br',
      'TestMasterInit#2026!'
    );

    // Missing anti-bot proof -> 400 before checking password
    const noRobot = await harness.call(
      loginPost,
      'https://app.buffetech.com.br/api/auth/login',
      {
        body: {
          email: 'adm.mestre@buffetech.com.br',
          password: 'TestMasterInit#2026!Updated99',
        },
      }
    );
    assert.equal(noRobot.status, 400);
    assert.equal(noRobot.data.code, 'ROBOT_CHALLENGE_MISSING');

    // Valid PoW challenge works once, second use is rejected
    const singleUseProof = await harness.solveRobot('login');
    const firstUse = await harness.call(
      loginPost,
      'https://app.buffetech.com.br/api/auth/login',
      {
        body: {
          email: 'adm.mestre@buffetech.com.br',
          password: 'TestMasterInit#2026!Updated99',
          robotProof: singleUseProof,
        },
      }
    );
    assert.equal(firstUse.status, 200);
    assert.equal(firstUse.data.authStage, 'TOTP_CHALLENGE');
    const challengeJwt1 = String(firstUse.data.token);

    const replayProof = await harness.call(
      loginPost,
      'https://app.buffetech.com.br/api/auth/login',
      {
        body: {
          email: 'adm.mestre@buffetech.com.br',
          password: 'TestMasterInit#2026!Updated99',
          robotProof: singleUseProof,
        },
      }
    );
    assert.equal(replayProof.status, 403);
    assert.equal(replayProof.data.code, 'ROBOT_CHALLENGE_REUSED');

    // Data/admin routes MUST reject totp_challenge JWT with 403
    const blockedWithChallenge = await harness.call(
      adminUsersGet,
      'https://app.buffetech.com.br/api/admin/users',
      { method: 'GET', token: challengeJwt1 }
    );
    assert.equal(blockedWithChallenge.status, 403);

    // Use a future/current TOTP code on challengeJwt1, then try replaying the same TOTP code on a 2nd challenge
    const nextStep = Math.floor(Date.now() / 1000 / 30) + 1;
    const validCode = await generateTotpAtStep(totpSecret, nextStep);

    const verifyOk = await harness.call(
      totpVerifyPost,
      'https://app.buffetech.com.br/api/auth/totp-verify',
      { token: challengeJwt1, body: { code: validCode } }
    );
    assert.equal(verifyOk.status, 200);
    assert.equal(verifyOk.data.authStage, 'AUTHENTICATED');

    // Second challenge -> replaying same validCode must be rejected!
    const secondLogin = await harness.call(
      loginPost,
      'https://app.buffetech.com.br/api/auth/login',
      {
        body: {
          email: 'adm.mestre@buffetech.com.br',
          password: 'TestMasterInit#2026!Updated99',
          robotProof: await harness.solveRobot('login'),
        },
      }
    );
    assert.equal(secondLogin.status, 200);
    const challengeJwt2 = String(secondLogin.data.token);

    const replayTotp = await harness.call(
      totpVerifyPost,
      'https://app.buffetech.com.br/api/auth/totp-verify',
      { token: challengeJwt2, body: { code: validCode } }
    );
    assert.equal(replayTotp.status, 401);
    assert.equal(replayTotp.data.code, 'TOTP_CODE_REUSED');

    // 4 more wrong attempts on challengeJwt2 -> 5th failure invalidates challenge
    for (let i = 0; i < 4; i += 1) {
      const wrong = await harness.call(
        totpVerifyPost,
        'https://app.buffetech.com.br/api/auth/totp-verify',
        { token: challengeJwt2, body: { code: '000000' } }
      );
      assert.equal(wrong.status, 401);
    }
    // Now even a valid recovery code cannot redeem the invalidated challenge!
    const deadChallenge = await harness.call(
      totpVerifyPost,
      'https://app.buffetech.com.br/api/auth/totp-verify',
      { token: challengeJwt2, body: { recoveryCode: recoveryCodes[0] } }
    );
    assert.equal(deadChallenge.status, 401);

    // Fresh challenge: redeem single-use recovery code once -> succeeds, deleted, second use fails
    const thirdLogin = await harness.call(
      loginPost,
      'https://app.buffetech.com.br/api/auth/login',
      {
        body: {
          email: 'adm.mestre@buffetech.com.br',
          password: 'TestMasterInit#2026!Updated99',
          robotProof: await harness.solveRobot('login'),
        },
      }
    );
    assert.equal(thirdLogin.status, 200);
    const challengeJwt3 = String(thirdLogin.data.token);

    const recOk = await harness.call(
      totpVerifyPost,
      'https://app.buffetech.com.br/api/auth/totp-verify',
      { token: challengeJwt3, body: { recoveryCode: recoveryCodes[0] } }
    );
    assert.equal(recOk.status, 200);
    assert.equal(recOk.data.usedRecoveryCode, true);
    assert.equal(recOk.data.remainingRecoveryCodes, 9);

    // Second attempt with the SAME recovery code must fail
    const fourthLogin = await harness.call(
      loginPost,
      'https://app.buffetech.com.br/api/auth/login',
      {
        body: {
          email: 'adm.mestre@buffetech.com.br',
          password: 'TestMasterInit#2026!Updated99',
          robotProof: await harness.solveRobot('login'),
        },
      }
    );
    assert.equal(fourthLogin.status, 200);
    const recReuse = await harness.call(
      totpVerifyPost,
      'https://app.buffetech.com.br/api/auth/totp-verify',
      { token: String(fourthLogin.data.token), body: { recoveryCode: recoveryCodes[0] } }
    );
    assert.equal(recReuse.status, 401);
  } finally {
    harness.restore();
  }
});

test('Section 7.6 + 7.8 + 7.9: 3-fail lockout + reset email cooldown + password reset preserves 2FA + admin 2FA reset + Founder HTTP 403 guard', async () => {
  const harness = createTestHarness({ withEmailApiKey: true });
  try {
    const founderAuth = await activateAdminWithTotp(
      harness,
      'willian.correia@buffetech.com.br',
      'TestFounderInit#2026!'
    );
    const masterAuth = await activateAdminWithTotp(
      harness,
      'adm.mestre@buffetech.com.br',
      'TestMasterInit#2026!'
    );

    // Create a client & finish onboarding so we can test 3 wrong passwords + reset link + 2FA reset
    const clientCreation = await harness.call(
      adminUsersPost,
      'https://app.buffetech.com.br/api/admin/users',
      {
        token: founderAuth.token,
        body: {
          name: 'Juliana Eventos',
          email: 'juliana@buffetjuliana.com.br',
          companyName: 'Buffet Juliana',
        },
      }
    );
    assert.equal(clientCreation.status, 201);
    const clientId = String((clientCreation.data.user as { id: string }).id);
    const tempPass = String(clientCreation.data.provisionalPassword);

    const clientLogin1 = await harness.call(
      loginPost,
      'https://app.buffetech.com.br/api/auth/login',
      {
        body: {
          email: 'juliana@buffetjuliana.com.br',
          password: tempPass,
          robotProof: await harness.solveRobot('login'),
        },
      }
    );
    const passUpd = await harness.call(
      changePasswordPost,
      'https://app.buffetech.com.br/api/auth/change-password',
      { token: String(clientLogin1.data.token), body: { newPassword: 'PalacioLuz#2026!' } }
    );
    assert.equal(passUpd.status, 200);
    const setupRes = await harness.call(
      totpSetupPost,
      'https://app.buffetech.com.br/api/auth/totp-setup',
      { token: String(passUpd.data.token), body: {} }
    );
    assert.equal(setupRes.status, 200);
    const clientTotpCode = await generateTotpAtStep(
      String(setupRes.data.manualSecret),
      Math.floor(Date.now() / 1000 / 30)
    );
    const clientFull = await harness.call(
      totpActivatePost,
      'https://app.buffetech.com.br/api/auth/totp-activate',
      { token: String(passUpd.data.token), body: { code: clientTotpCode } }
    );
    assert.equal(clientFull.status, 200);
    const priorFullJwt = String(clientFull.data.token);

    // 3 consecutive wrong passwords -> pauses login for 15 min & sends 1 email
    for (let i = 1; i <= 2; i += 1) {
      const fail = await harness.call(
        loginPost,
        'https://app.buffetech.com.br/api/auth/login',
        {
          body: {
            email: 'juliana@buffetjuliana.com.br',
            password: 'WrongPassword123',
            robotProof: await harness.solveRobot('login'),
          },
        }
      );
      assert.equal(fail.status, 401);
      assert.equal(fail.data.error, 'E-mail ou senha incorretos.');
    }

    const thirdFail = await harness.call(
      loginPost,
      'https://app.buffetech.com.br/api/auth/login',
      {
        body: {
          email: 'juliana@buffetjuliana.com.br',
          password: 'WrongPassword123',
          robotProof: await harness.solveRobot('login'),
        },
      }
    );
    assert.equal(thirdFail.status, 429);
    assert.equal(thirdFail.data.code, 'LOGIN_TEMPORARILY_PAUSED');
    assert.equal(harness.sentEmails.length, 1);

    // Calling forgot-password immediately must NOT send a 2nd email within 15 min cooldown!
    const forgotSpam = await harness.call(
      forgotPasswordPost,
      'https://app.buffetech.com.br/api/auth/forgot-password',
      {
        body: {
          email: 'juliana@buffetjuliana.com.br',
          robotProof: await harness.solveRobot('forgot-password'),
        },
      }
    );
    assert.equal(forgotSpam.status, 200);
    assert.equal(harness.sentEmails.length, 1);

    // Extract raw token from the email link sent on 3rd failure & verify reset-password flow
    const emailHtml = harness.sentEmails[0].html;
    const match = /\/redefinir-senha\?token=([^"&]+)/.exec(emailHtml);
    assert.ok(match);
    const rawResetToken = decodeURIComponent(match[1]);

    // Check DB stores ONLY hashed token
    const storedResetRow = await harness.db
      .prepare(`SELECT token_hash FROM password_reset_tokens WHERE user_id = ?`)
      .bind(clientId)
      .first<{ token_hash: string }>();
    assert.ok(storedResetRow);
    assert.notEqual(storedResetRow.token_hash, rawResetToken);

    const resetDone = await harness.call(
      resetPasswordPost,
      'https://app.buffetech.com.br/api/auth/reset-password',
      {
        body: { token: rawResetToken, newPassword: 'EstradaSegura#2026!' },
      }
    );
    assert.equal(resetDone.status, 200);

    // Reusing reset token must fail
    const resetReuse = await harness.call(
      resetPasswordPost,
      'https://app.buffetech.com.br/api/auth/reset-password',
      {
        body: { token: rawResetToken, newPassword: 'EstradaReserva#2026!' },
      }
    );
    assert.equal(resetReuse.status, 400);

    // Old full JWT issued before password reset must now fail with 401 (token_version incremented!)
    const staleJwtCheck = await harness.call(
      loginGet,
      'https://app.buffetech.com.br/api/auth/login',
      { method: 'GET', token: priorFullJwt }
    );
    assert.equal(staleJwtCheck.status, 401);

    // Login after reset STILL demands TOTP challenge (email never replaces 2FA!)
    const postResetLogin = await harness.call(
      loginPost,
      'https://app.buffetech.com.br/api/auth/login',
      {
        body: {
          email: 'juliana@buffetjuliana.com.br',
          password: 'EstradaSegura#2026!',
          robotProof: await harness.solveRobot('login'),
        },
      }
    );
    assert.equal(postResetLogin.status, 200);
    assert.equal(postResetLogin.data.authStage, 'TOTP_CHALLENGE');

    // Admin resets client's 2FA (lost phone) -> clears secret + recovery codes + invalidates tokens + forces full new first access
    const reset2faRes = await harness.call(
      adminUsersPatch,
      'https://app.buffetech.com.br/api/admin/users',
      {
        method: 'PATCH',
        token: masterAuth.token,
        body: { userId: clientId, securityAction: 'RESET_2FA' },
      }
    );
    assert.equal(reset2faRes.status, 200);
    const resetProvisionalPass = String(reset2faRes.data.provisionalPassword || '');
    assert.ok(resetProvisionalPass.length >= 12);

    // Old password must no longer work after RESET_2FA
    const oldPassAfterReset = await harness.call(
      loginPost,
      'https://app.buffetech.com.br/api/auth/login',
      {
        body: {
          email: 'juliana@buffetjuliana.com.br',
          password: 'EstradaSegura#2026!',
          robotProof: await harness.solveRobot('login'),
        },
      }
    );
    assert.equal(oldPassAfterReset.status, 401);

    const nextClientLogin = await harness.call(
      loginPost,
      'https://app.buffetech.com.br/api/auth/login',
      {
        body: {
          email: 'juliana@buffetjuliana.com.br',
          password: resetProvisionalPass,
          robotProof: await harness.solveRobot('login'),
        },
      }
    );
    assert.equal(nextClientLogin.status, 200);
    assert.equal(nextClientLogin.data.authStage, 'ONBOARDING');
    assert.deepEqual(nextClientLogin.data.pendingSteps, {
      mustChangePassword: true,
      mustSetupTotp: true,
    });

    // master_admin trying to reset password, 2FA, or generate reset link on Founder -> HTTP 403
    const founderRow = await harness.db
      .prepare(`SELECT id FROM users WHERE email = ?`)
      .bind('willian.correia@buffetech.com.br')
      .first<{ id: string }>();
    assert.ok(founderRow);

    for (const action of ['RESET_2FA', 'REGENERATE_TEMP_PASSWORD', 'GENERATE_RESET_LINK'] as const) {
      const forbidden = await harness.call(
        adminUsersPatch,
        'https://app.buffetech.com.br/api/admin/users',
        {
          method: 'PATCH',
          token: masterAuth.token,
          body: { userId: founderRow.id, securityAction: action },
        }
      );
      assert.equal(forbidden.status, 403);
      assert.equal(forbidden.data.code, 'FOUNDER_IMMUTABLE');
    }
  } finally {
    harness.restore();
  }
});

test('Native anti-bot PoW: zero external env vars, rejection before password check, parallel race lock, progressive difficulty & cooldown recovery, honeypot, and mobile IP change tolerance', async () => {
  const harness = createTestHarness();
  try {
    // 1. Challenge issuance for both login & forgot-password works with zero external anti-bot keys
    const loginIssued = await harness.requestRobotChallenge('login');
    assert.equal(loginIssued.status, 200);
    assert.equal(loginIssued.data.action, 'login');
    assert.equal(loginIssued.data.difficulty, ROBOT_BASE_DIFFICULTY);
    assert.ok(typeof loginIssued.data.challengeId === 'string' && loginIssued.data.challengeId.length > 8);
    assert.ok(typeof loginIssued.data.nonce === 'string' && loginIssued.data.nonce.length > 8);
    assert.ok(typeof loginIssued.data.signature === 'string' && loginIssued.data.signature.length > 16);

    const forgotIssued = await harness.requestRobotChallenge('forgot-password');
    assert.equal(forgotIssued.status, 200);
    assert.equal(forgotIssued.data.action, 'forgot-password');

    // D1 stores ONLY hashes (never raw challengeId, raw IP, or raw User-Agent)
    const challengeRows = await harness.db
      .prepare(`SELECT challenge_hash, ip_hash, ua_hash FROM robot_challenges`)
      .all<{ challenge_hash: string; ip_hash: string; ua_hash: string }>();
    assert.equal(challengeRows.results.length, 2);
    for (const row of challengeRows.results) {
      assert.notEqual(row.challenge_hash, loginIssued.data.challengeId);
      assert.ok(!row.ip_hash.includes('198.51.100.10'));
      assert.ok(!row.ua_hash.includes('BuffeTech-Mobile'));
    }

    // Complete Founder onboarding so we can verify failed_login_attempts invariance
    const founderAuth = await activateAdminWithTotp(
      harness,
      'willian.correia@buffetech.com.br',
      'TestFounderInit#2026!'
    );

    const getFounderFails = async () => {
      const row = await harness.db
        .prepare(`SELECT failed_login_attempts FROM users WHERE email = ?`)
        .bind('willian.correia@buffetech.com.br')
        .first<{ failed_login_attempts: number }>();
      return Number(row?.failed_login_attempts ?? 0);
    };

    // 2. Wrong PoW counter with WRONG password -> rejected BEFORE password check (failed_login_attempts stays 0)
    const validForBadPow = await harness.solveRobot('login');
    const badPowRes = await harness.call(
      loginPost,
      'https://app.buffetech.com.br/api/auth/login',
      {
        body: {
          email: 'willian.correia@buffetech.com.br',
          password: 'WrongPasswordBeforePow!',
          robotProof: { ...validForBadPow, counter: validForBadPow.counter + 1 },
        },
      }
    );
    assert.equal(badPowRes.status, 403);
    assert.equal(badPowRes.data.code, 'ROBOT_CHALLENGE_POW_INVALID');
    assert.equal(await getFounderFails(), 0);

    // 3. Tampered signature -> rejected BEFORE password check
    const tamperedSigProof = await harness.solveRobot('login');
    const tamperedRes = await harness.call(
      loginPost,
      'https://app.buffetech.com.br/api/auth/login',
      {
        body: {
          email: 'willian.correia@buffetech.com.br',
          password: 'WrongPasswordTampered!',
          robotProof: { ...tamperedSigProof, signature: 'tampered-signature-value' },
        },
      }
    );
    assert.equal(tamperedRes.status, 403);
    assert.equal(tamperedRes.data.code, 'ROBOT_CHALLENGE_INVALID');
    assert.equal(await getFounderFails(), 0);

    // 4. Cross-action proof (forgot-password challenge sent to login) -> rejected
    const wrongActionProof = await harness.solveRobot('forgot-password');
    const wrongActionRes = await harness.call(
      loginPost,
      'https://app.buffetech.com.br/api/auth/login',
      {
        body: {
          email: 'willian.correia@buffetech.com.br',
          password: 'WrongPasswordCrossAction!',
          robotProof: wrongActionProof,
        },
      }
    );
    assert.equal(wrongActionRes.status, 403);
    assert.equal(wrongActionRes.data.code, 'ROBOT_CHALLENGE_INVALID');
    assert.equal(await getFounderFails(), 0);

    // 5. Expired challenge (expires_at in the past) -> rejected generically
    const expiredProof = await harness.solveRobot('login');
    await harness.db
      .prepare(`UPDATE robot_challenges SET expires_at = ? WHERE action = 'login' AND used_at IS NULL`)
      .bind(new Date(Date.now() - 10_000).toISOString())
      .run();
    const expiredRes = await harness.call(
      loginPost,
      'https://app.buffetech.com.br/api/auth/login',
      {
        body: {
          email: 'willian.correia@buffetech.com.br',
          password: 'WrongPasswordExpired!',
          robotProof: expiredProof,
        },
      }
    );
    assert.equal(expiredRes.status, 403);
    assert.equal(expiredRes.data.code, 'ROBOT_CHALLENGE_EXPIRED');
    assert.equal(await getFounderFails(), 0);

    // 6. Honeypot filled -> rejected generically before password check
    const honeypotProof = await harness.solveRobot('login', {
      honeypot: 'https://spam-bot.example',
    });
    const honeypotRes = await harness.call(
      loginPost,
      'https://app.buffetech.com.br/api/auth/login',
      {
        body: {
          email: 'willian.correia@buffetech.com.br',
          password: 'WrongPasswordHoneypot!',
          robotProof: honeypotProof,
        },
      }
    );
    assert.equal(honeypotRes.status, 403);
    assert.equal(honeypotRes.data.code, 'ROBOT_CHALLENGE_FAILED');
    assert.equal(await getFounderFails(), 0);

    // Also test honeypot on forgot-password -> rejected generically
    const forgotHoneypot = await harness.solveRobot('forgot-password', { honeypot: 'bot' });
    const forgotHoneypotRes = await harness.call(
      forgotPasswordPost,
      'https://app.buffetech.com.br/api/auth/forgot-password',
      {
        body: {
          email: 'willian.correia@buffetech.com.br',
          robotProof: forgotHoneypot,
        },
      }
    );
    assert.equal(forgotHoneypotRes.status, 403);

    // 7. Sub-human speed (< 400ms elapsedMs) -> rejected generically without changing failed_login_attempts
    const fastProof = await harness.solveRobot('login', { elapsedMs: 60 });
    const fastRes = await harness.call(
      loginPost,
      'https://app.buffetech.com.br/api/auth/login',
      {
        body: {
          email: 'willian.correia@buffetech.com.br',
          password: 'WrongPasswordFast!',
          robotProof: fastProof,
        },
      }
    );
    assert.equal(fastRes.status, 403);
    assert.equal(await getFounderFails(), 0);

    // 8. Same solved challenge sent TWICE in parallel -> strictly ONE succeeds, second fails with ROBOT_CHALLENGE_REUSED
    const parallelProof = await harness.solveRobot('login');
    const [raceA, raceB] = await Promise.all([
      harness.call(loginPost, 'https://app.buffetech.com.br/api/auth/login', {
        body: {
          email: 'willian.correia@buffetech.com.br',
          password: 'TestFounderInit#2026!Updated99',
          robotProof: parallelProof,
        },
      }),
      harness.call(loginPost, 'https://app.buffetech.com.br/api/auth/login', {
        body: {
          email: 'willian.correia@buffetech.com.br',
          password: 'TestFounderInit#2026!Updated99',
          robotProof: parallelProof,
        },
      }),
    ]);
    const statuses = [raceA.status, raceB.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [200, 403]);
    const loser = raceA.status === 403 ? raceA : raceB;
    assert.equal(loser.data.code, 'ROBOT_CHALLENGE_REUSED');

    // 9. Mobile IP change tolerance (same User-Agent, different IP mid-flow) -> allowed cleanly
    const mobileProof = await harness.solveRobot('login', {
      ip: '177.50.10.1',
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)',
    });
    const mobileHandoffRes = await harness.call(
      loginPost,
      'https://app.buffetech.com.br/api/auth/login',
      {
        ip: '177.50.10.99',
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)',
        body: {
          email: 'willian.correia@buffetech.com.br',
          password: 'TestFounderInit#2026!Updated99',
          robotProof: mobileProof,
        },
      }
    );
    assert.equal(mobileHandoffRes.status, 200);
    assert.equal(mobileHandoffRes.data.authStage, 'TOTP_CHALLENGE');

    // 10. Progressive difficulty escalation after recent failures + recovery to baseline after pause
    const attackerIp = '203.0.113.77';
    const targetEmail = 'progressivo@buffetech.com.br';
    for (let i = 0; i < 4; i += 1) {
      const failProof = await harness.solveRobot('login', { ip: attackerIp, email: targetEmail });
      const failRes = await harness.call(
        loginPost,
        'https://app.buffetech.com.br/api/auth/login',
        {
          ip: attackerIp,
          body: {
            email: targetEmail,
            password: 'WrongPasswordProgressive!',
            robotProof: failProof,
          },
        }
      );
      assert.equal(failRes.status, 401);
    }

    const escalatedChallenge = await harness.requestRobotChallenge('login', {
      ip: attackerIp,
      email: targetEmail,
    });
    assert.equal(escalatedChallenge.status, 200);
    assert.ok(Number(escalatedChallenge.data.difficulty) > ROBOT_BASE_DIFFICULTY);
    assert.ok(Number(escalatedChallenge.data.difficulty) <= 20);

    // Simulate pause window expiration (> 15 min ago) -> difficulty returns cleanly to baseline (16)
    const pastIso = new Date(Date.now() - 20 * 60 * 1000).toISOString();
    await harness.db
      .prepare(`UPDATE auth_rate_limits SET window_started_at = ?, locked_until = ?`)
      .bind(pastIso, pastIso)
      .run();

    const recoveredChallenge = await harness.requestRobotChallenge('login', {
      ip: attackerIp,
      email: targetEmail,
    });
    assert.equal(recoveredChallenge.status, 200);
    assert.equal(recoveredChallenge.data.difficulty, ROBOT_BASE_DIFFICULTY);

    // 11. Diagnostics shows active native anti-bot check, zero external widget keys, zero secrets
    const sovDiag = await harness.call(
      sovereigntyGet,
      'https://app.buffetech.com.br/api/admin/sovereignty',
      { method: 'GET', token: founderAuth.token }
    );
    assert.equal(sovDiag.status, 200);
    const diagnostics = sovDiag.data.configDiagnostics as {
      items: Array<{ key: string; label: string; status: string }>;
    };
    const robotItem = diagnostics.items.find((i) => i.key === 'ROBOT_VERIFICATION');
    assert.ok(robotItem);
    assert.equal(robotItem.label, 'Verificação anti-robô própria: ativa');
    assert.equal(robotItem.status, 'CONFIGURED');
    assert.ok(diagnostics.items.every((i) => !i.key.includes('SITE_KEY') && !i.key.includes('SECRET_KEY')));

    const sovJson = JSON.stringify(sovDiag.data);
    for (const secretVal of [
      harness.env.JWT_SECRET!,
      harness.env.TOTP_ENCRYPTION_KEY!,
      harness.env.INITIAL_ADMIN_PASSWORD!,
      harness.env.INITIAL_MASTER_ADMIN_PASSWORD!,
    ]) {
      assert.ok(!sovJson.includes(secretVal));
    }
  } finally {
    harness.restore();
  }
});

test('Initial bootstrap safety: missing INITIAL_* does not seed known password, INITIAL_* inert after first access, and redeploy bootstrap is strictly idempotent', async () => {
  const harness = createTestHarness({ withEmailApiKey: true });
  try {
    // 1. Fresh DB without INITIAL_ADMIN_PASSWORD / INITIAL_MASTER_ADMIN_PASSWORD -> boots cleanly with 0 users (zero generic fallback!)
    const emptyEnv: Env = {
      ...harness.env,
      INITIAL_ADMIN_PASSWORD: '',
      INITIAL_MASTER_ADMIN_PASSWORD: '',
    };
    resetBootstrapCacheForTests();
    await bootstrapDatabase(harness.db, emptyEnv);
    const countRow = await harness.db
      .prepare(`SELECT COUNT(*) AS cnt FROM users`)
      .first<{ cnt: number }>();
    assert.equal(countRow?.cnt, 0);

    // 2. Fresh DB WITH INITIAL_ADMIN_PASSWORD + INITIAL_MASTER_ADMIN_PASSWORD -> provisions both with must_change_password=1 & totp_enabled=0
    resetBootstrapCacheForTests();
    await bootstrapDatabase(harness.db, harness.env);
    const seededFounder = await harness.db
      .prepare(`SELECT must_change_password, totp_enabled FROM users WHERE email = ?`)
      .bind('willian.correia@buffetech.com.br')
      .first<{ must_change_password: number; totp_enabled: number }>();
    const seededMaster = await harness.db
      .prepare(`SELECT must_change_password, totp_enabled FROM users WHERE email = ?`)
      .bind('adm.mestre@buffetech.com.br')
      .first<{ must_change_password: number; totp_enabled: number }>();
    assert.ok(seededFounder && seededMaster);
    assert.deepEqual({ ...seededFounder }, { must_change_password: 1, totp_enabled: 0 });
    assert.deepEqual({ ...seededMaster }, { must_change_password: 1, totp_enabled: 0 });

    // 3. Complete first access (password change + 2FA) for both Founder and Master Admin
    const founderAuth = await activateAdminWithTotp(
      harness,
      'willian.correia@buffetech.com.br',
      'TestFounderInit#2026!'
    );
    const masterAuth = await activateAdminWithTotp(
      harness,
      'adm.mestre@buffetech.com.br',
      'TestMasterInit#2026!'
    );

    const beforeFounderRow = await harness.db
      .prepare(
        `SELECT password_hash, must_change_password, totp_secret_enc, totp_enabled
         FROM users WHERE email = ?`
      )
      .bind('willian.correia@buffetech.com.br')
      .first<{
        password_hash: string;
        must_change_password: number;
        totp_secret_enc: string;
        totp_enabled: number;
      }>();
    const beforeMasterRow = await harness.db
      .prepare(
        `SELECT password_hash, must_change_password, totp_secret_enc, totp_enabled
         FROM users WHERE email = ?`
      )
      .bind('adm.mestre@buffetech.com.br')
      .first<{
        password_hash: string;
        must_change_password: number;
        totp_secret_enc: string;
        totp_enabled: number;
      }>();
    assert.ok(beforeFounderRow && beforeMasterRow);
    assert.equal(beforeFounderRow.must_change_password, 0);
    assert.equal(beforeFounderRow.totp_enabled, 1);

    // 4. Diagnostics flags both INITIAL_* variables as still present & safe to remove (`canRemove: true`)
    const diagBeforeRemoval = await harness.call(
      sovereigntyGet,
      'https://app.buffetech.com.br/api/admin/sovereignty',
      { method: 'GET', token: founderAuth.token }
    );
    assert.equal(diagBeforeRemoval.status, 200);
    const initVarsBefore = (
      diagBeforeRemoval.data.configDiagnostics as {
        initialPasswordVars: Array<{ key: string; varPresent: boolean; canRemove: boolean }>;
      }
    ).initialPasswordVars;
    assert.equal(
      initVarsBefore.find((v) => v.key === 'INITIAL_ADMIN_PASSWORD')?.canRemove,
      true
    );
    assert.equal(
      initVarsBefore.find((v) => v.key === 'INITIAL_MASTER_ADMIN_PASSWORD')?.canRemove,
      true
    );

    // 5. Simulate redeploy with DIFFERENT INITIAL_* values -> completely ignored; hijacked passwords MUST FAIL!
    resetBootstrapCacheForTests();
    await bootstrapDatabase(harness.db, {
      ...harness.env,
      INITIAL_ADMIN_PASSWORD: 'HijackedFounderPassword#999!',
      INITIAL_MASTER_ADMIN_PASSWORD: 'HijackedMasterPassword#999!',
    });

    const hijackFounderAttempt = await harness.call(
      loginPost,
      'https://app.buffetech.com.br/api/auth/login',
      {
        body: {
          email: 'willian.correia@buffetech.com.br',
          password: 'HijackedFounderPassword#999!',
          robotProof: await harness.solveRobot('login'),
        },
      }
    );
    assert.equal(hijackFounderAttempt.status, 401);

    const hijackMasterAttempt = await harness.call(
      loginPost,
      'https://app.buffetech.com.br/api/auth/login',
      {
        body: {
          email: 'adm.mestre@buffetech.com.br',
          password: 'HijackedMasterPassword#999!',
          robotProof: await harness.solveRobot('login'),
        },
      }
    );
    assert.equal(hijackMasterAttempt.status, 401);

    // 6. Simulate redeploy with INITIAL_* vars REMOVED -> existing accounts, passwords, 2FA, and recovery codes remain intact!
    resetBootstrapCacheForTests();
    await bootstrapDatabase(harness.db, emptyEnv);

    const afterFounderRow = await harness.db
      .prepare(
        `SELECT password_hash, must_change_password, totp_secret_enc, totp_enabled
         FROM users WHERE email = ?`
      )
      .bind('willian.correia@buffetech.com.br')
      .first();
    const afterMasterRow = await harness.db
      .prepare(
        `SELECT password_hash, must_change_password, totp_secret_enc, totp_enabled
         FROM users WHERE email = ?`
      )
      .bind('adm.mestre@buffetech.com.br')
      .first();
    assert.deepEqual(afterFounderRow, beforeFounderRow);
    assert.deepEqual(afterMasterRow, beforeMasterRow);

    const recoveryCount = await harness.db
      .prepare(`SELECT COUNT(*) AS cnt FROM recovery_codes WHERE user_id = (SELECT id FROM users WHERE email = ?)`)
      .bind('willian.correia@buffetech.com.br')
      .first<{ cnt: number }>();
    assert.equal(recoveryCount?.cnt, 10);

    // Normal login with current personal password + Authenticator still succeeds
    const normalFounderLogin = await harness.call(
      loginPost,
      'https://app.buffetech.com.br/api/auth/login',
      {
        body: {
          email: 'willian.correia@buffetech.com.br',
          password: 'TestFounderInit#2026!Updated99',
          robotProof: await harness.solveRobot('login'),
        },
      }
    );
    assert.equal(normalFounderLogin.status, 200);
    assert.equal(normalFounderLogin.data.authStage, 'TOTP_CHALLENGE');

    const founderNextStep = Math.floor(Date.now() / 1000 / 30) + 1;
    const founderTotp = await generateTotpAtStep(founderAuth.totpSecret, founderNextStep);
    const founderFullSession = await harness.call(
      totpVerifyPost,
      'https://app.buffetech.com.br/api/auth/totp-verify',
      { token: String(normalFounderLogin.data.token), body: { code: founderTotp } }
    );
    assert.equal(founderFullSession.status, 200);
    assert.equal(founderFullSession.data.authStage, 'AUTHENTICATED');

    const normalMasterLogin = await harness.call(
      loginPost,
      'https://app.buffetech.com.br/api/auth/login',
      {
        body: {
          email: 'adm.mestre@buffetech.com.br',
          password: 'TestMasterInit#2026!Updated99',
          robotProof: await harness.solveRobot('login'),
        },
      }
    );
    assert.equal(normalMasterLogin.status, 200);
    assert.equal(normalMasterLogin.data.authStage, 'TOTP_CHALLENGE');

    const masterNextStep = Math.floor(Date.now() / 1000 / 30) + 1;
    const masterTotp = await generateTotpAtStep(masterAuth.totpSecret, masterNextStep);
    const masterFullSession = await harness.call(
      totpVerifyPost,
      'https://app.buffetech.com.br/api/auth/totp-verify',
      { token: String(normalMasterLogin.data.token), body: { code: masterTotp } }
    );
    assert.equal(masterFullSession.status, 200);
    assert.equal(masterFullSession.data.authStage, 'AUTHENTICATED');
  } finally {
    harness.restore();
  }
});

test('Zero-manual-config TOTP: HKDF derivation from JWT_SECRET, safe migration to dedicated key, wrong-JWT protection, interrupted Stage 2 resumption, and leak-free diagnostics', async () => {
  // 1. Environment WITHOUT TOTP_ENCRYPTION_KEY and WITHOUT APP_URL
  const harness = createTestHarness({
    withEmailApiKey: true,
    withoutTotpKey: true,
    withoutAppUrl: true,
  });
  try {
    // Login Founder -> Stage 1 (password change)
    const loginRes = await harness.call(loginPost, 'https://preview.buffetech.pages.dev/api/auth/login', {
      body: {
        email: 'willian.correia@buffetech.com.br',
        password: 'TestFounderInit#2026!',
        robotProof: await harness.solveRobot('login', {
          email: 'willian.correia@buffetech.com.br',
        }),
      },
    });
    assert.equal(loginRes.status, 200);
    assert.equal(loginRes.data.authStage, 'ONBOARDING');

    const chgRes = await harness.call(
      changePasswordPost,
      'https://preview.buffetech.pages.dev/api/auth/change-password',
      {
        token: String(loginRes.data.token),
        body: { newPassword: 'FounderNewStrongPassword#2026' },
      }
    );
    assert.equal(chgRes.status, 200);
    assert.equal(chgRes.data.authStage, 'ONBOARDING');

    // 5. Simulate INTERRUPTED Stage 2: user leaves after Stage 1 (token discarded/expired),
    // logs in again with NEW password -> must resume directly at Stage 2 (mustSetupTotp: true)
    const resumeLoginRes = await harness.call(
      loginPost,
      'https://preview.buffetech.pages.dev/api/auth/login',
      {
        body: {
          email: 'willian.correia@buffetech.com.br',
          password: 'FounderNewStrongPassword#2026',
          robotProof: await harness.solveRobot('login', {
            email: 'willian.correia@buffetech.com.br',
          }),
        },
      }
    );
    assert.equal(resumeLoginRes.status, 200);
    assert.equal(resumeLoginRes.data.authStage, 'ONBOARDING');
    assert.deepEqual(resumeLoginRes.data.pendingSteps, {
      mustChangePassword: false,
      mustSetupTotp: true,
    });
    const resumedToken = String(resumeLoginRes.data.token);

    // Stage 2: totp-setup works WITHOUT TOTP_ENCRYPTION_KEY (derives via HKDF-SHA256 from JWT_SECRET)
    const setupRes = await harness.call(
      totpSetupPost,
      'https://preview.buffetech.pages.dev/api/auth/totp-setup',
      { token: resumedToken, body: {} }
    );
    assert.equal(setupRes.status, 200);
    assert.ok(String(setupRes.data.otpauthUri).startsWith('otpauth://totp/'));
    const founderTotpSecret = String(setupRes.data.manualSecret);

    // Verify stored totp_pending_enc uses versioned derived prefix aes256gcm_hkdf_v1$
    const pendingRow = await harness.db
      .prepare(`SELECT totp_pending_enc FROM users WHERE email = ?`)
      .bind('willian.correia@buffetech.com.br')
      .first<{ totp_pending_enc: string }>();
    assert.ok(pendingRow?.totp_pending_enc.startsWith('aes256gcm_hkdf_v1$'));

    // Activate TOTP with valid 6-digit code
    const baseStep = Math.floor(Date.now() / 1000 / 30);
    const step1 = baseStep - 1;
    const code1 = await generateTotpAtStep(founderTotpSecret, step1);
    const activateRes = await harness.call(
      totpActivatePost,
      'https://preview.buffetech.pages.dev/api/auth/totp-activate',
      { token: resumedToken, body: { code: code1 } }
    );
    assert.equal(activateRes.status, 200);
    assert.equal(activateRes.data.authStage, 'AUTHENTICATED');
    assert.equal((activateRes.data.recoveryCodes as string[]).length, 10);

    const activeRow = await harness.db
      .prepare(`SELECT totp_secret_enc FROM users WHERE email = ?`)
      .bind('willian.correia@buffetech.com.br')
      .first<{ totp_secret_enc: string }>();
    assert.ok(activeRow?.totp_secret_enc.startsWith('aes256gcm_hkdf_v1$'));

    // Admin diagnostics shows TOTP encryption ACTIVE in derived mode + rotation warning + APP_URL automatic
    const sovDerived = await harness.call(
      sovereigntyGet,
      'https://preview.buffetech.pages.dev/api/admin/sovereignty',
      { method: 'GET', token: String(activateRes.data.token) }
    );
    assert.equal(sovDerived.status, 200);
    const diagDerived = sovDerived.data.configDiagnostics as {
      items: Array<{ key: string; status: string; modeLabel?: string; warning?: string }>;
      summary: { hasCriticalPending: boolean };
    };
    assert.equal(diagDerived.summary.hasCriticalPending, false);
    const totpDiagDerived = diagDerived.items.find((i) => i.key === 'TOTP_ENCRYPTION_KEY');
    assert.equal(totpDiagDerived?.status, 'CONFIGURED');
    assert.match(totpDiagDerived?.modeLabel || '', /Derivada automaticamente de JWT_SECRET/i);
    assert.match(totpDiagDerived?.warning || '', /JWT_SECRET/);
    const appUrlDiag = diagDerived.items.find((i) => i.key === 'APP_URL');
    assert.equal(appUrlDiag?.status, 'CONFIGURED');
    assert.match(appUrlDiag?.modeLabel || '', /origem da requisição/i);

    // Subsequent normal login + totp-verify works using derived key
    const normalLogin1 = await harness.call(
      loginPost,
      'https://preview.buffetech.pages.dev/api/auth/login',
      {
        body: {
          email: 'willian.correia@buffetech.com.br',
          password: 'FounderNewStrongPassword#2026',
          robotProof: await harness.solveRobot('login', {
            email: 'willian.correia@buffetech.com.br',
          }),
        },
      }
    );
    assert.equal(normalLogin1.status, 200);
    assert.equal(normalLogin1.data.authStage, 'TOTP_CHALLENGE');

    const step2 = step1 + 1;
    const code2 = await generateTotpAtStep(founderTotpSecret, step2);
    const verify1 = await harness.call(
      totpVerifyPost,
      'https://preview.buffetech.pages.dev/api/auth/totp-verify',
      { token: String(normalLogin1.data.token), body: { code: code2 } }
    );
    assert.equal(verify1.status, 200);
    assert.equal(verify1.data.authStage, 'AUTHENTICATED');

    // 4. Changing JWT_SECRET on a derived ciphertext fails decryption safely with generic error (zero env var leak)
    const wrongCtx = resolveTotpEncryptionContext({
      JWT_SECRET: 'completely-different-jwt-secret-000000000000000000000',
    });
    assert.ok(wrongCtx);
    await assert.rejects(async () => {
      await decryptTotpSecretWithContext(activeRow!.totp_secret_enc, wrongCtx!);
    });

    // Also test HTTP response when decryption fails inside totp-verify (corrupted/mismatch ciphertext)
    const normalLoginMismatch = await harness.call(
      loginPost,
      'https://preview.buffetech.pages.dev/api/auth/login',
      {
        body: {
          email: 'willian.correia@buffetech.com.br',
          password: 'FounderNewStrongPassword#2026',
          robotProof: await harness.solveRobot('login'),
        },
      }
    );
    assert.equal(normalLoginMismatch.status, 200);
    const savedDerivedEnc = activeRow!.totp_secret_enc;
    await harness.db
      .prepare(
        `UPDATE users SET totp_secret_enc = ? WHERE email = ?`
      )
      .bind(
        'aes256gcm_hkdf_v1$AAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB',
        'willian.correia@buffetech.com.br'
      )
      .run();
    const mismatchRes = await harness.call(
      totpVerifyPost,
      'https://preview.buffetech.pages.dev/api/auth/totp-verify',
      { token: String(normalLoginMismatch.data.token), body: { code: '123456' } }
    );
    assert.equal(mismatchRes.status, 503);
    const mismatchErr = String(mismatchRes.data.error || '');
    assert.ok(!/TOTP_ENCRYPTION_KEY|JWT_SECRET|Cloudflare/i.test(mismatchErr));
    // Restore real derived secret for migration test below
    await harness.db
      .prepare(`UPDATE users SET totp_secret_enc = ? WHERE email = ?`)
      .bind(savedDerivedEnc, 'willian.correia@buffetech.com.br')
      .run();

    // 3. Migration test: configure TOTP_ENCRYPTION_KEY later -> existing derived Authenticator STILL works
    // and is opportunistically re-encrypted to aes256gcm$ without losing access!
    harness.env.TOTP_ENCRYPTION_KEY = 'newly-configured-dedicated-totp-key-2026';
    const loginBeforeMigration = await harness.call(
      loginPost,
      'https://preview.buffetech.pages.dev/api/auth/login',
      {
        body: {
          email: 'willian.correia@buffetech.com.br',
          password: 'FounderNewStrongPassword#2026',
          robotProof: await harness.solveRobot('login'),
        },
      }
    );
    assert.equal(loginBeforeMigration.status, 200);
    const step3 = step2 + 1;
    const code3 = await generateTotpAtStep(founderTotpSecret, step3);
    const verifyMigrating = await harness.call(
      totpVerifyPost,
      'https://preview.buffetech.pages.dev/api/auth/totp-verify',
      { token: String(loginBeforeMigration.data.token), body: { code: code3 } }
    );
    assert.equal(verifyMigrating.status, 200);
    assert.equal(verifyMigrating.data.authStage, 'AUTHENTICATED');

    const migratedRow = await harness.db
      .prepare(`SELECT totp_secret_enc FROM users WHERE email = ?`)
      .bind('willian.correia@buffetech.com.br')
      .first<{ totp_secret_enc: string }>();
    assert.ok(migratedRow?.totp_secret_enc.startsWith('aes256gcm$'));

    // Diagnostics now reflects dedicated mode with no rotation warning
    const sovDedicated = await harness.call(
      sovereigntyGet,
      'https://preview.buffetech.pages.dev/api/admin/sovereignty',
      { method: 'GET', token: String(verifyMigrating.data.token) }
    );
    assert.equal(sovDedicated.status, 200);
    const diagDedicated = sovDedicated.data.configDiagnostics as {
      items: Array<{ key: string; status: string; modeLabel?: string; warning?: string }>;
    };
    const totpDiagDedicated = diagDedicated.items.find((i) => i.key === 'TOTP_ENCRYPTION_KEY');
    assert.equal(totpDiagDedicated?.status, 'CONFIGURED');
    assert.equal(totpDiagDedicated?.modeLabel, 'Chave dedicada configurada');
    assert.equal(totpDiagDedicated?.warning, undefined);

    // Next login works with the migrated dedicated aes256gcm$ secret (+62s simulated clock step)
    const loginAfterMigration = await harness.call(
      loginPost,
      'https://preview.buffetech.pages.dev/api/auth/login',
      {
        body: {
          email: 'willian.correia@buffetech.com.br',
          password: 'FounderNewStrongPassword#2026',
          robotProof: await harness.solveRobot('login'),
        },
      }
    );
    assert.equal(loginAfterMigration.status, 200);
    const realDateNow = Date.now;
    const futureNow = realDateNow() + 62_000;
    Date.now = () => futureNow;
    let verifyPostMigration: { status: number; data: Record<string, unknown> };
    try {
      const step4 = Math.floor(futureNow / 1000 / 30);
      assert.ok(step4 > step3);
      const code4 = await generateTotpAtStep(founderTotpSecret, step4);
      verifyPostMigration = await harness.call(
        totpVerifyPost,
        'https://preview.buffetech.pages.dev/api/auth/totp-verify',
        { token: String(loginAfterMigration.data.token), body: { code: code4 } }
      );
    } finally {
      Date.now = realDateNow;
    }
    assert.equal(verifyPostMigration.status, 200);
    assert.equal(verifyPostMigration.data.authStage, 'AUTHENTICATED');

    // Forgot-password without APP_URL derives resetUrl automatically from request origin
    const forgotRes = await harness.call(
      forgotPasswordPost,
      'https://custom-preview.buffetech.pages.dev/api/auth/forgot-password',
      {
        body: {
          email: 'willian.correia@buffetech.com.br',
          robotProof: await harness.solveRobot('forgot-password'),
        },
      }
    );
    assert.equal(forgotRes.status, 200);
    const lastEmail = harness.sentEmails.at(-1);
    assert.ok(lastEmail?.html.includes('https://custom-preview.buffetech.pages.dev/redefinir-senha?token='));
  } finally {
    harness.restore();
  }
});

test('Founder-only config diagnostics: 401 unauthenticated, 403 + audit log for client/master_admin, zero leak in /api/admin/users & auth, master_admin ops intact', async () => {
  const harness = createTestHarness({ withEmailApiKey: true });
  try {
    const founderAuth = await activateAdminWithTotp(
      harness,
      'willian.correia@buffetech.com.br',
      'TestFounderInit#2026!'
    );
    const masterAuth = await activateAdminWithTotp(
      harness,
      'adm.mestre@buffetech.com.br',
      'TestMasterInit#2026!'
    );

    // Provision a client and complete first access
    const createClientRes = await harness.call(
      adminUsersPost,
      'https://app.buffetech.com.br/api/admin/users',
      {
        token: masterAuth.token,
        body: {
          name: 'Cliente Diagnóstico',
          email: 'cliente.diag@buffetech.com.br',
          companyName: 'Buffet Diagnóstico',
          companyType: 'PJ',
          cityState: 'São Paulo/SP',
          planName: 'BuffeTech Pro',
          enabledAddons: ['financeiro'],
        },
      }
    );
    assert.equal(createClientRes.status, 201);
    const clientTempPass = String(createClientRes.data.provisionalPassword);
    const clientId = String((createClientRes.data.user as { id: string }).id);
    const clientAuth = await activateAdminWithTotp(
      harness,
      'cliente.diag@buffetech.com.br',
      clientTempPass
    );

    // 1. Unauthenticated -> HTTP 401
    const unauthRes = await harness.call(
      configDiagnosticsGet,
      'https://app.buffetech.com.br/api/admin/config-diagnostics',
      { method: 'GET' }
    );
    assert.equal(unauthRes.status, 401);
    assert.equal('configDiagnostics' in unauthRes.data, false);

    // 2. Client -> HTTP 403 generic, zero config payload, audit log recorded
    const clientRes = await harness.call(
      configDiagnosticsGet,
      'https://app.buffetech.com.br/api/admin/config-diagnostics',
      { method: 'GET', token: clientAuth.token }
    );
    assert.equal(clientRes.status, 403);
    assert.equal(clientRes.data.code, 'FOUNDER_ONLY');
    assert.equal('configDiagnostics' in clientRes.data, false);
    assert.equal('items' in clientRes.data, false);
    assert.equal('initialPasswordVars' in clientRes.data, false);

    // 3. Master Admin -> HTTP 403 generic on both config-diagnostics and sovereignty, audit log recorded
    const masterDiagRes = await harness.call(
      configDiagnosticsGet,
      'https://app.buffetech.com.br/api/admin/config-diagnostics',
      { method: 'GET', token: masterAuth.token }
    );
    assert.equal(masterDiagRes.status, 403);
    assert.equal(masterDiagRes.data.code, 'FOUNDER_ONLY');
    assert.equal('configDiagnostics' in masterDiagRes.data, false);
    assert.equal('items' in masterDiagRes.data, false);
    assert.equal('initialPasswordVars' in masterDiagRes.data, false);
    assert.equal(JSON.stringify(masterDiagRes.data).includes('JWT_SECRET'), false);
    assert.equal(JSON.stringify(masterDiagRes.data).includes('TOTP_ENCRYPTION_KEY'), false);

    const masterSovRes = await harness.call(
      sovereigntyGet,
      'https://app.buffetech.com.br/api/admin/sovereignty',
      { method: 'GET', token: masterAuth.token }
    );
    assert.equal(masterSovRes.status, 403);
    assert.equal('configDiagnostics' in masterSovRes.data, false);

    // 4. Master Admin STILL works normally on /api/admin/users (GET + PATCH) with ZERO configDiagnostics leak
    const masterUsersRes = await harness.call(
      adminUsersGet,
      'https://app.buffetech.com.br/api/admin/users',
      { method: 'GET', token: masterAuth.token }
    );
    assert.equal(masterUsersRes.status, 200);
    assert.equal('configDiagnostics' in masterUsersRes.data, false);
    assert.ok(Array.isArray(masterUsersRes.data.users));

    const masterPatchRes = await harness.call(
      adminUsersPatch,
      'https://app.buffetech.com.br/api/admin/users',
      {
        method: 'PATCH',
        token: masterAuth.token,
        body: { userId: clientId, enabledAddons: ['financeiro', 'juridico'] },
      }
    );
    assert.equal(masterPatchRes.status, 200);

    // Founder on /api/admin/users also does not embed configDiagnostics (dedicated endpoint only)
    const founderUsersRes = await harness.call(
      adminUsersGet,
      'https://app.buffetech.com.br/api/admin/users',
      { method: 'GET', token: founderAuth.token }
    );
    assert.equal(founderUsersRes.status, 200);
    assert.equal('configDiagnostics' in founderUsersRes.data, false);

    // 5. Audit logs recorded ONLY for denied access attempts (client + master_admin)
    const deniedLogsBeforeFounder = await harness.db
      .prepare(
        `SELECT actor_email, actor_role, action, detail FROM admin_audit_logs WHERE action = 'CONFIG_DIAGNOSTICS_ACCESS_DENIED' ORDER BY created_at ASC`
      )
      .all<{ actor_email: string; actor_role: string; action: string; detail: string }>();
    assert.equal((deniedLogsBeforeFounder.results || []).length, 2);
    assert.ok(
      deniedLogsBeforeFounder.results.some(
        (l) => l.actor_email === 'cliente.diag@buffetech.com.br' && l.actor_role === 'client'
      )
    );
    assert.ok(
      deniedLogsBeforeFounder.results.some(
        (l) => l.actor_email === 'adm.mestre@buffetech.com.br' && l.actor_role === 'master_admin'
      )
    );

    // 6. Founder GET /api/admin/config-diagnostics -> HTTP 200 with status only (no secrets, no denied log spam)
    const founderDiagRes = await harness.call(
      configDiagnosticsGet,
      'https://app.buffetech.com.br/api/admin/config-diagnostics',
      { method: 'GET', token: founderAuth.token }
    );
    assert.equal(founderDiagRes.status, 200);
    const diag = founderDiagRes.data.configDiagnostics as {
      items: Array<{ key: string; status: string }>;
      initialPasswordVars: Array<{ key: string }>;
    };
    assert.ok(Array.isArray(diag.items));
    assert.ok(diag.items.some((i) => i.key === 'JWT_SECRET' && i.status === 'CONFIGURED'));
    assert.equal(
      JSON.stringify(founderDiagRes.data).includes(harness.env.JWT_SECRET || ''),
      false
    );
    assert.equal(
      JSON.stringify(founderDiagRes.data).includes(harness.env.TOTP_ENCRYPTION_KEY || ''),
      false
    );

    const deniedLogsAfterFounder = await harness.db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM admin_audit_logs WHERE action = 'CONFIG_DIAGNOSTICS_ACCESS_DENIED'`
      )
      .first<{ cnt: number }>();
    assert.equal(Number(deniedLogsAfterFounder?.cnt ?? 0), 2);
  } finally {
    harness.restore();
  }
});

test('2FA security regression: cross-device/incognito login always hits TOTP_CHALLENGE, direct setup/activate on active account returns HTTP 403 + audit log without altering secret', async () => {
  const harness = createTestHarness();
  try {
    // 1. Brand new account first access -> temp password -> new password -> QR setup -> atomic activation
    const founderAuth = await activateAdminWithTotp(
      harness,
      'willian.correia@buffetech.com.br',
      'TestFounderInit#2026!'
    );

    const createRes = await harness.call(
      adminUsersPost,
      'https://app.buffetech.com.br/api/admin/users',
      {
        token: founderAuth.token,
        body: {
          name: 'Camila Buffet Seguro',
          email: 'camila@buffetseguro.com.br',
          companyName: 'Buffet Seguro Ltda',
        },
      }
    );
    assert.equal(createRes.status, 201);
    const clientId = String((createRes.data.user as { id: string }).id);
    const tempPass = String(createRes.data.provisionalPassword);
    const personalPass = 'EstrelaForte#2026!';

    const login1 = await harness.call(
      loginPost,
      'https://app.buffetech.com.br/api/auth/login',
      {
        ip: '198.51.100.11',
        userAgent: 'DeviceA-Chrome/130',
        body: {
          email: 'camila@buffetseguro.com.br',
          password: tempPass,
          robotProof: await harness.solveRobot('login', {
            ip: '198.51.100.11',
            userAgent: 'DeviceA-Chrome/130',
          }),
        },
      }
    );
    assert.equal(login1.status, 200);
    assert.equal(login1.data.authStage, 'ONBOARDING');
    assert.deepEqual(login1.data.pendingSteps, {
      mustChangePassword: true,
      mustSetupTotp: true,
    });

    const changePassRes = await harness.call(
      changePasswordPost,
      'https://app.buffetech.com.br/api/auth/change-password',
      {
        token: String(login1.data.token),
        body: { newPassword: personalPass },
      }
    );
    assert.equal(changePassRes.status, 200);
    assert.equal(changePassRes.data.authStage, 'ONBOARDING');
    assert.deepEqual(changePassRes.data.pendingSteps, {
      mustChangePassword: false,
      mustSetupTotp: true,
    });

    const setupRes = await harness.call(
      totpSetupPost,
      'https://app.buffetech.com.br/api/auth/totp-setup',
      {
        token: String(changePassRes.data.token),
        body: {},
      }
    );
    assert.equal(setupRes.status, 200);
    const originalSecret = String(setupRes.data.manualSecret);

    const stepNow = Math.floor(Date.now() / 1000 / 30);
    const code1 = await generateTotpAtStep(originalSecret, stepNow - 1);
    const activateRes = await harness.call(
      totpActivatePost,
      'https://app.buffetech.com.br/api/auth/totp-activate',
      {
        token: String(changePassRes.data.token),
        body: { code: code1 },
      }
    );
    assert.equal(activateRes.status, 200);
    assert.equal(activateRes.data.authStage, 'AUTHENTICATED');
    const fullJwtDeviceA = String(activateRes.data.token);
    const initialRecoveryCodes = activateRes.data.recoveryCodes as string[];
    assert.equal(initialRecoveryCodes.length, 10);

    // Verify atomic D1 persistence: encrypted secret, totp_enabled=1, totp_activated_at, totp_pending_enc=NULL, 10 hashed recovery codes
    const dbAfterActivate = await harness.db
      .prepare(
        `SELECT totp_secret_enc, totp_pending_enc, totp_enabled, totp_activated_at
         FROM users WHERE id = ?`
      )
      .bind(clientId)
      .first<{
        totp_secret_enc: string | null;
        totp_pending_enc: string | null;
        totp_enabled: number;
        totp_activated_at: string | null;
      }>();
    assert.ok(dbAfterActivate);
    assert.equal(Number(dbAfterActivate.totp_enabled), 1);
    assert.ok(
      typeof dbAfterActivate.totp_secret_enc === 'string' &&
        dbAfterActivate.totp_secret_enc.length > 20 &&
        !dbAfterActivate.totp_secret_enc.includes(originalSecret)
    );
    assert.equal(dbAfterActivate.totp_pending_enc, null);
    assert.ok(
      typeof dbAfterActivate.totp_activated_at === 'string' &&
        Number.isFinite(Date.parse(dbAfterActivate.totp_activated_at))
    );
    const rcCount = await harness.db
      .prepare(`SELECT COUNT(*) AS cnt FROM recovery_codes WHERE user_id = ?`)
      .bind(clientId)
      .first<{ cnt: number }>();
    assert.equal(Number(rcCount?.cnt ?? 0), 10);

    // 2. Login on ANOTHER device / incognito / cleared browser / alternate Pages domain -> ALWAYS TOTP_CHALLENGE, NEVER ONBOARDING/QR
    const loginDeviceB = await harness.call(
      loginPost,
      'https://buffetech.pages.dev/api/auth/login',
      {
        ip: '203.0.113.88',
        userAgent: 'DeviceB-Incognito-Safari/18',
        body: {
          email: 'camila@buffetseguro.com.br',
          password: personalPass,
          robotProof: await harness.solveRobot('login', {
            ip: '203.0.113.88',
            userAgent: 'DeviceB-Incognito-Safari/18',
          }),
        },
      }
    );
    assert.equal(loginDeviceB.status, 200);
    assert.equal(loginDeviceB.data.authStage, 'TOTP_CHALLENGE');
    assert.equal('pendingSteps' in loginDeviceB.data, false);
    assert.equal('otpauthUri' in loginDeviceB.data, false);
    const challengeTokenDeviceB = String(loginDeviceB.data.token);

    // 3. Attacker with valid login+password (holding totp_challenge OR full token) calls /api/auth/totp-setup & /api/auth/totp-activate directly -> HTTP 403, ZERO secret generated/overwritten
    const directSetupFromChallenge = await harness.call(
      totpSetupPost,
      'https://app.buffetech.com.br/api/auth/totp-setup',
      {
        token: challengeTokenDeviceB,
        body: {},
      }
    );
    assert.equal(directSetupFromChallenge.status, 403);
    assert.equal(directSetupFromChallenge.data.code, 'TOTP_ALREADY_ENABLED');
    assert.equal('manualSecret' in directSetupFromChallenge.data, false);
    assert.equal('otpauthUri' in directSetupFromChallenge.data, false);

    const directSetupFromFull = await harness.call(
      totpSetupPost,
      'https://app.buffetech.com.br/api/auth/totp-setup',
      {
        token: fullJwtDeviceA,
        body: {},
      }
    );
    assert.equal(directSetupFromFull.status, 403);
    assert.equal(directSetupFromFull.data.code, 'TOTP_ALREADY_ENABLED');

    const directActivateFromChallenge = await harness.call(
      totpActivatePost,
      'https://app.buffetech.com.br/api/auth/totp-activate',
      {
        token: challengeTokenDeviceB,
        body: { code: '123456' },
      }
    );
    assert.equal(directActivateFromChallenge.status, 403);
    assert.equal(directActivateFromChallenge.data.code, 'TOTP_ALREADY_ENABLED');

    // Confirm D1 secret & pending state were NOT touched at all
    const dbAfterAttacks = await harness.db
      .prepare(`SELECT totp_secret_enc, totp_pending_enc, totp_enabled FROM users WHERE id = ?`)
      .bind(clientId)
      .first<{
        totp_secret_enc: string | null;
        totp_pending_enc: string | null;
        totp_enabled: number;
      }>();
    assert.equal(dbAfterAttacks?.totp_secret_enc, dbAfterActivate.totp_secret_enc);
    assert.equal(dbAfterAttacks?.totp_pending_enc, null);
    assert.equal(Number(dbAfterAttacks?.totp_enabled), 1);

    // Verify audit logs recorded every blocked attempt (who, when, role, ZERO secret leakage)
    const deniedAuditLogs = await harness.db
      .prepare(
        `SELECT actor_email, actor_role, action, detail, created_at
         FROM admin_audit_logs
         WHERE action = 'TOTP_SETUP_DENIED_ALREADY_ENABLED' AND actor_email = ?`
      )
      .bind('camila@buffetseguro.com.br')
      .all<{
        actor_email: string;
        actor_role: string;
        action: string;
        detail: string;
        created_at: string;
      }>();
    assert.equal(deniedAuditLogs.results.length, 3);
    for (const entry of deniedAuditLogs.results) {
      assert.equal(entry.actor_role, 'client');
      assert.ok(entry.created_at.length > 0);
      assert.equal(entry.detail.includes(originalSecret), false);
      assert.equal(entry.detail.includes(dbAfterActivate.totp_secret_enc || 'x'), false);
    }

    // 4. Original owner's Google Authenticator code STILL works cleanly on Device B challenge
    const validCode2 = await generateTotpAtStep(originalSecret, stepNow);
    const verifyDeviceB = await harness.call(
      totpVerifyPost,
      'https://buffetech.pages.dev/api/auth/totp-verify',
      {
        token: challengeTokenDeviceB,
        body: { code: validCode2 },
      }
    );
    assert.equal(verifyDeviceB.status, 200);
    assert.equal(verifyDeviceB.data.authStage, 'AUTHENTICATED');
  } finally {
    harness.restore();
  }
});

test('2FA Settings-only rotation: requires full session + current password + current TOTP or recovery code + reinforced confirmation, revokes other sessions and replaces recovery codes', async () => {
  const harness = createTestHarness();
  try {
    const founderAuth = await activateAdminWithTotp(
      harness,
      'willian.correia@buffetech.com.br',
      'TestFounderInit#2026!'
    );

    const createRes = await harness.call(
      adminUsersPost,
      'https://app.buffetech.com.br/api/admin/users',
      {
        token: founderAuth.token,
        body: {
          name: 'Marcos Rotacao',
          email: 'marcos@buffetrotacao.com.br',
          companyName: 'Buffet Rotacao',
        },
      }
    );
    assert.equal(createRes.status, 201);
    const userId = String((createRes.data.user as { id: string }).id);
    const tempPass = String(createRes.data.provisionalPassword);
    const userPass = 'JardimSeguro#2026!';

    // Complete first access
    const l1 = await harness.call(loginPost, 'https://app.buffetech.com.br/api/auth/login', {
      body: {
        email: 'marcos@buffetrotacao.com.br',
        password: tempPass,
        robotProof: await harness.solveRobot('login'),
      },
    });
    const cp = await harness.call(
      changePasswordPost,
      'https://app.buffetech.com.br/api/auth/change-password',
      { token: String(l1.data.token), body: { newPassword: userPass } }
    );
    const s1 = await harness.call(
      totpSetupPost,
      'https://app.buffetech.com.br/api/auth/totp-setup',
      { token: String(cp.data.token), body: {} }
    );
    const secret1 = String(s1.data.manualSecret);
    const stepNow = Math.floor(Date.now() / 1000 / 30);
    const a1 = await harness.call(
      totpActivatePost,
      'https://app.buffetech.com.br/api/auth/totp-activate',
      {
        token: String(cp.data.token),
        body: { code: await generateTotpAtStep(secret1, stepNow - 1) },
      }
    );
    assert.equal(a1.status, 200);
    const sessionA = String(a1.data.token);
    const oldRecoveryCodes = a1.data.recoveryCodes as string[];

    // Open a 2nd session on another device (session B)
    const l2 = await harness.call(loginPost, 'https://app.buffetech.com.br/api/auth/login', {
      ip: '198.51.100.77',
      body: {
        email: 'marcos@buffetrotacao.com.br',
        password: userPass,
        robotProof: await harness.solveRobot('login', { ip: '198.51.100.77' }),
      },
    });
    assert.equal(l2.data.authStage, 'TOTP_CHALLENGE');
    const challengeToken = String(l2.data.token);

    // Rotation endpoint MUST reject non-full scope (`totp_challenge`)
    const rotateWithChallenge = await harness.call(
      totpRotateStartPost,
      'https://app.buffetech.com.br/api/auth/totp-rotate-start',
      {
        token: challengeToken,
        body: {
          currentPassword: userPass,
          currentTotpCode: await generateTotpAtStep(secret1, stepNow),
          confirmed: true,
        },
      }
    );
    assert.equal(rotateWithChallenge.status, 403);

    // Complete session B via TOTP
    const v2 = await harness.call(
      totpVerifyPost,
      'https://app.buffetech.com.br/api/auth/totp-verify',
      {
        token: challengeToken,
        body: { code: await generateTotpAtStep(secret1, stepNow) },
      }
    );
    assert.equal(v2.status, 200);
    const sessionB = String(v2.data.token);

    const beforeRotateRow = await harness.db
      .prepare(`SELECT totp_secret_enc, totp_pending_enc FROM users WHERE id = ?`)
      .bind(userId)
      .first<{ totp_secret_enc: string; totp_pending_enc: string | null }>();

    // Missing reinforced confirmation -> 400
    const noConfirm = await harness.call(
      totpRotateStartPost,
      'https://app.buffetech.com.br/api/auth/totp-rotate-start',
      {
        token: sessionA,
        body: {
          currentPassword: userPass,
          currentTotpCode: await generateTotpAtStep(secret1, stepNow + 1),
          confirmed: false,
        },
      }
    );
    assert.equal(noConfirm.status, 400);

    // Wrong current password -> 401
    const wrongPass = await harness.call(
      totpRotateStartPost,
      'https://app.buffetech.com.br/api/auth/totp-rotate-start',
      {
        token: sessionA,
        body: {
          currentPassword: 'WrongPassword#2026!',
          currentTotpCode: await generateTotpAtStep(secret1, stepNow + 1),
          confirmed: true,
        },
      }
    );
    assert.equal(wrongPass.status, 401);

    // Wrong current TOTP -> 401
    const wrongTotp = await harness.call(
      totpRotateStartPost,
      'https://app.buffetech.com.br/api/auth/totp-rotate-start',
      {
        token: sessionA,
        body: {
          currentPassword: userPass,
          currentTotpCode: '000000',
          confirmed: true,
        },
      }
    );
    assert.equal(wrongTotp.status, 401);

    // Confirm secret and pending secret were untouched after failed attempts
    const afterFailedRow = await harness.db
      .prepare(`SELECT totp_secret_enc, totp_pending_enc FROM users WHERE id = ?`)
      .bind(userId)
      .first<{ totp_secret_enc: string; totp_pending_enc: string | null }>();
    assert.equal(afterFailedRow?.totp_secret_enc, beforeRotateRow?.totp_secret_enc);
    assert.equal(afterFailedRow?.totp_pending_enc, null);

    // Valid rotation #1 using currentPassword + currentTotpCode + confirmed: true
    const rotStart1 = await harness.call(
      totpRotateStartPost,
      'https://app.buffetech.com.br/api/auth/totp-rotate-start',
      {
        token: sessionA,
        body: {
          currentPassword: userPass,
          currentTotpCode: await generateTotpAtStep(secret1, stepNow + 1),
          confirmed: true,
        },
      }
    );
    assert.equal(rotStart1.status, 200);
    const rotationToken1 = String(rotStart1.data.rotationToken);
    const secret2 = String(rotStart1.data.manualSecret);
    assert.notEqual(secret2, secret1);

    // Confirm rotation with 6-digit code from NEW Authenticator
    const confirmStep = Math.floor(Date.now() / 1000 / 30);
    const rotConfirm1 = await harness.call(
      totpRotateConfirmPost,
      'https://app.buffetech.com.br/api/auth/totp-rotate-confirm',
      {
        token: sessionA,
        body: {
          rotationToken: rotationToken1,
          code: await generateTotpAtStep(secret2, confirmStep),
        },
      }
    );
    assert.equal(rotConfirm1.status, 200);
    assert.equal(rotConfirm1.data.authStage, 'AUTHENTICATED');
    const rotatedSessionA = String(rotConfirm1.data.token);
    const newRecoveryCodes = rotConfirm1.data.recoveryCodes as string[];
    assert.equal(newRecoveryCodes.length, 10);

    // Other device session B MUST immediately be revoked (401 SESSION_REVOKED)
    const staleSessionB = await harness.call(
      loginGet,
      'https://app.buffetech.com.br/api/auth/login',
      { method: 'GET', token: sessionB }
    );
    assert.equal(staleSessionB.status, 401);
    assert.equal(staleSessionB.data.code, 'SESSION_REVOKED');

    // Old recovery code MUST fail on login now, while NEW recovery code or NEW Authenticator works
    const l3 = await harness.call(loginPost, 'https://app.buffetech.com.br/api/auth/login', {
      ip: '198.51.100.88',
      body: {
        email: 'marcos@buffetrotacao.com.br',
        password: userPass,
        robotProof: await harness.solveRobot('login', { ip: '198.51.100.88' }),
      },
    });
    assert.equal(l3.data.authStage, 'TOTP_CHALLENGE');

    const oldRcAttempt = await harness.call(
      totpVerifyPost,
      'https://app.buffetech.com.br/api/auth/totp-verify',
      {
        token: String(l3.data.token),
        body: { recoveryCode: oldRecoveryCodes[0] },
      }
    );
    assert.equal(oldRcAttempt.status, 401);

    const newTotpAttempt = await harness.call(
      totpVerifyPost,
      'https://app.buffetech.com.br/api/auth/totp-verify',
      {
        token: String(l3.data.token),
        body: { code: await generateTotpAtStep(secret2, confirmStep + 1) },
      }
    );
    assert.equal(newTotpAttempt.status, 200);

    // Valid rotation #2 using currentPassword + single-use currentRecoveryCode + confirmed: true
    const rotStart2 = await harness.call(
      totpRotateStartPost,
      'https://app.buffetech.com.br/api/auth/totp-rotate-start',
      {
        token: rotatedSessionA,
        body: {
          currentPassword: userPass,
          currentRecoveryCode: newRecoveryCodes[0],
          confirmed: true,
        },
      }
    );
    assert.equal(rotStart2.status, 200);
    const secret3 = String(rotStart2.data.manualSecret);
    const rotConfirm2 = await harness.call(
      totpRotateConfirmPost,
      'https://app.buffetech.com.br/api/auth/totp-rotate-confirm',
      {
        token: rotatedSessionA,
        body: {
          rotationToken: String(rotStart2.data.rotationToken),
          code: await generateTotpAtStep(secret3, Math.floor(Date.now() / 1000 / 30)),
        },
      }
    );
    assert.equal(rotConfirm2.status, 200);

    // Verify audit logs recorded both TOTP_RECONFIGURED events
    const reconfigLogs = await harness.db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM admin_audit_logs WHERE action = 'TOTP_RECONFIGURED' AND actor_email = ?`
      )
      .bind('marcos@buffetrotacao.com.br')
      .first<{ cnt: number }>();
    assert.equal(Number(reconfigLogs?.cnt ?? 0), 2);
  } finally {
    harness.restore();
  }
});

test('Admin 2FA reset forces full new first access for regular users and blocks master_admin from altering Founder 2FA (HTTP 403)', async () => {
  const harness = createTestHarness();
  try {
    const founderAuth = await activateAdminWithTotp(
      harness,
      'willian.correia@buffetech.com.br',
      'TestFounderInit#2026!'
    );
    const masterAuth = await activateAdminWithTotp(
      harness,
      'adm.mestre@buffetech.com.br',
      'TestMasterInit#2026!'
    );

    const founderRowBefore = await harness.db
      .prepare(`SELECT id, totp_secret_enc, totp_enabled FROM users WHERE email = ?`)
      .bind('willian.correia@buffetech.com.br')
      .first<{ id: string; totp_secret_enc: string; totp_enabled: number }>();
    assert.ok(founderRowBefore);

    // master_admin trying to reset Founder's 2FA via /api/admin/users OR /api/admin/sovereignty -> HTTP 403
    const usersForbidden = await harness.call(
      adminUsersPatch,
      'https://app.buffetech.com.br/api/admin/users',
      {
        method: 'PATCH',
        token: masterAuth.token,
        body: { userId: founderRowBefore.id, securityAction: 'RESET_2FA' },
      }
    );
    assert.equal(usersForbidden.status, 403);
    assert.equal(usersForbidden.data.code, 'FOUNDER_IMMUTABLE');

    const sovForbidden = await harness.call(
      sovereigntyPost,
      'https://app.buffetech.com.br/api/admin/sovereignty',
      {
        token: masterAuth.token,
        body: { action: 'RESET_2FA', targetUserId: founderRowBefore.id },
      }
    );
    assert.equal(sovForbidden.status, 403);

    const founderRowAfter = await harness.db
      .prepare(`SELECT totp_secret_enc, totp_enabled FROM users WHERE id = ?`)
      .bind(founderRowBefore.id)
      .first<{ totp_secret_enc: string; totp_enabled: number }>();
    assert.equal(founderRowAfter?.totp_secret_enc, founderRowBefore.totp_secret_enc);
    assert.equal(Number(founderRowAfter?.totp_enabled), 1);

    // Regenerating temp password on an already-2FA-enabled user MUST NOT skip 2FA after password change
    const clientCreate = await harness.call(
      adminUsersPost,
      'https://app.buffetech.com.br/api/admin/users',
      {
        token: founderAuth.token,
        body: {
          name: 'Renata Buffet',
          email: 'renata@buffetrenata.com.br',
          companyName: 'Buffet Renata',
        },
      }
    );
    const clientId = String((clientCreate.data.user as { id: string }).id);
    const initTempPass = String(clientCreate.data.provisionalPassword);

    // Complete first access for Renata
    const rLogin1 = await harness.call(loginPost, 'https://app.buffetech.com.br/api/auth/login', {
      body: {
        email: 'renata@buffetrenata.com.br',
        password: initTempPass,
        robotProof: await harness.solveRobot('login'),
      },
    });
    const rPass1 = await harness.call(
      changePasswordPost,
      'https://app.buffetech.com.br/api/auth/change-password',
      { token: String(rLogin1.data.token), body: { newPassword: 'PalacioPrimeira#2026!' } }
    );
    const rSetup1 = await harness.call(
      totpSetupPost,
      'https://app.buffetech.com.br/api/auth/totp-setup',
      { token: String(rPass1.data.token), body: {} }
    );
    const rSecret1 = String(rSetup1.data.manualSecret);
    const stepNow = Math.floor(Date.now() / 1000 / 30);
    const rAct1 = await harness.call(
      totpActivatePost,
      'https://app.buffetech.com.br/api/auth/totp-activate',
      {
        token: String(rPass1.data.token),
        body: { code: await generateTotpAtStep(rSecret1, stepNow - 1) },
      }
    );
    assert.equal(rAct1.status, 200);

    // Admin regenerates ONLY temp password (2FA stays active) -> change-password must emit TOTP_CHALLENGE, never full session!
    const regenPass = await harness.call(
      adminUsersPatch,
      'https://app.buffetech.com.br/api/admin/users',
      {
        method: 'PATCH',
        token: masterAuth.token,
        body: { userId: clientId, securityAction: 'REGENERATE_TEMP_PASSWORD' },
      }
    );
    assert.equal(regenPass.status, 200);
    const rLoginRegen = await harness.call(
      loginPost,
      'https://app.buffetech.com.br/api/auth/login',
      {
        body: {
          email: 'renata@buffetrenata.com.br',
          password: String(regenPass.data.provisionalPassword),
          robotProof: await harness.solveRobot('login'),
        },
      }
    );
    assert.equal(rLoginRegen.status, 200);
    assert.equal(rLoginRegen.data.authStage, 'ONBOARDING');
    assert.deepEqual(rLoginRegen.data.pendingSteps, {
      mustChangePassword: true,
      mustSetupTotp: false,
    });

    const rChangeAfterRegen = await harness.call(
      changePasswordPost,
      'https://app.buffetech.com.br/api/auth/change-password',
      {
        token: String(rLoginRegen.data.token),
        body: { newPassword: 'PalacioSegunda#2026!' },
      }
    );
    assert.equal(rChangeAfterRegen.status, 200);
    assert.equal(rChangeAfterRegen.data.authStage, 'TOTP_CHALLENGE');

    // Now Founder runs RESET_2FA on Renata via /api/admin/sovereignty -> full new first access required
    const sovReset = await harness.call(
      sovereigntyPost,
      'https://app.buffetech.com.br/api/admin/sovereignty',
      {
        token: founderAuth.token,
        body: { action: 'RESET_2FA', targetUserId: clientId },
      }
    );
    assert.equal(sovReset.status, 200);
    const newTempPass = String(sovReset.data.provisionalPassword || '');
    assert.ok(newTempPass.length >= 12);

    const rFullResetLogin = await harness.call(
      loginPost,
      'https://app.buffetech.com.br/api/auth/login',
      {
        body: {
          email: 'renata@buffetrenata.com.br',
          password: newTempPass,
          robotProof: await harness.solveRobot('login'),
        },
      }
    );
    assert.equal(rFullResetLogin.status, 200);
    assert.equal(rFullResetLogin.data.authStage, 'ONBOARDING');
    assert.deepEqual(rFullResetLogin.data.pendingSteps, {
      mustChangePassword: true,
      mustSetupTotp: true,
    });
  } finally {
    harness.restore();
  }
});

test('19. Published login flow via _middleware.ts: exact frontend paths succeed without 405/404, cross-device 2FA works, and tampered/reused/expired proofs reject before password check', async () => {
  const harness = createTestHarness();
  try {
    await bootstrapDatabase(harness.db, harness.env);
    const publishedHost = 'app.buffetech.com.br';
    const baseUrl = resolveRuntimeApiBaseUrl({ viteEnvBaseUrl: '', hostname: publishedHost });
    assert.equal(baseUrl, '/api');

    const robotChallengePath = buildApiEndpointUrl('/auth/robot-challenge', baseUrl);
    const loginPath = buildApiEndpointUrl('/auth/login', baseUrl);
    const totpVerifyPath = buildApiEndpointUrl('/auth/totp-verify', baseUrl);
    assert.equal(robotChallengePath, '/api/auth/robot-challenge');
    assert.equal(loginPath, '/api/auth/login');
    assert.equal(totpVerifyPath, '/api/auth/totp-verify');

    const callThroughMiddleware = async (
      handler: PagesFunction<Env>,
      relPath: string,
      opts: { method?: string; token?: string; body?: unknown; origin?: string } = {}
    ) => {
      const headers = new Headers({
        'CF-Connecting-IP': '198.51.100.42',
        'User-Agent': 'BuffeTech-Prod-Browser/1.0',
        Origin: opts.origin ?? `https://${publishedHost}`,
      });
      if (opts.body !== undefined) {
        headers.set('Content-Type', 'application/json');
      }
      if (opts.token) {
        headers.set('Authorization', `Bearer ${opts.token}`);
      }
      const req = new Request(`https://${publishedHost}${relPath}`, {
        method: opts.method ?? 'POST',
        headers,
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      });

      const res = await apiMiddlewareOnRequest({
        request: req,
        env: harness.env,
        params: {},
        waitUntil: () => {},
        next: async () =>
          handler({
            request: req,
            env: harness.env,
            params: {},
            waitUntil: () => {},
            next: () => Promise.resolve(new Response(null, { status: 404 })),
          }),
      });
      const text = await res.text();
      let data: Record<string, unknown> = {};
      try {
        data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
      } catch {
        data = { raw: text };
      }
      return { status: res.status, headers: res.headers, data };
    };

    // Setup founder account once (first access: change password + activate Google Authenticator)
    const founderSetup = await activateAdminWithTotp(
      harness,
      'willian.correia@buffetech.com.br',
      'TestFounderInit#2026!'
    );
    const founderPassword = 'TestFounderInit#2026!Updated99';

    // Fresh device / incognito login through _middleware.ts using exact frontend paths
    const chRes = await callThroughMiddleware(robotChallengePost, robotChallengePath, {
      method: 'POST',
      body: { action: 'login', email: 'willian.correia@buffetech.com.br' },
    });
    assert.equal(chRes.status, 200);
    assert.equal(chRes.headers.get('Content-Type')?.includes('application/json'), true);
    const challenge = chRes.data as unknown as RobotChallengeEnvelope;
    assert.ok(challenge?.challengeId && challenge?.nonce && challenge?.signature);

    const counter = await solvePowMainThreadAsync(
      challenge.challengeId,
      challenge.nonce,
      challenge.difficulty
    );
    const validProof: RobotProofSubmission = {
      challengeId: challenge.challengeId,
      nonce: challenge.nonce,
      expiresAt: challenge.expiresAt,
      difficulty: challenge.difficulty,
      signature: challenge.signature,
      counter,
      elapsedMs: 1200,
      honeypot: '',
    };

    const loginRes = await callThroughMiddleware(loginPost, loginPath, {
      method: 'POST',
      body: {
        email: 'willian.correia@buffetech.com.br',
        password: founderPassword,
        robotProof: validProof,
      },
    });
    assert.equal(loginRes.status, 200);
    assert.equal(loginRes.data.authStage, 'TOTP_CHALLENGE');
    const challengeToken = String(loginRes.data.token || '');
    assert.ok(challengeToken.length > 20);

    // Complete 6-digit TOTP verification through _middleware.ts (stepNow + 1 avoids anti-replay on activation step)
    const stepNow = Math.floor(Date.now() / 1000 / 30);
    const totpCode = await generateTotpAtStep(founderSetup.totpSecret, stepNow + 1);
    const verifyRes = await callThroughMiddleware(totpVerifyPost, totpVerifyPath, {
      method: 'POST',
      token: challengeToken,
      body: { code: totpCode },
    });
    assert.equal(verifyRes.status, 200);
    assert.equal(verifyRes.data.authStage, 'AUTHENTICATED');
    assert.ok(String(verifyRes.data.token || '').length > 20);

    // Verify failed_login_attempts starts at 0 before invalid anti-bot submissions
    const beforeAttempts = await harness.db
      .prepare('SELECT failed_login_attempts FROM users WHERE email = ?')
      .bind('willian.correia@buffetech.com.br')
      .first<{ failed_login_attempts: number }>();
    assert.equal(beforeAttempts?.failed_login_attempts, 0);

    // 1) Reused anti-bot proof must be rejected BEFORE password check (wrong password must NOT count as failed login)
    const reusedRes = await callThroughMiddleware(loginPost, loginPath, {
      method: 'POST',
      body: {
        email: 'willian.correia@buffetech.com.br',
        password: 'WrongPasswordIgnored#1',
        robotProof: validProof,
      },
    });
    assert.equal(reusedRes.status, 403);
    assert.equal(reusedRes.data.code, 'ROBOT_CHALLENGE_REUSED');

    // 2) Tampered anti-bot proof (altered signature) rejected BEFORE password check
    const ch2Res = await callThroughMiddleware(robotChallengePost, robotChallengePath, {
      method: 'POST',
      body: { action: 'login', email: 'willian.correia@buffetech.com.br' },
    });
    assert.equal(ch2Res.status, 200);
    const ch2 = ch2Res.data as unknown as RobotChallengeEnvelope;
    const counter2 = await solvePowMainThreadAsync(ch2.challengeId, ch2.nonce, ch2.difficulty);
    const tamperedRes = await callThroughMiddleware(loginPost, loginPath, {
      method: 'POST',
      body: {
        email: 'willian.correia@buffetech.com.br',
        password: 'WrongPasswordIgnored#2',
        robotProof: {
          challengeId: ch2.challengeId,
          nonce: ch2.nonce,
          expiresAt: ch2.expiresAt,
          difficulty: ch2.difficulty,
          signature: `${ch2.signature.slice(0, -4)}AAAA`,
          counter: counter2,
          elapsedMs: 1200,
          honeypot: '',
        },
      },
    });
    assert.equal(tamperedRes.status, 403);
    assert.equal(tamperedRes.data.code, 'ROBOT_CHALLENGE_INVALID');

    // 3) Expired anti-bot proof (expired in D1 with valid signature) rejected BEFORE password check
    await harness.db
      .prepare('UPDATE robot_challenges SET expires_at = ? WHERE used_at IS NULL')
      .bind(new Date(Date.now() - 60_000).toISOString())
      .run();
    const expiredRes = await callThroughMiddleware(loginPost, loginPath, {
      method: 'POST',
      body: {
        email: 'willian.correia@buffetech.com.br',
        password: 'WrongPasswordIgnored#3',
        robotProof: {
          challengeId: ch2.challengeId,
          nonce: ch2.nonce,
          expiresAt: ch2.expiresAt,
          difficulty: ch2.difficulty,
          signature: ch2.signature,
          counter: counter2,
          elapsedMs: 1200,
          honeypot: '',
        },
      },
    });
    assert.equal(expiredRes.status, 403);
    assert.equal(expiredRes.data.code, 'ROBOT_CHALLENGE_EXPIRED');

    // Confirm none of the 3 anti-bot rejections incremented failed_login_attempts
    const afterAttempts = await harness.db
      .prepare('SELECT failed_login_attempts FROM users WHERE email = ?')
      .bind('willian.correia@buffetech.com.br')
      .first<{ failed_login_attempts: number }>();
    assert.equal(afterAttempts?.failed_login_attempts, 0);

    // Confirm _middleware.ts turns a non-JSON 405 fallthrough into clean structured JSON
    const fallthroughReq = new Request(`https://${publishedHost}/api/auth/robot-challenge`, {
      method: 'POST',
      headers: { Origin: `https://${publishedHost}` },
    });
    const normalized405 = await apiMiddlewareOnRequest({
      request: fallthroughReq,
      env: harness.env,
      params: {},
      waitUntil: () => {},
      next: async () => new Response('Method Not Allowed', { status: 405 }),
    });
    assert.equal(normalized405.status, 405);
    assert.equal(normalized405.headers.get('Content-Type')?.includes('application/json'), true);
    const body405 = (await normalized405.json()) as { code?: string; error?: string };
    assert.equal(body405.code, 'METHOD_NOT_ALLOWED');
    assert.doesNotMatch(String(body405.error || ''), /405|method not allowed|\/api\//i);
  } finally {
    harness.restore();
  }
});

test('20. Automated auth route contract audit: all 12 frontend auth calls match Cloudflare Pages Functions exports, _routes.json covers /api/*, and functions/ has zero file/folder collisions', async () => {
  const repoRoot = process.cwd();

  // 1) Verify public/_routes.json explicitly includes /api/*
  const routesJsonPath = path.join(repoRoot, 'public', '_routes.json');
  assert.equal(fs.existsSync(routesJsonPath), true, 'public/_routes.json must exist');
  const routesConfig = JSON.parse(fs.readFileSync(routesJsonPath, 'utf8')) as {
    version: number;
    include: string[];
    exclude: string[];
  };
  assert.equal(routesConfig.version, 1);
  assert.ok(routesConfig.include.includes('/api/*'), 'public/_routes.json must include "/api/*"');

  // 2) Verify public/_headers prevents stale HTML/SW caching
  const headersPath = path.join(repoRoot, 'public', '_headers');
  assert.equal(fs.existsSync(headersPath), true, 'public/_headers must exist');
  const headersContent = fs.readFileSync(headersPath, 'utf8');
  assert.match(headersContent, /\/index\.html[\s\S]*no-store/);
  assert.match(headersContent, /\/sw\.js[\s\S]*no-store/);
  assert.match(headersContent, /\/api\/\*[\s\S]*no-store/);

  // 3) Verify ZERO file-vs-directory route collisions anywhere in functions/
  const collisions: string[] = [];
  const checkCollisions = (dir: string) => {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    const dirNames = new Set(entries.filter((e) => e.isDirectory()).map((e) => e.name));
    for (const entry of entries) {
      if (entry.isFile() && entry.name.endsWith('.ts')) {
        const stem = entry.name.slice(0, -3);
        if (dirNames.has(stem)) {
          collisions.push(path.relative(repoRoot, path.join(dir, entry.name)));
        }
      } else if (entry.isDirectory() && entry.name !== '_lib') {
        checkCollisions(path.join(dir, entry.name));
      }
    }
  };
  checkCollisions(path.join(repoRoot, 'functions'));
  assert.deepEqual(collisions, [], `Found Cloudflare Pages route collisions: ${collisions.join(', ')}`);

  // 4) Verify every frontend auth endpoint matches a real functions/api/auth/*.ts file & exported HTTP method handler
  const expectedAuthRoutes: Array<{
    frontendPath: string;
    method: 'POST' | 'GET' | 'DELETE' | 'PATCH';
    file: string;
    handlerExport: 'onRequestPost' | 'onRequestGet' | 'onRequestDelete' | 'onRequestPatch';
  }> = [
    { frontendPath: '/auth/robot-challenge', method: 'POST', file: 'functions/api/auth/robot-challenge.ts', handlerExport: 'onRequestPost' },
    { frontendPath: '/auth/login', method: 'POST', file: 'functions/api/auth/login.ts', handlerExport: 'onRequestPost' },
    { frontendPath: '/auth/login', method: 'GET', file: 'functions/api/auth/login.ts', handlerExport: 'onRequestGet' },
    { frontendPath: '/auth/change-password', method: 'POST', file: 'functions/api/auth/change-password.ts', handlerExport: 'onRequestPost' },
    { frontendPath: '/auth/totp-setup', method: 'POST', file: 'functions/api/auth/totp-setup.ts', handlerExport: 'onRequestPost' },
    { frontendPath: '/auth/totp-activate', method: 'POST', file: 'functions/api/auth/totp-activate.ts', handlerExport: 'onRequestPost' },
    { frontendPath: '/auth/totp-verify', method: 'POST', file: 'functions/api/auth/totp-verify.ts', handlerExport: 'onRequestPost' },
    { frontendPath: '/auth/totp-regenerate-recovery', method: 'POST', file: 'functions/api/auth/totp-regenerate-recovery.ts', handlerExport: 'onRequestPost' },
    { frontendPath: '/auth/forgot-password', method: 'POST', file: 'functions/api/auth/forgot-password.ts', handlerExport: 'onRequestPost' },
    { frontendPath: '/auth/reset-password', method: 'POST', file: 'functions/api/auth/reset-password.ts', handlerExport: 'onRequestPost' },
    { frontendPath: '/auth/totp-rotate-start', method: 'POST', file: 'functions/api/auth/totp-rotate-start.ts', handlerExport: 'onRequestPost' },
    { frontendPath: '/auth/totp-rotate-confirm', method: 'POST', file: 'functions/api/auth/totp-rotate-confirm.ts', handlerExport: 'onRequestPost' },
    { frontendPath: '/auth/trusted-devices', method: 'GET', file: 'functions/api/auth/trusted-devices.ts', handlerExport: 'onRequestGet' },
    { frontendPath: '/auth/trusted-devices', method: 'DELETE', file: 'functions/api/auth/trusted-devices.ts', handlerExport: 'onRequestDelete' },
    { frontendPath: '/auth/trusted-devices', method: 'POST', file: 'functions/api/auth/trusted-devices.ts', handlerExport: 'onRequestPost' },
    { frontendPath: '/admin/test-admins', method: 'GET', file: 'functions/api/admin/test-admins.ts', handlerExport: 'onRequestGet' },
    { frontendPath: '/admin/test-admins', method: 'POST', file: 'functions/api/admin/test-admins.ts', handlerExport: 'onRequestPost' },
    { frontendPath: '/admin/test-admins', method: 'PATCH', file: 'functions/api/admin/test-admins.ts', handlerExport: 'onRequestPatch' },
    { frontendPath: '/admin/test-admins', method: 'DELETE', file: 'functions/api/admin/test-admins.ts', handlerExport: 'onRequestDelete' },
    { frontendPath: '/admin/test-data', method: 'GET', file: 'functions/api/admin/test-data.ts', handlerExport: 'onRequestGet' },
    { frontendPath: '/admin/test-data', method: 'POST', file: 'functions/api/admin/test-data.ts', handlerExport: 'onRequestPost' },
    { frontendPath: '/admin/test-data', method: 'DELETE', file: 'functions/api/admin/test-data.ts', handlerExport: 'onRequestDelete' },
  ];

  const baseUrl = resolveRuntimeApiBaseUrl({ viteEnvBaseUrl: '', hostname: 'app.buffetech.com.br' });
  assert.equal(baseUrl, '/api');

  for (const route of expectedAuthRoutes) {
    const builtUrl = buildApiEndpointUrl(route.frontendPath, baseUrl);
    const derivedPagesRoute = `/${route.file.replace(/^functions\//, '').replace(/\.ts$/, '')}`;
    assert.equal(builtUrl, derivedPagesRoute, `URL mismatch for ${route.frontendPath}`);

    const absFile = path.join(repoRoot, route.file);
    assert.equal(fs.existsSync(absFile), true, `Missing backend route file: ${route.file}`);

    const mod = (await import(absFile)) as Record<string, unknown>;
    assert.equal(
      typeof mod[route.handlerExport],
      'function',
      `${route.file} must export function ${route.handlerExport} for ${route.method} ${builtUrl}`
    );
    assert.equal(
      typeof mod.onRequestOptions,
      'function',
      `${route.file} must export function onRequestOptions for CORS preflight`
    );

    // Ensure standard "export async function onRequest..." declarations so Pages build scanner detects every method
    const source = fs.readFileSync(absFile, 'utf8');
    assert.match(
      source,
      new RegExp(`export\\s+async\\s+function\\s+${route.handlerExport}\\b`),
      `${route.file} must declare standard "export async function ${route.handlerExport}"`
    );
    assert.match(
      source,
      /export\s+async\s+function\s+onRequestOptions\b/,
      `${route.file} must declare standard "export async function onRequestOptions"`
    );
  }
});

test('21. Founder D1 bootstrap alignment (incomplete vs completed), uppercase/spaced email normalization, identical generic public errors, and missing-env diagnostics', async () => {
  const harness = createTestHarness();
  try {
    // A. Empty D1 + INITIAL_ADMIN_PASSWORD present -> creates Founder once in incomplete first-access state
    await bootstrapDatabase(harness.db, harness.env);
    const createdRows = await harness.db
      .prepare(
        `SELECT id, email, role, tenant_id, password_hash, must_change_password, totp_enabled
         FROM users WHERE LOWER(TRIM(email)) = ?`
      )
      .bind('willian.correia@buffetech.com.br')
      .all<{
        id: string;
        email: string;
        role: string;
        tenant_id: string;
        password_hash: string;
        must_change_password: number;
        totp_enabled: number;
      }>();
    assert.equal(createdRows.results.length, 1);
    assert.equal(createdRows.results[0].role, 'founder');
    assert.equal(createdRows.results[0].must_change_password, 1);
    assert.equal(createdRows.results[0].totp_enabled, 0);

    // Repeating bootstrap before first access with SAME INITIAL_ADMIN_PASSWORD is strictly idempotent (0 alignment writes/logs)
    resetBootstrapCacheForTests();
    await bootstrapDatabase(harness.db, harness.env);
    const initialAlignLogs = await harness.db
      .prepare(`SELECT COUNT(*) AS cnt FROM admin_audit_logs WHERE action = 'FOUNDER_INITIAL_PASSWORD_ALIGNED'`)
      .first<{ cnt: number }>();
    assert.equal(initialAlignLogs?.cnt, 0);

    // B. Simulate incomplete founder account with stale/misaligned PBKDF2 hash (e.g. old INITIAL_ADMIN_PASSWORD)
    const staleHash = await hashPassword('OldStalePassword#2025!');
    await harness.db
      .prepare(
        `UPDATE users SET password_hash = ?, must_change_password = 1, totp_enabled = 0, email = '  WILLIAN.CORREIA@BuffeTech.com.br  '
         WHERE id = ?`
      )
      .bind(staleHash, createdRows.results[0].id)
      .run();

    // Update current INITIAL_ADMIN_PASSWORD and run bootstrap -> aligns idempotently with audit log (zero secret leak)
    const updatedInitialPassword = 'CurrentProdInitial#2026!';
    harness.env.INITIAL_ADMIN_PASSWORD = updatedInitialPassword;
    resetBootstrapCacheForTests();
    await bootstrapDatabase(harness.db, harness.env);

    const alignLogsAfterSync = await harness.db
      .prepare(
        `SELECT action, detail, target_email FROM admin_audit_logs
         WHERE action = 'FOUNDER_INITIAL_PASSWORD_ALIGNED'`
      )
      .all<{ action: string; detail: string; target_email: string }>();
    assert.equal(alignLogsAfterSync.results.length, 1);
    assert.equal(alignLogsAfterSync.results[0].target_email, 'willian.correia@buffetech.com.br');
    assert.doesNotMatch(alignLogsAfterSync.results[0].detail, /CurrentProdInitial|pbkdf2/i);

    // Running bootstrap again with the same INITIAL_ADMIN_PASSWORD MUST NOT rewrite hash or add a second audit log
    const hashAfterFirstSync = await harness.db
      .prepare(`SELECT email, password_hash FROM users WHERE id = ?`)
      .bind(createdRows.results[0].id)
      .first<{ email: string; password_hash: string }>();
    assert.equal(hashAfterFirstSync?.email, 'willian.correia@buffetech.com.br');

    resetBootstrapCacheForTests();
    await bootstrapDatabase(harness.db, harness.env);
    const hashAfterSecondRun = await harness.db
      .prepare(`SELECT password_hash FROM users WHERE id = ?`)
      .bind(createdRows.results[0].id)
      .first<{ password_hash: string }>();
    assert.equal(hashAfterSecondRun?.password_hash, hashAfterFirstSync?.password_hash);

    const alignLogCountAfterRepeat = await harness.db
      .prepare(`SELECT COUNT(*) AS cnt FROM admin_audit_logs WHERE action = 'FOUNDER_INITIAL_PASSWORD_ALIGNED'`)
      .first<{ cnt: number }>();
    assert.equal(alignLogCountAfterRepeat?.cnt, 1);

    // C. Nonexistent email and wrong password MUST return identical generic public message & HTTP 401
    const unknownEmailRes = await harness.call(
      loginPost,
      'https://metodobel.pages.dev/api/auth/login',
      {
        ip: '198.51.100.70',
        body: {
          email: 'nao.existe@buffetech.com.br',
          password: 'QualquerSenha#2026!',
          robotProof: await harness.solveRobot('login', { ip: '198.51.100.70' }),
        },
      }
    );
    const wrongPassRes = await harness.call(
      loginPost,
      'https://metodobel.pages.dev/api/auth/login',
      {
        ip: '198.51.100.71',
        body: {
          email: '  WILLIAN.CORREIA@BuffeTech.com.br  ',
          password: 'SenhaErrada#2026!',
          robotProof: await harness.solveRobot('login', { ip: '198.51.100.71' }),
        },
      }
    );
    assert.equal(unknownEmailRes.status, 401);
    assert.equal(wrongPassRes.status, 401);
    assert.equal(unknownEmailRes.data.code, 'INVALID_CREDENTIALS');
    assert.equal(wrongPassRes.data.code, 'INVALID_CREDENTIALS');
    assert.equal(unknownEmailRes.data.error, wrongPassRes.data.error);
    assert.equal(unknownEmailRes.data.error, 'E-mail ou senha incorretos.');

    // D. Login with uppercase + surrounding spaces using aligned initial password -> enters restricted ONBOARDING
    const firstLogin = await harness.call(loginPost, 'https://metodobel.pages.dev/api/auth/login', {
      ip: '198.51.100.72',
      body: {
        email: '  WILLIAN.CORREIA@BuffeTech.com.br  ',
        password: updatedInitialPassword,
        robotProof: await harness.solveRobot('login', { ip: '198.51.100.72' }),
      },
    });
    assert.equal(firstLogin.status, 200);
    assert.equal(firstLogin.data.authStage, 'ONBOARDING');
    assert.deepEqual(firstLogin.data.pendingSteps, {
      mustChangePassword: true,
      mustSetupTotp: true,
    });

    // Complete password change + Google Authenticator activation
    const personalPassword = 'FounderPersonalFinal#2026!';
    const chgRes = await harness.call(
      changePasswordPost,
      'https://metodobel.pages.dev/api/auth/change-password',
      { token: String(firstLogin.data.token), body: { newPassword: personalPassword } }
    );
    assert.equal(chgRes.status, 200);
    assert.equal(chgRes.data.authStage, 'ONBOARDING');

    const setupRes = await harness.call(
      totpSetupPost,
      'https://metodobel.pages.dev/api/auth/totp-setup',
      { token: String(chgRes.data.token), body: {} }
    );
    assert.equal(setupRes.status, 200);
    const founderTotpSecret = String(setupRes.data.manualSecret);

    const stepAct = Math.floor(Date.now() / 1000 / 30);
    const actRes = await harness.call(
      totpActivatePost,
      'https://metodobel.pages.dev/api/auth/totp-activate',
      {
        token: String(chgRes.data.token),
        body: { code: await generateTotpAtStep(founderTotpSecret, stepAct) },
      }
    );
    assert.equal(actRes.status, 200);
    assert.equal(actRes.data.authStage, 'AUTHENTICATED');

    const completedSnapshotBefore = await harness.db
      .prepare(
        `SELECT password_hash, must_change_password, totp_enabled, totp_secret_enc
         FROM users WHERE id = ?`
      )
      .bind(createdRows.results[0].id)
      .first();

    // E. After first access is COMPLETED: changing INITIAL_ADMIN_PASSWORD + redeploy MUST be 100% ignored
    harness.env.INITIAL_ADMIN_PASSWORD = 'AttemptedOverrideAfterCompletion#999!';
    resetBootstrapCacheForTests();
    await bootstrapDatabase(harness.db, harness.env);

    const completedSnapshotAfter = await harness.db
      .prepare(
        `SELECT password_hash, must_change_password, totp_enabled, totp_secret_enc
         FROM users WHERE id = ?`
      )
      .bind(createdRows.results[0].id)
      .first();
    assert.deepEqual(completedSnapshotAfter, completedSnapshotBefore);

    // Audit log count must NOT have increased after completion
    const alignLogCountAfterComplete = await harness.db
      .prepare(`SELECT COUNT(*) AS cnt FROM admin_audit_logs WHERE action = 'FOUNDER_INITIAL_PASSWORD_ALIGNED'`)
      .first<{ cnt: number }>();
    assert.equal(alignLogCountAfterComplete?.cnt, 1);

    // Next login on another device / incognito with uppercase+spaces & personal password -> TOTP_CHALLENGE -> 6-digit code
    const secondDeviceLogin = await harness.call(
      loginPost,
      'https://metodobel.pages.dev/api/auth/login',
      {
        ip: '203.0.113.99',
        userAgent: 'OtherDevice-Incognito/1.0',
        body: {
          email: '  Willian.Correia@BUFFETECH.COM.BR ',
          password: personalPassword,
          robotProof: await harness.solveRobot('login', {
            ip: '203.0.113.99',
            userAgent: 'OtherDevice-Incognito/1.0',
          }),
        },
      }
    );
    assert.equal(secondDeviceLogin.status, 200);
    assert.equal(secondDeviceLogin.data.authStage, 'TOTP_CHALLENGE');

    const secondDeviceVerify = await harness.call(
      totpVerifyPost,
      'https://metodobel.pages.dev/api/auth/totp-verify',
      {
        ip: '203.0.113.99',
        token: String(secondDeviceLogin.data.token),
        body: { code: await generateTotpAtStep(founderTotpSecret, stepAct + 1) },
      }
    );
    assert.equal(secondDeviceVerify.status, 200);
    assert.equal(secondDeviceVerify.data.authStage, 'AUTHENTICATED');

    // F. Missing INITIAL_ADMIN_PASSWORD on empty D1: does NOT invent any password and reports pending in diagnostics
    const emptyHarness = createTestHarness();
    try {
      delete emptyHarness.env.INITIAL_ADMIN_PASSWORD;
      delete emptyHarness.env.INITIAL_MASTER_ADMIN_PASSWORD;
      await bootstrapDatabase(emptyHarness.db, emptyHarness.env);

      const founderCount = await emptyHarness.db
        .prepare(`SELECT COUNT(*) AS cnt FROM users WHERE LOWER(TRIM(email)) = ?`)
        .bind('willian.correia@buffetech.com.br')
        .first<{ cnt: number }>();
      assert.equal(founderCount?.cnt, 0);

      const diag = await buildAdminConfigDiagnostics(emptyHarness.db, emptyHarness.env);
      const founderVarDiag = diag.initialPasswordVars.find(
        (v) => v.key === 'INITIAL_ADMIN_PASSWORD'
      );
      assert.equal(founderVarDiag?.accountExists, false);
      assert.equal(founderVarDiag?.varPresent, false);
      assert.equal(founderVarDiag?.needsSetupToCreateAccount, true);
    } finally {
      emptyHarness.restore();
    }
  } finally {
    harness.restore();
  }
});

class TestCookieJar {
  private cookies = new Map<string, string>();

  applySetCookies(headers: string[]) {
    for (const raw of headers) {
      const [firstPart, ...attrs] = raw.split(';').map((s) => s.trim());
      const eq = firstPart.indexOf('=');
      if (eq <= 0) continue;
      const name = firstPart.slice(0, eq).trim();
      const val = firstPart.slice(eq + 1).trim();
      const maxAgeAttr = attrs.find((a) => a.toLowerCase().startsWith('max-age='));
      const maxAge = maxAgeAttr ? Number(maxAgeAttr.split('=')[1]) : undefined;
      if (val === '' || (maxAge !== undefined && maxAge <= 0)) {
        this.cookies.delete(name);
      } else {
        this.cookies.set(name, val);
      }
    }
  }

  header(): string {
    return Array.from(this.cookies.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
  }

  names(): string[] {
    return Array.from(this.cookies.keys());
  }

  get(name: string): string | undefined {
    return this.cookies.get(name);
  }

  set(name: string, value: string) {
    this.cookies.set(name, value);
  }
}

async function freshTotpForTest(
  db: D1Database,
  email: string,
  secret: string
): Promise<string> {
  await db
    .prepare(`UPDATE users SET totp_last_step = NULL WHERE LOWER(email) = ?`)
    .bind(email.toLowerCase())
    .run();
  return generateTotpAtStep(secret, Math.floor(Date.now() / 1000 / 30));
}

test('22. Trusted devices (none / 30_days / permanent), separate browsers, multi-account cookie isolation, tampered/expired silent fallback, recovery code rejection, and self-service revocation', async () => {
  // 1) Verify exact pt-BR UI copy & default 30_days in frontend source files
  const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  const totpChallengeSrc = fs.readFileSync(
    path.join(repoRoot, 'src/pages/auth/TotpChallengePage.tsx'),
    'utf8'
  );
  assert.match(totpChallengeSrc, /DEFAULT_TRUST_MODE:\s*TrustedDeviceTrustMode\s*=\s*'30_days'/);
  assert.match(totpChallengeSrc, /Confiança neste dispositivo/);
  assert.match(totpChallengeSrc, /Não confiar neste dispositivo/);
  assert.match(totpChallengeSrc, /\(Pedir o código a cada acesso\)/);
  assert.match(totpChallengeSrc, /Confiar neste dispositivo: por 30 dias/);
  assert.match(totpChallengeSrc, /Confiar neste dispositivo: permanentemente/);

  const settingsSrc = fs.readFileSync(
    path.join(repoRoot, 'src/pages/core/ConfiguracoesPage.tsx'),
    'utf8'
  );
  assert.match(settingsSrc, /Dispositivos confiáveis/);
  assert.match(settingsSrc, /Dispositivo atual/);
  assert.match(settingsSrc, /Revogar todos/);

  const headerSrc = fs.readFileSync(
    path.join(repoRoot, 'src/components/layout/Header.tsx'),
    'utf8'
  );
  assert.match(headerSrc, /Conta teste/);

  const harness = createTestHarness();
  try {
    const founder = await activateAdminWithTotp(
      harness,
      'willian.correia@buffetech.com.br',
      'TestFounderInit#2026!'
    );
    const master = await activateAdminWithTotp(
      harness,
      'adm.mestre@buffetech.com.br',
      'TestMasterInit#2026!'
    );
    const founderPass = 'TestFounderInit#2026!Updated99';
    const masterPass = 'TestMasterInit#2026!Updated99';

    // 2) trustMode: 'none' -> does NOT create trusted device; next login still asks 6-digit code
    const browserA = new TestCookieJar();
    const loginNone = await harness.call(loginPost, 'https://app.buffetech.com.br/api/auth/login', {
      body: {
        email: 'willian.correia@buffetech.com.br',
        password: founderPass,
        robotProof: await harness.solveRobot('login'),
      },
    });
    assert.equal(loginNone.status, 200);
    assert.equal(loginNone.data.authStage, 'TOTP_CHALLENGE');

    const verifyNone = await harness.call(
      totpVerifyPost,
      'https://app.buffetech.com.br/api/auth/totp-verify',
      {
        token: String(loginNone.data.token),
        body: {
          code: await freshTotpForTest(harness.db, 'willian.correia@buffetech.com.br', founder.totpSecret),
          trustMode: 'none',
        },
      }
    );
    assert.equal(verifyNone.status, 200);
    assert.equal(verifyNone.data.trustedDeviceCreated, false);
    browserA.applySetCookies(verifyNone.setCookies);
    assert.equal(browserA.names().length, 0);

    const loginAfterNone = await harness.call(
      loginPost,
      'https://app.buffetech.com.br/api/auth/login',
      {
        cookie: browserA.header(),
        body: {
          email: 'willian.correia@buffetech.com.br',
          password: founderPass,
          robotProof: await harness.solveRobot('login'),
        },
      }
    );
    assert.equal(loginAfterNone.status, 200);
    assert.equal(loginAfterNone.data.authStage, 'TOTP_CHALLENGE');

    // 3) trustMode: '30_days' -> sets HttpOnly Secure SameSite=Lax cookie with ZERO PII, skips 6-digit code on next login, enforces D1 expires_at
    const verify30 = await harness.call(
      totpVerifyPost,
      'https://app.buffetech.com.br/api/auth/totp-verify',
      {
        token: String(loginAfterNone.data.token),
        body: {
          code: await freshTotpForTest(harness.db, 'willian.correia@buffetech.com.br', founder.totpSecret),
          trustMode: '30_days',
        },
      }
    );
    assert.equal(verify30.status, 200);
    assert.equal(verify30.data.trustedDeviceCreated, true);
    assert.equal(verify30.data.trustedDeviceMode, '30_days');
    assert.ok(verify30.setCookies.length >= 1);
    const tdCookieHeader30 = verify30.setCookies[0];
    assert.match(tdCookieHeader30, /HttpOnly/i);
    assert.match(tdCookieHeader30, /Secure/i);
    assert.match(tdCookieHeader30, /SameSite=Lax/i);
    assert.match(tdCookieHeader30, /Path=\//i);
    assert.doesNotMatch(tdCookieHeader30, /willian|buffetech|founder/i);
    browserA.applySetCookies(verify30.setCookies);
    assert.equal(browserA.names().length, 1);
    const founderCookieName = browserA.names()[0];
    assert.match(founderCookieName, /^bt_td_[0-9a-f]{16}$/);

    // D1 must store ONLY SHA-256 hash of a >=256-bit CSPRNG token (never raw token) and non-null expires_at (~30 days)
    const rawFounderToken = browserA.get(founderCookieName)!;
    assert.match(rawFounderToken, /^tdk-[A-Za-z0-9_-]{43,}$/);
    const tdRow30 = await harness.db
      .prepare(`SELECT id, token_hash, trust_mode, expires_at FROM trusted_devices WHERE revoked_at IS NULL`)
      .first<{ id: string; token_hash: string; trust_mode: string; expires_at: string | null }>();
    assert.ok(tdRow30);
    assert.notEqual(tdRow30.token_hash, rawFounderToken);
    assert.match(tdRow30.token_hash, /^[0-9a-f]{64}$/);
    assert.equal(tdRow30.trust_mode, '30_days');
    assert.ok(tdRow30.expires_at);
    const diffDays = (Date.parse(tdRow30.expires_at!) - Date.now()) / (24 * 60 * 60 * 1000);
    assert.ok(diffDays > 29 && diffDays <= 30.1);

    // Next login in SAME browser -> bypasses TOTP_CHALLENGE directly into AUTHENTICATED!
    const trustedLogin30 = await harness.call(
      loginPost,
      'https://app.buffetech.com.br/api/auth/login',
      {
        cookie: browserA.header(),
        body: {
          email: 'willian.correia@buffetech.com.br',
          password: founderPass,
          robotProof: await harness.solveRobot('login'),
        },
      }
    );
    assert.equal(trustedLogin30.status, 200);
    assert.equal(trustedLogin30.data.authStage, 'AUTHENTICATED');
    assert.equal(trustedLogin30.data.trustedDeviceUsed, true);

    // 5) Separate browser / incognito (NO cookie) -> still asks 6-digit code
    const incognitoLogin = await harness.call(
      loginPost,
      'https://app.buffetech.com.br/api/auth/login',
      {
        body: {
          email: 'willian.correia@buffetech.com.br',
          password: founderPass,
          robotProof: await harness.solveRobot('login'),
        },
      }
    );
    assert.equal(incognitoLogin.status, 200);
    assert.equal(incognitoLogin.data.authStage, 'TOTP_CHALLENGE');

    // Expire the 30-day device in D1 -> next login silently falls back to TOTP_CHALLENGE and logs TRUSTED_DEVICE_EXPIRED
    await harness.db
      .prepare(`UPDATE trusted_devices SET expires_at = ? WHERE id = ?`)
      .bind(new Date(Date.now() - 60_000).toISOString(), tdRow30.id)
      .run();

    const expiredTdLogin = await harness.call(
      loginPost,
      'https://app.buffetech.com.br/api/auth/login',
      {
        cookie: browserA.header(),
        body: {
          email: 'willian.correia@buffetech.com.br',
          password: founderPass,
          robotProof: await harness.solveRobot('login'),
        },
      }
    );
    assert.equal(expiredTdLogin.status, 200);
    assert.equal(expiredTdLogin.data.authStage, 'TOTP_CHALLENGE');
    const expiredLog = await harness.db
      .prepare(`SELECT COUNT(*) AS cnt FROM admin_audit_logs WHERE action = 'TRUSTED_DEVICE_EXPIRED'`)
      .first<{ cnt: number }>();
    assert.equal(expiredLog?.cnt, 1);

    // 4) trustMode: 'permanent' -> expires_at is NULL in D1 and cookie Max-Age is refreshed on trusted login
    const verifyPerm = await harness.call(
      totpVerifyPost,
      'https://app.buffetech.com.br/api/auth/totp-verify',
      {
        token: String(expiredTdLogin.data.token),
        body: {
          code: await freshTotpForTest(harness.db, 'willian.correia@buffetech.com.br', founder.totpSecret),
          trustMode: 'permanent',
        },
      }
    );
    assert.equal(verifyPerm.status, 200);
    assert.equal(verifyPerm.data.trustedDeviceMode, 'permanent');
    browserA.applySetCookies(verifyPerm.setCookies);

    const tdRowPerm = await harness.db
      .prepare(`SELECT id, trust_mode, expires_at FROM trusted_devices WHERE trust_mode = 'permanent' AND revoked_at IS NULL`)
      .first<{ id: string; trust_mode: string; expires_at: string | null }>();
    assert.ok(tdRowPerm);
    assert.equal(tdRowPerm.expires_at, null);

    const trustedLoginPerm = await harness.call(
      loginPost,
      'https://app.buffetech.com.br/api/auth/login',
      {
        cookie: browserA.header(),
        body: {
          email: 'willian.correia@buffetech.com.br',
          password: founderPass,
          robotProof: await harness.solveRobot('login'),
        },
      }
    );
    assert.equal(trustedLoginPerm.status, 200);
    assert.equal(trustedLoginPerm.data.authStage, 'AUTHENTICATED');
    assert.equal(trustedLoginPerm.data.trustedDeviceUsed, true);
    assert.ok(trustedLoginPerm.setCookies.some((c) => /Max-Age=34560000/i.test(c)));

    // 6) Founder and master_admin in the SAME browser -> independent cookies; revoking master_admin does NOT affect Founder
    const masterLogin = await harness.call(
      loginPost,
      'https://app.buffetech.com.br/api/auth/login',
      {
        cookie: browserA.header(),
        body: {
          email: 'adm.mestre@buffetech.com.br',
          password: masterPass,
          robotProof: await harness.solveRobot('login'),
        },
      }
    );
    assert.equal(masterLogin.status, 200);
    assert.equal(masterLogin.data.authStage, 'TOTP_CHALLENGE');

    const masterVerify = await harness.call(
      totpVerifyPost,
      'https://app.buffetech.com.br/api/auth/totp-verify',
      {
        token: String(masterLogin.data.token),
        body: {
          code: await freshTotpForTest(harness.db, 'adm.mestre@buffetech.com.br', master.totpSecret),
          trustMode: '30_days',
        },
      }
    );
    assert.equal(masterVerify.status, 200);
    browserA.applySetCookies(masterVerify.setCookies);
    assert.equal(browserA.names().length, 2);

    // Master Admin lists own trusted devices -> sees ONLY their own device (isCurrent: true)
    const masterDevices = await harness.call(
      trustedDevicesGet,
      'https://app.buffetech.com.br/api/auth/trusted-devices',
      {
        method: 'GET',
        token: String(masterVerify.data.token),
        cookie: browserA.header(),
      }
    );
    assert.equal(masterDevices.status, 200);
    const masterDeviceList = masterDevices.data.devices as Array<{ id: string; isCurrent: boolean }>;
    assert.equal(masterDeviceList.length, 1);
    assert.equal(masterDeviceList[0].isCurrent, true);

    // Master Admin revokes own device -> Founder's cookie & trusted login MUST remain unaffected!
    const revokeMaster = await harness.call(
      trustedDevicesDelete,
      'https://app.buffetech.com.br/api/auth/trusted-devices',
      {
        method: 'DELETE',
        token: String(masterVerify.data.token),
        cookie: browserA.header(),
        body: { deviceId: masterDeviceList[0].id },
      }
    );
    assert.equal(revokeMaster.status, 200);
    browserA.applySetCookies(revokeMaster.setCookies);
    assert.equal(browserA.names().length, 1);
    assert.equal(browserA.names()[0], founderCookieName);

    const founderStillTrusted = await harness.call(
      loginPost,
      'https://app.buffetech.com.br/api/auth/login',
      {
        cookie: browserA.header(),
        body: {
          email: 'willian.correia@buffetech.com.br',
          password: founderPass,
          robotProof: await harness.solveRobot('login'),
        },
      }
    );
    assert.equal(founderStillTrusted.status, 200);
    assert.equal(founderStillTrusted.data.authStage, 'AUTHENTICATED');

    // 7) Tampered cookie -> silently falls back to TOTP_CHALLENGE, NEVER counts as failed password!
    const tamperedJar = new TestCookieJar();
    tamperedJar.set(founderCookieName, 'tdk_tampered_invalid_token_value_1234567890');
    const tamperedLogin = await harness.call(
      loginPost,
      'https://app.buffetech.com.br/api/auth/login',
      {
        cookie: tamperedJar.header(),
        body: {
          email: 'willian.correia@buffetech.com.br',
          password: founderPass,
          robotProof: await harness.solveRobot('login'),
        },
      }
    );
    assert.equal(tamperedLogin.status, 200);
    assert.equal(tamperedLogin.data.authStage, 'TOTP_CHALLENGE');
    const founderFailRow = await harness.db
      .prepare(`SELECT failed_login_attempts FROM users WHERE email = ?`)
      .bind('willian.correia@buffetech.com.br')
      .first<{ failed_login_attempts: number }>();
    assert.equal(founderFailRow?.failed_login_attempts, 0);

    // 8) Login with recovery code -> NEVER creates trusted device even when trustMode: 'permanent' is sent, and returns clear pt-BR notice
    const recoveryLogin = await harness.call(
      totpVerifyPost,
      'https://app.buffetech.com.br/api/auth/totp-verify',
      {
        token: String(tamperedLogin.data.token),
        body: {
          recoveryCode: founder.recoveryCodes[0],
          trustMode: 'permanent',
        },
      }
    );
    assert.equal(recoveryLogin.status, 200);
    assert.equal(recoveryLogin.data.usedRecoveryCode, true);
    assert.equal(recoveryLogin.data.trustedDeviceCreated, false);
    assert.equal(
      recoveryLogin.data.trustedDeviceNotice,
      'Por segurança, dispositivo confiável só pode ser criado com o código normal do aplicativo.'
    );
    assert.equal(recoveryLogin.setCookies.length, 0);

    // 9) Founder revokes ALL trusted devices via /api/auth/trusted-devices -> next login asks 6-digit code
    const revokeAllRes = await harness.call(
      trustedDevicesPost,
      'https://app.buffetech.com.br/api/auth/trusted-devices',
      {
        method: 'POST',
        token: String(founderStillTrusted.data.token),
        cookie: browserA.header(),
        body: { revokeAll: true },
      }
    );
    assert.equal(revokeAllRes.status, 200);
    assert.ok(Number(revokeAllRes.data.revokedCount) >= 1);

    const loginAfterRevokeAll = await harness.call(
      loginPost,
      'https://app.buffetech.com.br/api/auth/login',
      {
        cookie: browserA.header(),
        body: {
          email: 'willian.correia@buffetech.com.br',
          password: founderPass,
          robotProof: await harness.solveRobot('login'),
        },
      }
    );
    assert.equal(loginAfterRevokeAll.status, 200);
    assert.equal(loginAfterRevokeAll.data.authStage, 'TOTP_CHALLENGE');
  } finally {
    harness.restore();
  }
});

test('23. Trusted-device revocation on security events (password change, reset, 2FA rotation, admin reset) and step-up 2FA enforcement for sensitive actions', async () => {
  const harness = createTestHarness({ withEmailApiKey: true });
  try {
    const founder = await activateAdminWithTotp(
      harness,
      'willian.correia@buffetech.com.br',
      'TestFounderInit#2026!'
    );
    const master = await activateAdminWithTotp(
      harness,
      'adm.mestre@buffetech.com.br',
      'TestMasterInit#2026!'
    );
    let founderPass = 'TestFounderInit#2026!Updated99';
    let founderSecret = founder.totpSecret;

    // Helper: login Founder and establish trusted device in jar
    const establishTrustedFounder = async (jar: TestCookieJar) => {
      const l = await harness.call(loginPost, 'https://app.buffetech.com.br/api/auth/login', {
        body: {
          email: 'willian.correia@buffetech.com.br',
          password: founderPass,
          robotProof: await harness.solveRobot('login'),
        },
      });
      assert.equal(l.status, 200);
      assert.equal(l.data.authStage, 'TOTP_CHALLENGE');
      const v = await harness.call(
        totpVerifyPost,
        'https://app.buffetech.com.br/api/auth/totp-verify',
        {
          token: String(l.data.token),
          body: {
            code: await freshTotpForTest(harness.db, 'willian.correia@buffetech.com.br', founderSecret),
            trustMode: '30_days',
          },
        }
      );
      assert.equal(v.status, 200);
      jar.applySetCookies(v.setCookies);
      const tl = await harness.call(loginPost, 'https://app.buffetech.com.br/api/auth/login', {
        cookie: jar.header(),
        body: {
          email: 'willian.correia@buffetech.com.br',
          password: founderPass,
          robotProof: await harness.solveRobot('login'),
        },
      });
      assert.equal(tl.status, 200);
      assert.equal(tl.data.authStage, 'AUTHENTICATED');
      assert.equal(tl.data.trustedDeviceUsed, true);
      return String(tl.data.token);
    };

    // 1) Trusted-device session attempting sensitive actions WITHOUT 6-digit step-up -> HTTP 403 TOTP_STEP_UP_REQUIRED
    const jar1 = new TestCookieJar();
    const trustedToken1 = await establishTrustedFounder(jar1);

    const chgWithoutStepUp = await harness.call(
      changePasswordPost,
      'https://app.buffetech.com.br/api/auth/change-password',
      {
        token: trustedToken1,
        body: {
          currentPassword: founderPass,
          newPassword: 'FounderPasswordStepUp#2026A!',
        },
      }
    );
    assert.equal(chgWithoutStepUp.status, 403);
    assert.equal(chgWithoutStepUp.data.code, 'TOTP_STEP_UP_REQUIRED');

    const createAdminWithoutStepUp = await harness.call(
      sovereigntyPost,
      'https://app.buffetech.com.br/api/admin/sovereignty',
      {
        token: trustedToken1,
        body: {
          action: 'CREATE_MASTER_ADMIN',
          name: 'Blocked Admin',
          email: 'blocked.stepup@buffetech.com.br',
        },
      }
    );
    assert.equal(createAdminWithoutStepUp.status, 403);
    assert.equal(createAdminWithoutStepUp.data.code, 'TOTP_STEP_UP_REQUIRED');

    // Step-up MUST also block ALL other sensitive actions on a trusted-device session without fresh TOTP
    const masterRowForStepUp = await harness.db
      .prepare(`SELECT id FROM users WHERE email = ?`)
      .bind('adm.mestre@buffetech.com.br')
      .first<{ id: string }>();
    assert.ok(masterRowForStepUp);

    const regenRecoveryWithoutTotp = await harness.call(
      totpRegenerateRecoveryPost,
      'https://app.buffetech.com.br/api/auth/totp-regenerate-recovery',
      {
        token: trustedToken1,
        body: { currentPassword: founderPass },
      }
    );
    assert.equal(regenRecoveryWithoutTotp.status, 400);
    assert.equal(regenRecoveryWithoutTotp.data.code, 'CONFIRMATION_REQUIRED');

    const rotateWithoutTotp = await harness.call(
      totpRotateStartPost,
      'https://app.buffetech.com.br/api/auth/totp-rotate-start',
      {
        token: trustedToken1,
        body: { currentPassword: founderPass, confirmed: true },
      }
    );
    assert.equal(rotateWithoutTotp.status, 400);
    assert.equal(rotateWithoutTotp.data.code, 'CONFIRMATION_REQUIRED');

    const createTestWithoutStepUp = await harness.call(
      testAdminsPost,
      'https://app.buffetech.com.br/api/admin/test-admins',
      {
        token: trustedToken1,
        body: { name: 'Blocked Test', email: 'blocked.test@buffetech.com.br', validity: '7d' },
      }
    );
    assert.equal(createTestWithoutStepUp.status, 403);
    assert.equal(createTestWithoutStepUp.data.code, 'TOTP_STEP_UP_REQUIRED');

    const reset2faWithoutStepUp = await harness.call(
      sovereigntyPost,
      'https://app.buffetech.com.br/api/admin/sovereignty',
      {
        token: trustedToken1,
        body: { action: 'RESET_2FA', targetUserId: masterRowForStepUp.id },
      }
    );
    assert.equal(reset2faWithoutStepUp.status, 403);
    assert.equal(reset2faWithoutStepUp.data.code, 'TOTP_STEP_UP_REQUIRED');

    const suspendMasterViaUsersWithoutStepUp = await harness.call(
      adminUsersPatch,
      'https://app.buffetech.com.br/api/admin/users',
      {
        method: 'PATCH',
        token: trustedToken1,
        body: { userId: masterRowForStepUp.id, subscriptionStatus: 'SUSPENSA' },
      }
    );
    assert.equal(suspendMasterViaUsersWithoutStepUp.status, 403);
    assert.equal(suspendMasterViaUsersWithoutStepUp.data.code, 'TOTP_STEP_UP_REQUIRED');

    const deleteMasterViaUsersWithoutStepUp = await harness.call(
      adminUsersDelete,
      `https://app.buffetech.com.br/api/admin/users?userId=${masterRowForStepUp.id}`,
      { method: 'DELETE', token: trustedToken1 }
    );
    assert.equal(deleteMasterViaUsersWithoutStepUp.status, 403);
    assert.equal(deleteMasterViaUsersWithoutStepUp.data.code, 'TOTP_STEP_UP_REQUIRED');

    const bulkPurgeWithoutStepUp = await harness.call(
      bulkPurgePost,
      'https://app.buffetech.com.br/api/admin/deleted-companies/purge',
      { token: trustedToken1, body: {} }
    );
    assert.equal(bulkPurgeWithoutStepUp.status, 403);
    assert.equal(bulkPurgeWithoutStepUp.data.code, 'TOTP_STEP_UP_REQUIRED');

    // Providing valid 6-digit TOTP succeeds AND revokes ALL trusted devices on password change!
    const nextPass1 = 'FounderPasswordStepUp#2026A!';
    const chgWithStepUp = await harness.call(
      changePasswordPost,
      'https://app.buffetech.com.br/api/auth/change-password',
      {
        token: trustedToken1,
        body: {
          currentPassword: founderPass,
          newPassword: nextPass1,
          totpCode: await freshTotpForTest(harness.db, 'willian.correia@buffetech.com.br', founderSecret),
        },
      }
    );
    assert.equal(chgWithStepUp.status, 200);
    founderPass = nextPass1;

    // Old trusted cookie MUST be revoked after password change -> login asks 6-digit code
    const loginAfterChg = await harness.call(
      loginPost,
      'https://app.buffetech.com.br/api/auth/login',
      {
        cookie: jar1.header(),
        body: {
          email: 'willian.correia@buffetech.com.br',
          password: founderPass,
          robotProof: await harness.solveRobot('login'),
        },
      }
    );
    assert.equal(loginAfterChg.status, 200);
    assert.equal(loginAfterChg.data.authStage, 'TOTP_CHALLENGE');

    // 2) Trusted device revoked after Google Authenticator rotation
    const jar2 = new TestCookieJar();
    const trustedToken2 = await establishTrustedFounder(jar2);
    const rotStart = await harness.call(
      totpRotateStartPost,
      'https://app.buffetech.com.br/api/auth/totp-rotate-start',
      {
        token: trustedToken2,
        body: {
          currentPassword: founderPass,
          currentTotpCode: await freshTotpForTest(harness.db, 'willian.correia@buffetech.com.br', founderSecret),
          confirmed: true,
        },
      }
    );
    assert.equal(rotStart.status, 200);
    const newSecret = String(rotStart.data.manualSecret);
    const newStepStart = Math.floor(Date.now() / 1000 / 30);
    const rotConfirm = await harness.call(
      totpRotateConfirmPost,
      'https://app.buffetech.com.br/api/auth/totp-rotate-confirm',
      {
        token: trustedToken2,
        body: {
          rotationToken: String(rotStart.data.rotationToken),
          code: await generateTotpAtStep(newSecret, newStepStart),
        },
      }
    );
    assert.equal(rotConfirm.status, 200);
    founderSecret = newSecret;

    const loginAfterRot = await harness.call(
      loginPost,
      'https://app.buffetech.com.br/api/auth/login',
      {
        cookie: jar2.header(),
        body: {
          email: 'willian.correia@buffetech.com.br',
          password: founderPass,
          robotProof: await harness.solveRobot('login'),
        },
      }
    );
    assert.equal(loginAfterRot.status, 200);
    assert.equal(loginAfterRot.data.authStage, 'TOTP_CHALLENGE');

    // 3) Trusted device revoked after password reset via link
    const jar3 = new TestCookieJar();
    await establishTrustedFounder(jar3);
    const forgotRes = await harness.call(
      forgotPasswordPost,
      'https://app.buffetech.com.br/api/auth/forgot-password',
      {
        body: {
          email: 'willian.correia@buffetech.com.br',
          robotProof: await harness.solveRobot('forgot-password'),
        },
      }
    );
    assert.equal(forgotRes.status, 200);
    const resetEmail = harness.sentEmails[harness.sentEmails.length - 1];
    const tokenMatch = resetEmail.html.match(/\/redefinir-senha\?token=([^"&]+)/);
    assert.ok(tokenMatch?.[1]);
    const rawResetToken = decodeURIComponent(tokenMatch[1]);
    const resetPass = 'FounderResetPassword#2026B!';
    const resetRes = await harness.call(
      resetPasswordPost,
      'https://app.buffetech.com.br/api/auth/reset-password',
      {
        body: { token: rawResetToken, newPassword: resetPass },
      }
    );
    assert.equal(resetRes.status, 200);
    founderPass = resetPass;

    const loginAfterReset = await harness.call(
      loginPost,
      'https://app.buffetech.com.br/api/auth/login',
      {
        cookie: jar3.header(),
        body: {
          email: 'willian.correia@buffetech.com.br',
          password: founderPass,
          robotProof: await harness.solveRobot('login'),
        },
      }
    );
    assert.equal(loginAfterReset.status, 200);
    assert.equal(loginAfterReset.data.authStage, 'TOTP_CHALLENGE');

    // 4) Admin 2FA reset revokes target user's trusted devices
    const masterJar = new TestCookieJar();
    const mLogin = await harness.call(loginPost, 'https://app.buffetech.com.br/api/auth/login', {
      body: {
        email: 'adm.mestre@buffetech.com.br',
        password: 'TestMasterInit#2026!Updated99',
        robotProof: await harness.solveRobot('login'),
      },
    });
    const mVerify = await harness.call(
      totpVerifyPost,
      'https://app.buffetech.com.br/api/auth/totp-verify',
      {
        token: String(mLogin.data.token),
        body: {
          code: await freshTotpForTest(harness.db, 'adm.mestre@buffetech.com.br', master.totpSecret),
          trustMode: 'permanent',
        },
      }
    );
    masterJar.applySetCookies(mVerify.setCookies);
    const masterRow = await harness.db
      .prepare(`SELECT id FROM users WHERE email = ?`)
      .bind('adm.mestre@buffetech.com.br')
      .first<{ id: string }>();
    assert.ok(masterRow);

    const founderFreshVerify = await harness.call(
      totpVerifyPost,
      'https://app.buffetech.com.br/api/auth/totp-verify',
      {
        token: String(loginAfterReset.data.token),
        body: {
          code: await freshTotpForTest(harness.db, 'willian.correia@buffetech.com.br', founderSecret),
          trustMode: 'none',
        },
      }
    );
    assert.equal(founderFreshVerify.status, 200);

    const adminReset2fa = await harness.call(
      sovereigntyPost,
      'https://app.buffetech.com.br/api/admin/sovereignty',
      {
        token: String(founderFreshVerify.data.token),
        body: {
          action: 'RESET_2FA',
          targetUserId: masterRow.id,
        },
      }
    );
    assert.equal(adminReset2fa.status, 200);

    const masterActiveDevices = await harness.db
      .prepare(`SELECT COUNT(*) AS cnt FROM trusted_devices WHERE user_id = ? AND revoked_at IS NULL`)
      .bind(masterRow.id)
      .first<{ cnt: number }>();
    assert.equal(masterActiveDevices?.cnt, 0);
  } finally {
    harness.restore();
  }
});

test('24. Founder-only test admin users: RBAC, creation, duplicate 409, full first access, strict limits, expiration/renewal, deactivate/reactivate, confirmed temp-password regeneration, and confirmed deletion', async () => {
  const harness = createTestHarness();
  try {
    const founder = await activateAdminWithTotp(
      harness,
      'willian.correia@buffetech.com.br',
      'TestFounderInit#2026!'
    );
    const master = await activateAdminWithTotp(
      harness,
      'adm.mestre@buffetech.com.br',
      'TestMasterInit#2026!'
    );
    let founderStep = Math.floor(Date.now() / 1000 / 30) + 1;

    // 1) Unauthenticated -> 401; master_admin -> 403 + TEST_ADMINS_ACCESS_DENIED audit log
    const unauthGet = await harness.call(
      testAdminsGet,
      'https://app.buffetech.com.br/api/admin/test-admins',
      { method: 'GET' }
    );
    assert.equal(unauthGet.status, 401);

    const masterGet = await harness.call(
      testAdminsGet,
      'https://app.buffetech.com.br/api/admin/test-admins',
      { method: 'GET', token: master.token }
    );
    assert.equal(masterGet.status, 403);
    const deniedCount = await harness.db
      .prepare(`SELECT COUNT(*) AS cnt FROM admin_audit_logs WHERE action = 'TEST_ADMINS_ACCESS_DENIED'`)
      .first<{ cnt: number }>();
    assert.equal(deniedCount?.cnt, 1);

    // 2) Founder creates a test admin -> returns one-time temp password, stores ONLY PBKDF2 hash, sets is_test=1 & test_expires_at
    const createTestRes = await harness.call(
      testAdminsPost,
      'https://app.buffetech.com.br/api/admin/test-admins',
      {
        token: founder.token,
        body: {
          name: 'Admin Teste QA',
          email: 'teste.admin@buffetech.com.br',
          validity: '30d',
        },
      }
    );
    assert.equal(createTestRes.status, 201);
    const tempPass1 = String(createTestRes.data.provisionalPassword);
    assert.ok(tempPass1.length >= 12);
    const testUserDto = createTestRes.data.user as {
      id: string;
      email: string;
      isTest: boolean;
      testExpiresAt: string | null;
      status: string;
    };
    assert.equal(testUserDto.email, 'teste.admin@buffetech.com.br');
    assert.equal(testUserDto.isTest, true);
    assert.ok(testUserDto.testExpiresAt);
    assert.equal(testUserDto.status, 'PENDENTE_PRIMEIRO_ACESSO');

    const testDbRow = await harness.db
      .prepare(
        `SELECT password_hash, role, is_test, test_expires_at, must_change_password, totp_enabled
         FROM users WHERE id = ?`
      )
      .bind(testUserDto.id)
      .first<{
        password_hash: string;
        role: string;
        is_test: number;
        test_expires_at: string | null;
        must_change_password: number;
        totp_enabled: number;
      }>();
    assert.ok(testDbRow);
    assert.equal(testDbRow.role, 'master_admin');
    assert.equal(testDbRow.is_test, 1);
    assert.ok(testDbRow.password_hash.startsWith('pbkdf2_sha256$'));
    assert.notEqual(testDbRow.password_hash, tempPass1);
    assert.equal(testDbRow.must_change_password, 1);
    assert.equal(testDbRow.totp_enabled, 0);

    // 3) Duplicate email -> HTTP 409 without overwriting anything (flags existingIsTestAdmin=true only for test admin)
    const dupTestRes = await harness.call(
      testAdminsPost,
      'https://app.buffetech.com.br/api/admin/test-admins',
      {
        token: founder.token,
        body: {
          name: 'Tentativa Duplicada',
          email: 'teste.admin@buffetech.com.br',
          validity: '7d',
        },
      }
    );
    assert.equal(dupTestRes.status, 409);
    assert.equal(dupTestRes.data.code, 'USER_ALREADY_EXISTS');
    assert.equal(dupTestRes.data.existingIsTestAdmin, true);
    assert.equal(dupTestRes.data.existingUserId, testUserDto.id);

    const dupMasterRes = await harness.call(
      testAdminsPost,
      'https://app.buffetech.com.br/api/admin/test-admins',
      {
        token: founder.token,
        body: {
          name: 'Tentativa Sobre Admin Real',
          email: 'adm.mestre@buffetech.com.br',
          validity: '7d',
        },
      }
    );
    assert.equal(dupMasterRes.status, 409);
    assert.equal(dupMasterRes.data.code, 'USER_ALREADY_EXISTS');
    assert.equal(dupMasterRes.data.existingIsTestAdmin, false);

    // 4) Test admin completes full first access (blocked from normal APIs before completing)
    const testLogin1 = await harness.call(
      loginPost,
      'https://app.buffetech.com.br/api/auth/login',
      {
        body: {
          email: 'teste.admin@buffetech.com.br',
          password: tempPass1,
          robotProof: await harness.solveRobot('login'),
        },
      }
    );
    assert.equal(testLogin1.status, 200);
    assert.equal(testLogin1.data.authStage, 'ONBOARDING');

    // Restricted onboarding token CANNOT access /api/admin/users
    const blockedBeforeOnboarding = await harness.call(
      adminUsersGet,
      'https://app.buffetech.com.br/api/admin/users',
      { method: 'GET', token: String(testLogin1.data.token) }
    );
    assert.equal(blockedBeforeOnboarding.status, 403);

    // Complete password change + Google Authenticator
    const testPersonalPass = 'TestAdminPersonal#2026!';
    const testChg = await harness.call(
      changePasswordPost,
      'https://app.buffetech.com.br/api/auth/change-password',
      { token: String(testLogin1.data.token), body: { newPassword: testPersonalPass } }
    );
    assert.equal(testChg.status, 200);

    const testSetup = await harness.call(
      totpSetupPost,
      'https://app.buffetech.com.br/api/auth/totp-setup',
      { token: String(testChg.data.token), body: {} }
    );
    assert.equal(testSetup.status, 200);
    const testSecret1 = String(testSetup.data.manualSecret);
    let testStep = Math.floor(Date.now() / 1000 / 30);

    const testAct = await harness.call(
      totpActivatePost,
      'https://app.buffetech.com.br/api/auth/totp-activate',
      {
        token: String(testChg.data.token),
        body: { code: await generateTotpAtStep(testSecret1, testStep++) },
      }
    );
    assert.equal(testAct.status, 200);
    assert.equal(testAct.data.authStage, 'AUTHENTICATED');
    const testToken = String(testAct.data.token);

    // 5) Strict limits on test admin: HTTP 403 for founder actions, config-diagnostics, purge-now, test-admins, creating/editing/deleting admins or self is_test
    const founderRow = await harness.db
      .prepare(`SELECT id FROM users WHERE email = ?`)
      .bind('willian.correia@buffetech.com.br')
      .first<{ id: string }>();
    const realMasterRow = await harness.db
      .prepare(`SELECT id FROM users WHERE email = ?`)
      .bind('adm.mestre@buffetech.com.br')
      .first<{ id: string }>();
    assert.ok(founderRow && realMasterRow);

    assert.equal(
      (
        await harness.call(
          configDiagnosticsGet,
          'https://app.buffetech.com.br/api/admin/config-diagnostics',
          { method: 'GET', token: testToken }
        )
      ).status,
      403
    );
    assert.equal(
      (
        await harness.call(
          purgeNowPost,
          'https://app.buffetech.com.br/api/admin/deleted-companies/cmp_any/purge-now',
          {
            token: testToken,
            params: { id: 'cmp_any' },
            body: { typedName: 'Qualquer', acknowledged: true },
          }
        )
      ).status,
      403
    );
    assert.equal(
      (
        await harness.call(
          testAdminsGet,
          'https://app.buffetech.com.br/api/admin/test-admins',
          { method: 'GET', token: testToken }
        )
      ).status,
      403
    );
    assert.equal(
      (
        await harness.call(adminUsersPost, 'https://app.buffetech.com.br/api/admin/users', {
          token: testToken,
          body: {
            name: 'Outro Admin',
            email: 'outro.admin@buffetech.com.br',
            role: 'master_admin',
          },
        })
      ).status,
      403
    );
    assert.equal(
      (
        await harness.call(adminUsersPost, 'https://app.buffetech.com.br/api/admin/users', {
          token: testToken,
          body: {
            name: 'Outra Conta Teste',
            email: 'outra.teste@buffetech.com.br',
            role: 'client',
            isTest: true,
          },
        })
      ).status,
      403
    );
    assert.equal(
      (
        await harness.call(adminUsersPatch, 'https://app.buffetech.com.br/api/admin/users', {
          token: testToken,
          body: {
            userId: testUserDto.id,
            isTest: false,
            testExpiresAt: null,
          },
        })
      ).status,
      403
    );
    assert.equal(
      (
        await harness.call(adminUsersPatch, 'https://app.buffetech.com.br/api/admin/users', {
          token: testToken,
          body: { userId: founderRow.id, subscriptionStatus: 'SUSPENSA' },
        })
      ).status,
      403
    );
    assert.equal(
      (
        await harness.call(
          adminUsersDelete,
          `https://app.buffetech.com.br/api/admin/users?userId=${realMasterRow.id}`,
          { method: 'DELETE', token: testToken }
        )
      ).status,
      403
    );

    // 6) Expiration blocks both login (generic 401) and existing JWT (401); Founder renewing restores login
    await harness.db
      .prepare(`UPDATE users SET test_expires_at = ? WHERE id = ?`)
      .bind(new Date(Date.now() - 60_000).toISOString(), testUserDto.id)
      .run();

    const expiredJwtCall = await harness.call(
      adminUsersGet,
      'https://app.buffetech.com.br/api/admin/users',
      { method: 'GET', token: testToken }
    );
    assert.equal(expiredJwtCall.status, 401);

    const expiredLoginCall = await harness.call(
      loginPost,
      'https://app.buffetech.com.br/api/auth/login',
      {
        body: {
          email: 'teste.admin@buffetech.com.br',
          password: testPersonalPass,
          robotProof: await harness.solveRobot('login'),
        },
      }
    );
    assert.equal(expiredLoginCall.status, 401);
    assert.equal(expiredLoginCall.data.error, 'E-mail ou senha incorretos.');

    // Founder panel explicitly reports status EXPIRADO for the expired test admin
    const expiredPanelRes = await harness.call(
      testAdminsGet,
      'https://app.buffetech.com.br/api/admin/test-admins',
      { method: 'GET', token: founder.token }
    );
    assert.equal(expiredPanelRes.status, 200);
    const expiredEntry = (
      expiredPanelRes.data.testAdmins as Array<{ id: string; status: string }>
    ).find((a) => a.id === testUserDto.id);
    assert.equal(expiredEntry?.status, 'EXPIRADO');

    // Founder renews for 30 days -> test admin can log in again!
    const renewRes = await harness.call(
      testAdminsPatch,
      'https://app.buffetech.com.br/api/admin/test-admins',
      {
        method: 'PATCH',
        token: founder.token,
        body: { userId: testUserDto.id, action: 'RENEW', validity: '30d' },
      }
    );
    assert.equal(renewRes.status, 200);

    const loginAfterRenew = await harness.call(
      loginPost,
      'https://app.buffetech.com.br/api/auth/login',
      {
        body: {
          email: 'teste.admin@buffetech.com.br',
          password: testPersonalPass,
          robotProof: await harness.solveRobot('login'),
        },
      }
    );
    assert.equal(loginAfterRenew.status, 200);
    assert.equal(loginAfterRenew.data.authStage, 'TOTP_CHALLENGE');

    // 7) Deactivate blocks login & revokes sessions; Reactivate restores access
    const deactRes = await harness.call(
      testAdminsPatch,
      'https://app.buffetech.com.br/api/admin/test-admins',
      {
        method: 'PATCH',
        token: founder.token,
        body: { userId: testUserDto.id, action: 'DEACTIVATE' },
      }
    );
    assert.equal(deactRes.status, 200);

    const loginWhileDeactivated = await harness.call(
      loginPost,
      'https://app.buffetech.com.br/api/auth/login',
      {
        body: {
          email: 'teste.admin@buffetech.com.br',
          password: testPersonalPass,
          robotProof: await harness.solveRobot('login'),
        },
      }
    );
    assert.equal(loginWhileDeactivated.status, 403);

    const reactRes = await harness.call(
      testAdminsPatch,
      'https://app.buffetech.com.br/api/admin/test-admins',
      {
        method: 'PATCH',
        token: founder.token,
        body: { userId: testUserDto.id, action: 'REACTIVATE' },
      }
    );
    assert.equal(reactRes.status, 200);

    // Register a trusted device for test admin before REGENERATE_TEMP_PASSWORD to prove it gets revoked
    const testTrustVerify = await harness.call(
      totpVerifyPost,
      'https://app.buffetech.com.br/api/auth/totp-verify',
      {
        token: String(
          (
            await harness.call(loginPost, 'https://app.buffetech.com.br/api/auth/login', {
              body: {
                email: 'teste.admin@buffetech.com.br',
                password: testPersonalPass,
                robotProof: await harness.solveRobot('login'),
              },
            })
          ).data.token
        ),
        body: {
          code: await freshTotpForTest(harness.db, 'teste.admin@buffetech.com.br', testSecret1),
          trustMode: '30_days',
        },
      }
    );
    assert.equal(testTrustVerify.status, 200);
    const testTdBeforeRegen = await harness.db
      .prepare(`SELECT COUNT(*) AS cnt FROM trusted_devices WHERE user_id = ? AND revoked_at IS NULL`)
      .bind(testUserDto.id)
      .first<{ cnt: number }>();
    assert.equal(testTdBeforeRegen?.cnt, 1);

    // 8) Regenerate temp password requires confirmed=true + Founder TOTP, clears 2FA/recovery/trusted devices -> forces new first access
    const regenNoTotp = await harness.call(
      testAdminsPatch,
      'https://app.buffetech.com.br/api/admin/test-admins',
      {
        method: 'PATCH',
        token: founder.token,
        body: { userId: testUserDto.id, action: 'REGENERATE_TEMP_PASSWORD', confirmed: true },
      }
    );
    assert.equal(regenNoTotp.status, 403);
    assert.equal(regenNoTotp.data.code, 'TOTP_STEP_UP_REQUIRED');

    const regenOk = await harness.call(
      testAdminsPatch,
      'https://app.buffetech.com.br/api/admin/test-admins',
      {
        method: 'PATCH',
        token: founder.token,
        body: {
          userId: testUserDto.id,
          action: 'REGENERATE_TEMP_PASSWORD',
          confirmed: true,
          totpCode: await freshTotpForTest(harness.db, 'willian.correia@buffetech.com.br', founder.totpSecret),
        },
      }
    );
    assert.equal(regenOk.status, 200);
    const tempPass2 = String(regenOk.data.provisionalPassword);
    assert.ok(tempPass2.length >= 12 && tempPass2 !== tempPass1);

    // Verify D1 cleared TOTP, recovery codes, and all trusted devices for the test admin
    const testTdAfterRegen = await harness.db
      .prepare(`SELECT COUNT(*) AS cnt FROM trusted_devices WHERE user_id = ? AND revoked_at IS NULL`)
      .bind(testUserDto.id)
      .first<{ cnt: number }>();
    assert.equal(testTdAfterRegen?.cnt, 0);
    const testRcAfterRegen = await harness.db
      .prepare(`SELECT COUNT(*) AS cnt FROM recovery_codes WHERE user_id = ?`)
      .bind(testUserDto.id)
      .first<{ cnt: number }>();
    assert.equal(testRcAfterRegen?.cnt, 0);
    const testTotpAfterRegen = await harness.db
      .prepare(`SELECT totp_enabled, totp_secret_enc FROM users WHERE id = ?`)
      .bind(testUserDto.id)
      .first<{ totp_enabled: number; totp_secret_enc: string | null }>();
    assert.equal(testTotpAfterRegen?.totp_enabled, 0);
    assert.equal(testTotpAfterRegen?.totp_secret_enc, null);

    // Old test admin JWT is invalidated; new login with tempPass2 enters ONBOARDING (password + new 2FA)
    assert.equal(
      (
        await harness.call(adminUsersGet, 'https://app.buffetech.com.br/api/admin/users', {
          method: 'GET',
          token: testToken,
        })
      ).status,
      401
    );
    const loginAfterRegen = await harness.call(
      loginPost,
      'https://app.buffetech.com.br/api/auth/login',
      {
        body: {
          email: 'teste.admin@buffetech.com.br',
          password: tempPass2,
          robotProof: await harness.solveRobot('login'),
        },
      }
    );
    assert.equal(loginAfterRegen.status, 200);
    assert.equal(loginAfterRegen.data.authStage, 'ONBOARDING');
    assert.deepEqual(loginAfterRegen.data.pendingSteps, {
      mustChangePassword: true,
      mustSetupTotp: true,
    });

    // 9) Admin inventory lists all non-founder master_admins (both real and test)
    const invRes = await harness.call(
      testAdminsGet,
      'https://app.buffetech.com.br/api/admin/test-admins',
      { method: 'GET', token: founder.token }
    );
    assert.equal(invRes.status, 200);
    const invList = invRes.data.adminInventory as Array<{ email: string; isTest: boolean }>;
    assert.ok(invList.some((a) => a.email === 'adm.mestre@buffetech.com.br' && !a.isTest));
    assert.ok(invList.some((a) => a.email === 'teste.admin@buffetech.com.br' && a.isTest));
    assert.ok(!invList.some((a) => a.email === 'willian.correia@buffetech.com.br'));

    // 10) Delete test admin requires confirmed + Founder TOTP; refuses deleting real master_admin or Founder
    const delNonTest = await harness.call(
      testAdminsDelete,
      'https://app.buffetech.com.br/api/admin/test-admins',
      {
        method: 'DELETE',
        token: founder.token,
        body: {
          userId: realMasterRow.id,
          confirmed: true,
          totpCode: await freshTotpForTest(harness.db, 'willian.correia@buffetech.com.br', founder.totpSecret),
        },
      }
    );
    assert.equal(delNonTest.status, 403);

    const delTestNoTotp = await harness.call(
      testAdminsDelete,
      'https://app.buffetech.com.br/api/admin/test-admins',
      {
        method: 'DELETE',
        token: founder.token,
        body: { userId: testUserDto.id, confirmed: true },
      }
    );
    assert.equal(delTestNoTotp.status, 403);
    assert.equal(delTestNoTotp.data.code, 'TOTP_STEP_UP_REQUIRED');

    const delTestOk = await harness.call(
      testAdminsDelete,
      'https://app.buffetech.com.br/api/admin/test-admins',
      {
        method: 'DELETE',
        token: founder.token,
        body: {
          userId: testUserDto.id,
          confirmed: true,
          totpCode: await freshTotpForTest(harness.db, 'willian.correia@buffetech.com.br', founder.totpSecret),
        },
      }
    );
    assert.equal(delTestOk.status, 200);
    assert.equal(delTestOk.data.deleted, true);

    const remainingTest = await harness.db
      .prepare(`SELECT COUNT(*) AS cnt FROM users WHERE id = ?`)
      .bind(testUserDto.id)
      .first<{ cnt: number }>();
    assert.equal(remainingTest?.cnt, 0);
  } finally {
    harness.restore();
  }
});

test('25. Second complete master_admin (adm2.adm@buffetech.com.br): Founder-only creation with confirmation + fresh TOTP, no test flags/limits, duplicate 409, full first access, Founder-only boundaries, deactivate/reactivate, temp password regeneration, and confirmed deletion', async () => {
  const harness = createTestHarness();
  try {
    const founder = await activateAdminWithTotp(
      harness,
      'willian.correia@buffetech.com.br',
      'TestFounderInit#2026!'
    );
    const master1 = await activateAdminWithTotp(
      harness,
      'adm.mestre@buffetech.com.br',
      'TestMasterInit#2026!'
    );

    const founderRow = await harness.db
      .prepare(`SELECT id FROM users WHERE email = ?`)
      .bind('willian.correia@buffetech.com.br')
      .first<{ id: string }>();
    assert.ok(founderRow);

    // Establish a client account to test non-founder client RBAC against /api/admin/sovereignty
    const seedClientRes = await harness.call(
      adminUsersPost,
      'https://app.buffetech.com.br/api/admin/users',
      {
        token: master1.token,
        body: {
          name: 'Cliente RBAC Check',
          email: 'cliente.rbac@buffetech.com.br',
          role: 'client',
        },
      }
    );
    assert.equal(seedClientRes.status, 201);
    const seedClientTemp = String(seedClientRes.data.provisionalPassword);
    const clientAuth = await activateAdminWithTotp(
      harness,
      'cliente.rbac@buffetech.com.br',
      seedClientTemp
    );

    // Scenario 2a: Unauthenticated -> 401; master_admin and client -> 403 + SOVEREIGNTY_ACCESS_DENIED audit log
    const unauthSov = await harness.call(
      sovereigntyPost,
      'https://app.buffetech.com.br/api/admin/sovereignty',
      { body: { action: 'CREATE_MASTER_ADMIN', name: 'NoAuth', email: 'adm2.adm@buffetech.com.br' } }
    );
    assert.equal(unauthSov.status, 401);

    const master1SovGet = await harness.call(
      sovereigntyGet,
      'https://app.buffetech.com.br/api/admin/sovereignty',
      { method: 'GET', token: master1.token }
    );
    assert.equal(master1SovGet.status, 403);

    const master1SovPost = await harness.call(
      sovereigntyPost,
      'https://app.buffetech.com.br/api/admin/sovereignty',
      {
        token: master1.token,
        body: {
          action: 'CREATE_MASTER_ADMIN',
          name: 'Blocked By Master',
          email: 'adm2.adm@buffetech.com.br',
          confirmed: true,
        },
      }
    );
    assert.equal(master1SovPost.status, 403);

    const clientSovPost = await harness.call(
      sovereigntyPost,
      'https://app.buffetech.com.br/api/admin/sovereignty',
      {
        token: clientAuth.token,
        body: {
          action: 'CREATE_MASTER_ADMIN',
          name: 'Blocked By Client',
          email: 'adm2.adm@buffetech.com.br',
          confirmed: true,
        },
      }
    );
    assert.equal(clientSovPost.status, 403);

    const sovDeniedLogs = await harness.db
      .prepare(`SELECT COUNT(*) AS cnt FROM admin_audit_logs WHERE action = 'SOVEREIGNTY_ACCESS_DENIED'`)
      .first<{ cnt: number }>();
    assert.ok((sovDeniedLogs?.cnt ?? 0) >= 3);

    // Scenario 2b: Founder trusted-device session AND normal session STILL require fresh 6-digit TOTP + confirmed=true
    const founderJar = new TestCookieJar();
    const fLogin1 = await harness.call(loginPost, 'https://app.buffetech.com.br/api/auth/login', {
      body: {
        email: 'willian.correia@buffetech.com.br',
        password: 'TestFounderInit#2026!Updated99',
        robotProof: await harness.solveRobot('login'),
      },
    });
    assert.equal(fLogin1.status, 200);
    const fVerifyTrust = await harness.call(
      totpVerifyPost,
      'https://app.buffetech.com.br/api/auth/totp-verify',
      {
        token: String(fLogin1.data.token),
        body: {
          code: await freshTotpForTest(
            harness.db,
            'willian.correia@buffetech.com.br',
            founder.totpSecret
          ),
          trustMode: '30_days',
        },
      }
    );
    assert.equal(fVerifyTrust.status, 200);
    founderJar.applySetCookies(fVerifyTrust.setCookies);

    const fTrustedLogin = await harness.call(
      loginPost,
      'https://app.buffetech.com.br/api/auth/login',
      {
        cookie: founderJar.header(),
        body: {
          email: 'willian.correia@buffetech.com.br',
          password: 'TestFounderInit#2026!Updated99',
          robotProof: await harness.solveRobot('login'),
        },
      }
    );
    assert.equal(fTrustedLogin.status, 200);
    assert.equal(fTrustedLogin.data.authStage, 'AUTHENTICATED');
    const founderTrustedToken = String(fTrustedLogin.data.token);

    // Without totpCode -> 403 TOTP_STEP_UP_REQUIRED (both on fresh TOTP token and trusted token)
    const createNoTotp = await harness.call(
      sovereigntyPost,
      'https://app.buffetech.com.br/api/admin/sovereignty',
      {
        token: founderTrustedToken,
        body: {
          action: 'CREATE_MASTER_ADMIN',
          name: 'Administrador Mestre 2',
          email: 'adm2.adm@buffetech.com.br',
          confirmed: true,
        },
      }
    );
    assert.equal(createNoTotp.status, 403);
    assert.equal(createNoTotp.data.code, 'TOTP_STEP_UP_REQUIRED');

    const createNoTotpEvenRecent = await harness.call(
      sovereigntyPost,
      'https://app.buffetech.com.br/api/admin/sovereignty',
      {
        token: String(fVerifyTrust.data.token),
        body: {
          action: 'CREATE_MASTER_ADMIN',
          name: 'Administrador Mestre 2',
          email: 'adm2.adm@buffetech.com.br',
          confirmed: true,
        },
      }
    );
    assert.equal(createNoTotpEvenRecent.status, 403);
    assert.equal(createNoTotpEvenRecent.data.code, 'TOTP_STEP_UP_REQUIRED');

    // Without confirmed=true -> 400 CONFIRMATION_REQUIRED (does NOT create user)
    const createNoConfirm = await harness.call(
      sovereigntyPost,
      'https://app.buffetech.com.br/api/admin/sovereignty',
      {
        token: founderTrustedToken,
        body: {
          action: 'CREATE_MASTER_ADMIN',
          name: 'Administrador Mestre 2',
          email: 'adm2.adm@buffetech.com.br',
          totpCode: await freshTotpForTest(
            harness.db,
            'willian.correia@buffetech.com.br',
            founder.totpSecret
          ),
        },
      }
    );
    assert.equal(createNoConfirm.status, 400);
    assert.equal(createNoConfirm.data.code, 'CONFIRMATION_REQUIRED');

    // Scenario 1: Founder creates complete master_admin adm2.adm@buffetech.com.br (spoofed password ignored)
    const createAdm2 = await harness.call(
      sovereigntyPost,
      'https://app.buffetech.com.br/api/admin/sovereignty',
      {
        token: founderTrustedToken,
        body: {
          action: 'CREATE_MASTER_ADMIN',
          name: 'Administrador Mestre 2',
          email: 'adm2.adm@buffetech.com.br',
          phone: '(11) 99999-2222',
          password: 'IgnoredClientPassword#999',
          isTest: true, // MUST be ignored by sovereignty real master_admin endpoint
          confirmed: true,
          totpCode: await freshTotpForTest(
            harness.db,
            'willian.correia@buffetech.com.br',
            founder.totpSecret
          ),
        },
      }
    );
    assert.equal(createAdm2.status, 201);
    const adm2TempPass1 = String(createAdm2.data.provisionalPassword);
    assert.ok(adm2TempPass1.length >= 12);
    assert.notEqual(adm2TempPass1, 'IgnoredClientPassword#999');
    const adm2Dto = {
      id: String(createAdm2.data.userId),
      email: String(createAdm2.data.email),
      role: String(createAdm2.data.role),
      isTest: Boolean(createAdm2.data.isTest),
      testExpiresAt: (createAdm2.data.testExpiresAt ?? null) as string | null,
    };
    assert.ok(adm2Dto.id.length > 0);
    assert.equal(adm2Dto.email, 'adm2.adm@buffetech.com.br');
    assert.equal(adm2Dto.role, 'master_admin');
    assert.equal(adm2Dto.isTest, false);
    assert.equal(adm2Dto.testExpiresAt, null);

    const adm2Db = await harness.db
      .prepare(
        `SELECT id, name, email, password_hash, role, is_test, test_expires_at,
                must_change_password, totp_enabled, totp_secret_enc,
                subscription_status, temp_password_expires_at
         FROM users WHERE id = ?`
      )
      .bind(adm2Dto.id)
      .first<{
        id: string;
        name: string;
        email: string;
        password_hash: string;
        role: string;
        is_test: number;
        test_expires_at: string | null;
        must_change_password: number;
        totp_enabled: number;
        totp_secret_enc: string | null;
        subscription_status: string;
        temp_password_expires_at: string | null;
      }>();
    assert.ok(adm2Db);
    assert.equal(adm2Db.role, 'master_admin');
    assert.equal(adm2Db.is_test, 0);
    assert.equal(adm2Db.test_expires_at, null);
    assert.equal(adm2Db.must_change_password, 1);
    assert.equal(adm2Db.totp_enabled, 0);
    assert.equal(adm2Db.totp_secret_enc, null);
    assert.equal(adm2Db.subscription_status, 'PENDENTE_PRIMEIRO_ACESSO');
    assert.ok(adm2Db.password_hash.startsWith('pbkdf2_sha256$'));
    assert.notEqual(adm2Db.password_hash, adm2TempPass1);
    assert.ok(adm2Db.temp_password_expires_at);
    const hoursValid =
      (new Date(adm2Db.temp_password_expires_at).getTime() - Date.now()) / (1000 * 60 * 60);
    assert.ok(hoursValid > 70 && hoursValid <= 73);

    // Audit log recorded and does NOT leak temporary password
    const createAuditRow = await harness.db
      .prepare(
        `SELECT action, target_user_id, detail
         FROM admin_audit_logs WHERE action = 'CREATE_MASTER_ADMIN' AND target_user_id = ?
         ORDER BY created_at DESC LIMIT 1`
      )
      .bind(adm2Dto.id)
      .first<{
        action: string;
        target_user_id: string;
        detail: string;
      }>();
    assert.ok(createAuditRow);
    assert.ok(!createAuditRow.detail.includes(adm2TempPass1));

    // Scenario 3: Duplicate email (case-insensitive + spaces, both adm2 and existing master1) -> 409 without overwriting
    const dupAdm2 = await harness.call(
      sovereigntyPost,
      'https://app.buffetech.com.br/api/admin/sovereignty',
      {
        token: founderTrustedToken,
        body: {
          action: 'CREATE_MASTER_ADMIN',
          name: 'Tentativa Sobrescrever Adm2',
          email: '  ADM2.ADM@BUFFETECH.COM.BR  ',
          confirmed: true,
          totpCode: await freshTotpForTest(
            harness.db,
            'willian.correia@buffetech.com.br',
            founder.totpSecret
          ),
        },
      }
    );
    assert.equal(dupAdm2.status, 409);
    assert.equal(dupAdm2.data.code, 'USER_ALREADY_EXISTS');

    const dupMaster1 = await harness.call(
      sovereigntyPost,
      'https://app.buffetech.com.br/api/admin/sovereignty',
      {
        token: founderTrustedToken,
        body: {
          action: 'CREATE_MASTER_ADMIN',
          name: 'Tentativa Sobrescrever Master1',
          email: 'adm.mestre@buffetech.com.br',
          confirmed: true,
          totpCode: await freshTotpForTest(
            harness.db,
            'willian.correia@buffetech.com.br',
            founder.totpSecret
          ),
        },
      }
    );
    assert.equal(dupMaster1.status, 409);
    assert.equal(dupMaster1.data.code, 'USER_ALREADY_EXISTS');

    const adm2DbAfterDup = await harness.db
      .prepare(`SELECT name, password_hash, totp_enabled FROM users WHERE id = ?`)
      .bind(adm2Dto.id)
      .first<{ name: string; password_hash: string; totp_enabled: number }>();
    assert.equal(adm2DbAfterDup?.name, 'Administrador Mestre 2');
    assert.equal(adm2DbAfterDup?.password_hash, adm2Db.password_hash);
    assert.equal(adm2DbAfterDup?.totp_enabled, 0);

    // Scenario 4: First access of adm2 (anti-bot + temp password -> ONBOARDING -> blocked on APIs -> change password -> activate own 2FA)
    const adm2Login1 = await harness.call(
      loginPost,
      'https://app.buffetech.com.br/api/auth/login',
      {
        body: {
          email: 'adm2.adm@buffetech.com.br',
          password: adm2TempPass1,
          robotProof: await harness.solveRobot('login'),
        },
      }
    );
    assert.equal(adm2Login1.status, 200);
    assert.equal(adm2Login1.data.authStage, 'ONBOARDING');
    assert.deepEqual(adm2Login1.data.pendingSteps, {
      mustChangePassword: true,
      mustSetupTotp: true,
    });
    const onboardingToken = String(adm2Login1.data.token);

    // Onboarding token is blocked on admin endpoints before finishing password + 2FA
    assert.equal(
      (
        await harness.call(adminUsersGet, 'https://app.buffetech.com.br/api/admin/users', {
          method: 'GET',
          token: onboardingToken,
        })
      ).status,
      403
    );

    // Weak password (< 12 chars) rejected
    const weakChg = await harness.call(
      changePasswordPost,
      'https://app.buffetech.com.br/api/auth/change-password',
      { token: onboardingToken, body: { newPassword: 'Curta#123' } }
    );
    assert.equal(weakChg.status, 400);

    // Strong personal password accepted
    const adm2PersonalPass = 'Adm2PersonalStrong#2026!';
    const adm2Chg = await harness.call(
      changePasswordPost,
      'https://app.buffetech.com.br/api/auth/change-password',
      { token: onboardingToken, body: { newPassword: adm2PersonalPass } }
    );
    assert.equal(adm2Chg.status, 200);
    assert.equal(adm2Chg.data.authStage, 'ONBOARDING');

    // Activate own Google Authenticator
    const adm2Setup = await harness.call(
      totpSetupPost,
      'https://app.buffetech.com.br/api/auth/totp-setup',
      { token: String(adm2Chg.data.token), body: {} }
    );
    assert.equal(adm2Setup.status, 200);
    const adm2TotpSecret = String(adm2Setup.data.manualSecret);
    assert.ok(adm2TotpSecret.length >= 16);

    const adm2Act = await harness.call(
      totpActivatePost,
      'https://app.buffetech.com.br/api/auth/totp-activate',
      {
        token: String(adm2Chg.data.token),
        body: {
          code: await generateTotpAtStep(adm2TotpSecret, Math.floor(Date.now() / 1000 / 30)),
        },
      }
    );
    assert.equal(adm2Act.status, 200);
    assert.equal(adm2Act.data.authStage, 'AUTHENTICATED');
    assert.equal((adm2Act.data.recoveryCodes as string[]).length, 10);
    const adm2UserSession = adm2Act.data.user as {
      role: string;
      isTest?: boolean;
      testExpiresAt?: string;
    };
    assert.equal(adm2UserSession.role, 'master_admin');
    assert.equal(Boolean(adm2UserSession.isTest), false);
    assert.equal(adm2UserSession.testExpiresAt, undefined);
    const adm2Token = String(adm2Act.data.token);

    // Re-calling totp-setup once active MUST return 403 without overwriting secret
    const adm2SetupAgain = await harness.call(
      totpSetupPost,
      'https://app.buffetech.com.br/api/auth/totp-setup',
      { token: adm2Token, body: {} }
    );
    assert.equal(adm2SetupAgain.status, 403);

    // New login in another browser goes to TOTP_CHALLENGE (never ONBOARDING)
    const adm2SecondBrowserLogin = await harness.call(
      loginPost,
      'https://app.buffetech.com.br/api/auth/login',
      {
        body: {
          email: 'adm2.adm@buffetech.com.br',
          password: adm2PersonalPass,
          robotProof: await harness.solveRobot('login'),
        },
      }
    );
    assert.equal(adm2SecondBrowserLogin.status, 200);
    assert.equal(adm2SecondBrowserLogin.data.authStage, 'TOTP_CHALLENGE');

    // Scenario 5: Full master_admin parity (NO test limits) + strict Founder-only boundaries
    const adm2ListUsers = await harness.call(
      adminUsersGet,
      'https://app.buffetech.com.br/api/admin/users',
      { method: 'GET', token: adm2Token }
    );
    assert.equal(adm2ListUsers.status, 200);

    // Unlike a test admin, adm2 CAN create, update, and delete real clients
    const adm2CreateClient = await harness.call(
      adminUsersPost,
      'https://app.buffetech.com.br/api/admin/users',
      {
        token: adm2Token,
        body: {
          name: 'Cliente Criado Pelo Adm2',
          email: 'cliente.do.adm2@buffetech.com.br',
          role: 'client',
        },
      }
    );
    assert.equal(adm2CreateClient.status, 201);
    const createdClientId = String((adm2CreateClient.data.user as { id: string }).id);

    const adm2PatchClient = await harness.call(
      adminUsersPatch,
      'https://app.buffetech.com.br/api/admin/users',
      {
        method: 'PATCH',
        token: adm2Token,
        body: { userId: createdClientId, name: 'Cliente Editado Pelo Adm2' },
      }
    );
    assert.equal(adm2PatchClient.status, 200);

    const adm2DelClient = await harness.call(
      adminUsersDelete,
      'https://app.buffetech.com.br/api/admin/users',
      {
        method: 'DELETE',
        token: adm2Token,
        body: { userId: createdClientId },
      }
    );
    assert.equal(adm2DelClient.status, 200);

    // Founder-only boundaries MUST all return HTTP 403 for adm2
    const adm2PatchFounder = await harness.call(
      adminUsersPatch,
      'https://app.buffetech.com.br/api/admin/users',
      {
        method: 'PATCH',
        token: adm2Token,
        body: { userId: founderRow.id, subscriptionStatus: 'SUSPENSA' },
      }
    );
    assert.equal(adm2PatchFounder.status, 403);

    const adm2DelFounder = await harness.call(
      adminUsersDelete,
      'https://app.buffetech.com.br/api/admin/users',
      {
        method: 'DELETE',
        token: adm2Token,
        body: { userId: founderRow.id },
      }
    );
    assert.equal(adm2DelFounder.status, 403);

    const adm2Diag = await harness.call(
      configDiagnosticsGet,
      'https://app.buffetech.com.br/api/admin/config-diagnostics',
      { method: 'GET', token: adm2Token }
    );
    assert.equal(adm2Diag.status, 403);

    const adm2PurgeNow = await harness.call(
      purgeNowPost,
      'https://app.buffetech.com.br/api/admin/deleted-companies/comp-fake/purge-now',
      {
        token: adm2Token,
        params: { id: 'comp-fake' },
        body: { confirmed: true },
      }
    );
    assert.equal(adm2PurgeNow.status, 403);

    const adm2TestAdmins = await harness.call(
      testAdminsGet,
      'https://app.buffetech.com.br/api/admin/test-admins',
      { method: 'GET', token: adm2Token }
    );
    assert.equal(adm2TestAdmins.status, 403);

    const adm2Sovereignty = await harness.call(
      sovereigntyGet,
      'https://app.buffetech.com.br/api/admin/sovereignty',
      { method: 'GET', token: adm2Token }
    );
    assert.equal(adm2Sovereignty.status, 403);

    // Founder inventory shows adm2 as real master_admin (isTest: false, NOT in testAdmins, with lastLoginAt)
    const founderInv = await harness.call(
      testAdminsGet,
      'https://app.buffetech.com.br/api/admin/test-admins',
      { method: 'GET', token: founderTrustedToken }
    );
    assert.equal(founderInv.status, 200);
    const invEntries = founderInv.data.adminInventory as Array<{
      id: string;
      email: string;
      isTest: boolean;
      testExpiresAt: string | null;
      totpEnabled: boolean;
      lastLoginAt: string | null;
    }>;
    const testEntries = founderInv.data.testAdmins as Array<{ email: string }>;
    const adm2Inv = invEntries.find((a) => a.email === 'adm2.adm@buffetech.com.br');
    assert.ok(adm2Inv);
    assert.equal(adm2Inv.isTest, false);
    assert.equal(adm2Inv.testExpiresAt, null);
    assert.equal(adm2Inv.totpEnabled, true);
    assert.ok(adm2Inv.lastLoginAt);
    assert.ok(!testEntries.some((a) => a.email === 'adm2.adm@buffetech.com.br'));

    // Scenario 6: Deactivate adm2 invalidates JWT + blocks login + revokes trusted devices; Reactivate restores login
    const adm2Jar = new TestCookieJar();
    const adm2TrustVerify = await harness.call(
      totpVerifyPost,
      'https://app.buffetech.com.br/api/auth/totp-verify',
      {
        token: String(adm2SecondBrowserLogin.data.token),
        body: {
          code: await freshTotpForTest(harness.db, 'adm2.adm@buffetech.com.br', adm2TotpSecret),
          trustMode: '30_days',
        },
      }
    );
    assert.equal(adm2TrustVerify.status, 200);
    adm2Jar.applySetCookies(adm2TrustVerify.setCookies);
    const adm2LiveToken = String(adm2TrustVerify.data.token);

    const tdBeforeDeact = await harness.db
      .prepare(`SELECT COUNT(*) AS cnt FROM trusted_devices WHERE user_id = ? AND revoked_at IS NULL`)
      .bind(adm2Dto.id)
      .first<{ cnt: number }>();
    assert.equal(tdBeforeDeact?.cnt, 1);

    const deactAdm2 = await harness.call(
      sovereigntyPost,
      'https://app.buffetech.com.br/api/admin/sovereignty',
      {
        token: founderTrustedToken,
        body: {
          action: 'TOGGLE_MASTER_STATUS',
          targetUserId: adm2Dto.id,
          totpCode: await freshTotpForTest(
            harness.db,
            'willian.correia@buffetech.com.br',
            founder.totpSecret
          ),
        },
      }
    );
    assert.equal(deactAdm2.status, 200);

    // Active JWT is immediately blocked while suspended (403 ACCOUNT_SUSPENDED), login blocked (403), trusted devices revoked (0)
    const jwtWhileSuspended = await harness.call(
      adminUsersGet,
      'https://app.buffetech.com.br/api/admin/users',
      { method: 'GET', token: adm2LiveToken }
    );
    assert.equal(jwtWhileSuspended.status, 403);
    assert.equal(jwtWhileSuspended.data.code, 'ACCOUNT_SUSPENDED');
    const loginWhileSuspended = await harness.call(
      loginPost,
      'https://app.buffetech.com.br/api/auth/login',
      {
        cookie: adm2Jar.header(),
        body: {
          email: 'adm2.adm@buffetech.com.br',
          password: adm2PersonalPass,
          robotProof: await harness.solveRobot('login'),
        },
      }
    );
    assert.equal(loginWhileSuspended.status, 403);
    const tdAfterDeact = await harness.db
      .prepare(`SELECT COUNT(*) AS cnt FROM trusted_devices WHERE user_id = ? AND revoked_at IS NULL`)
      .bind(adm2Dto.id)
      .first<{ cnt: number }>();
    assert.equal(tdAfterDeact?.cnt, 0);

    // Reactivate adm2 -> old JWT STILL revoked (401); fresh login restores access (TOTP_CHALLENGE because trusted device was revoked)
    const reactAdm2 = await harness.call(
      sovereigntyPost,
      'https://app.buffetech.com.br/api/admin/sovereignty',
      {
        token: founderTrustedToken,
        body: {
          action: 'TOGGLE_MASTER_STATUS',
          targetUserId: adm2Dto.id,
          totpCode: await freshTotpForTest(
            harness.db,
            'willian.correia@buffetech.com.br',
            founder.totpSecret
          ),
        },
      }
    );
    assert.equal(reactAdm2.status, 200);

    const oldJwtAfterReact = await harness.call(
      adminUsersGet,
      'https://app.buffetech.com.br/api/admin/users',
      { method: 'GET', token: adm2LiveToken }
    );
    assert.equal(oldJwtAfterReact.status, 401);

    const loginAfterReact = await harness.call(
      loginPost,
      'https://app.buffetech.com.br/api/auth/login',
      {
        cookie: adm2Jar.header(),
        body: {
          email: 'adm2.adm@buffetech.com.br',
          password: adm2PersonalPass,
          robotProof: await harness.solveRobot('login'),
        },
      }
    );
    assert.equal(loginAfterReact.status, 200);
    assert.equal(loginAfterReact.data.authStage, 'TOTP_CHALLENGE');

    const adm2TrustAgain = await harness.call(
      totpVerifyPost,
      'https://app.buffetech.com.br/api/auth/totp-verify',
      {
        token: String(loginAfterReact.data.token),
        body: {
          code: await freshTotpForTest(harness.db, 'adm2.adm@buffetech.com.br', adm2TotpSecret),
          trustMode: 'permanent',
        },
      }
    );
    assert.equal(adm2TrustAgain.status, 200);
    const adm2TokenBeforeRegen = String(adm2TrustAgain.data.token);

    // Scenario 7: Regenerate temp password requires confirmed=true + fresh Founder TOTP; wipes 2FA/recovery/trusted devices + forces new onboarding
    const regenNoTotp = await harness.call(
      sovereigntyPost,
      'https://app.buffetech.com.br/api/admin/sovereignty',
      {
        token: founderTrustedToken,
        body: {
          action: 'REGENERATE_TEMP_PASSWORD',
          targetUserId: adm2Dto.id,
          confirmed: true,
        },
      }
    );
    assert.equal(regenNoTotp.status, 403);
    assert.equal(regenNoTotp.data.code, 'TOTP_STEP_UP_REQUIRED');

    const regenNoConfirm = await harness.call(
      sovereigntyPost,
      'https://app.buffetech.com.br/api/admin/sovereignty',
      {
        token: founderTrustedToken,
        body: {
          action: 'REGENERATE_TEMP_PASSWORD',
          targetUserId: adm2Dto.id,
          totpCode: await freshTotpForTest(
            harness.db,
            'willian.correia@buffetech.com.br',
            founder.totpSecret
          ),
        },
      }
    );
    assert.equal(regenNoConfirm.status, 400);
    assert.equal(regenNoConfirm.data.code, 'CONFIRMATION_REQUIRED');

    const regenOk = await harness.call(
      sovereigntyPost,
      'https://app.buffetech.com.br/api/admin/sovereignty',
      {
        token: founderTrustedToken,
        body: {
          action: 'REGENERATE_TEMP_PASSWORD',
          targetUserId: adm2Dto.id,
          confirmed: true,
          totpCode: await freshTotpForTest(
            harness.db,
            'willian.correia@buffetech.com.br',
            founder.totpSecret
          ),
        },
      }
    );
    assert.equal(regenOk.status, 200);
    const adm2TempPass2 = String(regenOk.data.provisionalPassword);
    assert.ok(adm2TempPass2.length >= 12 && adm2TempPass2 !== adm2TempPass1);

    // Active JWT invalidated (401); D1 cleared trusted devices, recovery codes, TOTP secret, and reset to PENDENTE_PRIMEIRO_ACESSO
    assert.equal(
      (
        await harness.call(adminUsersGet, 'https://app.buffetech.com.br/api/admin/users', {
          method: 'GET',
          token: adm2TokenBeforeRegen,
        })
      ).status,
      401
    );
    const adm2AfterRegen = await harness.db
      .prepare(
        `SELECT totp_enabled, totp_secret_enc, must_change_password, subscription_status
         FROM users WHERE id = ?`
      )
      .bind(adm2Dto.id)
      .first<{
        totp_enabled: number;
        totp_secret_enc: string | null;
        must_change_password: number;
        subscription_status: string;
      }>();
    assert.equal(adm2AfterRegen?.totp_enabled, 0);
    assert.equal(adm2AfterRegen?.totp_secret_enc, null);
    assert.equal(adm2AfterRegen?.must_change_password, 1);
    assert.equal(adm2AfterRegen?.subscription_status, 'PENDENTE_PRIMEIRO_ACESSO');

    const adm2TdAfterRegen = await harness.db
      .prepare(`SELECT COUNT(*) AS cnt FROM trusted_devices WHERE user_id = ? AND revoked_at IS NULL`)
      .bind(adm2Dto.id)
      .first<{ cnt: number }>();
    assert.equal(adm2TdAfterRegen?.cnt, 0);

    const adm2RcAfterRegen = await harness.db
      .prepare(`SELECT COUNT(*) AS cnt FROM recovery_codes WHERE user_id = ?`)
      .bind(adm2Dto.id)
      .first<{ cnt: number }>();
    assert.equal(adm2RcAfterRegen?.cnt, 0);

    // Login with new temp password forces full onboarding again
    const adm2LoginAfterRegen = await harness.call(
      loginPost,
      'https://app.buffetech.com.br/api/auth/login',
      {
        body: {
          email: 'adm2.adm@buffetech.com.br',
          password: adm2TempPass2,
          robotProof: await harness.solveRobot('login'),
        },
      }
    );
    assert.equal(adm2LoginAfterRegen.status, 200);
    assert.equal(adm2LoginAfterRegen.data.authStage, 'ONBOARDING');
    assert.deepEqual(adm2LoginAfterRegen.data.pendingSteps, {
      mustChangePassword: true,
      mustSetupTotp: true,
    });

    // Scenario 8: Confirmed deletion of adm2 + Founder immutability (403)
    const delFounderAttempt = await harness.call(
      sovereigntyPost,
      'https://app.buffetech.com.br/api/admin/sovereignty',
      {
        token: founderTrustedToken,
        body: {
          action: 'DELETE_MASTER_ADMIN',
          targetUserId: founderRow.id,
          confirmed: true,
          totpCode: await freshTotpForTest(
            harness.db,
            'willian.correia@buffetech.com.br',
            founder.totpSecret
          ),
        },
      }
    );
    assert.equal(delFounderAttempt.status, 403);
    assert.equal(delFounderAttempt.data.code, 'FOUNDER_IMMUTABLE');

    const delAdm2NoTotp = await harness.call(
      sovereigntyPost,
      'https://app.buffetech.com.br/api/admin/sovereignty',
      {
        token: founderTrustedToken,
        body: {
          action: 'DELETE_MASTER_ADMIN',
          targetUserId: adm2Dto.id,
          confirmed: true,
        },
      }
    );
    assert.equal(delAdm2NoTotp.status, 403);
    assert.equal(delAdm2NoTotp.data.code, 'TOTP_STEP_UP_REQUIRED');

    const delAdm2NoConfirm = await harness.call(
      sovereigntyPost,
      'https://app.buffetech.com.br/api/admin/sovereignty',
      {
        token: founderTrustedToken,
        body: {
          action: 'DELETE_MASTER_ADMIN',
          targetUserId: adm2Dto.id,
          totpCode: await freshTotpForTest(
            harness.db,
            'willian.correia@buffetech.com.br',
            founder.totpSecret
          ),
        },
      }
    );
    assert.equal(delAdm2NoConfirm.status, 400);
    assert.equal(delAdm2NoConfirm.data.code, 'CONFIRMATION_REQUIRED');

    const delAdm2Ok = await harness.call(
      sovereigntyPost,
      'https://app.buffetech.com.br/api/admin/sovereignty',
      {
        token: founderTrustedToken,
        body: {
          action: 'DELETE_MASTER_ADMIN',
          targetUserId: adm2Dto.id,
          confirmed: true,
          totpCode: await freshTotpForTest(
            harness.db,
            'willian.correia@buffetech.com.br',
            founder.totpSecret
          ),
        },
      }
    );
    assert.equal(delAdm2Ok.status, 200);
    assert.equal(delAdm2Ok.data.deleted, true);

    const remainingAdm2 = await harness.db
      .prepare(`SELECT COUNT(*) AS cnt FROM users WHERE id = ?`)
      .bind(adm2Dto.id)
      .first<{ cnt: number }>();
    assert.equal(remainingAdm2?.cnt, 0);

    const delAudit = await harness.db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM admin_audit_logs WHERE action = 'DELETE_MASTER_ADMIN' AND target_user_id = ?`
      )
      .bind(adm2Dto.id)
      .first<{ cnt: number }>();
    assert.equal(delAudit?.cnt, 1);

    const loginAfterDel = await harness.call(
      loginPost,
      'https://app.buffetech.com.br/api/auth/login',
      {
        body: {
          email: 'adm2.adm@buffetech.com.br',
          password: adm2TempPass2,
          robotProof: await harness.solveRobot('login'),
        },
      }
    );
    assert.equal(loginAfterDel.status, 401);
  } finally {
    harness.restore();
  }
});

test('26. PF/PJ test data generator: RBAC (founder + real master_admin only; 403 client & test_admin; 401 unauth), idempotent generate/recreate, PF vs PJ coherence, real-only KPI default, zero external sends, and safe TOTP-gated deletion preserving real data', async () => {
  const harness = createTestHarness();
  try {
    // 0) Activate founder + real master_admin + create a test_admin (is_test=1) + create a regular client
    const founder = await activateAdminWithTotp(
      harness,
      'willian.correia@buffetech.com.br',
      'TestFounderInit#2026!'
    );
    const master = await activateAdminWithTotp(
      harness,
      'adm.mestre@buffetech.com.br',
      'TestMasterInit#2026!'
    );

    // Founder creates a test_admin (is_test = 1)
    const testAdminRes = await harness.call(
      testAdminsPost,
      'https://app.buffetech.com.br/api/admin/test-admins',
      {
        token: founder.token,
        body: {
          name: 'Admin Teste Isolado',
          email: 'teste.adm.isolado@buffetech.com.br',
          validity: '30d',
          totpCode: await freshTotpForTest(
            harness.db,
            'willian.correia@buffetech.com.br',
            founder.totpSecret
          ),
        },
      }
    );
    assert.equal(testAdminRes.status, 201);
    const testAdmin = await activateAdminWithTotp(
      harness,
      'teste.adm.isolado@buffetech.com.br',
      String(testAdminRes.data.provisionalPassword)
    );

    // Founder creates a common client
    const clientCreate = await harness.call(
      adminUsersPost,
      'https://app.buffetech.com.br/api/admin/users',
      {
        token: founder.token,
        body: {
          name: 'Cliente Real Comum',
          email: 'cliente.real.comum@buffetreal.com.br',
          companyName: 'Buffet Cliente Real',
        },
      }
    );
    assert.equal(clientCreate.status, 201);
    const commonClient = await activateAdminWithTotp(
      harness,
      'cliente.real.comum@buffetreal.com.br',
      String(clientCreate.data.provisionalPassword)
    );

    // Create a REAL control company with a SIMILAR name ("TESTE REAL Controle LTDA") + real client + real event
    const realCompanyCreate = await harness.call(
      companiesPost,
      'https://app.buffetech.com.br/api/companies',
      {
        token: founder.token,
        body: {
          type: 'PJ',
          legalName: 'TESTE REAL CONTROLE BUFFET LTDA',
          tradeName: 'TESTE REAL Controle LTDA',
          cnpj: '11.222.333/0001-81',
          taxRegime: 'SIMPLES_NACIONAL',
          whatsapp: '(11) 98888-7777',
          cityState: 'São Paulo/SP',
          pixKey: 'financeiro@buffetreal.com.br',
        },
      }
    );
    assert.equal(realCompanyCreate.status, 201);
    const realCompanyId = String((realCompanyCreate.data.company as { id: string }).id);
    const founderRow = await harness.db
      .prepare(`SELECT id, tenant_id FROM users WHERE email = ?`)
      .bind('willian.correia@buffetech.com.br')
      .first<{ id: string; tenant_id: string }>();
    assert.ok(founderRow?.tenant_id && founderRow?.id);

    const nowIso = new Date().toISOString();
    await harness.db
      .prepare(
        `INSERT INTO clients (id, tenant_id, owner_id, company_id, name, person_type, document, email, whatsapp, is_test_data, created_at, updated_at)
         VALUES ('cli_real_ctrl_1', ?, ?, ?, 'TESTE REAL Cliente Controle', 'PF', '123.456.789-01', 'real@buffetreal.com.br', '(11) 97777-6666', 0, ?, ?)`
      )
      .bind(founderRow.tenant_id, founderRow.id, realCompanyId, nowIso, nowIso)
      .run();
    await harness.db
      .prepare(
        `INSERT INTO events (id, tenant_id, owner_id, company_id, client_id, title, event_type, event_date, guests_count, location, estimated_value, status, is_test_data, created_at, updated_at)
         VALUES ('evt_real_ctrl_1', ?, ?, ?, 'cli_real_ctrl_1', 'TESTE REAL Evento Controle', 'Corporativo', '2027-06-15', 150, 'Espaço Real', 45000, 'CONFIRMADO', 0, ?, ?)`
      )
      .bind(founderRow.tenant_id, founderRow.id, realCompanyId, nowIso, nowIso)
      .run();

    // =========================================================================
    // TEST 1: Founder generates PF/PJ test data -> creates 2 separated ops (PF + PJ),
    // marks all 9 D1 tables with is_test_data=1 + test_batch_id; clicking again is idempotent!
    // =========================================================================
    const gen1 = await harness.call(
      testDataPost,
      'https://app.buffetech.com.br/api/admin/test-data',
      {
        token: founder.token,
        body: { mode: 'generate' },
      }
    );
    assert.equal(gen1.status, 201);
    assert.equal(gen1.data.created, true);
    assert.equal(gen1.data.alreadyExists, false);
    const batchId1 = String(gen1.data.batchId);
    assert.ok(batchId1.startsWith('tbatch-'));

    const status1 = gen1.data.status as {
      exists: boolean;
      batchId: string;
      totalMarkedRecords: number;
      byOperation: {
        pf: { companyId: string; clients: number; clientsPF: number; clientsPJ: number; events: number; charges: number; expenses: number; contracts: number; proposals: number; inventoryItems: number; freelancers: number };
        pj: { companyId: string; clients: number; clientsPF: number; clientsPJ: number; events: number; charges: number; expenses: number; contracts: number; proposals: number; inventoryItems: number; freelancers: number };
      };
      byModule: Record<string, number>;
      kpis: {
        pf: { eventsCount: number; estimatedEventsValue: number; chargesPaidTotal: number; chargesPendingTotal: number; chargesOverdueTotal: number; expensesTotal: number };
        pj: { eventsCount: number; estimatedEventsValue: number; chargesPaidTotal: number; chargesPendingTotal: number; chargesOverdueTotal: number; expensesTotal: number };
      };
    };
    assert.equal(status1.exists, true);
    assert.equal(status1.totalMarkedRecords, 78);
    assert.equal(status1.byOperation.pf.clients, 6);
    assert.equal(status1.byOperation.pf.clientsPF, 3);
    assert.equal(status1.byOperation.pf.clientsPJ, 3);
    assert.equal(status1.byOperation.pj.clients, 6);
    assert.equal(status1.byOperation.pj.clientsPF, 3);
    assert.equal(status1.byOperation.pj.clientsPJ, 3);
    assert.notEqual(status1.byOperation.pf.companyId, status1.byOperation.pj.companyId);

    // Every single one of the 9 D1 tables must have marked rows with is_test_data=1 and test_batch_id=batchId1
    for (const table of TEST_DATA_TABLES) {
      const row = await harness.db
        .prepare(`SELECT COUNT(*) AS cnt FROM ${table} WHERE is_test_data = 1 AND test_batch_id = ?`)
        .bind(batchId1)
        .first<{ cnt: number }>();
      assert.ok(Number(row?.cnt ?? 0) >= 2, `Table ${table} must have marked test rows`);
    }

    // Idempotent second call (`mode: 'generate'`) -> HTTP 200 alreadyExists: true, ZERO duplicates
    const genIdempotent = await harness.call(
      testDataPost,
      'https://app.buffetech.com.br/api/admin/test-data',
      {
        token: founder.token,
        body: { mode: 'generate' },
      }
    );
    assert.equal(genIdempotent.status, 200);
    assert.equal(genIdempotent.data.alreadyExists, true);
    assert.equal(genIdempotent.data.created, false);
    assert.equal((genIdempotent.data.status as { totalMarkedRecords: number }).totalMarkedRecords, 78);

    // =========================================================================
    // TEST 2: RBAC — Real master_admin sees & uses it (200); client & test_admin get 403 + audit;
    // unauthenticated gets 401; GET /api/companies hides test ops from client & test_admin
    // =========================================================================
    const unauthRes = await harness.call(
      testDataGet,
      'https://app.buffetech.com.br/api/admin/test-data',
      { method: 'GET' }
    );
    assert.equal(unauthRes.status, 401);

    const masterGetRes = await harness.call(
      testDataGet,
      'https://app.buffetech.com.br/api/admin/test-data?includeData=1',
      { method: 'GET', token: master.token }
    );
    assert.equal(masterGetRes.status, 200);
    assert.equal((masterGetRes.data.status as { exists: boolean }).exists, true);

    const masterCompanies = await harness.call(
      companiesGet,
      'https://app.buffetech.com.br/api/companies',
      { method: 'GET', token: master.token }
    );
    assert.equal(masterCompanies.status, 200);
    const masterList = masterCompanies.data.companies as Array<{ isTestData?: boolean; testKind?: string }>;
    assert.equal(masterList.filter((c) => c.isTestData).length, 2);

    // Common client -> 403 + audit log, and 0 test companies in GET /api/companies
    const clientDenied = await harness.call(
      testDataGet,
      'https://app.buffetech.com.br/api/admin/test-data',
      { method: 'GET', token: commonClient.token }
    );
    assert.equal(clientDenied.status, 403);
    assert.equal(clientDenied.data.code, 'REAL_ADMIN_ONLY');

    const clientCompanies = await harness.call(
      companiesGet,
      'https://app.buffetech.com.br/api/companies',
      { method: 'GET', token: commonClient.token }
    );
    assert.equal(clientCompanies.status, 200);
    assert.equal(
      (clientCompanies.data.companies as Array<{ isTestData?: boolean }>).filter((c) => c.isTestData)
        .length,
      0
    );

    // Test admin (is_test = 1) -> 403 on GET, POST, DELETE + audit log, and 0 test companies in GET /api/companies
    const testAdminGetDenied = await harness.call(
      testDataGet,
      'https://app.buffetech.com.br/api/admin/test-data',
      { method: 'GET', token: testAdmin.token }
    );
    assert.equal(testAdminGetDenied.status, 403);
    assert.equal(testAdminGetDenied.data.code, 'REAL_ADMIN_ONLY');

    const testAdminPostDenied = await harness.call(
      testDataPost,
      'https://app.buffetech.com.br/api/admin/test-data',
      { token: testAdmin.token, body: { mode: 'generate' } }
    );
    assert.equal(testAdminPostDenied.status, 403);

    const testAdminCompanies = await harness.call(
      companiesGet,
      'https://app.buffetech.com.br/api/companies',
      { method: 'GET', token: testAdmin.token }
    );
    assert.equal(testAdminCompanies.status, 200);
    assert.equal(
      (testAdminCompanies.data.companies as Array<{ isTestData?: boolean }>).filter((c) => c.isTestData)
        .length,
      0
    );

    const deniedLogs = await harness.db
      .prepare(`SELECT COUNT(*) AS cnt FROM admin_audit_logs WHERE action = 'TEST_DATA_ACCESS_DENIED'`)
      .first<{ cnt: number }>();
    assert.ok(Number(deniedLogs?.cnt ?? 0) >= 3);

    // =========================================================================
    // TEST 3 & 4: PF vs PJ differentiation (CPF vs CNPJ + Razão Social) across operations,
    // clients, contracts, charges, and coherent KPI totals
    // =========================================================================
    const bundle = masterGetRes.data.bundle as {
      companies: Array<{ id: string; type: 'PF' | 'PJ'; cpf?: string; cnpj?: string; legalName?: string; isTestData: boolean; testKind: 'PF' | 'PJ' }>;
      clients: Array<{ id: string; companyId: string; personType: 'PF' | 'PJ'; document: string; legalName?: string; email: string }>;
      events: Array<{ id: string; companyId: string; status: string; estimatedValue: number }>;
      charges: Array<{ id: string; companyId: string; status: string; grossAmount: number; gatewayChargeId: string; paymentLink: string; clientDocument: string; clientPersonType: 'PF' | 'PJ'; isTestData: boolean }>;
      expenses: Array<{ id: string; companyId: string; amount: number; isTestData: boolean }>;
      contracts: Array<{ id: string; companyId: string; clientDocument: string; clientPersonType: 'PF' | 'PJ'; clientLegalName?: string; status: string }>;
      proposals: Array<{ id: string; companyId: string; status: string; totalValue: number }>;
    };
    assert.ok(bundle);
    const pfComp = bundle.companies.find((c) => c.type === 'PF');
    const pjComp = bundle.companies.find((c) => c.type === 'PJ');
    assert.ok(pfComp?.cpf && /^\d{3}\.\d{3}\.\d{3}-\d{2}$/.test(pfComp.cpf));
    assert.ok(pjComp?.cnpj && /^\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}$/.test(pjComp.cnpj));
    assert.ok(pjComp?.legalName && pjComp.legalName.includes('LTDA'));

    // PF clients have CPF & @exemplo.invalid; PJ clients have CNPJ, legalName (Razão Social) & @exemplo.invalid
    const pfClients = bundle.clients.filter((c) => c.personType === 'PF');
    const pjClients = bundle.clients.filter((c) => c.personType === 'PJ');
    assert.equal(pfClients.length, 6);
    assert.equal(pjClients.length, 6);
    for (const c of pfClients) {
      assert.match(c.document, /^\d{3}\.\d{3}\.\d{3}-\d{2}$/);
      assert.match(c.email, /@exemplo\.invalid$/);
    }
    for (const c of pjClients) {
      assert.match(c.document, /^\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}$/);
      assert.ok(c.legalName && c.legalName.length > 5);
      assert.match(c.email, /@exemplo\.invalid$/);
    }

    // Contracts & charges carry PF/PJ document metadata coherently
    assert.equal(bundle.contracts.length, 8);
    assert.ok(bundle.contracts.some((ct) => ct.clientPersonType === 'PF' && /^\d{3}\./.test(ct.clientDocument)));
    assert.ok(bundle.contracts.some((ct) => ct.clientPersonType === 'PJ' && ct.clientLegalName));

    // KPI coherence: status1.kpis.pf matches exact sum of PF charges & expenses
    const pfChargesPaidSum = bundle.charges
      .filter((c) => c.companyId === pfComp!.id && c.status === 'PAGO')
      .reduce((s, c) => s + c.grossAmount, 0);
    const pjChargesPaidSum = bundle.charges
      .filter((c) => c.companyId === pjComp!.id && c.status === 'PAGO')
      .reduce((s, c) => s + c.grossAmount, 0);
    assert.equal(status1.kpis.pf.chargesPaidTotal, pfChargesPaidSum);
    assert.equal(status1.kpis.pj.chargesPaidTotal, pjChargesPaidSum);
    assert.ok(status1.kpis.pj.chargesPaidTotal > status1.kpis.pf.chargesPaidTotal);

    // =========================================================================
    // TEST 5: ZERO external sends — 0 emails, 0 email queue rows, internal-only charge IDs & empty paymentLink
    // =========================================================================
    assert.equal(harness.sentEmails.length, 0);
    const emailQueueCount = await harness.db
      .prepare(`SELECT COUNT(*) AS cnt FROM email_delivery_queue`)
      .first<{ cnt: number }>();
    assert.equal(Number(emailQueueCount?.cnt ?? 0), 0);
    for (const ch of bundle.charges) {
      assert.match(ch.gatewayChargeId, /^TEST_INTERNAL_/);
      assert.equal(ch.paymentLink, '');
    }

    // =========================================================================
    // TEST 6: Recreate mode replaces old batch with new batchId without duplicating & without touching real data
    // =========================================================================
    const recreateRes = await harness.call(
      testDataPost,
      'https://app.buffetech.com.br/api/admin/test-data',
      {
        token: master.token,
        body: { mode: 'recreate' },
      }
    );
    assert.equal(recreateRes.status, 201);
    assert.equal(recreateRes.data.recreated, true);
    assert.equal(recreateRes.data.previousRemoved, 78);
    assert.notEqual(recreateRes.data.batchId, batchId1);
    assert.equal((recreateRes.data.status as { totalMarkedRecords: number }).totalMarkedRecords, 78);

    // =========================================================================
    // TEST 7 & 8: Deletion requires EXACT phrase + current 6-digit TOTP (even on trusted device),
    // deletes ONLY is_test_data=1 across all 9 tables, preserves real control records, and logs audit
    // =========================================================================
    // Create a trusted device for founder and login via trusted device to prove TOTP is STILL required
    const founderPass = 'TestFounderInit#2026!Updated99';
    const jar = new TestCookieJar();
    const l1 = await harness.call(loginPost, 'https://app.buffetech.com.br/api/auth/login', {
      body: {
        email: 'willian.correia@buffetech.com.br',
        password: founderPass,
        robotProof: await harness.solveRobot('login'),
      },
    });
    const v1 = await harness.call(
      totpVerifyPost,
      'https://app.buffetech.com.br/api/auth/totp-verify',
      {
        token: String(l1.data.token),
        body: {
          code: await freshTotpForTest(
            harness.db,
            'willian.correia@buffetech.com.br',
            founder.totpSecret
          ),
          trustMode: '30_days',
        },
      }
    );
    jar.applySetCookies(v1.setCookies);
    const lTrusted = await harness.call(loginPost, 'https://app.buffetech.com.br/api/auth/login', {
      cookie: jar.header(),
      body: {
        email: 'willian.correia@buffetech.com.br',
        password: founderPass,
        robotProof: await harness.solveRobot('login'),
      },
    });
    assert.equal(lTrusted.data.trustedDeviceUsed, true);
    const trustedToken = String(lTrusted.data.token);

    // Wrong confirmation phrase -> 400
    const delWrongPhrase = await harness.call(
      testDataDelete,
      'https://app.buffetech.com.br/api/admin/test-data',
      {
        method: 'DELETE',
        token: trustedToken,
        body: {
          confirmationText: 'APAGAR TUDO',
          totpCode: await freshTotpForTest(
            harness.db,
            'willian.correia@buffetech.com.br',
            founder.totpSecret
          ),
        },
      }
    );
    assert.equal(delWrongPhrase.status, 400);
    assert.equal(delWrongPhrase.data.code, 'CONFIRMATION_REQUIRED');

    // Missing TOTP even on trusted device -> 403
    const delNoTotp = await harness.call(
      testDataDelete,
      'https://app.buffetech.com.br/api/admin/test-data',
      {
        method: 'DELETE',
        token: trustedToken,
        body: {
          confirmationText: 'APAGAR DADOS DE TESTE',
        },
      }
    );
    assert.equal(delNoTotp.status, 403);
    assert.equal(delNoTotp.data.code, 'TOTP_STEP_UP_REQUIRED');

    // Valid phrase + fresh 6-digit TOTP -> 200, removes all 78 marked records
    const delOk = await harness.call(
      testDataDelete,
      'https://app.buffetech.com.br/api/admin/test-data',
      {
        method: 'DELETE',
        token: trustedToken,
        body: {
          confirmationText: 'APAGAR DADOS DE TESTE',
          totpCode: await freshTotpForTest(
            harness.db,
            'willian.correia@buffetech.com.br',
            founder.totpSecret
          ),
        },
      }
    );
    assert.equal(delOk.status, 200);
    assert.equal(delOk.data.deleted, true);
    assert.equal(delOk.data.totalRemoved, 78);
    assert.equal((delOk.data.status as { exists: boolean }).exists, false);

    // Confirm ZERO marked records remain in all 9 tables
    for (const table of TEST_DATA_TABLES) {
      const rem = await harness.db
        .prepare(`SELECT COUNT(*) AS cnt FROM ${table} WHERE is_test_data = 1`)
        .first<{ cnt: number }>();
      assert.equal(Number(rem?.cnt ?? 0), 0, `Table ${table} must have 0 test rows after delete`);
    }

    // Confirm REAL control records ("TESTE REAL ...") are 100% preserved untouched
    const realCompStill = await harness.db
      .prepare(`SELECT id, trade_name FROM companies WHERE id = ? AND deleted_at IS NULL`)
      .bind(realCompanyId)
      .first<{ id: string; trade_name: string }>();
    assert.equal(realCompStill?.trade_name, 'TESTE REAL Controle LTDA');

    const realClientStill = await harness.db
      .prepare(`SELECT name FROM clients WHERE id = 'cli_real_ctrl_1'`)
      .first<{ name: string }>();
    assert.equal(realClientStill?.name, 'TESTE REAL Cliente Controle');

    const realEventStill = await harness.db
      .prepare(`SELECT title FROM events WHERE id = 'evt_real_ctrl_1'`)
      .first<{ title: string }>();
    assert.equal(realEventStill?.title, 'TESTE REAL Evento Controle');

    // Audit log recorded TEST_DATA_GENERATED, TEST_DATA_RECREATED, TEST_DATA_DELETED without personal data
    const auditActions = await harness.db
      .prepare(
        `SELECT action, detail FROM admin_audit_logs
         WHERE action IN ('TEST_DATA_GENERATED', 'TEST_DATA_RECREATED', 'TEST_DATA_DELETED')`
      )
      .all<{ action: string; detail: string }>();
    const actionSet = new Set(auditActions.results.map((r) => r.action));
    assert.equal(actionSet.has('TEST_DATA_GENERATED'), true);
    assert.equal(actionSet.has('TEST_DATA_RECREATED'), true);
    assert.equal(actionSet.has('TEST_DATA_DELETED'), true);
    for (const entry of auditActions.results) {
      assert.doesNotMatch(entry.detail, /exemplo\.invalid|\d{3}\.\d{3}\.\d{3}-\d{2}/);
    }

    // =========================================================================
    // TEST 9: Re-generating after clean deletion succeeds with a fresh batchId
    // =========================================================================
    const genAfterDelete = await harness.call(
      testDataPost,
      'https://app.buffetech.com.br/api/admin/test-data',
      {
        token: founder.token,
        body: { mode: 'generate' },
      }
    );
    assert.equal(genAfterDelete.status, 201);
    assert.equal(genAfterDelete.data.created, true);
    assert.equal((genAfterDelete.data.status as { totalMarkedRecords: number }).totalMarkedRecords, 78);
  } finally {
    harness.restore();
  }
});






