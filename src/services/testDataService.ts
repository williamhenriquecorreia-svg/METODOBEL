import {
  isAdminRole,
  normalizeUserRole,
  type Client,
  type Company,
  type EventItem,
  type TestDataClientBundle,
  type TestDataDeletionResult,
  type TestDataOperationCounts,
  type TestDataOperationKpis,
  type TestDataStatusSummary,
  type User,
} from '../types';
import { apiClient, isCloudflareApiConfigured } from './apiClient';
import { storageService } from './storageService';

export const TEST_DATA_DELETE_PHRASE = 'APAGAR DADOS DE TESTE';

const WORKSPACE_STORAGE_KEY = 'buffetech_workspace_state_v5';
const FINANCE_STORAGE_KEY = 'buffetech_finance_state_v2';
const JURIDICO_STORAGE_KEY = 'buffetech_juridico_state_v2';
const COMERCIAL_STORAGE_KEY = 'buffetech_comercial_state_v2';
const OPERACIONAL_STORAGE_KEY = 'buffetech_operacional_v2';
const EQUIPE_STORAGE_KEY = 'buffetech_equipe_v2';
const ACERVO_STORAGE_KEY = 'buffetech_acervo_v2';

/**
 * Only `founder` and real `master_admin` (`!user.isTest`) may view, generate, filter,
 * or delete PF/PJ test data. Clients, team members, and test admins (`isTest === true`)
 * NEVER have access.
 */
export function canManageTestData(
  user: Pick<User, 'role' | 'email' | 'isTest'> | null | undefined
): boolean {
  if (!user) return false;
  const role = normalizeUserRole(user.role, user.email);
  if (role === 'founder') return true;
  return isAdminRole(role, user.email) && !user.isTest;
}

function readJson<T>(key: string): T | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage quota fallback
  }
}

function isMarkedTestRecord(item: unknown): boolean {
  return Boolean(item && typeof item === 'object' && (item as { isTestData?: unknown }).isTestData === true);
}

/**
 * Removes ONLY records explicitly tagged with `isTestData === true` from all local module stores.
 * Never alters or removes any real record (`!isTestData`), even if it has a similar name.
 */
export function clearTestDataFromLocalStores(userId?: string): void {
  if (typeof window === 'undefined' || !window.localStorage) return;

  // 1. Core Workspace store (companiesByUser, finalClients, events)
  const ws = readJson<{
    companiesByUser?: Record<string, Company[]>;
    activeCompanyByUser?: Record<string, string | null>;
    finalClients?: Client[];
    events?: EventItem[];
    [key: string]: unknown;
  }>(WORKSPACE_STORAGE_KEY);
  if (ws) {
    const removedCompanyIds = new Set<string>();
    if (ws.companiesByUser) {
      for (const uid of Object.keys(ws.companiesByUser)) {
        const list = ws.companiesByUser[uid] || [];
        for (const c of list) {
          if (c.isTestData) removedCompanyIds.add(c.id);
        }
        ws.companiesByUser[uid] = list.filter((c) => !c.isTestData);
      }
    }
    if (ws.activeCompanyByUser) {
      for (const uid of Object.keys(ws.activeCompanyByUser)) {
        const activeId = ws.activeCompanyByUser[uid];
        if (activeId && removedCompanyIds.has(activeId)) {
          const remaining = ws.companiesByUser?.[uid] || [];
          ws.activeCompanyByUser[uid] = remaining.find((c) => !c.deletedAt)?.id || null;
        }
      }
      if (userId && ws.activeCompanyByUser[userId] && removedCompanyIds.has(ws.activeCompanyByUser[userId]!)) {
        const remaining = ws.companiesByUser?.[userId] || [];
        ws.activeCompanyByUser[userId] = remaining.find((c) => !c.deletedAt)?.id || null;
      }
    }
    if (Array.isArray(ws.finalClients)) {
      ws.finalClients = ws.finalClients.filter((c) => !c.isTestData);
    }
    if (Array.isArray(ws.events)) {
      ws.events = ws.events.filter((e) => !e.isTestData);
    }
    writeJson(WORKSPACE_STORAGE_KEY, ws);
  }

  // 2. Financeiro store
  const fin = readJson<{ charges?: unknown[]; expenses?: unknown[]; [key: string]: unknown }>(
    FINANCE_STORAGE_KEY
  );
  if (fin) {
    if (Array.isArray(fin.charges)) fin.charges = fin.charges.filter((r) => !isMarkedTestRecord(r));
    if (Array.isArray(fin.expenses)) fin.expenses = fin.expenses.filter((r) => !isMarkedTestRecord(r));
    writeJson(FINANCE_STORAGE_KEY, fin);
  }

  // 3. Jurídico store
  const jur = readJson<{ contracts?: unknown[]; [key: string]: unknown }>(JURIDICO_STORAGE_KEY);
  if (jur) {
    if (Array.isArray(jur.contracts)) {
      jur.contracts = jur.contracts.filter((r) => !isMarkedTestRecord(r));
    }
    writeJson(JURIDICO_STORAGE_KEY, jur);
  }

  // 4. Comercial store
  const com = readJson<{ leads?: unknown[]; proposals?: unknown[]; [key: string]: unknown }>(
    COMERCIAL_STORAGE_KEY
  );
  if (com) {
    if (Array.isArray(com.leads)) com.leads = com.leads.filter((r) => !isMarkedTestRecord(r));
    if (Array.isArray(com.proposals)) {
      com.proposals = com.proposals.filter((r) => !isMarkedTestRecord(r));
    }
    writeJson(COMERCIAL_STORAGE_KEY, com);
  }

  // 5. Operacional store
  const op = readJson<{ ingredients?: unknown[]; recipes?: unknown[]; [key: string]: unknown }>(
    OPERACIONAL_STORAGE_KEY
  );
  if (op) {
    if (Array.isArray(op.ingredients)) {
      op.ingredients = op.ingredients.filter((r) => !isMarkedTestRecord(r));
    }
    if (Array.isArray(op.recipes)) op.recipes = op.recipes.filter((r) => !isMarkedTestRecord(r));
    writeJson(OPERACIONAL_STORAGE_KEY, op);
  }

  // 6. Equipe store
  const eq = readJson<{ freelancers?: unknown[]; [key: string]: unknown }>(EQUIPE_STORAGE_KEY);
  if (eq) {
    if (Array.isArray(eq.freelancers)) {
      eq.freelancers = eq.freelancers.filter((r) => !isMarkedTestRecord(r));
    }
    writeJson(EQUIPE_STORAGE_KEY, eq);
  }

  // 7. Acervo store
  const ac = readJson<{ assets?: unknown[]; [key: string]: unknown }>(ACERVO_STORAGE_KEY);
  if (ac) {
    if (Array.isArray(ac.assets)) ac.assets = ac.assets.filter((r) => !isMarkedTestRecord(r));
    writeJson(ACERVO_STORAGE_KEY, ac);
  }
}

