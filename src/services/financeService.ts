import { BRAND_CONFIG } from '../config/brand';
import {
  buildInstallmentPlan,
  calculateSplit,
  DEFAULT_PLATFORM_FEE_RULE,
} from '../modules/financeiro/financeCalculations';
import type {
  AnticipationRequest,
  BillingRuleSettings,
  ExpenseCategory,
  ExpenseStatus,
  ExpenseType,
  FinancialCharge,
  FinancialExpense,
  PaymentMethod,
} from '../modules/financeiro/types';
import { paymentGateway } from './paymentGateway';

const FINANCE_STORAGE_KEY = 'metodo_bel_finance_state_v1';

interface PersistedFinanceDatabase {
  charges: FinancialCharge[];
  expenses: FinancialExpense[];
  billingRulesByCompany: Record<string, BillingRuleSettings>;
  anticipationRequests?: AnticipationRequest[];
  seededCompanyIds?: string[];
}

function makeSeedCharge(
  id: string,
  companyId: string,
  clientId: string,
  clientName: string,
  clientWhatsapp: string,
  eventId: string,
  eventTitle: string,
  description: string,
  method: PaymentMethod,
  installmentNumber: number,
  installmentTotal: number,
  dueDate: string,
  grossAmount: number,
  status: FinancialCharge['status'],
  paidAt?: string
): FinancialCharge {
  const split = calculateSplit(grossAmount, method, DEFAULT_PLATFORM_FEE_RULE);
  const gwId = `BEL_SEED_${id.toUpperCase()}`;
  return {
    id,
    companyId,
    clientId,
    clientName,
    clientWhatsapp,
    eventId,
    eventTitle,
    description,
    method,
    installmentNumber,
    installmentTotal,
    dueDate,
    paidAt,
    grossAmount: split.grossAmount,
    platformFee: split.platformFee,
    buffetNetAmount: split.buffetNetAmount,
    status,
    gatewayChargeId: gwId,
    pixCopyPaste:
      method === 'PIX'
        ? `00020126580014BR.GOV.BCB.PIX0136buffetech-${id}5204000053039865408${split.grossAmount.toFixed(2)}5802BR5916${BRAND_CONFIG.payName.toUpperCase()}6009SAO PAULO63049F2A`
        : undefined,
    boletoBarcode:
      method === 'BOLETO'
        ? '23793.38128 60083.013528 56000.063301 8 95580000145800'
        : undefined,
    paymentLink: `https://faturas.buffetech.com.br/c/${gwId}`,
    createdAt: '2026-10-01T10:00:00Z',
  };
}

function makeSeedExpense(
  id: string,
  companyId: string,
  type: ExpenseType,
  category: ExpenseCategory,
  description: string,
  supplier: string,
  dueDate: string,
  amount: number,
  status: ExpenseStatus,
  eventId?: string,
  eventTitle?: string,
  paidAt?: string
): FinancialExpense {
  return {
    id,
    companyId,
    eventId,
    eventTitle,
    type,
    category,
    description,
    supplier,
    dueDate,
    paidAt,
    amount,
    status,
    createdAt: '2026-10-05T10:00:00Z',
  };
}

