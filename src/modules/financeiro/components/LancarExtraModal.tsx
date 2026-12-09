import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  FileSignature,
  QrCode,
  Sparkles,
  Users,
  UtensilsCrossed,
  Zap,
} from 'lucide-react';
import { SimulatedQrCodeSvg } from '../../../components/common/SimulatedQrCodeSvg';
import { Modal } from '../../../components/ui';
import { BRAND_CONFIG } from '../../../config/brand';
import { useToast } from '../../../contexts/ToastContext';
import { useWorkspace } from '../../../contexts/WorkspaceContext';
import { financeService } from '../../../services/financeService';
import { juridicoService } from '../../../services/juridicoService';
import type { EventItem } from '../../../types';
import {
  formatCurrencyBRL,
  formatDateBR,
  getCompanyDisplayName,
  getCompanyDocument,
  maskCPF,
  parseCurrencyBRL,
  maskCurrencyBRLInput,
} from '../../../utils/formatters';
import { SignaturePadCanvas } from '../../juridico/components/SignaturePadCanvas';
import type { AddendumCategory, ContractAddendum } from '../../juridico/types';
import { calculateSplit, DEFAULT_PLATFORM_FEE_RULE } from '../financeCalculations';
import type { FinancialCharge } from '../types';

type ExtraTypeKey = 'HORA_EXTRA' | 'CONVIDADOS' | 'BEBIDAS_SERVICO';

const EXTRA_TYPES: {
  id: ExtraTypeKey;
  label: string;
  unitLabel: string;
  defaultUnitPrice: number;
  addendumCategory: AddendumCategory;
  icon: typeof Clock;
}[] = [
  {
    id: 'HORA_EXTRA',
    label: 'Hora Extra',
    unitLabel: 'hora(s)',
    defaultUnitPrice: 1200,
    addendumCategory: 'HORAS_EXTRAS',
    icon: Clock,
  },
  {
    id: 'CONVIDADOS',
    label: 'Convidados Adicionais',
    unitLabel: 'convidado(s)',
    defaultUnitPrice: 240,
    addendumCategory: 'CONVIDADOS_EXTRAS',
    icon: Users,
  },
  {
    id: 'BEBIDAS_SERVICO',
    label: 'Bebidas / Serviço Extra',
    unitLabel: 'unid./pacote',
    defaultUnitPrice: 650,
    addendumCategory: 'ILHA_OPEN_BAR',
    icon: UtensilsCrossed,
  },
];

interface LancarExtraModalProps {
  open: boolean;
  preselectedEventId?: string;
  onClose: () => void;
  onSuccess?: (result: { charge: FinancialCharge; addendum: ContractAddendum }) => void;
}