/**
 * Surgically replaces ONLY `isTestData === true` entries in local module stores with the server-marked bundle.
 * Preserves 100% of real records in every store.
 */
export function applyTestDataBundleToLocalStores(
  bundle: TestDataClientBundle | null | undefined,
  userId: string
): void {
  if (typeof window === 'undefined' || !window.localStorage) return;

  // Always clear stale marked test entries first without touching real records
  clearTestDataFromLocalStores(userId);
  if (!bundle) return;

  // 1. Core Workspace store
  const ws = readJson<{
    companiesByUser?: Record<string, Company[]>;
    finalClients?: Client[];
    events?: EventItem[];
    [key: string]: unknown;
  }>(WORKSPACE_STORAGE_KEY) || {
    companiesByUser: {},
    finalClients: [],
    events: [],
  };

  ws.companiesByUser = ws.companiesByUser || {};
  const existingRealCompanies = (ws.companiesByUser[userId] || []).filter((c) => !c.isTestData);
  const ownedTestCompanies = bundle.companies.map((c) => ({
    ...c,
    ownerUserId: c.ownerUserId || userId,
    isTestData: true,
  }));
  ws.companiesByUser[userId] = [...existingRealCompanies, ...ownedTestCompanies];

  ws.finalClients = [
    ...(ws.finalClients || []).filter((c) => !c.isTestData),
    ...bundle.clients.map((c) => ({ ...c, isTestData: true })),
  ];
  ws.events = [
    ...(ws.events || []).filter((e) => !e.isTestData),
    ...bundle.events.map((e) => ({ ...e, isTestData: true })),
  ];
  writeJson(WORKSPACE_STORAGE_KEY, ws);

  // 2. Financeiro store
  const fin = readJson<{
    charges: unknown[];
    expenses: unknown[];
    billingRulesByCompany: Record<string, unknown>;
    anticipationRequests?: unknown[];
  }>(FINANCE_STORAGE_KEY) || {
    charges: [],
    expenses: [],
    billingRulesByCompany: {},
    anticipationRequests: [],
  };
  fin.charges = [
    ...(fin.charges || []).filter((r) => !isMarkedTestRecord(r)),
    ...bundle.charges,
  ];
  fin.expenses = [
    ...(fin.expenses || []).filter((r) => !isMarkedTestRecord(r)),
    ...bundle.expenses,
  ];
  writeJson(FINANCE_STORAGE_KEY, fin);

  // 3. Jurídico store
  const jur = readJson<{
    contracts: unknown[];
    addenda: unknown[];
    customTemplates: unknown[];
  }>(JURIDICO_STORAGE_KEY) || {
    contracts: [],
    addenda: [],
    customTemplates: [],
  };
  jur.contracts = [
    ...(jur.contracts || []).filter((r) => !isMarkedTestRecord(r)),
    ...bundle.contracts,
  ];
  writeJson(JURIDICO_STORAGE_KEY, jur);

  // 4. Comercial store
  const com = readJson<{
    leads: unknown[];
    proposals: unknown[];
    portals: unknown[];
  }>(COMERCIAL_STORAGE_KEY) || {
    leads: [],
    proposals: [],
    portals: [],
  };
  com.leads = [
    ...(com.leads || []).filter((r) => !isMarkedTestRecord(r)),
    ...bundle.leads,
  ];
  com.proposals = [
    ...(com.proposals || []).filter((r) => !isMarkedTestRecord(r)),
    ...bundle.proposals,
  ];
  writeJson(COMERCIAL_STORAGE_KEY, com);

  // 5. Operacional store
  const op = readJson<{
    ingredients: unknown[];
    recipes: unknown[];
    checkedByCompany: Record<string, string[]>;
  }>(OPERACIONAL_STORAGE_KEY) || {
    ingredients: [],
    recipes: [],
    checkedByCompany: {},
  };
  op.ingredients = [
    ...(op.ingredients || []).filter((r) => !isMarkedTestRecord(r)),
    ...bundle.ingredients,
  ];
  op.recipes = [
    ...(op.recipes || []).filter((r) => !isMarkedTestRecord(r)),
    ...bundle.recipes,
  ];
  writeJson(OPERACIONAL_STORAGE_KEY, op);

  // 6. Equipe store
  const eq = readJson<{
    freelancers: unknown[];
    assignments: unknown[];
  }>(EQUIPE_STORAGE_KEY) || {
    freelancers: [],
    assignments: [],
  };
  eq.freelancers = [
    ...(eq.freelancers || []).filter((r) => !isMarkedTestRecord(r)),
    ...bundle.freelancers,
  ];
  writeJson(EQUIPE_STORAGE_KEY, eq);

  // 7. Acervo store
  const ac = readJson<{
    assets: unknown[];
    allocations: unknown[];
  }>(ACERVO_STORAGE_KEY) || {
    assets: [],
    allocations: [],
  };
  ac.assets = [
    ...(ac.assets || []).filter((r) => !isMarkedTestRecord(r)),
    ...bundle.assets,
  ];
  writeJson(ACERVO_STORAGE_KEY, ac);
}

// ============================================================================
// Local Preview Generator (ONLY used in AI Studio / localhost when API is not configured)
// ============================================================================

function buildFictionalCpfLocal(base9: string): string {
  const digits = base9.replace(/\D/g, '').padEnd(9, '0').slice(0, 9).split('').map(Number);
  let s1 = 0;
  for (let i = 0; i < 9; i++) s1 += digits[i] * (10 - i);
  const r1 = (s1 * 10) % 11;
  const d1 = r1 === 10 ? 0 : r1;
  let s2 = 0;
  for (let i = 0; i < 9; i++) s2 += digits[i] * (11 - i);
  s2 += d1 * 2;
  const r2 = (s2 * 10) % 11;
  const d2 = r2 === 10 ? 0 : r2;
  const full = [...digits, d1, d2].join('');
  return `${full.slice(0, 3)}.${full.slice(3, 6)}.${full.slice(6, 9)}-${full.slice(9, 11)}`;
}

