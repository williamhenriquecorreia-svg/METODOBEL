import { BRAND_CONFIG } from '../../../config/brand';
import { PAYMENT_METHOD_LABELS } from '../../../modules/financeiro/financeCalculations';
import type { DreReport, FinancialCharge, FinancialExpense } from '../../../modules/financeiro/types';
import { formatCurrencyBRL, formatDateBR } from '../../../utils/formatters';

interface DreMonthlyPdfTemplateProps {
  dre: DreReport;
  charges: FinancialCharge[];
  expenses: FinancialExpense[];
}

export function DreMonthlyPdfTemplate({
  dre,
  charges,
  expenses,
}: DreMonthlyPdfTemplateProps) {
  const monthCharges = charges.filter(
    (c) => c.status !== 'CANCELADO' && c.dueDate.startsWith(dre.monthKey)
  );
  const monthExpenses = expenses.filter((e) => e.dueDate.startsWith(dre.monthKey));

  const totalEntriesPaid = monthCharges
    .filter((c) => c.status === 'PAGO')
    .reduce((sum, c) => sum + c.grossAmount, 0);
  const totalOutflows = monthExpenses.reduce((sum, e) => sum + e.amount, 0);
  const totalSplitAndTaxes = dre.taxesAndPlatformFees;

  const overdueCharges = charges
    .filter((c) => c.status === 'VENCIDO')
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const overdueInMonth = overdueCharges.filter((c) => c.dueDate.startsWith(dre.monthKey));
  const overdueList = overdueInMonth.length > 0 ? overdueInMonth : overdueCharges;
  const totalOverdueAmount = overdueList.reduce((sum, c) => sum + c.grossAmount, 0);

  const pct = (value: number) => {
    if (dre.grossRevenue <= 0) return '0,0%';
    return `${((value / dre.grossRevenue) * 100).toFixed(1).replace('.', ',')}%`;
  };

  const dreRows = [
    {
      code: '(+)',
      label: 'Receita Bruta do Período',
      detail: 'Cobranças ativas emitidas com vencimento na competência',
      value: dre.grossRevenue,
      av: '100,0%',
      strong: true,
    },
    {
      code: '(-)',
      label: `Taxas de Intermediação (${BRAND_CONFIG.shortName}) e Impostos`,
      detail: 'Split de pagamento + tributos lançados (DAS / Notas Fiscais)',
      value: -dre.taxesAndPlatformFees,
      av: pct(dre.taxesAndPlatformFees),
      strong: false,
    },
    {
      code: '(=)',
      label: 'Receita Líquida',
      detail: 'Receita efetivamente disponível após taxas e impostos',
      value: dre.netRevenue,
      av: pct(dre.netRevenue),
      strong: true,
    },
    {
      code: '(-)',
      label: 'Custos Diretos dos Eventos',
      detail: 'Insumos, bebidas, equipe/freelancers, decoração e logística',
      value: -dre.directEventCosts,
      av: pct(dre.directEventCosts),
      strong: false,
    },
    {
      code: '(=)',
      label: 'Margem de Contribuição',
      detail: 'Resultado gerado pelos eventos para cobrir a estrutura fixa',
      value: dre.contributionMargin,
      av: `${dre.contributionMarginPercent.toFixed(1).replace('.', ',')}%`,
      strong: true,
    },
    {
      code: '(-)',
      label: 'Despesas Fixas Administrativas',
      detail: 'Aluguel, energia, contabilidade, software e estrutura fixa',
      value: -dre.fixedExpenses,
      av: pct(dre.fixedExpenses),
      strong: false,
    },
    {
      code: '(=)',
      label: 'Lucro Operacional Líquido',
      detail: 'Resultado gerencial final da competência',
      value: dre.operatingProfit,
      av: `${dre.operatingMarginPercent.toFixed(1).replace('.', ',')}%`,
      strong: true,
      final: true,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Executive Period Summary */}
      <section className="grid grid-cols-2 sm:grid-cols-4 gap-3 pdf-avoid-break">
        <div className="border border-slate-300 rounded-lg p-3">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
            Entradas (Recebido / Bruto)
          </p>
          <p className="font-mono tabular-nums text-sm font-bold text-slate-950 mt-1">
            {formatCurrencyBRL(dre.grossRevenue)}
          </p>
          <p className="text-[10px] font-mono tabular-nums text-slate-500 mt-0.5">
            Liquidado: {formatCurrencyBRL(totalEntriesPaid)}
          </p>
        </div>

        <div className="border border-slate-300 rounded-lg p-3">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
            Saídas Totais (Custos + Fixas)
          </p>
          <p className="font-mono tabular-nums text-sm font-bold text-slate-950 mt-1">
            {formatCurrencyBRL(totalOutflows)}
          </p>
          <p className="text-[10px] text-slate-500 mt-0.5">
            {monthExpenses.length} lançamento(s)
          </p>
        </div>

        <div className="border border-slate-300 rounded-lg p-3">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
            Taxas / Split &amp; Impostos
          </p>
          <p className="font-mono tabular-nums text-sm font-bold text-slate-950 mt-1">
            {formatCurrencyBRL(totalSplitAndTaxes)}
          </p>
          <p className="text-[10px] font-mono tabular-nums text-slate-500 mt-0.5">
            {pct(totalSplitAndTaxes)} da receita
          </p>
        </div>

        <div className="border-2 border-slate-900 rounded-lg p-3">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-600">
            Lucro Operacional
          </p>
          <p className="font-mono tabular-nums text-sm font-bold text-slate-950 mt-1">
            {formatCurrencyBRL(dre.operatingProfit)}
          </p>
          <p className="text-[10px] font-mono tabular-nums font-semibold text-slate-700 mt-0.5">
            Margem: {dre.operatingMarginPercent.toFixed(1).replace('.', ',')}%
          </p>
        </div>
      </section>

      {/* Complete DRE Table */}
      <section className="pdf-avoid-break">
        <h2 className="text-xs font-bold uppercase tracking-wider text-slate-900 pb-2 border-b border-slate-300 mb-3">
          1. Demonstrativo do Resultado do Exercício (DRE Gerencial — {dre.monthLabel})
        </h2>
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b-2 border-slate-900 text-[10px] uppercase tracking-wide text-slate-600">
              <th className="py-2 pr-2 w-10">Sinal</th>
              <th className="py-2 px-2">Conta Gerencial</th>
              <th className="py-2 px-2 text-right">Valor (R$)</th>
              <th className="py-2 pl-2 text-right w-16">AV %</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {dreRows.map((row) => (
              <tr
                key={row.label}
                className={
                  row.final
                    ? 'border-t-2 border-b-2 border-slate-900 bg-slate-100'
                    : row.strong
                      ? 'bg-slate-50/70'
                      : ''
                }
              >
                <td className="py-2.5 pr-2 font-mono font-bold text-slate-700">{row.code}</td>
                <td className="py-2.5 px-2">
                  <p className={row.strong ? 'font-bold text-slate-950' : 'font-medium text-slate-800'}>
                    {row.label}
                  </p>
                  <p className="text-[10px] text-slate-500">{row.detail}</p>
                </td>
                <td
                  className={`py-2.5 px-2 text-right font-mono tabular-nums whitespace-nowrap ${
                    row.final
                      ? 'text-sm font-bold text-slate-950'
                      : row.strong
                        ? 'font-bold text-slate-900'
                        : 'text-slate-700'
                  }`}
                >
                  {formatCurrencyBRL(row.value)}
                </td>
                <td className="py-2.5 pl-2 text-right font-mono tabular-nums font-semibold text-slate-700 whitespace-nowrap">
                  {row.av}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {/* Overdue / Inadimplência List */}
      <section className="pdf-avoid-break">
        <div className="flex items-center justify-between pb-2 border-b border-slate-300 mb-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-900">
            2. Relação de Inadimplência ({overdueInMonth.length > 0 ? dre.monthLabel : 'Carteira em Aberto'})
          </h2>
          <span className="text-xs font-mono tabular-nums font-bold text-slate-900">
            Total em atraso: {formatCurrencyBRL(totalOverdueAmount)}
          </span>
        </div>

        {overdueList.length === 0 ? (
          <p className="text-xs text-slate-600 border border-slate-200 rounded-lg p-3">
            Nenhuma cobrança vencida em aberto para o período analisado. Carteira 100% adimplente.
          </p>
        ) : (
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-400 text-[10px] uppercase tracking-wide text-slate-600">
                <th className="py-2 pr-2">Cliente / Evento</th>
                <th className="py-2 px-2">Descrição</th>
                <th className="py-2 px-2">Vencimento</th>
                <th className="py-2 px-2">Forma</th>
                <th className="py-2 pl-2 text-right">Valor em Atraso</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {overdueList.map((chg) => (
                <tr key={chg.id}>
                  <td className="py-2 pr-2 font-medium text-slate-900">
                    {chg.clientName}
                    {chg.eventTitle ? (
                      <span className="block text-[10px] text-slate-500">{chg.eventTitle}</span>
                    ) : null}
                  </td>
                  <td className="py-2 px-2 text-slate-700">{chg.description}</td>
                  <td className="py-2 px-2 font-mono tabular-nums text-slate-800 whitespace-nowrap">
                    {formatDateBR(chg.dueDate)}
                  </td>
                  <td className="py-2 px-2 text-slate-600 whitespace-nowrap">
                    {PAYMENT_METHOD_LABELS[chg.method]}
                  </td>
                  <td className="py-2 pl-2 text-right font-mono tabular-nums font-bold text-slate-950 whitespace-nowrap">
                    {formatCurrencyBRL(chg.grossAmount)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
