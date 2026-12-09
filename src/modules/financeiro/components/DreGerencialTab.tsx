import { useMemo, useState } from 'react';
import { Download, FileText } from 'lucide-react';
import { DreMonthlyPdfTemplate, PdfReportModal } from '../../../components/pdf';
import { BRAND_CONFIG } from '../../../config/brand';
import { useToast } from '../../../contexts/ToastContext';
import { useWorkspace } from '../../../contexts/WorkspaceContext';
import { formatCurrencyBRL } from '../../../utils/formatters';
import {
  computeDreReport,
  formatDreCsv,
  formatMonthKeyLabel,
} from '../financeCalculations';
import type { FinancialCharge, FinancialExpense } from '../types';

interface DreGerencialTabProps {
  companyName: string;
  charges: FinancialCharge[];
  expenses: FinancialExpense[];
}

const AVAILABLE_MONTHS = [
  '2026-12',
  '2026-11',
  '2026-10',
  '2026-09',
  '2026-08',
  '2026-07',
];

export function DreGerencialTab({
  companyName,
  charges,
  expenses,
}: DreGerencialTabProps) {
  const { showToast } = useToast();
  const { activeCompany } = useWorkspace();
  const [selectedMonth, setSelectedMonth] = useState('2026-12');
  const [pdfOpen, setPdfOpen] = useState(false);

  const dre = useMemo(
    () => computeDreReport(charges, expenses, selectedMonth),
    [charges, expenses, selectedMonth]
  );

  const pct = (value: number) => {
    if (dre.grossRevenue <= 0) return '0,0%';
    return `${((value / dre.grossRevenue) * 100).toFixed(1).replace('.', ',')}%`;
  };

  const handleExportCsv = () => {
    const csvContent = formatDreCsv(dre, companyName);
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const safeSlug = companyName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');
    link.href = url;
    link.setAttribute('download', `dre-${safeSlug || 'buffet'}-${dre.monthKey}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    showToast('DRE exportada em CSV', {
      description: `Arquivo dre-${safeSlug || 'buffet'}-${dre.monthKey}.csv pronto para Excel.`,
      variant: 'success',
    });
  };

  const lines = [
    {
      code: '(+)',
      label: 'Receita Bruta',
      detail: 'Soma de cobranças ativas do mês selecionado',
      value: dre.grossRevenue,
      percent: '100,0%',
      emphasis: 'primary' as const,
    },
    {
      code: '(-)',
      label: 'Taxas / Impostos',
      detail: `Split ${BRAND_CONFIG.payName} + impostos lançados (DAS/NF)`,
      value: -dre.taxesAndPlatformFees,
      percent: pct(dre.taxesAndPlatformFees),
      emphasis: 'deduction' as const,
    },
    {
      code: '(=)',
      label: 'Receita Líquida',
      detail: 'Receita disponível após tributos e taxas de pagamento',
      value: dre.netRevenue,
      percent: pct(dre.netRevenue),
      emphasis: 'subtotal' as const,
    },
    {
      code: '(-)',
      label: 'Custos Diretos dos Eventos',
      detail: 'Insumos, bebidas, equipe/freelancers, decoração e transporte',
      value: -dre.directEventCosts,
      percent: pct(dre.directEventCosts),
      emphasis: 'deduction' as const,
    },
    {
      code: '(=)',
      label: 'Margem de Contribuição',
      detail: 'Quanto sobra dos eventos para pagar a estrutura fixa e gerar lucro',
      value: dre.contributionMargin,
      percent: `${dre.contributionMarginPercent.toFixed(1).replace('.', ',')}%`,
      emphasis: 'subtotal' as const,
    },
    {
      code: '(-)',
      label: 'Despesas Fixas',
      detail: 'Aluguel, energia, contabilidade e estrutura administrativa',
      value: -dre.fixedExpenses,
      percent: pct(dre.fixedExpenses),
      emphasis: 'deduction' as const,
    },
    {
      code: '(=)',
      label: 'Lucro Operacional',
      detail: `Resultado líquido da operação pronto para análise na Mentoria ${BRAND_CONFIG.name}`,
      value: dre.operatingProfit,
      percent: `${dre.operatingMarginPercent.toFixed(1).replace('.', ',')}%`,
      emphasis: 'final' as const,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Top Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            DRE Gerencial Simplificada · {dre.monthLabel}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Demonstrativo consolidado de {companyName} no padrão executivo {BRAND_CONFIG.name}.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            aria-label="Selecionar mês de referência da DRE"
            className="h-10 px-3 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-800"
          >
            {AVAILABLE_MONTHS.map((m) => (
              <option key={m} value={m}>
                Competência: {formatMonthKeyLabel(m)}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setPdfOpen(true)}
            className="h-10 px-4 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap"
          >
            <FileText className="w-3.5 h-3.5" aria-hidden="true" />
            Exportar PDF
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            className="h-10 px-4 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
            Exportar CSV
          </button>
        </div>
      </div>

      {/* Executive DRE Table */}
      <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-medium text-slate-500">
                <th className="py-3.5 px-6">Estrutura do Resultado</th>
                <th className="py-3.5 px-4 text-right">Valor (R$)</th>
                <th className="py-3.5 px-6 text-right">AV (%)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {lines.map((line) => {
                const isFinal = line.emphasis === 'final';
                const isSubtotal = line.emphasis === 'subtotal';
                const isDeduction = line.emphasis === 'deduction';

                return (
                  <tr
                    key={line.label}
                    className={
                      isFinal
                        ? 'bg-zinc-950 text-white'
                        : isSubtotal
                          ? 'bg-slate-50/90'
                          : 'bg-white'
                    }
                  >
                    <td className="py-4 px-6">
                      <div className="flex items-baseline gap-2.5">
                        <span
                          className={`font-mono text-xs font-semibold ${
                            isFinal
                              ? 'text-amber-400'
                              : isDeduction
                                ? 'text-red-500'
                                : 'text-slate-500'
                          }`}
                        >
                          {line.code}
                        </span>
                        <div>
                          <p
                            className={`text-sm ${
                              isFinal
                                ? 'font-semibold text-white'
                                : isSubtotal || line.emphasis === 'primary'
                                  ? 'font-semibold text-slate-900'
                                  : 'font-medium text-slate-700'
                            }`}
                          >
                            {line.label}
                          </p>
                          <p
                            className={`text-xs mt-0.5 ${
                              isFinal ? 'text-zinc-400' : 'text-slate-500'
                            }`}
                          >
                            {line.detail}
                          </p>
                        </div>
                      </div>
                    </td>

                    <td
                      className={`py-4 px-4 text-right font-mono tabular-nums whitespace-nowrap ${
                        isFinal
                          ? line.value >= 0
                            ? 'text-base font-semibold text-emerald-400'
                            : 'text-base font-semibold text-red-400'
                          : isDeduction
                            ? 'text-sm font-medium text-red-600'
                            : 'text-sm font-semibold text-slate-900'
                      }`}
                    >
                      {formatCurrencyBRL(line.value)}
                    </td>

                    <td
                      className={`py-4 px-6 text-right font-mono tabular-nums text-xs whitespace-nowrap ${
                        isFinal
                          ? 'font-semibold text-amber-400'
                          : 'font-medium text-slate-600'
                      }`}
                    >
                      {line.percent}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <PdfReportModal
        open={pdfOpen}
        onClose={() => setPdfOpen(false)}
        title={`DRE Gerencial & Resumo Financeiro — ${dre.monthLabel}`}
        subtitle={`Demonstrativo mensal de resultados e inadimplência (${BRAND_CONFIG.name})`}
        documentCategory="Relatório Financeiro Mensal"
        referencePrefix="DRE"
        fileName={`DRE-${companyName}-${dre.monthKey}`}
        company={activeCompany}
      >
        <DreMonthlyPdfTemplate dre={dre} charges={charges} expenses={expenses} />
      </PdfReportModal>
    </div>
  );
}
