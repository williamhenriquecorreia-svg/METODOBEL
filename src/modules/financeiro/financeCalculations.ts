import { BRAND_CONFIG } from '../../config/brand';
import type { EventItem } from '../../types';
import { formatCurrencyBRL, formatDateBR, onlyDigits } from '../../utils/formatters';
import type {
  AnticipationSimulation,
  BillingRuleSettings,
  DreReport,
  EventProfitabilityRow,
  ExpenseCategory,
  FinancialCharge,
  FinancialExpense,
  FinancialKpiSummary,
  MonthlyCashflowPoint,
  PaymentMethod,
  PeriodFilter,
  PlatformFeeRule,
  SplitBreakdown,
} from './types';

export const DEFAULT_PLATFORM_FEE_RULE: PlatformFeeRule = {
  pixFixedFee: BRAND_CONFIG.defaultSplitFee.pixFixedFee,
  boletoFixedFee: BRAND_CONFIG.defaultSplitFee.boletoFixedFee,
  cardPercentFee: BRAND_CONFIG.defaultSplitFee.cardPercentFee,
};

export const EXPENSE_CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  INSUMOS: 'Insumos / Alimentos',
  BEBIDAS: 'Bebidas',
  EQUIPE: 'Equipe / Freelancers',
  DECORACAO: 'Decoração / Locação',
  TRANSPORTE: 'Transporte',
  IMPOSTOS: 'Impostos',
  FIXA_ALUGUEL: 'Aluguel & Estrutura',
  FIXA_ENERGIA: 'Energia, Água & Internet',
  FIXA_CONTADOR: 'Contabilidade & Administrativo',
  FIXA_OUTROS: 'Outras Despesas Fixas',
};

export const EVENT_EXPENSE_CATEGORIES: ExpenseCategory[] = [
  'INSUMOS',
  'BEBIDAS',
  'EQUIPE',
  'DECORACAO',
  'TRANSPORTE',
  'IMPOSTOS',
];

export const FIXED_EXPENSE_CATEGORIES: ExpenseCategory[] = [
  'FIXA_ALUGUEL',
  'FIXA_ENERGIA',
  'FIXA_CONTADOR',
  'FIXA_OUTROS',
  'IMPOSTOS',
];

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  PIX: 'Pix',
  BOLETO: 'Boleto Bancário',
  CARTAO: 'Link de Cartão',
};

export function roundCurrency(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function calculateSplit(
  grossAmount: number,
  method: PaymentMethod,
  rule: PlatformFeeRule = DEFAULT_PLATFORM_FEE_RULE
): SplitBreakdown {
  const safeGross = Math.max(0, roundCurrency(grossAmount));
  if (safeGross === 0) {
    return {
      grossAmount: 0,
      platformFee: 0,
      buffetNetAmount: 0,
      feeDescription:
        method === 'CARTAO'
          ? `${rule.cardPercentFee.toFixed(1).replace('.', ',')}% por transação`
          : `${formatCurrencyBRL(method === 'PIX' ? rule.pixFixedFee : rule.boletoFixedFee)} fixo`,
    };
  }

  let rawFee = 0;
  let feeDescription = '';
  if (method === 'CARTAO') {
    rawFee = roundCurrency(safeGross * (rule.cardPercentFee / 100));
    feeDescription = `${rule.cardPercentFee.toFixed(1).replace('.', ',')}% (Split ${BRAND_CONFIG.shortName} Cartão)`;
  } else if (method === 'PIX') {
    rawFee = roundCurrency(Math.min(safeGross, rule.pixFixedFee));
    feeDescription = `${formatCurrencyBRL(rule.pixFixedFee)} fixo por Pix`;
  } else {
    rawFee = roundCurrency(Math.min(safeGross, rule.boletoFixedFee));
    feeDescription = `${formatCurrencyBRL(rule.boletoFixedFee)} fixo por Boleto`;
  }

  const buffetNetAmount = roundCurrency(Math.max(0, safeGross - rawFee));

  return {
    grossAmount: safeGross,
    platformFee: rawFee,
    buffetNetAmount,
    feeDescription,
  };
}

export function addMonthsToIsoDate(isoDate: string, monthsToAdd: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) return isoDate;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const target = new Date(Date.UTC(year, month + monthsToAdd, 1));
  const lastDayOfTargetMonth = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)
  ).getUTCDate();
  const clampedDay = Math.min(day, lastDayOfTargetMonth);
  const y = target.getUTCFullYear();
  const m = String(target.getUTCMonth() + 1).padStart(2, '0');
  const d = String(clampedDay).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export interface InstallmentPlanEntry {
  installmentNumber: number;
  installmentTotal: number;
  label: string;
  dueDate: string;
  grossAmount: number;
  split: SplitBreakdown;
}