function buildSeedForCompanyPair(comp1: string, comp2: string, prefix = '') {
  const c1 = prefix ? `${prefix}fc-1` : 'fc-1';
  const c2 = prefix ? `${prefix}fc-2` : 'fc-2';
  const c3 = prefix ? `${prefix}fc-3` : 'fc-3';
  const c4 = prefix ? `${prefix}fc-4` : 'fc-4';
  const c5 = prefix ? `${prefix}fc-5` : 'fc-5';

  const e1 = prefix ? `${prefix}ev-1` : 'ev-1';
  const e2 = prefix ? `${prefix}ev-2` : 'ev-2';
  const e3 = prefix ? `${prefix}ev-3` : 'ev-3';
  const e4 = prefix ? `${prefix}ev-4` : 'ev-4';
  const e5 = prefix ? `${prefix}ev-5` : 'ev-5';
  const e6 = prefix ? `${prefix}ev-6` : 'ev-6';

  const p = prefix ? `${prefix}` : '';

  const charges: FinancialCharge[] = [
    // Historical months for 6-month Cashflow Chart (Jul–Nov 2026) — Company 1
    makeSeedCharge(`${p}ch-h1`, comp1, c2, 'Grupo Vértice Logística S/A', '(11) 97430-8821', e2, 'Confraternização Executiva Vértice', 'Evento Corporativo Julho', 'PIX', 1, 1, '2026-07-18', 36400, 'PAGO', '2026-07-16'),
    makeSeedCharge(`${p}ch-h2`, comp1, c1, 'Marina Vasconcelos & Lucas', '(11) 98211-4409', e1, 'Casamento Marina & Lucas', 'Sinal 30% · Casamento Marina & Lucas', 'PIX', 1, 3, '2026-08-15', 14580, 'PAGO', '2026-08-14'),
    makeSeedCharge(`${p}ch-h3`, comp1, c3, 'Comissão Medicina Turma 48', '(11) 99104-5532', e3, 'Baile de Gala Medicina Turma 48', 'Reserva de Data · Gala Med48', 'BOLETO', 1, 3, '2026-09-20', 24200, 'PAGO', '2026-09-19'),
    makeSeedCharge(`${p}ch-h4`, comp1, c2, 'Grupo Vértice Logística S/A', '(11) 97430-8821', e2, 'Confraternização Executiva Vértice', 'Sinal 50% · Confraternização Vértice', 'PIX', 1, 2, '2026-10-18', 15700, 'PAGO', '2026-10-17'),
    makeSeedCharge(`${p}ch-h5`, comp1, c1, 'Marina Vasconcelos & Lucas', '(11) 98211-4409', e1, 'Casamento Marina & Lucas', 'Parcela 2/3 · Casamento Marina & Lucas', 'CARTAO', 2, 3, '2026-11-14', 17010, 'PAGO', '2026-11-12'),
    makeSeedCharge(`${p}ch-h6`, comp1, c3, 'Comissão Medicina Turma 48', '(11) 99104-5532', e3, 'Baile de Gala Medicina Turma 48', 'Parcela 2/3 · Baile de Gala Med48', 'BOLETO', 2, 3, '2026-11-28', 20300, 'VENCIDO'),

    // Current Month (Dec 2026) — Company 1
    makeSeedCharge(`${p}ch-d1`, comp1, c1, 'Marina Vasconcelos & Lucas', '(11) 98211-4409', e1, 'Casamento Marina & Lucas', 'Quitação Final · Casamento Marina & Lucas', 'PIX', 3, 3, '2026-12-05', 17010, 'PAGO', '2026-12-04'),
    makeSeedCharge(`${p}ch-d2`, comp1, c2, 'Grupo Vértice Logística S/A', '(11) 97430-8821', e2, 'Confraternização Executiva Vértice', 'Parcela Final · Confraternização Vértice', 'BOLETO', 2, 2, '2026-12-12', 15700, 'PENDENTE'),
    makeSeedCharge(`${p}ch-d3`, comp1, c2, 'Grupo Vértice Logística S/A', '(11) 97430-8821', e4, 'Coffee Break Summit Anual', 'Pagamento Único · Coffee Break Summit', 'CARTAO', 1, 1, '2026-12-03', 18900, 'PAGO', '2026-12-02'),
    makeSeedCharge(`${p}ch-d4`, comp1, c3, 'Comissão Medicina Turma 48', '(11) 99104-5532', e3, 'Baile de Gala Medicina Turma 48', 'Parcela Final · Baile de Gala Med48', 'BOLETO', 3, 3, '2026-12-19', 20300, 'PENDENTE'),
    makeSeedCharge(`${p}ch-d5`, comp1, c2, 'Grupo Vértice Logística S/A', '(11) 97430-8821', e4, 'Coffee Break Summit Anual', 'Aditivo +20 Convidados · Summit', 'PIX', 1, 1, '2026-12-02', 3400, 'VENCIDO'),

    // Company 2 (PF — Linhares Private Dining) — isolated records!
    makeSeedCharge(`${p}ch-p1`, comp2, c4, 'Helena & Jorge Andrade', '(19) 99812-3310', e5, 'Bodas de Prata Helena & Jorge', 'Sinal 50% · Bodas de Prata', 'PIX', 1, 2, '2026-11-15', 8400, 'PAGO', '2026-11-14'),
    makeSeedCharge(`${p}ch-p2`, comp2, c4, 'Helena & Jorge Andrade', '(19) 99812-3310', e5, 'Bodas de Prata Helena & Jorge', 'Quitação · Bodas de Prata', 'PIX', 2, 2, '2026-12-14', 8400, 'PENDENTE'),
    makeSeedCharge(`${p}ch-p3`, comp2, c5, 'Ricardo Ferraz', '(19) 99321-7764', e6, 'Jantar 50 Anos Ricardo Ferraz', 'Sinal + Jantar 50 Anos', 'CARTAO', 1, 1, '2026-12-06', 12400, 'PAGO', '2026-12-06'),
  ];

  const expenses: FinancialExpense[] = [
    // Historical outflows (Jul–Nov 2026) — Company 1
    makeSeedExpense(`${p}ex-h1`, comp1, 'FIXA_EMPRESA', 'FIXA_ALUGUEL', 'Aluguel Cozinha Industrial', 'Imobiliária Paulista', '2026-07-05', 6200, 'PAGO', undefined, undefined, '2026-07-05'),
    makeSeedExpense(`${p}ex-h2`, comp1, 'VARIAVEL_EVENTO', 'INSUMOS', 'Insumos & Proteínas Julho', 'Empório Central Atacado', '2026-07-15', 14800, 'PAGO', undefined, undefined, '2026-07-15'),
    makeSeedExpense(`${p}ex-h3`, comp1, 'FIXA_EMPRESA', 'FIXA_ALUGUEL', 'Aluguel Cozinha Industrial', 'Imobiliária Paulista', '2026-08-05', 6200, 'PAGO', undefined, undefined, '2026-08-05'),
    makeSeedExpense(`${p}ex-h4`, comp1, 'FIXA_EMPRESA', 'FIXA_ALUGUEL', 'Aluguel + Energia Setembro', 'Imobiliária Paulista', '2026-09-05', 7900, 'PAGO', undefined, undefined, '2026-09-05'),
    makeSeedExpense(`${p}ex-h5`, comp1, 'FIXA_EMPRESA', 'FIXA_ALUGUEL', 'Aluguel + Contador Outubro', 'Imobiliária Paulista', '2026-10-05', 8400, 'PAGO', undefined, undefined, '2026-10-05'),
    makeSeedExpense(`${p}ex-h6`, comp1, 'FIXA_EMPRESA', 'FIXA_ALUGUEL', 'Aluguel + Utilidades Novembro', 'Imobiliária Paulista', '2026-11-05', 8600, 'PAGO', undefined, undefined, '2026-11-05'),

    // Event Direct Costs (Dec 2026) — Company 1 (creates Healthy >35%, Attention 20-35%, Critical <20%)
    // ev-1 (Casamento Marina & Lucas, Revenue 48.600) -> Direct Costs ~24.800 => Margin ~49% (SAUDÁVEL!)
    makeSeedExpense(`${p}ex-d1`, comp1, 'VARIAVEL_EVENTO', 'INSUMOS', 'Carnes nobres, frutos do mar e risotos', 'Distribuidora Gastronômica SP', '2026-12-10', 11200, 'PAGO', e1, 'Casamento Marina & Lucas', '2026-12-06'),
    makeSeedExpense(`${p}ex-d2`, comp1, 'VARIAVEL_EVENTO', 'BEBIDAS', 'Espumantes, vinhos e bar de drinks', 'Adega Prime', '2026-12-11', 5400, 'PENDENTE', e1, 'Casamento Marina & Lucas'),
    makeSeedExpense(`${p}ex-d3`, comp1, 'VARIAVEL_EVENTO', 'EQUIPE', 'Escala 14 garçons + 2 maitres + 4 cozinha', `Freelancers ${BRAND_CONFIG.name}`, '2026-12-15', 6200, 'PENDENTE', e1, 'Casamento Marina & Lucas'),
    makeSeedExpense(`${p}ex-d4`, comp1, 'VARIAVEL_EVENTO', 'TRANSPORTE', 'Caminhão refrigerado e montagem', 'LogEvent Transportes', '2026-12-14', 1800, 'PENDENTE', e1, 'Casamento Marina & Lucas'),

    // ev-2 (Confraternização Vértice, Revenue 31.400) -> Direct Costs ~21.600 => Margin ~31% (ATENÇÃO)
    makeSeedExpense(`${p}ex-d5`, comp1, 'VARIAVEL_EVENTO', 'INSUMOS', 'Finger foods e ilhas frias corporativas', 'Empório Central Atacado', '2026-12-16', 11800, 'PENDENTE', e2, 'Confraternização Executiva Vértice'),
    makeSeedExpense(`${p}ex-d6`, comp1, 'VARIAVEL_EVENTO', 'EQUIPE', 'Equipe salão e bar executivo', `Freelancers ${BRAND_CONFIG.name}`, '2026-12-19', 5600, 'PENDENTE', e2, 'Confraternização Executiva Vértice'),
    makeSeedExpense(`${p}ex-d7`, comp1, 'VARIAVEL_EVENTO', 'DECORACAO', 'Locação de cristais e rechauds prata', 'Maison Louças', '2026-12-17', 4200, 'PENDENTE', e2, 'Confraternização Executiva Vértice'),

    // ev-4 (Coffee Break Summit, Revenue 22.300) -> High direct cost 18.600 => Margin ~16.5% (CRÍTICA <20%!)
    makeSeedExpense(`${p}ex-d8`, comp1, 'VARIAVEL_EVENTO', 'INSUMOS', 'Confeitaria fina e cafés especiais', 'Atelier Pâtisserie', '2026-12-26', 11400, 'PENDENTE', e4, 'Coffee Break Summit Anual'),
    makeSeedExpense(`${p}ex-d9`, comp1, 'VARIAVEL_EVENTO', 'DECORACAO', 'Locação emergencial de mobiliário', 'Expo Locadora', '2026-12-27', 4900, 'PENDENTE', e4, 'Coffee Break Summit Anual'),
    makeSeedExpense(`${p}ex-d10`, comp1, 'VARIAVEL_EVENTO', 'EQUIPE', 'Baristas e copeiros hora extra', `Freelancers ${BRAND_CONFIG.name}`, '2026-12-28', 2300, 'PENDENTE', e4, 'Coffee Break Summit Anual'),

    // Fixed Company Expenses & Taxes (Dec 2026) — Company 1
    makeSeedExpense(`${p}ex-f1`, comp1, 'FIXA_EMPRESA', 'FIXA_ALUGUEL', 'Aluguel Cozinha Central', 'Imobiliária Paulista', '2026-12-05', 6200, 'PAGO', undefined, undefined, '2026-12-05'),
    makeSeedExpense(`${p}ex-f2`, comp1, 'FIXA_EMPRESA', 'FIXA_ENERGIA', 'Energia, gás encanado e câmaras frias', 'Enel / Comgás', '2026-12-12', 2150, 'PENDENTE'),
    makeSeedExpense(`${p}ex-f3`, comp1, 'FIXA_EMPRESA', 'FIXA_CONTADOR', 'Honorários Contabilidade Consultiva', 'Contábil Gastro', '2026-12-15', 1350, 'PENDENTE'),
    makeSeedExpense(`${p}ex-f4`, comp1, 'VARIAVEL_EVENTO', 'IMPOSTOS', 'DAS Simples Nacional (6% sobre NF)', 'Receita Federal', '2026-12-20', 3850, 'PENDENTE'),

    // Company 2 (PF — Linhares Private Dining) — isolated records!
    makeSeedExpense(`${p}ex-p1`, comp2, 'VARIAVEL_EVENTO', 'INSUMOS', 'Ingredientes menu degustação 5 tempos', 'Mercadão Campinas', '2026-12-14', 5200, 'PAGO', e5, 'Bodas de Prata Helena & Jorge', '2026-12-06'),
    makeSeedExpense(`${p}ex-p2`, comp2, 'VARIAVEL_EVENTO', 'EQUIPE', 'Auxiliar de cozinha + 2 garçons', 'Equipe Private', '2026-12-16', 2400, 'PENDENTE', e5, 'Bodas de Prata Helena & Jorge'),
    makeSeedExpense(`${p}ex-p3`, comp2, 'VARIAVEL_EVENTO', 'INSUMOS', 'Insumos Jantar 50 Anos', 'Empório Cambuí', '2026-12-19', 4100, 'PENDENTE', e6, 'Jantar 50 Anos Ricardo Ferraz'),
    makeSeedExpense(`${p}ex-p4`, comp2, 'FIXA_EMPRESA', 'FIXA_CONTADOR', 'Carnê-Leão & Assessoria PF', 'Escritório Fiscal', '2026-12-18', 650, 'PENDENTE'),
  ];

  return { charges, expenses };
}

