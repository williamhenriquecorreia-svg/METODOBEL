import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import type {
  D1Database,
  D1PreparedStatement,
  Env,
  PagesFunction,
} from '../functions/api/_lib/types';
import { resetBootstrapCacheForTests } from '../functions/api/_lib/bootstrap';
import {
  type RobotChallengeAction,
  type RobotChallengeEnvelope,
  type RobotProofSubmission,
} from '../functions/api/_lib/robotChallenge';
import { generateTotpAtStep } from '../functions/api/_lib/totp';
import { solvePowMainThreadAsync } from '../src/utils/robotPow';
import { canUserDeleteCompany } from '../src/types';
import { onRequestPost as robotChallengePost } from '../functions/api/auth/robot-challenge';
import { onRequestPost as loginPost } from '../functions/api/auth/login';
import { onRequestPost as changePasswordPost } from '../functions/api/auth/change-password';
import { onRequestPost as totpSetupPost } from '../functions/api/auth/totp-setup';
import { onRequestPost as totpActivatePost } from '../functions/api/auth/totp-activate';
import { onRequestPost as adminUsersPost } from '../functions/api/admin/users';
import { onRequestGet as sovereigntyGet } from '../functions/api/admin/sovereignty';
import {
  onRequestGet as companiesGet,
  onRequestPost as companiesPost,
} from '../functions/api/companies/index';
import {
  onRequestGet as companyGet,
  onRequestDelete as companyDelete,
} from '../functions/api/companies/[id]/index';
import { onRequestGet as companyPreviewGet } from '../functions/api/companies/[id]/deletion-preview';
import { onRequestGet as adminDeletedListGet } from '../functions/api/admin/deleted-companies/index';
import { onRequestPost as adminDeletedRestorePost } from '../functions/api/admin/deleted-companies/[id]/restore';
import { onRequestPost as adminDeletedPurgeNowPost } from '../functions/api/admin/deleted-companies/[id]/purge-now';
import { onRequestPost as adminDeletedPurgePost } from '../functions/api/admin/deleted-companies/purge';
import { onRequestPost as splitChargePost } from '../functions/api/payments/create-split-charge';
import { onRequestGet as publicPortalGet } from '../functions/api/public/portal';
import { onRequestPost as publicApprovePost } from '../functions/api/public/approve-proposal';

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

function createHarness() {
  resetBootstrapCacheForTests();
  const db = new InMemoryD1Database();
  const env: Env = {
    DB: db,
    JWT_SECRET: 'test-jwt-secret-buffetech-64chars-000111222333444555666777888999',
    TOTP_ENCRYPTION_KEY: 'test-totp-aes-gcm-key-buffetech-32bytes-minimum',
    INITIAL_ADMIN_PASSWORD: 'TestFounderInit#2026!',
    INITIAL_MASTER_ADMIN_PASSWORD: 'TestMasterInit#2026!',
    APP_URL: 'https://app.buffetech.com.br',
  };

  const call = async (
    handler: PagesFunction<Env>,
    url: string,
    opts?: {
      method?: string;
      body?: unknown;
      token?: string;
      params?: Record<string, string>;
    }
  ) => {
    const headers: Record<string, string> = {
      Origin: 'https://app.buffetech.com.br',
      'CF-Connecting-IP': '198.51.100.42',
      'User-Agent': 'BuffeTech-Test-Agent/1.0',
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
      params: opts?.params || {},
      waitUntil: () => {},
      next: async () => new Response('Not Found', { status: 404 }),
    });
    const data = (await res.json()) as Record<string, unknown>;
    return { status: res.status, data };
  };

  const solveRobot = async (
    action: RobotChallengeAction,
    email?: string
  ): Promise<RobotProofSubmission> => {
    const issued = await call(
      robotChallengePost,
      'https://app.buffetech.com.br/api/auth/robot-challenge',
      { body: { action, email } }
    );
    assert.equal(issued.status, 200);
    const ch = issued.data as unknown as RobotChallengeEnvelope;
    const counter = await solvePowMainThreadAsync(ch.challengeId, ch.nonce, ch.difficulty);
    return {
      challengeId: ch.challengeId,
      nonce: ch.nonce,
      difficulty: ch.difficulty,
      expiresAt: ch.expiresAt,
      signature: ch.signature,
      counter,
      honeypot: '',
      elapsedMs: 1200,
    };
  };

  return { db, env, call, solveRobot };
}

async function activateAccountWithTotp(
  h: ReturnType<typeof createHarness>,
  email: string,
  initialPassword: string
): Promise<{ userId: string; tenantId: string; token: string; totpSecret: string }> {
  const loginRes = await h.call(loginPost, 'https://app.buffetech.com.br/api/auth/login', {
    body: {
      email,
      password: initialPassword,
      robotProof: await h.solveRobot('login', email),
    },
  });
  assert.equal(loginRes.status, 200);
  assert.equal(loginRes.data.authStage, 'ONBOARDING');
  let token = String(loginRes.data.token);
  const steps = loginRes.data.pendingSteps as { mustChangePassword: boolean };
  if (steps.mustChangePassword) {
    const chg = await h.call(
      changePasswordPost,
      'https://app.buffetech.com.br/api/auth/change-password',
      { token, body: { newPassword: `${initialPassword}Strong99!` } }
    );
    assert.equal(chg.status, 200);
    token = String(chg.data.token);
  }

  const setupRes = await h.call(
    totpSetupPost,
    'https://app.buffetech.com.br/api/auth/totp-setup',
    { token, body: {} }
  );
  assert.equal(setupRes.status, 200);
  const totpSecret = String(setupRes.data.manualSecret);

  const step = Math.floor(Date.now() / 1000 / 30);
  const code = await generateTotpAtStep(totpSecret, step);
  const actRes = await h.call(
    totpActivatePost,
    'https://app.buffetech.com.br/api/auth/totp-activate',
    { token, body: { code } }
  );
  assert.equal(actRes.status, 200);
  assert.equal(actRes.data.authStage, 'AUTHENTICATED');
  const userObj = actRes.data.user as { id: string; tenantId: string };
  return {
    userId: userObj.id,
    tenantId: userObj.tenantId,
    token: String(actRes.data.token),
    totpSecret,
  };
}

async function provisionClientUser(
  h: ReturnType<typeof createHarness>,
  adminToken: string,
  params: { name: string; email: string; companyName: string }
) {
  const createRes = await h.call(adminUsersPost, 'https://app.buffetech.com.br/api/admin/users', {
    token: adminToken,
    body: {
      name: params.name,
      email: params.email,
      companyName: params.companyName,
      companyType: 'PJ',
      cityState: 'São Paulo/SP',
      planName: 'BuffeTech Pro',
      enabledAddons: ['financeiro', 'juridico', 'comercial', 'acervo'],
    },
  });
  assert.equal(createRes.status, 201);
  const tempPassword = String(createRes.data.provisionalPassword);
  return activateAccountWithTotp(h, params.email, tempPassword);
}

async function createCompanyApi(
  h: ReturnType<typeof createHarness>,
  token: string,
  payload: { tradeName: string; legalName: string; cnpj: string; pixKey?: string }
) {
  const res = await h.call(companiesPost, 'https://app.buffetech.com.br/api/companies', {
    token,
    body: {
      type: 'PJ',
      legalName: payload.legalName,
      tradeName: payload.tradeName,
      cnpj: payload.cnpj,
      taxRegime: 'SIMPLES_NACIONAL',
      whatsapp: '(11) 98888-7777',
      cityState: 'São Paulo/SP',
      pixKey: payload.pixKey || 'pix@buffetech-test.com.br',
    },
  });
  assert.equal(res.status, 201);
  return res.data.company as { id: string; ownerUserId: string };
}

