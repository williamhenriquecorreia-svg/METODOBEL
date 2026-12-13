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
import { generateTotpAtStep } from '../functions/api/_lib/totp';
import { onRequestGet as publicConfigGet } from '../functions/api/public-config';
import { onRequestGet as loginGet, onRequestPost as loginPost } from '../functions/api/auth/login';
import { onRequestPost as changePasswordPost } from '../functions/api/auth/change-password';
import { onRequestPost as totpSetupPost } from '../functions/api/auth/totp-setup';
import { onRequestPost as totpActivatePost } from '../functions/api/auth/totp-activate';
import { onRequestPost as totpVerifyPost } from '../functions/api/auth/totp-verify';
import { onRequestPost as forgotPasswordPost } from '../functions/api/auth/forgot-password';
import { onRequestPost as resetPasswordPost } from '../functions/api/auth/reset-password';
import {
  onRequestGet as adminUsersGet,
  onRequestPost as adminUsersPost,
  onRequestPatch as adminUsersPatch,
} from '../functions/api/admin/users';
import { onRequestGet as sovereigntyGet } from '../functions/api/admin/sovereignty';
import { onRequestPost as splitChargePost } from '../functions/api/payments/create-split-charge';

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

interface MockTurnstileState {
  success: boolean;
  action?: string;
  hostname?: string;
}

function createTestHarness(options?: { withEmailApiKey?: boolean }) {
  resetBootstrapCacheForTests();
  const db = new InMemoryD1Database();
  const sentEmails: Array<{ to: string[]; subject: string; html: string; from: string }> = [];
  let turnstileOverride: ((token: string) => MockTurnstileState) | null = null;

  const env: Env = {
    DB: db,
    JWT_SECRET: 'test-jwt-secret-buffetech-64chars-000111222333444555666777888999',
    TOTP_ENCRYPTION_KEY: 'test-totp-aes-gcm-key-buffetech-32bytes-minimum',
    TURNSTILE_SITE_KEY: '0x4AAAAAA_MOCK_SITE_KEY_RUNTIME',
    TURNSTILE_SECRET_KEY: 'test-turnstile-secret-mock-only',
    INITIAL_ADMIN_PASSWORD: 'TestFounderInit#2026!',
    INITIAL_MASTER_ADMIN_PASSWORD: 'TestMasterInit#2026!',
    APP_URL: 'https://app.buffetech.com.br',
    EMAIL_PROVIDER: 'resend',
    EMAIL_FROM: 'BuffeTech Segurança <seguranca@buffetech.com.br>',
    ...(options?.withEmailApiKey ? { EMAIL_API_KEY: 're_test_key_buffetech' } : {}),
  };

  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString();
    if (url === 'https://challenges.cloudflare.com/turnstile/v0/siteverify') {
      const params = new URLSearchParams(String(init?.body || ''));
      const token = params.get('response') || '';
      const mode = turnstileOverride
        ? turnstileOverride(token)
        : token.startsWith('bad-')
          ? { success: false }
          : {
              success: true,
              action: token.startsWith('forgot-') ? 'forgot_password' : 'login',
              hostname: 'app.buffetech.com.br',
            };
      return new Response(JSON.stringify(mode), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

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
    }
  ) => {
    const headers: Record<string, string> = {
      Origin: 'https://app.buffetech.com.br',
      'CF-Connecting-IP': opts?.ip || '198.51.100.10',
    };
    if (opts?.body !== undefined) headers['Content-Type'] = 'application/json';
    if (opts?.token) headers.Authorization = `Bearer ${opts.token}`;
    const request = new Request(url, {
      method: opts?.method || 'POST',
      headers,
      body: opts?.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    const res = await handler({
      request,
      env,
      params: {},
      waitUntil: () => {},
      next: async () => new Response('Not Found', { status: 404 }),
    });
    const data = (await res.json()) as Record<string, unknown>;
    return { status: res.status, data };
  };

  let tokenSeq = 1;
  const nextTurnstile = (prefix = 'valid') => `${prefix}-turnstile-token-${tokenSeq++}-${Date.now()}`;

  const restore = () => {
    globalThis.fetch = originalFetch;
  };

  return {
    db,
    env,
    sentEmails,
    call,
    nextTurnstile,
    setTurnstileOverride: (fn: ((token: string) => MockTurnstileState) | null) => {
      turnstileOverride = fn;
    },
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
      turnstileToken: harness.nextTurnstile(),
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
          turnstileToken: harness.nextTurnstile(),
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
          turnstileToken: harness.nextTurnstile(),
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
          turnstileToken: harness.nextTurnstile(),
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
          turnstileToken: harness.nextTurnstile(),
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
          turnstileToken: harness.nextTurnstile(),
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
          turnstileToken: harness.nextTurnstile(),
        },
      }
    );
    assert.equal(expiredAttempt.status, 401);
    assert.equal(expiredAttempt.data.code, 'TEMP_PASSWORD_EXPIRED');
  } finally {
    harness.restore();
  }
});

