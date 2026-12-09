import {
  EXPENSE_CATEGORY_LABELS,
  PAYMENT_METHOD_LABELS,
} from '../../../modules/financeiro/financeCalculations';
import type {
  EventProfitabilityRow,
  ExpenseCategory,
  FinancialCharge,
  FinancialExpense,
} from '../../../modules/financeiro/types';
import { formatCurrencyBRL, formatDateBR } from '../../../utils/formatters';

interface EventProfitDossierPdfTemplateProps {
  row: EventProfitabilityRow;
  eventVenue?: string;
  clientName?: string;
  charges: FinancialCharge[];
  expenses: FinancialExpense[];
}

export function EventProfitDossierPdfTemplate({
  row,
  eventVenue,
  clientName,
  charges,
  expenses,
}: EventProfitDossierPdfTemplateProps) {
  const eventCharges = charges.filter((c) => c.eventId === row.eventId && c.status !== 'CANCELADO');
  const eventExpenses = expenses.filter((e) => e.eventId === row.eventId);
  const splitFeesTotal = eventCharges.reduce((sum, c) => sum + c.platformFee, 0);

  const categoryEntries = Object.entries(row.costsByCategory) as [ExpenseCategory, number][];
  const healthLabel =
    row.health === 'SAUDAVEL'
      ? 'Saudável (>35%)'
      : row.health === 'CRITICA'
        ? 'Crítica (<20%)'
        : 'Atenção (20% a 35%)';

  return (
    <div className="space-y-6">
      {/* Event Identification */}
      <section className="border border-slate-300 rounded-lg p-4 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs pdf-avoid-break">
        <div>
          <span className="text-[10px] uppercase tracking-wide text-slate-500 block">Evento</span>
          <p className="font-bold text-slate-950 mt-0.5">{row.title}</p>
          {clientName && <p className="text-[11px] text-slate-600 mt-0.5">Cliente: {clientName}</p>}
        </div>
        <div>
          <span className="text-[10px] uppercase tracking-wide text-slate-500 block">
            Data &amp; Público
          </span>
          <p className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
            {formatDateBR(row.date)} · {row.guests} convidados
          </p>
          {eventVenue && <p className="text-[11px] text-slate-600 mt-0.5">{eventVenue}</p>}
        </div>
        <div className="sm:text-right">
          <span className="text-[10px] uppercase tracking-wide text-slate-500 block">
            Classificação de Margem
          </span>
          <p className="font-bold text-slate-950 mt-0.5">{healthLabel}</p>
          <p className="font-mono tabular-nums text-[11px] text-slate-600 mt-0.5">
            {row.guests > 0 ? `${formatCurrencyBRL(row.netProfit / row.guests)} lucro / convidado` : '—'}
          </p>
        </div>
      </section>

      {/* Executive Result Strip */}
      <section className="grid grid-cols-2 sm:grid-cols-4 gap-3 pdf-avoid-break">
        <div className="border border-slate-300 rounded-lg p-3">
          <p className="text-[10px] uppercase tracking-wide text-slate-500">Receita Total</p>
          <p className="font-mono tabular-nums text-sm font-bold text-slate-950 mt-1">
            {formatCurrencyBRL(row.revenue)}
          </p>
          <p className="text-[10px] font-mono text-slate-500 mt-0.5">
            Recebido: {formatCurrencyBRL(row.receivedRevenue)}
          </p>
        </div>
        <div className="border border-slate-300 rounded-lg p-3">
          <p className="text-[10px] uppercase tracking-wide text-slate-500">Custos + Split</p>
          <p className="font-mono tabular-nums text-sm font-bold text-slate-950 mt-1">
            {formatCurrencyBRL(row.directCosts)}
          </p>
          <p className="text-[10px] font-mono text-slate-500 mt-0.5">
            Split: {formatCurrencyBRL(splitFeesTotal)}
          </p>
        </div>
        <div className="border-2 border-slate-900 rounded-lg p-3">
          <p className="text-[10px] uppercase tracking-wide text-slate-600 font-semibold">
            Lucro Líquido Real
          </p>
          <p className="font-mono tabular-nums text-sm font-bold text-slate-950 mt-1">
            {formatCurrencyBRL(row.netProfit)}
          </p>
        </div>
        <div className="border-2 border-slate-900 rounded-lg p-3">
          <p className="text-[10px] uppercase tracking-wide text-slate-600 font-semibold">
            Margem Líquida Final
          </p>
          <p className="font-mono tabular-nums text-base font-bold text-slate-950 mt-1">
            {row.marginPercent.toFixed(1).replace('.', ',')}%
          </p>
        </div>
      </section>

      {/* 1. Revenues Breakdown */}
      <section className="pdf-avoid-break">
        <h2 className="text-xs font-bold uppercase tracking-wider text-slate-900 pb-2 border-b border-slate-300 mb-3">
          1. Extrato de Receitas &amp; Parcelas do Evento
        </h2>
        {eventCharges.length === 0 ? (
          <p className="text-xs text-slate-600 border border-slate-200 rounded-lg p-3">
            Sem cobranças individualizadas — receita apurada com base no valor estimado do contrato (
            {formatCurrencyBRL(row.revenue)}).
          </p>
        ) : (
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-400 text-[10px] uppercase tracking-wide text-slate-600">
                <th className="py-2 pr-2">Descrição</th>
                <th className="py-2 px-2">Vencimento</th>
                <th className="py-2 px-2">Forma</th>
                <th className="py-2 px-2">Status</th>
                <th className="py-2 px-2 text-right">Split</th>
                <th className="py-2 pl-2 text-right">Valor Bruto</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {eventCharges.map((chg) => (
                <tr key={chg.id}>
                  <td className="py-2 pr-2 font-medium text-slate-900">{chg.description}</td>
                  <td className="py-2 px-2 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                    {formatDateBR(chg.dueDate)}
                  </td>
                  <td className="py-2 px-2 text-slate-600 whitespace-nowrap">
                    {PAYMENT_METHOD_LABELS[chg.method]}
                  </td>
                  <td className="py-2 px-2 text-slate-700 font-medium whitespace-nowrap">
                    {chg.status}
                  </td>
                  <td className="py-2 px-2 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                    -{formatCurrencyBRL(chg.platformFee)}
                  </td>
                  <td className="py-2 pl-2 text-right font-mono tabular-nums font-semibold text-slate-950 whitespace-nowrap">
                    {formatCurrencyBRL(chg.grossAmount)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {/* 2. Categorized Costs */}
      <section className="pdf-avoid-break">
        <h2 className="text-xs font-bold uppercase tracking-wider text-slate-900 pb-2 border-b border-slate-300 mb-3">
          2. Custos Diretos Categorizados do Evento
        </h2>

        {categoryEntries.length > 0 && (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mb-4">
            {categoryEntries.map(([cat, amount]) => (
              <div
                key={cat}
                className="border border-slate-200 rounded-md px-3 py-2 flex items-center justify-between gap-2 text-xs"
              >
                <span className="text-slate-600">{EXPENSE_CATEGORY_LABELS[cat]}</span>
                <span className="font-mono tabular-nums font-bold text-slate-900">
                  {formatCurrencyBRL(amount)}
                </span>
              </div>
            ))}
          </div>
        )}

        {eventExpenses.length === 0 ? (
          <p className="text-xs text-slate-600 border border-slate-200 rounded-lg p-3">
            Nenhum custo direto lançado até o momento para este centro de custo.
          </p>
        ) : (
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-400 text-[10px] uppercase tracking-wide text-slate-600">
                <th className="py-2 pr-2">Categoria</th>
                <th className="py-2 px-2">Descrição / Fornecedor</th>
                <th className="py-2 px-2">Data</th>
                <th className="py-2 px-2">Situação</th>
                <th className="py-2 pl-2 text-right">Valor</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {eventExpenses.map((exp) => (
                <tr key={exp.id}>
                  <td className="py-2 pr-2 font-medium text-slate-800 whitespace-nowrap">
                    {EXPENSE_CATEGORY_LABELS[exp.category]}
                  </td>
                  <td className="py-2 px-2 text-slate-900">
                    {exp.description}
                    {exp.supplier ? (
                      <span className="block text-[10px] text-slate-500">
                        Fornecedor: {exp.supplier}
                      </span>
                    ) : null}
                  </td>
                  <td className="py-2 px-2 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                    {formatDateBR(exp.dueDate)}
                  </td>
                  <td className="py-2 px-2 text-slate-700 whitespace-nowrap">{exp.status}</td>
                  <td className="py-2 pl-2 text-right font-mono tabular-nums font-semibold text-slate-950 whitespace-nowrap">
                    {formatCurrencyBRL(exp.amount)}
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
