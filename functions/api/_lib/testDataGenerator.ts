/**
 * Generic PF & PJ Test Data Generator & Cleaner (Cloudflare Pages Functions / D1).
 * 100% Web Crypto API / Edge-native — zero Node.js dependencies, zero external sends.
 *
 * Security invariants:
 * - Every generated row in all 9 D1 domain tables is marked server-side with
 *   `is_test_data = 1` and `test_batch_id = <batchId>`.
 * - All CPFs, CNPJs, emails (`@exemplo.invalid`), phones (`(11) 90000-...`), names (`TESTE ...`),
 *   and addresses are strictly fictional.
 * - Deletion removes ONLY rows with `is_test_data = 1` in strict foreign-key order,
 *   never touching any real record (`is_test_data = 0`), even with a similar name.
 */

import { generateSecureToken } from './crypto';
import type { D1Database } from './types';

export const TEST_DATA_TABLES = [
  'companies',
  'clients',
  'events',
  'charges',
  'contracts',
  'proposals',
  'expenses',
  'inventory_items',
  'freelancers',
] as const;

export type TestDataTableName = (typeof TEST_DATA_TABLES)[number];

export interface OperationModuleCounts {
  companyId: string | null;
  companyName: string;
  clients: number;
  clientsPF: number;
  clientsPJ: number;
  events: number;
  charges: number;
  expenses: number;
  contracts: number;
  proposals: number;
  inventoryItems: number;
  freelancers: number;
  total: number;
}

export interface TestDataKpiSummary {
  pf: {
    eventsCount: number;
    activeEventsCount: number;
    estimatedEventsValue: number;
    chargesGrossTotal: number;
    chargesPaidTotal: number;
    chargesPendingTotal: number;
    chargesOverdueTotal: number;
    expensesTotal: number;
    proposalsTotalValue: number;
    proposalsApprovedValue: number;
  };
  pj: {
    eventsCount: number;
    activeEventsCount: number;
    estimatedEventsValue: number;
    chargesGrossTotal: number;
    chargesPaidTotal: number;
    chargesPendingTotal: number;
    chargesOverdueTotal: number;
    expensesTotal: number;
    proposalsTotalValue: number;
    proposalsApprovedValue: number;
  };
}

export interface TestDataStatusSummary {
  exists: boolean;
  batchId: string | null;
  createdAt: string | null;
  markedTables: TestDataTableName[];
  byOperation: {
    pf: OperationModuleCounts;
    pj: OperationModuleCounts;
  };
  byModule: {
    companies: number;
    clients: number;
    events: number;
    charges: number;
    expenses: number;
    contracts: number;
    proposals: number;
    inventoryItems: number;
    freelancers: number;
  };
  totalMarkedRecords: number;
  kpis: TestDataKpiSummary;
}

export interface TestDataClientBundle {
  batchId: string;
  companies: Array<{
    id: string;
    ownerUserId: string;
    type: 'PF' | 'PJ';
    fullName?: string;
    cpf?: string;
    commercialName?: string;
    legalName?: string;
    tradeName?: string;
    cnpj?: string;
    taxRegime?: 'MEI' | 'SIMPLES_NACIONAL' | 'LUCRO_PRESUMIDO';
    whatsapp: string;
    cityState: string;
    pixKey: string;
    active: boolean;
    isTestData: true;
    testBatchId: string;
    testKind: 'PF' | 'PJ';
    createdAt: string;
    updatedAt: string;
  }>;
  clients: Array<{
    id: string;
    companyId: string;
    personType: 'PF' | 'PJ';
    name: string;
    legalName?: string;
    whatsapp: string;
    email: string;
    document: string;
    address?: string;
    notes?: string;
    isTestData: true;
    testBatchId: string;
    testKind: 'PF' | 'PJ';
    createdAt: string;
    updatedAt: string;
  }>;
  events: Array<{
    id: string;
    companyId: string;
    clientId: string;
    title: string;
    eventType: 'Casamento' | 'Corporativo' | 'Aniversário' | 'Formatura' | 'Confraternização';
    date: string;
    guests: number;
    venue: string;
    estimatedValue: number;
    status: 'ORCAMENTO' | 'CONFIRMADO' | 'EM_PRODUCAO' | 'CONCLUIDO' | 'CANCELADO';
    isTestData: true;
    testBatchId: string;
    testKind: 'PF' | 'PJ';
    createdAt: string;
    updatedAt: string;
  }>;
  charges: Array<{
    id: string;
    companyId: string;
    clientId: string;
    clientName: string;
    clientDocument: string;
    clientPersonType: 'PF' | 'PJ';
    clientWhatsapp: string;
    eventId?: string;
    eventTitle?: string;
    description: string;
    method: 'PIX' | 'BOLETO' | 'CARTAO';
    installmentNumber: number;
    installmentTotal: number;
    dueDate: string;
    paidAt?: string;
    grossAmount: number;
    platformFee: number;
    buffetNetAmount: number;
    status: 'PENDENTE' | 'PAGO' | 'VENCIDO' | 'CANCELADO';
    gatewayChargeId: string;
    paymentLink: string;
    isTestData: true;
    testBatchId: string;
    testKind: 'PF' | 'PJ';
    createdAt: string;
  }>;
  expenses: Array<{
    id: string;
    companyId: string;
    eventId?: string;
    eventTitle?: string;
    type: 'VARIAVEL_EVENTO' | 'FIXA_EMPRESA';
    category:
      | 'INSUMOS'
      | 'BEBIDAS'
      | 'EQUIPE'
      | 'DECORACAO'
      | 'TRANSPORTE'
      | 'IMPOSTOS'
      | 'FIXA_ALUGUEL'
      | 'FIXA_ENERGIA'
      | 'FIXA_CONTADOR'
      | 'FIXA_OUTROS';
    description: string;
    supplier?: string;
    dueDate: string;
    paidAt?: string;
    amount: number;
    status: 'PENDENTE' | 'PAGO';
    isTestData: true;
    testBatchId: string;
    testKind: 'PF' | 'PJ';
    createdAt: string;
  }>;
  contracts: Array<{
    id: string;
    companyId: string;
    companyDisplayName: string;
    companyLegalName: string;
    companyDocument: string;
    companyCityState: string;
    code: string;
    templateId: string;
    templateTitle: string;
    clientId: string;
    clientName: string;
    clientLegalName?: string;
    clientPersonType: 'PF' | 'PJ';
    clientDocument: string;
    clientEmail: string;
    clientWhatsapp: string;
    eventId: string;
    eventTitle: string;
    eventDate: string;
    eventVenue: string;
    eventGuests: number;
    totalValue: number;
    paymentSummary: string;
    title: string;
    body: string;
    status: 'RASCUNHO' | 'AGUARDANDO_ASSINATURA' | 'ASSINADO' | 'CANCELADO';
    signatureToken: string;
    isTestData: true;
    testBatchId: string;
    testKind: 'PF' | 'PJ';
    createdAt: string;
    updatedAt: string;
    sentAt?: string;
  }>;
  leads: Array<{
    id: string;
    companyId: string;
    clientName: string;
    personType: 'PF' | 'PJ';
    document: string;
    whatsapp: string;
    email: string;
    eventType: 'Casamento' | 'Corporativo' | 'Aniversário' | 'Formatura' | 'Confraternização';
    desiredDate: string;
    guests: number;
    venue: string;
    estimatedValue: number;
    temperature: 'QUENTE' | 'MORNO' | 'FRIO';
    stage:
      | 'NOVO_LEAD'
      | 'CONTATO_QUALIFICACAO'
      | 'PROPOSTA_ENVIADA'
      | 'FECHADO_GANHO'
      | 'PERDIDO';
    notes: string;
    isTestData: true;
    testBatchId: string;
    testKind: 'PF' | 'PJ';
    createdAt: string;
    updatedAt: string;
  }>;
  proposals: Array<{
    id: string;
    code: string;
    companyId: string;
    companyDisplayName: string;
    companyCityState: string;
    companyWhatsapp: string;
    clientName: string;
    clientWhatsapp: string;
    clientEmail: string;
    eventType: 'Casamento' | 'Corporativo' | 'Aniversário' | 'Formatura' | 'Confraternização';
    eventDate: string;
    eventVenue: string;
    guests: number;
    validUntil: string;
    title: string;
    items: Array<{
      id: string;
      name: string;
      category: 'CARDAPIO' | 'BEBIDAS' | 'EQUIPE' | 'DECORACAO' | 'OUTRO';
      billingMode: 'POR_CONVIDADO' | 'VALOR_FIXO';
      unitPrice: number;
      quantity?: number;
    }>;
    paymentTerms: { depositPercent: number; installments: number; notes?: string };
    perGuestValue: number;
    totalValue: number;
    status: 'RASCUNHO' | 'ENVIADA' | 'APROVADA' | 'EXPIRADA';
    publicToken: string;
    approvedAt?: string;
    approvedEventId?: string;
    isTestData: true;
    testBatchId: string;
    testKind: 'PF' | 'PJ';
    createdAt: string;
    updatedAt: string;
  }>;
  ingredients: Array<{
    id: string;
    companyId: string;
    name: string;
    category: 'Carnes' | 'Hortifrúti' | 'Bebidas' | 'Laticínios & Frios' | 'Mercearia' | 'Descartáveis';
    unit: 'kg' | 'L' | 'un';
    unitPrice: number;
    supplier: string;
    purchaseStatus: 'PENDENTE' | 'APROVADA' | 'RECEBIDA';
    isTestData: true;
    testBatchId: string;
    testKind: 'PF' | 'PJ';
    updatedAt: string;
  }>;
  recipes: Array<{
    id: string;
    companyId: string;
    name: string;
    description: string;
    targetMarginPercent: number;
    items: Array<{ ingredientId: string; quantityPerGuest: number }>;
    isTestData: true;
    testBatchId: string;
    testKind: 'PF' | 'PJ';
    updatedAt: string;
  }>;
  freelancers: Array<{
    id: string;
    companyId: string;
    name: string;
    role: 'Garçom' | 'Copeiro' | 'Cozinheiro' | 'Bartender' | 'Maitre';
    whatsapp: string;
    dailyRate: number;
    pixKey: string;
    rating: number;
    active: boolean;
    notes: string;
    isTestData: true;
    testBatchId: string;
    testKind: 'PF' | 'PJ';
    createdAt: string;
  }>;
  assets: Array<{
    id: string;
    companyId: string;
    sku: string;
    name: string;
    category: 'Louças' | 'Taças & Cristais' | 'Talheres' | 'Rechauds & Serviço' | 'Toalhas & Têxteis' | 'Mobiliário';
    totalQuantity: number;
    replacementCost: number;
    stockStatus: 'NORMAL' | 'BAIXO' | 'ZERADO';
    isTestData: true;
    testBatchId: string;
    testKind: 'PF' | 'PJ';
    updatedAt: string;
  }>;
}

