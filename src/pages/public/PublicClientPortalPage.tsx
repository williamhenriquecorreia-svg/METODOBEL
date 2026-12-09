import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CalendarDays,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  Edit3,
  FileSignature,
  FileText,
  MapPin,
  MessageCircle,
  Plus,
  Printer,
  QrCode,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { BrandLogo, Modal, StatusBadge } from '../../components/ui';
import { BRAND_CONFIG } from '../../config/brand';
import { useToast } from '../../contexts/ToastContext';
import {
  buildWhatsAppLeadUrl,
  computeDaysUntilEvent,
  computePortalFinanceProgress,
  summarizePortalGuests,
} from '../../modules/comercial/comercialEngine';
import type {
  GuestKind,
  PortalGuest,
  PublicPortalSnapshot,
} from '../../modules/comercial/types';
import { PAYMENT_METHOD_LABELS } from '../../modules/financeiro/financeCalculations';
import type { ChargeStatus, FinancialCharge } from '../../modules/financeiro/types';
import { ContractA4Preview } from '../../modules/juridico/components/ContractA4Preview';
import { getContractStatusMeta } from '../../modules/juridico/contractEngine';
import type { ContractAddendum, LegalContract } from '../../modules/juridico/types';
import { comercialService } from '../../services/comercialService';
import {
  formatCurrencyBRL,
  formatDateBR,
  getEventStatusLabel,
} from '../../utils/formatters';

interface PublicClientPortalPageProps {
  token: string;
}

type PortalTab = 'financeiro' | 'documentos' | 'convidados';

const REFERENCE_DATE_ISO = '2026-12-07';

