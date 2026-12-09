import { useMemo, useState } from 'react';
import {
  CalendarCheck2,
  CheckCircle2,
  Circle,
  Copy,
  FileText,
  MessageCircle,
  ShoppingBasket,
} from 'lucide-react';
import { PdfReportModal, ShoppingListPdfTemplate } from '../../../components/pdf';
import { EmptyState } from '../../../components/ui';
import { useToast } from '../../../contexts/ToastContext';
import { useWorkspace } from '../../../contexts/WorkspaceContext';
import type { EventItem } from '../../../types';
import { formatCurrencyBRL, formatDateBR } from '../../../utils/formatters';
import {
  buildShoppingListShareText,
  buildWhatsAppShoppingListUrl,
  formatQuantityWithUnit,
  generateConsolidatedShoppingList,
} from '../operacionalEngine';
import type { IngredientItem, RecipeMenu, ShoppingEventSelection } from '../types';

interface ListaComprasTabProps {
  companyName: string;
  events: EventItem[];
  recipes: RecipeMenu[];
  ingredients: IngredientItem[];
  checkedIngredientIds: string[];
  onToggleChecked: (ingredientId: string) => Promise<void>;
  onClearChecked: () => Promise<void>;
}

export function ListaComprasTab({
  companyName,
  events,
  recipes,
  ingredients,
  checkedIngredientIds,
  onToggleChecked,
  onClearChecked,
}: ListaComprasTabProps) {
  const { showToast } = useToast();
  const { activeCompany } = useWorkspace();
  const [pdfOpen, setPdfOpen] = useState(false);

  const activeEvents = useMemo(
    () =>
      events
        .filter((e) => e.status !== 'CANCELADO')
        .sort((a, b) => a.date.localeCompare(b.date)),
    [events]
  );

  // Default: pre-select first 2 confirmed/production events with the first recipe
  const [selections, setSelections] = useState<Record<string, ShoppingEventSelection>>(() => {
    const initial: Record<string, ShoppingEventSelection> = {};
    const defaultRecipeId = recipes[0]?.id || '';
    if (!defaultRecipeId) return initial;

    const confirmed = activeEvents.filter(
      (e) => e.status === 'CONFIRMADO' || e.status === 'EM_PRODUCAO'
    );
    for (const ev of confirmed.slice(0, 2)) {
      initial[ev.id] = {
        eventId: ev.id,
        recipeId: defaultRecipeId,
      };
    }
    return initial;
  });

  const selectedList = useMemo(() => Object.values(selections), [selections]);
  const checkedSet = useMemo(() => new Set(checkedIngredientIds), [checkedIngredientIds]);
  const recipeMap = useMemo(() => new Map(recipes.map((r) => [r.id, r])), [recipes]);
  const eventMap = useMemo(() => new Map(activeEvents.map((e) => [e.id, e])), [activeEvents]);

  const summary = useMemo(
    () =>
      generateConsolidatedShoppingList({
        selections: selectedList,
        events: activeEvents,
        recipes,
        ingredients,
        checkedIds: checkedSet,
      }),
    [selectedList, activeEvents, recipes, ingredients, checkedSet]
  );

  const toggleEventSelection = (ev: EventItem) => {
    setSelections((prev) => {
      if (prev[ev.id]) {
        const next = { ...prev };
        delete next[ev.id];
        return next;
      }
      return {
        ...prev,
        [ev.id]: {
          eventId: ev.id,
          recipeId: recipes[0]?.id || '',
        },
      };
    });
  };

  const updateEventRecipe = (eventId: string, recipeId: string) => {
    setSelections((prev) => ({
      ...prev,
      [eventId]: {
        ...(prev[eventId] || { eventId }),
        recipeId,
      },
    }));
  };

  const selectConfirmedWeek = () => {
    const defaultRecipeId = recipes[0]?.id || '';
    if (!defaultRecipeId) return;
    const confirmed = activeEvents.filter(
      (e) => e.status === 'CONFIRMADO' || e.status === 'EM_PRODUCAO'
    );
    const next: Record<string, ShoppingEventSelection> = {};
    confirmed.forEach((ev, idx) => {
      next[ev.id] = {
        eventId: ev.id,
        recipeId: recipes[idx % recipes.length]?.id || defaultRecipeId,
      };
    });
    setSelections(next);
    showToast(`${confirmed.length} evento(s) confirmado(s) selecionado(s)`, { variant: 'info' });
  };

  const selectedEventDetails = useMemo(() => {
    return selectedList
      .map((sel) => {
        const ev = eventMap.get(sel.eventId);
        const rec = recipeMap.get(sel.recipeId);
        if (!ev || !rec) return null;
        return {
          title: ev.title,
          date: ev.date,
          guests: sel.guestsOverride ?? ev.guests,
          recipeName: rec.name,
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
  }, [selectedList, eventMap, recipeMap]);

  const shareText = useMemo(
    () =>
      buildShoppingListShareText({
        companyName,
        selectedEvents: selectedEventDetails,
        summary,
      }),
    [companyName, selectedEventDetails, summary]
  );

  const handleCopyList = async () => {
    try {
      await navigator.clipboard.writeText(shareText);
      showToast('Lista de compras copiada para o WhatsApp', { variant: 'success' });
    } catch {
      showToast('Use o botão WhatsApp para enviar diretamente', { variant: 'info' });
    }
  };

  if (activeEvents.length === 0 || recipes.length === 0) {
    return (
      <EmptyState
        icon={<ShoppingBasket className="w-6 h-6" aria-hidden="true" />}
        title="Cadastre eventos e cardápios para gerar compras"
        description="Selecione ao menos um evento ativo e um cardápio com ficha técnica para consolidar insumos automaticamente."
      />
    );
  }

  const checkedCount = summary.items.filter((i) => i.checked).length;

  return (
    <div className="space-y-6">
      {/* Step 1: Select Events & Associated Recipes */}
      <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4 no-print">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              1. Selecione os Eventos e Cardápios da Semana
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              O gerador multiplica os insumos pelo nº de convidados e soma itens repetidos entre festas.
            </p>
          </div>
          <button
            type="button"
            onClick={selectConfirmedWeek}
            className="h-10 px-3.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 whitespace-nowrap self-start sm:self-auto"
          >
            <CalendarCheck2 className="w-4 h-4 text-amber-600" aria-hidden="true" />
            Selecionar Todos Confirmados
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {activeEvents.map((ev) => {
            const sel = selections[ev.id];
            const isSelected = Boolean(sel);
            return (
              <div
                key={ev.id}
                className={`rounded-xl border p-4 transition-colors space-y-3 ${
                  isSelected ? 'border-amber-500 bg-amber-50/40' : 'border-slate-200 bg-white'
                }`}
              >
                <label className="flex items-start gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isSelected}
                    onChange={() => toggleEventSelection(ev)}
                    className="mt-1 h-4 w-4 rounded border-slate-300 text-amber-600 focus:ring-amber-500"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-slate-900 truncate">{ev.title}</p>
                    <p className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
                      {formatDateBR(ev.date)} · {ev.guests} convidados · {ev.status}
                    </p>
                  </div>
                </label>

                {isSelected && (
                  <div>
                    <label
                      htmlFor={`recipe-for-${ev.id}`}
                      className="block text-[11px] font-medium text-slate-600 mb-1"
                    >
                      Cardápio / Ficha Técnica
                    </label>
                    <select
                      id={`recipe-for-${ev.id}`}
                      value={sel.recipeId}
                      onChange={(e) => updateEventRecipe(ev.id, e.target.value)}
                      className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-xs sm:text-sm text-slate-900"
                    >
                      {recipes.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Step 2: Consolidated Shopping Checklist */}
      {summary.items.length === 0 ? (
        <EmptyState
          icon={<ShoppingBasket className="w-6 h-6" aria-hidden="true" />}
          title="Nenhum evento selecionado"
          description="Marque 1 ou mais eventos acima para consolidar a lista automática de compras."
        />
      ) : (
        <section className="bel-a4-sheet bg-white border border-slate-200 rounded-2xl overflow-hidden">
          {/* Header & Actions */}
          <div className="p-5 sm:p-6 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div>
              <p className="text-xs text-amber-700 font-medium">
                Checklist Consolidado · {summary.totalEventsCount}{' '}
                {summary.totalEventsCount === 1 ? 'evento' : 'eventos'} ·{' '}
                <span className="font-mono tabular-nums">{summary.totalGuestsCount}</span>{' '}
                convidados
              </p>
              <h2 className="text-lg font-semibold text-slate-900 mt-0.5">
                Lista Consolidada de Compras — {companyName}
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                Custo total estimado:{' '}
                <strong className="font-mono tabular-nums text-slate-900">
                  {formatCurrencyBRL(summary.totalEstimatedCost)}
                </strong>{' '}
                ·{' '}
                <span className="font-mono tabular-nums">
                  {checkedCount}/{summary.items.length}
                </span>{' '}
                conferidos
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 no-print">
              {checkedCount > 0 && (
                <button
                  type="button"
                  onClick={onClearChecked}
                  className="h-10 px-3 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-600"
                >
                  Desmarcar tudo
                </button>
              )}
              <button
                type="button"
                onClick={handleCopyList}
                className="h-10 px-3.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5"
              >
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                Copiar Lista
              </button>
              <a
                href={buildWhatsAppShoppingListUrl(shareText)}
                target="_blank"
                rel="noopener noreferrer"
                className="h-10 px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
                Enviar no WhatsApp
              </a>
              <button
                type="button"
                onClick={() => setPdfOpen(true)}
                className="h-10 px-3.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <FileText className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                Exportar PDF
              </button>
            </div>
          </div>

          {/* Interactive Consolidated Checklist */}
          <div className="divide-y divide-slate-100">
            {summary.items.map((item) => (
              <button
                key={item.ingredientId}
                type="button"
                onClick={() => onToggleChecked(item.ingredientId)}
                className="w-full px-5 sm:px-6 py-3.5 text-left hover:bg-slate-50/80 flex items-start gap-3.5 transition-colors"
              >
                {item.checked ? (
                  <CheckCircle2
                    className="w-5 h-5 text-emerald-600 mt-0.5 shrink-0"
                    aria-hidden="true"
                  />
                ) : (
                  <Circle className="w-5 h-5 text-slate-300 mt-0.5 shrink-0" aria-hidden="true" />
                )}

                <div className="min-w-0 flex-1">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                    <p
                      className={`text-sm font-medium ${
                        item.checked ? 'text-slate-400 line-through' : 'text-slate-900'
                      }`}
                    >
                      {item.name}
                    </p>
                    <div className="flex items-center gap-4 shrink-0">
                      <span className="font-mono tabular-nums text-sm font-semibold text-amber-700">
                        {formatQuantityWithUnit(item.totalQuantity, item.unit)}
                      </span>
                      <span className="font-mono tabular-nums text-xs font-semibold text-slate-700 min-w-[84px] text-right">
                        {formatCurrencyBRL(item.estimatedCost)}
                      </span>
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1">
                    {item.category} ·{' '}
                    {item.breakdownByEvent
                      .map(
                        (b) =>
                          `${b.eventTitle}: ${formatQuantityWithUnit(b.quantity, item.unit)}`
                      )
                      .join(' + ')}
                  </p>
                </div>
              </button>
            ))}
          </div>

          {/* Footer Total */}
          <div className="px-5 sm:px-6 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-4">
            <span className="text-xs font-medium text-slate-600">
              {summary.items.length} insumos consolidados
            </span>
            <div className="text-right">
              <span className="text-xs text-slate-500 mr-2">Custo Total Estimado:</span>
              <span className="font-mono tabular-nums text-base font-semibold text-slate-900">
                {formatCurrencyBRL(summary.totalEstimatedCost)}
              </span>
            </div>
          </div>
        </section>
      )}

      <PdfReportModal
        open={pdfOpen}
        onClose={() => setPdfOpen(false)}
        title="Lista de Compras Consolidada"
        subtitle={`${summary.totalEventsCount} evento(s) · ${summary.totalGuestsCount} convidados · Custo est. ${formatCurrencyBRL(summary.totalEstimatedCost)}`}
        documentCategory="Compras & Suprimentos"
        referencePrefix="CMP"
        fileName={`Lista-Compras-${companyName}`}
        company={activeCompany}
      >
        <ShoppingListPdfTemplate selectedEvents={selectedEventDetails} summary={summary} />
      </PdfReportModal>
    </div>
  );
}