export function buildInstallmentPlan(params: {
  totalAmount: number;
  method: PaymentMethod;
  firstDueDate: string;
  isInstallment: boolean;
  depositPercent?: number;
  remainingInstallments?: number;
  rule?: PlatformFeeRule;
}): InstallmentPlanEntry[] {
  const total = roundCurrency(Math.max(0, params.totalAmount));
  if (total <= 0) return [];

  const rule = params.rule ?? DEFAULT_PLATFORM_FEE_RULE;

  if (!params.isInstallment) {
    return [
      {
        installmentNumber: 1,
        installmentTotal: 1,
        label: 'Parcela Única',
        dueDate: params.firstDueDate,
        grossAmount: total,
        split: calculateSplit(total, params.method, rule),
      },
    ];
  }

  const depositPct = Math.min(90, Math.max(0, params.depositPercent ?? 0));
  const remCount = Math.min(24, Math.max(1, Math.floor(params.remainingInstallments ?? 1)));
  const entries: InstallmentPlanEntry[] = [];

  let remainingTotal = total;
  let totalInstallments = remCount;
  let monthOffset = 0;

  if (depositPct > 0) {
    const depositAmount = roundCurrency((total * depositPct) / 100);
    remainingTotal = roundCurrency(total - depositAmount);
    totalInstallments = remCount + 1;
    entries.push({
      installmentNumber: 1,
      installmentTotal: totalInstallments,
      label: `Sinal (${depositPct}%)`,
      dueDate: params.firstDueDate,
      grossAmount: depositAmount,
      split: calculateSplit(depositAmount, params.method, rule),
    });
    monthOffset = 1;
  }

  const baseInstallment = Math.floor((remainingTotal / remCount) * 100) / 100;
  let allocated = 0;

  for (let i = 0; i < remCount; i++) {
    const isLast = i === remCount - 1;
    const amount = isLast
      ? roundCurrency(remainingTotal - allocated)
      : roundCurrency(baseInstallment);
    allocated = roundCurrency(allocated + amount);

    const num = depositPct > 0 ? i + 2 : i + 1;
    entries.push({
      installmentNumber: num,
      installmentTotal: totalInstallments,
      label: depositPct > 0 ? `Parcela ${i + 1}/${remCount}` : `Parcela ${num}/${totalInstallments}`,
      dueDate: addMonthsToIsoDate(params.firstDueDate, i + monthOffset),
      grossAmount: amount,
      split: calculateSplit(amount, params.method, rule),
    });
  }

  return entries;
}

export function computeOverduePenalty(
  grossAmount: number,
  dueDateIso: string,
  referenceDateIso: string,
  settings: Pick<BillingRuleSettings, 'lateFinePercent' | 'monthlyInterestPercent'>
): { daysOverdue: number; fineAmount: number; interestAmount: number; updatedTotal: number } {
  const dueMs = Date.parse(`${dueDateIso}T00:00:00Z`);
  const refMs = Date.parse(`${referenceDateIso}T00:00:00Z`);
  if (!Number.isFinite(dueMs) || !Number.isFinite(refMs) || refMs <= dueMs) {
    return { daysOverdue: 0, fineAmount: 0, interestAmount: 0, updatedTotal: roundCurrency(grossAmount) };
  }
  const daysOverdue = Math.floor((refMs - dueMs) / (1000 * 60 * 60 * 24));
  const fineAmount = roundCurrency(grossAmount * (settings.lateFinePercent / 100));
  const dailyRate = (settings.monthlyInterestPercent / 100) / 30;
  const interestAmount = roundCurrency(grossAmount * dailyRate * daysOverdue);
  const updatedTotal = roundCurrency(grossAmount + fineAmount + interestAmount);
  return { daysOverdue, fineAmount, interestAmount, updatedTotal };
}

