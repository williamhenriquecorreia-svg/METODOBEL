import React, { useMemo, useState } from 'react';
import { CalendarHeart, FileText, Plus, TrendingDown, TrendingUp } from 'lucide-react';
import { EventProfitDossierPdfTemplate, PdfReportModal } from '../../../components/pdf';
import { EmptyState, MaskedInput, Modal, StatusBadge } from '../../../components/ui';
import { BRAND_CONFIG } from '../../../config/brand';
import { useWorkspace } from '../../../contexts/WorkspaceContext';
import type { EventItem } from '../../../types';
import {
  formatCurrencyBRL,
  formatDateBR,
  parseCurrencyBRL,
} from '../../../utils/formatters';
import {
  computeEventProfitability,
  EVENT_EXPENSE_CATEGORIES,
  EXPENSE_CATEGORY_LABELS,
} from '../financeCalculations';
import type {
  ExpenseCategory,
  ExpenseStatus,
  FinancialCharge,
  FinancialExpense,
} from '../types';

interface LucroPorEventoTabProps {
  events: EventItem[];
  charges: FinancialCharge[];
  expenses: FinancialExpense[];
  onCreateEventCost: (payload: {
    eventId: string;
    eventTitle: string;
    category: ExpenseCategory;
    description: string;
    supplier?: string;
    dueDate: string;
    amount: number;
    status: ExpenseStatus;
  }) => Promise<void>;
  onGoToEvents: () => void;
}

