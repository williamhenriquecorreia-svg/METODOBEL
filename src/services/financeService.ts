import {
  buildInstallmentPlan,
} from '../modules/financeiro/financeCalculations';
import type {
  AnticipationRequest,
  BillingRuleSettings,
  ExpenseStatus,
  FinancialCharge,
  FinancialExpense,
  PaymentMethod,
} from '../modules/financeiro/types';
import { paymentGateway } from './paymentGateway';

const FINANCE_STORAGE_KEY = 'buffetech_finance_state_v2';
const LEGACY_FINANCE_STORAGE_KEY = 'metodo_bel_finance_state_v1';

interface PersistedFinanceDatabase {
  charges: FinancialCharge[];
  expenses: FinancialExpense[];
  billingRulesByCompany: Record<string, BillingRuleSettings>;
  anticipationRequests?: AnticipationRequest[];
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

function createEmptyFinanceDatabase(): PersistedFinanceDatabase {
  return {
    charges: [],
    expenses: [],
    billingRulesByCompany: {},
    anticipationRequests: [],
  };
}

function readDb(): PersistedFinanceDatabase {
  try {
    if (window.localStorage.getItem(LEGACY_FINANCE_STORAGE_KEY)) {
      window.localStorage.removeItem(LEGACY_FINANCE_STORAGE_KEY);
    }
    const raw = window.localStorage.getItem(FINANCE_STORAGE_KEY);
    if (!raw) {
      const empty = createEmptyFinanceDatabase();
      window.localStorage.setItem(FINANCE_STORAGE_KEY, JSON.stringify(empty));
      return empty;
    }
    const parsed = JSON.parse(raw) as PersistedFinanceDatabase;
    if (!parsed || !Array.isArray(parsed.charges) || !Array.isArray(parsed.expenses)) {
      const empty = createEmptyFinanceDatabase();
      window.localStorage.setItem(FINANCE_STORAGE_KEY, JSON.stringify(empty));
      return empty;
    }
    return parsed;
  } catch {
    return createEmptyFinanceDatabase();
  }
}

function writeDb(db: PersistedFinanceDatabase): void {
  try {
    window.localStorage.setItem(FINANCE_STORAGE_KEY, JSON.stringify(db));
  } catch {
    // Storage quota fallback
  }
}

const delay = (ms = 30) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export const financeService = {
  async getCompanyFinanceData(companyId: string): Promise<{
    charges: FinancialCharge[];
    expenses: FinancialExpense[];
    billingRules: BillingRuleSettings;
    anticipationRequests: AnticipationRequest[];
  }> {
    await delay(25);
    const db = readDb();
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

  async getPlatformFinanceMetrics(options?: { includeTestData?: boolean }): Promise<{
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
    const includeTestData = options?.includeTestData === true;
    const db = readDb();
    const activeCharges = db.charges.filter(
      (c) => c.status !== 'CANCELADO' && (includeTestData || !c.isTestData)
    );
    const filteredExpenses = db.expenses.filter((e) => includeTestData || !e.isTestData);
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

    for (const exp of filteredExpenses) {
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