function buildFictionalCnpjLocal(base12: string): string {
  const digits = base12.replace(/\D/g, '').padEnd(12, '0').slice(0, 12).split('').map(Number);
  const w1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const w2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const r1 = digits.reduce((a, n, i) => a + n * w1[i], 0) % 11;
  const d1 = r1 < 2 ? 0 : 11 - r1;
  const withD1 = [...digits, d1];
  const r2 = withD1.reduce((a, n, i) => a + n * w2[i], 0) % 11;
  const d2 = r2 < 2 ? 0 : 11 - r2;
  const full = [...withD1, d2].join('');
  return `${full.slice(0, 2)}.${full.slice(2, 5)}.${full.slice(5, 8)}/${full.slice(8, 12)}-${full.slice(12, 14)}`;
}

function emptyOpCounts(kind: 'PF' | 'PJ'): TestDataOperationCounts {
  return {
    companyId: null,
    companyName:
      kind === 'PF' ? 'TESTE PF — Buffet Pessoa Física' : 'TESTE PJ — Buffet Pessoa Jurídica LTDA',
    clients: 0,
    clientsPF: 0,
    clientsPJ: 0,
    events: 0,
    charges: 0,
    expenses: 0,
    contracts: 0,
    proposals: 0,
    inventoryItems: 0,
    freelancers: 0,
    total: 0,
  };
}

function emptyOpKpis(): TestDataOperationKpis {
  return {
    eventsCount: 0,
    activeEventsCount: 0,
    estimatedEventsValue: 0,
    chargesGrossTotal: 0,
    chargesPaidTotal: 0,
    chargesPendingTotal: 0,
    chargesOverdueTotal: 0,
    expensesTotal: 0,
    proposalsTotalValue: 0,
    proposalsApprovedValue: 0,
  };
}

function computeLocalStatus(): TestDataStatusSummary {
  const ws = readJson<{
    companiesByUser?: Record<string, Company[]>;
    finalClients?: Client[];
    events?: EventItem[];
  }>(WORKSPACE_STORAGE_KEY);
  const fin = readJson<{
    charges?: Array<{ companyId: string; status: string; grossAmount: number; isTestData?: boolean }>;
    expenses?: Array<{ companyId: string; amount: number; isTestData?: boolean }>;
  }>(FINANCE_STORAGE_KEY);
  const jur = readJson<{ contracts?: Array<{ companyId: string; isTestData?: boolean }> }>(
    JURIDICO_STORAGE_KEY
  );
  const com = readJson<{
    proposals?: Array<{ companyId: string; status: string; totalValue: number; isTestData?: boolean }>;
  }>(COMERCIAL_STORAGE_KEY);
  const eq = readJson<{ freelancers?: Array<{ companyId: string; isTestData?: boolean }> }>(
    EQUIPE_STORAGE_KEY
  );
  const ac = readJson<{ assets?: Array<{ companyId: string; isTestData?: boolean }> }>(
    ACERVO_STORAGE_KEY
  );

  const allCompanies = Object.values(ws?.companiesByUser || {})
    .flat()
    .filter((c) => c.isTestData && !c.deletedAt);
  const uniqueCompanies = Array.from(new Map(allCompanies.map((c) => [c.id, c])).values());

  const pfComp = uniqueCompanies.find((c) => c.type === 'PF' || c.testKind === 'PF') || null;
  const pjComp = uniqueCompanies.find((c) => c.type === 'PJ' || c.testKind === 'PJ') || null;

  const clients = (ws?.finalClients || []).filter((c) => c.isTestData);
  const events = (ws?.events || []).filter((e) => e.isTestData);
  const charges = (fin?.charges || []).filter((c) => c.isTestData);
  const expenses = (fin?.expenses || []).filter((e) => e.isTestData);
  const contracts = (jur?.contracts || []).filter((c) => c.isTestData);
  const proposals = (com?.proposals || []).filter((p) => p.isTestData);
  const freelancers = (eq?.freelancers || []).filter((f) => f.isTestData);
  const assets = (ac?.assets || []).filter((a) => a.isTestData);

  const buildCounts = (comp: Company | null, kind: 'PF' | 'PJ'): TestDataOperationCounts => {
    if (!comp) return emptyOpCounts(kind);
    const opClients = clients.filter((c) => c.companyId === comp.id);
    const opEvents = events.filter((e) => e.companyId === comp.id);
    const opCharges = charges.filter((c) => c.companyId === comp.id);
    const opExpenses = expenses.filter((e) => e.companyId === comp.id);
    const opContracts = contracts.filter((c) => c.companyId === comp.id);
    const opProposals = proposals.filter((p) => p.companyId === comp.id);
    const opAssets = assets.filter((a) => a.companyId === comp.id);
    const opCrew = freelancers.filter((f) => f.companyId === comp.id);
    return {
      companyId: comp.id,
      companyName: comp.tradeName || comp.commercialName || comp.fullName || comp.legalName || `TESTE ${kind}`,
      clients: opClients.length,
      clientsPF: opClients.filter((c) => (c.personType || 'PF') === 'PF').length,
      clientsPJ: opClients.filter((c) => c.personType === 'PJ').length,
      events: opEvents.length,
      charges: opCharges.length,
      expenses: opExpenses.length,
      contracts: opContracts.length,
      proposals: opProposals.length,
      inventoryItems: opAssets.length,
      freelancers: opCrew.length,
      total:
        1 +
        opClients.length +
        opEvents.length +
        opCharges.length +
        opExpenses.length +
        opContracts.length +
        opProposals.length +
        opAssets.length +
        opCrew.length,
    };
  };

  const buildKpis = (comp: Company | null): TestDataOperationKpis => {
    if (!comp) return emptyOpKpis();
    const opEvents = events.filter((e) => e.companyId === comp.id);
    const opCharges = charges.filter((c) => c.companyId === comp.id);
    const opExpenses = expenses.filter((e) => e.companyId === comp.id);
    const opProposals = proposals.filter((p) => p.companyId === comp.id);
    return {
      eventsCount: opEvents.length,
      activeEventsCount: opEvents.filter((e) => e.status !== 'CANCELADO').length,
      estimatedEventsValue: opEvents
        .filter((e) => e.status !== 'CANCELADO')
        .reduce((s, e) => s + e.estimatedValue, 0),
      chargesGrossTotal: opCharges.reduce((s, c) => s + c.grossAmount, 0),
      chargesPaidTotal: opCharges.filter((c) => c.status === 'PAGO').reduce((s, c) => s + c.grossAmount, 0),
      chargesPendingTotal: opCharges
        .filter((c) => c.status === 'PENDENTE')
        .reduce((s, c) => s + c.grossAmount, 0),
      chargesOverdueTotal: opCharges
        .filter((c) => c.status === 'VENCIDO')
        .reduce((s, c) => s + c.grossAmount, 0),
      expensesTotal: opExpenses.reduce((s, e) => s + e.amount, 0),
      proposalsTotalValue: opProposals.reduce((s, p) => s + p.totalValue, 0),
      proposalsApprovedValue: opProposals
        .filter((p) => p.status === 'APROVADA')
        .reduce((s, p) => s + p.totalValue, 0),
    };
  };

  const totalMarkedRecords =
    uniqueCompanies.length +
    clients.length +
    events.length +
    charges.length +
    expenses.length +
    contracts.length +
    proposals.length +
    assets.length +
    freelancers.length;

  return {
    exists: totalMarkedRecords > 0,
    batchId: uniqueCompanies[0]?.testBatchId || null,
    createdAt: uniqueCompanies[0]?.createdAt || null,
    markedTables: [
      'companies',
      'clients',
      'events',
      'charges',
      'contracts',
      'proposals',
      'expenses',
      'inventory_items',
      'freelancers',
    ],
    byOperation: {
      pf: buildCounts(pfComp, 'PF'),
      pj: buildCounts(pjComp, 'PJ'),
    },
    byModule: {
      companies: uniqueCompanies.length,
      clients: clients.length,
      events: events.length,
      charges: charges.length,
      expenses: expenses.length,
      contracts: contracts.length,
      proposals: proposals.length,
      inventoryItems: assets.length,
      freelancers: freelancers.length,
    },
    totalMarkedRecords,
    kpis: {
      pf: buildKpis(pfComp),
      pj: buildKpis(pjComp),
    },
  };
}