function defaultBillingRules(companyId: string): BillingRuleSettings {
  return {
    companyId,
    remind3DaysBefore: true,
    remindOnDueDate: true,
    remind3DaysAfterOverdue: true,
    lateFinePercent: 2,
    monthlyInterestPercent: 1,
  };
}

function createInitialFinanceDatabase(): PersistedFinanceDatabase {
  const mentorSeed = buildSeedForCompanyPair('comp-mentor-1', 'comp-mentor-2', '');
  const demoSeed = buildSeedForCompanyPair('comp-demo-1', 'comp-demo-2', 'demo-');

  return {
    charges: [...mentorSeed.charges, ...demoSeed.charges],
    expenses: [...mentorSeed.expenses, ...demoSeed.expenses],
    billingRulesByCompany: {
      'comp-mentor-1': defaultBillingRules('comp-mentor-1'),
      'comp-mentor-2': defaultBillingRules('comp-mentor-2'),
      'comp-demo-1': defaultBillingRules('comp-demo-1'),
      'comp-demo-2': defaultBillingRules('comp-demo-2'),
    },
    seededCompanyIds: ['comp-mentor-1', 'comp-mentor-2', 'comp-demo-1', 'comp-demo-2'],
  };
}

function readDb(): PersistedFinanceDatabase {
  try {
    const raw = window.localStorage.getItem(FINANCE_STORAGE_KEY);
    if (!raw) {
      const seeded = createInitialFinanceDatabase();
      window.localStorage.setItem(FINANCE_STORAGE_KEY, JSON.stringify(seeded));
      return seeded;
    }
    const parsed = JSON.parse(raw) as PersistedFinanceDatabase;
    if (!parsed || !Array.isArray(parsed.charges) || !Array.isArray(parsed.expenses)) {
      const seeded = createInitialFinanceDatabase();
      window.localStorage.setItem(FINANCE_STORAGE_KEY, JSON.stringify(seeded));
      return seeded;
    }
    return parsed;
  } catch {
    return createInitialFinanceDatabase();
  }
}

