export type FinanceTabId =
  | 'visao'
  | 'cobrancas'
  | 'antecipacao'
  | 'lucro-evento'
  | 'contas-pagar'
  | 'dre';

export type PeriodFilter = 'CURRENT_MONTH' | 'LAST_30D' | 'LAST_90D' | 'CUSTOM';

export type PaymentMethod = 'PIX' | 'BOLETO' | 'CARTAO';

export type ChargeStatus = 'PENDENTE' | 'PAGO' | 'VENCIDO' | 'CANCELADO';

export interface PlatformFeeRule {
  pixFixedFee: number; // e.g., R$ 2.90
  boletoFixedFee: number; // e.g., R$ 2.90
  cardPercentFee: number; // e.g., 1.5 (%)
}

export interface SplitBreakdown {
  grossAmount: number;
  platformFee: number;
  buffetNetAmount: number;
  feeDescription: string;
}

export interface FinancialCharge {
  id: string;
  companyId: string;
  clientId: string;
  clientName: string;
  clientDocument?: string;
  clientPersonType?: 'PF' | 'PJ';
  clientWhatsapp?: string;
  eventId?: string;
  eventTitle?: string;
  description: string;
  method: PaymentMethod;
  installmentNumber: number;
  installmentTotal: number;
  dueDate: string; // YYYY-MM-DD
  paidAt?: string; // YYYY-MM-DD
  grossAmount: number;
  platformFee: number;
  buffetNetAmount: number;
  status: ChargeStatus;
  gatewayChargeId: string;
  pixCopyPaste?: string;
  boletoBarcode?: string;
  paymentLink: string;
  isTestData?: boolean;
  testBatchId?: string;
  testKind?: 'PF' | 'PJ';
  createdAt: string;
}

export type ExpenseCategory =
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

export type ExpenseType = 'VARIAVEL_EVENTO' | 'FIXA_EMPRESA';

export type ExpenseStatus = 'PENDENTE' | 'PAGO';

export interface FinancialExpense {
  id: string;
  companyId: string;
  eventId?: string;
  eventTitle?: string;
  type: ExpenseType;
  category: ExpenseCategory;
  description: string;
  supplier?: string;
  dueDate: string; // YYYY-MM-DD
  paidAt?: string; // YYYY-MM-DD
  amount: number;
  status: ExpenseStatus;
  isTestData?: boolean;
  testBatchId?: string;
  testKind?: 'PF' | 'PJ';
  createdAt: string;
}

export interface BillingRuleSettings {
  companyId: string;
  remind3DaysBefore: boolean;
  remindOnDueDate: boolean;
  remind3DaysAfterOverdue: boolean;
  lateFinePercent: number; // default 2%
  monthlyInterestPercent: number; // default 1% a.m.
}

export interface FinancialKpiSummary {
  receivedRevenue: number;
  pendingReceivables: number;
  overdueAmount: number;
  overdueCount: number;
  accountsPayable: number;
  projectedNetBalance: number;
  totalPlatformFees: number;
}

export interface MonthlyCashflowPoint {
  monthKey: string; // YYYY-MM
  label: string; // e.g., Jul/26
  inflows: number;
  outflows: number;
  net: number;
}

export interface EventProfitabilityRow {
  eventId: string;
  title: string;
  date: string;
  guests: number;
  revenue: number;
  receivedRevenue: number;
  directCosts: number;
  netProfit: number;
  marginPercent: number;
  health: 'CRITICA' | 'ATENCAO' | 'SAUDAVEL';
  costsByCategory: Partial<Record<ExpenseCategory, number>>;
}

export interface DreReport {
  monthKey: string;
  monthLabel: string;
  grossRevenue: number;
  taxesAndPlatformFees: number;
  netRevenue: number;
  directEventCosts: number;
  contributionMargin: number;
  contributionMarginPercent: number;
  fixedExpenses: number;
  operatingProfit: number;
  operatingMarginPercent: number;
}

export type AnticipationStatus = 'EM_ANALISE' | 'APROVADA';

export interface AnticipationSimulation {
  selectedCount: number;
  grossTotal: number;
  averageDaysToMaturity: number;
  monthlyRatePercent: number;
  platformSpreadPercent: number;
  advanceFeeAmount: number;
  platformSpreadAmount: number;
  totalFeeAmount: number;
  effectiveFeePercent: number;
  netDepositAmount: number;
}

export interface AnticipationRequest {
  id: string;
  companyId: string;
  chargeIds: string[];
  chargeDescriptions: string[];
  grossAmount: number;
  advanceFeeAmount: number;
  platformSpreadAmount: number;
  totalFeeAmount: number;
  netAmount: number;
  status: AnticipationStatus;
  requestedAt: string;
  approvedAt?: string;
}
