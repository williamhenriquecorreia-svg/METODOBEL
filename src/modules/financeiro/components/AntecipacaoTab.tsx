import { useMemo, useState } from 'react';
import {
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  Clock,
  ShieldCheck,
  Sparkles,
  Wallet,
} from 'lucide-react';
import { BrandLogo, EmptyState, StatusBadge } from '../../../components/ui';
import { BRAND_CONFIG } from '../../../config/brand';
import { formatCurrencyBRL, formatDateBR } from '../../../utils/formatters';
import {
  calculateAnticipationSimulation,
  PAYMENT_METHOD_LABELS,
} from '../financeCalculations';
import type { AnticipationRequest, FinancialCharge } from '../types';

interface AntecipacaoTabProps {
  charges: FinancialCharge[];
  anticipationRequests: AnticipationRequest[];
  referenceDateIso: string;
  onCreateRequest: (payload: {
    chargeIds: string[];
    chargeDescriptions: string[];
    grossAmount: number;
    advanceFeeAmount: number;
    platformSpreadAmount: number;
    totalFeeAmount: number;
    netAmount: number;
  }) => Promise<void>;
  onSimulateApprove: (requestId: string) => Promise<void>;
}

export function AntecipacaoTab({
  charges,
  anticipationRequests,
  referenceDateIso,
  onCreateRequest,
  onSimulateApprove,
}: AntecipacaoTabProps) {
  const alreadyRequestedIds = useMemo(() => {
    const set = new Set<string>();
    for (const req of anticipationRequests) {
      for (const id of req.chargeIds) set.add(id);
    }
    return set;
  }, [anticipationRequests]);

  // Parcelas futuras pendentes elegíveis à antecipação
  const eligibleCharges = useMemo(
    () =>
      charges
        .filter((c) => c.status === 'PENDENTE' && !alreadyRequestedIds.has(c.id))
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
    [charges, alreadyRequestedIds]
  );

  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    eligibleCharges.slice(0, 2).map((c) => c.id)
  );
  const [isSubmitting, setIsSubmitting] = useState(false);

  const validSelectedIds = useMemo(
    () => selectedIds.filter((id) => eligibleCharges.some((c) => c.id === id)),
    [selectedIds, eligibleCharges]
  );

  const selectedCharges = useMemo(
    () => eligibleCharges.filter((c) => validSelectedIds.includes(c.id)),
    [eligibleCharges, validSelectedIds]
  );

  const simulation = useMemo(
    () => calculateAnticipationSimulation(selectedCharges, referenceDateIso),
    [selectedCharges, referenceDateIso]
  );

  const toggleCharge = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const toggleSelectAll = () => {
    if (validSelectedIds.length === eligibleCharges.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(eligibleCharges.map((c) => c.id));
    }
  };

  const handleSubmit = async () => {
    if (selectedCharges.length === 0) return;
    setIsSubmitting(true);
    try {
      await onCreateRequest({
        chargeIds: selectedCharges.map((c) => c.id),
        chargeDescriptions: selectedCharges.map((c) => c.description),
        grossAmount: simulation.grossTotal,
        advanceFeeAmount: simulation.advanceFeeAmount,
        platformSpreadAmount: simulation.platformSpreadAmount,
        totalFeeAmount: simulation.totalFeeAmount,
        netAmount: simulation.netDepositAmount,
      });
      setSelectedIds([]);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Main Grid: Eligible Installments + Real-Time Simulator */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <section className="xl:col-span-7 bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Parcelas Futuras Elegíveis para Antecipação
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Selecione quais recebíveis pendentes deseja trazer para o caixa em até 24h úteis.
              </p>
            </div>
            {eligibleCharges.length > 0 && (
              <button
                type="button"
                onClick={toggleSelectAll}
                className="min-h-[36px] px-3 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700"
              >
                {validSelectedIds.length === eligibleCharges.length
                  ? 'Desmarcar todas'
                  : 'Selecionar todas'}
              </button>
            )}
          </div>

          {eligibleCharges.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={<CalendarClock className="w-6 h-6" aria-hidden="true" />}
                title="Nenhuma parcela futura disponível agora"
                description="Todas as cobranças pendentes já foram antecipadas ou quitadas. Novas parcelas criadas aparecerão automaticamente aqui."
              />
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {eligibleCharges.map((chg) => {
                const checked = validSelectedIds.includes(chg.id);
                return (
                  <label
                    key={chg.id}
                    className={`p-4 sm:px-5 flex items-center justify-between gap-3 cursor-pointer transition-colors ${
                      checked ? 'bg-amber-50/50' : 'hover:bg-slate-50/70'
                    }`}
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleCharge(chg.id)}
                        className="mt-1 h-5 w-5 rounded border-slate-300 accent-amber-600 shrink-0"
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 truncate">
                          {chg.description}
                        </p>
                        <p className="text-xs text-slate-500 mt-0.5">
                          {chg.clientName} · Venc.{' '}
                          <span className="font-mono tabular-nums">{formatDateBR(chg.dueDate)}</span>{' '}
                          · {PAYMENT_METHOD_LABELS[chg.method]}
                          {chg.installmentTotal > 1
                            ? ` (${chg.installmentNumber}/${chg.installmentTotal})`
                            : ''}
                        </p>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <p className="font-mono tabular-nums text-sm font-semibold text-slate-900">
                        {formatCurrencyBRL(chg.grossAmount)}
                      </p>
                      <p className="text-[11px] text-slate-500">Valor bruto</p>
                    </div>
                  </label>
                );
              })}
            </div>
          )}
        </section>

        {/* Simulator Panel */}
        <aside className="xl:col-span-5 bg-zinc-950 text-white rounded-2xl p-5 sm:p-6 space-y-5">
          <div className="flex items-start justify-between gap-2">
            <div className="space-y-1.5">
              <BrandLogo variant="pay" surface="dark" size="sm" />
              <p className="text-xs font-medium text-amber-400 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                Simulador de Antecipação
              </p>
              <h3 className="text-lg font-semibold text-white">
                Crédito na conta em até 24h
              </h3>
            </div>
            <Wallet className="w-5 h-5 text-amber-400 shrink-0" aria-hidden="true" />
          </div>

          <div className="space-y-3 pt-2 border-t border-zinc-800 text-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="text-zinc-400">
                Valor Bruto ({simulation.selectedCount}{' '}
                {simulation.selectedCount === 1 ? 'parcela' : 'parcelas'})
              </span>
              <span className="font-mono tabular-nums font-semibold text-white">
                {formatCurrencyBRL(simulation.grossTotal)}
              </span>
            </div>

            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-zinc-400">
                Taxa de Antecipação ({simulation.monthlyRatePercent.toFixed(2).replace('.', ',')}%
                a.m. · média {simulation.averageDaysToMaturity} dias)
              </span>
              <span className="font-mono tabular-nums text-amber-300">
                - {formatCurrencyBRL(simulation.advanceFeeAmount)}
              </span>
            </div>

            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-zinc-400">
                Spread {BRAND_CONFIG.payName} (
                {simulation.platformSpreadPercent.toFixed(2).replace('.', ',')}%)
              </span>
              <span className="font-mono tabular-nums text-amber-300">
                - {formatCurrencyBRL(simulation.platformSpreadAmount)}
              </span>
            </div>

            <div className="pt-3 border-t border-zinc-800 flex items-end justify-between gap-2">
              <div>
                <p className="text-xs text-zinc-400">Valor Líquido na Conta em até 24h</p>
                <p
                  data-testid="anticipation-net-amount"
                  className="font-mono tabular-nums text-2xl sm:text-3xl font-semibold text-emerald-400 mt-0.5"
                >
                  {formatCurrencyBRL(simulation.netDepositAmount)}
                </p>
              </div>
              {simulation.effectiveFeePercent > 0 && (
                <span className="text-[11px] font-mono tabular-nums text-zinc-400">
                  Custo total {simulation.effectiveFeePercent.toFixed(2).replace('.', ',')}%
                </span>
              )}
            </div>
          </div>

          <button
            type="button"
            disabled={selectedCharges.length === 0 || isSubmitting}
            onClick={handleSubmit}
            className="w-full min-h-[48px] px-5 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-45 text-zinc-950 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
          >
            <span>
              {isSubmitting ? 'Registrando solicitação...' : 'Solicitar Antecipação Agora'}
            </span>
            {!isSubmitting && <ArrowRight className="w-4 h-4" aria-hidden="true" />}
          </button>

          <p className="text-[11px] text-zinc-400 leading-relaxed flex items-start gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              Operação sujeita à validação da subconta bancária vinculada. Sem burocracia e com
              liquidação direta na conta do buffet.
            </span>
          </p>
        </aside>
      </div>

      {/* History of Requests */}
      <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm sm:text-base font-semibold text-slate-900">
              Histórico de Solicitações de Antecipação
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Acompanhe solicitações em análise ou aprovadas (modo simulação disponível).
            </p>
          </div>
          <span className="font-mono tabular-nums text-xs text-slate-500">
            {anticipationRequests.length}{' '}
            {anticipationRequests.length === 1 ? 'registro' : 'registros'}
          </span>
        </div>

        {anticipationRequests.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">
            Nenhuma antecipação solicitada ainda. Selecione uma ou mais parcelas acima para simular
            e enviar sua primeira solicitação.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {anticipationRequests.map((req) => (
              <div
                key={req.id}
                className="p-4 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge
                      label={req.status === 'APROVADA' ? 'Aprovada · Liquidada' : 'Em Análise'}
                      tone={req.status === 'APROVADA' ? 'success' : 'warning'}
                    />
                    <span className="text-xs text-slate-500 font-mono tabular-nums">
                      {req.chargeIds.length}{' '}
                      {req.chargeIds.length === 1 ? 'parcela' : 'parcelas'} · Solicitado em{' '}
                      {formatDateBR(req.requestedAt.slice(0, 10))}
                    </span>
                  </div>
                  <p className="text-xs text-slate-700 truncate">
                    {req.chargeDescriptions.join(' · ')}
                  </p>
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-4 shrink-0">
                  <div className="sm:text-right">
                    <p className="font-mono tabular-nums text-sm font-semibold text-emerald-700">
                      Líquido {formatCurrencyBRL(req.netAmount)}
                    </p>
                    <p className="font-mono tabular-nums text-[11px] text-slate-500">
                      Bruto {formatCurrencyBRL(req.grossAmount)} · Taxa{' '}
                      {formatCurrencyBRL(req.totalFeeAmount)}
                    </p>
                  </div>

                  {req.status === 'EM_ANALISE' ? (
                    <button
                      type="button"
                      onClick={() => onSimulateApprove(req.id)}
                      className="min-h-[38px] px-3 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-600 hover:text-white text-emerald-800 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                      Aprovar (Simulação)
                    </button>
                  ) : (
                    <span className="text-xs text-emerald-700 font-medium inline-flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                      Em conta
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