export function getPeriodBounds(
  period: PeriodFilter,
  referenceDateIso: string,
  customStart?: string,
  customEnd?: string
): { start: string; end: string } {
  if (period === 'CUSTOM' && customStart && customEnd) {
    return customStart <= customEnd
      ? { start: customStart, end: customEnd }
      : { start: customEnd, end: customStart };
  }

  const ref = new Date(`${referenceDateIso}T00:00:00Z`);
  const year = ref.getUTCFullYear();
  const month = ref.getUTCMonth();

  if (period === 'CURRENT_MONTH') {
    const start = `${year}-${String(month + 1).padStart(2, '0')}-01`;
    const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    const end = `${year}-${String(month + 1).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
    return { start, end };
  }

  const days = period === 'LAST_90D' ? 90 : 30;
  const startDate = new Date(ref.getTime() - days * 86400000);
  const endDate = new Date(ref.getTime() + days * 86400000);
  const fmt = (d: Date) =>
    `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
  return { start: fmt(startDate), end: fmt(endDate) };
}

export function isDateInRange(dateIso: string, start: string, end: string): boolean {
  if (!dateIso) return false;
  return dateIso >= start && dateIso <= end;
}

export function computeFinancialKpis(
  charges: FinancialCharge[],
  expenses: FinancialExpense[],
  start: string,
  end: string
): FinancialKpiSummary {
  const scopedCharges = charges.filter((c) => {
    if (c.status === 'CANCELADO') return false;
    const refDate = c.status === 'PAGO' && c.paidAt ? c.paidAt : c.dueDate;
    return isDateInRange(refDate, start, end);
  });

  const scopedExpenses = expenses.filter((e) => {
    const refDate = e.status === 'PAGO' && e.paidAt ? e.paidAt : e.dueDate;
    return isDateInRange(refDate, start, end);
  });

  let receivedRevenue = 0;
  let pendingReceivables = 0;
  let overdueAmount = 0;
  let overdueCount = 0;
  let totalPlatformFees = 0;

  for (const c of scopedCharges) {
    if (c.status === 'PAGO') {
      receivedRevenue += c.grossAmount;
      totalPlatformFees += c.platformFee;
    } else if (c.status === 'VENCIDO') {
      overdueAmount += c.grossAmount;
      overdueCount += 1;
    } else if (c.status === 'PENDENTE') {
      pendingReceivables += c.grossAmount;
    }
  }

  const accountsPayable = scopedExpenses
    .filter((e) => e.status === 'PENDENTE')
    .reduce((sum, e) => sum + e.amount, 0);

  const totalOutflows = scopedExpenses.reduce((sum, e) => sum + e.amount, 0);
  const projectedNetBalance = roundCurrency(
    receivedRevenue + pendingReceivables - totalPlatformFees - totalOutflows
  );

  return {
    receivedRevenue: roundCurrency(receivedRevenue),
    pendingReceivables: roundCurrency(pendingReceivables),
    overdueAmount: roundCurrency(overdueAmount),
    overdueCount,
    accountsPayable: roundCurrency(accountsPayable),
    projectedNetBalance,
    totalPlatformFees: roundCurrency(totalPlatformFees),
  };
}

const MONTH_SHORT_PT = [
  'Jan',
  'Fev',
  'Mar',
  'Abr',
  'Mai',
  'Jun',
  'Jul',
  'Ago',
  'Set',
  'Out',
  'Nov',
  'Dez',
];

export function formatMonthKeyLabel(monthKey: string): string {
  const [y, m] = monthKey.split('-');
  const idx = Number(m) - 1;
  if (idx < 0 || idx > 11 || !y) return monthKey;
  return `${MONTH_SHORT_PT[idx]}/${y.slice(-2)}`;
}

export function computeSixMonthCashflow(
  charges: FinancialCharge[],
  expenses: FinancialExpense[],
  referenceDateIso: string
): MonthlyCashflowPoint[] {
  const ref = new Date(`${referenceDateIso}T00:00:00Z`);
  const months: string[] = [];
  for (let offset = -5; offset <= 0; offset++) {
    const d = new Date(Date.UTC(ref.getUTCFullYear(), ref.getUTCMonth() + offset, 1));
    months.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
  }

  return months.map((monthKey) => {
    const inflows = charges
      .filter((c) => {
        if (c.status === 'CANCELADO') return false;
        const dt = c.status === 'PAGO' && c.paidAt ? c.paidAt : c.dueDate;
        return dt.startsWith(monthKey);
      })
      .reduce((sum, c) => sum + c.grossAmount, 0);

    const outflows = expenses
      .filter((e) => {
        const dt = e.status === 'PAGO' && e.paidAt ? e.paidAt : e.dueDate;
        return dt.startsWith(monthKey);
      })
      .reduce((sum, e) => sum + e.amount, 0);

    return {
      monthKey,
      label: formatMonthKeyLabel(monthKey),
      inflows: roundCurrency(inflows),
      outflows: roundCurrency(outflows),
      net: roundCurrency(inflows - outflows),
    };
  });
}

export function computeEventProfitability(
  events: EventItem[],
  charges: FinancialCharge[],
  expenses: FinancialExpense[]
): EventProfitabilityRow[] {
  return events
    .filter((ev) => ev.status !== 'CANCELADO')
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((ev) => {
      const eventCharges = charges.filter(
        (c) => c.eventId === ev.id && c.status !== 'CANCELADO'
      );
      const linkedRevenue = eventCharges.reduce((sum, c) => sum + c.grossAmount, 0);
      const receivedRevenue = eventCharges
        .filter((c) => c.status === 'PAGO')
        .reduce((sum, c) => sum + c.grossAmount, 0);
      const platformFees = eventCharges.reduce((sum, c) => sum + c.platformFee, 0);

      // Use linked charges total if any exist; otherwise event's estimated contract value
      const revenue = roundCurrency(linkedRevenue > 0 ? linkedRevenue : ev.estimatedValue);

      const eventExpenses = expenses.filter((e) => e.eventId === ev.id);
      const costsByCategory: Partial<Record<ExpenseCategory, number>> = {};
      let directExpensesTotal = 0;

      for (const exp of eventExpenses) {
        directExpensesTotal += exp.amount;
        costsByCategory[exp.category] = roundCurrency(
          (costsByCategory[exp.category] || 0) + exp.amount
        );
      }

      const directCosts = roundCurrency(directExpensesTotal + platformFees);
      const netProfit = roundCurrency(revenue - directCosts);
      const marginPercent = revenue > 0 ? roundCurrency((netProfit / revenue) * 100) : 0;

      const health: EventProfitabilityRow['health'] =
        marginPercent < 20 ? 'CRITICA' : marginPercent >= 35 ? 'SAUDAVEL' : 'ATENCAO';

      return {
        eventId: ev.id,
        title: ev.title,
        date: ev.date,
        guests: ev.guests,
        revenue,
        receivedRevenue: roundCurrency(receivedRevenue),
        directCosts,
        netProfit,
        marginPercent,
        health,
        costsByCategory,
      };
    });
}

export function computeDreReport(
  charges: FinancialCharge[],
  expenses: FinancialExpense[],
  monthKey: string
): DreReport {
  const monthCharges = charges.filter((c) => {
    if (c.status === 'CANCELADO') return false;
    const dt = c.status === 'PAGO' && c.paidAt ? c.paidAt : c.dueDate;
    return dt.startsWith(monthKey);
  });

  const monthExpenses = expenses.filter((e) => {
    const dt = e.status === 'PAGO' && e.paidAt ? e.paidAt : e.dueDate;
    return dt.startsWith(monthKey);
  });

  const grossRevenue = roundCurrency(monthCharges.reduce((sum, c) => sum + c.grossAmount, 0));
  const platformFees = roundCurrency(monthCharges.reduce((sum, c) => sum + c.platformFee, 0));
  const taxes = roundCurrency(
    monthExpenses.filter((e) => e.category === 'IMPOSTOS').reduce((sum, e) => sum + e.amount, 0)
  );
  const taxesAndPlatformFees = roundCurrency(platformFees + taxes);
  const netRevenue = roundCurrency(grossRevenue - taxesAndPlatformFees);

  const directEventCosts = roundCurrency(
    monthExpenses
      .filter((e) => e.type === 'VARIAVEL_EVENTO' && e.category !== 'IMPOSTOS')
      .reduce((sum, e) => sum + e.amount, 0)
  );

  const contributionMargin = roundCurrency(netRevenue - directEventCosts);
  const contributionMarginPercent =
    grossRevenue > 0 ? roundCurrency((contributionMargin / grossRevenue) * 100) : 0;

  const fixedExpenses = roundCurrency(
    monthExpenses
      .filter((e) => e.type === 'FIXA_EMPRESA' && e.category !== 'IMPOSTOS')
      .reduce((sum, e) => sum + e.amount, 0)
  );

  const operatingProfit = roundCurrency(contributionMargin - fixedExpenses);
  const operatingMarginPercent =
    grossRevenue > 0 ? roundCurrency((operatingProfit / grossRevenue) * 100) : 0;

  return {
    monthKey,
    monthLabel: formatMonthKeyLabel(monthKey),
    grossRevenue,
    taxesAndPlatformFees,
    netRevenue,
    directEventCosts,
    contributionMargin,
    contributionMarginPercent,
    fixedExpenses,
    operatingProfit,
    operatingMarginPercent,
  };
}

function sanitizeCsvCell(value: string): string {
  const trimmed = value.replace(/"/g, '""');
  // Prevent CSV formula injection in Excel/Sheets
  const neutralized = /^[=+\-@\t\r]/.test(trimmed) ? `'${trimmed}` : trimmed;
  return `"${neutralized}"`;
}

export function formatDreCsv(dre: DreReport, companyName: string): string {
  const rows: [string, string, string][] = [
    ['Linha DRE', 'Valor (R$)', '% sobre Receita Bruta'],
    ['Receita Bruta', dre.grossRevenue.toFixed(2).replace('.', ','), '100,0%'],
    [
      '(-) Taxas de Intermediação & Impostos',
      (-dre.taxesAndPlatformFees).toFixed(2).replace('.', ','),
      dre.grossRevenue > 0
        ? `${((dre.taxesAndPlatformFees / dre.grossRevenue) * 100).toFixed(1).replace('.', ',')}%`
        : '0,0%',
    ],
    [
      '(=) Receita Líquida',
      dre.netRevenue.toFixed(2).replace('.', ','),
      dre.grossRevenue > 0
        ? `${((dre.netRevenue / dre.grossRevenue) * 100).toFixed(1).replace('.', ',')}%`
        : '0,0%',
    ],
    [
      '(-) Custos Diretos dos Eventos',
      (-dre.directEventCosts).toFixed(2).replace('.', ','),
      dre.grossRevenue > 0
        ? `${((dre.directEventCosts / dre.grossRevenue) * 100).toFixed(1).replace('.', ',')}%`
        : '0,0%',
    ],
    [
      '(=) Margem de Contribuição',
      dre.contributionMargin.toFixed(2).replace('.', ','),
      `${dre.contributionMarginPercent.toFixed(1).replace('.', ',')}%`,
    ],
    [
      '(-) Despesas Fixas da Operação',
      (-dre.fixedExpenses).toFixed(2).replace('.', ','),
      dre.grossRevenue > 0
        ? `${((dre.fixedExpenses / dre.grossRevenue) * 100).toFixed(1).replace('.', ',')}%`
        : '0,0%',
    ],
    [
      '(=) Lucro Operacional',
      dre.operatingProfit.toFixed(2).replace('.', ','),
      `${dre.operatingMarginPercent.toFixed(1).replace('.', ',')}%`,
    ],
  ];

  const headerMeta = [
    [
      sanitizeCsvCell('DRE Gerencial Simplificada'),
      sanitizeCsvCell(companyName),
      sanitizeCsvCell(dre.monthLabel),
    ].join(';'),
  ];
  const body = rows.map((row) => row.map(sanitizeCsvCell).join(';'));
  return '\uFEFF' + [...headerMeta, ...body].join('\n');
}

export function buildWhatsAppChargeUrl(
  charge: Pick<
    FinancialCharge,
    'clientName' | 'clientWhatsapp' | 'description' | 'grossAmount' | 'dueDate' | 'paymentLink' | 'method'
  >,
  companyDisplayName: string
): string {
  const digits = onlyDigits(charge.clientWhatsapp || '');
  const phoneWithDdi = digits
    ? digits.startsWith('55') && digits.length >= 12
      ? digits
      : `55${digits}`
    : '';
  const message = [
    `Olá, ${charge.clientName}!`,
    `Segue os detalhes da sua cobrança referente a *${charge.description}* (${companyDisplayName}):`,
    `• Valor: ${formatCurrencyBRL(charge.grossAmount)}`,
    `• Vencimento: ${formatDateBR(charge.dueDate)}`,
    `• Forma de pagamento: ${PAYMENT_METHOD_LABELS[charge.method]}`,
    `• Link da fatura / pagamento: ${charge.paymentLink}`,
    `Qualquer dúvida, estamos à disposição!`,
  ].join('\n');

  const base = phoneWithDdi ? `https://wa.me/${phoneWithDdi}` : 'https://wa.me/';
  return `${base}?text=${encodeURIComponent(message)}`;
}

export const ANTICIPATION_MONTHLY_RATE_PERCENT = 2.49;
export const ANTICIPATION_PLATFORM_SPREAD_PERCENT = 0.85;

function diffDaysIso(fromIso: string, toIso: string): number {
  const from = new Date(`${fromIso}T00:00:00Z`).getTime();
  const to = new Date(`${toIso}T00:00:00Z`).getTime();
  if (!Number.isFinite(from) || !Number.isFinite(to)) return 30;
  return Math.max(7, Math.round((to - from) / (1000 * 60 * 60 * 24)));
}

/**
 * Simula a antecipação de recebíveis de parcelas futuras pendentes.
 * Calcula taxa pró-rata pelo prazo até o vencimento + spread da plataforma.
 */
export function calculateAnticipationSimulation(
  selectedCharges: FinancialCharge[],
  referenceDateIso: string
): AnticipationSimulation {
  if (selectedCharges.length === 0) {
    return {
      selectedCount: 0,
      grossTotal: 0,
      averageDaysToMaturity: 0,
      monthlyRatePercent: ANTICIPATION_MONTHLY_RATE_PERCENT,
      platformSpreadPercent: ANTICIPATION_PLATFORM_SPREAD_PERCENT,
      advanceFeeAmount: 0,
      platformSpreadAmount: 0,
      totalFeeAmount: 0,
      effectiveFeePercent: 0,
      netDepositAmount: 0,
    };
  }

  let grossTotal = 0;
  let advanceFeeAmount = 0;
  let platformSpreadAmount = 0;
  let totalDays = 0;

  for (const chg of selectedCharges) {
    const gross = Math.max(0, roundCurrency(chg.grossAmount));
    const days = diffDaysIso(referenceDateIso, chg.dueDate);
    const monthsFactor = Math.max(0.5, days / 30);

    const chgAdvanceFee = roundCurrency(
      gross * ((ANTICIPATION_MONTHLY_RATE_PERCENT / 100) * monthsFactor)
    );
    const chgSpread = roundCurrency(gross * (ANTICIPATION_PLATFORM_SPREAD_PERCENT / 100));

    grossTotal = roundCurrency(grossTotal + gross);
    advanceFeeAmount = roundCurrency(advanceFeeAmount + chgAdvanceFee);
    platformSpreadAmount = roundCurrency(platformSpreadAmount + chgSpread);
    totalDays += days;
  }

  const totalFeeAmount = roundCurrency(advanceFeeAmount + platformSpreadAmount);
  const netDepositAmount = roundCurrency(Math.max(0, grossTotal - totalFeeAmount));
  const effectiveFeePercent =
    grossTotal > 0 ? Math.round((totalFeeAmount / grossTotal) * 10000) / 100 : 0;

  return {
    selectedCount: selectedCharges.length,
    grossTotal,
    averageDaysToMaturity: Math.round(totalDays / selectedCharges.length),
    monthlyRatePercent: ANTICIPATION_MONTHLY_RATE_PERCENT,
    platformSpreadPercent: ANTICIPATION_PLATFORM_SPREAD_PERCENT,
    advanceFeeAmount,
    platformSpreadAmount,
    totalFeeAmount,
    effectiveFeePercent,
    netDepositAmount,
  };
}