test('Section 7.3 + 7.4 + 7.5: Turnstile enforcement/replay, TOTP challenge replay & 5-attempt lockout, single-use recovery code', async () => {
  const harness = createTestHarness();
  try {
    const { totpSecret, recoveryCodes } = await activateAdminWithTotp(
      harness,
      'adm.mestre@buffetech.com.br',
      'TestMasterInit#2026!'
    );

    // Missing Turnstile -> 400 before checking password
    const noTurnstile = await harness.call(
      loginPost,
      'https://app.buffetech.com.br/api/auth/login',
      {
        body: {
          email: 'adm.mestre@buffetech.com.br',
          password: 'TestMasterInit#2026!Updated99',
          turnstileToken: '',
        },
      }
    );
    assert.equal(noTurnstile.status, 400);
    assert.equal(noTurnstile.data.code, 'TURNSTILE_TOKEN_MISSING');

    // Failed Turnstile -> 403
    const badTurnstile = await harness.call(
      loginPost,
      'https://app.buffetech.com.br/api/auth/login',
      {
        body: {
          email: 'adm.mestre@buffetech.com.br',
          password: 'TestMasterInit#2026!Updated99',
          turnstileToken: 'bad-turnstile-token-0001',
        },
      }
    );
    assert.equal(badTurnstile.status, 403);

    // Reused Turnstile token -> 403
    const singleUseToken = harness.nextTurnstile();
    const firstUse = await harness.call(
      loginPost,
      'https://app.buffetech.com.br/api/auth/login',
      {
        body: {
          email: 'adm.mestre@buffetech.com.br',
          password: 'TestMasterInit#2026!Updated99',
          turnstileToken: singleUseToken,
        },
      }
    );
    assert.equal(firstUse.status, 200);
    assert.equal(firstUse.data.authStage, 'TOTP_CHALLENGE');
    const challengeJwt1 = String(firstUse.data.token);

    const replayTurnstile = await harness.call(
      loginPost,
      'https://app.buffetech.com.br/api/auth/login',
      {
        body: {
          email: 'adm.mestre@buffetech.com.br',
          password: 'TestMasterInit#2026!Updated99',
          turnstileToken: singleUseToken,
        },
      }
    );
    assert.equal(replayTurnstile.status, 403);
    assert.equal(replayTurnstile.data.code, 'TURNSTILE_TOKEN_REUSED');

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
          turnstileToken: harness.nextTurnstile(),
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
          turnstileToken: harness.nextTurnstile(),
        },
      }
    );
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
          password: 'TestMasterInit#2026!',
          turnstileToken: harness.nextTurnstile(),
        },
      }
    );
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
          turnstileToken: harness.nextTurnstile(),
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
            turnstileToken: harness.nextTurnstile(),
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
          turnstileToken: harness.nextTurnstile(),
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
          turnstileToken: harness.nextTurnstile('forgot'),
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
          turnstileToken: harness.nextTurnstile(),
        },
      }
    );
    assert.equal(postResetLogin.status, 200);
    assert.equal(postResetLogin.data.authStage, 'TOTP_CHALLENGE');

    // Admin resets client's 2FA (lost phone) -> clears secret + recovery codes + invalidates tokens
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

    const nextClientLogin = await harness.call(
      loginPost,
      'https://app.buffetech.com.br/api/auth/login',
      {
        body: {
          email: 'juliana@buffetjuliana.com.br',
          password: 'EstradaSegura#2026!',
          turnstileToken: harness.nextTurnstile(),
        },
      }
    );
    assert.equal(nextClientLogin.status, 200);
    assert.equal(nextClientLogin.data.authStage, 'ONBOARDING');
    assert.deepEqual(nextClientLogin.data.pendingSteps, {
      mustChangePassword: false,
      mustSetupTotp: true,
    });

    // Section 7.9: master_admin trying to reset password, 2FA, or generate reset link on Founder -> HTTP 403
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