export function LucroPorEventoTab({
  events,
  charges,
  expenses,
  onCreateEventCost,
  onGoToEvents,
}: LucroPorEventoTabProps) {
  const { activeCompany, clients } = useWorkspace();
  const rows = useMemo(
    () => computeEventProfitability(events, charges, expenses),
    [events, charges, expenses]
  );

  const [pdfRowId, setPdfRowId] = useState<string | null>(null);
  const [costModalEvent, setCostModalEvent] = useState<{ id: string; title: string; date: string } | null>(null);
  const [category, setCategory] = useState<ExpenseCategory>('INSUMOS');
  const [description, setDescription] = useState('');
  const [supplier, setSupplier] = useState('');
  const [dueDate, setDueDate] = useState('2026-12-15');
  const [amountInput, setAmountInput] = useState('');
  const [status, setStatus] = useState<ExpenseStatus>('PENDENTE');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const openCostModal = (ev: { id: string; title: string; date: string }) => {
    setCostModalEvent(ev);
    setCategory('INSUMOS');
    setDescription('');
    setSupplier('');
    setDueDate(ev.date || '2026-12-15');
    setAmountInput('');
    setStatus('PENDENTE');
    setFormError(null);
  };

  const handleSaveCost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!costModalEvent) return;
    setFormError(null);

    const amount = parseCurrencyBRL(amountInput);
    if (description.trim().length < 2) {
      setFormError('Informe a descrição do custo do evento.');
      return;
    }
    if (amount <= 0) {
      setFormError('Informe um valor maior que zero.');
      return;
    }

    setSaving(true);
    try {
      await onCreateEventCost({
        eventId: costModalEvent.id,
        eventTitle: costModalEvent.title,
        category,
        description: description.trim(),
        supplier: supplier.trim() || undefined,
        dueDate,
        amount,
        status,
      });
      setCostModalEvent(null);
    } finally {
      setSaving(false);
    }
  };

  const totals = useMemo(() => {
    const revenue = rows.reduce((s, r) => s + r.revenue, 0);
    const costs = rows.reduce((s, r) => s + r.directCosts, 0);
    const profit = revenue - costs;
    const avgMargin = revenue > 0 ? (profit / revenue) * 100 : 0;
    return { revenue, costs, profit, avgMargin };
  }, [rows]);

  if (rows.length === 0) {
    return (
      <EmptyState
        icon={<CalendarHeart className="w-6 h-6" aria-hidden="true" />}
        title="Nenhum evento ativo para apurar lucratividade"
        description="Cadastre eventos na base Clientes & Eventos para cruzar receitas, custos diretos e margem líquida por festa."
        actionLabel="Ir para Clientes & Eventos"
        onAction={onGoToEvents}
      />
    );
  }

  return (
    <div className="space-y-6">
      {/* Portfolio Profitability Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Receita dos Eventos</p>
          <p className="font-mono tabular-nums text-lg font-semibold text-slate-900 mt-1">
            {formatCurrencyBRL(totals.revenue)}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Custos Diretos + Taxas</p>
          <p className="font-mono tabular-nums text-lg font-semibold text-slate-900 mt-1">
            {formatCurrencyBRL(totals.costs)}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Lucro Real Consolidado</p>
          <p
            className={`font-mono tabular-nums text-lg font-semibold mt-1 ${
              totals.profit >= 0 ? 'text-emerald-700' : 'text-red-600'
            }`}
          >
            {formatCurrencyBRL(totals.profit)}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Margem Média dos Eventos</p>
          <p
            className={`font-mono tabular-nums text-lg font-semibold mt-1 ${
              totals.avgMargin >= 35
                ? 'text-emerald-700'
                : totals.avgMargin < 20
                  ? 'text-red-600'
                  : 'text-amber-700'
            }`}
          >
            {totals.avgMargin.toFixed(1).replace('.', ',')}%
          </p>
        </div>
      </div>

      {/* Legend */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
        <span>Meta de margem líquida {BRAND_CONFIG.name} por evento:</span>
        <div className="flex flex-wrap items-center gap-4">
          <StatusBadge label="Abaixo de 20% (Alerta)" tone="danger" />
          <StatusBadge label="Entre 20% e 35% (Atenção)" tone="warning" />
          <StatusBadge label="Acima de 35% (Saudável)" tone="success" />
        </div>
      </div>

      {/* Event Cost Center Cards */}
      <div className="space-y-4">
        {rows.map((row) => {
          const isLow = row.health === 'CRITICA';
          const isHigh = row.health === 'SAUDAVEL';
          const clampedBarWidth = Math.max(0, Math.min(100, row.marginPercent));

          const barColor = isLow
            ? 'bg-red-600'
            : isHigh
              ? 'bg-emerald-600'
              : 'bg-amber-500';
          const marginTextColor = isLow
            ? 'text-red-600'
            : isHigh
              ? 'text-emerald-700'
              : 'text-amber-700';

          const categoryEntries = Object.entries(row.costsByCategory) as [
            ExpenseCategory,
            number,
          ][];

          return (
            <article
              key={row.eventId}
              className={`bg-white rounded-2xl border p-5 sm:p-6 space-y-4 ${
                isLow
                  ? 'border-red-200'
                  : isHigh
                    ? 'border-emerald-200/80'
                    : 'border-slate-200'
              }`}
            >
              <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h2 className="text-base font-semibold text-slate-900">{row.title}</h2>
                    <StatusBadge
                      label={
                        isLow
                          ? 'Margem Crítica (<20%)'
                          : isHigh
                            ? 'Alta Rentabilidade (>35%)'
                            : 'Margem Regular'
                      }
                      tone={isLow ? 'danger' : isHigh ? 'success' : 'warning'}
                    />
                  </div>
                  <p className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
                    {formatDateBR(row.date)} · {row.guests} convidados
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 self-start">
                  <button
                    type="button"
                    onClick={() => setPdfRowId(row.eventId)}
                    className="h-9 px-3.5 rounded-lg border border-slate-200 hover:border-slate-400 hover:bg-slate-50 text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                  >
                    <FileText className="w-3.5 h-3.5 text-slate-600" aria-hidden="true" />
                    Dossiê PDF
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      openCostModal({ id: row.eventId, title: row.title, date: row.date })
                    }
                    className="h-9 px-3.5 rounded-lg border border-slate-200 hover:border-amber-500 hover:bg-amber-50/50 text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5 text-amber-600" aria-hidden="true" />
                    Lançar Custo
                  </button>
                </div>
              </div>

              {/* Financial Figures Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-100">
                  <p className="text-[11px] text-slate-500">Receita do Evento</p>
                  <p className="font-mono tabular-nums text-base font-semibold text-slate-900 mt-0.5">
                    {formatCurrencyBRL(row.revenue)}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
                    Recebido: {formatCurrencyBRL(row.receivedRevenue)}
                  </p>
                </div>

                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-100">
                  <p className="text-[11px] text-slate-500">Custos Lançados + Split</p>
                  <p className="font-mono tabular-nums text-base font-semibold text-slate-900 mt-0.5">
                    {formatCurrencyBRL(row.directCosts)}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {categoryEntries.length}{' '}
                    {categoryEntries.length === 1 ? 'categoria lançada' : 'categorias lançadas'}
                  </p>
                </div>

                <div
                  className={`p-3.5 rounded-xl border ${
                    isLow
                      ? 'bg-red-50/50 border-red-200/80'
                      : isHigh
                        ? 'bg-emerald-50/50 border-emerald-200/80'
                        : 'bg-amber-50/40 border-amber-200/70'
                  }`}
                >
                  <p className="text-[11px] text-slate-600">Lucro Real do Evento</p>
                  <p
                    className={`font-mono tabular-nums text-base font-semibold mt-0.5 flex items-center gap-1.5 ${marginTextColor}`}
                  >
                    {isLow ? (
                      <TrendingDown className="w-4 h-4 shrink-0" aria-hidden="true" />
                    ) : (
                      <TrendingUp className="w-4 h-4 shrink-0" aria-hidden="true" />
                    )}
                    {formatCurrencyBRL(row.netProfit)}
                  </p>
                  <p className="text-[11px] text-slate-600 mt-0.5 font-mono tabular-nums">
                    {row.guests > 0
                      ? `${formatCurrencyBRL(row.netProfit / row.guests)} / convidado`
                      : '—'}
                  </p>
                </div>
              </div>

              {/* Margin Progress Bar */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-600">Margem Líquida do Evento</span>
                  <span className={`font-mono tabular-nums font-semibold ${marginTextColor}`}>
                    {row.marginPercent.toFixed(1).replace('.', ',')}%
                  </span>
                </div>
                <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${barColor}`}
                    style={{ width: `${clampedBarWidth}%` }}
                  />
                </div>
              </div>

              {/* Categorized Cost Breakdown */}
              {categoryEntries.length > 0 && (
                <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs">
                  {categoryEntries.map(([cat, val]) => (
                    <span key={cat} className="text-slate-600">
                      <span className="text-slate-400">{EXPENSE_CATEGORY_LABELS[cat]}:</span>{' '}
                      <span className="font-mono tabular-nums font-medium text-slate-800">
                        {formatCurrencyBRL(val)}
                      </span>
                    </span>
                  ))}
                </div>
              )}
            </article>
          );
        })}
      </div>

      {/* Modal: Lançar Custo Direto no Evento */}
      <Modal
        open={Boolean(costModalEvent)}
        title="Lançar Custo no Evento"
        description={
          costModalEvent
            ? `Centro de custo: ${costModalEvent.title} (${formatDateBR(costModalEvent.date)})`
            : undefined
        }
        onClose={() => setCostModalEvent(null)}
      >
        <form onSubmit={handleSaveCost} className="space-y-4" noValidate>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="ev-cost-category"
                className="block text-sm font-medium text-slate-700 mb-1.5"
              >
                Categoria do Custo
              </label>
              <select
                id="ev-cost-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as ExpenseCategory)}
                className="w-full h-11 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
              >
                {EVENT_EXPENSE_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {EXPENSE_CATEGORY_LABELS[cat]}
                  </option>
                ))}
              </select>
            </div>

            <MaskedInput
              id="ev-cost-amount"
              label="Valor do Custo (R$)"
              mask="currency"
              value={amountInput}
              onValueChange={setAmountInput}
              placeholder="R$ 0,00"
            />
          </div>

          <div>
            <label
              htmlFor="ev-cost-desc"
              className="block text-sm font-medium text-slate-700 mb-1.5"
            >
              Descrição da Despesa
            </label>
            <input
              id="ev-cost-desc"
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Ex: Espumantes e bar de drinks"
              className="w-full h-11 px-3.5 rounded-lg border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label
                htmlFor="ev-cost-supplier"
                className="block text-sm font-medium text-slate-700 mb-1.5"
              >
                Fornecedor (opcional)
              </label>
              <input
                id="ev-cost-supplier"
                type="text"
                value={supplier}
                onChange={(e) => setSupplier(e.target.value)}
                placeholder="Ex: Adega Prime"
                className="w-full h-11 px-3.5 rounded-lg border border-slate-300 text-sm text-slate-900"
              />
            </div>
            <div>
              <label
                htmlFor="ev-cost-date"
                className="block text-sm font-medium text-slate-700 mb-1.5"
              >
                Vencimento
              </label>
              <input
                id="ev-cost-date"
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full h-11 px-3 rounded-lg border border-slate-300 font-mono text-sm text-slate-900"
              />
            </div>
            <div>
              <label
                htmlFor="ev-cost-status"
                className="block text-sm font-medium text-slate-700 mb-1.5"
              >
                Situação
              </label>
              <select
                id="ev-cost-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as ExpenseStatus)}
                className="w-full h-11 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
              >
                <option value="PENDENTE">A Pagar</option>
                <option value="PAGO">Pago</option>
              </select>
            </div>
          </div>

          {formError && (
            <p className="text-xs text-red-600" role="alert">
              {formError}
            </p>
          )}

          <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={() => setCostModalEvent(null)}
              className="h-10 px-4 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 text-sm font-medium"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="h-10 px-5 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white text-sm font-semibold"
            >
              {saving ? 'Salvando...' : 'Salvar Custo'}
            </button>
          </div>
        </form>
      </Modal>

      {(() => {
        const pdfRow = pdfRowId ? rows.find((r) => r.eventId === pdfRowId) || null : null;
        const pdfEvent = pdfRow ? events.find((e) => e.id === pdfRow.eventId) : undefined;
        const pdfClient = pdfEvent ? clients.find((c) => c.id === pdfEvent.clientId) : undefined;
        return (
          <PdfReportModal
            open={Boolean(pdfRow)}
            onClose={() => setPdfRowId(null)}
            title={pdfRow ? `Dossiê de Lucro — ${pdfRow.title}` : 'Dossiê de Lucro por Evento'}
            subtitle={pdfRow ? `Evento em ${formatDateBR(pdfRow.date)} · ${pdfRow.guests} convidados` : undefined}
            documentCategory="Dossiê Financeiro de Evento"
            referencePrefix="DOS"
            fileName={pdfRow ? `Dossie-Lucro-${pdfRow.title}` : undefined}
            company={activeCompany}
          >
            {pdfRow && (
              <EventProfitDossierPdfTemplate
                row={pdfRow}
                eventVenue={pdfEvent?.venue}
                clientName={pdfClient?.name}
                charges={charges}
                expenses={expenses}
              />
            )}
          </PdfReportModal>
        );
      })()}
    </div>
  );
}