/**
 * Generates a clearly fictional, mathematically valid CPF from a 9-digit test base.
 * Uses only artificial `901...` prefixes — never real personal documents.
 */
export function buildFictionalCpf(base9: string): string {
  const digits = base9.replace(/\D/g, '').padEnd(9, '0').slice(0, 9).split('').map(Number);
  let sum1 = 0;
  for (let i = 0; i < 9; i++) sum1 += digits[i] * (10 - i);
  const rem1 = (sum1 * 10) % 11;
  const d1 = rem1 === 10 ? 0 : rem1;

  let sum2 = 0;
  for (let i = 0; i < 9; i++) sum2 += digits[i] * (11 - i);
  sum2 += d1 * 2;
  const rem2 = (sum2 * 10) % 11;
  const d2 = rem2 === 10 ? 0 : rem2;

  const full = [...digits, d1, d2].join('');
  return `${full.slice(0, 3)}.${full.slice(3, 6)}.${full.slice(6, 9)}-${full.slice(9, 11)}`;
}

/**
 * Generates a clearly fictional, mathematically valid CNPJ from a 12-digit test base.
 * Uses only artificial `901...0001` prefixes — never real corporate documents.
 */
export function buildFictionalCnpj(base12: string): string {
  const digits = base12.replace(/\D/g, '').padEnd(12, '0').slice(0, 12).split('').map(Number);
  const w1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const w2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];

  const sum1 = digits.reduce((acc, n, i) => acc + n * w1[i], 0);
  const rem1 = sum1 % 11;
  const d1 = rem1 < 2 ? 0 : 11 - rem1;

  const withD1 = [...digits, d1];
  const sum2 = withD1.reduce((acc, n, i) => acc + n * w2[i], 0);
  const rem2 = sum2 % 11;
  const d2 = rem2 < 2 ? 0 : 11 - rem2;

  const full = [...withD1, d2].join('');
  return `${full.slice(0, 2)}.${full.slice(2, 5)}.${full.slice(5, 8)}/${full.slice(8, 12)}-${full.slice(12, 14)}`;
}

