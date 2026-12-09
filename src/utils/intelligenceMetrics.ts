import type { EventItem } from '../types';
import type { FinancialCharge, FinancialExpense } from '../modules/financeiro/types';
import { computeEventProfitability, roundCurrency } from '../modules/financeiro/financeCalculations';
import type { IngredientItem, RecipeMenu } from '../modules/operacional/types';
import {
  calculateRecipeCmv,
  calculateSuggestedSalePrice,
} from '../modules/operacional/operacionalEngine';
import type { CrmLead } from '../modules/comercial/types';
import { computeFunnelMetrics } from '../modules/comercial/comercialEngine';

export type MarginGuardStatus = 'CRITICA' | 'ATENCAO' | 'SAUDAVEL';

export interface ProposalMarginGuardResult {
  proposedPerGuest: number;
  estimatedCmvPerGuest: number;
  historicalIndirectCostPerGuest: number;
  estimatedTotalCostPerGuest: number;
  estimatedMarginPercent: number;
  estimatedNetProfit: number;
  status: MarginGuardStatus;
  headline: string;
  guidance: string;
  referenceSource: string;
}

/**
 * Guardião de Margem:
 * Cruza o preço por convidado da proposta com o CMV das fichas técnicas
 * e o custo médio real por convidado dos eventos anteriores da empresa ativa.
 */
export function calculateProposalMarginGuard(params: {
  perGuestValue: number;
  guests: number;
  totalValue: number;
  recipes: RecipeMenu[];
  ingredients: IngredientItem[];
  historicalEvents: EventItem[];
  historicalExpenses: FinancialExpense[];
}): ProposalMarginGuardResult {
  const safeGuests = Math.max(1, params.guests);
  const safePerGuest = Math.max(0, roundCurrency(params.perGuestValue));
  const safeTotal = Math.max(0, roundCurrency(params.totalValue));

  // 1. CMV médio das fichas técnicas cadastradas
  const recipeCmvs = params.recipes
    .map((r) => calculateRecipeCmv(r, params.ingredients).cmvPerGuest)
    .filter((v) => v > 0);
  const averageRecipeCmv =
    recipeCmvs.length > 0
      ? roundCurrency(recipeCmvs.reduce((s, v) => s + v, 0) / recipeCmvs.length)
      : 0;

  // 2. Custo real médio por convidado de eventos anteriores
  const eventCostsPerGuest: number[] = [];
  for (const ev of params.historicalEvents) {
    if (ev.guests <= 0) continue;
    const directCosts = params.historicalExpenses
      .filter((exp) => exp.type === 'VARIAVEL_EVENTO' && exp.eventId === ev.id)
      .reduce((sum, exp) => sum + exp.amount, 0);
    if (directCosts > 0) {
      eventCostsPerGuest.push(directCosts / ev.guests);
    }
  }
  const averageHistoricalCostPerGuest =
    eventCostsPerGuest.length > 0
      ? roundCurrency(
          eventCostsPerGuest.reduce((s, v) => s + v, 0) / eventCostsPerGuest.length
        )
      : 0;

  // 3. Composição do custo estimado por convidado (sempre usando dados reais disponíveis)
  let estimatedCmvPerGuest = averageRecipeCmv;
  let historicalIndirectCostPerGuest = 0;
  let referenceSource = 'Estimativa padrão do setor';

  if (averageRecipeCmv > 0 && averageHistoricalCostPerGuest > 0) {
    // Equipe + logística + estrutura operacional além do CMV de alimentos/bebidas
    const operationalDelta = Math.max(
      roundCurrency(averageHistoricalCostPerGuest - averageRecipeCmv),
      roundCurrency(averageRecipeCmv * 0.45)
    );
    historicalIndirectCostPerGuest = operationalDelta;
    referenceSource = `CMV de ${recipeCmvs.length} ficha(s) + custo real de ${eventCostsPerGuest.length} evento(s)`;
  } else if (averageHistoricalCostPerGuest > 0) {
    estimatedCmvPerGuest = roundCurrency(averageHistoricalCostPerGuest * 0.55);
    historicalIndirectCostPerGuest = roundCurrency(averageHistoricalCostPerGuest * 0.45);
    referenceSource = `Histórico real de ${eventCostsPerGuest.length} evento(s) anteriores`;
  } else if (averageRecipeCmv > 0) {
    historicalIndirectCostPerGuest = roundCurrency(averageRecipeCmv * 0.5);
    referenceSource = `CMV de ${recipeCmvs.length} ficha(s) técnica(s) + 50% equipe/operação`;
  } else {
    // Fallback conservador caso empresa recém-criada ainda não tenha fichas nem histórico
    estimatedCmvPerGuest = roundCurrency(safePerGuest * 0.32);
    historicalIndirectCostPerGuest = roundCurrency(safePerGuest * 0.33);
  }

  const estimatedTotalCostPerGuest = roundCurrency(
    estimatedCmvPerGuest + historicalIndirectCostPerGuest
  );
  const estimatedTotalCost = roundCurrency(estimatedTotalCostPerGuest * safeGuests);
  const estimatedNetProfit = roundCurrency(safeTotal - estimatedTotalCost);
  const estimatedMarginPercent =
    safePerGuest > 0
      ? Math.round(((safePerGuest - estimatedTotalCostPerGuest) / safePerGuest) * 1000) / 10
      : 0;

  let status: MarginGuardStatus = 'SAUDAVEL';
  let headline = 'Margem saudável acima da meta';
  let guidance =
    'Precificação protegida contra variações de insumos e horas extras da equipe.';

  if (estimatedMarginPercent < 20) {
    status = 'CRITICA';
    headline = 'Atenção: margem abaixo do seguro para buffets';
    guidance =
      'Revise o valor por convidado ou ajuste itens opcionais antes de enviar para evitar prejuízo operacional.';
  } else if (estimatedMarginPercent <= 30) {
    status = 'ATENCAO';
    headline = 'Margem em zona de atenção (20% a 30%)';
    guidance =
      'Viável, mas sensível a aumentos de insumos ou descontos adicionais durante a negociação.';
  }

  return {
    proposedPerGuest: safePerGuest,
    estimatedCmvPerGuest,
    historicalIndirectCostPerGuest,
    estimatedTotalCostPerGuest,
    estimatedMarginPercent,
    estimatedNetProfit,
    status,
    headline,
    guidance,
    referenceSource,
  };
}

