import { formatQuantityWithUnit } from '../../../modules/operacional/operacionalEngine';
import type { ConsolidatedShoppingSummary } from '../../../modules/operacional/types';
import { formatCurrencyBRL, formatDateBR } from '../../../utils/formatters';
import { groupItemsByCategory } from '../pdfUtils';

interface ShoppingListPdfTemplateProps {
  selectedEvents: {
    title: string;
    date: string;
    guests: number;
    recipeName: string;
  }[];
  summary: ConsolidatedShoppingSummary;
}

export function ShoppingListPdfTemplate({
  selectedEvents,
  summary,
}: ShoppingListPdfTemplateProps) {
  const groupedCategories = groupItemsByCategory(summary.items);

  return (
    <div className="space-y-6">
      {/* Events & Budget Strip */}
      <section className="border border-slate-300 rounded-lg p-4 space-y-3 pdf-avoid-break">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Consolidado de Produção
            </p>
            <p className="text-sm font-bold text-slate-950 mt-0.5">
              {summary.totalEventsCount} {summary.totalEventsCount === 1 ? 'evento' : 'eventos'} ·{' '}
              <span className="font-mono tabular-nums">{summary.totalGuestsCount}</span> convidados
              totais ·{' '}
              <span className="font-mono tabular-nums">{summary.items.length}</span> insumos
            </p>
          </div>
          <div className="sm:text-right">
            <span className="text-[10px] uppercase tracking-wide text-slate-500 block">
              Orçamento Estimado de Compra
            </span>
            <p className="font-mono tabular-nums text-lg font-bold text-slate-950">
              {formatCurrencyBRL(summary.totalEstimatedCost)}
            </p>
          </div>
        </div>

        <div className="pt-2.5 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs">
          {selectedEvents.map((ev, idx) => (
            <div key={`${ev.title}-${idx}`} className="text-slate-700">
              <strong className="text-slate-950">{ev.title}</strong> ({formatDateBR(ev.date)} ·{' '}
              <span className="font-mono">{ev.guests} pax</span>) —{' '}
              <span className="text-slate-600">{ev.recipeName}</span>
            </div>
          ))}
        </div>
      </section>

      {/* Categorized Wholesale Checklist Tables */}
      {groupedCategories.map((group) => {
        const categorySubtotal = group.items.reduce((sum, i) => sum + i.estimatedCost, 0);
        return (
          <section key={group.category} className="pdf-avoid-break">
            <div className="flex items-center justify-between pb-1.5 border-b-2 border-slate-900 mb-2">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-950">
                {group.category} ({group.items.length}{' '}
                {group.items.length === 1 ? 'item' : 'itens'})
              </h2>
              <span className="text-xs font-mono tabular-nums font-bold text-slate-800">
                Subtotal: {formatCurrencyBRL(categorySubtotal)}
              </span>
            </div>

            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-300 text-[10px] uppercase tracking-wide text-slate-500">
                  <th className="py-1.5 pr-2 w-24">Comprado</th>
                  <th className="py-1.5 px-2">Insumo / Rateio por Evento</th>
                  <th className="py-1.5 px-2 text-right w-28">Qtd. Necessária</th>
                  <th className="py-1.5 px-2 text-right w-28">Custo Estimado</th>
                  <th className="py-1.5 pl-2 text-right w-24">Valor Real</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {group.items.map((item) => (
                  <tr key={item.ingredientId}>
                    <td className="py-2 pr-2 font-mono text-xs text-slate-900 whitespace-nowrap">
                      {item.checked ? '[ X ] Sim' : '[   ]'}
                    </td>
                    <td className="py-2 px-2">
                      <p className="font-semibold text-slate-950">{item.name}</p>
                      <p className="text-[10px] text-slate-500">
                        {item.breakdownByEvent
                          .map((b) => `${b.eventTitle}: ${formatQuantityWithUnit(b.quantity, item.unit)}`)
                          .join(' + ')}
                      </p>
                    </td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums font-bold text-slate-950 whitespace-nowrap">
                      {formatQuantityWithUnit(item.totalQuantity, item.unit)}
                    </td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap">
                      {formatCurrencyBRL(item.estimatedCost)}
                    </td>
                    <td className="py-2 pl-2 text-right font-mono text-slate-400 whitespace-nowrap">
                      R$ ________
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        );
      })}

      {/* Final Buyer Check-off */}
      <section className="border-t-2 border-slate-900 pt-4 flex flex-col sm:flex-row sm:items-end justify-between gap-4 text-xs pdf-avoid-break">
        <div>
          <p className="font-semibold text-slate-900">
            Conferência de Compras / Atacadista:
          </p>
          <p className="text-slate-600 mt-1">
            Responsável pela compra: _______________________________________ &nbsp; Data: ____/____/______
          </p>
        </div>
        <div className="sm:text-right shrink-0">
          <span className="text-[10px] uppercase text-slate-500 block">Total Geral Estimado</span>
          <p className="font-mono tabular-nums text-lg font-bold text-slate-950">
            {formatCurrencyBRL(summary.totalEstimatedCost)}
          </p>
        </div>
      </section>
    </div>
  );
}