test('Section 4.1 + 4.2 + 4.3 + 4.4: /api/public-config runtime Site Key, zero secret leak, generic unavailable error, and Turnstile failure before password check', async () => {
  const harness = createTestHarness();
  try {
    // 1. With TURNSTILE_SITE_KEY configured -> returns public key ONLY and zero secrets
    const pubConfigured = await harness.call(
      publicConfigGet,
      'https://app.buffetech.com.br/api/public-config',
      { method: 'GET' }
    );
    assert.equal(pubConfigured.status, 200);
    assert.deepEqual(Object.keys(pubConfigured.data).sort(), [
      'ok',
      'turnstileEnabled',
      'turnstileSiteKey',
    ]);
    assert.equal(pubConfigured.data.turnstileEnabled, true);
    assert.equal(pubConfigured.data.turnstileSiteKey, '0x4AAAAAA_MOCK_SITE_KEY_RUNTIME');

    const serializedPub = JSON.stringify(pubConfigured.data);
    for (const forbiddenSecret of [
      harness.env.JWT_SECRET!,
      harness.env.TOTP_ENCRYPTION_KEY!,
      harness.env.TURNSTILE_SECRET_KEY!,
      harness.env.INITIAL_ADMIN_PASSWORD!,
      harness.env.INITIAL_MASTER_ADMIN_PASSWORD!,
    ]) {
      assert.ok(!serializedPub.includes(forbiddenSecret));
    }

    // 2. Fallback to VITE_TURNSTILE_SITE_KEY when TURNSTILE_SITE_KEY is absent
    const originalSiteKey = harness.env.TURNSTILE_SITE_KEY;
    harness.env.TURNSTILE_SITE_KEY = '';
    harness.env.VITE_TURNSTILE_SITE_KEY = '0x4AAAAAA_VITE_FALLBACK';
    const pubFallback = await harness.call(
      publicConfigGet,
      'https://app.buffetech.com.br/api/public-config',
      { method: 'GET' }
    );
    assert.equal(pubFallback.status, 200);
    assert.equal(pubFallback.data.turnstileSiteKey, '0x4AAAAAA_VITE_FALLBACK');
    assert.equal(pubFallback.data.turnstileEnabled, true);

    // 3. Without any Site Key -> public endpoint returns empty key & disabled (no hardcoded test key!)
    harness.env.VITE_TURNSTILE_SITE_KEY = '';
    const pubMissing = await harness.call(
      publicConfigGet,
      'https://app.buffetech.com.br/api/public-config',
      { method: 'GET' }
    );
    assert.equal(pubMissing.status, 200);
    assert.equal(pubMissing.data.turnstileEnabled, false);
    assert.equal(pubMissing.data.turnstileSiteKey, '');

    // 4. Without TURNSTILE_SECRET_KEY -> login & forgot-password return generic message without env var names or Cloudflare
    const originalTurnstileSecret = harness.env.TURNSTILE_SECRET_KEY;
    harness.env.TURNSTILE_SECRET_KEY = '';
    const missingSecretLogin = await harness.call(
      loginPost,
      'https://app.buffetech.com.br/api/auth/login',
      {
        body: {
          email: 'willian.correia@buffetech.com.br',
          password: 'TestFounderInit#2026!',
          turnstileToken: harness.nextTurnstile(),
        },
      }
    );
    assert.equal(missingSecretLogin.status, 503);
    assert.equal(missingSecretLogin.data.code, 'MISSING_TURNSTILE_SECRET');
    const publicErrMsg = String(missingSecretLogin.data.error);
    assert.ok(!publicErrMsg.includes('TURNSTILE'));
    assert.ok(!publicErrMsg.includes('VITE_'));
    assert.ok(!publicErrMsg.toLowerCase().includes('cloudflare'));

    const missingSecretForgot = await harness.call(
      forgotPasswordPost,
      'https://app.buffetech.com.br/api/auth/forgot-password',
      {
        body: {
          email: 'willian.correia@buffetech.com.br',
          turnstileToken: harness.nextTurnstile('forgot'),
        },
      }
    );
    assert.equal(missingSecretForgot.status, 503);
    assert.ok(!String(missingSecretForgot.data.error).includes('TURNSTILE'));

    // Restore Turnstile keys for remaining checks
    harness.env.TURNSTILE_SITE_KEY = originalSiteKey;
    harness.env.TURNSTILE_SECRET_KEY = originalTurnstileSecret;

    // 5. Complete Founder onboarding so we can check failed_login_attempts invariance + diagnostics
    const founderAuth = await activateAdminWithTotp(
      harness,
      'willian.correia@buffetech.com.br',
      'TestFounderInit#2026!'
    );

    // Invalid/expired Turnstile token with WRONG password must be refused BEFORE password check (failed_login_attempts stays 0)
    const badTurnstileLogin = await harness.call(
      loginPost,
      'https://app.buffetech.com.br/api/auth/login',
      {
        body: {
          email: 'willian.correia@buffetech.com.br',
          password: 'WrongPasswordBeforeTurnstile!',
          turnstileToken: 'bad-expired-turnstile-token',
        },
      }
    );
    assert.equal(badTurnstileLogin.status, 403);
    assert.equal(badTurnstileLogin.data.code, 'TURNSTILE_FAILED');

    const failCountRow = await harness.db
      .prepare(`SELECT failed_login_attempts FROM users WHERE email = ?`)
      .bind('willian.correia@buffetech.com.br')
      .first<{ failed_login_attempts: number }>();
    assert.equal(failCountRow?.failed_login_attempts, 0);

    // 6. Diagnostics visible to Founder, showing pending Turnstile when temporarily cleared, ZERO secrets in payload
    harness.env.TURNSTILE_SITE_KEY = '';
    const sovDiag = await harness.call(
      sovereigntyGet,
      'https://app.buffetech.com.br/api/admin/sovereignty',
      { method: 'GET', token: founderAuth.token }
    );
    assert.equal(sovDiag.status, 200);
    const diagnostics = sovDiag.data.configDiagnostics as {
      items: Array<{ key: string; status: string }>;
      initialPasswordVars: Array<{ key: string; varPresent: boolean; canRemove: boolean }>;
    };
    assert.ok(diagnostics);
    const siteItem = diagnostics.items.find((i) => i.key === 'TURNSTILE_SITE_KEY');
    assert.equal(siteItem?.status, 'PENDING');

    const sovJson = JSON.stringify(sovDiag.data);
    for (const secretVal of [
      harness.env.JWT_SECRET!,
      harness.env.TOTP_ENCRYPTION_KEY!,
      harness.env.TURNSTILE_SECRET_KEY!,
      harness.env.INITIAL_ADMIN_PASSWORD!,
      harness.env.INITIAL_MASTER_ADMIN_PASSWORD!,
    ]) {
      assert.ok(!sovJson.includes(secretVal));
    }

    // Client account cannot read admin diagnostics (HTTP 403)
    const clientCreation = await harness.call(
      adminUsersPost,
      'https://app.buffetech.com.br/api/admin/users',
      {
        token: founderAuth.token,
        body: {
          name: 'Cliente Diagnostico',
          email: 'cliente.diag@buffet.com.br',
          companyName: 'Buffet Diagnostico',
        },
      }
    );
    assert.equal(clientCreation.status, 201);
    const clientAuth = await activateAdminWithTotp(
      harness,
      'cliente.diag@buffet.com.br',
      String(clientCreation.data.provisionalPassword)
    );
    const forbiddenUsers = await harness.call(
      adminUsersGet,
      'https://app.buffetech.com.br/api/admin/users',
      { method: 'GET', token: clientAuth.token }
    );
    assert.equal(forbiddenUsers.status, 403);
  } finally {
    harness.restore();
  }
});

test('Section 4.5 + 4.6: missing INITIAL_* does not seed known password, INITIAL_* inert after first access, and redeploy bootstrap is strictly idempotent', async () => {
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
          turnstileToken: harness.nextTurnstile(),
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
          turnstileToken: harness.nextTurnstile(),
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
          turnstileToken: harness.nextTurnstile(),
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
          turnstileToken: harness.nextTurnstile(),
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
