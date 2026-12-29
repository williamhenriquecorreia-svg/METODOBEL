import React, { useMemo, useState } from 'react';
import {
  Ban,
  BellRing,
  CheckCircle2,
  Copy,
  CreditCard,
  FileCheck2,
  MessageCircle,
  Plus,
  QrCode,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import { PersonTypeBadge, TestDataBadge } from '../../../components/common/TestDataControls';
import {
  WhatsAppCopilotModal,
  type CopilotContext,
} from '../../../components/common/WhatsAppCopilotModal';
import { PaymentReceiptPdfTemplate, PdfReportModal } from '../../../components/pdf';
import { BrandLogo, EmptyState, MaskedInput, Modal, StatusBadge } from '../../../components/ui';
import { BRAND_CONFIG } from '../../../config/brand';
import { useToast } from '../../../contexts/ToastContext';
import { useWorkspace } from '../../../contexts/WorkspaceContext';
import type { Client, EventItem } from '../../../types';
import {
  formatCurrencyBRL,
  formatDateBR,
  parseCurrencyBRL,
} from '../../../utils/formatters';
import {
  buildInstallmentPlan,
  computeOverduePenalty,
  DEFAULT_PLATFORM_FEE_RULE,
  PAYMENT_METHOD_LABELS,
} from '../financeCalculations';
import type {
  BillingRuleSettings,
  ChargeStatus,
  FinancialCharge,
  PaymentMethod,
} from '../types';

interface CobrancasSplitTabProps {
  companyName: string;
  clients: Client[];
  events: EventItem[];
  charges: FinancialCharge[];
  billingRules: BillingRuleSettings;
  referenceDateIso: string;
  externalModalOpen: boolean;
  onExternalModalHandled: () => void;
  onCreateCharges: (input: {
    clientId: string;
    clientName: string;
    clientWhatsapp?: string;
    eventId?: string;
    eventTitle?: string;
    description: string;
    method: PaymentMethod;
    totalAmount: number;
    firstDueDate: string;
    isInstallment: boolean;
    depositPercent?: number;
    remainingInstallments?: number;
  }) => Promise<void>;
  onMarkPaid: (chargeId: string) => Promise<void>;
  onCancelCharge: (chargeId: string) => Promise<void>;
  onSaveBillingRules: (next: BillingRuleSettings) => Promise<void>;
}

const CHARGE_STATUS_META: Record<
  ChargeStatus,
  { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' }
> = {
  PAGO: { label: 'Pago', tone: 'success' },
  PENDENTE: { label: 'Pendente', tone: 'warning' },
  VENCIDO: { label: 'Vencido', tone: 'danger' },
  CANCELADO: { label: 'Cancelado', tone: 'neutral' },
};

function SimulatedQrCodeSvg({ seed }: { seed: string }) {
  // Deterministic 11x11 crisp QR matrix for invoice simulation
  const cells: boolean[] = [];
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let v = Math.abs(h) || 1337;
  for (let r = 0; r < 11; r++) {
    for (let c = 0; c < 11; c++) {
      const inTopLeft = r < 3 && c < 3;
      const inTopRight = r < 3 && c >= 8;
      const inBottomLeft = r >= 8 && c < 3;
      if (inTopLeft || inTopRight || inBottomLeft) {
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
      className="w-40 h-40 rounded-lg border border-slate-200 bg-white p-2"
      role="img"
      aria-label="QR Code Pix simulado para pagamento da cobrança"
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

export function CobrancasSplitTab({
  companyName,
  clients,
  events,
  charges,
  billingRules,
  referenceDateIso,
  externalModalOpen,
  onExternalModalHandled,
  onCreateCharges,
  onMarkPaid,
  onCancelCharge,
  onSaveBillingRules,
}: CobrancasSplitTabProps) {
  const { showToast } = useToast();
  const { activeCompany } = useWorkspace();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | ChargeStatus>('ALL');
  const [showRulesPanel, setShowRulesPanel] = useState(false);

  // New Charge Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [clientId, setClientId] = useState('');
  const [eventId, setEventId] = useState('');
  const [description, setDescription] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('PIX');
  const [amountInput, setAmountInput] = useState('');
  const [firstDueDate, setFirstDueDate] = useState('2026-12-20');
  const [isInstallment, setIsInstallment] = useState(false);
  const [depositPercent, setDepositPercent] = useState('30');
  const [remainingInstallments, setRemainingInstallments] = useState('5');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Invoice / QR Code Modal & Payment Receipt PDF
  const [selectedInvoice, setSelectedInvoice] = useState<FinancialCharge | null>(null);
  const [receiptCharge, setReceiptCharge] = useState<FinancialCharge | null>(null);
  const [copilotContext, setCopilotContext] = useState<CopilotContext | null>(null);

  const openWhatsAppCopilotForCharge = (chg: FinancialCharge) => {
    setCopilotContext({
      kind: 'COBRANCA',
      companyName,
      clientName: chg.clientName,
      clientWhatsapp: chg.clientWhatsapp,
      description: chg.description,
      amount: chg.grossAmount,
      dueDateIso: chg.dueDate,
      status: chg.status,
      paymentLink: chg.paymentLink,
      pixCopyPaste: chg.pixCopyPaste,
    });
  };

  const isChargeModalVisible = modalOpen || externalModalOpen;

  const openChargeModal = () => {
    setClientId(clients[0]?.id || '');
    setEventId(events[0]?.id || '');
    setDescription(events[0] ? `Contrato · ${events[0].title}` : 'Cobrança de Evento');
    setMethod('PIX');
    setAmountInput('');
    setFirstDueDate('2026-12-20');
    setIsInstallment(false);
    setDepositPercent('30');
    setRemainingInstallments('5');
    setFormError(null);
    setModalOpen(true);
  };

  const closeChargeModal = () => {
    setModalOpen(false);
    if (externalModalOpen) onExternalModalHandled();
  };

  const parsedTotalAmount = parseCurrencyBRL(amountInput);

  const installmentPreview = useMemo(
    () =>
      buildInstallmentPlan({
        totalAmount: parsedTotalAmount,
        method,
        firstDueDate,
        isInstallment,
        depositPercent: Number(depositPercent) || 0,
        remainingInstallments: Number(remainingInstallments) || 1,
        rule: DEFAULT_PLATFORM_FEE_RULE,
      }),
    [parsedTotalAmount, method, firstDueDate, isInstallment, depositPercent, remainingInstallments]
  );

  const previewTotals = useMemo(() => {
    return installmentPreview.reduce(
      (acc, entry) => ({
        gross: acc.gross + entry.split.grossAmount,
        fee: acc.fee + entry.split.platformFee,
        net: acc.net + entry.split.buffetNetAmount,
      }),
      { gross: 0, fee: 0, net: 0 }
    );
  }, [installmentPreview]);

  const filteredCharges = useMemo(() => {
    const q = search.trim().toLowerCase();
    return charges.filter((c) => {
      if (statusFilter !== 'ALL' && c.status !== statusFilter) return false;
      if (!q) return true;
      return `${c.description} ${c.clientName} ${c.eventTitle || ''} ${c.gatewayChargeId}`
        .toLowerCase()
        .includes(q);
    });
  }, [charges, statusFilter, search]);

  const handleSubmitCharge = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const chosenClient = clients.find((c) => c.id === clientId);
    if (!chosenClient) {
      setFormError('Selecione um cliente contratante para emitir a cobrança.');
      return;
    }
    if (description.trim().length < 3) {
      setFormError('Informe uma descrição para a cobrança.');
      return;
    }
    if (parsedTotalAmount <= 0) {
      setFormError('Informe um valor total maior que zero.');
      return;
    }
    if (!firstDueDate) {
      setFormError('Informe a data do primeiro vencimento.');
      return;
    }

    const chosenEvent = events.find((ev) => ev.id === eventId);

    setSaving(true);
    try {
      await onCreateCharges({
        clientId: chosenClient.id,
        clientName: chosenClient.name,
        clientWhatsapp: chosenClient.whatsapp,
        eventId: chosenEvent?.id,
        eventTitle: chosenEvent?.title,
        description: description.trim(),
        method,
        totalAmount: parsedTotalAmount,
        firstDueDate,
        isInstallment,
        depositPercent: isInstallment ? Number(depositPercent) || 0 : undefined,
        remainingInstallments: isInstallment ? Number(remainingInstallments) || 1 : undefined,
      });
      closeChargeModal();
    } finally {
      setSaving(false);
    }
  };

  const handleCopyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      showToast(`${label} copiado`, { variant: 'success' });
    } catch {
      showToast(`Não foi possível copiar automaticamente`, { variant: 'info' });
    }
  };

  const invoicePenalty = useMemo(() => {
    if (!selectedInvoice || selectedInvoice.status !== 'VENCIDO') return null;
    return computeOverduePenalty(
      selectedInvoice.grossAmount,
      selectedInvoice.dueDate,
      referenceDateIso,
      billingRules
    );
  }, [selectedInvoice, referenceDateIso, billingRules]);

  return (
    <div className="space-y-6">
      {/* Top Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 flex-1">
          <div className="relative flex-1 max-w-sm">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar cliente, evento ou fatura..."
              aria-label="Buscar cobranças"
              className="w-full h-10 pl-10 pr-4 rounded-lg border border-slate-200 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'ALL' | ChargeStatus)}
            aria-label="Filtrar cobranças por status"
            className="h-10 px-3 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
          >
            <option value="ALL">Todos os status ({charges.length})</option>
            <option value="PENDENTE">Pendente</option>
            <option value="PAGO">Pago</option>
            <option value="VENCIDO">Vencido</option>
            <option value="CANCELADO">Cancelado</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setShowRulesPanel((p) => !p)}
            aria-expanded={showRulesPanel}
            className={`h-10 px-3.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap ${
              showRulesPanel
                ? 'border-amber-500 bg-amber-50 text-amber-800'
                : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
            Régua Automática
          </button>
          <button
            type="button"
            onClick={openChargeModal}
            className="h-10 px-4 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            Nova Cobrança
          </button>
        </div>
      </div>

      {/* Automatic Billing Rules Configuration Panel */}
      {showRulesPanel && (
        <section
          aria-label="Configuração da Régua de Cobrança Automática"
          className="bg-white border border-amber-200/90 rounded-2xl p-5 sm:p-6 space-y-5"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-slate-100">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
                <BellRing className="w-4 h-4" aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Régua de Cobrança Automática &amp; Regras {BRAND_CONFIG.payName}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Configure os disparos automáticos via WhatsApp/E-mail e encargos por atraso da
                  operação ativa.
                </p>
              </div>
            </div>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              Pix/Boleto: R$ 2,90 · Cartão: 1,5%
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {(
              [
                {
                  key: 'remind3DaysBefore',
                  title: '3 dias antes do vencimento',
                  desc: 'Envia lembrete amigável com link da fatura e Pix Copia e Cola.',
                },
                {
                  key: 'remindOnDueDate',
                  title: 'No dia do vencimento',
                  desc: 'Notificação às 09h reforçando a data limite sem encargos.',
                },
                {
                  key: 'remind3DaysAfterOverdue',
                  title: '3 dias após atraso (Multa + Juros)',
                  desc: `Recalcula automaticamente multa de ${billingRules.lateFinePercent}% + juros de ${billingRules.monthlyInterestPercent}% a.m.`,
                },
              ] as const
            ).map((rule) => {
              const active = billingRules[rule.key];
              return (
                <div
                  key={rule.key}
                  className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 flex flex-col justify-between gap-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-semibold text-slate-900">{rule.title}</p>
                      <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">{rule.desc}</p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={active}
                      aria-label={`Alternar régua: ${rule.title}`}
                      onClick={() =>
                        onSaveBillingRules({
                          ...billingRules,
                          [rule.key]: !active,
                        })
                      }
                      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                        active ? 'bg-emerald-600' : 'bg-slate-300'
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                          active ? 'translate-x-6' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Charges Table */}
      {filteredCharges.length === 0 ? (
        <EmptyState
          icon={<CreditCard className="w-6 h-6" aria-hidden="true" />}
          title="Nenhuma cobrança encontrada"
          description={`Emita cobranças únicas ou parceladas com Pix, Boleto ou Link de Cartão e cálculo transparente ${BRAND_CONFIG.payName}.`}
          actionLabel="Emitir Nova Cobrança"
          onAction={openChargeModal}
        />
      ) : (
        <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <th className="py-3.5 px-5">Cobrança &amp; Cliente</th>
                  <th className="py-3.5 px-4">Vencimento · Método</th>
                  <th className="py-3.5 px-4 text-right">Valor Bruto</th>
                  <th className="py-3.5 px-4 text-right">{BRAND_CONFIG.payName}</th>
                  <th className="py-3.5 px-4 text-right">Líquido Buffet</th>
                  <th className="py-3.5 px-4">Status</th>
                  <th className="py-3.5 px-5 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredCharges.map((chg) => {
                  const st = CHARGE_STATUS_META[chg.status];
                  return (
                    <tr key={chg.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-4 px-5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="font-semibold text-slate-900">{chg.description}</p>
                          {chg.isTestData && (
                            <TestDataBadge isTestData testKind={chg.testKind} compact />
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 mt-0.5">
                          <span>{chg.clientName}</span>
                          {chg.clientPersonType && (
                            <PersonTypeBadge personType={chg.clientPersonType} />
                          )}
                          {chg.clientDocument && (
                            <span className="font-mono tabular-nums text-[11px] text-slate-400">
                              {chg.clientPersonType === 'PJ' ? 'CNPJ:' : 'CPF:'} {chg.clientDocument}
                            </span>
                          )}
                          {chg.eventTitle ? <span>· {chg.eventTitle}</span> : null}
                        </div>
                      </td>
                      <td className="py-4 px-4 whitespace-nowrap">
                        <p className="font-mono tabular-nums text-xs font-medium text-slate-800">
                          {formatDateBR(chg.dueDate)}
                        </p>
                        <p className="text-xs text-slate-500 mt-0.5">
                          {PAYMENT_METHOD_LABELS[chg.method]}
                          {chg.installmentTotal > 1
                            ? ` · ${chg.installmentNumber}/${chg.installmentTotal}`
                            : ''}
                        </p>
                      </td>
                      <td className="py-4 px-4 text-right font-mono tabular-nums text-xs font-semibold text-slate-900 whitespace-nowrap">
                        {formatCurrencyBRL(chg.grossAmount)}
                      </td>
                      <td className="py-4 px-4 text-right font-mono tabular-nums text-xs text-amber-700 whitespace-nowrap">
                        - {formatCurrencyBRL(chg.platformFee)}
                      </td>
                      <td className="py-4 px-4 text-right font-mono tabular-nums text-xs font-semibold text-emerald-700 whitespace-nowrap">
                        {formatCurrencyBRL(chg.buffetNetAmount)}
                      </td>
                      <td className="py-4 px-4 whitespace-nowrap">
                        <StatusBadge label={st.label} tone={st.tone} />
                      </td>
                      <td className="py-4 px-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setSelectedInvoice(chg)}
                            aria-label={`Ver fatura e QR Code de ${chg.description}`}
                            title="Fatura / QR Code Pix"
                            className="min-h-[34px] min-w-[34px] rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700 flex items-center justify-center transition-colors"
                          >
                            <QrCode className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>

                          <button
                            type="button"
                            onClick={() => openWhatsAppCopilotForCharge(chg)}
                            aria-label={`Abrir Copiloto WhatsApp para ${chg.description}`}
                            title="Copiloto WhatsApp (Cobrança)"
                            className="min-h-[34px] min-w-[34px] rounded-lg border border-emerald-200 bg-emerald-50/70 hover:bg-emerald-100 text-emerald-700 flex items-center justify-center transition-colors"
                          >
                            <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>

                          {chg.status === 'PAGO' && (
                            <button
                              type="button"
                              onClick={() => setReceiptCharge(chg)}
                              aria-label={`Gerar Recibo PDF para ${chg.description}`}
                              title="Gerar Recibo de Pagamento em PDF"
                              className="h-[34px] px-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-xs font-semibold inline-flex items-center gap-1 transition-colors"
                            >
                              <FileCheck2 className="w-3.5 h-3.5 text-amber-600" aria-hidden="true" />
                              Recibo PDF
                            </button>
                          )}

                          {(chg.status === 'PENDENTE' || chg.status === 'VENCIDO') && (
                            <>
                              <button
                                type="button"
                                onClick={() => onMarkPaid(chg.id)}
                                aria-label={`Dar baixa manual em ${chg.description}`}
                                title="Dar Baixa Manual"
                                className="h-[34px] px-2.5 rounded-lg border border-emerald-200 hover:bg-emerald-600 hover:text-white text-emerald-700 text-xs font-semibold inline-flex items-center gap-1 transition-colors"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                                Baixa
                              </button>
                              <button
                                type="button"
                                onClick={() => onCancelCharge(chg.id)}
                                aria-label={`Cancelar cobrança ${chg.description}`}
                                title="Cancelar cobrança"
                                className="min-h-[34px] min-w-[34px] rounded-lg border border-slate-200 hover:border-red-200 hover:bg-red-50 text-slate-500 hover:text-red-600 flex items-center justify-center transition-colors"
                              >
                                <Ban className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Modal: Nova Cobrança com Split Transparente */}
      <Modal
        open={isChargeModalVisible}
        title={`Nova Cobrança com ${BRAND_CONFIG.payName}`}
        description="Gere cobranças únicas ou parceladas com cálculo transparente da taxa de intermediação."
        onClose={closeChargeModal}
        maxWidthClass="max-w-2xl"
      >
        {clients.length === 0 ? (
          <div className="py-4 text-center space-y-3">
            <p className="text-sm text-slate-600">
              Cadastre ao menos um cliente em <strong>Clientes & Eventos</strong> antes de emitir
              cobranças nesta operação.
            </p>
            <button
              type="button"
              onClick={closeChargeModal}
              className="h-10 px-4 rounded-lg bg-amber-600 text-white text-sm font-semibold"
            >
              Entendi
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmitCharge} className="space-y-4" noValidate>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="chg-client"
                  className="block text-sm font-medium text-slate-700 mb-1.5"
                >
                  Cliente Contratante
                </label>
                <select
                  id="chg-client"
                  value={clientId}
                  onChange={(e) => setClientId(e.target.value)}
                  className="w-full h-11 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
                >
                  <option value="">Selecione um cliente...</option>
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="chg-event"
                  className="block text-sm font-medium text-slate-700 mb-1.5"
                >
                  Evento Vinculado (opcional)
                </label>
                <select
                  id="chg-event"
                  value={eventId}
                  onChange={(e) => {
                    const nextEvId = e.target.value;
                    setEventId(nextEvId);
                    const ev = events.find((item) => item.id === nextEvId);
                    if (ev) {
                      setDescription(`Contrato · ${ev.title}`);
                      if (ev.clientId) setClientId(ev.clientId);
                    }
                  }}
                  className="w-full h-11 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
                >
                  <option value="">Sem evento específico</option>
                  {events.map((ev) => (
                    <option key={ev.id} value={ev.id}>
                      {ev.title} ({formatDateBR(ev.date)})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label
                htmlFor="chg-description"
                className="block text-sm font-medium text-slate-700 mb-1.5"
              >
                Descrição da Cobrança
              </label>
              <input
                id="chg-description"
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Ex: Sinal + Parcelas Casamento Marina & Lucas"
                className="w-full h-11 px-3.5 rounded-lg border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <MaskedInput
                id="chg-amount"
                label="Valor Total (R$)"
                mask="currency"
                value={amountInput}
                onValueChange={setAmountInput}
                placeholder="R$ 0,00"
              />

              <div>
                <label
                  htmlFor="chg-method"
                  className="block text-sm font-medium text-slate-700 mb-1.5"
                >
                  Método de Pagamento
                </label>
                <select
                  id="chg-method"
                  value={method}
                  onChange={(e) => setMethod(e.target.value as PaymentMethod)}
                  className="w-full h-11 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
                >
                  <option value="PIX">Pix (R$ 2,90/cobrança)</option>
                  <option value="BOLETO">Boleto (R$ 2,90/cobrança)</option>
                  <option value="CARTAO">Link de Cartão (1,5%)</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="chg-due-date"
                  className="block text-sm font-medium text-slate-700 mb-1.5"
                >
                  1º Vencimento
                </label>
                <input
                  id="chg-due-date"
                  type="date"
                  value={firstDueDate}
                  onChange={(e) => setFirstDueDate(e.target.value)}
                  className="w-full h-11 px-3 rounded-lg border border-slate-300 font-mono text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
                />
              </div>
            </div>

            {/* Single vs Installment Switch */}
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-slate-900">Condição de Pagamento</p>
                  <p className="text-[11px] text-slate-500">
                    Gere parcela única ou sinal + parcelas mensais automáticas.
                  </p>
                </div>
                <div className="inline-flex p-0.5 rounded-lg bg-slate-200/80">
                  <button
                    type="button"
                    onClick={() => setIsInstallment(false)}
                    className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                      !isInstallment ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    Única
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsInstallment(true)}
                    className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                      isInstallment ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    Parcelada
                  </button>
                </div>
              </div>

              {isInstallment && (
                <div className="grid grid-cols-2 gap-4 pt-2 border-t border-slate-200">
                  <div>
                    <label
                      htmlFor="chg-deposit"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Sinal inicial (%)
                    </label>
                    <input
                      id="chg-deposit"
                      type="number"
                      min={0}
                      max={90}
                      value={depositPercent}
                      onChange={(e) => setDepositPercent(e.target.value)}
                      className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white font-mono text-sm text-slate-900"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="chg-installments"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Nº de Parcelas Mensais
                    </label>
                    <input
                      id="chg-installments"
                      type="number"
                      min={1}
                      max={24}
                      value={remainingInstallments}
                      onChange={(e) => setRemainingInstallments(e.target.value)}
                      className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white font-mono text-sm text-slate-900"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Transparent Payment Split Simulator */}
            <div className="rounded-xl bg-zinc-950 text-white p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <BrandLogo variant="pay" surface="dark" size="sm" />
                  <p className="text-xs font-medium text-zinc-400">
                    Simulador Transparente de Split
                  </p>
                </div>
                <span className="text-[11px] text-zinc-400 font-mono">
                  {installmentPreview.length}{' '}
                  {installmentPreview.length === 1 ? 'cobrança' : 'cobranças'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="p-3 rounded-lg bg-zinc-900 border border-zinc-800">
                  <p className="text-[11px] text-zinc-400">Valor Bruto Cobrado</p>
                  <p className="font-mono tabular-nums text-base font-semibold text-white mt-0.5">
                    {formatCurrencyBRL(previewTotals.gross)}
                  </p>
                </div>
                <div className="p-3 rounded-lg bg-zinc-900 border border-zinc-800">
                  <p className="text-[11px] text-zinc-400">Taxa {BRAND_CONFIG.payName}</p>
                  <p className="font-mono tabular-nums text-base font-semibold text-amber-400 mt-0.5">
                    - {formatCurrencyBRL(previewTotals.fee)}
                  </p>
                </div>
                <div className="p-3 rounded-lg bg-zinc-900 border border-emerald-500/30">
                  <p className="text-[11px] text-zinc-400">Valor Líquido do Buffet</p>
                  <p className="font-mono tabular-nums text-base font-semibold text-emerald-400 mt-0.5">
                    {formatCurrencyBRL(previewTotals.net)}
                  </p>
                </div>
              </div>

              {installmentPreview.length > 1 && (
                <div className="pt-2 border-t border-zinc-800 max-h-28 overflow-y-auto space-y-1 text-[11px] font-mono tabular-nums text-zinc-300">
                  {installmentPreview.map((entry) => (
                    <div
                      key={entry.installmentNumber}
                      className="flex items-center justify-between gap-2"
                    >
                      <span>
                        {entry.label} · {formatDateBR(entry.dueDate)}
                      </span>
                      <span>
                        {formatCurrencyBRL(entry.grossAmount)} → Líq.{' '}
                        <strong className="text-emerald-400">
                          {formatCurrencyBRL(entry.split.buffetNetAmount)}
                        </strong>
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {formError && (
              <p className="text-xs text-red-600" role="alert">
                {formError}
              </p>
            )}

            <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={closeChargeModal}
                className="h-10 px-4 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 text-sm font-medium"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving}
                className="h-10 px-5 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white text-sm font-semibold"
              >
                {saving
                  ? 'Gerando cobranças...'
                  : installmentPreview.length > 1
                    ? `Gerar ${installmentPreview.length} Cobranças`
                    : 'Emitir Cobrança'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Modal: Fatura & QR Code Pix Simulado */}
      <Modal
        open={Boolean(selectedInvoice)}
        title="Fatura & Pagamento com Split"
        description={
          selectedInvoice
            ? `${selectedInvoice.description} · Ref. ${selectedInvoice.gatewayChargeId}`
            : undefined
        }
        onClose={() => setSelectedInvoice(null)}
      >
        {selectedInvoice && (
          <div className="space-y-5">
            <div className="flex flex-col sm:flex-row items-center gap-5 p-4 rounded-xl bg-slate-50 border border-slate-200">
              <SimulatedQrCodeSvg seed={selectedInvoice.gatewayChargeId} />
              <div className="flex-1 space-y-2 text-center sm:text-left">
                <StatusBadge
                  label={CHARGE_STATUS_META[selectedInvoice.status].label}
                  tone={CHARGE_STATUS_META[selectedInvoice.status].tone}
                />
                <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900">
                  {formatCurrencyBRL(selectedInvoice.grossAmount)}
                </p>
                <p className="text-xs text-slate-600">
                  Pagador: <strong>{selectedInvoice.clientName}</strong>
                </p>
                <p className="text-xs text-slate-500 font-mono tabular-nums">
                  Vencimento: {formatDateBR(selectedInvoice.dueDate)} ·{' '}
                  {PAYMENT_METHOD_LABELS[selectedInvoice.method]}
                </p>
              </div>
            </div>

            {invoicePenalty && invoicePenalty.daysOverdue > 0 && (
              <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 space-y-1">
                <p className="font-semibold">
                  Encargos por atraso ({invoicePenalty.daysOverdue} dias · Régua {BRAND_CONFIG.payName})
                </p>
                <p className="font-mono tabular-nums">
                  Multa ({billingRules.lateFinePercent}%): {formatCurrencyBRL(invoicePenalty.fineAmount)}{' '}
                  + Juros ({billingRules.monthlyInterestPercent}% a.m.):{' '}
                  {formatCurrencyBRL(invoicePenalty.interestAmount)} ={' '}
                  <strong>Total atualizado: {formatCurrencyBRL(invoicePenalty.updatedTotal)}</strong>
                </p>
              </div>
            )}

            {/* Split Breakdown */}
            <div className="grid grid-cols-3 gap-3 text-xs">
              <div className="p-3 rounded-lg border border-slate-200">
                <p className="text-slate-500">Valor Bruto</p>
                <p className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                  {formatCurrencyBRL(selectedInvoice.grossAmount)}
                </p>
              </div>
              <div className="p-3 rounded-lg border border-slate-200">
                <p className="text-slate-500">{BRAND_CONFIG.payName}</p>
                <p className="font-mono tabular-nums font-semibold text-amber-700 mt-0.5">
                  - {formatCurrencyBRL(selectedInvoice.platformFee)}
                </p>
              </div>
              <div className="p-3 rounded-lg border border-emerald-200 bg-emerald-50/40">
                <p className="text-slate-500">Líquido Buffet</p>
                <p className="font-mono tabular-nums font-semibold text-emerald-700 mt-0.5">
                  {formatCurrencyBRL(selectedInvoice.buffetNetAmount)}
                </p>
              </div>
            </div>

            {selectedInvoice.pixCopyPaste && (
              <div>
                <p className="text-xs font-medium text-slate-700 mb-1.5">Pix Copia e Cola</p>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={selectedInvoice.pixCopyPaste}
                    aria-label="Código Pix Copia e Cola"
                    className="flex-1 h-10 px-3 rounded-lg border border-slate-200 bg-slate-50 font-mono text-[11px] text-slate-700"
                  />
                  <button
                    type="button"
                    onClick={() => handleCopyText(selectedInvoice.pixCopyPaste || '', 'Código Pix')}
                    className="h-10 px-3 rounded-lg border border-slate-200 hover:bg-slate-100 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5"
                  >
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    Copiar
                  </button>
                </div>
              </div>
            )}

            {selectedInvoice.boletoBarcode && (
              <div>
                <p className="text-xs font-medium text-slate-700 mb-1.5">Linha Digitável (Boleto)</p>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={selectedInvoice.boletoBarcode}
                    aria-label="Linha digitável do boleto"
                    className="flex-1 h-10 px-3 rounded-lg border border-slate-200 bg-slate-50 font-mono text-[11px] text-slate-700"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      handleCopyText(selectedInvoice.boletoBarcode || '', 'Linha digitável')
                    }
                    className="h-10 px-3 rounded-lg border border-slate-200 hover:bg-slate-100 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5"
                  >
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    Copiar
                  </button>
                </div>
              </div>
            )}

            <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => {
                  openWhatsAppCopilotForCharge(selectedInvoice);
                  setSelectedInvoice(null);
                }}
                className="h-10 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-2 transition-colors"
              >
                <MessageCircle className="w-4 h-4" aria-hidden="true" />
                Copiloto WhatsApp
              </button>

              <div className="flex items-center gap-2">
                {selectedInvoice.status === 'PAGO' && (
                  <button
                    type="button"
                    onClick={() => {
                      setReceiptCharge(selectedInvoice);
                      setSelectedInvoice(null);
                    }}
                    className="h-10 px-4 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <FileCheck2 className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                    Recibo PDF
                  </button>
                )}
                {(selectedInvoice.status === 'PENDENTE' || selectedInvoice.status === 'VENCIDO') && (
                  <button
                    type="button"
                    onClick={async () => {
                      await onMarkPaid(selectedInvoice.id);
                      setSelectedInvoice(null);
                    }}
                    className="h-10 px-4 rounded-lg border border-emerald-300 text-emerald-700 hover:bg-emerald-50 text-xs font-semibold"
                  >
                    Dar Baixa Manual
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedInvoice(null)}
                  className="h-10 px-4 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 text-xs font-medium"
                >
                  Fechar
                </button>
              </div>
            </div>
          </div>
        )}
      </Modal>

      <WhatsAppCopilotModal
        open={Boolean(copilotContext)}
        context={copilotContext}
        onClose={() => setCopilotContext(null)}
      />

      <PdfReportModal
        open={Boolean(receiptCharge)}
        onClose={() => setReceiptCharge(null)}
        title="Recibo de Pagamento"
        subtitle={receiptCharge ? `${receiptCharge.clientName} · ${receiptCharge.description}` : undefined}
        documentCategory="Comprovante Financeiro Oficial"
        referencePrefix="REC"
        referenceCode={receiptCharge?.gatewayChargeId}
        fileName={receiptCharge ? `Recibo-${receiptCharge.clientName}-${receiptCharge.gatewayChargeId}` : undefined}
        company={activeCompany}
      >
        {receiptCharge && (
          <PaymentReceiptPdfTemplate
            charge={receiptCharge}
            clientDocument={clients.find((c) => c.id === receiptCharge.clientId)?.document}
            company={activeCompany}
          />
        )}
      </PdfReportModal>
    </div>
  );
}