function writeDb(db: PersistedFinanceDatabase): void {
  try {
    window.localStorage.setItem(FINANCE_STORAGE_KEY, JSON.stringify(db));
  } catch {
    // Storage quota fallback
  }
}

const delay = (ms = 40) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function ensureCompanyFinanceSeeded(db: PersistedFinanceDatabase, companyId: string): PersistedFinanceDatabase {
  const seeded = new Set(
    db.seededCompanyIds || ['comp-mentor-1', 'comp-mentor-2', 'comp-demo-1', 'comp-demo-2']
  );
  const hasAnyRecord =
    db.charges.some((c) => c.companyId === companyId) ||
    db.expenses.some((e) => e.companyId === companyId);

  if (!seeded.has(companyId) && !hasAnyRecord) {
    const generated = buildSeedForCompanyPair(companyId, `${companyId}-unused`, `${companyId}-`);
    const companyCharges = generated.charges.filter((c) => c.companyId === companyId);
    const companyExpenses = generated.expenses.filter((e) => e.companyId === companyId);
    db.charges = [...companyCharges, ...db.charges];
    db.expenses = [...companyExpenses, ...db.expenses];
    db.billingRulesByCompany[companyId] = defaultBillingRules(companyId);
    seeded.add(companyId);
    db.seededCompanyIds = Array.from(seeded);
    writeDb(db);
  } else if (!db.seededCompanyIds) {
    db.seededCompanyIds = Array.from(seeded);
  }
  return db;
}