export interface BenchmarkMetricItem {
  id: 'margem' | 'cmv' | 'conversao';
  label: string;
  companyValue: number;
  top20Value: number;
  unit: '%';
  /** When true, lower is better (e.g. CMV). */
  lowerIsBetter?: boolean;
  /** 0-100 visual score representing position relative to Top 20%. */
  positionPercent: number;
  statusLabel: string;
  tone: 'success' | 'warning' | 'danger';
}

export interface SectorBenchmarkSummary {
  metrics: BenchmarkMetricItem[];
  overallHeadline: string;
}

export const PLATFORM_TOP20_BENCHMARK = {
  averageMarginPercent: 38.0,
  averageCmvPercent: 24.0,
  conversionRatePercent: 32.0,
} as const;

/**
 * Benchmark Anônimo do Setor:
 * Compara Margem Média, CMV Médio e Taxa de Conversão da empresa ativa
 * contra o percentil Top 20% anônimo da plataforma.
 */
export function computeSectorBenchmark(params: {
  events: EventItem[];
  charges: FinancialCharge[];
  expenses: FinancialExpense[];
  recipes: RecipeMenu[];
  ingredients: IngredientItem[];
  leads: CrmLead[];
}): SectorBenchmarkSummary {
  // 1. Margem Média real dos eventos
  const profitability = computeEventProfitability(
    params.events,
    params.charges,
    params.expenses
  );
  const validRows = profitability.filter((row) => row.revenue > 0);
  const companyMargin =
    validRows.length > 0
      ? Math.round(
          (validRows.reduce((s, r) => s + r.marginPercent, 0) / validRows.length) * 10
        ) / 10
      : 0;

  // 2. CMV Médio (% sobre preço de venda médio por convidado)
  const recipeStats = params.recipes
    .map((r) => {
      const { cmvPerGuest } = calculateRecipeCmv(r, params.ingredients);
      const { suggestedPricePerGuest } = calculateSuggestedSalePrice(
        cmvPerGuest,
        r.targetMarginPercent
      );
      return { cmvPerGuest, suggestedPricePerGuest };
    })
    .filter((s) => s.cmvPerGuest > 0);
  const avgCmvPerGuest =
    recipeStats.length > 0
      ? recipeStats.reduce((s, r) => s + r.cmvPerGuest, 0) / recipeStats.length
      : 0;

  const eventsWithPerGuest = params.events.filter(
    (ev) => ev.guests > 0 && ev.estimatedValue > 0
  );
  const avgTicketPerGuest =
    eventsWithPerGuest.length > 0
      ? eventsWithPerGuest.reduce((s, ev) => s + ev.estimatedValue / ev.guests, 0) /
        eventsWithPerGuest.length
      : recipeStats.length > 0
        ? recipeStats.reduce((s, r) => s + r.suggestedPricePerGuest, 0) / recipeStats.length
        : 0;

  const companyCmvPercent =
    avgCmvPerGuest > 0 && avgTicketPerGuest > 0
      ? Math.min(95, Math.round((avgCmvPerGuest / avgTicketPerGuest) * 1000) / 10)
      : 0;

  // 3. Taxa de Conversão CRM
  const funnel = computeFunnelMetrics(params.leads);
  const companyConversion = funnel.conversionRatePercent;

  const marginRatio = Math.max(
    0,
    Math.min(100, Math.round((companyMargin / PLATFORM_TOP20_BENCHMARK.averageMarginPercent) * 100))
  );
  const cmvPosition =
    companyCmvPercent <= 0
      ? 0
      : Math.max(
          10,
          Math.min(
            100,
            Math.round(
              (PLATFORM_TOP20_BENCHMARK.averageCmvPercent / companyCmvPercent) * 100
            )
          )
        );
  const conversionRatio = Math.max(
    0,
    Math.min(
      100,
      Math.round((companyConversion / PLATFORM_TOP20_BENCHMARK.conversionRatePercent) * 100)
    )
  );

  const metrics: BenchmarkMetricItem[] = [
    {
      id: 'margem',
      label: 'Margem Média',
      companyValue: companyMargin,
      top20Value: PLATFORM_TOP20_BENCHMARK.averageMarginPercent,
      unit: '%',
      positionPercent: marginRatio,
      statusLabel:
        companyMargin >= PLATFORM_TOP20_BENCHMARK.averageMarginPercent
          ? 'No Top 20%'
          : companyMargin >= 25
            ? 'Acima da média'
            : 'Espaço para ganho',
      tone:
        companyMargin >= PLATFORM_TOP20_BENCHMARK.averageMarginPercent
          ? 'success'
          : companyMargin >= 25
            ? 'warning'
            : 'danger',
    },
    {
      id: 'cmv',
      label: 'CMV Médio',
      companyValue: companyCmvPercent,
      top20Value: PLATFORM_TOP20_BENCHMARK.averageCmvPercent,
      unit: '%',
      lowerIsBetter: true,
      positionPercent: cmvPosition,
      statusLabel:
        companyCmvPercent === 0
          ? 'Sem fichas ativas'
          : companyCmvPercent <= PLATFORM_TOP20_BENCHMARK.averageCmvPercent
            ? 'Eficiência Top 20%'
            : companyCmvPercent <= 32
              ? 'Dentro da faixa'
              : 'Acima da meta',
      tone:
        companyCmvPercent === 0
          ? 'warning'
          : companyCmvPercent <= PLATFORM_TOP20_BENCHMARK.averageCmvPercent
            ? 'success'
            : companyCmvPercent <= 32
              ? 'warning'
              : 'danger',
    },
    {
      id: 'conversao',
      label: 'Taxa de Conversão',
      companyValue: companyConversion,
      top20Value: PLATFORM_TOP20_BENCHMARK.conversionRatePercent,
      unit: '%',
      positionPercent: conversionRatio,
      statusLabel:
        companyConversion >= PLATFORM_TOP20_BENCHMARK.conversionRatePercent
          ? 'No Top 20%'
          : companyConversion >= 20
            ? 'Ritmo competitivo'
            : 'Acelerar follow-up',
      tone:
        companyConversion >= PLATFORM_TOP20_BENCHMARK.conversionRatePercent
          ? 'success'
          : companyConversion >= 20
            ? 'warning'
            : 'danger',
    },
  ];

  const topCount = metrics.filter((m) => m.tone === 'success').length;
  const overallHeadline =
    topCount >= 2
      ? 'Sua operação já performa no patamar Top 20% dos buffets da rede.'
      : topCount === 1
        ? '1 indicador já está no Top 20%; foque nos ajustes de margem e conversão.'
        : 'Use fichas técnicas e follow-up comercial para aproximar sua operação do Top 20%.';

  return { metrics, overallHeadline };
}
