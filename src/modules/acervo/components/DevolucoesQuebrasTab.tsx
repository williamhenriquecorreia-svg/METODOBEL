import React, { useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, ClipboardCheck, FileText } from 'lucide-react';
import { AcervoRomaneioPdfTemplate, PdfReportModal } from '../../../components/pdf';
import { EmptyState, Modal, StatusBadge } from '../../../components/ui';
import { useWorkspace } from '../../../contexts/WorkspaceContext';
import type { EventItem } from '../../../types';
import { formatCurrencyBRL, formatDateBR } from '../../../utils/formatters';
import { calculateBreakageLoss } from '../acervoEngine';
import type { AssetItem, EventAssetAllocation } from '../types';

interface DevolucoesQuebrasTabProps {
  events: EventItem[];
  assets: AssetItem[];
  allocations: EventAssetAllocation[];
  onRecordReturn: (input: {
    allocationId: string;
    brokenQuantity: number;
    notes?: string;
    deductFromStock?: boolean;
  }) => Promise<void>;
}

export function DevolucoesQuebrasTab({
  events,
  assets,
  allocations,
  onRecordReturn,
}: DevolucoesQuebrasTabProps) {
  const { activeCompany, clients } = useWorkspace();
  const eventMap = useMemo(() => new Map(events.map((e) => [e.id, e])), [events]);
  const assetMap = useMemo(() => new Map(assets.map((a) => [a.id, a])), [assets]);

  const [selectedEventId, setSelectedEventId] = useState<string>('ALL');
  const [pdfEventId, setPdfEventId] = useState<string | null>(null);
  const [modalAlloc, setModalAlloc] = useState<EventAssetAllocation | null>(null);
  const [brokenQtyInput, setBrokenQtyInput] = useState('0');
  const [notes, setNotes] = useState('');
  const [deductFromStock, setDeductFromStock] = useState(true);
  const [saving, setSaving] = useState(false);

  const filteredAllocations = useMemo(() => {
    return allocations.filter((al) => {
      if (selectedEventId !== 'ALL' && al.eventId !== selectedEventId) return false;
      return true;
    });
  }, [allocations, selectedEventId]);

  const totalLoss = useMemo(() => {
    return filteredAllocations.reduce((sum, al) => {
      const asset = assetMap.get(al.assetId);
      if (!asset || !al.brokenQuantity) return sum;
      return sum + calculateBreakageLoss(al.brokenQuantity, asset.replacementCost);
    }, 0);
  }, [filteredAllocations, assetMap]);

  const openModal = (alloc: EventAssetAllocation) => {
    setModalAlloc(alloc);
    setBrokenQtyInput(String(alloc.brokenQuantity || 0));
    setNotes(alloc.returnNotes || '');
    setDeductFromStock(true);
  };

  const modalAsset = modalAlloc ? assetMap.get(modalAlloc.assetId) : null;
  const parsedBroken = Math.min(
    modalAlloc?.quantity || 0,
    Math.max(0, Math.round(Number(brokenQtyInput) || 0))
  );
  const previewLoss = modalAsset
    ? calculateBreakageLoss(parsedBroken, modalAsset.replacementCost)
    : 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!modalAlloc) return;
    setSaving(true);
    try {
      await onRecordReturn({
        allocationId: modalAlloc.id,
        brokenQuantity: parsedBroken,
        notes,
        deductFromStock,
      });
      setModalAlloc(null);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Filter + Total Loss Summary */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white border border-slate-200 rounded-2xl p-5">
        <div className="flex-1 max-w-md">
          <label
            htmlFor="ret-event-filter"
            className="block text-xs font-medium text-slate-600 mb-1.5"
          >
            Filtrar Conferência por Evento
          </label>
          <select
            id="ret-event-filter"
            value={selectedEventId}
            onChange={(e) => setSelectedEventId(e.target.value)}
            className="w-full h-11 px-3.5 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
          >
            <option value="ALL">Todos os eventos com reservas ({allocations.length})</option>
            {events.map((ev) => (
              <option key={ev.id} value={ev.id}>
                {ev.title} ({formatDateBR(ev.date)})
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col sm:items-end gap-2">
          <div className="sm:text-right">
            <p className="text-xs text-slate-500">Prejuízo Acumulado de Quebras / Extravios</p>
            <p className="font-mono tabular-nums text-2xl font-semibold text-red-600 mt-0.5">
              {formatCurrencyBRL(totalLoss)}
            </p>
          </div>
          {filteredAllocations.length > 0 && (
            <button
              type="button"
              onClick={() => {
                const targetEvId =
                  selectedEventId !== 'ALL' ? selectedEventId : filteredAllocations[0]?.eventId;
                if (targetEvId) setPdfEventId(targetEvId);
              }}
              className="h-9 px-3.5 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap self-start sm:self-end"
            >
              <FileText className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
              Exportar Termo / Romaneio PDF
            </button>
          )}
        </div>
      </div>

      {filteredAllocations.length === 0 ? (
        <EmptyState
          icon={<ClipboardCheck className="w-6 h-6" aria-hidden="true" />}
          title="Nenhuma reserva para conferência"
          description="Aloque itens do acervo para um evento na aba anterior para registrar devoluções e quebras pós-festa."
        />
      ) : (
        <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden divide-y divide-slate-100">
          {filteredAllocations.map((al) => {
            const ev = eventMap.get(al.eventId);
            const asset = assetMap.get(al.assetId);
            if (!ev || !asset) return null;

            const hasReturn = typeof al.returnedAt === 'string';
            const broken = al.brokenQuantity || 0;
            const loss = calculateBreakageLoss(broken, asset.replacementCost);

            return (
              <div
                key={al.id}
                className="p-5 flex flex-col md:flex-row md:items-center justify-between gap-4"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-semibold text-slate-900">{asset.name}</p>
                    {!hasReturn ? (
                      <StatusBadge label="Aguardando retorno" tone="warning" />
                    ) : broken > 0 ? (
                      <StatusBadge label={`${broken} quebrado(s)/extraviado(s)`} tone="danger" />
                    ) : (
                      <StatusBadge label="Devolução 100% íntegra" tone="success" />
                    )}
                  </div>

                  <p className="text-xs text-slate-500">
                    Evento: <strong className="text-slate-700">{ev.title}</strong> ·{' '}
                    <span className="font-mono">{formatDateBR(ev.date)}</span>
                  </p>
                  <p className="text-xs text-slate-500 font-mono tabular-nums">
                    Saída: {al.quantity} un
                    {hasReturn ? ` · Retorno íntegro: ${al.returnedQuantity ?? al.quantity} un` : ''}
                    {broken > 0 ? ` · Prejuízo: ${formatCurrencyBRL(loss)}` : ''}
                  </p>
                  {al.returnNotes && (
                    <p className="text-xs text-slate-600 italic pt-0.5">{al.returnNotes}</p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => openModal(al)}
                  className="h-10 px-4 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center justify-center gap-1.5 whitespace-nowrap self-start md:self-auto"
                >
                  {hasReturn ? (
                    <>
                      <AlertCircle className="w-3.5 h-3.5 text-amber-600" aria-hidden="true" />
                      Atualizar Conferência
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                      Registrar Retorno / Quebras
                    </>
                  )}
                </button>
              </div>
            );
          })}
        </section>
      )}

      <Modal
        open={Boolean(modalAlloc && modalAsset)}
        title="Conferência Pós-Evento (Devolução & Quebras)"
        description={
          modalAsset
            ? `${modalAsset.name} · Saída original: ${modalAlloc?.quantity} un · Reposição unitária: ${formatCurrencyBRL(modalAsset.replacementCost)}`
            : ''
        }
        onClose={() => setModalAlloc(null)}
      >
        {modalAlloc && modalAsset && (
          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="brk-qty"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Quantidade Quebrada / Extraviada
                </label>
                <input
                  id="brk-qty"
                  type="number"
                  min={0}
                  max={modalAlloc.quantity}
                  value={brokenQtyInput}
                  onChange={(e) => setBrokenQtyInput(e.target.value)}
                  className="w-full h-10 px-3.5 rounded-lg border border-slate-300 font-mono text-sm text-slate-900"
                />
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
                <p className="text-[11px] text-slate-500">Prejuízo Calculado</p>
                <p className="font-mono tabular-nums text-lg font-semibold text-red-600 mt-0.5">
                  {formatCurrencyBRL(previewLoss)}
                </p>
              </div>
            </div>

            <div>
              <label htmlFor="brk-notes" className="block text-xs font-medium text-slate-700 mb-1.5">
                Observações da Conferência
              </label>
              <textarea
                id="brk-notes"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Ex: 3 taças quebradas no bar e 1 toalha manchada..."
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm text-slate-900"
              />
            </div>

            <label className="flex items-center gap-2.5 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={deductFromStock}
                onChange={(e) => setDeductFromStock(e.target.checked)}
                className="rounded border-slate-300 text-amber-600 focus:ring-amber-500"
              />
              Dar baixa automática das peças quebradas/extraviadas no estoque total
            </label>

            <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setModalAlloc(null)}
                className="h-10 px-4 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving}
                className="h-10 px-5 rounded-lg bg-zinc-900 hover:bg-zinc-800 disabled:opacity-60 text-white text-xs font-semibold"
              >
                {saving ? 'Registrando...' : 'Salvar Conferência'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {(() => {
        const pdfEvent = pdfEventId ? eventMap.get(pdfEventId) || null : null;
        const pdfAllocations = pdfEvent
          ? allocations.filter((al) => al.eventId === pdfEvent.id)
          : [];
        return (
          <PdfReportModal
            open={Boolean(pdfEvent)}
            onClose={() => setPdfEventId(null)}
            title={
              pdfEvent
                ? `Termo de Devolução & Quebras — ${pdfEvent.title}`
                : 'Termo de Devolução & Quebras'
            }
            subtitle={
              pdfEvent
                ? `Conferência de Acervo · ${formatDateBR(pdfEvent.date)} · ${pdfAllocations.length} item(ns)`
                : undefined
            }
            documentCategory="Termo de Devolução & Quebras"
            referencePrefix="DEV"
            fileName={pdfEvent ? `Termo-Acervo-${pdfEvent.title}-${pdfEvent.date}` : undefined}
            company={activeCompany}
          >
            {pdfEvent && (
              <AcervoRomaneioPdfTemplate
                event={pdfEvent}
                clientName={clients.find((c) => c.id === pdfEvent.clientId)?.name}
                assets={assets}
                allocations={pdfAllocations}
              />
            )}
          </PdfReportModal>
        );
      })()}
    </div>
  );
}