export const financeService = {
  async getCompanyFinanceData(companyId: string): Promise<{
    charges: FinancialCharge[];
    expenses: FinancialExpense[];
    billingRules: BillingRuleSettings;
    anticipationRequests: AnticipationRequest[];
  }> {
    await delay(30);
    const db = ensureCompanyFinanceSeeded(readDb(), companyId);
    const charges = db.charges
      .filter((c) => c.companyId === companyId)
      .sort((a, b) => b.dueDate.localeCompare(a.dueDate))
      .map((c) => ({ ...c }));
    const expenses = db.expenses
      .filter((e) => e.companyId === companyId)
      .sort((a, b) => b.dueDate.localeCompare(a.dueDate))
      .map((e) => ({ ...e }));
    const billingRules = db.billingRulesByCompany[companyId]
      ? { ...db.billingRulesByCompany[companyId] }
      : defaultBillingRules(companyId);
    const anticipationRequests = (db.anticipationRequests || [])
      .filter((r) => r.companyId === companyId)
      .sort((a, b) => b.requestedAt.localeCompare(a.requestedAt))
      .map((r) => ({ ...r }));

    return { charges, expenses, billingRules, anticipationRequests };
  },

  async createChargesWithSplit(input: {
    companyId: string;
    clientId: string;
    clientName: string;
    clientWhatsapp?: string;
    eventId?: string;
    eventTitle?: string;
    description: string;
    method: PaymentMethod;
    totalAmount: number;
    firstDueDate: string;
    isInstallment: boolean;
    depositPercent?: number;
    remainingInstallments?: number;
  }): Promise<FinancialCharge[]> {
    await delay(80);
    const plan = buildInstallmentPlan({
      totalAmount: input.totalAmount,
      method: input.method,
      firstDueDate: input.firstDueDate,
      isInstallment: input.isInstallment,
      depositPercent: input.depositPercent,
      remainingInstallments: input.remainingInstallments,
    });

    const createdList: FinancialCharge[] = [];
    const now = new Date().toISOString();

    for (const entry of plan) {
      const desc =
        plan.length > 1
          ? `${input.description.trim()} · ${entry.label}`
          : input.description.trim();

      const gw = await paymentGateway.createCharge({
        companyId: input.companyId,
        customerName: input.clientName,
        description: desc,
        method: input.method,
        grossAmount: entry.grossAmount,
        dueDate: entry.dueDate,
      });

      createdList.push({
        id: `chg-${Date.now()}-${entry.installmentNumber}-${Math.random().toString(36).slice(2, 5)}`,
        companyId: input.companyId,
        clientId: input.clientId,
        clientName: input.clientName,
        clientWhatsapp: input.clientWhatsapp,
        eventId: input.eventId || undefined,
        eventTitle: input.eventTitle || undefined,
        description: desc,
        method: input.method,
        installmentNumber: entry.installmentNumber,
        installmentTotal: entry.installmentTotal,
        dueDate: entry.dueDate,
        grossAmount: gw.grossAmount,
        platformFee: gw.platformSplitFee,
        buffetNetAmount: gw.buffetNetAmount,
        status: 'PENDENTE',
        gatewayChargeId: gw.gatewayChargeId,
        pixCopyPaste: gw.pixCopyPaste,
        boletoBarcode: gw.boletoBarcode,
        paymentLink: gw.paymentLink,
        createdAt: now,
      });
    }

    const db = readDb();
    db.charges = [...createdList, ...db.charges];
    writeDb(db);
    return createdList;
  },

  async markChargePaid(chargeId: string, paidDateIso: string): Promise<FinancialCharge> {
    await delay(50);
    const db = readDb();
    const idx = db.charges.findIndex((c) => c.id === chargeId);
    if (idx === -1) throw new Error('Cobrança não encontrada.');
    const updated: FinancialCharge = {
      ...db.charges[idx],
      status: 'PAGO',
      paidAt: paidDateIso,
    };
    db.charges[idx] = updated;
    writeDb(db);
    return updated;
  },

  async cancelCharge(chargeId: string): Promise<FinancialCharge> {
    await delay(50);
    const db = readDb();
    const idx = db.charges.findIndex((c) => c.id === chargeId);
    if (idx === -1) throw new Error('Cobrança não encontrada.');
    await paymentGateway.cancelCharge(db.charges[idx].gatewayChargeId);
    const updated: FinancialCharge = {
      ...db.charges[idx],
      status: 'CANCELADO',
    };
    db.charges[idx] = updated;
    writeDb(db);
    return updated;
  },

  async saveBillingRules(settings: BillingRuleSettings): Promise<BillingRuleSettings> {
    await delay(40);
    const db = readDb();
    db.billingRulesByCompany[settings.companyId] = { ...settings };
    writeDb(db);
    return { ...settings };
  },

  async createExpense(
    payload: Omit<FinancialExpense, 'id' | 'createdAt'>
  ): Promise<FinancialExpense> {
    await delay(60);
    const db = readDb();
    const created: FinancialExpense = {
      ...payload,
      id: `exp-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      createdAt: new Date().toISOString(),
    };
    db.expenses = [created, ...db.expenses];
    writeDb(db);
    return created;
  },

  async toggleExpenseStatus(expenseId: string, paidDateIso: string): Promise<FinancialExpense> {
    await delay(40);
    const db = readDb();
    const idx = db.expenses.findIndex((e) => e.id === expenseId);
    if (idx === -1) throw new Error('Despesa não encontrada.');
    const current = db.expenses[idx];
    const nextStatus: ExpenseStatus = current.status === 'PAGO' ? 'PENDENTE' : 'PAGO';
    const updated: FinancialExpense = {
      ...current,
      status: nextStatus,
      paidAt: nextStatus === 'PAGO' ? paidDateIso : undefined,
    };
    db.expenses[idx] = updated;
    writeDb(db);
    return updated;
  },

  async deleteExpense(expenseId: string): Promise<void> {
    await delay(40);
    const db = readDb();
    db.expenses = db.expenses.filter((e) => e.id !== expenseId);
    writeDb(db);
  },

  async createAnticipationRequest(payload: {
    companyId: string;
    chargeIds: string[];
    chargeDescriptions: string[];
    grossAmount: number;
    advanceFeeAmount: number;
    platformSpreadAmount: number;
    totalFeeAmount: number;
    netAmount: number;
    autoApprove?: boolean;
  }): Promise<AnticipationRequest> {
    await delay(60);
    const db = readDb();
    const now = new Date().toISOString();
    const created: AnticipationRequest = {
      id: `ant-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      companyId: payload.companyId,
      chargeIds: [...payload.chargeIds],
      chargeDescriptions: [...payload.chargeDescriptions],
      grossAmount: payload.grossAmount,
      advanceFeeAmount: payload.advanceFeeAmount,
      platformSpreadAmount: payload.platformSpreadAmount,
      totalFeeAmount: payload.totalFeeAmount,
      netAmount: payload.netAmount,
      status: payload.autoApprove ? 'APROVADA' : 'EM_ANALISE',
      requestedAt: now,
      approvedAt: payload.autoApprove ? now : undefined,
    };
    db.anticipationRequests = [created, ...(db.anticipationRequests || [])];
    writeDb(db);
    return { ...created };
  },

  async approveAnticipationRequest(requestId: string): Promise<AnticipationRequest> {
    await delay(40);
    const db = readDb();
    const list = db.anticipationRequests || [];
    const idx = list.findIndex((r) => r.id === requestId);
    if (idx === -1) throw new Error('Solicitação de antecipação não encontrada.');
    const updated: AnticipationRequest = {
      ...list[idx],
      status: 'APROVADA',
      approvedAt: new Date().toISOString(),
    };
    list[idx] = updated;
    db.anticipationRequests = list;
    writeDb(db);
    return { ...updated };
  },

  async getPlatformFinanceMetrics(): Promise<{
    totalTPV: number;
    paidTPV: number;
    totalSplitRevenue: number;
    overdueAmount: number;
    overdueChargesCount: number;
    totalActiveChargesCount: number;
    averageOverdueRatePercent: number;
    byCompany: Record<
      string,
      {
        tpv: number;
        paidRevenue: number;
        overdueAmount: number;
        expensesTotal: number;
        marginPercent: number;
      }
    >;
  }> {
    await delay(30);
    const db = readDb();
    const activeCharges = db.charges.filter((c) => c.status !== 'CANCELADO');
    const totalTPV = activeCharges.reduce((sum, c) => sum + c.grossAmount, 0);
    const paidCharges = activeCharges.filter((c) => c.status === 'PAGO');
    const paidTPV = paidCharges.reduce((sum, c) => sum + c.grossAmount, 0);
    const totalSplitRevenue = activeCharges.reduce((sum, c) => sum + c.platformFee, 0);
    const overdueCharges = activeCharges.filter((c) => c.status === 'VENCIDO');
    const overdueAmount = overdueCharges.reduce((sum, c) => sum + c.grossAmount, 0);

    const byCompany: Record<
      string,
      {
        tpv: number;
        paidRevenue: number;
        overdueAmount: number;
        expensesTotal: number;
        marginPercent: number;
      }
    > = {};

    for (const c of activeCharges) {
      if (!byCompany[c.companyId]) {
        byCompany[c.companyId] = {
          tpv: 0,
          paidRevenue: 0,
          overdueAmount: 0,
          expensesTotal: 0,
          marginPercent: 0,
        };
      }
      byCompany[c.companyId].tpv += c.grossAmount;
      if (c.status === 'PAGO') byCompany[c.companyId].paidRevenue += c.grossAmount;
      if (c.status === 'VENCIDO') byCompany[c.companyId].overdueAmount += c.grossAmount;
    }

    for (const exp of db.expenses) {
      if (!byCompany[exp.companyId]) {
        byCompany[exp.companyId] = {
          tpv: 0,
          paidRevenue: 0,
          overdueAmount: 0,
          expensesTotal: 0,
          marginPercent: 0,
        };
      }
      byCompany[exp.companyId].expensesTotal += exp.amount;
    }

    for (const key of Object.keys(byCompany)) {
      const row = byCompany[key];
      const base = row.tpv > 0 ? row.tpv : 0;
      row.marginPercent =
        base > 0 ? Math.round(((base - row.expensesTotal) / base) * 1000) / 10 : 0;
    }

    const averageOverdueRatePercent =
      totalTPV > 0 ? Math.round(((overdueAmount / totalTPV) * 100) * 10) / 10 : 0;

    return {
      totalTPV: Math.round(totalTPV * 100) / 100,
      paidTPV: Math.round(paidTPV * 100) / 100,
      totalSplitRevenue: Math.round(totalSplitRevenue * 100) / 100,
      overdueAmount: Math.round(overdueAmount * 100) / 100,
      overdueChargesCount: overdueCharges.length,
      totalActiveChargesCount: activeCharges.length,
      averageOverdueRatePercent,
      byCompany,
    };
  },
};