export function LancarExtraModal({
  open,
  preselectedEventId,
  onClose,
  onSuccess,
}: LancarExtraModalProps) {
  const { activeCompany, events, clients } = useWorkspace();
  const { showToast } = useToast();

  const eligibleEvents = useMemo(
    () => events.filter((ev) => ev.status !== 'CANCELADO'),
    [events]
  );

  const [step, setStep] = useState<'CONFIG' | 'ACCEPT_AND_PIX' | 'DONE'>('CONFIG');
  const [selectedEventId, setSelectedEventId] = useState('');
  const [extraType, setExtraType] = useState<ExtraTypeKey>('HORA_EXTRA');
  const [quantity, setQuantity] = useState('1');
  const [unitPriceMask, setUnitPriceMask] = useState(maskCurrencyBRLInput('120000'));
  const [notes, setNotes] = useState('');
  const [signerName, setSignerName] = useState('');
  const [signerCpf, setSignerCpf] = useState('');
  const [signatureBase64, setSignatureBase64] = useState<string | null>(null);
  const [acceptedMiniTerm, setAcceptedMiniTerm] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const [createdResult, setCreatedResult] = useState<{
    charge: FinancialCharge;
    addendum: ContractAddendum;
  } | null>(null);
  const [copiedPix, setCopiedPix] = useState(false);

  useEffect(() => {
    if (!open) return;
    setStep('CONFIG');
    setFormError(null);
    setCreatedResult(null);
    setSignatureBase64(null);
    setAcceptedMiniTerm(true);
    setCopiedPix(false);
    setNotes('');
    setQuantity('1');
    setExtraType('HORA_EXTRA');
    setUnitPriceMask(maskCurrencyBRLInput('120000'));

    const initialEvent =
      eligibleEvents.find((ev) => ev.id === preselectedEventId) ||
      eligibleEvents.find((ev) => ev.status === 'EM_PRODUCAO' || ev.status === 'CONFIRMADO') ||
      eligibleEvents[0];

    if (initialEvent) {
      setSelectedEventId(initialEvent.id);
      const client = clients.find((c) => c.id === initialEvent.clientId);
      setSignerName(client?.name || '');
      setSignerCpf(client?.document || '');
    } else {
      setSelectedEventId('');
      setSignerName('');
      setSignerCpf('');
    }
  }, [open, preselectedEventId, eligibleEvents, clients]);

  const selectedEvent: EventItem | undefined = useMemo(
    () => eligibleEvents.find((ev) => ev.id === selectedEventId),
    [eligibleEvents, selectedEventId]
  );

  const selectedClient = useMemo(
    () => clients.find((c) => c.id === selectedEvent?.clientId),
    [clients, selectedEvent]
  );

  const activeExtraMeta =
    EXTRA_TYPES.find((item) => item.id === extraType) || EXTRA_TYPES[0];

  const numericQty = Math.max(1, Number.parseInt(quantity, 10) || 1);
  const unitPrice = parseCurrencyBRL(unitPriceMask);
  const totalAmount = Math.round(numericQty * unitPrice * 100) / 100;
  const splitPreview = useMemo(
    () => calculateSplit(totalAmount, 'PIX', DEFAULT_PLATFORM_FEE_RULE),
    [totalAmount]
  );

  const instantPixCode = useMemo(() => {
    const cleanId = (selectedEvent?.id || 'diad').replace(/[^a-zA-Z0-9]/g, '').slice(0, 12);
    return `00020126580014BR.GOV.BCB.PIX0136diad-${cleanId}-${totalAmount.toFixed(
      2
    )}5204000053039865408${totalAmount.toFixed(2)}5802BR5916${BRAND_CONFIG.shortName.toUpperCase()} PAY6009SAO PAULO6304A1B2`;
  }, [selectedEvent?.id, totalAmount]);

  const handleSelectExtraType = (typeId: ExtraTypeKey) => {
    setExtraType(typeId);
    const meta = EXTRA_TYPES.find((t) => t.id === typeId);
    if (meta) {
      setUnitPriceMask(maskCurrencyBRLInput(String(Math.round(meta.defaultUnitPrice * 100))));
    }
  };

  const handleEventChange = (nextEventId: string) => {
    setSelectedEventId(nextEventId);
    const ev = eligibleEvents.find((item) => item.id === nextEventId);
    if (ev) {
      const client = clients.find((c) => c.id === ev.clientId);
      setSignerName(client?.name || '');
      setSignerCpf(client?.document || '');
    }
  };

  const handleProceedToSign = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!selectedEvent) {
      setFormError('Selecione o evento em andamento.');
      return;
    }
    if (totalAmount <= 0) {
      setFormError('Informe um valor unitário maior que zero.');
      return;
    }
    setStep('ACCEPT_AND_PIX');
  };

  const handleConfirmExtra = async () => {
    setFormError(null);
    if (!activeCompany || !selectedEvent) {
      setFormError('Empresa ativa ou evento não localizado.');
      return;
    }
    if (signerName.trim().length < 3) {
      setFormError('Informe o nome completo de quem está autorizando o extra.');
      return;
    }
    if (!acceptedMiniTerm) {
      setFormError('Confirme o aceite do Mini-Termo antes de finalizar.');
      return;
    }
    if (!signatureBase64) {
      setFormError('Colete a assinatura rápida com o dedo no quadro acima.');
      return;
    }

    setIsSaving(true);
    try {
      const todayIso = new Date().toISOString().slice(0, 10);
      const summaryLabel = `${activeExtraMeta.label} (${numericQty} ${activeExtraMeta.unitLabel})`;
      const fullDescription = notes.trim()
        ? `${summaryLabel} — ${notes.trim()}`
        : `${summaryLabel} no evento ${selectedEvent.title}`;

      // 1. Cria cobrança Pix imediata com Split no Financeiro
      const createdCharges = await financeService.createChargesWithSplit({
        companyId: activeCompany.id,
        clientId: selectedEvent.clientId,
        clientName: selectedClient?.name || signerName.trim() || 'Contratante',
        clientWhatsapp: selectedClient?.whatsapp,
        eventId: selectedEvent.id,
        eventTitle: selectedEvent.title,
        description: `Extra Dia D · ${summaryLabel}`,
        method: 'PIX',
        totalAmount,
        firstDueDate: todayIso,
        isInstallment: false,
      });

      const primaryCharge = createdCharges[0];

      // 2. Salva automaticamente o Aditivo Relâmpago ASSINADO no Jurídico
      const companyDisplayName = getCompanyDisplayName(activeCompany);
      const companyLegalName =
        activeCompany.type === 'PJ'
          ? activeCompany.legalName || companyDisplayName
          : activeCompany.fullName || companyDisplayName;

      const createdAddendum = await juridicoService.createInstantSignedAddendum({
        companyId: activeCompany.id,
        companyDisplayName,
        companyLegalName,
        companyDocument: getCompanyDocument(activeCompany),
        companyCityState: activeCompany.cityState,
        clientId: selectedEvent.clientId,
        clientName: selectedClient?.name || signerName.trim() || 'Contratante',
        clientDocument: selectedClient?.document || signerCpf || 'Não informado',
        clientWhatsapp: selectedClient?.whatsapp,
        eventId: selectedEvent.id,
        eventTitle: selectedEvent.title,
        eventDate: selectedEvent.date,
        eventVenue: selectedEvent.venue,
        title: `Aditivo Relâmpago (Dia D) · ${activeExtraMeta.label}`,
        category: activeExtraMeta.addendumCategory,
        description: fullDescription,
        additionalValue: totalAmount,
        currentDateIso: todayIso,
        signerName: signerName.trim(),
        signerCpf: signerCpf.trim() || '000.000.000-00',
        signatureImageBase64: signatureBase64,
        generatedChargeId: primaryCharge.id,
      });

      setCreatedResult({ charge: primaryCharge, addendum: createdAddendum });
      setStep('DONE');
      showToast('Extra registrado no Jurídico e no Financeiro', {
        description: `${summaryLabel} · ${formatCurrencyBRL(totalAmount)}`,
        variant: 'success',
      });
      onSuccess?.({ charge: primaryCharge, addendum: createdAddendum });
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Não foi possível registrar o extra do evento.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleCopyPix = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedPix(true);
      showToast('Código Pix Copia e Cola copiado', { variant: 'success' });
      setTimeout(() => setCopiedPix(false), 2000);
    } catch {
      setCopiedPix(false);
    }
  };

  return (
    <Modal
      open={open}
      title="Lançar Extra no Evento (Dia D)"
      description="Aditivo Relâmpago + assinatura na tela + Pix na hora integrado ao Jurídico e Financeiro."
      onClose={() => !isSaving && onClose()}
      maxWidthClass="max-w-2xl"
    >
      {eligibleEvents.length === 0 ? (
        <div className="py-6 text-center space-y-3">
          <p className="text-sm text-slate-600">
            Cadastre ou confirme ao menos um evento em <strong>Clientes &amp; Eventos</strong> para
            lançar extras no Dia D.
          </p>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-5 rounded-xl bg-zinc-950 text-white text-sm font-semibold"
          >
            Fechar
          </button>
        </div>
      ) : step === 'CONFIG' ? (
        <form onSubmit={handleProceedToSign} className="space-y-4">
          {/* 1. Evento em andamento */}
          <div>
            <label
              htmlFor="extra-event-select"
              className="block text-xs font-semibold text-slate-700 mb-1.5"
            >
              1. Selecione o Evento em Andamento
            </label>
            <select
              id="extra-event-select"
              value={selectedEventId}
              onChange={(e) => handleEventChange(e.target.value)}
              className="w-full h-11 px-3 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
            >
              {eligibleEvents.map((ev) => {
                const evClient = clients.find((c) => c.id === ev.clientId);
                return (
                  <option key={ev.id} value={ev.id}>
                    {ev.title} · {formatDateBR(ev.date)}
                    {evClient ? ` (${evClient.name})` : ''}
                  </option>
                );
              })}
            </select>
          </div>

          {/* 2. Tipo de Extra */}
          <div>
            <span className="block text-xs font-semibold text-slate-700 mb-1.5">
              2. Tipo de Extra Solicitado
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {EXTRA_TYPES.map((item) => {
                const Icon = item.icon;
                const active = extraType === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectExtraType(item.id)}
                    className={`min-h-[52px] px-3 py-2.5 rounded-xl border text-left flex items-center gap-2.5 transition-colors ${
                      active
                        ? 'bg-zinc-950 border-zinc-950 text-white'
                        : 'bg-white border-slate-200 hover:border-slate-300 text-slate-800'
                    }`}
                  >
                    <Icon
                      className={`w-4 h-4 shrink-0 ${active ? 'text-amber-400' : 'text-amber-600'}`}
                      aria-hidden="true"
                    />
                    <span className="text-xs font-semibold leading-tight">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3. Quantidade e Valor */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="extra-qty"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Quantidade ({activeExtraMeta.unitLabel})
              </label>
              <input
                id="extra-qty"
                type="number"
                min={1}
                step={1}
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 bg-white text-sm font-mono tabular-nums text-slate-900 focus:outline-none focus:border-amber-600"
              />
            </div>

            <div>
              <label
                htmlFor="extra-unit-price"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Valor Unitário (R$)
              </label>
              <input
                id="extra-unit-price"
                type="text"
                inputMode="numeric"
                value={unitPriceMask}
                onChange={(e) => setUnitPriceMask(maskCurrencyBRLInput(e.target.value))}
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 bg-white text-sm font-mono tabular-nums text-slate-900 focus:outline-none focus:border-amber-600"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="extra-notes"
              className="block text-xs font-semibold text-slate-700 mb-1.5"
            >
              Detalhe rápido (opcional)
            </label>
            <input
              id="extra-notes"
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ex: Extensão de pista e bar das 02h às 03h"
              className="w-full h-11 px-3.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:border-amber-600"
            />
          </div>

          {/* Resumo com Split Transparente */}
          <div className="p-4 rounded-xl bg-zinc-950 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <p className="text-[11px] text-zinc-400">Total do Aditivo Relâmpago (Pix na Hora)</p>
              <p className="font-mono tabular-nums text-2xl font-semibold text-white mt-0.5">
                {formatCurrencyBRL(totalAmount)}
              </p>
            </div>
            <div className="sm:text-right text-xs space-y-0.5">
              <p className="text-zinc-400 font-mono tabular-nums">
                Split {BRAND_CONFIG.shortName}: -{formatCurrencyBRL(splitPreview.platformFee)}
              </p>
              <p className="text-emerald-400 font-mono tabular-nums font-semibold">
                Líquido Buffet: {formatCurrencyBRL(splitPreview.buffetNetAmount)}
              </p>
            </div>
          </div>

          {formError && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-center gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{formError}</span>
            </div>
          )}

          <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-4 rounded-xl border border-slate-200 text-slate-700 text-sm font-medium hover:bg-slate-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="min-h-[44px] px-5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-sm font-semibold inline-flex items-center justify-center gap-2"
            >
              <Zap className="w-4 h-4" aria-hidden="true" />
              Gerar Mini-Termo + Pix
            </button>
          </div>
        </form>
      ) : step === 'ACCEPT_AND_PIX' ? (
        <div className="space-y-4">
          {/* Mini-Termo de Aceite */}
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs text-slate-700 leading-relaxed">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200">
              <span className="font-semibold text-slate-900 flex items-center gap-1.5">
                <FileSignature className="w-4 h-4 text-amber-600" aria-hidden="true" />
                Mini-Termo de Aceite de Extra (Dia D)
              </span>
              <span className="font-mono tabular-nums font-semibold text-slate-900">
                {formatCurrencyBRL(totalAmount)}
              </span>
            </div>
            <p>
              Autorizo a inclusão imediata de{' '}
              <strong>
                {numericQty} {activeExtraMeta.unitLabel} de {activeExtraMeta.label}
              </strong>{' '}
              no evento <strong>{selectedEvent?.title}</strong>
              {notes.trim() ? ` (${notes.trim()})` : ''}, no valor total de{' '}
              <strong className="font-mono">{formatCurrencyBRL(totalAmount)}</strong>, com
              pagamento imediato via Pix e validade como Termo Aditivo ao contrato principal (MP
              2.200-2/2001).
            </p>
          </div>

          {/* Dados do Signatário */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="extra-signer-name"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Nome de quem autoriza (Contratante/Anfitrião)
              </label>
              <input
                id="extra-signer-name"
                type="text"
                value={signerName}
                onChange={(e) => setSignerName(e.target.value)}
                className="w-full h-11 px-3 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:border-amber-600"
              />
            </div>
            <div>
              <label
                htmlFor="extra-signer-cpf"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                CPF (opcional no ato, recomendado)
              </label>
              <input
                id="extra-signer-cpf"
                type="text"
                inputMode="numeric"
                value={signerCpf}
                onChange={(e) => setSignerCpf(maskCPF(e.target.value))}
                placeholder="000.000.000-00"
                className="w-full h-11 px-3 rounded-xl border border-slate-300 text-sm font-mono tabular-nums text-slate-900 focus:outline-none focus:border-amber-600"
              />
            </div>
          </div>

          {/* Assinatura no Dedo */}
          <SignaturePadCanvas onChange={setSignatureBase64} disabled={isSaving} />

          {/* QR Code Pix Imediato */}
          <div className="p-4 rounded-xl bg-white border border-slate-200 flex flex-col sm:flex-row items-center gap-4">
            <SimulatedQrCodeSvg
              seed={instantPixCode}
              sizeClass="w-32 h-32"
              label="QR Code Pix imediato para extra do evento"
            />
            <div className="flex-1 min-w-0 space-y-2 text-center sm:text-left">
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                <QrCode className="w-4 h-4" aria-hidden="true" />
                Pix Imediato na Tela ({formatCurrencyBRL(totalAmount)})
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                O anfitrião pode escanear o QR Code agora mesmo ou copiar o código Pix. Ao
                confirmar abaixo, o Aditivo Assinado e a Cobrança são gravados automaticamente.
              </p>
              <button
                type="button"
                onClick={() => handleCopyPix(instantPixCode)}
                className="min-h-[38px] px-3 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5"
              >
                {copiedPix ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                    Pix Copiado
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                    Copiar Pix Copia e Cola
                  </>
                )}
              </button>
            </div>
          </div>

          <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={acceptedMiniTerm}
              onChange={(e) => setAcceptedMiniTerm(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-amber-600 shrink-0"
            />
            <span>
              Confirmo o aceite deste Aditivo Relâmpago para inclusão imediata no contrato e no
              financeiro do evento.
            </span>
          </label>

          {formError && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-center gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{formError}</span>
            </div>
          )}

          <div className="flex flex-col-reverse sm:flex-row justify-between gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setStep('CONFIG')}
              disabled={isSaving}
              className="min-h-[44px] px-4 rounded-xl border border-slate-200 text-slate-700 text-sm font-medium hover:bg-slate-50"
            >
              Voltar e Ajustar
            </button>
            <button
              type="button"
              disabled={isSaving}
              onClick={handleConfirmExtra}
              className="min-h-[44px] px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center justify-center gap-2"
            >
              <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
              {isSaving ? 'Registrando Aditivo e Pix...' : 'Confirmar Aceite & Salvar Cobrança'}
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-5 py-2">
          <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 flex items-start gap-3">
            <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-1">
              <p className="text-sm font-semibold text-emerald-950">
                Aditivo Relâmpago assinado e Cobrança Pix registrados!
              </p>
              <p className="text-xs text-emerald-800 leading-relaxed">
                O Termo Aditivo <strong>#{createdResult?.addendum.number}</strong> foi salvo como{' '}
                <strong>Assinado</strong> no Módulo Jurídico com certificado SHA-256 e a cobrança
                Pix com Split já consta no Módulo Financeiro.
              </p>
            </div>
          </div>

          {createdResult?.charge.pixCopyPaste && (
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row items-center gap-4">
              <SimulatedQrCodeSvg
                seed={createdResult.charge.pixCopyPaste}
                sizeClass="w-32 h-32"
              />
              <div className="flex-1 min-w-0 space-y-2 text-center sm:text-left">
                <p className="text-xs font-semibold text-slate-900">
                  {createdResult.charge.description}
                </p>
                <p className="font-mono tabular-nums text-lg font-semibold text-emerald-700">
                  {formatCurrencyBRL(createdResult.charge.grossAmount)}
                </p>
                <p className="text-[11px] font-mono text-slate-500 break-all">
                  Ref. {createdResult.charge.gatewayChargeId}
                </p>
                <button
                  type="button"
                  onClick={() => handleCopyPix(createdResult.charge.pixCopyPaste || '')}
                  className="min-h-[40px] px-4 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Copy className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                  Copiar Pix Copia e Cola
                </button>
              </div>
            </div>
          )}

          <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-100">
            <span className="text-xs text-slate-500 inline-flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-amber-600" aria-hidden="true" />
              Integrado ao Jurídico &amp; Financeiro
            </span>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-sm font-semibold"
            >
              Concluir
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
