import React, { useMemo, useState } from 'react';
import { AlertTriangle, Calendar, CheckCircle2, FileText, Plus, Trash2 } from 'lucide-react';
import { AcervoRomaneioPdfTemplate, PdfReportModal } from '../../../components/pdf';
import { EmptyState, StatusBadge } from '../../../components/ui';
import { useWorkspace } from '../../../contexts/WorkspaceContext';
import type { EventItem } from '../../../types';
import { formatDateBR } from '../../../utils/formatters';
import { checkAssetOverbooking } from '../acervoEngine';
import type { AssetItem, EventAssetAllocation, OverbookingConflict } from '../types';

interface ReservasEventosTabProps {
  events: EventItem[];
  assets: AssetItem[];
  allocations: EventAssetAllocation[];
  allConflicts: OverbookingConflict[];
  onUpsertAllocation: (input: {
    eventId: string;
    assetId: string;
    quantity: number;
  }) => Promise<void>;
  onRemoveAllocation: (allocationId: string) => Promise<void>;
}

export function ReservasEventosTab({
  events,
  assets,
  allocations,
  allConflicts,
  onUpsertAllocation,
  onRemoveAllocation,
}: ReservasEventosTabProps) {
  const { activeCompany, clients } = useWorkspace();
  const [romaneioPdfOpen, setRomaneioPdfOpen] = useState(false);

  const activeEvents = useMemo(
    () =>
      events
        .filter((e) => e.status !== 'CANCELADO')
        .sort((a, b) => a.date.localeCompare(b.date)),
    [events]
  );

  const [selectedEventId, setSelectedEventId] = useState<string>(activeEvents[0]?.id || '');
  const currentEvent = useMemo(
    () => activeEvents.find((e) => e.id === selectedEventId) || activeEvents[0] || null,
    [activeEvents, selectedEventId]
  );

  const [selectedAssetId, setSelectedAssetId] = useState<string>(assets[0]?.id || '');
  const [quantityInput, setQuantityInput] = useState('120');
  const [saving, setSaving] = useState(false);

  const assetMap = useMemo(() => new Map(assets.map((a) => [a.id, a])), [assets]);

  const sameDateOtherEvents = useMemo(() => {
    if (!currentEvent) return [];
    return activeEvents.filter(
      (ev) => ev.date === currentEvent.date && ev.id !== currentEvent.id
    );
  }, [activeEvents, currentEvent]);

  const currentAsset = useMemo(
    () => assetMap.get(selectedAssetId) || assets[0] || null,
    [assetMap, selectedAssetId, assets]
  );

  const requestedQty = Math.max(0, Math.round(Number(quantityInput) || 0));

  // Real-time Anti-Overbooking Lock check as user picks item & quantity
  const liveConflict = useMemo(() => {
    if (!currentEvent || !currentAsset || requestedQty <= 0) return null;
    return checkAssetOverbooking({
      asset: currentAsset,
      targetEvent: currentEvent,
      requestedQuantity: requestedQty,
      allEvents: activeEvents,
      allAllocations: allocations,
    });
  }, [currentEvent, currentAsset, requestedQty, activeEvents, allocations]);

  const eventAllocations = useMemo(() => {
    if (!currentEvent) return [];
    return allocations.filter((al) => al.eventId === currentEvent.id);
  }, [allocations, currentEvent]);

  const handleSaveAllocation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentEvent || !currentAsset || requestedQty <= 0) return;
    setSaving(true);
    try {
      await onUpsertAllocation({
        eventId: currentEvent.id,
        assetId: currentAsset.id,
        quantity: requestedQty,
      });
    } finally {
      setSaving(false);
    }
  };

  if (!currentEvent) {
    return (
      <EmptyState
        icon={<Calendar className="w-6 h-6" aria-hidden="true" />}
        title="Nenhum evento ativo para reservar acervo"
        description="Cadastre eventos para alocar louças, taças e mobiliário com proteção contra conflito de datas."
      />
    );
  }

  return (
    <div className="space-y-6">
      {/* Global Overbooking Conflict Radar */}
      {allConflicts.length > 0 && (
        <section
          role="alert"
          className="bg-red-50 border border-red-300 rounded-2xl p-5 space-y-3"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-red-600 mt-0.5 shrink-0" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <h2 className="text-sm font-semibold text-red-900">
                Alerta Vermelho de Conflito (Falta de Estoque na Mesma Data)
              </h2>
              <p className="text-xs text-red-800 mt-0.5 leading-relaxed">
                A soma das reservas para a mesma data ultrapassou o inventário próprio. Providencie
                sublocação complementar ou ajuste as quantidades abaixo:
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {allConflicts.map((conflict) => (
              <div
                key={`${conflict.eventDate}-${conflict.assetId}`}
                className="bg-white border border-red-200 rounded-xl p-4 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-red-900">
                    {conflict.assetName}
                  </span>
                  <span className="font-mono tabular-nums text-xs font-bold text-red-700">
                    Faltam {conflict.shortage} un
                  </span>
                </div>
                <p className="text-[11px] text-red-800 font-mono tabular-nums">
                  Data: {formatDateBR(conflict.eventDate)} · Reservado: {conflict.totalReservedOnDate} un / Estoque:{' '}
                  {conflict.totalAvailable} un
                </p>
                <p className="text-[11px] text-slate-600">
                  Eventos concorrentes:{' '}
                  {conflict.competingEvents
                    .map((ce) => `${ce.eventTitle} (${ce.quantity} un)`)
                    .join(' + ')}
                </p>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Event Selector & Allocation Form */}
      <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-end">
          <div className="lg:col-span-5">
            <label
              htmlFor="acervo-event-select"
              className="block text-xs font-medium text-slate-700 mb-1.5"
            >
              Evento para Reserva de Acervo
            </label>
            <select
              id="acervo-event-select"
              value={currentEvent.id}
              onChange={(e) => setSelectedEventId(e.target.value)}
              className="w-full h-11 px-3.5 rounded-lg border border-slate-300 bg-white text-sm font-medium text-slate-900"
            >
              {activeEvents.map((ev) => (
                <option key={ev.id} value={ev.id}>
                  {ev.title} · {formatDateBR(ev.date)} ({ev.guests} conv.)
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-7">
            {sameDateOtherEvents.length > 0 ? (
              <div className="rounded-xl bg-amber-50 border border-amber-200 px-4 py-2.5 text-xs text-amber-900">
                <strong>Atenção à data {formatDateBR(currentEvent.date)}:</strong> há outro(s){' '}
                {sameDateOtherEvents.length} evento(s) simultâneo(s) no mesmo dia (
                {sameDateOtherEvents.map((e) => e.title).join(', ')}). A trava anti-overbooking
                soma as reservas automaticamente.
              </div>
            ) : (
              <div className="rounded-xl bg-slate-50 border border-slate-200 px-4 py-2.5 text-xs text-slate-600">
                Data do evento: <strong className="font-mono">{formatDateBR(currentEvent.date)}</strong>{' '}
                · Sem outros eventos simultâneos nesta data.
              </div>
            )}
          </div>
        </div>

        {/* Add / Update Allocation Form */}
        <form
          onSubmit={handleSaveAllocation}
          className="pt-4 border-t border-slate-100 space-y-4"
          noValidate
        >
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
            <div className="sm:col-span-6">
              <label
                htmlFor="alloc-asset"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                Item do Patrimônio
              </label>
              <select
                id="alloc-asset"
                value={currentAsset?.id || ''}
                onChange={(e) => setSelectedAssetId(e.target.value)}
                className="w-full h-11 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
              >
                {assets.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} (Estoque: {a.totalQuantity} un)
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-3">
              <label
                htmlFor="alloc-qty"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                Quantidade a Reservar
              </label>
              <input
                id="alloc-qty"
                type="number"
                min={1}
                value={quantityInput}
                onChange={(e) => setQuantityInput(e.target.value)}
                className="w-full h-11 px-3.5 rounded-lg border border-slate-300 font-mono text-sm text-slate-900"
              />
            </div>

            <div className="sm:col-span-3">
              <button
                type="submit"
                disabled={saving || !currentAsset || requestedQty <= 0}
                className={`w-full h-11 px-4 rounded-lg text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                  liveConflict
                    ? 'bg-red-600 hover:bg-red-700'
                    : 'bg-amber-600 hover:bg-amber-700'
                }`}
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                {liveConflict ? 'Reservar com Alerta' : 'Reservar Item'}
              </button>
            </div>
          </div>

          {/* Live Anti-Overbooking Alert */}
          {liveConflict && (
            <div
              role="alert"
              className="rounded-xl bg-red-50 border border-red-300 p-4 flex items-start gap-3"
            >
              <AlertTriangle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="text-xs text-red-900 space-y-1">
                <p className="font-semibold">
                  CONFLITO DE ESTOQUE DETECTADO: faltam exatamente{' '}
                  <span className="font-mono underline">{liveConflict.shortage} unidades</span> de{' '}
                  {liveConflict.assetName} em {formatDateBR(liveConflict.eventDate)}.
                </p>
                <p className="text-red-800 font-mono tabular-nums">
                  Demanda total na data: {liveConflict.totalReservedOnDate} un · Estoque disponível:{' '}
                  {liveConflict.totalAvailable} un
                </p>
              </div>
            </div>
          )}
        </form>
      </section>

      {/* Current Event Allocations */}
      {eventAllocations.length === 0 ? (
        <EmptyState
          icon={<CheckCircle2 className="w-6 h-6" aria-hidden="true" />}
          title="Nenhum item alocado para este evento"
          description="Selecione acima louças, taças, rechauds e mobiliário para gerar o romaneio de saída."
        />
      ) : (
        <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="px-5 sm:px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h3 className="text-sm font-semibold text-slate-900">
              Itens Alocados — {currentEvent.title} ({formatDateBR(currentEvent.date)})
            </h3>
            <button
              type="button"
              onClick={() => setRomaneioPdfOpen(true)}
              className="h-9 px-3.5 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap self-start sm:self-auto"
            >
              <FileText className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
              Exportar Romaneio PDF
            </button>
          </div>

          <div className="divide-y divide-slate-100">
            {eventAllocations.map((alloc) => {
              const asset = assetMap.get(alloc.assetId);
              if (!asset) return null;
              const conflict = checkAssetOverbooking({
                asset,
                targetEvent: currentEvent,
                requestedQuantity: alloc.quantity,
                allEvents: activeEvents,
                allAllocations: allocations,
              });

              return (
                <div
                  key={alloc.id}
                  className="px-5 sm:px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-semibold text-slate-900">{asset.name}</p>
                      {conflict ? (
                        <StatusBadge
                          label={`Conflito: faltam ${conflict.shortage} un`}
                          tone="danger"
                        />
                      ) : (
                        <StatusBadge label="Disponível" tone="success" />
                      )}
                    </div>
                    <p className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
                      SKU {asset.sku} · Reservado: {alloc.quantity} un (de {asset.totalQuantity} un)
                    </p>
                  </div>

                  <div className="flex items-center justify-end gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onRemoveAllocation(alloc.id)}
                      aria-label={`Remover reserva de ${asset.name}`}
                      className="h-9 px-3 rounded-lg border border-slate-200 hover:bg-red-50 text-red-600 text-xs font-medium inline-flex items-center gap-1.5"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      Liberar Reserva
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <PdfReportModal
        open={romaneioPdfOpen}
        onClose={() => setRomaneioPdfOpen(false)}
        title={`Romaneio de Carga/Descarga & Devolução — ${currentEvent.title}`}
        subtitle={`Evento em ${formatDateBR(currentEvent.date)} · ${eventAllocations.length} item(ns) alocado(s)`}
        documentCategory="Logística & Controle de Acervo"
        referencePrefix="ROM"
        fileName={`Romaneio-Acervo-${currentEvent.title}-${currentEvent.date}`}
        company={activeCompany}
      >
        <AcervoRomaneioPdfTemplate
          event={currentEvent}
          clientName={clients.find((c) => c.id === currentEvent.clientId)?.name}
          assets={assets}
          allocations={eventAllocations}
        />
      </PdfReportModal>
    </div>
  );
}