function offsetDateIso(baseMs: number, deltaDays: number): string {
  return new Date(baseMs + deltaDays * 86_400_000).toISOString().slice(0, 10);
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function computeInternalFee(method: 'PIX' | 'BOLETO' | 'CARTAO', gross: number): number {
  if (method === 'CARTAO') return round2(gross * 0.015);
  return 2.9;
}

async function countForTable(
  db: D1Database,
  table: TestDataTableName,
  companyId?: string
): Promise<number> {
  if (companyId) {
    const col = table === 'companies' ? 'id' : 'company_id';
    const row = await db
      .prepare(`SELECT COUNT(*) AS cnt FROM ${table} WHERE is_test_data = 1 AND ${col} = ?`)
      .bind(companyId)
      .first<{ cnt: number }>();
    return Number(row?.cnt ?? 0);
  }
  const row = await db
    .prepare(`SELECT COUNT(*) AS cnt FROM ${table} WHERE is_test_data = 1`)
    .first<{ cnt: number }>();
  return Number(row?.cnt ?? 0);
}

export async function getTestDataStatus(db: D1Database): Promise<TestDataStatusSummary> {
  const testCompaniesRes = await db
    .prepare(
      `SELECT id, type, legal_name, trade_name, test_batch_id, created_at
       FROM companies
       WHERE is_test_data = 1 AND deleted_at IS NULL
       ORDER BY type ASC`
    )
    .all<{
      id: string;
      type: 'PF' | 'PJ';
      legal_name: string;
      trade_name: string | null;
      test_batch_id: string | null;
      created_at: string;
    }>();

  const companies = testCompaniesRes.results || [];
  const pfComp = companies.find((c) => c.type === 'PF') || null;
  const pjComp = companies.find((c) => c.type === 'PJ') || null;

  const [
    totalCompanies,
    totalClients,
    totalEvents,
    totalCharges,
    totalExpenses,
    totalContracts,
    totalProposals,
    totalInventory,
    totalFreelancers,
  ] = await Promise.all([
    countForTable(db, 'companies'),
    countForTable(db, 'clients'),
    countForTable(db, 'events'),
    countForTable(db, 'charges'),
    countForTable(db, 'expenses'),
    countForTable(db, 'contracts'),
    countForTable(db, 'proposals'),
    countForTable(db, 'inventory_items'),
    countForTable(db, 'freelancers'),
  ]);

  const buildOpCounts = async (
    comp: { id: string; legal_name: string; trade_name: string | null } | null,
    defaultName: string
  ): Promise<OperationModuleCounts> => {
    if (!comp) {
      return {
        companyId: null,
        companyName: defaultName,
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

    const [
      clients,
      clientsPfRow,
      clientsPjRow,
      events,
      charges,
      expenses,
      contracts,
      proposals,
      inventoryItems,
      freelancers,
    ] = await Promise.all([
      countForTable(db, 'clients', comp.id),
      db
        .prepare(
          `SELECT COUNT(*) AS cnt FROM clients WHERE is_test_data = 1 AND company_id = ? AND COALESCE(person_type, 'PF') = 'PF'`
        )
        .bind(comp.id)
        .first<{ cnt: number }>(),
      db
        .prepare(
          `SELECT COUNT(*) AS cnt FROM clients WHERE is_test_data = 1 AND company_id = ? AND person_type = 'PJ'`
        )
        .bind(comp.id)
        .first<{ cnt: number }>(),
      countForTable(db, 'events', comp.id),
      countForTable(db, 'charges', comp.id),
      countForTable(db, 'expenses', comp.id),
      countForTable(db, 'contracts', comp.id),
      countForTable(db, 'proposals', comp.id),
      countForTable(db, 'inventory_items', comp.id),
      countForTable(db, 'freelancers', comp.id),
    ]);

    return {
      companyId: comp.id,
      companyName: comp.trade_name || comp.legal_name,
      clients,
      clientsPF: Number(clientsPfRow?.cnt ?? 0),
      clientsPJ: Number(clientsPjRow?.cnt ?? 0),
      events,
      charges,
      expenses,
      contracts,
      proposals,
      inventoryItems,
      freelancers,
      total: 1 + clients + events + charges + expenses + contracts + proposals + inventoryItems + freelancers,
    };
  };

  const buildOpKpis = async (companyId: string | null) => {
    if (!companyId) {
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

    const [evRow, chRow, exRow, prRow] = await Promise.all([
      db
        .prepare(
          `SELECT
             COUNT(*) AS cnt,
             SUM(CASE WHEN status != 'CANCELADO' THEN 1 ELSE 0 END) AS active_cnt,
             COALESCE(SUM(CASE WHEN status != 'CANCELADO' THEN estimated_value ELSE 0 END), 0) AS est_val
           FROM events WHERE is_test_data = 1 AND company_id = ?`
        )
        .bind(companyId)
        .first<{ cnt: number; active_cnt: number; est_val: number }>(),
      db
        .prepare(
          `SELECT
             COALESCE(SUM(CASE WHEN status != 'CANCELADO' THEN amount_gross ELSE 0 END), 0) AS gross_total,
             COALESCE(SUM(CASE WHEN status = 'PAGO' THEN amount_gross ELSE 0 END), 0) AS paid_total,
             COALESCE(SUM(CASE WHEN status = 'PENDENTE' THEN amount_gross ELSE 0 END), 0) AS pending_total,
             COALESCE(SUM(CASE WHEN status = 'VENCIDO' THEN amount_gross ELSE 0 END), 0) AS overdue_total
           FROM charges WHERE is_test_data = 1 AND company_id = ?`
        )
        .bind(companyId)
        .first<{
          gross_total: number;
          paid_total: number;
          pending_total: number;
          overdue_total: number;
        }>(),
      db
        .prepare(
          `SELECT COALESCE(SUM(amount), 0) AS exp_total
           FROM expenses WHERE is_test_data = 1 AND company_id = ?`
        )
        .bind(companyId)
        .first<{ exp_total: number }>(),
      db
        .prepare(
          `SELECT
             COALESCE(SUM(total_amount), 0) AS prop_total,
             COALESCE(SUM(CASE WHEN status = 'APROVADA' THEN total_amount ELSE 0 END), 0) AS prop_won
           FROM proposals WHERE is_test_data = 1 AND company_id = ?`
        )
        .bind(companyId)
        .first<{ prop_total: number; prop_won: number }>(),
    ]);

    return {
      eventsCount: Number(evRow?.cnt ?? 0),
      activeEventsCount: Number(evRow?.active_cnt ?? 0),
      estimatedEventsValue: round2(Number(evRow?.est_val ?? 0)),
      chargesGrossTotal: round2(Number(chRow?.gross_total ?? 0)),
      chargesPaidTotal: round2(Number(chRow?.paid_total ?? 0)),
      chargesPendingTotal: round2(Number(chRow?.pending_total ?? 0)),
      chargesOverdueTotal: round2(Number(chRow?.overdue_total ?? 0)),
      expensesTotal: round2(Number(exRow?.exp_total ?? 0)),
      proposalsTotalValue: round2(Number(prRow?.prop_total ?? 0)),
      proposalsApprovedValue: round2(Number(prRow?.prop_won ?? 0)),
    };
  };

  const [pfCounts, pjCounts, pfKpis, pjKpis] = await Promise.all([
    buildOpCounts(pfComp, 'TESTE PF — Buffet Pessoa Física'),
    buildOpCounts(pjComp, 'TESTE PJ — Buffet Pessoa Jurídica LTDA'),
    buildOpKpis(pfComp?.id ?? null),
    buildOpKpis(pjComp?.id ?? null),
  ]);

  const totalMarkedRecords =
    totalCompanies +
    totalClients +
    totalEvents +
    totalCharges +
    totalExpenses +
    totalContracts +
    totalProposals +
    totalInventory +
    totalFreelancers;

  return {
    exists: totalMarkedRecords > 0,
    batchId: pfComp?.test_batch_id || pjComp?.test_batch_id || null,
    createdAt: pfComp?.created_at || pjComp?.created_at || null,
    markedTables: [...TEST_DATA_TABLES],
    byOperation: { pf: pfCounts, pj: pjCounts },
    byModule: {
      companies: totalCompanies,
      clients: totalClients,
      events: totalEvents,
      charges: totalCharges,
      expenses: totalExpenses,
      contracts: totalContracts,
      proposals: totalProposals,
      inventoryItems: totalInventory,
      freelancers: totalFreelancers,
    },
    totalMarkedRecords,
    kpis: { pf: pfKpis, pj: pjKpis },
  };
}

/**
 * Deletes ONLY records marked with `is_test_data = 1` across all 9 D1 tables,
 * strictly in foreign-key dependency order. Real rows (`is_test_data = 0`) are NEVER touched.
 */
export async function deleteAllMarkedTestData(db: D1Database): Promise<{
  removedByTable: Record<TestDataTableName, number>;
  totalRemoved: number;
}> {
  // Strict child-to-parent deletion order matching D1 FOREIGN KEY constraints
  const deletionOrder: TestDataTableName[] = [
    'charges',
    'contracts',
    'expenses',
    'proposals',
    'events',
    'clients',
    'inventory_items',
    'freelancers',
    'companies',
  ];

  const removedByTable: Record<TestDataTableName, number> = {
    companies: 0,
    clients: 0,
    events: 0,
    charges: 0,
    contracts: 0,
    proposals: 0,
    expenses: 0,
    inventory_items: 0,
    freelancers: 0,
  };

  for (const table of deletionOrder) {
    const countBefore = await countForTable(db, table);
    if (countBefore > 0) {
      await db.prepare(`DELETE FROM ${table} WHERE is_test_data = 1`).run();
    }
    removedByTable[table] = countBefore;
  }

  const totalRemoved = Object.values(removedByTable).reduce((acc, n) => acc + n, 0);
  return { removedByTable, totalRemoved };
}

/**
 * Builds the full client-hydration snapshot directly from the marked D1 rows (`is_test_data = 1`),
 * plus derived operational recipes/ingredients/leads mapped to the two test operations.
 */
export async function loadMarkedTestDataBundle(
  db: D1Database
): Promise<TestDataClientBundle | null> {
  const companiesRes = await db
    .prepare(
      `SELECT id, tenant_id, owner_id, type, legal_name, trade_name, document, tax_regime,
              whatsapp, city_state, pix_key, active, test_batch_id, created_at, updated_at
       FROM companies
       WHERE is_test_data = 1 AND deleted_at IS NULL
       ORDER BY type ASC`
    )
    .all<{
      id: string;
      tenant_id: string;
      owner_id: string;
      type: 'PF' | 'PJ';
      legal_name: string;
      trade_name: string | null;
      document: string;
      tax_regime: string | null;
      whatsapp: string;
      city_state: string;
      pix_key: string | null;
      active: number;
      test_batch_id: string | null;
      created_at: string;
      updated_at: string;
    }>();

  const companyRows = companiesRes.results || [];
  if (companyRows.length === 0) return null;

  const batchId = companyRows[0].test_batch_id || 'tbatch-active';
  const companyKindById = new Map<string, 'PF' | 'PJ'>();
  const companyRowById = new Map<string, (typeof companyRows)[number]>();
  for (const c of companyRows) {
    companyKindById.set(c.id, c.type);
    companyRowById.set(c.id, c);
  }

  const [
    clientsRes,
    eventsRes,
    chargesRes,
    expensesRes,
    contractsRes,
    proposalsRes,
    inventoryRes,
    freelancersRes,
  ] = await Promise.all([
    db
      .prepare(
        `SELECT id, company_id, COALESCE(person_type, 'PF') AS person_type, name, legal_name,
                document, whatsapp, email, address, notes, test_batch_id, created_at, updated_at
         FROM clients WHERE is_test_data = 1 ORDER BY created_at ASC`
      )
      .all<{
        id: string;
        company_id: string;
        person_type: 'PF' | 'PJ';
        name: string;
        legal_name: string | null;
        document: string | null;
        whatsapp: string;
        email: string | null;
        address: string | null;
        notes: string | null;
        test_batch_id: string | null;
        created_at: string;
        updated_at: string;
      }>(),
    db
      .prepare(
        `SELECT id, company_id, client_id, title, event_type, event_date, guests_count,
                location, estimated_value, status, test_batch_id, created_at, updated_at
         FROM events WHERE is_test_data = 1 ORDER BY event_date ASC`
      )
      .all<{
        id: string;
        company_id: string;
        client_id: string;
        title: string;
        event_type: string;
        event_date: string;
        guests_count: number;
        location: string;
        estimated_value: number;
        status: string;
        test_batch_id: string | null;
        created_at: string;
        updated_at: string;
      }>(),
    db
      .prepare(
        `SELECT id, company_id, event_id, client_id, description, amount_gross, split_fee,
                amount_net, method, due_date, paid_at, status, gateway_charge_id, payment_link,
                test_batch_id, created_at
         FROM charges WHERE is_test_data = 1 ORDER BY due_date ASC`
      )
      .all<{
        id: string;
        company_id: string;
        event_id: string | null;
        client_id: string;
        description: string;
        amount_gross: number;
        split_fee: number;
        amount_net: number;
        method: 'PIX' | 'BOLETO' | 'CARTAO';
        due_date: string;
        paid_at: string | null;
        status: 'PENDENTE' | 'PAGO' | 'VENCIDO' | 'CANCELADO';
        gateway_charge_id: string | null;
        payment_link: string | null;
        test_batch_id: string | null;
        created_at: string;
      }>(),
    db
      .prepare(
        `SELECT id, company_id, event_id, type, category, description, supplier, amount,
                due_date, paid_at, status, test_batch_id, created_at
         FROM expenses WHERE is_test_data = 1 ORDER BY due_date ASC`
      )
      .all<{
        id: string;
        company_id: string;
        event_id: string | null;
        type: 'FIXA_EMPRESA' | 'VARIAVEL_EVENTO';
        category: string;
        description: string;
        supplier: string | null;
        amount: number;
        due_date: string;
        paid_at: string | null;
        status: 'PENDENTE' | 'PAGO';
        test_batch_id: string | null;
        created_at: string;
      }>(),
    db
      .prepare(
        `SELECT id, company_id, event_id, client_id, code, title, content_html, status,
                sign_token, signed_at, test_batch_id, created_at, updated_at
         FROM contracts WHERE is_test_data = 1 ORDER BY created_at ASC`
      )
      .all<{
        id: string;
        company_id: string;
        event_id: string | null;
        client_id: string;
        code: string | null;
        title: string;
        content_html: string;
        status: 'RASCUNHO' | 'AGUARDANDO_ASSINATURA' | 'ASSINADO' | 'CANCELADO';
        sign_token: string | null;
        signed_at: string | null;
        test_batch_id: string | null;
        created_at: string;
        updated_at: string;
      }>(),
    db
      .prepare(
        `SELECT id, company_id, code, lead_name, client_whatsapp, client_email, event_type,
                event_date, event_venue, guests_count, items_json, payment_terms_json,
                total_amount, status, public_token, approved_at, approved_event_id,
                test_batch_id, created_at, updated_at
         FROM proposals WHERE is_test_data = 1 ORDER BY created_at ASC`
      )
      .all<{
        id: string;
        company_id: string;
        code: string | null;
        lead_name: string;
        client_whatsapp: string | null;
        client_email: string | null;
        event_type: string;
        event_date: string;
        event_venue: string | null;
        guests_count: number;
        items_json: string;
        payment_terms_json: string;
        total_amount: number;
        status: 'RASCUNHO' | 'ENVIADA' | 'APROVADA' | 'EXPIRADA';
        public_token: string;
        approved_at: string | null;
        approved_event_id: string | null;
        test_batch_id: string | null;
        created_at: string;
        updated_at: string;
      }>(),
    db
      .prepare(
        `SELECT id, company_id, name, category, sku, total_quantity, replacement_cost,
                condition_status, notes, test_batch_id, updated_at
         FROM inventory_items WHERE is_test_data = 1 ORDER BY sku ASC`
      )
      .all<{
        id: string;
        company_id: string;
        name: string;
        category: string;
        sku: string | null;
        total_quantity: number;
        replacement_cost: number;
        condition_status: string;
        notes: string | null;
        test_batch_id: string | null;
        updated_at: string;
      }>(),
    db
      .prepare(
        `SELECT id, company_id, name, role_title, whatsapp, pix_key, daily_rate, rating,
                active, notes, test_batch_id, created_at
         FROM freelancers WHERE is_test_data = 1 ORDER BY created_at ASC`
      )
      .all<{
        id: string;
        company_id: string;
        name: string;
        role_title: string;
        whatsapp: string;
        pix_key: string | null;
        daily_rate: number;
        rating: number;
        active: number;
        notes: string | null;
        test_batch_id: string | null;
        created_at: string;
      }>(),
  ]);

  const clientRows = clientsRes.results || [];
  const clientById = new Map(clientRows.map((c) => [c.id, c]));
  const eventRows = eventsRes.results || [];
  const eventById = new Map(eventRows.map((e) => [e.id, e]));

  const bundleCompanies: TestDataClientBundle['companies'] = companyRows.map((c) => ({
    id: c.id,
    ownerUserId: c.owner_id,
    type: c.type,
    ...(c.type === 'PF'
      ? {
          fullName: c.legal_name,
          cpf: c.document,
          commercialName: c.trade_name || c.legal_name,
        }
      : {
          legalName: c.legal_name,
          tradeName: c.trade_name || c.legal_name,
          cnpj: c.document,
          taxRegime: (c.tax_regime || 'SIMPLES_NACIONAL') as
            | 'MEI'
            | 'SIMPLES_NACIONAL'
            | 'LUCRO_PRESUMIDO',
        }),
    whatsapp: c.whatsapp,
    cityState: c.city_state,
    pixKey: c.pix_key || '',
    active: Boolean(c.active),
    isTestData: true,
    testBatchId: c.test_batch_id || batchId,
    testKind: c.type,
    createdAt: c.created_at,
    updatedAt: c.updated_at,
  }));

  const bundleClients: TestDataClientBundle['clients'] = clientRows.map((cl) => ({
    id: cl.id,
    companyId: cl.company_id,
    personType: cl.person_type === 'PJ' ? 'PJ' : 'PF',
    name: cl.name,
    legalName: cl.legal_name || undefined,
    whatsapp: cl.whatsapp,
    email: cl.email || '',
    document: cl.document || '',
    address: cl.address || undefined,
    notes: cl.notes || undefined,
    isTestData: true,
    testBatchId: cl.test_batch_id || batchId,
    testKind: companyKindById.get(cl.company_id) || 'PF',
    createdAt: cl.created_at,
    updatedAt: cl.updated_at,
  }));

  const bundleEvents: TestDataClientBundle['events'] = eventRows.map((ev) => ({
    id: ev.id,
    companyId: ev.company_id,
    clientId: ev.client_id,
    title: ev.title,
    eventType: ev.event_type as TestDataClientBundle['events'][number]['eventType'],
    date: ev.event_date,
    guests: Number(ev.guests_count),
    venue: ev.location,
    estimatedValue: Number(ev.estimated_value),
    status: ev.status as TestDataClientBundle['events'][number]['status'],
    isTestData: true,
    testBatchId: ev.test_batch_id || batchId,
    testKind: companyKindById.get(ev.company_id) || 'PF',
    createdAt: ev.created_at,
    updatedAt: ev.updated_at,
  }));

  const bundleCharges: TestDataClientBundle['charges'] = (chargesRes.results || []).map((ch) => {
    const cl = clientById.get(ch.client_id);
    const ev = ch.event_id ? eventById.get(ch.event_id) : undefined;
    const matchInst = ch.description.match(/\((\d+)\/(\d+)\)/);
    return {
      id: ch.id,
      companyId: ch.company_id,
      clientId: ch.client_id,
      clientName: cl?.name || 'TESTE Cliente',
      clientDocument: cl?.document || '',
      clientPersonType: cl?.person_type === 'PJ' ? 'PJ' : 'PF',
      clientWhatsapp: cl?.whatsapp || '(11) 90000-0000',
      eventId: ch.event_id || undefined,
      eventTitle: ev?.title,
      description: ch.description,
      method: ch.method,
      installmentNumber: matchInst ? Number(matchInst[1]) : 1,
      installmentTotal: matchInst ? Number(matchInst[2]) : 1,
      dueDate: ch.due_date,
      paidAt: ch.paid_at || undefined,
      grossAmount: Number(ch.amount_gross),
      platformFee: Number(ch.split_fee),
      buffetNetAmount: Number(ch.amount_net),
      status: ch.status,
      gatewayChargeId: ch.gateway_charge_id || `TEST_INTERNAL_${ch.id}`,
      paymentLink: ch.payment_link || '',
      isTestData: true,
      testBatchId: ch.test_batch_id || batchId,
      testKind: companyKindById.get(ch.company_id) || 'PF',
      createdAt: ch.created_at,
    };
  });

  const bundleExpenses: TestDataClientBundle['expenses'] = (expensesRes.results || []).map((ex) => {
    const ev = ex.event_id ? eventById.get(ex.event_id) : undefined;
    return {
      id: ex.id,
      companyId: ex.company_id,
      eventId: ex.event_id || undefined,
      eventTitle: ev?.title,
      type: ex.type,
      category: ex.category as TestDataClientBundle['expenses'][number]['category'],
      description: ex.description,
      supplier: ex.supplier || undefined,
      dueDate: ex.due_date,
      paidAt: ex.paid_at || undefined,
      amount: Number(ex.amount),
      status: ex.status,
      isTestData: true,
      testBatchId: ex.test_batch_id || batchId,
      testKind: companyKindById.get(ex.company_id) || 'PF',
      createdAt: ex.created_at,
    };
  });

  const bundleContracts: TestDataClientBundle['contracts'] = (contractsRes.results || []).map((ct) => {
    const comp = companyRowById.get(ct.company_id);
    const cl = clientById.get(ct.client_id);
    const ev = ct.event_id ? eventById.get(ct.event_id) : undefined;
    return {
      id: ct.id,
      companyId: ct.company_id,
      companyDisplayName: comp?.trade_name || comp?.legal_name || 'TESTE Operação',
      companyLegalName: comp?.legal_name || 'TESTE Operação',
      companyDocument: comp?.document || '',
      companyCityState: comp?.city_state || 'Cidade Teste/SP',
      code: ct.code || `TESTE-CTR-${ct.id.slice(-4)}`,
      templateId: 'tpl-buffet-eventos',
      templateTitle: 'Contrato de Prestação de Serviços de Buffet e Eventos',
      clientId: ct.client_id,
      clientName: cl?.name || 'TESTE Contratante',
      clientLegalName: cl?.legal_name || undefined,
      clientPersonType: cl?.person_type === 'PJ' ? 'PJ' : 'PF',
      clientDocument: cl?.document || '',
      clientEmail: cl?.email || 'teste@exemplo.invalid',
      clientWhatsapp: cl?.whatsapp || '(11) 90000-0000',
      eventId: ct.event_id || '',
      eventTitle: ev?.title || ct.title,
      eventDate: ev?.event_date || ct.created_at.slice(0, 10),
      eventVenue: ev?.location || 'Espaço Exemplo',
      eventGuests: Number(ev?.guests_count ?? 100),
      totalValue: Number(ev?.estimated_value ?? 0),
      paymentSummary: 'Registro interno de teste (sem cobrança real)',
      title: ct.title,
      body: ct.content_html,
      status: ct.status,
      signatureToken: ct.sign_token || `test-sign-${ct.id}`,
      isTestData: true,
      testBatchId: ct.test_batch_id || batchId,
      testKind: companyKindById.get(ct.company_id) || 'PF',
      createdAt: ct.created_at,
      updatedAt: ct.updated_at,
      sentAt: ct.status === 'AGUARDANDO_ASSINATURA' || ct.status === 'ASSINADO' ? ct.updated_at : undefined,
    };
  });

  const bundleProposals: TestDataClientBundle['proposals'] = [];
  const bundleLeads: TestDataClientBundle['leads'] = [];
  const proposalRows = proposalsRes.results || [];

  for (let idx = 0; idx < proposalRows.length; idx++) {
    const pr = proposalRows[idx];
    const comp = companyRowById.get(pr.company_id);
    const kind = companyKindById.get(pr.company_id) || 'PF';
    let parsedItems: TestDataClientBundle['proposals'][number]['items'] = [];
    let parsedTerms: { depositPercent: number; installments: number; notes?: string } = {
      depositPercent: 30,
      installments: 3,
    };
    try {
      parsedItems = JSON.parse(pr.items_json);
    } catch {
      parsedItems = [];
    }
    try {
      parsedTerms = JSON.parse(pr.payment_terms_json);
    } catch {
      parsedTerms = { depositPercent: 30, installments: 3 };
    }
    const guests = Math.max(1, Number(pr.guests_count || 1));
    const perGuest = round2(Number(pr.total_amount) / guests);

    bundleProposals.push({
      id: pr.id,
      code: pr.code || `TESTE-PROP-${idx + 1}`,
      companyId: pr.company_id,
      companyDisplayName: comp?.trade_name || comp?.legal_name || 'TESTE Operação',
      companyCityState: comp?.city_state || 'Cidade Teste/SP',
      companyWhatsapp: comp?.whatsapp || '(11) 90000-0000',
      clientName: pr.lead_name,
      clientWhatsapp: pr.client_whatsapp || '(11) 90000-0000',
      clientEmail: pr.client_email || 'lead.teste@exemplo.invalid',
      eventType: pr.event_type as TestDataClientBundle['proposals'][number]['eventType'],
      eventDate: pr.event_date,
      eventVenue: pr.event_venue || 'Espaço Exemplo',
      guests,
      validUntil: pr.event_date,
      title: `Proposta ${pr.lead_name}`,
      items: parsedItems,
      paymentTerms: parsedTerms,
      perGuestValue: perGuest,
      totalValue: Number(pr.total_amount),
      status: pr.status,
      publicToken: pr.public_token,
      approvedAt: pr.approved_at || undefined,
      approvedEventId: pr.approved_event_id || undefined,
      isTestData: true,
      testBatchId: pr.test_batch_id || batchId,
      testKind: kind,
      createdAt: pr.created_at,
      updatedAt: pr.updated_at,
    });

    const isPjLead = pr.lead_name.includes('LTDA') || pr.lead_name.includes('PJ');
    const stageMap: Record<
      'RASCUNHO' | 'ENVIADA' | 'APROVADA' | 'EXPIRADA',
      TestDataClientBundle['leads'][number]['stage']
    > = {
      RASCUNHO: idx % 2 === 0 ? 'NOVO_LEAD' : 'CONTATO_QUALIFICACAO',
      ENVIADA: 'PROPOSTA_ENVIADA',
      APROVADA: 'FECHADO_GANHO',
      EXPIRADA: 'PERDIDO',
    };
    const tempMap: Record<
      TestDataClientBundle['leads'][number]['stage'],
      'QUENTE' | 'MORNO' | 'FRIO'
    > = {
      NOVO_LEAD: 'MORNO',
      CONTATO_QUALIFICACAO: 'MORNO',
      PROPOSTA_ENVIADA: 'QUENTE',
      FECHADO_GANHO: 'QUENTE',
      PERDIDO: 'FRIO',
    };
    const stage = stageMap[pr.status];
    bundleLeads.push({
      id: `tlead-${pr.id}`,
      companyId: pr.company_id,
      clientName: pr.lead_name,
      personType: isPjLead ? 'PJ' : 'PF',
      document: isPjLead
        ? buildFictionalCnpj(`901009${String(idx + 1).padStart(2, '0')}0001`)
        : buildFictionalCpf(`901009${String(idx + 1).padStart(3, '0')}`),
      whatsapp: pr.client_whatsapp || '(11) 90000-0000',
      email: pr.client_email || 'lead.teste@exemplo.invalid',
      eventType: pr.event_type as TestDataClientBundle['leads'][number]['eventType'],
      desiredDate: pr.event_date,
      guests,
      venue: pr.event_venue || 'Espaço Exemplo',
      estimatedValue: Number(pr.total_amount),
      temperature: tempMap[stage],
      stage,
      notes: `Lead fictício (${isPjLead ? 'PJ' : 'PF'}) do lote ${batchId}.`,
      isTestData: true,
      testBatchId: pr.test_batch_id || batchId,
      testKind: kind,
      createdAt: pr.created_at,
      updatedAt: pr.updated_at,
    });
  }

  const bundleFreelancers: TestDataClientBundle['freelancers'] = (freelancersRes.results || []).map(
    (fr) => ({
      id: fr.id,
      companyId: fr.company_id,
      name: fr.name,
      role: fr.role_title as TestDataClientBundle['freelancers'][number]['role'],
      whatsapp: fr.whatsapp,
      dailyRate: Number(fr.daily_rate),
      pixKey: fr.pix_key || 'freelancer.teste@exemplo.invalid',
      rating: Number(fr.rating),
      active: Boolean(fr.active),
      notes: fr.notes || '',
      isTestData: true,
      testBatchId: fr.test_batch_id || batchId,
      testKind: companyKindById.get(fr.company_id) || 'PF',
      createdAt: fr.created_at,
    })
  );

  const bundleAssets: TestDataClientBundle['assets'] = (inventoryRes.results || []).map((inv) => {
    const qty = Number(inv.total_quantity);
    return {
      id: inv.id,
      companyId: inv.company_id,
      sku: inv.sku || 'TESTE-SKU',
      name: inv.name,
      category: inv.category as TestDataClientBundle['assets'][number]['category'],
      totalQuantity: qty,
      replacementCost: Number(inv.replacement_cost),
      stockStatus: qty === 0 ? 'ZERADO' : qty <= 15 ? 'BAIXO' : 'NORMAL',
      isTestData: true,
      testBatchId: inv.test_batch_id || batchId,
      testKind: companyKindById.get(inv.company_id) || 'PF',
      updatedAt: inv.updated_at,
    };
  });

  // Operational ingredients & recipes (local Operacional module sync — derived deterministically for PF & PJ)
  const bundleIngredients: TestDataClientBundle['ingredients'] = [];
  const bundleRecipes: TestDataClientBundle['recipes'] = [];

  for (const comp of companyRows) {
    const kind = comp.type;
    const tag = `TESTE ${kind}`;
    const ing1 = `ting-${kind.toLowerCase()}-1-${batchId.slice(-6)}`;
    const ing2 = `ting-${kind.toLowerCase()}-2-${batchId.slice(-6)}`;
    const ing3 = `ting-${kind.toLowerCase()}-3-${batchId.slice(-6)}`;
    const ing4 = `ting-${kind.toLowerCase()}-4-${batchId.slice(-6)}`;

    bundleIngredients.push(
      {
        id: ing1,
        companyId: comp.id,
        name: `${tag} — Filé Mignon Resfriado`,
        category: 'Carnes',
        unit: 'kg',
        unitPrice: kind === 'PF' ? 79.9 : 84.5,
        supplier: `TESTE Fornecedor PJ Carnes Exemplo LTDA (${buildFictionalCnpj(kind === 'PF' ? '901007010001' : '901008010001')})`,
        purchaseStatus: 'RECEBIDA',
        isTestData: true,
        testBatchId: batchId,
        testKind: kind,
        updatedAt: comp.updated_at,
      },
      {
        id: ing2,
        companyId: comp.id,
        name: `${tag} — Espumante Brut Evento`,
        category: 'Bebidas',
        unit: 'un',
        unitPrice: kind === 'PF' ? 46.0 : 52.0,
        supplier: `TESTE Distribuidora PJ Bebidas Exemplo LTDA (${buildFictionalCnpj(kind === 'PF' ? '901007020001' : '901008020001')})`,
        purchaseStatus: 'APROVADA',
        isTestData: true,
        testBatchId: batchId,
        testKind: kind,
        updatedAt: comp.updated_at,
      },
      {
        id: ing3,
        companyId: comp.id,
        name: `${tag} — Folhas & Hortifrúti Orgânico`,
        category: 'Hortifrúti',
        unit: 'kg',
        unitPrice: kind === 'PF' ? 22.5 : 24.0,
        supplier: `TESTE Produtor PF Horta Exemplo (${buildFictionalCpf(kind === 'PF' ? '901007003' : '901008003')})`,
        purchaseStatus: 'PENDENTE',
        isTestData: true,
        testBatchId: batchId,
        testKind: kind,
        updatedAt: comp.updated_at,
      },
      {
        id: ing4,
        companyId: comp.id,
        name: `${tag} — Queijos Artesanais Mesa Fria`,
        category: 'Laticínios & Frios',
        unit: 'kg',
        unitPrice: kind === 'PF' ? 68.0 : 72.0,
        supplier: `TESTE Produtor PF Laticínios Exemplo (${buildFictionalCpf(kind === 'PF' ? '901007004' : '901008004')})`,
        purchaseStatus: 'APROVADA',
        isTestData: true,
        testBatchId: batchId,
        testKind: kind,
        updatedAt: comp.updated_at,
      }
    );

    bundleRecipes.push(
      {
        id: `trec-${kind.toLowerCase()}-1-${batchId.slice(-6)}`,
        companyId: comp.id,
        name: `${tag} — Cardápio Jantar Clássico`,
        description: `Ficha técnica fictícia (${tag}) para validação de CMV e compras.`,
        targetMarginPercent: 45,
        items: [
          { ingredientId: ing1, quantityPerGuest: 0.28 },
          { ingredientId: ing2, quantityPerGuest: 0.35 },
          { ingredientId: ing3, quantityPerGuest: 0.15 },
        ],
        isTestData: true,
        testBatchId: batchId,
        testKind: kind,
        updatedAt: comp.updated_at,
      },
      {
        id: `trec-${kind.toLowerCase()}-2-${batchId.slice(-6)}`,
        companyId: comp.id,
        name: `${tag} — Coquetel Corporativo & Mesa Fria`,
        description: `Ficha técnica fictícia (${tag}) para eventos corporativos e sociais.`,
        targetMarginPercent: 50,
        items: [
          { ingredientId: ing2, quantityPerGuest: 0.25 },
          { ingredientId: ing4, quantityPerGuest: 0.18 },
        ],
        isTestData: true,
        testBatchId: batchId,
        testKind: kind,
        updatedAt: comp.updated_at,
      }
    );
  }

  return {
    batchId,
    companies: bundleCompanies,
    clients: bundleClients,
    events: bundleEvents,
    charges: bundleCharges,
    expenses: bundleExpenses,
    contracts: bundleContracts,
    leads: bundleLeads,
    proposals: bundleProposals,
    ingredients: bundleIngredients,
    recipes: bundleRecipes,
    freelancers: bundleFreelancers,
    assets: bundleAssets,
  };
}

/**
 * Generates a complete, coherent PF + PJ test dataset in D1 with `is_test_data = 1`
 * and a unique `test_batch_id`. Never triggers emails, WhatsApp, or payment gateways.
 */
export async function generateTestDataBatch(
  db: D1Database,
  actor: { id: string; tenant_id: string }
): Promise<{
  batchId: string;
  status: TestDataStatusSummary;
  bundle: TestDataClientBundle;
}> {
  const batchId = generateSecureToken('tbatch', 6);
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const shortTag = batchId.slice(-6);

  const pfCompanyId = `tcomp-pf-${shortTag}`;
  const pjCompanyId = `tcomp-pj-${shortTag}`;

  const operations: Array<{
    kind: 'PF' | 'PJ';
    companyId: string;
    legalName: string;
    tradeName: string;
    document: string;
    taxRegime: string | null;
    whatsapp: string;
    cityState: string;
    pixKey: string;
    valueScale: number;
  }> = [
    {
      kind: 'PF',
      companyId: pfCompanyId,
      legalName: 'TESTE PF — Buffet Pessoa Física',
      tradeName: 'TESTE PF — Buffet Pessoa Física',
      document: buildFictionalCpf('901000100'),
      taxRegime: null,
      whatsapp: '(11) 90000-0100',
      cityState: 'Cidade Teste/SP',
      pixKey: 'teste.pf@exemplo.invalid',
      valueScale: 1,
    },
    {
      kind: 'PJ',
      companyId: pjCompanyId,
      legalName: 'TESTE PJ — Buffet Pessoa Jurídica LTDA',
      tradeName: 'TESTE PJ — Buffet Pessoa Jurídica LTDA',
      document: buildFictionalCnpj('901002000001'),
      taxRegime: 'SIMPLES_NACIONAL',
      whatsapp: '(11) 90000-0200',
      cityState: 'Cidade Teste/SP',
      pixKey: 'teste.pj@exemplo.invalid',
      valueScale: 1.5,
    },
  ];

  for (const op of operations) {
    const tag = `TESTE ${op.kind}`;
    const k = op.kind.toLowerCase();

    // 1. Company (`is_test_data = 1`)
    await db
      .prepare(
        `INSERT INTO companies (
           id, tenant_id, owner_id, type, legal_name, trade_name, document, tax_regime,
           whatsapp, city_state, pix_key, active, is_test_data, test_batch_id, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?, ?, ?)`
      )
      .bind(
        op.companyId,
        actor.tenant_id,
        actor.id,
        op.kind,
        op.legalName,
        op.tradeName,
        op.document,
        op.taxRegime,
        op.whatsapp,
        op.cityState,
        op.pixKey,
        batchId,
        nowIso,
        nowIso
      )
      .run();

    // 2. Clients: 3 PF + 3 PJ per operation (6 total per operation, 12 overall)
    const seedPrefix = op.kind === 'PF' ? '1' : '2';
    const clientDefs: Array<{
      id: string;
      personType: 'PF' | 'PJ';
      name: string;
      legalName: string | null;
      document: string;
      whatsapp: string;
      email: string;
      address: string;
      notes: string;
    }> = [
      {
        id: `tcli-${k}-pf1-${shortTag}`,
        personType: 'PF',
        name: `${tag} — Ana Exemplo PF`,
        legalName: null,
        document: buildFictionalCpf(`90100${seedPrefix}101`),
        whatsapp: `(11) 90000-${seedPrefix}101`,
        email: `teste.${k}.pf1@exemplo.invalid`,
        address: 'Rua Exemplo PF, 101 — Bairro Teste, Cidade Teste/SP',
        notes: 'Cliente fictício PF (casamento/social) — dados de validação.',
      },
      {
        id: `tcli-${k}-pf2-${shortTag}`,
        personType: 'PF',
        name: `${tag} — Bruno Exemplo PF`,
        legalName: null,
        document: buildFictionalCpf(`90100${seedPrefix}102`),
        whatsapp: `(11) 90000-${seedPrefix}102`,
        email: `teste.${k}.pf2@exemplo.invalid`,
        address: 'Rua Exemplo PF, 202 — Bairro Teste, Cidade Teste/SP',
        notes: 'Cliente fictício PF (aniversário/família) — dados de validação.',
      },
      {
        id: `tcli-${k}-pf3-${shortTag}`,
        personType: 'PF',
        name: `${tag} — Camila Exemplo PF`,
        legalName: null,
        document: buildFictionalCpf(`90100${seedPrefix}103`),
        whatsapp: `(11) 90000-${seedPrefix}103`,
        email: `teste.${k}.pf3@exemplo.invalid`,
        address: 'Rua Exemplo PF, 303 — Bairro Teste, Cidade Teste/SP',
        notes: 'Cliente fictício PF (formatura/recepção) — dados de validação.',
      },
      {
        id: `tcli-${k}-pj1-${shortTag}`,
        personType: 'PJ',
        name: `${tag} — Horizonte Corporativo`,
        legalName: `${tag} Horizonte Eventos Corporativos Exemplo LTDA`,
        document: buildFictionalCnpj(`90100${seedPrefix}010001`),
        whatsapp: `(11) 90000-${seedPrefix}201`,
        email: `teste.${k}.pj1@exemplo.invalid`,
        address: 'Av. Corporativa Exemplo, 1000 — Sala 10, Cidade Teste/SP',
        notes: 'Cliente fictício PJ (convenção anual) — dados de validação.',
      },
      {
        id: `tcli-${k}-pj2-${shortTag}`,
        personType: 'PJ',
        name: `${tag} — Aurora Tecnologia`,
        legalName: `${tag} Aurora Sistemas e Tecnologia Exemplo S/A`,
        document: buildFictionalCnpj(`90100${seedPrefix}020001`),
        whatsapp: `(11) 90000-${seedPrefix}202`,
        email: `teste.${k}.pj2@exemplo.invalid`,
        address: 'Av. Corporativa Exemplo, 2000 — Andar 5, Cidade Teste/SP',
        notes: 'Cliente fictício PJ (lançamento de produto) — dados de validação.',
      },
      {
        id: `tcli-${k}-pj3-${shortTag}`,
        personType: 'PJ',
        name: `${tag} — Vértice Consultoria`,
        legalName: `${tag} Vértice Consultoria Empresarial Exemplo LTDA`,
        document: buildFictionalCnpj(`90100${seedPrefix}030001`),
        whatsapp: `(11) 90000-${seedPrefix}203`,
        email: `teste.${k}.pj3@exemplo.invalid`,
        address: 'Av. Corporativa Exemplo, 3000 — Conj. 30, Cidade Teste/SP',
        notes: 'Cliente fictício PJ (confraternização) — dados de validação.',
      },
    ];

    for (const cl of clientDefs) {
      await db
        .prepare(
          `INSERT INTO clients (
             id, tenant_id, owner_id, company_id, person_type, name, legal_name,
             document, whatsapp, email, address, notes, is_test_data, test_batch_id, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`
        )
        .bind(
          cl.id,
          actor.tenant_id,
          actor.id,
          op.companyId,
          cl.personType,
          cl.name,
          cl.legalName,
          cl.document,
          cl.whatsapp,
          cl.email,
          cl.address,
          cl.notes,
          batchId,
          nowIso,
          nowIso
        )
        .run();
    }

    // 3. Events: 4 per operation (past CONCLUIDO, upcoming CONFIRMADO, future ORCAMENTO, CANCELADO)
    const s = op.valueScale;
    const eventDefs = [
      {
        id: `tev-${k}-1-${shortTag}`,
        clientId: clientDefs[0].id, // PF client
        title: `${tag} — Casamento Ana Exemplo (Concluído)`,
        eventType: 'Casamento',
        date: offsetDateIso(nowMs, -20),
        guests: op.kind === 'PF' ? 120 : 180,
        location: 'Espaço Jardim Exemplo, 100 — Cidade Teste/SP',
        value: round2(18000 * s),
        status: 'CONCLUIDO',
      },
      {
        id: `tev-${k}-2-${shortTag}`,
        clientId: clientDefs[3].id, // PJ client
        title: `${tag} — Convenção Horizonte Exemplo (Confirmado)`,
        eventType: 'Corporativo',
        date: offsetDateIso(nowMs, 15),
        guests: op.kind === 'PF' ? 150 : 250,
        location: 'Centro de Eventos Exemplo, 500 — Cidade Teste/SP',
        value: round2(24000 * s),
        status: 'CONFIRMADO',
      },
      {
        id: `tev-${k}-3-${shortTag}`,
        clientId: clientDefs[1].id, // PF client
        title: `${tag} — Aniversário 50 Anos Bruno Exemplo (Negociação)`,
        eventType: 'Aniversário',
        date: offsetDateIso(nowMs, 45),
        guests: op.kind === 'PF' ? 80 : 110,
        location: 'Salão Paineiras Exemplo, 220 — Cidade Teste/SP',
        value: round2(12000 * s),
        status: 'ORCAMENTO',
      },
      {
        id: `tev-${k}-4-${shortTag}`,
        clientId: clientDefs[4].id, // PJ client
        title: `${tag} — Coquetel Aurora Exemplo (Cancelado)`,
        eventType: 'Confraternização',
        date: offsetDateIso(nowMs, 10),
        guests: op.kind === 'PF' ? 60 : 90,
        location: 'Terraço Exemplo, 88 — Cidade Teste/SP',
        value: round2(9000 * s),
        status: 'CANCELADO',
      },
    ];

    for (const ev of eventDefs) {
      await db
        .prepare(
          `INSERT INTO events (
             id, tenant_id, owner_id, company_id, client_id, title, event_type,
             event_date, guests_count, location, estimated_value, status,
             is_test_data, test_batch_id, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`
        )
        .bind(
          ev.id,
          actor.tenant_id,
          actor.id,
          op.companyId,
          ev.clientId,
          ev.title,
          ev.eventType,
          ev.date,
          ev.guests,
          ev.location,
          ev.value,
          ev.status,
          batchId,
          nowIso,
          nowIso
        )
        .run();
    }

    // 4. Financial Charges (6 per operation — purely internal records, ZERO gateway calls)
    const chargeDefs: Array<{
      id: string;
      eventId: string;
      clientId: string;
      description: string;
      gross: number;
      method: 'PIX' | 'BOLETO' | 'CARTAO';
      dueDate: string;
      paidAt: string | null;
      status: 'PAGO' | 'PENDENTE' | 'VENCIDO';
    }> = [
      {
        id: `tchg-${k}-1-${shortTag}`,
        eventId: eventDefs[0].id,
        clientId: clientDefs[0].id, // PF
        description: `${tag} — Sinal Casamento Ana Exemplo (1/2)`,
        gross: round2(9000 * s),
        method: 'PIX',
        dueDate: offsetDateIso(nowMs, -35),
        paidAt: offsetDateIso(nowMs, -36),
        status: 'PAGO',
      },
      {
        id: `tchg-${k}-2-${shortTag}`,
        eventId: eventDefs[0].id,
        clientId: clientDefs[0].id, // PF
        description: `${tag} — Saldo Final Casamento Ana Exemplo (2/2)`,
        gross: round2(9000 * s),
        method: 'CARTAO',
        dueDate: offsetDateIso(nowMs, -22),
        paidAt: offsetDateIso(nowMs, -22),
        status: 'PAGO',
      },
      {
        id: `tchg-${k}-3-${shortTag}`,
        eventId: eventDefs[1].id,
        clientId: clientDefs[3].id, // PJ
        description: `${tag} — Parcela 1/3 Convenção Horizonte (1/3)`,
        gross: round2(8000 * s),
        method: 'BOLETO',
        dueDate: offsetDateIso(nowMs, -5),
        paidAt: offsetDateIso(nowMs, -6),
        status: 'PAGO',
      },
      {
        id: `tchg-${k}-4-${shortTag}`,
        eventId: eventDefs[1].id,
        clientId: clientDefs[3].id, // PJ
        description: `${tag} — Parcela 2/3 Convenção Horizonte (2/3)`,
        gross: round2(8000 * s),
        method: 'PIX',
        dueDate: offsetDateIso(nowMs, 7),
        paidAt: null,
        status: 'PENDENTE',
      },
      {
        id: `tchg-${k}-5-${shortTag}`,
        eventId: eventDefs[1].id,
        clientId: clientDefs[3].id, // PJ
        description: `${tag} — Parcela 3/3 Convenção Horizonte (3/3)`,
        gross: round2(8000 * s),
        method: 'BOLETO',
        dueDate: offsetDateIso(nowMs, 25),
        paidAt: null,
        status: 'PENDENTE',
      },
      {
        id: `tchg-${k}-6-${shortTag}`,
        eventId: eventDefs[2].id,
        clientId: clientDefs[1].id, // PF
        description: `${tag} — Reserva de Data Aniversário Bruno (1/1)`,
        gross: round2(3500 * s),
        method: 'CARTAO',
        dueDate: offsetDateIso(nowMs, -4),
        paidAt: null,
        status: 'VENCIDO',
      },
    ];

    for (const ch of chargeDefs) {
      const fee = computeInternalFee(ch.method, ch.gross);
      const net = round2(ch.gross - fee);
      await db
        .prepare(
          `INSERT INTO charges (
             id, tenant_id, owner_id, company_id, event_id, client_id, description,
             amount_gross, split_fee, amount_net, method, due_date, paid_at, status,
             gateway_charge_id, payment_link, is_test_data, test_batch_id, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', 1, ?, ?, ?)`
        )
        .bind(
          ch.id,
          actor.tenant_id,
          actor.id,
          op.companyId,
          ch.eventId,
          ch.clientId,
          ch.description,
          ch.gross,
          fee,
          net,
          ch.method,
          ch.dueDate,
          ch.paidAt,
          ch.status,
          `TEST_INTERNAL_${ch.id}`,
          batchId,
          nowIso,
          nowIso
        )
        .run();
    }

    // 5. Expenses & Operational Purchases (5 per operation: paid, pending, overdue-dated pending, PF & PJ suppliers)
    const expenseDefs: Array<{
      id: string;
      eventId: string | null;
      type: 'FIXA_EMPRESA' | 'VARIAVEL_EVENTO';
      category: string;
      description: string;
      supplier: string;
      amount: number;
      dueDate: string;
      paidAt: string | null;
      status: 'PAGO' | 'PENDENTE';
    }> = [
      {
        id: `texp-${k}-1-${shortTag}`,
        eventId: eventDefs[0].id,
        type: 'VARIAVEL_EVENTO',
        category: 'INSUMOS',
        description: `${tag} — Compra Recebida: Carnes e Insumos Casamento`,
        supplier: `TESTE Fornecedor PJ Carnes Exemplo LTDA (${buildFictionalCnpj(`90100${seedPrefix}710001`)})`,
        amount: round2(4200 * s),
        dueDate: offsetDateIso(nowMs, -21),
        paidAt: offsetDateIso(nowMs, -21),
        status: 'PAGO',
      },
      {
        id: `texp-${k}-2-${shortTag}`,
        eventId: eventDefs[1].id,
        type: 'VARIAVEL_EVENTO',
        category: 'BEBIDAS',
        description: `${tag} — Compra Aprovada: Bebidas Convenção`,
        supplier: `TESTE Distribuidora PJ Bebidas Exemplo LTDA (${buildFictionalCnpj(`90100${seedPrefix}720001`)})`,
        amount: round2(3600 * s),
        dueDate: offsetDateIso(nowMs, 10),
        paidAt: null,
        status: 'PENDENTE',
      },
      {
        id: `texp-${k}-3-${shortTag}`,
        eventId: eventDefs[1].id,
        type: 'VARIAVEL_EVENTO',
        category: 'INSUMOS',
        description: `${tag} — Compra Pendente: Hortifrúti Orgânico`,
        supplier: `TESTE Produtor PF Horta Exemplo (${buildFictionalCpf(`90100${seedPrefix}703`)})`,
        amount: round2(1450 * s),
        dueDate: offsetDateIso(nowMs, -3),
        paidAt: null,
        status: 'PENDENTE',
      },
      {
        id: `texp-${k}-4-${shortTag}`,
        eventId: eventDefs[0].id,
        type: 'VARIAVEL_EVENTO',
        category: 'EQUIPE',
        description: `${tag} — Diárias Equipe de Salão e Cozinha`,
        supplier: `TESTE Equipe PF Freelancers Exemplo (${buildFictionalCpf(`90100${seedPrefix}704`)})`,
        amount: round2(2100 * s),
        dueDate: offsetDateIso(nowMs, -18),
        paidAt: offsetDateIso(nowMs, -18),
        status: 'PAGO',
      },
      {
        id: `texp-${k}-5-${shortTag}`,
        eventId: null,
        type: 'FIXA_EMPRESA',
        category: 'FIXA_ALUGUEL',
        description: `${tag} — Aluguel Cozinha Industrial Exemplo`,
        supplier: `TESTE Imobiliária PJ Exemplo LTDA (${buildFictionalCnpj(`90100${seedPrefix}750001`)})`,
        amount: round2(2800 * s),
        dueDate: offsetDateIso(nowMs, 5),
        paidAt: null,
        status: 'PENDENTE',
      },
    ];

    for (const ex of expenseDefs) {
      await db
        .prepare(
          `INSERT INTO expenses (
             id, tenant_id, owner_id, company_id, event_id, type, category, description,
             supplier, amount, due_date, paid_at, status, is_test_data, test_batch_id, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`
        )
        .bind(
          ex.id,
          actor.tenant_id,
          actor.id,
          op.companyId,
          ex.eventId,
          ex.type,
          ex.category,
          ex.description,
          ex.supplier,
          ex.amount,
          ex.dueDate,
          ex.paidAt,
          ex.status,
          batchId,
          nowIso,
          nowIso
        )
        .run();
    }

    // 6. Legal Contracts (4 per operation: RASCUNHO, AGUARDANDO_ASSINATURA, ASSINADO, CANCELADO — PF & PJ clients)
    const contractDefs = [
      {
        id: `tctr-${k}-1-${shortTag}`,
        eventId: eventDefs[2].id,
        client: clientDefs[1], // PF
        code: `TESTE-${op.kind}-001`,
        title: `${tag} — Contrato Rascunho PF (Aniversário Bruno)`,
        status: 'RASCUNHO',
        signedAt: null,
      },
      {
        id: `tctr-${k}-2-${shortTag}`,
        eventId: eventDefs[1].id,
        client: clientDefs[3], // PJ
        code: `TESTE-${op.kind}-002`,
        title: `${tag} — Contrato Enviado PJ (Convenção Horizonte)`,
        status: 'AGUARDANDO_ASSINATURA',
        signedAt: null,
      },
      {
        id: `tctr-${k}-3-${shortTag}`,
        eventId: eventDefs[0].id,
        client: clientDefs[0], // PF
        code: `TESTE-${op.kind}-003`,
        title: `${tag} — Contrato Assinado PF (Casamento Ana)`,
        status: 'ASSINADO',
        signedAt: offsetDateIso(nowMs, -30) + 'T14:00:00.000Z',
      },
      {
        id: `tctr-${k}-4-${shortTag}`,
        eventId: eventDefs[3].id,
        client: clientDefs[4], // PJ
        code: `TESTE-${op.kind}-004`,
        title: `${tag} — Contrato Cancelado PJ (Coquetel Aurora)`,
        status: 'CANCELADO',
        signedAt: null,
      },
    ];

    for (const ct of contractDefs) {
      const docLabel = ct.client.personType === 'PJ' ? 'CNPJ' : 'CPF';
      const contratanteText =
        ct.client.personType === 'PJ' && ct.client.legalName
          ? `${ct.client.legalName} (${ct.client.name})`
          : ct.client.name;
      const bodyText = `CONTRATO DE TESTE (${tag}) — SEM VALOR JURÍDICO REAL\n\nCONTRATADA: ${op.legalName} (${op.kind === 'PJ' ? 'CNPJ' : 'CPF'} ${op.document})\nCONTRATANTE: ${contratanteText} (${docLabel} ${ct.client.document})\n\nDocumento fictício gerado exclusivamente para validação visual das telas da BuffeTech.`;
      await db
        .prepare(
          `INSERT INTO contracts (
             id, tenant_id, owner_id, company_id, event_id, client_id, code, title,
             content_html, status, sign_token, signed_at, is_test_data, test_batch_id, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`
        )
        .bind(
          ct.id,
          actor.tenant_id,
          actor.id,
          op.companyId,
          ct.eventId,
          ct.client.id,
          ct.code,
          ct.title,
          bodyText,
          ct.status,
          `tsign-${ct.id}`,
          ct.signedAt,
          batchId,
          nowIso,
          nowIso
        )
        .run();
    }

    // 7. Commercial Proposals / CRM Leads (5 per operation: novo, em contato, enviada, ganha/aprovada, perdida/expirada — PF & PJ)
    const proposalDefs = [
      {
        id: `tprop-${k}-1-${shortTag}`,
        code: `TESTE-${op.kind}-P01`,
        leadName: `${tag} — Diego Exemplo (PF)`,
        whatsapp: `(11) 90000-${seedPrefix}301`,
        email: `lead.${k}.1@exemplo.invalid`,
        eventType: 'Casamento',
        eventDate: offsetDateIso(nowMs, 75),
        venue: 'Chácara Exemplo PF — Cidade Teste/SP',
        guests: 130,
        amount: round2(19500 * s),
        status: 'RASCUNHO' as const,
        approvedAt: null,
        approvedEventId: null,
      },
      {
        id: `tprop-${k}-2-${shortTag}`,
        code: `TESTE-${op.kind}-P02`,
        leadName: `${tag} — Solaris Indústria LTDA (PJ)`,
        whatsapp: `(11) 90000-${seedPrefix}302`,
        email: `lead.${k}.2@exemplo.invalid`,
        eventType: 'Corporativo',
        eventDate: offsetDateIso(nowMs, 60),
        venue: 'Auditório Solaris Exemplo — Cidade Teste/SP',
        guests: 200,
        amount: round2(28000 * s),
        status: 'RASCUNHO' as const,
        approvedAt: null,
        approvedEventId: null,
      },
      {
        id: `tprop-${k}-3-${shortTag}`,
        code: `TESTE-${op.kind}-P03`,
        leadName: `${tag} — Fernanda Exemplo (PF)`,
        whatsapp: `(11) 90000-${seedPrefix}303`,
        email: `lead.${k}.3@exemplo.invalid`,
        eventType: 'Formatura',
        eventDate: offsetDateIso(nowMs, 50),
        venue: 'Clube Exemplo — Cidade Teste/SP',
        guests: 110,
        amount: round2(16500 * s),
        status: 'ENVIADA' as const,
        approvedAt: null,
        approvedEventId: null,
      },
      {
        id: `tprop-${k}-4-${shortTag}`,
        code: `TESTE-${op.kind}-P04`,
        leadName: `${tag} — Horizonte Corporativo LTDA (PJ)`,
        whatsapp: clientDefs[3].whatsapp,
        email: clientDefs[3].email,
        eventType: 'Corporativo',
        eventDate: eventDefs[1].date,
        venue: eventDefs[1].location,
        guests: eventDefs[1].guests,
        amount: eventDefs[1].value,
        status: 'APROVADA' as const,
        approvedAt: offsetDateIso(nowMs, -10) + 'T16:00:00.000Z',
        approvedEventId: eventDefs[1].id,
      },
      {
        id: `tprop-${k}-5-${shortTag}`,
        code: `TESTE-${op.kind}-P05`,
        leadName: `${tag} — Nova Era Comércio LTDA (PJ)`,
        whatsapp: `(11) 90000-${seedPrefix}305`,
        email: `lead.${k}.5@exemplo.invalid`,
        eventType: 'Confraternização',
        eventDate: offsetDateIso(nowMs, -12),
        venue: 'Espaço Exemplo Norte — Cidade Teste/SP',
        guests: 90,
        amount: round2(11000 * s),
        status: 'EXPIRADA' as const,
        approvedAt: null,
        approvedEventId: null,
      },
    ];

    for (const pr of proposalDefs) {
      const itemsJson = JSON.stringify([
        {
          id: `item-${pr.id}`,
          name: `Buffet Completo ${tag}`,
          category: 'CARDAPIO',
          billingMode: 'POR_CONVIDADO',
          unitPrice: round2(pr.amount / pr.guests),
        },
      ]);
      await db
        .prepare(
          `INSERT INTO proposals (
             id, tenant_id, owner_id, company_id, code, lead_name, client_whatsapp, client_email,
             event_type, event_date, event_venue, guests_count, items_json, payment_terms_json,
             total_amount, status, public_token, approved_at, approved_event_id,
             is_test_data, test_batch_id, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`
        )
        .bind(
          pr.id,
          actor.tenant_id,
          actor.id,
          op.companyId,
          pr.code,
          pr.leadName,
          pr.whatsapp,
          pr.email,
          pr.eventType,
          pr.eventDate,
          pr.venue,
          pr.guests,
          itemsJson,
          JSON.stringify({ depositPercent: 30, installments: 3 }),
          pr.amount,
          pr.status,
          `tpub-${pr.id}`,
          pr.approvedAt,
          pr.approvedEventId,
          batchId,
          nowIso,
          nowIso
        )
        .run();
    }

    // 8. Inventory / Acervo (4 per operation: normal, normal, baixo, zerado)
    const invDefs = [
      {
        id: `tinv-${k}-1-${shortTag}`,
        sku: `TESTE-${op.kind}-L01`,
        name: `${tag} — Prato Raso Porcelana Branca`,
        category: 'Louças',
        qty: 220,
        cost: 28.5,
        status: 'OTIMO',
        notes: 'Estoque normal — item fictício de validação.',
      },
      {
        id: `tinv-${k}-2-${shortTag}`,
        sku: `TESTE-${op.kind}-T02`,
        name: `${tag} — Taça Cristal Champanhe`,
        category: 'Taças & Cristais',
        qty: 160,
        cost: 34.0,
        status: 'OTIMO',
        notes: 'Estoque normal — item fictício de validação.',
      },
      {
        id: `tinv-${k}-3-${shortTag}`,
        sku: `TESTE-${op.kind}-R03`,
        name: `${tag} — Rechaud Inox Retangular`,
        category: 'Rechauds & Serviço',
        qty: 6,
        cost: 420.0,
        status: 'BAIXO',
        notes: 'Estoque baixo — repor antes de grandes eventos.',
      },
      {
        id: `tinv-${k}-4-${shortTag}`,
        sku: `TESTE-${op.kind}-M04`,
        name: `${tag} — Toalha Jacquard Redonda 3m`,
        category: 'Toalhas & Têxteis',
        qty: 0,
        cost: 115.0,
        status: 'ZERADO',
        notes: 'Estoque zerado — em manutenção/lavanderia.',
      },
    ];

    for (const inv of invDefs) {
      await db
        .prepare(
          `INSERT INTO inventory_items (
             id, tenant_id, owner_id, company_id, name, category, sku, total_quantity,
             replacement_cost, condition_status, notes, is_test_data, test_batch_id, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`
        )
        .bind(
          inv.id,
          actor.tenant_id,
          actor.id,
          op.companyId,
          inv.name,
          inv.category,
          inv.sku,
          inv.qty,
          inv.cost,
          inv.status,
          inv.notes,
          batchId,
          nowIso,
          nowIso
        )
        .run();
    }

    // 9. Equipe / Freelancers (4 per operation: varied roles, availability, ratings)
    const frDefs = [
      {
        id: `tfr-${k}-1-${shortTag}`,
        name: `${tag} — Carlos Maitre Exemplo`,
        role: 'Maitre',
        whatsapp: `(11) 90000-${seedPrefix}401`,
        pix: `maitre.${k}@exemplo.invalid`,
        rate: 380,
        rating: 5,
        active: 1,
        notes: 'Disponível fins de semana — cadastro fictício.',
      },
      {
        id: `tfr-${k}-2-${shortTag}`,
        name: `${tag} — Daniela Cozinheira Exemplo`,
        role: 'Cozinheiro',
        whatsapp: `(11) 90000-${seedPrefix}402`,
        pix: `cozinha.${k}@exemplo.invalid`,
        rate: 340,
        rating: 5,
        active: 1,
        notes: 'Disponível — especialista em jantares.',
      },
      {
        id: `tfr-${k}-3-${shortTag}`,
        name: `${tag} — Eduardo Garçom Exemplo`,
        role: 'Garçom',
        whatsapp: `(11) 90000-${seedPrefix}403`,
        pix: `garcom.${k}@exemplo.invalid`,
        rate: 220,
        rating: 4,
        active: 1,
        notes: 'Disponível — atendimento salão.',
      },
      {
        id: `tfr-${k}-4-${shortTag}`,
        name: `${tag} — Patrícia Bartender Exemplo`,
        role: 'Bartender',
        whatsapp: `(11) 90000-${seedPrefix}404`,
        pix: `bar.${k}@exemplo.invalid`,
        rate: 290,
        rating: 4,
        active: 0,
        notes: 'Indisponível temporariamente — cadastro fictício.',
      },
    ];

    for (const fr of frDefs) {
      await db
        .prepare(
          `INSERT INTO freelancers (
             id, tenant_id, owner_id, company_id, name, role_title, whatsapp, pix_key,
             daily_rate, rating, active, notes, is_test_data, test_batch_id, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`
        )
        .bind(
          fr.id,
          actor.tenant_id,
          actor.id,
          op.companyId,
          fr.name,
          fr.role,
          fr.whatsapp,
          fr.pix,
          fr.rate,
          fr.rating,
          fr.active,
          fr.notes,
          batchId,
          nowIso,
          nowIso
        )
        .run();
    }
  }

  const [status, bundle] = await Promise.all([
    getTestDataStatus(db),
    loadMarkedTestDataBundle(db),
  ]);

  if (!bundle) {
    throw new Error('Falha ao carregar lote de dados de teste recém-gerado.');
  }

  return { batchId, status, bundle };
}