const CHARGE_STATUS_META: Record<
  ChargeStatus,
  { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' }
> = {
  PAGO: { label: 'Pago', tone: 'success' },
  PENDENTE: { label: 'Pendente', tone: 'warning' },
  VENCIDO: { label: 'Vencido', tone: 'danger' },
  CANCELADO: { label: 'Cancelado', tone: 'neutral' },
};

function navigateInternal(path: string) {
  window.history.pushState({}, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function SimulatedQrCodeSvg({ seed }: { seed: string }) {
  const cells: boolean[] = [];
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let v = Math.abs(h) || 1337;
  for (let r = 0; r < 11; r++) {
    for (let c = 0; c < 11; c++) {
      const inCorner =
        (r < 3 && c < 3) || (r < 3 && c >= 8) || (r >= 8 && c < 3);
      if (inCorner) {
        cells.push(true);
      } else {
        v = (v * 1664525 + 1013904223) >>> 0;
        cells.push((v & 3) !== 0);
      }
    }
  }

  return (
    <svg
      viewBox="0 0 110 110"
      className="w-36 h-36 rounded-lg border border-slate-200 bg-white p-2 shrink-0"
      role="img"
      aria-label="QR Code Pix para pagamento da parcela"
    >
      {cells.map((filled, idx) => {
        if (!filled) return null;
        const r = Math.floor(idx / 11);
        const c = idx % 11;
        return (
          <rect
            key={idx}
            x={c * 10 + 1}
            y={r * 10 + 1}
            width={8.5}
            height={8.5}
            rx={1.2}
            fill="#09090b"
          />
        );
      })}
    </svg>
  );
}

export function PublicClientPortalPage({ token }: PublicClientPortalPageProps) {
  const { showToast } = useToast();

  const [snapshot, setSnapshot] = useState<PublicPortalSnapshot | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [activeTab, setActiveTab] = useState<PortalTab>('financeiro');

  // 2ª via Pix / Boleto Modal
  const [selectedCharge, setSelectedCharge] = useState<FinancialCharge | null>(null);

  // Document A4 Preview Modal
  const [previewDoc, setPreviewDoc] = useState<
    | { kind: 'CONTRACT'; item: LegalContract }
    | { kind: 'ADDENDUM'; item: ContractAddendum }
    | null
  >(null);

  // Guest form state (Add / Edit)
  const [editingGuestId, setEditingGuestId] = useState<string | null>(null);
  const [guestName, setGuestName] = useState('');
  const [guestKind, setGuestKind] = useState<GuestKind>('ADULTO');
  const [guestDietary, setGuestDietary] = useState('');
  const [guestConfirmed, setGuestConfirmed] = useState(true);
  const [savingGuest, setSavingGuest] = useState(false);

  const loadSnapshot = async () => {
    setIsLoading(true);
    setNotFound(false);
    try {
      const data = await comercialService.getPublicPortalSnapshotByToken(token);
      if (!data) {
        setNotFound(true);
        setSnapshot(null);
      } else {
        setSnapshot(data);
      }
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadSnapshot();
  }, [token]);

  const countdown = useMemo(() => {
    if (!snapshot) return { daysRemaining: 0, label: '' };
    return computeDaysUntilEvent(snapshot.event.date, REFERENCE_DATE_ISO);
  }, [snapshot]);

  const financeProgress = useMemo(() => {
    if (!snapshot) {
      return { totalScheduled: 0, paidAmount: 0, remainingAmount: 0, progressPercent: 0 };
    }
    return computePortalFinanceProgress(snapshot.charges);
  }, [snapshot]);

  const guestsSummary = useMemo(() => {
    if (!snapshot) return { total: 0, adults: 0, children: 0, confirmed: 0 };
    return summarizePortalGuests(snapshot.portal.guestsList);
  }, [snapshot]);

  const handleCopy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Clipboard fallback ignored in restricted headless contexts
    }
    showToast(`${label} copiado!`, { variant: 'success' });
  };

  const resetGuestForm = () => {
    setEditingGuestId(null);
    setGuestName('');
    setGuestKind('ADULTO');
    setGuestDietary('');
    setGuestConfirmed(true);
  };

  const handleEditGuest = (guest: PortalGuest) => {
    setEditingGuestId(guest.id);
    setGuestName(guest.name);
    setGuestKind(guest.kind);
    setGuestDietary(guest.dietaryNotes || '');
    setGuestConfirmed(guest.confirmed);
  };

  const handleSaveGuest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!snapshot) return;
    if (guestName.trim().length < 2) {
      showToast('Informe o nome do convidado.', { variant: 'warning' });
      return;
    }
    setSavingGuest(true);
    try {
      const result = await comercialService.upsertPortalGuest(token, {
        id: editingGuestId || undefined,
        name: guestName.trim(),
        kind: guestKind,
        dietaryNotes: guestDietary.trim() || undefined,
        confirmed: guestConfirmed,
      });
      setSnapshot((prev) =>
        prev
          ? {
              ...prev,
              portal: result.portal,
              event: {
                ...prev.event,
                guests: result.updatedEventGuestsCount,
              },
            }
          : prev
      );
      showToast(
        editingGuestId
          ? 'Convidado atualizado e contagem sincronizada com o buffet.'
          : 'Convidado adicionado e contagem sincronizada com o buffet.',
        { variant: 'success' }
      );
      resetGuestForm();
    } finally {
      setSavingGuest(false);
    }
  };

  const handleToggleGuestConfirmed = async (guest: PortalGuest) => {
    if (!snapshot) return;
    const result = await comercialService.upsertPortalGuest(token, {
      id: guest.id,
      name: guest.name,
      kind: guest.kind,
      dietaryNotes: guest.dietaryNotes,
      confirmed: !guest.confirmed,
    });
    setSnapshot((prev) =>
      prev
        ? {
            ...prev,
            portal: result.portal,
            event: {
              ...prev.event,
              guests: result.updatedEventGuestsCount,
            },
          }
        : prev
    );
  };

  const handleRemoveGuest = async (guestId: string) => {
    if (!snapshot) return;
    const result = await comercialService.removePortalGuest(token, guestId);
    setSnapshot((prev) =>
      prev
        ? {
            ...prev,
            portal: result.portal,
            event: {
              ...prev.event,
              guests: result.updatedEventGuestsCount,
            },
          }
        : prev
    );
    if (editingGuestId === guestId) {
      resetGuestForm();
    }
    showToast('Convidado removido da lista.', { variant: 'info' });
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="text-center space-y-3">
          <div className="w-12 h-12 mx-auto rounded-xl bg-zinc-950 flex items-center justify-center">
            <BrandLogo variant="icon" surface="dark" size="sm" />
          </div>
          <p className="text-sm font-medium text-slate-600">
            Abrindo seu Portal Exclusivo do Cliente...
          </p>
        </div>
      </div>
    );
  }

  if (notFound || !snapshot) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-4">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-red-50 text-red-600 flex items-center justify-center">
            <AlertCircle className="w-6 h-6" aria-hidden="true" />
          </div>
          <h1 className="text-lg font-semibold text-slate-900">Portal do evento não encontrado</h1>
          <p className="text-sm text-slate-500 leading-relaxed">
            O código deste portal não corresponde a um evento ativo neste dispositivo. Verifique o
            link enviado pelo buffet.
          </p>
          <button
            type="button"
            onClick={() => navigateInternal('/clientes-eventos')}
            className="min-h-[44px] px-5 rounded-xl bg-zinc-950 hover:bg-zinc-800 text-white text-sm font-semibold inline-flex items-center gap-2"
          >
            <ArrowLeft className="w-4 h-4 text-amber-400" aria-hidden="true" />
            Ir para {BRAND_CONFIG.name}
          </button>
        </div>
      </div>
    );
  }

  const { portal, event, charges, contracts, addenda } = snapshot;

  const whatsappUrl = buildWhatsAppLeadUrl({
    phone: portal.companyWhatsapp,
    clientName: portal.clientName,
    companyName: portal.companyDisplayName,
    eventType: event.eventType,
    desiredDate: event.date,
  });

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Compact Sticky App Header */}
      <header className="no-print sticky top-0 z-30 bg-zinc-950 text-white border-b border-zinc-800">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-zinc-900 border border-zinc-800 flex items-center justify-center shrink-0">
              <BrandLogo variant="icon" surface="dark" size="sm" />
            </div>
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-semibold text-white truncate">
                {portal.companyDisplayName}
              </p>
              <p className="text-[11px] text-zinc-400 truncate">
                Portal do Cliente · {portal.clientName}
              </p>
            </div>
          </div>

          <a
            href={whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-[36px] px-3 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-medium text-emerald-300 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Concierge WhatsApp</span>
            <span className="sm:hidden">WhatsApp</span>
          </a>
        </div>
      </header>

      <main className="no-print max-w-4xl mx-auto px-4 sm:px-6 py-5 sm:py-8 space-y-5">
        {/* Hero Countdown Card */}
        <section className="bg-zinc-950 text-white rounded-2xl p-5 sm:p-7 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
            <div className="space-y-1.5 min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
                <span>{event.eventType}</span>
                <span aria-hidden="true">·</span>
                <StatusBadge
                  label={getEventStatusLabel(event.status)}
                  tone={event.status === 'CANCELADO' ? 'danger' : 'success'}
                />
              </div>
              <h1 className="text-xl sm:text-2xl font-semibold text-white leading-snug">
                {event.title}
              </h1>
            </div>

            <div className="bg-amber-500/15 border border-amber-400/30 rounded-xl px-4 py-3 shrink-0 sm:text-right">
              <p className="text-[11px] text-amber-300 font-medium">Contagem Regressiva</p>
              <p
                data-testid="portal-countdown"
                className="text-sm sm:text-base font-semibold text-white mt-0.5"
              >
                {countdown.label}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-4 border-t border-zinc-800 text-xs text-zinc-300">
            <div className="flex items-center gap-2">
              <CalendarDays className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
              <span className="font-mono tabular-nums">{formatDateBR(event.date)}</span>
            </div>
            <div className="flex items-center gap-2 min-w-0">
              <MapPin className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
              <span className="truncate">{event.venue}</span>
            </div>
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
              <span
                data-testid="portal-event-guests-count"
                className="font-mono tabular-nums font-semibold text-white"
              >
                {event.guests} convidados
              </span>
            </div>
          </div>
        </section>

        {/* Mobile-First App Tabs */}
        <nav
          aria-label="Seções do Portal do Cliente"
          className="grid grid-cols-3 gap-1.5 p-1 bg-slate-200/80 rounded-xl"
          role="tablist"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'financeiro'}
            onClick={() => setActiveTab('financeiro')}
            className={`min-h-[44px] px-2 sm:px-4 rounded-lg text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 transition-colors ${
              activeTab === 'financeiro'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <CreditCard className="w-4 h-4 shrink-0 text-amber-600" aria-hidden="true" />
            <span>Financeiro</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'documentos'}
            onClick={() => setActiveTab('documentos')}
            className={`min-h-[44px] px-2 sm:px-4 rounded-lg text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 transition-colors ${
              activeTab === 'documentos'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <FileText className="w-4 h-4 shrink-0 text-amber-600" aria-hidden="true" />
            <span className="truncate">Contratos</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'convidados'}
            onClick={() => setActiveTab('convidados')}
            className={`min-h-[44px] px-2 sm:px-4 rounded-lg text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 transition-colors ${
              activeTab === 'convidados'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Users className="w-4 h-4 shrink-0 text-amber-600" aria-hidden="true" />
            <span className="truncate">Convidados ({portal.guestsList.length})</span>
          </button>
        </nav>

        {/* TAB 1: FINANCEIRO */}
        {activeTab === 'financeiro' && (
          <section aria-label="Resumo financeiro e parcelas" className="space-y-4">
            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <p className="text-xs text-slate-500">Progresso dos Pagamentos</p>
                  <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900 mt-0.5">
                    {financeProgress.progressPercent}% quitado
                  </p>
                </div>
                <p className="text-xs text-slate-500 font-mono tabular-nums">
                  Total programado:{' '}
                  <strong className="text-slate-900">
                    {formatCurrencyBRL(
                      financeProgress.totalScheduled > 0
                        ? financeProgress.totalScheduled
                        : event.estimatedValue
                    )}
                  </strong>
                </p>
              </div>

              <div
                className="w-full h-3 rounded-full bg-slate-100 overflow-hidden"
                role="progressbar"
                aria-valuenow={financeProgress.progressPercent}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <div
                  className="h-full bg-emerald-600 rounded-full transition-all duration-300"
                  style={{ width: `${financeProgress.progressPercent}%` }}
                />
              </div>

              <div className="grid grid-cols-2 gap-3 pt-2">
                <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200">
                  <p className="text-xs text-emerald-800">Valor Pago</p>
                  <p className="font-mono tabular-nums text-base sm:text-lg font-semibold text-emerald-900 mt-0.5">
                    {formatCurrencyBRL(financeProgress.paidAmount)}
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <p className="text-xs text-slate-600">Saldo Restante</p>
                  <p className="font-mono tabular-nums text-base sm:text-lg font-semibold text-slate-900 mt-0.5">
                    {formatCurrencyBRL(financeProgress.remainingAmount)}
                  </p>
                </div>
              </div>
            </div>

            {charges.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-2xl p-6 text-center space-y-2">
                <p className="text-sm font-semibold text-slate-900">
                  Nenhuma parcela emitida no momento
                </p>
                <p className="text-xs text-slate-500">
                  Assim que o buffet lançar suas parcelas via Pix ou Boleto, você poderá retirar a
                  2ª via por aqui.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {charges.map((charge) => {
                  const meta = CHARGE_STATUS_META[charge.status];
                  const canOpenSecondCopy =
                    charge.status === 'PENDENTE' || charge.status === 'VENCIDO';
                  return (
                    <article
                      key={charge.id}
                      className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <StatusBadge label={meta.label} tone={meta.tone} />
                          <span className="text-xs text-slate-500 font-mono tabular-nums">
                            Venc. {formatDateBR(charge.dueDate)} ·{' '}
                            {PAYMENT_METHOD_LABELS[charge.method]}
                          </span>
                        </div>
                        <p className="text-sm font-semibold text-slate-900">{charge.description}</p>
                        <p className="text-xs text-slate-500 font-mono">
                          Ref. {charge.gatewayChargeId}
                        </p>
                      </div>

                      <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                        <div className="sm:text-right">
                          <p className="font-mono tabular-nums text-base font-semibold text-slate-900">
                            {formatCurrencyBRL(charge.grossAmount)}
                          </p>
                          {charge.paidAt && (
                            <p className="text-[11px] text-emerald-700 font-mono">
                              Pago em {formatDateBR(charge.paidAt)}
                            </p>
                          )}
                        </div>

                        {canOpenSecondCopy && (
                          <button
                            type="button"
                            onClick={() => setSelectedCharge(charge)}
                            className="min-h-[44px] px-4 rounded-xl bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                          >
                            <QrCode className="w-4 h-4 text-amber-400" aria-hidden="true" />
                            2ª Via Pix / Boleto
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* TAB 2: CONTRATO & DOCUMENTOS */}
        {activeTab === 'documentos' && (
          <section aria-label="Contrato e termos aditivos" className="space-y-4">
            {contracts.length === 0 && addenda.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-2xl p-6 text-center space-y-2">
                <p className="text-sm font-semibold text-slate-900">
                  Nenhum contrato publicado ainda
                </p>
                <p className="text-xs text-slate-500">
                  Quando o buffet disponibilizar seu contrato ou aditivo contratual, você poderá
                  ler e assinar eletronicamente por aqui.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {contracts.map((contract) => {
                  const meta = getContractStatusMeta(contract.status);
                  const awaitingSignature = contract.status === 'AGUARDANDO_ASSINATURA';
                  return (
                    <article
                      key={contract.id}
                      className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                          <span className="font-mono">{contract.code}</span>
                          <span aria-hidden="true">·</span>
                          <span>Contrato Principal</span>
                          <StatusBadge label={meta.label} tone={meta.tone} />
                        </div>
                        <h2 className="text-sm sm:text-base font-semibold text-slate-900">
                          {contract.title}
                        </h2>
                        <p className="text-xs text-slate-500 font-mono tabular-nums">
                          Valor total: {formatCurrencyBRL(contract.totalValue)}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => setPreviewDoc({ kind: 'CONTRACT', item: contract })}
                          className="min-h-[44px] px-4 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5"
                        >
                          <FileText className="w-4 h-4 text-slate-500" aria-hidden="true" />
                          Visualizar A4 / PDF
                        </button>

                        {awaitingSignature && contract.signatureToken && (
                          <button
                            type="button"
                            onClick={() => navigateInternal(`/assinar/${contract.signatureToken}`)}
                            className="min-h-[44px] px-4 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                          >
                            <FileSignature className="w-4 h-4" aria-hidden="true" />
                            Assinar Agora
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}

                {addenda.map((addendum) => {
                  const meta = getContractStatusMeta(addendum.status);
                  const awaitingSignature = addendum.status === 'AGUARDANDO_ASSINATURA';
                  return (
                    <article
                      key={addendum.id}
                      className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                          <span className="font-mono">
                            {addendum.contractCode} · Aditivo #{addendum.number}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>Termo Aditivo</span>
                          <StatusBadge label={meta.label} tone={meta.tone} />
                        </div>
                        <h2 className="text-sm sm:text-base font-semibold text-slate-900">
                          {addendum.title}
                        </h2>
                        <p className="text-xs text-slate-500 font-mono tabular-nums">
                          Acréscimo: {formatCurrencyBRL(addendum.additionalValue)}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => setPreviewDoc({ kind: 'ADDENDUM', item: addendum })}
                          className="min-h-[44px] px-4 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5"
                        >
                          <FileText className="w-4 h-4 text-slate-500" aria-hidden="true" />
                          Visualizar A4 / PDF
                        </button>

                        {awaitingSignature && addendum.signatureToken && (
                          <button
                            type="button"
                            onClick={() => navigateInternal(`/assinar/${addendum.signatureToken}`)}
                            className="min-h-[44px] px-4 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                          >
                            <FileSignature className="w-4 h-4" aria-hidden="true" />
                            Assinar Agora
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* TAB 3: LISTA DE CONVIDADOS */}
        {activeTab === 'convidados' && (
          <section aria-label="Lista de convidados do evento" className="space-y-4">
            {/* Summary Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="bg-white border border-slate-200 rounded-xl p-3.5">
                <p className="text-xs text-slate-500">Total na Lista</p>
                <p className="font-mono tabular-nums text-lg font-semibold text-slate-900 mt-0.5">
                  {guestsSummary.total}
                </p>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-3.5">
                <p className="text-xs text-slate-500">Adultos</p>
                <p className="font-mono tabular-nums text-lg font-semibold text-slate-900 mt-0.5">
                  {guestsSummary.adults}
                </p>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-3.5">
                <p className="text-xs text-slate-500">Crianças</p>
                <p className="font-mono tabular-nums text-lg font-semibold text-amber-700 mt-0.5">
                  {guestsSummary.children}
                </p>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-3.5">
                <p className="text-xs text-slate-500">Confirmados</p>
                <p className="font-mono tabular-nums text-lg font-semibold text-emerald-700 mt-0.5">
                  {guestsSummary.confirmed}
                </p>
              </div>
            </div>

            {/* Add / Edit Guest Form */}
            <form
              onSubmit={handleSaveGuest}
              className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm sm:text-base font-semibold text-slate-900 flex items-center gap-2">
                  <UserPlus className="w-4 h-4 text-amber-600" aria-hidden="true" />
                  {editingGuestId ? 'Editar Convidado' : 'Adicionar Convidado'}
                </h2>
                {editingGuestId && (
                  <button
                    type="button"
                    onClick={resetGuestForm}
                    className="text-xs font-medium text-slate-500 hover:text-slate-800"
                  >
                    Cancelar edição
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-5">
                  <label
                    htmlFor="portal-guest-name"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Nome do Convidado
                  </label>
                  <input
                    id="portal-guest-name"
                    type="text"
                    value={guestName}
                    onChange={(e) => setGuestName(e.target.value)}
                    placeholder="Ex: Juliana Martins"
                    className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:border-amber-600"
                  />
                </div>

                <div className="sm:col-span-3">
                  <span className="block text-xs font-medium text-slate-700 mb-1">
                    Faixa Etária
                  </span>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setGuestKind('ADULTO')}
                      className={`h-11 rounded-xl text-xs font-semibold border transition-colors ${
                        guestKind === 'ADULTO'
                          ? 'bg-zinc-950 border-zinc-950 text-white'
                          : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      Adulto
                    </button>
                    <button
                      type="button"
                      onClick={() => setGuestKind('CRIANCA')}
                      className={`h-11 rounded-xl text-xs font-semibold border transition-colors ${
                        guestKind === 'CRIANCA'
                          ? 'bg-zinc-950 border-zinc-950 text-white'
                          : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      Criança
                    </button>
                  </div>
                </div>

                <div className="sm:col-span-4">
                  <label
                    htmlFor="portal-guest-dietary"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Restrição / Obs. (opcional)
                  </label>
                  <input
                    id="portal-guest-dietary"
                    type="text"
                    value={guestDietary}
                    onChange={(e) => setGuestDietary(e.target.value)}
                    placeholder="Ex: Sem lactose, vegetariano..."
                    className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:border-amber-600"
                  />
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                <label className="inline-flex items-center gap-2.5 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={guestConfirmed}
                    onChange={(e) => setGuestConfirmed(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 accent-amber-600"
                  />
                  Presença já confirmada
                </label>

                <button
                  type="submit"
                  disabled={savingGuest}
                  className="min-h-[44px] px-5 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  {savingGuest
                    ? 'Sincronizando...'
                    : editingGuestId
                      ? 'Salvar Convidado'
                      : 'Adicionar à Lista'}
                </button>
              </div>
            </form>

            {/* Guests List */}
            {portal.guestsList.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-2xl p-6 text-center space-y-1.5">
                <p className="text-sm font-semibold text-slate-900">
                  Sua lista de convidados está vazia
                </p>
                <p className="text-xs text-slate-500">
                  Adicione adultos e crianças acima — o número de convidados do evento será
                  atualizado automaticamente para o buffet.
                </p>
              </div>
            ) : (
              <div className="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-100 overflow-hidden">
                {portal.guestsList.map((guest) => (
                  <div
                    key={guest.id}
                    className="p-4 flex items-center justify-between gap-3 hover:bg-slate-50/70"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold text-slate-900 truncate">
                          {guest.name}
                        </p>
                        <StatusBadge
                          label={guest.kind === 'CRIANCA' ? 'Criança' : 'Adulto'}
                          tone={guest.kind === 'CRIANCA' ? 'warning' : 'neutral'}
                        />
                        <StatusBadge
                          label={guest.confirmed ? 'Confirmado' : 'Pendente'}
                          tone={guest.confirmed ? 'success' : 'neutral'}
                        />
                      </div>
                      {guest.dietaryNotes && (
                        <p className="text-xs text-slate-500">Obs.: {guest.dietaryNotes}</p>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleToggleGuestConfirmed(guest)}
                        aria-label={`Alternar confirmação de ${guest.name}`}
                        title={guest.confirmed ? 'Marcar como pendente' : 'Confirmar presença'}
                        className={`min-h-[38px] min-w-[38px] rounded-lg border flex items-center justify-center transition-colors ${
                          guest.confirmed
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                            : 'bg-white border-slate-200 text-slate-500 hover:bg-slate-100'
                        }`}
                      >
                        <Check className="w-4 h-4" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleEditGuest(guest)}
                        aria-label={`Editar convidado ${guest.name}`}
                        className="min-h-[38px] min-w-[38px] rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-600 flex items-center justify-center"
                      >
                        <Edit3 className="w-4 h-4" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveGuest(guest.id)}
                        aria-label={`Remover convidado ${guest.name}`}
                        className="min-h-[38px] min-w-[38px] rounded-lg border border-slate-200 hover:border-red-200 hover:bg-red-50 text-slate-500 hover:text-red-600 flex items-center justify-center"
                      >
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* Quiet Public Footer */}
        <footer className="py-5 text-center space-y-2.5">
          <div className="flex items-center justify-center gap-2 text-xs text-slate-500 flex-wrap">
            <span>Portal Exclusivo do Cliente · {portal.companyDisplayName} ·</span>
            <BrandLogo variant="full" surface="light" size="sm" />
          </div>
          <button
            type="button"
            onClick={() => navigateInternal('/clientes-eventos')}
            className="text-xs font-medium text-slate-500 hover:text-slate-800 underline underline-offset-4"
          >
            Voltar ao painel do buffet
          </button>
        </footer>
      </main>

      {/* 2ª Via Pix / Boleto Modal */}
      <Modal
        open={Boolean(selectedCharge)}
        title="2ª Via para Pagamento"
        description={
          selectedCharge
            ? `${selectedCharge.description} · Ref. ${selectedCharge.gatewayChargeId}`
            : undefined
        }
        onClose={() => setSelectedCharge(null)}
      >
        {selectedCharge && (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row items-center gap-4 p-4 rounded-xl bg-slate-50 border border-slate-200">
              <SimulatedQrCodeSvg seed={selectedCharge.gatewayChargeId} />
              <div className="flex-1 space-y-1.5 text-center sm:text-left">
                <StatusBadge
                  label={CHARGE_STATUS_META[selectedCharge.status].label}
                  tone={CHARGE_STATUS_META[selectedCharge.status].tone}
                />
                <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900">
                  {formatCurrencyBRL(selectedCharge.grossAmount)}
                </p>
                <p className="text-xs text-slate-600 font-mono tabular-nums">
                  Vencimento: {formatDateBR(selectedCharge.dueDate)} ·{' '}
                  {PAYMENT_METHOD_LABELS[selectedCharge.method]}
                </p>
              </div>
            </div>

            {selectedCharge.pixCopyPaste && (
              <div>
                <p className="text-xs font-medium text-slate-700 mb-1.5">Pix Copia e Cola</p>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={selectedCharge.pixCopyPaste}
                    aria-label="Código Pix Copia e Cola"
                    className="flex-1 h-10 px-3 rounded-lg border border-slate-200 bg-slate-50 font-mono text-[11px] text-slate-700"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      handleCopy(selectedCharge.pixCopyPaste || '', 'Código Pix')
                    }
                    className="h-10 px-3 rounded-lg border border-slate-200 hover:bg-slate-100 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 shrink-0"
                  >
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    Copiar
                  </button>
                </div>
              </div>
            )}

            {selectedCharge.boletoBarcode && (
              <div>
                <p className="text-xs font-medium text-slate-700 mb-1.5">
                  Linha Digitável (Boleto)
                </p>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={selectedCharge.boletoBarcode}
                    aria-label="Linha digitável do boleto"
                    className="flex-1 h-10 px-3 rounded-lg border border-slate-200 bg-slate-50 font-mono text-[11px] text-slate-700"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      handleCopy(selectedCharge.boletoBarcode || '', 'Linha digitável')
                    }
                    className="h-10 px-3 rounded-lg border border-slate-200 hover:bg-slate-100 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 shrink-0"
                  >
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    Copiar
                  </button>
                </div>
              </div>
            )}

            <div className="pt-3 border-t border-slate-200 flex items-center justify-between gap-3">
              <span className="text-xs text-slate-500 flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" aria-hidden="true" />
                Pagamento processado com segurança
              </span>
              <button
                type="button"
                onClick={() => setSelectedCharge(null)}
                className="min-h-[40px] px-4 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 text-xs font-medium"
              >
                Fechar
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Contract / Addendum A4 Preview Modal */}
      {previewDoc && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/70 overflow-y-auto p-3 sm:p-6 flex flex-col items-center"
          role="dialog"
          aria-modal="true"
          aria-label="Visualização do documento jurídico"
        >
          <div className="no-print w-full max-w-[794px] bg-zinc-950 text-white rounded-t-xl px-4 py-3 flex items-center justify-between gap-3">
            <span className="text-xs font-mono truncate">
              {previewDoc.kind === 'CONTRACT'
                ? previewDoc.item.code
                : `${previewDoc.item.contractCode} · Aditivo #${previewDoc.item.number}`}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="min-h-[36px] px-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                Imprimir / PDF
              </button>
              <button
                type="button"
                onClick={() => setPreviewDoc(null)}
                className="min-h-[36px] px-3 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-white text-xs font-medium"
              >
                Fechar
              </button>
            </div>
          </div>
          <div className="bel-print-root w-full max-w-[794px]">
            {previewDoc.kind === 'CONTRACT' ? (
              <ContractA4Preview
                code={previewDoc.item.code}
                title={previewDoc.item.title}
                companyDisplayName={previewDoc.item.companyDisplayName}
                companyLegalName={previewDoc.item.companyLegalName}
                companyDocument={previewDoc.item.companyDocument}
                companyCityState={previewDoc.item.companyCityState}
                clientName={previewDoc.item.clientName}
                clientDocument={previewDoc.item.clientDocument}
                eventTitle={previewDoc.item.eventTitle}
                eventDate={previewDoc.item.eventDate}
                eventVenue={previewDoc.item.eventVenue}
                eventGuests={previewDoc.item.eventGuests}
                totalValue={previewDoc.item.totalValue}
                body={previewDoc.item.body}
                signatureCertificate={previewDoc.item.signatureCertificate}
                compactMobile
              />
            ) : (
              <ContractA4Preview
                code={`${previewDoc.item.contractCode} · Aditivo #${previewDoc.item.number}`}
                title={previewDoc.item.title}
                companyDisplayName={previewDoc.item.companyDisplayName}
                companyLegalName={previewDoc.item.companyLegalName}
                companyDocument={previewDoc.item.companyDocument}
                companyCityState={previewDoc.item.companyCityState}
                clientName={previewDoc.item.clientName}
                clientDocument={previewDoc.item.clientDocument}
                eventTitle={previewDoc.item.eventTitle}
                eventDate={previewDoc.item.eventDate}
                eventVenue={previewDoc.item.eventVenue}
                eventGuests={event.guests}
                totalValue={previewDoc.item.additionalValue}
                body={previewDoc.item.body}
                signatureCertificate={previewDoc.item.signatureCertificate}
                compactMobile
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