function buildLocalPreviewBundle(ownerUserId: string): TestDataClientBundle {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const batchId = `testbatch_local_${Math.random().toString(36).slice(2, 10)}`;
  const isoDay = (delta: number) => new Date(nowMs + delta * 86_400_000).toISOString().slice(0, 10);

  const pfCompanyId = `cmp_test_pf_${batchId.slice(-6)}`;
  const pjCompanyId = `cmp_test_pj_${batchId.slice(-6)}`;

  const pfCpf = buildFictionalCpfLocal('901100001');
  const pjCnpj = buildFictionalCnpjLocal('901200010001');

  const companies: Company[] = [
    {
      id: pfCompanyId,
      ownerUserId,
      type: 'PF',
      fullName: 'TESTE PF — Buffet Pessoa Física',
      commercialName: 'TESTE PF — Buffet Pessoa Física',
      cpf: pfCpf,
      whatsapp: '(11) 90000-1001',
      cityState: 'São Paulo/SP',
      pixKey: 'teste.pf.operacao@exemplo.invalid',
      active: true,
      isTestData: true,
      testBatchId: batchId,
      testKind: 'PF',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: pjCompanyId,
      ownerUserId,
      type: 'PJ',
      legalName: 'TESTE PJ BUFFET E EVENTOS EMPRESARIAIS LTDA',
      tradeName: 'TESTE PJ — Buffet Pessoa Jurídica LTDA',
      cnpj: pjCnpj,
      taxRegime: 'SIMPLES_NACIONAL',
      whatsapp: '(11) 90000-2001',
      cityState: 'Campinas/SP',
      pixKey: 'teste.pj.operacao@exemplo.invalid',
      active: true,
      isTestData: true,
      testBatchId: batchId,
      testKind: 'PJ',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const clients: Client[] = [];
  const events: EventItem[] = [];
  const charges: Array<Record<string, unknown>> = [];
  const expenses: Array<Record<string, unknown>> = [];
  const contracts: Array<Record<string, unknown>> = [];
  const leads: Array<Record<string, unknown>> = [];
  const proposals: Array<Record<string, unknown>> = [];
  const ingredients: Array<Record<string, unknown>> = [];
  const recipes: Array<Record<string, unknown>> = [];
  const freelancers: Array<Record<string, unknown>> = [];
  const assets: Array<Record<string, unknown>> = [];

  (['PF', 'PJ'] as const).forEach((kind, opIdx) => {
    const compId = kind === 'PF' ? pfCompanyId : pjCompanyId;
    const compName =
      kind === 'PF' ? 'TESTE PF — Buffet Pessoa Física' : 'TESTE PJ — Buffet Pessoa Jurídica LTDA';
    const compLegal =
      kind === 'PF' ? 'TESTE PF — Buffet Pessoa Física' : 'TESTE PJ BUFFET E EVENTOS EMPRESARIAIS LTDA';
    const compDoc = kind === 'PF' ? pfCpf : pjCnpj;
    const tag = `TESTE ${kind}`;
    const baseOffset = opIdx === 0 ? 10 : 40;

    // 6 clients (3 PF + 3 PJ)
    const opClients: Client[] = [
      {
        id: `cli_test_${kind.toLowerCase()}_1_${batchId.slice(-5)}`,
        companyId: compId,
        personType: 'PF',
        name: `${tag} — Ana Beatriz Exemplo (PF)`,
        document: buildFictionalCpfLocal(`901${baseOffset + 1}101`),
        email: `teste.${kind.toLowerCase()}.pf1@exemplo.invalid`,
        whatsapp: `(11) 90000-${baseOffset + 1}101`,
        address: 'Rua Fictícia das Acácias, 101 — Centro — São Paulo/SP',
        notes: '[DADO DE TESTE FICTÍCIO — PF] Cliente pessoa física.',
        isTestData: true,
        testBatchId: batchId,
        testKind: kind,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: `cli_test_${kind.toLowerCase()}_2_${batchId.slice(-5)}`,
        companyId: compId,
        personType: 'PF',
        name: `${tag} — Bruno Henrique Modelo (PF)`,
        document: buildFictionalCpfLocal(`901${baseOffset + 2}102`),
        email: `teste.${kind.toLowerCase()}.pf2@exemplo.invalid`,
        whatsapp: `(11) 90000-${baseOffset + 2}102`,
        address: 'Av. Demonstrativa Paulista, 202 — Bela Vista — São Paulo/SP',
        notes: '[DADO DE TESTE FICTÍCIO — PF] Cliente pessoa física.',
        isTestData: true,
        testBatchId: batchId,
        testKind: kind,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: `cli_test_${kind.toLowerCase()}_3_${batchId.slice(-5)}`,
        companyId: compId,
        personType: 'PF',
        name: `${tag} — Camila Fictícia Souza (PF)`,
        document: buildFictionalCpfLocal(`901${baseOffset + 3}103`),
        email: `teste.${kind.toLowerCase()}.pf3@exemplo.invalid`,
        whatsapp: `(11) 90000-${baseOffset + 3}103`,
        address: 'Alameda Simulada das Rosas, 303 — Jardins — São Paulo/SP',
        notes: '[DADO DE TESTE FICTÍCIO — PF] Cliente pessoa física.',
        isTestData: true,
        testBatchId: batchId,
        testKind: kind,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: `cli_test_${kind.toLowerCase()}_4_${batchId.slice(-5)}`,
        companyId: compId,
        personType: 'PJ',
        name: `${tag} — Horizonte Tech Eventos`,
        legalName: `HORIZONTE TECH SERVICOS CORPORATIVOS TESTE ${kind} LTDA`,
        document: buildFictionalCnpjLocal(`901${baseOffset + 4}0010001`),
        email: `teste.${kind.toLowerCase()}.pj1@exemplo.invalid`,
        whatsapp: `(11) 90000-${baseOffset + 4}201`,
        address: 'Av. Empresarial Fictícia, 404 — Sala 12 — Campinas/SP',
        notes: '[DADO DE TESTE FICTÍCIO — PJ] Cliente pessoa jurídica.',
        isTestData: true,
        testBatchId: batchId,
        testKind: kind,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: `cli_test_${kind.toLowerCase()}_5_${batchId.slice(-5)}`,
        companyId: compId,
        personType: 'PJ',
        name: `${tag} — Atlas Logística Brasil`,
        legalName: `ATLAS LOGISTICA E DISTRIBUICAO TESTE ${kind} S.A.`,
        document: buildFictionalCnpjLocal(`901${baseOffset + 5}0020001`),
        email: `teste.${kind.toLowerCase()}.pj2@exemplo.invalid`,
        whatsapp: `(11) 90000-${baseOffset + 5}202`,
        address: 'Rodovia Simulada KM 18 — Galpão 4 — Barueri/SP',
        notes: '[DADO DE TESTE FICTÍCIO — PJ] Cliente pessoa jurídica.',
        isTestData: true,
        testBatchId: batchId,
        testKind: kind,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: `cli_test_${kind.toLowerCase()}_6_${batchId.slice(-5)}`,
        companyId: compId,
        personType: 'PJ',
        name: `${tag} — Clínica Solaris Saúde`,
        legalName: `CLINICA SOLARIS INTEGRADA TESTE ${kind} LTDA`,
        document: buildFictionalCnpjLocal(`901${baseOffset + 6}0030001`),
        email: `teste.${kind.toLowerCase()}.pj3@exemplo.invalid`,
        whatsapp: `(11) 90000-${baseOffset + 6}203`,
        address: 'Rua Modelo Saúde, 606 — Moema — São Paulo/SP',
        notes: '[DADO DE TESTE FICTÍCIO — PJ] Cliente pessoa jurídica.',
        isTestData: true,
        testBatchId: batchId,
        testKind: kind,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ];
    clients.push(...opClients);

    // 4 events
    const opEvents: EventItem[] = [
      {
        id: `evt_test_${kind.toLowerCase()}_1_${batchId.slice(-5)}`,
        companyId: compId,
        clientId: opClients[0].id,
        title: `${tag} — Casamento Ana & Rafael`,
        eventType: 'Casamento',
        date: isoDay(-18),
        guests: 140,
        venue: 'Espaço Jardim Fictício',
        estimatedValue: kind === 'PF' ? 24000 : 38000,
        status: 'CONCLUIDO',
        isTestData: true,
        testBatchId: batchId,
        testKind: kind,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: `evt_test_${kind.toLowerCase()}_2_${batchId.slice(-5)}`,
        companyId: compId,
        clientId: opClients[3].id,
        title: `${tag} — Convenção Anual Horizonte Tech`,
        eventType: 'Corporativo',
        date: isoDay(15),
        guests: 220,
        venue: 'Auditório Empresarial Modelo',
        estimatedValue: kind === 'PF' ? 32000 : 54000,
        status: 'CONFIRMADO',
        isTestData: true,
        testBatchId: batchId,
        testKind: kind,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: `evt_test_${kind.toLowerCase()}_3_${batchId.slice(-5)}`,
        companyId: compId,
        clientId: opClients[4].id,
        title: `${tag} — Confraternização Atlas Logística`,
        eventType: 'Confraternização',
        date: isoDay(38),
        guests: 180,
        venue: 'Salão Panorâmico Fictício',
        estimatedValue: kind === 'PF' ? 19500 : 34500,
        status: 'ORCAMENTO',
        isTestData: true,
        testBatchId: batchId,
        testKind: kind,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: `evt_test_${kind.toLowerCase()}_4_${batchId.slice(-5)}`,
        companyId: compId,
        clientId: opClients[1].id,
        title: `${tag} — Aniversário 50 Anos Bruno (Cancelado)`,
        eventType: 'Aniversário',
        date: isoDay(-5),
        guests: 90,
        venue: 'Chácara Simulada',
        estimatedValue: 12000,
        status: 'CANCELADO',
        isTestData: true,
        testBatchId: batchId,
        testKind: kind,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ];
    events.push(...opEvents);

    // 6 internal charges (ZERO external sends)
    const chargeSpecs = [
      { idx: 1, cli: opClients[0], evt: opEvents[0], desc: `${tag} — Sinal 50% Casamento`, method: 'PIX', inst: 1, totalInst: 2, due: isoDay(-30), paid: isoDay(-31), gross: kind === 'PF' ? 12000 : 19000, status: 'PAGO' },
      { idx: 2, cli: opClients[0], evt: opEvents[0], desc: `${tag} — Quitação 50% Casamento`, method: 'PIX', inst: 2, totalInst: 2, due: isoDay(-20), paid: isoDay(-20), gross: kind === 'PF' ? 12000 : 19000, status: 'PAGO' },
      { idx: 3, cli: opClients[3], evt: opEvents[1], desc: `${tag} — Parcela 1/3 Convenção PJ`, method: 'BOLETO', inst: 1, totalInst: 3, due: isoDay(-8), paid: isoDay(-9), gross: kind === 'PF' ? 10500 : 18000, status: 'PAGO' },
      { idx: 4, cli: opClients[3], evt: opEvents[1], desc: `${tag} — Parcela 2/3 Convenção PJ`, method: 'BOLETO', inst: 2, totalInst: 3, due: isoDay(10), paid: undefined, gross: kind === 'PF' ? 10500 : 18000, status: 'PENDENTE' },
      { idx: 5, cli: opClients[3], evt: opEvents[1], desc: `${tag} — Parcela 3/3 Convenção PJ`, method: 'CARTAO', inst: 3, totalInst: 3, due: isoDay(40), paid: undefined, gross: kind === 'PF' ? 11000 : 18000, status: 'PENDENTE' },
      { idx: 6, cli: opClients[2], evt: opEvents[2], desc: `${tag} — Reserva de Data (Em Atraso)`, method: 'PIX', inst: 1, totalInst: 1, due: isoDay(-7), paid: undefined, gross: kind === 'PF' ? 4500 : 7500, status: 'VENCIDO' },
    ];
    for (const ch of chargeSpecs) {
      const fee = ch.method === 'CARTAO' ? Math.round(ch.gross * 1.5) / 100 : 2.9;
      charges.push({
        id: `chg_test_${kind.toLowerCase()}_${ch.idx}_${batchId.slice(-5)}`,
        companyId: compId,
        clientId: ch.cli.id,
        clientName: ch.cli.name,
        clientDocument: ch.cli.document,
        clientPersonType: ch.cli.personType,
        clientWhatsapp: ch.cli.whatsapp,
        eventId: ch.evt.id,
        eventTitle: ch.evt.title,
        description: ch.desc,
        method: ch.method,
        installmentNumber: ch.inst,
        installmentTotal: ch.totalInst,
        dueDate: ch.due,
        paidAt: ch.paid,
        grossAmount: ch.gross,
        platformFee: fee,
        buffetNetAmount: Math.round((ch.gross - fee) * 100) / 100,
        status: ch.status,
        gatewayChargeId: `TEST_INTERNAL_${kind}_${ch.idx}_${batchId.slice(-5)}`,
        paymentLink: '',
        isTestData: true,
        testBatchId: batchId,
        testKind: kind,
        createdAt: nowIso,
      });
    }

    // 5 expenses (PF & PJ suppliers)
    const expSpecs = [
      { idx: 1, evt: opEvents[0], type: 'VARIAVEL_EVENTO', cat: 'INSUMOS', desc: `${tag} — Compra de carnes e frios`, supplier: 'TESTE Distribuidora Alvorada LTDA (PJ)', due: isoDay(-22), paid: isoDay(-22), amount: kind === 'PF' ? 5800 : 9400, status: 'PAGO' },
      { idx: 2, evt: opEvents[0], type: 'VARIAVEL_EVENTO', cat: 'EQUIPE', desc: `${tag} — Diárias equipe de salão`, supplier: 'TESTE Marcos Garçom Autônomo (PF)', due: isoDay(-17), paid: isoDay(-17), amount: kind === 'PF' ? 2600 : 4200, status: 'PAGO' },
      { idx: 3, evt: opEvents[1], type: 'VARIAVEL_EVENTO', cat: 'BEBIDAS', desc: `${tag} — Pedido bebidas e espumantes`, supplier: 'TESTE Adega Modelo Atacado LTDA (PJ)', due: isoDay(8), paid: undefined, amount: kind === 'PF' ? 4200 : 7800, status: 'PENDENTE' },
      { idx: 4, evt: opEvents[1], type: 'VARIAVEL_EVENTO', cat: 'TRANSPORTE', desc: `${tag} — Frete refrigerado louças`, supplier: 'TESTE João Freteiro (PF)', due: isoDay(14), paid: undefined, amount: kind === 'PF' ? 950 : 1650, status: 'PENDENTE' },
      { idx: 5, evt: undefined, type: 'FIXA_EMPRESA', cat: 'FIXA_CONTADOR', desc: `${tag} — Honorários contábeis mensais`, supplier: 'TESTE Contabilidade Exemplo LTDA (PJ)', due: isoDay(5), paid: undefined, amount: kind === 'PF' ? 450 : 1200, status: 'PENDENTE' },
    ];
    for (const ex of expSpecs) {
      expenses.push({
        id: `exp_test_${kind.toLowerCase()}_${ex.idx}_${batchId.slice(-5)}`,
        companyId: compId,
        eventId: ex.evt?.id,
        eventTitle: ex.evt?.title,
        type: ex.type,
        category: ex.cat,
        description: ex.desc,
        supplier: ex.supplier,
        dueDate: ex.due,
        paidAt: ex.paid,
        amount: ex.amount,
        status: ex.status,
        isTestData: true,
        testBatchId: batchId,
        testKind: kind,
        createdAt: nowIso,
      });
    }

    // 4 contracts (RASCUNHO, AGUARDANDO_ASSINATURA, ASSINADO, CANCELADO)
    const ctrSpecs = [
      { idx: 1, cli: opClients[0], evt: opEvents[0], status: 'ASSINADO' as const },
      { idx: 2, cli: opClients[3], evt: opEvents[1], status: 'AGUARDANDO_ASSINATURA' as const },
      { idx: 3, cli: opClients[4], evt: opEvents[2], status: 'RASCUNHO' as const },
      { idx: 4, cli: opClients[1], evt: opEvents[3], status: 'CANCELADO' as const },
    ];
    for (const ct of ctrSpecs) {
      contracts.push({
        id: `ctr_test_${kind.toLowerCase()}_${ct.idx}_${batchId.slice(-5)}`,
        companyId: compId,
        companyDisplayName: compName,
        companyLegalName: compLegal,
        companyDocument: compDoc,
        companyCityState: kind === 'PF' ? 'São Paulo/SP' : 'Campinas/SP',
        code: `TEST-${kind}-00${ct.idx}`,
        templateId: 'tpl_system_buffet_eventos',
        templateTitle: 'Contrato de Prestação de Serviços de Buffet (TESTE)',
        clientId: ct.cli.id,
        clientName: ct.cli.name,
        clientLegalName: ct.cli.legalName,
        clientPersonType: ct.cli.personType,
        clientDocument: ct.cli.document || '',
        clientEmail: ct.cli.email,
        clientWhatsapp: ct.cli.whatsapp,
        eventId: ct.evt.id,
        eventTitle: ct.evt.title,
        eventDate: ct.evt.date,
        eventVenue: ct.evt.venue,
        eventGuests: ct.evt.guests,
        totalValue: ct.evt.estimatedValue,
        paymentSummary: 'Registro interno de teste — sem cobrança externa.',
        title: `${tag} — Contrato ${ct.evt.title}`,
        body: `CONTRATO DE TESTE (${kind}) — CONTRATADA: ${compLegal} (${compDoc}) | CONTRATANTE: ${ct.cli.legalName || ct.cli.name} (${ct.cli.document}).`,
        status: ct.status,
        signatureToken: `sig_test_${kind.toLowerCase()}_${ct.idx}_${batchId.slice(-5)}`,
        isTestData: true,
        testBatchId: batchId,
        testKind: kind,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    }

    // 5 leads & 5 proposals
    const crmSpecs = [
      { idx: 1, cli: opClients[2], stage: 'NOVO_LEAD', pStatus: 'RASCUNHO', temp: 'MORNO', val: 16000 },
      { idx: 2, cli: opClients[5], stage: 'CONTATO_QUALIFICACAO', pStatus: 'RASCUNHO', temp: 'QUENTE', val: 28500 },
      { idx: 3, cli: opClients[4], stage: 'PROPOSTA_ENVIADA', pStatus: 'ENVIADA', temp: 'QUENTE', val: kind === 'PF' ? 19500 : 34500 },
      { idx: 4, cli: opClients[3], stage: 'FECHADO_GANHO', pStatus: 'APROVADA', temp: 'QUENTE', val: kind === 'PF' ? 32000 : 54000 },
      { idx: 5, cli: opClients[1], stage: 'PERDIDO', pStatus: 'EXPIRADA', temp: 'FRIO', val: 12000 },
    ];
    for (const crm of crmSpecs) {
      leads.push({
        id: `lead_test_${kind.toLowerCase()}_${crm.idx}_${batchId.slice(-5)}`,
        companyId: compId,
        clientName: crm.cli.name,
        whatsapp: crm.cli.whatsapp,
        email: crm.cli.email,
        eventType: crm.cli.personType === 'PJ' ? 'Corporativo' : 'Casamento',
        desiredDate: isoDay(20 + crm.idx * 10),
        guests: 120 + crm.idx * 20,
        venue: 'Espaço Fictício de Teste',
        estimatedValue: crm.val,
        temperature: crm.temp,
        stage: crm.stage,
        notes: `[${tag}] Lead ${crm.cli.personType} (${crm.cli.document}).`,
        isTestData: true,
        testBatchId: batchId,
        testKind: kind,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      proposals.push({
        id: `prp_test_${kind.toLowerCase()}_${crm.idx}_${batchId.slice(-5)}`,
        code: `PRP-${kind}-00${crm.idx}`,
        companyId: compId,
        companyDisplayName: compName,
        companyCityState: kind === 'PF' ? 'São Paulo/SP' : 'Campinas/SP',
        companyWhatsapp: kind === 'PF' ? '(11) 90000-1001' : '(11) 90000-2001',
        clientName: crm.cli.name,
        clientWhatsapp: crm.cli.whatsapp,
        clientEmail: crm.cli.email,
        eventType: crm.cli.personType === 'PJ' ? 'Corporativo' : 'Casamento',
        eventDate: isoDay(20 + crm.idx * 10),
        eventVenue: 'Espaço Fictício de Teste',
        guests: 120 + crm.idx * 20,
        validUntil: isoDay(15),
        title: `${tag} — Proposta ${crm.cli.name}`,
        items: [
          {
            id: `item_${crm.idx}`,
            name: 'Cardápio Buffet Completo (TESTE)',
            category: 'CARDAPIO',
            billingMode: 'POR_CONVIDADO',
            unitPrice: Math.round(crm.val / (120 + crm.idx * 20)),
          },
        ],
        paymentTerms: { depositPercent: 40, installments: 2 },
        perGuestValue: Math.round(crm.val / (120 + crm.idx * 20)),
        totalValue: crm.val,
        status: crm.pStatus,
        publicToken: `prp_tok_test_${kind.toLowerCase()}_${crm.idx}_${batchId.slice(-5)}`,
        isTestData: true,
        testBatchId: batchId,
        testKind: kind,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    }

    // 4 ingredients + 2 recipes
    const ing1Id = `ing_test_${kind.toLowerCase()}_1_${batchId.slice(-5)}`;
    const ing2Id = `ing_test_${kind.toLowerCase()}_2_${batchId.slice(-5)}`;
    ingredients.push(
      { id: ing1Id, companyId: compId, name: `${tag} — Filé Mignon Resfriado`, category: 'Carnes', unit: 'kg', unitPrice: 82.5, supplier: 'TESTE Frigorífico Modelo LTDA (PJ)', isTestData: true, testBatchId: batchId, testKind: kind, updatedAt: nowIso },
      { id: ing2Id, companyId: compId, name: `${tag} — Hortifrúti Orgânico`, category: 'Hortifrúti', unit: 'kg', unitPrice: 14.9, supplier: 'TESTE Sítio Carlos Produtor (PF)', isTestData: true, testBatchId: batchId, testKind: kind, updatedAt: nowIso },
      { id: `ing_test_${kind.toLowerCase()}_3_${batchId.slice(-5)}`, companyId: compId, name: `${tag} — Espumante Brut Nacional`, category: 'Bebidas', unit: 'un', unitPrice: 48.0, supplier: 'TESTE Adega Modelo Atacado LTDA (PJ)', isTestData: true, testBatchId: batchId, testKind: kind, updatedAt: nowIso },
      { id: `ing_test_${kind.toLowerCase()}_4_${batchId.slice(-5)}`, companyId: compId, name: `${tag} — Queijos Artesanais`, category: 'Laticínios & Frios', unit: 'kg', unitPrice: 64.0, supplier: 'TESTE Laticínio Sítio Verde (PF)', isTestData: true, testBatchId: batchId, testKind: kind, updatedAt: nowIso }
    );
    recipes.push(
      { id: `rec_test_${kind.toLowerCase()}_1_${batchId.slice(-5)}`, companyId: compId, name: `${tag} — Jantar Clássico PF/PJ`, description: 'Cardápio de validação de margem e compras.', targetMarginPercent: 42, items: [{ ingredientId: ing1Id, quantityPerGuest: 0.22 }, { ingredientId: ing2Id, quantityPerGuest: 0.15 }], isTestData: true, testBatchId: batchId, testKind: kind, updatedAt: nowIso },
      { id: `rec_test_${kind.toLowerCase()}_2_${batchId.slice(-5)}`, companyId: compId, name: `${tag} — Coquetel Corporativo`, description: 'Cardápio para eventos empresariais.', targetMarginPercent: 48, items: [{ ingredientId: ing2Id, quantityPerGuest: 0.12 }], isTestData: true, testBatchId: batchId, testKind: kind, updatedAt: nowIso }
    );

    // 4 freelancers
    const crewSpecs = [
      { idx: 1, name: `${tag} — Ricardo Maitre Fictício`, role: 'Maitre', rate: 380 },
      { idx: 2, name: `${tag} — Fernanda Chef Modelo`, role: 'Cozinheiro', rate: 420 },
      { idx: 3, name: `${tag} — Diego Garçom Exemplo`, role: 'Garçom', rate: 210 },
      { idx: 4, name: `${tag} — Juliana Bartender Teste`, role: 'Bartender', rate: 290 },
    ];
    for (const cr of crewSpecs) {
      freelancers.push({
        id: `frl_test_${kind.toLowerCase()}_${cr.idx}_${batchId.slice(-5)}`,
        companyId: compId,
        name: cr.name,
        role: cr.role,
        whatsapp: `(11) 90000-7${opIdx}0${cr.idx}`,
        dailyRate: cr.rate,
        pixKey: `teste.equipe.${kind.toLowerCase()}.${cr.idx}@exemplo.invalid`,
        rating: 4.8,
        notes: `[${tag}] Profissional fictício para validação.`,
        isTestData: true,
        testBatchId: batchId,
        testKind: kind,
        createdAt: nowIso,
      });
    }

    // 4 inventory items (normal, baixo, zerado)
    const invSpecs = [
      { idx: 1, sku: `TST-${kind}-01`, name: `${tag} — Prato Porcelana Rasa`, cat: 'Louças', qty: 240, cost: 28 },
      { idx: 2, sku: `TST-${kind}-02`, name: `${tag} — Taça Cristal Champanhe (Estoque Baixo)`, cat: 'Taças & Cristais', qty: 18, cost: 34 },
      { idx: 3, sku: `TST-${kind}-03`, name: `${tag} — Rechaud Inox Retangular`, cat: 'Rechauds & Serviço', qty: 12, cost: 420 },
      { idx: 4, sku: `TST-${kind}-04`, name: `${tag} — Toalha Jacquard Branca (Zerado)`, cat: 'Toalhas & Têxteis', qty: 0, cost: 95 },
    ];
    for (const inv of invSpecs) {
      assets.push({
        id: `ast_test_${kind.toLowerCase()}_${inv.idx}_${batchId.slice(-5)}`,
        companyId: compId,
        sku: inv.sku,
        name: inv.name,
        category: inv.cat,
        totalQuantity: inv.qty,
        replacementCost: inv.cost,
        isTestData: true,
        testBatchId: batchId,
        testKind: kind,
        updatedAt: nowIso,
      });
    }
  });

  return {
    batchId,
    companies,
    clients,
    events,
    charges,
    expenses,
    contracts,
    leads,
    proposals,
    ingredients,
    recipes,
    freelancers,
    assets,
  };
}

export const testDataService = {
  async getStatus(options?: {
    includeData?: boolean;
    syncUserId?: string;
  }): Promise<{ status: TestDataStatusSummary; bundle: TestDataClientBundle | null }> {
    if (isCloudflareApiConfigured()) {
      const res = await apiClient.getAdminTestData({ includeData: options?.includeData });
      if (options?.includeData && options.syncUserId) {
        applyTestDataBundleToLocalStores(res.bundle || null, options.syncUserId);
      }
      return {
        status: res.status,
        bundle: res.bundle || null,
      };
    }

    return {
      status: computeLocalStatus(),
      bundle: null,
    };
  },

  async generate(
    mode: 'generate' | 'recreate',
    userId: string
  ): Promise<{
    alreadyExists: boolean;
    created: boolean;
    recreated: boolean;
    previousRemoved: number;
    message?: string;
    status: TestDataStatusSummary;
  }> {
    if (isCloudflareApiConfigured()) {
      const res = await apiClient.generateAdminTestData(mode);
      applyTestDataBundleToLocalStores(res.bundle || null, userId);
      return {
        alreadyExists: res.alreadyExists,
        created: res.created,
        recreated: res.recreated,
        previousRemoved: res.previousRemoved ?? 0,
        message: res.message,
        status: res.status,
      };
    }

    const current = computeLocalStatus();
    if (mode === 'generate' && current.exists) {
      return {
        alreadyExists: true,
        created: false,
        recreated: false,
        previousRemoved: 0,
        message:
          'Os dados de teste PF/PJ já existem. Use "Recriar dados de teste" para substituir o lote atual.',
        status: current,
      };
    }

    const previousRemoved = current.totalMarkedRecords;
    const bundle = buildLocalPreviewBundle(userId);
    applyTestDataBundleToLocalStores(bundle, userId);
    const nextStatus = computeLocalStatus();
    return {
      alreadyExists: false,
      created: mode === 'generate',
      recreated: mode === 'recreate',
      previousRemoved: mode === 'recreate' ? previousRemoved : 0,
      status: nextStatus,
    };
  },

  async deleteAll(
    confirmationText: string,
    totpCode: string,
    userId: string
  ): Promise<TestDataDeletionResult> {
    if (isCloudflareApiConfigured()) {
      const res = await apiClient.deleteAdminTestData({ confirmationText, totpCode });
      clearTestDataFromLocalStores(userId);
      return res;
    }

    if (confirmationText.trim() !== TEST_DATA_DELETE_PHRASE) {
      throw new Error(
        `Digite exatamente "${TEST_DATA_DELETE_PHRASE}" para confirmar a exclusão dos dados de teste.`
      );
    }
    const cleanCode = totpCode.replace(/\s+/g, '');
    if (!/^\d{6}$/.test(cleanCode)) {
      throw new Error('Informe o código atual de 6 dígitos do Google Authenticator.');
    }

    // Validate 6-digit TOTP against local account in preview mode
    const valid = await storageService.verifyCurrentUserTotpStepUp(userId, cleanCode);
    if (!valid) {
      throw new Error('Código do Google Authenticator inválido. Verifique o aplicativo e tente novamente.');
    }

    const before = computeLocalStatus();
    clearTestDataFromLocalStores(userId);
    const after = computeLocalStatus();
    return {
      ok: true,
      deleted: true,
      totalRemoved: before.totalMarkedRecords,
      removedByTable: {
        companies: before.byModule.companies,
        clients: before.byModule.clients,
        events: before.byModule.events,
        charges: before.byModule.charges,
        expenses: before.byModule.expenses,
        contracts: before.byModule.contracts,
        proposals: before.byModule.proposals,
        inventory_items: before.byModule.inventoryItems,
        freelancers: before.byModule.freelancers,
      },
      status: after,
    };
  },

  async syncForAuthenticatedUser(
    user: Pick<User, 'id' | 'role' | 'email' | 'isTest'>
  ): Promise<void> {
    if (!canManageTestData(user)) {
      // Security: never allow leftover local test-data records to leak to clients or test admins
      clearTestDataFromLocalStores(user.id);
      return;
    }

    if (isCloudflareApiConfigured()) {
      try {
        const res = await apiClient.getAdminTestData({ includeData: true });
        applyTestDataBundleToLocalStores(res.bundle || null, user.id);
      } catch {
        // Non-blocking sync; companies list from /api/companies remains authoritative
      }
    }
  },
};