test('Company Deletion Tests 1-8: blockers (409), 3-lock + anti-replay (400/401), RBAC (403), cross-tenant (404), soft delete + idempotency + module blocking, 30d restore, post-30d PII purge preserving fiscal records, and audit hygiene', async () => {
  const h = createHarness();
  const founder = await activateAccountWithTotp(
    h,
    'willian.correia@buffetech.com.br',
    'TestFounderInit#2026!'
  );
  const masterAdmin = await activateAccountWithTotp(
    h,
    'adm.mestre@buffetech.com.br',
    'TestMasterInit#2026!'
  );

  const tenantA = await provisionClientUser(h, masterAdmin.token, {
    name: 'Dona Ana Silva',
    email: 'ana@buffetaria.com.br',
    companyName: 'Buffetaria Real',
  });
  const tenantB = await provisionClientUser(h, masterAdmin.token, {
    name: 'Carlos Pereira',
    email: 'carlos@eventosb.com.br',
    companyName: 'Eventos B',
  });

  // Reset totp_last_step slightly behind window so we can generate 3 monotonic valid codes in same 30s tick
  const baseStep = Math.floor(Date.now() / 1000 / 30);
  await h.db
    .prepare('UPDATE users SET totp_last_step = ? WHERE id = ?')
    .bind(baseStep - 3, tenantA.userId)
    .run();

  // Create two companies in Tenant A: one blocked by active dependencies, one clean for deletion
  const blockedComp = await createCompanyApi(h, tenantA.token, {
    tradeName: 'Buffetaria Real Matriz',
    legalName: 'Buffetaria Real Eventos Ltda',
    cnpj: '12.345.678/0001-90',
    pixKey: 'chave-pix-secreta-123',
  });
  const cleanComp = await createCompanyApi(h, tenantA.token, {
    tradeName: 'Buffetaria Filial Limpa',
    legalName: 'Buffetaria Real Filial Ltda',
    cnpj: '98.765.432/0001-10',
    pixKey: 'chave-pix-filial-999',
  });
  const tempReplayComp = await createCompanyApi(h, tenantA.token, {
    tradeName: 'Buffetaria Replay Test',
    legalName: 'Buffetaria Replay Ltda',
    cnpj: '11.222.333/0001-44',
  });
  const tenantBComp = await createCompanyApi(h, tenantB.token, {
    tradeName: 'Eventos B Segredo',
    legalName: 'Eventos B Ltda',
    cnpj: '55.666.777/0001-88',
  });

  const nowIso = new Date().toISOString();
  const futureDate = new Date(Date.now() + 15 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const pastDate = new Date(Date.now() - 20 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

  // Seed real dependencies for blockedComp
  await h.db
    .prepare(
      `INSERT INTO clients (id, tenant_id, owner_id, company_id, name, document, whatsapp, email, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      'cli-blocked-1',
      tenantA.tenantId,
      tenantA.userId,
      blockedComp.id,
      'Mariana Noiva',
      '123.456.789-00',
      '(11) 97777-1111',
      'mariana@noiva.com',
      nowIso,
      nowIso
    )
    .run();
  await h.db
    .prepare(
      `INSERT INTO events (id, tenant_id, owner_id, company_id, client_id, title, event_type, event_date, guests_count, location, estimated_value, status, portal_token, guests_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      'evt-future-conf',
      tenantA.tenantId,
      tenantA.userId,
      blockedComp.id,
      'cli-blocked-1',
      'Casamento Mariana',
      'Casamento',
      futureDate,
      180,
      'Espaço Jardim',
      45000,
      'CONFIRMADO',
      'portal-blocked-1',
      '[{"name":"Convidado A"}]',
      nowIso,
      nowIso
    )
    .run();
  await h.db
    .prepare(
      `INSERT INTO events (id, tenant_id, owner_id, company_id, client_id, title, event_type, event_date, guests_count, location, estimated_value, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      'evt-done-1',
      tenantA.tenantId,
      tenantA.userId,
      blockedComp.id,
      'cli-blocked-1',
      'Formatura Passada',
      'Formatura',
      pastDate,
      120,
      'Salão Nobre',
      28000,
      'CONCLUIDO',
      nowIso,
      nowIso
    )
    .run();
  await h.db
    .prepare(
      `INSERT INTO charges (id, tenant_id, owner_id, company_id, client_id, event_id, description, method, amount_gross, split_fee, amount_net, due_date, status, payment_link, pix_copy_paste, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      'chg-open-1',
      tenantA.tenantId,
      tenantA.userId,
      blockedComp.id,
      'cli-blocked-1',
      'evt-future-conf',
      'Parcela 1 Casamento Mariana',
      'PIX',
      15000,
      300,
      14700,
      futureDate,
      'PENDENTE',
      'https://pay.buffetech.com/open-1',
      '000201pixcopypaste',
      nowIso,
      nowIso
    )
    .run();
  await h.db
    .prepare(
      `INSERT INTO contracts (id, tenant_id, owner_id, company_id, client_id, event_id, code, title, content_html, status, sign_token, signer_name, signer_cpf, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      'ctr-active-1',
      tenantA.tenantId,
      tenantA.userId,
      blockedComp.id,
      'cli-blocked-1',
      'evt-future-conf',
      'CTR-2026-001',
      'Contrato Casamento Mariana',
      '<p>Contrato completo com CPF 123.456.789-00</p>',
      'AGUARDANDO_ASSINATURA',
      'sign-blocked-1',
      'Mariana Noiva',
      '123.456.789-00',
      nowIso,
      nowIso
    )
    .run();
  await h.db
    .prepare(
      `INSERT INTO inventory_items (id, tenant_id, owner_id, company_id, name, category, total_quantity, replacement_cost, condition_status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      'inv-1',
      tenantA.tenantId,
      tenantA.userId,
      blockedComp.id,
      'Taça Cristal',
      'Louças',
      200,
      35,
      'OTIMO',
      nowIso,
      nowIso
    )
    .run();

  // --- TEST 1: Dependency blocker -> HTTP 409 ---
  const previewBlocked = await h.call(
    companyPreviewGet,
    `https://app.buffetech.com.br/api/companies/${blockedComp.id}/deletion-preview`,
    { method: 'GET', token: tenantA.token, params: { id: blockedComp.id } }
  );
  assert.equal(previewBlocked.status, 200);
  const prevData = previewBlocked.data.preview as {
    canDelete: boolean;
    counts: Record<string, number>;
    blockers: Array<{ key: string; count: number }>;
  };
  assert.equal(prevData.canDelete, false);
  assert.equal(prevData.counts.upcomingEvents, 1);
  assert.equal(prevData.counts.completedEvents, 1);
  assert.equal(prevData.counts.clients, 1);
  assert.equal(prevData.counts.openCharges, 1);
  assert.equal(prevData.counts.contracts, 1);
  assert.equal(prevData.counts.inventoryItems, 1);
  assert.equal(prevData.blockers.length, 3);

  const attemptBlockedDelete = await h.call(
    companyDelete,
    `https://app.buffetech.com.br/api/companies/${blockedComp.id}`,
    {
      method: 'DELETE',
      token: tenantA.token,
      params: { id: blockedComp.id },
      body: {
        typedCompanyName: 'Buffetaria Real Matriz',
        acknowledged: true,
        totpCode: await generateTotpAtStep(tenantA.totpSecret, baseStep - 1),
      },
    }
  );
  assert.equal(attemptBlockedDelete.status, 409);
  assert.equal(attemptBlockedDelete.data.code, 'COMPANY_HAS_BLOCKING_DEPENDENCIES');
  const blockedRow = await h.db
    .prepare('SELECT deleted_at FROM companies WHERE id = ?')
    .bind(blockedComp.id)
    .first<{ deleted_at: string | null }>();
  assert.equal(blockedRow?.deleted_at, null);

  // --- Seed non-blocking historical + PII data for cleanComp (for deletion, restore, and post-30d purge) ---
  await h.db
    .prepare(
      `INSERT INTO clients (id, tenant_id, owner_id, company_id, name, document, whatsapp, email, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      'cli-clean-1',
      tenantA.tenantId,
      tenantA.userId,
      cleanComp.id,
      'João Cliente Antigo',
      '999.888.777-66',
      '(11) 96666-5555',
      'joao@antigo.com',
      nowIso,
      nowIso
    )
    .run();
  await h.db
    .prepare(
      `INSERT INTO events (id, tenant_id, owner_id, company_id, client_id, title, event_type, event_date, guests_count, location, estimated_value, status, portal_token, guests_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      'evt-clean-done',
      tenantA.tenantId,
      tenantA.userId,
      cleanComp.id,
      'cli-clean-1',
      'Evento Concluído Filial',
      'Corporativo',
      pastDate,
      100,
      'Rua das Flores, 500',
      18000,
      'CONCLUIDO',
      'portal-clean-1',
      '[{"name":"Convidado VIP"}]',
      nowIso,
      nowIso
    )
    .run();
  await h.db
    .prepare(
      `INSERT INTO charges (id, tenant_id, owner_id, company_id, client_id, event_id, description, method, amount_gross, split_fee, amount_net, due_date, status, paid_at, payment_link, pix_copy_paste, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      'chg-paid-1',
      tenantA.tenantId,
      tenantA.userId,
      cleanComp.id,
      'cli-clean-1',
      'evt-clean-done',
      'Evento João Cliente Antigo CPF 999.888.777-66',
      'PIX',
      18000,
      360,
      17640,
      pastDate,
      'PAGO',
      nowIso,
      'https://pay.buffetech.com/paid-1',
      '000201pixsecreto',
      nowIso,
      nowIso
    )
    .run();
  await h.db
    .prepare(
      `INSERT INTO contracts (id, tenant_id, owner_id, company_id, client_id, event_id, code, title, content_html, status, sign_token, signer_name, signer_cpf, signature_image_base64, signature_hash, signed_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      'ctr-done-1',
      tenantA.tenantId,
      tenantA.userId,
      cleanComp.id,
      'cli-clean-1',
      'evt-clean-done',
      'CTR-2025-999',
      'Contrato João Cliente Antigo',
      '<p>CPF 999.888.777-66 Assinado</p>',
      'ASSINADO',
      'sign-clean-1',
      'João Cliente Antigo',
      '999.888.777-66',
      'data:image/png;base64,AAAA',
      'sha256-fiscal-hash-preserved',
      nowIso,
      nowIso,
      nowIso
    )
    .run();
  await h.db
    .prepare(
      `INSERT INTO proposals (id, tenant_id, owner_id, company_id, code, lead_name, client_whatsapp, event_type, event_date, total_amount, status, public_token, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      'prop-clean-1',
      tenantA.tenantId,
      tenantA.userId,
      cleanComp.id,
      'PROP-001',
      'Maria Proposta',
      '(11) 94444-3333',
      'Casamento',
      futureDate,
      12000,
      'ENVIADA',
      'prop-token-clean-1',
      nowIso,
      nowIso
    )
    .run();
  await h.db
    .prepare(
      `INSERT INTO freelancers (id, tenant_id, owner_id, company_id, name, role_title, whatsapp, pix_key, daily_rate, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      'frl-clean-1',
      tenantA.tenantId,
      tenantA.userId,
      cleanComp.id,
      'Pedro Garçom',
      'Garçom',
      '(11) 95555-4444',
      'pedro@pix',
      250,
      nowIso,
      nowIso
    )
    .run();

  // --- TEST 2: Invalid 3-lock confirmation + TOTP anti-replay (HTTP 400 / 401) ---
  const badName = await h.call(
    companyDelete,
    `https://app.buffetech.com.br/api/companies/${cleanComp.id}`,
    {
      method: 'DELETE',
      token: tenantA.token,
      params: { id: cleanComp.id },
      body: {
        typedCompanyName: 'Nome Errado',
        acknowledged: true,
        totpCode: await generateTotpAtStep(tenantA.totpSecret, baseStep - 1),
      },
    }
  );
  assert.equal(badName.status, 400);
  assert.equal(badName.data.code, 'COMPANY_NAME_MISMATCH');

  const noAck = await h.call(
    companyDelete,
    `https://app.buffetech.com.br/api/companies/${cleanComp.id}`,
    {
      method: 'DELETE',
      token: tenantA.token,
      params: { id: cleanComp.id },
      body: {
        typedCompanyName: 'Buffetaria Filial Limpa',
        acknowledged: false,
        totpCode: await generateTotpAtStep(tenantA.totpSecret, baseStep - 1),
      },
    }
  );
  assert.equal(noAck.status, 400);
  assert.equal(noAck.data.code, 'ACKNOWLEDGEMENT_REQUIRED');

  const wrongTotp = await h.call(
    companyDelete,
    `https://app.buffetech.com.br/api/companies/${cleanComp.id}`,
    {
      method: 'DELETE',
      token: tenantA.token,
      params: { id: cleanComp.id },
      body: {
        typedCompanyName: 'Buffetaria Filial Limpa',
        acknowledged: true,
        totpCode: '000000',
      },
    }
  );
  assert.equal(wrongTotp.status, 401);
  assert.equal(wrongTotp.data.code, 'INVALID_TOTP_CODE');

  // Consume step (baseStep - 1) on tempReplayComp, then verify replay on cleanComp fails with 401 TOTP_CODE_REUSED
  const usedCode = await generateTotpAtStep(tenantA.totpSecret, baseStep - 1);
  const consumeStep = await h.call(
    companyDelete,
    `https://app.buffetech.com.br/api/companies/${tempReplayComp.id}`,
    {
      method: 'DELETE',
      token: tenantA.token,
      params: { id: tempReplayComp.id },
      body: {
        typedCompanyName: 'Buffetaria Replay Test',
        acknowledged: true,
        totpCode: usedCode,
      },
    }
  );
  assert.equal(consumeStep.status, 200);

  const replayTotp = await h.call(
    companyDelete,
    `https://app.buffetech.com.br/api/companies/${cleanComp.id}`,
    {
      method: 'DELETE',
      token: tenantA.token,
      params: { id: cleanComp.id },
      body: {
        typedCompanyName: 'Buffetaria Filial Limpa',
        acknowledged: true,
        totpCode: usedCode,
      },
    }
  );
  assert.equal(replayTotp.status, 401);
  assert.equal(replayTotp.data.code, 'TOTP_CODE_REUSED');

  // --- TEST 3: Role (team_member) & Non-owner same-tenant authorization -> HTTP 403 ---
  const teamMemberId = 'usr-team-member-a';
  const sameTenantOtherOwnerId = 'usr-client-other-a';
  await h.db
    .prepare(
      `INSERT INTO users (id, tenant_id, name, email, password_hash, role, subscription_status, plan_name, must_change_password, totp_enabled, token_version, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'ATIVA', 'BuffeTech', 0, 1, 1, ?, ?)`
    )
    .bind(
      teamMemberId,
      tenantA.tenantId,
      'Garçom Equipe',
      'equipe@buffetaria.com.br',
      'pbkdf2_sha256$100000$aaa$bbb',
      'team_member',
      nowIso,
      nowIso
    )
    .run();
  await h.db
    .prepare(
      `INSERT INTO users (id, tenant_id, name, email, password_hash, role, subscription_status, plan_name, must_change_password, totp_enabled, token_version, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'ATIVA', 'BuffeTech', 0, 1, 1, ?, ?)`
    )
    .bind(
      sameTenantOtherOwnerId,
      tenantA.tenantId,
      'Outro Dono Mesmo Tenant',
      'outro@buffetaria.com.br',
      'pbkdf2_sha256$100000$aaa$bbb',
      'client',
      nowIso,
      nowIso
    )
    .run();

  const { signJwt } = await import('../functions/api/_lib/crypto');
  const teamToken = await signJwt(
    {
      sub: teamMemberId,
      scope: 'full',
      tenant_id: tenantA.tenantId,
      email: 'equipe@buffetaria.com.br',
      name: 'Garçom Equipe',
      role: 'team_member',
      token_version: 1,
    },
    h.env.JWT_SECRET!
  );
  const otherOwnerToken = await signJwt(
    {
      sub: sameTenantOtherOwnerId,
      scope: 'full',
      tenant_id: tenantA.tenantId,
      email: 'outro@buffetaria.com.br',
      name: 'Outro Dono Mesmo Tenant',
      role: 'client',
      token_version: 1,
    },
    h.env.JWT_SECRET!
  );

  const teamPreview = await h.call(
    companyPreviewGet,
    `https://app.buffetech.com.br/api/companies/${cleanComp.id}/deletion-preview`,
    { method: 'GET', token: teamToken, params: { id: cleanComp.id } }
  );
  assert.equal(teamPreview.status, 403);

  const teamDelete = await h.call(
    companyDelete,
    `https://app.buffetech.com.br/api/companies/${cleanComp.id}`,
    {
      method: 'DELETE',
      token: teamToken,
      params: { id: cleanComp.id },
      body: { typedCompanyName: 'Buffetaria Filial Limpa', acknowledged: true, totpCode: '123456' },
    }
  );
  assert.equal(teamDelete.status, 403);

  const otherOwnerDelete = await h.call(
    companyDelete,
    `https://app.buffetech.com.br/api/companies/${cleanComp.id}`,
    {
      method: 'DELETE',
      token: otherOwnerToken,
      params: { id: cleanComp.id },
      body: { typedCompanyName: 'Buffetaria Filial Limpa', acknowledged: true, totpCode: '123456' },
    }
  );
  assert.equal(otherOwnerDelete.status, 403);

  // Verify frontend UI button visibility guard matches backend RBAC
  assert.equal(
    canUserDeleteCompany({ id: teamMemberId, role: 'team_member', email: 'equipe@buffetaria.com.br' }, cleanComp),
    false
  );
  assert.equal(
    canUserDeleteCompany({ id: sameTenantOtherOwnerId, role: 'client', email: 'outro@buffetaria.com.br' }, cleanComp),
    false
  );
  assert.equal(
    canUserDeleteCompany({ id: tenantA.userId, role: 'client', email: 'ana@buffetaria.com.br' }, cleanComp),
    true
  );

  // --- TEST 4: Cross-tenant isolation -> HTTP 404 without leaking existence ---
  const crossTenantPreview = await h.call(
    companyPreviewGet,
    `https://app.buffetech.com.br/api/companies/${tenantBComp.id}/deletion-preview`,
    { method: 'GET', token: tenantA.token, params: { id: tenantBComp.id } }
  );
  assert.equal(crossTenantPreview.status, 404);
  assert.equal(JSON.stringify(crossTenantPreview.data).includes('Eventos B'), false);

  const crossTenantDelete = await h.call(
    companyDelete,
    `https://app.buffetech.com.br/api/companies/${tenantBComp.id}`,
    {
      method: 'DELETE',
      token: tenantA.token,
      params: { id: tenantBComp.id },
      body: {
        typedCompanyName: 'Eventos B Segredo',
        acknowledged: true,
        totpCode: await generateTotpAtStep(tenantA.totpSecret, baseStep),
      },
    }
  );
  assert.equal(crossTenantDelete.status, 404);
  const tenantBRow = await h.db
    .prepare('SELECT deleted_at FROM companies WHERE id = ?')
    .bind(tenantBComp.id)
    .first<{ deleted_at: string | null }>();
  assert.equal(tenantBRow?.deleted_at, null);

  // --- TEST 5: Authorized 3-lock soft delete + idempotency + module blocking + last-company empty state ---
  const validTotpStep0 = await generateTotpAtStep(tenantA.totpSecret, baseStep);
  const okDelete = await h.call(
    companyDelete,
    `https://app.buffetech.com.br/api/companies/${cleanComp.id}`,
    {
      method: 'DELETE',
      token: tenantA.token,
      params: { id: cleanComp.id },
      body: {
        typedCompanyName: 'Buffetaria Filial Limpa',
        acknowledged: true,
        totpCode: validTotpStep0,
      },
    }
  );
  assert.equal(okDelete.status, 200);
  assert.equal(okDelete.data.alreadyDeleted, false);

  // Idempotent repeat delete -> 200 alreadyDeleted: true
  const repeatDelete = await h.call(
    companyDelete,
    `https://app.buffetech.com.br/api/companies/${cleanComp.id}`,
    {
      method: 'DELETE',
      token: tenantA.token,
      params: { id: cleanComp.id },
      body: { typedCompanyName: 'Buffetaria Filial Limpa', acknowledged: true, totpCode: validTotpStep0 },
    }
  );
  assert.equal(repeatDelete.status, 200);
  assert.equal(repeatDelete.data.alreadyDeleted, true);

  // Hidden from GET /api/companies and GET /api/companies/:id
  const listAfterDel = await h.call(companiesGet, 'https://app.buffetech.com.br/api/companies', {
    method: 'GET',
    token: tenantA.token,
  });
  assert.equal(listAfterDel.status, 200);
  const remainingIds = (listAfterDel.data.companies as Array<{ id: string }>).map((c) => c.id);
  assert.equal(remainingIds.includes(cleanComp.id), false);
  assert.equal(remainingIds.includes(blockedComp.id), true);

  const getDeletedSingle = await h.call(
    companyGet,
    `https://app.buffetech.com.br/api/companies/${cleanComp.id}`,
    { method: 'GET', token: tenantA.token, params: { id: cleanComp.id } }
  );
  assert.equal(getDeletedSingle.status, 404);

  // Blocked from modules & public endpoints (payments, public portal, proposal approval)
  const splitBlocked = await h.call(
    splitChargePost,
    'https://app.buffetech.com.br/api/payments/create-split-charge',
    {
      token: tenantA.token,
      body: {
        companyId: cleanComp.id,
        customerName: 'Teste',
        description: 'Teste cobrança',
        method: 'PIX',
        grossAmount: 1000,
        dueDate: futureDate,
      },
    }
  );
  assert.equal(splitBlocked.status, 403);

  const portalBlocked = await h.call(
    publicPortalGet,
    'https://app.buffetech.com.br/api/public/portal?token=portal-clean-1&type=portal',
    { method: 'GET' }
  );
  assert.equal(portalBlocked.status, 404);

  const propGetBlocked = await h.call(
    publicPortalGet,
    'https://app.buffetech.com.br/api/public/portal?token=prop-token-clean-1&type=proposal',
    { method: 'GET' }
  );
  assert.equal(propGetBlocked.status, 404);

  const propApproveBlocked = await h.call(
    publicApprovePost,
    'https://app.buffetech.com.br/api/public/approve-proposal',
    {
      body: {
        token: 'prop-token-clean-1',
        clientName: 'Maria',
        clientCpfOrCnpj: '111.222.333-44',
        clientWhatsapp: '(11) 91111-2222',
      },
    }
  );
  assert.equal(propApproveBlocked.status, 404);

  // Verify deleting Tenant B's sole/last company leaves Tenant B with [] (clean empty state / fallback)
  const tenantBStep = Math.floor(Date.now() / 1000 / 30) + 1;
  const delLastB = await h.call(
    companyDelete,
    `https://app.buffetech.com.br/api/companies/${tenantBComp.id}`,
    {
      method: 'DELETE',
      token: tenantB.token,
      params: { id: tenantBComp.id },
      body: {
        typedCompanyName: 'Eventos B Segredo',
        acknowledged: true,
        totpCode: await generateTotpAtStep(tenantB.totpSecret, tenantBStep),
      },
    }
  );
  assert.equal(delLastB.status, 200);
  const listBAfterLast = await h.call(companiesGet, 'https://app.buffetech.com.br/api/companies', {
    method: 'GET',
    token: tenantB.token,
  });
  assert.equal(listBAfterLast.status, 200);
  assert.deepEqual(listBAfterLast.data.companies, []);

  // --- TEST 6: Admin restore within 30 days + non-admin HTTP 403 ---
  const clientAdminListForbidden = await h.call(
    adminDeletedListGet,
    'https://app.buffetech.com.br/api/admin/deleted-companies',
    { method: 'GET', token: tenantA.token }
  );
  assert.equal(clientAdminListForbidden.status, 403);

  const clientRestoreForbidden = await h.call(
    adminDeletedRestorePost,
    `https://app.buffetech.com.br/api/admin/deleted-companies/${cleanComp.id}/restore`,
    { token: tenantA.token, params: { id: cleanComp.id }, body: {} }
  );
  assert.equal(clientRestoreForbidden.status, 403);

  const adminDeletedList = await h.call(
    adminDeletedListGet,
    'https://app.buffetech.com.br/api/admin/deleted-companies',
    { method: 'GET', token: masterAdmin.token }
  );
  assert.equal(adminDeletedList.status, 200);
  const deletedRecords = adminDeletedList.data.deletedCompanies as Array<{
    id: string;
    daysRemaining: number;
    isExpired: boolean;
  }>;
  const cleanEntry = deletedRecords.find((r) => r.id === cleanComp.id);
  assert.ok(cleanEntry);
  assert.equal(cleanEntry.isExpired, false);
  assert.ok(cleanEntry.daysRemaining >= 29 && cleanEntry.daysRemaining <= 30);

  const restoreRes = await h.call(
    adminDeletedRestorePost,
    `https://app.buffetech.com.br/api/admin/deleted-companies/${cleanComp.id}/restore`,
    { token: masterAdmin.token, params: { id: cleanComp.id }, body: {} }
  );
  assert.equal(restoreRes.status, 200);
  assert.equal(restoreRes.data.alreadyActive, false);

  const listAfterRestore = await h.call(companiesGet, 'https://app.buffetech.com.br/api/companies', {
    method: 'GET',
    token: tenantA.token,
  });
  const restoredIds = (listAfterRestore.data.companies as Array<{ id: string }>).map((c) => c.id);
  assert.equal(restoredIds.includes(cleanComp.id), true);

  // --- TEST 7: Post-30-day PII purge/anonymization preserving minimal fiscal records ---
  const validTotpStep1 = await generateTotpAtStep(tenantA.totpSecret, baseStep + 1);
  const reDelete = await h.call(
    companyDelete,
    `https://app.buffetech.com.br/api/companies/${cleanComp.id}`,
    {
      method: 'DELETE',
      token: tenantA.token,
      params: { id: cleanComp.id },
      body: {
        typedCompanyName: 'Buffetaria Filial Limpa',
        acknowledged: true,
        totpCode: validTotpStep1,
      },
    }
  );
  assert.equal(reDelete.status, 200);

  // Advance timestamps past 30 days
  const thirtyFiveDaysAgo = new Date(Date.now() - 35 * 24 * 60 * 60 * 1000).toISOString();
  const fiveDaysAgo = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000).toISOString();
  await h.db
    .prepare('UPDATE companies SET deleted_at = ?, purge_after = ? WHERE id = ?')
    .bind(thirtyFiveDaysAgo, fiveDaysAgo, cleanComp.id)
    .run();

  const purgeRes = await h.call(
    adminDeletedPurgePost,
    'https://app.buffetech.com.br/api/admin/deleted-companies/purge',
    { token: founder.token, body: {} }
  );
  assert.equal(purgeRes.status, 200);
  assert.ok(Number(purgeRes.data.purgedCount) >= 1);
  assert.ok((purgeRes.data.purgedCompanyIds as string[]).includes(cleanComp.id));

  // Verify PII scrubbed while minimal fiscal values preserved
  const purgedCompany = await h.db
    .prepare('SELECT legal_name, trade_name, document, whatsapp, pix_key, purged_at FROM companies WHERE id = ?')
    .bind(cleanComp.id)
    .first<Record<string, string | null>>();
  assert.equal(purgedCompany?.document, 'ANONIMIZADO');
  assert.equal(purgedCompany?.whatsapp, 'ANONIMIZADO');
  assert.equal(purgedCompany?.pix_key, null);
  assert.equal(purgedCompany?.trade_name, null);
  assert.ok(purgedCompany?.purged_at);

  const purgedClient = await h.db
    .prepare('SELECT name, document, whatsapp, email FROM clients WHERE id = ?')
    .bind('cli-clean-1')
    .first<Record<string, string | null>>();
  assert.equal(purgedClient?.name, 'Cliente Anonimizado');
  assert.equal(purgedClient?.document, null);
  assert.equal(purgedClient?.email, null);

  const preservedCharge = await h.db
    .prepare('SELECT amount_gross, split_fee, amount_net, due_date, status, description, payment_link, pix_copy_paste FROM charges WHERE id = ?')
    .bind('chg-paid-1')
    .first<Record<string, unknown>>();
  assert.equal(preservedCharge?.amount_gross, 18000);
  assert.equal(preservedCharge?.split_fee, 360);
  assert.equal(preservedCharge?.amount_net, 17640);
  assert.equal(preservedCharge?.status, 'PAGO');
  assert.equal(preservedCharge?.payment_link, null);
  assert.equal(preservedCharge?.pix_copy_paste, null);

  const preservedContract = await h.db
    .prepare('SELECT code, status, signature_hash, signer_name, signer_cpf, signature_image_base64 FROM contracts WHERE id = ?')
    .bind('ctr-done-1')
    .first<Record<string, string | null>>();
  assert.equal(preservedContract?.code, 'CTR-2025-999');
  assert.equal(preservedContract?.status, 'ASSINADO');
  assert.equal(preservedContract?.signature_hash, 'sha256-fiscal-hash-preserved');
  assert.equal(preservedContract?.signer_name, null);
  assert.equal(preservedContract?.signer_cpf, null);
  assert.equal(preservedContract?.signature_image_base64, null);

  const remainingProposals = await h.db
    .prepare('SELECT COUNT(*) AS cnt FROM proposals WHERE company_id = ?')
    .bind(cleanComp.id)
    .first<{ cnt: number }>();
  assert.equal(Number(remainingProposals?.cnt ?? 0), 0);

  // Cannot restore after purge -> HTTP 409
  const restoreAfterPurge = await h.call(
    adminDeletedRestorePost,
    `https://app.buffetech.com.br/api/admin/deleted-companies/${cleanComp.id}/restore`,
    { token: masterAdmin.token, params: { id: cleanComp.id }, body: {} }
  );
  assert.equal(restoreAfterPurge.status, 409);

  // --- TEST 8: Audit log hygiene (no PII or secrets) ---
  const sovRes = await h.call(sovereigntyGet, 'https://app.buffetech.com.br/api/admin/sovereignty', {
    method: 'GET',
    token: founder.token,
  });
  assert.equal(sovRes.status, 200);
  const logs = sovRes.data.auditLogs as Array<{
    action: string;
    targetUserId: string | null;
    detail: string;
  }>;
  const softDelLog = logs.find((l) => l.action === 'COMPANY_SOFT_DELETED' && l.targetUserId === cleanComp.id);
  const restoreLog = logs.find((l) => l.action === 'COMPANY_RESTORED' && l.targetUserId === cleanComp.id);
  const purgeLog = logs.find((l) => l.action === 'COMPANY_PURGED' && l.targetUserId === cleanComp.id);
  assert.ok(softDelLog, 'COMPANY_SOFT_DELETED audit log missing');
  assert.ok(restoreLog, 'COMPANY_RESTORED audit log missing');
  assert.ok(purgeLog, 'COMPANY_PURGED audit log missing');

  const serializedLogs = JSON.stringify(logs);
  for (const forbiddenSecretOrPii of [
    '98.765.432/0001-10',
    '999.888.777-66',
    'chave-pix-filial-999',
    '(11) 98888-7777',
    validTotpStep0,
    validTotpStep1,
    tenantA.totpSecret,
    'TestFounderInit#2026!',
  ]) {
    assert.equal(
      serializedLogs.includes(forbiddenSecretOrPii),
      false,
      `Audit logs must never leak sensitive data: ${forbiddenSecretOrPii}`
    );
  }
});

test('Founder-only Immediate Purge (before 30 days) + Bulk Purge RBAC + Master Admin 30d restore preserved', async () => {
  const h = createHarness();
  const founder = await activateAccountWithTotp(
    h,
    'willian.correia@buffetech.com.br',
    'TestFounderInit#2026!'
  );
  const masterAdmin = await activateAccountWithTotp(
    h,
    'adm.mestre@buffetech.com.br',
    'TestMasterInit#2026!'
  );
  const tenant = await provisionClientUser(h, masterAdmin.token, {
    name: 'João Banquete',
    email: 'joao@banquetesilva.com.br',
    companyName: 'Banquete Silva',
  });

  // Create active company and a company to soft-delete (deleted 2 days ago, 28 days remaining)
  const activeComp = await createCompanyApi(h, tenant.token, {
    tradeName: 'Banquete Matriz Ativa',
    legalName: 'Banquete Silva Matriz Ltda',
    cnpj: '21.333.444/0001-55',
  });
  const targetComp = await createCompanyApi(h, tenant.token, {
    tradeName: 'Banquete Espaço Jardim',
    legalName: 'Banquete Espaço Jardim Eventos Ltda',
    cnpj: '31.444.555/0001-66',
    pixKey: 'pix-secreta-jardim@banquete.com.br',
  });
  const restorableComp = await createCompanyApi(h, tenant.token, {
    tradeName: 'Banquete Restaurável',
    legalName: 'Banquete Restaurável Ltda',
    cnpj: '41.555.666/0001-77',
  });

  const nowIso = new Date().toISOString();
  const pastDate = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

  // Seed PII + fiscal history on targetComp so we verify exact same anonymization routine as post-30d purge
  await h.db
    .prepare(
      `INSERT INTO clients (id, tenant_id, owner_id, company_id, name, document, whatsapp, email, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      'cli-imm-1',
      tenant.tenantId,
      tenant.userId,
      targetComp.id,
      'Noiva Juliana',
      '444.555.666-77',
      '(11) 96666-5555',
      'juliana.noiva@example.com',
      nowIso,
      nowIso
    )
    .run();

  await h.db
    .prepare(
      `INSERT INTO events (id, tenant_id, owner_id, company_id, client_id, title, event_type, event_date, guests_count, location, estimated_value, status, portal_token, guests_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      'evt-imm-1',
      tenant.tenantId,
      tenant.userId,
      targetComp.id,
      'cli-imm-1',
      'Casamento Juliana & Marcos',
      'Casamento',
      pastDate,
      220,
      'Espaço Jardim - Rua Secreta, 100',
      45000,
      'CONCLUIDO',
      'portal-imm-1',
      '[{"name":"Convidado VIP"}]',
      nowIso,
      nowIso
    )
    .run();

  await h.db
    .prepare(
      `INSERT INTO charges (id, tenant_id, owner_id, company_id, client_id, event_id, description, method, amount_gross, split_fee, amount_net, due_date, status, payment_link, pix_copy_paste, paid_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      'chg-imm-1',
      tenant.tenantId,
      tenant.userId,
      targetComp.id,
      'cli-imm-1',
      'evt-imm-1',
      'Parcela final casamento Juliana',
      'PIX',
      45000,
      900,
      44100,
      pastDate,
      'PAGO',
      'https://pay.example.com/imm-1',
      '00020101021226PIXSECRET',
      nowIso,
      nowIso,
      nowIso
    )
    .run();

  await h.db
    .prepare(
      `INSERT INTO contracts (id, tenant_id, owner_id, company_id, client_id, event_id, code, title, content_html, status, sign_token, signer_name, signer_cpf, signature_image_base64, signature_hash, signed_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      'ctr-imm-1',
      tenant.tenantId,
      tenant.userId,
      targetComp.id,
      'cli-imm-1',
      'evt-imm-1',
      'CTR-IMM-2026',
      'Contrato Banquete Jardim - Noiva Juliana',
      '<p>CPF 444.555.666-77 Assinado</p>',
      'ASSINADO',
      'sign-imm-1',
      'Juliana Noiva',
      '444.555.666-77',
      'data:image/png;base64,iVBORw0KGgo=',
      'sha256-imm-fiscal-hash',
      nowIso,
      nowIso,
      nowIso
    )
    .run();

  await h.db
    .prepare(
      `INSERT INTO proposals (id, tenant_id, owner_id, company_id, code, lead_name, client_whatsapp, event_type, event_date, total_amount, status, public_token, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      'prop-imm-1',
      tenant.tenantId,
      tenant.userId,
      targetComp.id,
      'PROP-IMM-1',
      'Juliana',
      '(11) 96666-5555',
      'Casamento',
      pastDate,
      45000,
      'APROVADA',
      'prop-imm-tok',
      nowIso,
      nowIso
    )
    .run();

  // Align totp_last_step for tenant & founder so multiple monotonic codes work within same test run
  const baseStep = Math.floor(Date.now() / 1000 / 30);
  await h.db
    .prepare('UPDATE users SET totp_last_step = ? WHERE id IN (?, ?)')
    .bind(baseStep - 4, tenant.userId, founder.userId)
    .run();

  // Soft-delete targetComp and restorableComp
  const delTarget = await h.call(
    companyDelete,
    `https://app.buffetech.com.br/api/companies/${targetComp.id}`,
    {
      method: 'DELETE',
      token: tenant.token,
      params: { id: targetComp.id },
      body: {
        typedCompanyName: 'Banquete Espaço Jardim',
        acknowledged: true,
        totpCode: await generateTotpAtStep(tenant.totpSecret, baseStep - 1),
      },
    }
  );
  assert.equal(delTarget.status, 200);

  const delRestorable = await h.call(
    companyDelete,
    `https://app.buffetech.com.br/api/companies/${restorableComp.id}`,
    {
      method: 'DELETE',
      token: tenant.token,
      params: { id: restorableComp.id },
      body: {
        typedCompanyName: 'Banquete Restaurável',
        acknowledged: true,
        totpCode: await generateTotpAtStep(tenant.totpSecret, baseStep),
      },
    }
  );
  assert.equal(delRestorable.status, 200);

  // Set targetComp deleted 2 days ago (28 days remaining inside 30-day window)
  const twoDaysAgoIso = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();
  const twentyEightDaysLaterIso = new Date(Date.now() + 28 * 24 * 60 * 60 * 1000).toISOString();
  await h.db
    .prepare('UPDATE companies SET deleted_at = ?, purge_after = ? WHERE id = ?')
    .bind(twoDaysAgoIso, twentyEightDaysLaterIso, targetComp.id)
    .run();

  const founderTotpStep0 = await generateTotpAtStep(founder.totpSecret, baseStep);

  // 1. Unauthenticated -> HTTP 401 on purge-now and bulk purge
  const unauthPurgeNow = await h.call(
    adminDeletedPurgeNowPost,
    `https://app.buffetech.com.br/api/admin/deleted-companies/${targetComp.id}/purge-now`,
    {
      params: { id: targetComp.id },
      body: { typedCompanyName: 'Banquete Espaço Jardim', acknowledged: true, totpCode: founderTotpStep0 },
    }
  );
  assert.equal(unauthPurgeNow.status, 401);

  const unauthBulkPurge = await h.call(
    adminDeletedPurgePost,
    'https://app.buffetech.com.br/api/admin/deleted-companies/purge',
    { body: {} }
  );
  assert.equal(unauthBulkPurge.status, 401);

  // 2. Client -> HTTP 403 on purge-now and bulk purge
  const clientPurgeNow = await h.call(
    adminDeletedPurgeNowPost,
    `https://app.buffetech.com.br/api/admin/deleted-companies/${targetComp.id}/purge-now`,
    {
      token: tenant.token,
      params: { id: targetComp.id },
      body: { typedCompanyName: 'Banquete Espaço Jardim', acknowledged: true, totpCode: founderTotpStep0 },
    }
  );
  assert.equal(clientPurgeNow.status, 403);

  const clientBulkPurge = await h.call(
    adminDeletedPurgePost,
    'https://app.buffetech.com.br/api/admin/deleted-companies/purge',
    { token: tenant.token, body: {} }
  );
  assert.equal(clientBulkPurge.status, 403);

  // 3. Master Admin -> HTTP 403 on purge-now and bulk purge; operation stays deleted & restorable!
  const masterTotpStep0 = await generateTotpAtStep(masterAdmin.totpSecret, baseStep);
  const masterPurgeNow = await h.call(
    adminDeletedPurgeNowPost,
    `https://app.buffetech.com.br/api/admin/deleted-companies/${targetComp.id}/purge-now`,
    {
      token: masterAdmin.token,
      params: { id: targetComp.id },
      body: { typedCompanyName: 'Banquete Espaço Jardim', acknowledged: true, totpCode: masterTotpStep0 },
    }
  );
  assert.equal(masterPurgeNow.status, 403);
  assert.equal(masterPurgeNow.data.code, 'FOUNDER_ONLY');

  const masterBulkPurge = await h.call(
    adminDeletedPurgePost,
    'https://app.buffetech.com.br/api/admin/deleted-companies/purge',
    { token: masterAdmin.token, body: {} }
  );
  assert.equal(masterBulkPurge.status, 403);
  assert.equal(masterBulkPurge.data.code, 'FOUNDER_ONLY');

  // Master Admin STILL preserves ability to restore restorableComp within 30 days
  const masterRestoreRes = await h.call(
    adminDeletedRestorePost,
    `https://app.buffetech.com.br/api/admin/deleted-companies/${restorableComp.id}/restore`,
    { token: masterAdmin.token, params: { id: restorableComp.id }, body: {} }
  );
  assert.equal(masterRestoreRes.status, 200);
  assert.equal(masterRestoreRes.data.alreadyActive, false);

  // 4. Founder validation checks on purge-now (active op 409, mismatched name 400, missing ack 400, wrong TOTP 401)
  const activeOpPurge = await h.call(
    adminDeletedPurgeNowPost,
    `https://app.buffetech.com.br/api/admin/deleted-companies/${activeComp.id}/purge-now`,
    {
      token: founder.token,
      params: { id: activeComp.id },
      body: { typedCompanyName: 'Banquete Matriz Ativa', acknowledged: true, totpCode: founderTotpStep0 },
    }
  );
  assert.equal(activeOpPurge.status, 409);

  const wrongNamePurge = await h.call(
    adminDeletedPurgeNowPost,
    `https://app.buffetech.com.br/api/admin/deleted-companies/${targetComp.id}/purge-now`,
    {
      token: founder.token,
      params: { id: targetComp.id },
      body: { typedCompanyName: 'Nome Errado', acknowledged: true, totpCode: founderTotpStep0 },
    }
  );
  assert.equal(wrongNamePurge.status, 400);

  const noAckPurge = await h.call(
    adminDeletedPurgeNowPost,
    `https://app.buffetech.com.br/api/admin/deleted-companies/${targetComp.id}/purge-now`,
    {
      token: founder.token,
      params: { id: targetComp.id },
      body: { typedCompanyName: 'Banquete Espaço Jardim', acknowledged: false, totpCode: founderTotpStep0 },
    }
  );
  assert.equal(noAckPurge.status, 400);

  const wrongTotpPurge = await h.call(
    adminDeletedPurgeNowPost,
    `https://app.buffetech.com.br/api/admin/deleted-companies/${targetComp.id}/purge-now`,
    {
      token: founder.token,
      params: { id: targetComp.id },
      body: { typedCompanyName: 'Banquete Espaço Jardim', acknowledged: true, totpCode: '000000' },
    }
  );
  assert.equal(wrongTotpPurge.status, 401);

  // Verify targetComp was NOT purged during failed validations
  const stillDeleted = await h.db
    .prepare('SELECT purged_at FROM companies WHERE id = ?')
    .bind(targetComp.id)
    .first<{ purged_at: string | null }>();
  assert.equal(stillDeleted?.purged_at, null);

  // 5. TOTP anti-replay check: consume baseStep - 1, then try reusing baseStep - 1 -> 401
  const founderStepMinus1 = await generateTotpAtStep(founder.totpSecret, baseStep - 1);
  // Simulate founder having used baseStep - 1 right before this call
  await h.db
    .prepare('UPDATE users SET totp_last_step = ? WHERE id = ?')
    .bind(baseStep - 1, founder.userId)
    .run();

  const replayTotpPurge = await h.call(
    adminDeletedPurgeNowPost,
    `https://app.buffetech.com.br/api/admin/deleted-companies/${targetComp.id}/purge-now`,
    {
      token: founder.token,
      params: { id: targetComp.id },
      body: {
        typedCompanyName: 'Banquete Espaço Jardim',
        acknowledged: true,
        totpCode: founderStepMinus1,
      },
    }
  );
  assert.equal(replayTotpPurge.status, 401);
  assert.equal(replayTotpPurge.data.code, 'TOTP_CODE_REUSED');

  // 6. Founder executes valid immediate purge before 30-day window expires -> HTTP 200
  const okPurgeNow = await h.call(
    adminDeletedPurgeNowPost,
    `https://app.buffetech.com.br/api/admin/deleted-companies/${targetComp.id}/purge-now`,
    {
      token: founder.token,
      params: { id: targetComp.id },
      body: {
        typedCompanyName: 'Banquete Espaço Jardim',
        acknowledged: true,
        totpCode: founderTotpStep0,
      },
    }
  );
  assert.equal(okPurgeNow.status, 200);
  assert.equal(okPurgeNow.data.alreadyPurged, false);
  assert.ok(okPurgeNow.data.purgedAt);

  // Idempotent repeat call -> HTTP 200 alreadyPurged: true
  const repeatPurgeNow = await h.call(
    adminDeletedPurgeNowPost,
    `https://app.buffetech.com.br/api/admin/deleted-companies/${targetComp.id}/purge-now`,
    {
      token: founder.token,
      params: { id: targetComp.id },
      body: {
        typedCompanyName: 'Banquete Espaço Jardim',
        acknowledged: true,
        totpCode: founderTotpStep0,
      },
    }
  );
  assert.equal(repeatPurgeNow.status, 200);
  assert.equal(repeatPurgeNow.data.alreadyPurged, true);

  // Verify identical anonymization + minimal fiscal preservation
  const purgedCompRow = await h.db
    .prepare('SELECT legal_name, trade_name, document, whatsapp, pix_key, purged_at FROM companies WHERE id = ?')
    .bind(targetComp.id)
    .first<Record<string, string | null>>();
  assert.equal(purgedCompRow?.document, 'ANONIMIZADO');
  assert.equal(purgedCompRow?.whatsapp, 'ANONIMIZADO');
  assert.equal(purgedCompRow?.pix_key, null);
  assert.equal(purgedCompRow?.trade_name, null);
  assert.ok(purgedCompRow?.purged_at);

  const purgedCliRow = await h.db
    .prepare('SELECT name, document, whatsapp, email FROM clients WHERE id = ?')
    .bind('cli-imm-1')
    .first<Record<string, string | null>>();
  assert.equal(purgedCliRow?.name, 'Cliente Anonimizado');
  assert.equal(purgedCliRow?.document, null);
  assert.equal(purgedCliRow?.email, null);

  const preservedChg = await h.db
    .prepare('SELECT amount_gross, split_fee, amount_net, status, payment_link, pix_copy_paste FROM charges WHERE id = ?')
    .bind('chg-imm-1')
    .first<Record<string, unknown>>();
  assert.equal(preservedChg?.amount_gross, 45000);
  assert.equal(preservedChg?.split_fee, 900);
  assert.equal(preservedChg?.amount_net, 44100);
  assert.equal(preservedChg?.status, 'PAGO');
  assert.equal(preservedChg?.payment_link, null);
  assert.equal(preservedChg?.pix_copy_paste, null);

  const preservedCtr = await h.db
    .prepare('SELECT code, status, signature_hash, signer_name, signer_cpf, signature_image_base64 FROM contracts WHERE id = ?')
    .bind('ctr-imm-1')
    .first<Record<string, string | null>>();
  assert.equal(preservedCtr?.code, 'CTR-IMM-2026');
  assert.equal(preservedCtr?.status, 'ASSINADO');
  assert.equal(preservedCtr?.signature_hash, 'sha256-imm-fiscal-hash');
  assert.equal(preservedCtr?.signer_name, null);
  assert.equal(preservedCtr?.signer_cpf, null);
  assert.equal(preservedCtr?.signature_image_base64, null);

  const remProps = await h.db
    .prepare('SELECT COUNT(*) AS cnt FROM proposals WHERE company_id = ?')
    .bind(targetComp.id)
    .first<{ cnt: number }>();
  assert.equal(Number(remProps?.cnt ?? 0), 0);

  // Disappears from deleted list and active list, and restore returns 409 even for Founder
  const deletedListAfter = await h.call(
    adminDeletedListGet,
    'https://app.buffetech.com.br/api/admin/deleted-companies',
    { method: 'GET', token: founder.token }
  );
  assert.equal(deletedListAfter.status, 200);
  const listedDeletedIds = (deletedListAfter.data.deletedCompanies as Array<{ id: string }>).map(
    (r) => r.id
  );
  assert.equal(listedDeletedIds.includes(targetComp.id), false);

  const clientListAfter = await h.call(companiesGet, 'https://app.buffetech.com.br/api/companies', {
    method: 'GET',
    token: tenant.token,
  });
  const clientActiveIds = (clientListAfter.data.companies as Array<{ id: string }>).map((c) => c.id);
  assert.equal(clientActiveIds.includes(targetComp.id), false);
  assert.equal(clientActiveIds.includes(activeComp.id), true);

  const founderRestoreAfter = await h.call(
    adminDeletedRestorePost,
    `https://app.buffetech.com.br/api/admin/deleted-companies/${targetComp.id}/restore`,
    { token: founder.token, params: { id: targetComp.id }, body: {} }
  );
  assert.equal(founderRestoreAfter.status, 409);

  // 7. Audit log records COMPANY_IMMEDIATE_PURGED with founder & pre-deadline info, zero PII/TOTP/passwords
  const sovAfter = await h.call(sovereigntyGet, 'https://app.buffetech.com.br/api/admin/sovereignty', {
    method: 'GET',
    token: founder.token,
  });
  assert.equal(sovAfter.status, 200);
  const immLogs = (
    sovAfter.data.auditLogs as Array<{
      action: string;
      actorEmail: string;
      targetUserId: string | null;
      detail: string;
    }>
  ).filter((l) => l.action === 'COMPANY_IMMEDIATE_PURGED' && l.targetUserId === targetComp.id);
  assert.equal(immLogs.length, 1);
  assert.equal(immLogs[0].actorEmail, 'willian.correia@buffetech.com.br');
  assert.match(immLogs[0].detail, /antes do prazo de 30 dias/i);

  const serializedImmLogs = JSON.stringify(immLogs);
  for (const forbidden of [
    '31.444.555/0001-66',
    '444.555.666-77',
    'pix-secreta-jardim@banquete.com.br',
    'juliana.noiva@example.com',
    founderTotpStep0,
    founder.totpSecret,
    'TestFounderInit#2026!',
  ]) {
    assert.equal(
      serializedImmLogs.includes(forbidden),
      false,
      `Immediate purge audit log leaked sensitive data: ${forbidden}`
    );
  }
});
