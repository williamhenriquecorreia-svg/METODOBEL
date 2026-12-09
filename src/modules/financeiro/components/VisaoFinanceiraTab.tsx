import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  CircleDollarSign,
  Clock,
  Receipt,
  Scale,
} from 'lucide-react';
import { BRAND_CONFIG } from '../../../config/brand';
import { formatCurrencyBRL } from '../../../utils/formatters';
import {
  computeFinancialKpis,
  computeSixMonthCashflow,
  getPeriodBounds,
} from '../financeCalculations';
import type { FinancialCharge, FinancialExpense, PeriodFilter } from '../types';

interface VisaoFinanceiraTabProps {
  charges: FinancialCharge[];
  expenses: FinancialExpense[];
  referenceDateIso: string;
  onOpenNewCharge: () => void;
  onGoToTab: (tab: 'cobrancas' | 'contas-pagar' | 'lucro-evento' | 'dre') => void;
}

const PERIOD_OPTIONS: { id: PeriodFilter; label: string }[] = [
  { id: 'CURRENT_MONTH', label: 'Mês atual' },
  { id: 'LAST_30D', label: '30 dias' },
  { id: 'LAST_90D', label: '90 dias' },
  { id: 'CUSTOM', label: 'Personalizado' },
];

export function VisaoFinanceiraTab({
  charges,
  expenses,
  referenceDateIso,
  onOpenNewCharge,
  onGoToTab,
}: VisaoFinanceiraTabProps) {
  const [period, setPeriod] = useState<PeriodFilter>('CURRENT_MONTH');
  const [customStart, setCustomStart] = useState('2026-11-01');
  const [customEnd, setCustomEnd] = useState('2026-12-31');
  const [hoveredMonthKey, setHoveredMonthKey] = useState<string | null>(null);

  const bounds = useMemo(
    () => getPeriodBounds(period, referenceDateIso, customStart, customEnd),
    [period, referenceDateIso, customStart, customEnd]
  );

  const kpis = useMemo(
    () => computeFinancialKpis(charges, expenses, bounds.start, bounds.end),
    [charges, expenses, bounds.start, bounds.end]
  );

  const sixMonthData = useMemo(
    () => computeSixMonthCashflow(charges, expenses, referenceDateIso),
    [charges, expenses, referenceDateIso]
  );

  const maxChartValue = useMemo(() => {
    const rawMax = sixMonthData.reduce(
      (max, pt) => Math.max(max, pt.inflows, pt.outflows),
      1000
    );
    return Math.ceil(rawMax / 10000) * 10000;
  }, [sixMonthData]);

  const activePoint = useMemo(() => {
    if (!sixMonthData.length) return null;
    return (
      sixMonthData.find((p) => p.monthKey === hoveredMonthKey) ||
      sixMonthData[sixMonthData.length - 1]
    );
  }, [sixMonthData, hoveredMonthKey]);

  // SVG chart coordinates (responsive viewBox)
  const svgWidth = 760;
  const svgHeight = 250;
  const padLeft = 64;
  const padRight = 24;
  const padTop = 20;
  const padBottom = 34;
  const chartW = svgWidth - padLeft - padRight;
  const chartH = svgHeight - padTop - padBottom;

  const yPos = (val: number) =>
    padTop + chartH - (Math.max(0, val) / Math.max(1, maxChartValue)) * chartH;

  const netLinePoints = sixMonthData
    .map((pt, idx) => {
      const slotW = chartW / Math.max(1, sixMonthData.length);
      const cx = padLeft + slotW * idx + slotW / 2;
      const cy = yPos(Math.max(0, pt.net));
      return `${cx},${cy}`;
    })
    .join(' ');

  return (
    <div className="space-y-6">
      {/* Period Filter Strip */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div
          className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-xl self-start"
          role="group"
          aria-label="Filtrar visão financeira por período"
        >
          {PERIOD_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setPeriod(opt.id)}
              aria-pressed={period === opt.id}
              className={`min-h-[36px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                period === opt.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {period === 'CUSTOM' && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <label htmlFor="fin-start-date" className="text-slate-500 font-medium">
              De
            </label>
            <input
              id="fin-start-date"
              type="date"
              value={customStart}
              onChange={(e) => setCustomStart(e.target.value)}
              className="h-9 px-2.5 rounded-lg border border-slate-200 bg-white font-mono text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500/30"
            />
            <label htmlFor="fin-end-date" className="text-slate-500 font-medium">
              até
            </label>
            <input
              id="fin-end-date"
              type="date"
              value={customEnd}
              onChange={(e) => setCustomEnd(e.target.value)}
              className="h-9 px-2.5 rounded-lg border border-slate-200 bg-white font-mono text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500/30"
            />
          </div>
        )}
      </div>

      {/* 5 Executive KPI Cards */}
      <section
        aria-label="Indicadores financeiros do período"
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4"
      >
        <div className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">Faturamento Recebido</span>
            <CircleDollarSign className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
          </div>
          <div className="mt-3">
            <p className="font-mono tabular-nums text-xl font-semibold text-emerald-700">
              {formatCurrencyBRL(kpis.receivedRevenue)}
            </p>
            <p className="text-[11px] text-slate-500 mt-1">
              {BRAND_CONFIG.payName}: {formatCurrencyBRL(kpis.totalPlatformFees)}
            </p>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">A Receber</span>
            <Clock className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />
          </div>
          <div className="mt-3">
            <p className="font-mono tabular-nums text-xl font-semibold text-slate-900">
              {formatCurrencyBRL(kpis.pendingReceivables)}
            </p>
            <button
              type="button"
              onClick={() => onGoToTab('cobrancas')}
              className="text-[11px] font-medium text-amber-700 hover:text-amber-800 mt-1 inline-flex items-center gap-0.5"
            >
              Ver cobranças
              <ArrowUpRight className="w-3 h-3" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">Inadimplência (Vencidos)</span>
            <AlertTriangle
              className={`w-4 h-4 shrink-0 ${kpis.overdueCount > 0 ? 'text-red-600' : 'text-slate-400'}`}
              aria-hidden="true"
            />
          </div>
          <div className="mt-3">
            <p
              className={`font-mono tabular-nums text-xl font-semibold ${
                kpis.overdueCount > 0 ? 'text-red-600' : 'text-slate-900'
              }`}
            >
              {formatCurrencyBRL(kpis.overdueAmount)}
            </p>
            <p className="text-[11px] text-slate-500 mt-1">
              {kpis.overdueCount === 0
                ? 'Sem faturas vencidas'
                : `${kpis.overdueCount} ${kpis.overdueCount === 1 ? 'cobrança vencida' : 'cobranças vencidas'}`}
            </p>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">Contas a Pagar</span>
            <Receipt className="w-4 h-4 text-slate-500 shrink-0" aria-hidden="true" />
          </div>
          <div className="mt-3">
            <p className="font-mono tabular-nums text-xl font-semibold text-slate-900">
              {formatCurrencyBRL(kpis.accountsPayable)}
            </p>
            <button
              type="button"
              onClick={() => onGoToTab('contas-pagar')}
              className="text-[11px] font-medium text-slate-600 hover:text-slate-900 mt-1 inline-flex items-center gap-0.5"
            >
              Gerenciar saídas
              <ArrowDownRight className="w-3 h-3" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="bg-zinc-950 text-white border border-zinc-800 rounded-2xl p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-zinc-400">Saldo Líquido Previsto</span>
            <Scale className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
          </div>
          <div className="mt-3">
            <p
              className={`font-mono tabular-nums text-xl font-semibold ${
                kpis.projectedNetBalance >= 0 ? 'text-emerald-400' : 'text-red-400'
              }`}
            >
              {formatCurrencyBRL(kpis.projectedNetBalance)}
            </p>
            <p className="text-[11px] text-zinc-400 mt-1">Entradas (-) Taxas (-) Saídas</p>
          </div>
        </div>
      </section>

      {/* 6-Month Entradas vs. Saídas Chart */}
      <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Entradas vs. Saídas — Últimos 6 Meses
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Comparativo mensal consolidado de cobranças, custos de eventos e despesas fixas.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs">
            <span className="inline-flex items-center gap-1.5 text-slate-700 font-medium">
              <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600" aria-hidden="true" />
              Entradas
            </span>
            <span className="inline-flex items-center gap-1.5 text-slate-700 font-medium">
              <span className="w-2.5 h-2.5 rounded-xs bg-slate-800" aria-hidden="true" />
              Saídas
            </span>
            <span className="inline-flex items-center gap-1.5 text-slate-700 font-medium">
              <span className="w-2.5 h-0.5 bg-amber-500" aria-hidden="true" />
              Saldo Líquido
            </span>
          </div>
        </div>

        {/* Active Month Readout Bar */}
        {activePoint && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 px-4 py-3 rounded-xl bg-slate-50 border border-slate-200/80 text-xs">
            <div>
              <p className="text-slate-500">Mês selecionado</p>
              <p className="font-semibold text-slate-900 mt-0.5">{activePoint.label}</p>
            </div>
            <div>
              <p className="text-slate-500">Entradas</p>
              <p className="font-mono tabular-nums font-semibold text-emerald-700 mt-0.5">
                {formatCurrencyBRL(activePoint.inflows)}
              </p>
            </div>
            <div>
              <p className="text-slate-500">Saídas</p>
              <p className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                {formatCurrencyBRL(activePoint.outflows)}
              </p>
            </div>
            <div>
              <p className="text-slate-500">Resultado do Mês</p>
              <p
                className={`font-mono tabular-nums font-semibold mt-0.5 ${
                  activePoint.net >= 0 ? 'text-amber-700' : 'text-red-600'
                }`}
              >
                {formatCurrencyBRL(activePoint.net)}
              </p>
            </div>
          </div>
        )}

        {/* Responsive SVG Combo Chart */}
        <div className="w-full overflow-x-auto">
          <svg
            viewBox={`0 0 ${svgWidth} ${svgHeight}`}
            role="img"
            aria-label="Gráfico de barras e linhas comparando entradas e saídas nos últimos 6 meses"
            className="w-full min-w-[540px] h-auto select-none"
          >
            {/* Horizontal grid lines */}
            {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
              const value = Math.round(maxChartValue * ratio);
              const y = yPos(value);
              return (
                <g key={ratio}>
                  <line
                    x1={padLeft}
                    y1={y}
                    x2={svgWidth - padRight}
                    y2={y}
                    stroke="#e2e8f0"
                    strokeDasharray={ratio === 0 ? undefined : '3 3'}
                  />
                  <text
                    x={padLeft - 10}
                    y={y + 4}
                    textAnchor="end"
                    fontSize="10"
                    fill="#64748b"
                    className="font-mono"
                  >
                    {value >= 1000 ? `${Math.round(value / 1000)}k` : value}
                  </text>
                </g>
              );
            })}

            {/* Bars per month */}
            {sixMonthData.map((pt, idx) => {
              const slotW = chartW / Math.max(1, sixMonthData.length);
              const cx = padLeft + slotW * idx + slotW / 2;
              const barW = Math.min(26, slotW * 0.24);
              const gap = 5;
              const inY = yPos(pt.inflows);
              const inH = Math.max(2, padTop + chartH - inY);
              const outY = yPos(pt.outflows);
              const outH = Math.max(2, padTop + chartH - outY);
              const isSelected = activePoint?.monthKey === pt.monthKey;

              return (
                <g
                  key={pt.monthKey}
                  onMouseEnter={() => setHoveredMonthKey(pt.monthKey)}
                  onClick={() => setHoveredMonthKey(pt.monthKey)}
                  className="cursor-pointer"
                >
                  {isSelected && (
                    <rect
                      x={padLeft + slotW * idx + 6}
                      y={padTop - 4}
                      width={slotW - 12}
                      height={chartH + 8}
                      rx={8}
                      fill="#f8fafc"
                    />
                  )}
                  <rect
                    x={cx - barW - gap / 2}
                    y={inY}
                    width={barW}
                    height={inH}
                    rx={4}
                    fill="#059669"
                    opacity={isSelected ? 1 : 0.85}
                  />
                  <rect
                    x={cx + gap / 2}
                    y={outY}
                    width={barW}
                    height={outH}
                    rx={4}
                    fill="#1e293b"
                    opacity={isSelected ? 1 : 0.82}
                  />
                  <text
                    x={cx}
                    y={svgHeight - 10}
                    textAnchor="middle"
                    fontSize="11"
                    fontWeight={isSelected ? '600' : '500'}
                    fill={isSelected ? '#0f172a' : '#64748b'}
                  >
                    {pt.label}
                  </text>
                </g>
              );
            })}

            {/* Net Balance Trend Line */}
            {sixMonthData.length > 1 && (
              <polyline
                fill="none"
                stroke="#d97706"
                strokeWidth="2.5"
                strokeLinejoin="round"
                strokeLinecap="round"
                points={netLinePoints}
              />
            )}

            {sixMonthData.map((pt, idx) => {
              const slotW = chartW / Math.max(1, sixMonthData.length);
              const cx = padLeft + slotW * idx + slotW / 2;
              const cy = yPos(Math.max(0, pt.net));
              return (
                <circle
                  key={`dot-${pt.monthKey}`}
                  cx={cx}
                  cy={cy}
                  r={activePoint?.monthKey === pt.monthKey ? 5 : 3.5}
                  fill="#ffffff"
                  stroke="#d97706"
                  strokeWidth="2.2"
                />
              );
            })}
          </svg>
        </div>

        {/* Quick Next Actions Strip */}
        <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-slate-500">
            Passe o mouse ou toque em um mês para inspecionar entradas, saídas e resultado líquido.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onGoToTab('lucro-evento')}
              className="h-9 px-3.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 transition-colors"
            >
              Analisar Lucro por Evento
            </button>
            <button
              type="button"
              onClick={onOpenNewCharge}
              className="h-9 px-3.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold transition-colors"
            >
              Emitir Nova Cobrança
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
