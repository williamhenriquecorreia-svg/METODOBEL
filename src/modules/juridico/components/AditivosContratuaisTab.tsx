import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  CircleDollarSign,
  Copy,
  ExternalLink,
  FilePlus2,
  Lock,
  MessageCircle,
  Plus,
  Printer,
} from 'lucide-react';
import { EmptyState, MaskedInput, Modal, StatusBadge } from '../../../components/ui';
import { BRAND_CONFIG } from '../../../config/brand';
import { useToast } from '../../../contexts/ToastContext';
import {
  formatCurrencyBRL,
  formatDateBR,
  parseCurrencyBRL,
} from '../../../utils/formatters';
import type { PaymentMethod } from '../../financeiro/types';
import {
  ADDENDUM_CATEGORY_LABELS,
  buildSignaturePublicUrl,
  buildWhatsAppSignatureUrl,
  getContractStatusMeta,
} from '../contractEngine';
import type { AddendumCategory, ContractAddendum, LegalContract } from '../types';
import { ContractA4Preview } from './ContractA4Preview';

interface AditivosContratuaisTabProps {
  contracts: LegalContract[];
  addenda: ContractAddendum[];
  hasFinanceiroAccess: boolean;
  preselectedContractId?: string | null;
  referenceDateIso: string;
  onPreselectionConsumed: () => void;
  onCreateAddendum: (input: {
    contract: LegalContract;
    title: string;
    category: AddendumCategory;
    description: string;
    additionalValue: number;
    generateFinancialCharge: boolean;
    chargeMethod: PaymentMethod;
    chargeDueDate: string;
  }) => Promise<void>;
  onOpenPublicSignRoute: (token: string) => void;
  onGoToFinanceiro: () => void;
}

const CATEGORY_OPTIONS: { id: AddendumCategory; label: string; sampleTitle: string }[] = [
  {
    id: 'CONVIDADOS_EXTRAS',
    label: 'Aumento de nº de convidados',
    sampleTitle: 'Acréscimo de +30 Convidados Extras',
  },
  {
    id: 'HORAS_EXTRAS',
    label: 'Horas extras de festa',
    sampleTitle: 'Prorrogação de +2 Horas Extras de Serviço',
  },
  {
    id: 'ILHA_OPEN_BAR',
    label: 'Inclusão de ilha gastronômica / open bar',
    sampleTitle: 'Inclusão de Ilha Gastronômica / Open Bar Premium',
  },
  {
    id: 'OUTRO',
    label: 'Outro acréscimo operacional',
    sampleTitle: 'Aditivo Operacional Complementar',
  },
];

export function AditivosContratuaisTab({
  contracts,
  addenda,
  hasFinanceiroAccess,
  preselectedContractId,
  referenceDateIso,
  onPreselectionConsumed,
  onCreateAddendum,
  onOpenPublicSignRoute,
  onGoToFinanceiro,
}: AditivosContratuaisTabProps) {
  const { showToast } = useToast();
  const eligibleContracts = useMemo(
    () => contracts.filter((c) => c.status !== 'CANCELADO'),
    [contracts]
  );

  const [modalOpen, setModalOpen] = useState(false);
  const [selectedContractId, setSelectedContractId] = useState(eligibleContracts[0]?.id || '');
  const [category, setCategory] = useState<AddendumCategory>('CONVIDADOS_EXTRAS');
  const [title, setTitle] = useState('Acréscimo de +30 Convidados Extras');
  const [description, setDescription] = useState('');
  const [amountInput, setAmountInput] = useState('R$ 4.500,00');
  const [generateCharge, setGenerateCharge] = useState(hasFinanceiroAccess);
  const [chargeMethod, setChargeMethod] = useState<PaymentMethod>('PIX');
  const [chargeDueDate, setChargeDueDate] = useState(referenceDateIso);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [previewAddendum, setPreviewAddendum] = useState<ContractAddendum | null>(null);

  useEffect(() => {
    if (preselectedContractId && eligibleContracts.some((c) => c.id === preselectedContractId)) {
      setSelectedContractId(preselectedContractId);
      setModalOpen(true);
      onPreselectionConsumed();
    }
  }, [preselectedContractId, eligibleContracts, onPreselectionConsumed]);

  useEffect(() => {
    if (!eligibleContracts.some((c) => c.id === selectedContractId) && eligibleContracts[0]) {
      setSelectedContractId(eligibleContracts[0].id);
    }
  }, [eligibleContracts, selectedContractId]);

  const handleOpenNew = () => {
    if (eligibleContracts.length === 0) {
      showToast('Emita um contrato antes de criar um termo aditivo', { variant: 'warning' });
      return;
    }
    setGenerateCharge(hasFinanceiroAccess);
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const contract = eligibleContracts.find((c) => c.id === selectedContractId);
    const additionalValue = parseCurrencyBRL(amountInput);

    if (!contract) {
      showToast('Selecione um contrato válido', { variant: 'warning' });
      return;
    }
    if (!title.trim() || !description.trim()) {
      showToast('Preencha o título e a descrição dos extras', { variant: 'warning' });
      return;
    }
    if (additionalValue <= 0) {
      showToast('Informe um valor adicional maior que zero', { variant: 'warning' });
      return;
    }

    setIsSubmitting(true);
    try {
      await onCreateAddendum({
        contract,
        title: title.trim(),
        category,
        description: description.trim(),
        additionalValue,
        generateFinancialCharge: hasFinanceiroAccess && generateCharge,
        chargeMethod,
        chargeDueDate,
      });
      setModalOpen(false);
      setDescription('');
    } finally {
      setIsSubmitting(false);
    }
  };

  const totalAddendaValue = useMemo(
    () => addenda.reduce((acc, a) => acc + a.additionalValue, 0),
    [addenda]
  );

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Controle de Extras &amp; Termos Aditivos
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            Formalize convidados extras, horas adicionais ou ilhas gastronômicas e lance a cobrança
            automaticamente no Módulo Financeiro.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <div className="text-right hidden sm:block">
            <p className="text-[11px] text-slate-500">Receita em Aditivos</p>
            <p className="font-mono tabular-nums text-sm font-semibold text-emerald-700">
              {formatCurrencyBRL(totalAddendaValue)}
            </p>
          </div>
          <button
            type="button"
            onClick={handleOpenNew}
            className="min-h-[40px] px-4 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            Novo Termo Aditivo
          </button>
        </div>
      </div>

      {/* Addenda List */}
      {addenda.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-6">
          <EmptyState
            icon={<FilePlus2 className="w-6 h-6" aria-hidden="true" />}
            title="Nenhum termo aditivo emitido nesta operação"
            description="Crie um termo aditivo vinculado a qualquer contrato ativo para formalizar extras com assinatura eletrônica e cobrança integrada."
            actionLabel="Criar Primeiro Aditivo"
            onAction={handleOpenNew}
          />
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-100">
          {addenda.map((item) => {
            const st = getContractStatusMeta(item.status);
            const code = `${item.contractCode}-AD${String(item.number).padStart(2, '0')}`;
            const signUrl = buildSignaturePublicUrl(item.signatureToken);
            const waUrl = buildWhatsAppSignatureUrl({
              phone: item.clientWhatsapp,
              clientName: item.clientName,
              companyName: item.companyDisplayName,
              documentTitle: `Termo Aditivo nº ${String(item.number).padStart(2, '0')} (${item.title})`,
              eventTitle: item.eventTitle,
              signatureUrl: signUrl,
            });

            return (
              <div
                key={item.id}
                className="p-5 flex flex-col xl:flex-row xl:items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors"
              >
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2.5 text-xs text-slate-500">
                    <span className="font-mono tabular-nums font-semibold text-slate-800">
                      {code}
                    </span>
                    <span aria-hidden="true">·</span>
                    <StatusBadge label={st.label} tone={st.tone} />
                    <span aria-hidden="true">·</span>
                    <span>{ADDENDUM_CATEGORY_LABELS[item.category]}</span>
                    {item.generatedChargeId && (
                      <>
                        <span aria-hidden="true">·</span>
                        <button
                          type="button"
                          onClick={onGoToFinanceiro}
                          className="text-emerald-700 hover:text-emerald-800 font-medium inline-flex items-center gap-1"
                        >
                          <CircleDollarSign className="w-3.5 h-3.5" aria-hidden="true" />
                          Cobrança lançada no Financeiro
                        </button>
                      </>
                    )}
                  </div>

                  <h3 className="text-sm sm:text-base font-semibold text-slate-900">
                    {item.title}
                  </h3>

                  <p className="text-xs text-slate-600 line-clamp-2">{item.description}</p>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                    <span>Contrato: {item.contractCode}</span>
                    <span aria-hidden="true">·</span>
                    <span>{item.clientName}</span>
                    <span aria-hidden="true">·</span>
                    <span>{item.eventTitle} ({formatDateBR(item.eventDate)})</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums font-semibold text-emerald-700">
                      + {formatCurrencyBRL(item.additionalValue)}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setPreviewAddendum(item)}
                    className="min-h-[38px] px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Printer className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                    Visualizar / PDF
                  </button>

                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(signUrl);
                        showToast('Link do aditivo copiado', { variant: 'success' });
                      } catch {
                        showToast('Link do aditivo pronto', { description: signUrl, variant: 'info' });
                      }
                    }}
                    className="min-h-[38px] px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Copy className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                    Copiar Link
                  </button>

                  <button
                    type="button"
                    onClick={() => onOpenPublicSignRoute(item.signatureToken)}
                    className="min-h-[38px] px-3 rounded-lg border border-amber-200 bg-amber-50/70 hover:bg-amber-100 text-amber-800 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                    Assinar
                  </button>

                  <a
                    href={waUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[38px] px-3 rounded-lg border border-emerald-200 bg-emerald-50/70 hover:bg-emerald-100 text-emerald-800 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
                    WhatsApp
                  </a>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create Addendum Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Novo Termo Aditivo Contratual"
        description="Formalize extras do evento e opcionalmente lance a cobrança automática no Módulo Financeiro."
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="add-contract" className="text-xs font-semibold text-slate-700 block mb-1.5">
              Contrato Original Vinculado
            </label>
            <select
              id="add-contract"
              value={selectedContractId}
              onChange={(e) => setSelectedContractId(e.target.value)}
              className="w-full h-11 px-3.5 rounded-lg border border-slate-200 bg-white text-sm text-slate-900 focus:border-amber-500 focus:outline-none"
            >
              {eligibleContracts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code} · {c.eventTitle} ({c.clientName})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="add-category" className="text-xs font-semibold text-slate-700 block mb-1.5">
                Tipo de Alteração / Extra
              </label>
              <select
                id="add-category"
                value={category}
                onChange={(e) => {
                  const next = e.target.value as AddendumCategory;
                  setCategory(next);
                  const found = CATEGORY_OPTIONS.find((opt) => opt.id === next);
                  if (found) setTitle(found.sampleTitle);
                }}
                className="w-full h-11 px-3.5 rounded-lg border border-slate-200 bg-white text-sm text-slate-900 focus:border-amber-500 focus:outline-none"
              >
                {CATEGORY_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <MaskedInput
                id="add-value"
                label="Valor Adicional (R$)"
                mask="currency"
                value={amountInput}
                onValueChange={setAmountInput}
                placeholder="R$ 0,00"
                required
              />
            </div>
          </div>

          <div>
            <label htmlFor="add-title" className="text-xs font-semibold text-slate-700 block mb-1.5">
              Título do Termo Aditivo
            </label>
            <input
              id="add-title"
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ex.: Acréscimo de +30 convidados no cardápio Signature"
              className="w-full h-11 px-3.5 rounded-lg border border-slate-200 bg-white text-sm text-slate-900 focus:border-amber-500 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="add-desc" className="text-xs font-semibold text-slate-700 block mb-1.5">
              Detalhamento Operacional (entra na Cláusula 1ª)
            </label>
            <textarea
              id="add-desc"
              rows={3}
              required
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Descreva exatamente os convidados extras, horas adicionais, itens de cardápio ou estrutura incluída..."
              className="w-full p-3.5 rounded-lg border border-slate-200 bg-white text-sm text-slate-900 focus:border-amber-500 focus:outline-none"
            />
          </div>

          {/* Financeiro Integration Box */}
          <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-3">
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={hasFinanceiroAccess && generateCharge}
                disabled={!hasFinanceiroAccess}
                onChange={(e) => setGenerateCharge(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-amber-600"
              />
              <div className="min-w-0">
                <span className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                  {hasFinanceiroAccess ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                  ) : (
                    <Lock className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                  )}
                  Gerar cobrança automática no Módulo Financeiro
                </span>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {hasFinanceiroAccess
                    ? `Ao salvar o aditivo, cria automaticamente uma nova cobrança vinculada ao mesmo cliente e evento com cálculo ${BRAND_CONFIG.payName}.`
                    : 'Ative o módulo Financeiro & Cobranças na Loja de Módulos para habilitar o lançamento automático.'}
                </p>
              </div>
            </label>

            {hasFinanceiroAccess && generateCharge && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-200">
                <div>
                  <label htmlFor="add-pay-method" className="text-[11px] font-medium text-slate-600 block mb-1">
                    Método da Cobrança
                  </label>
                  <select
                    id="add-pay-method"
                    value={chargeMethod}
                    onChange={(e) => setChargeMethod(e.target.value as PaymentMethod)}
                    className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-white text-xs text-slate-900"
                  >
                    <option value="PIX">Pix (Split R$ 2,90)</option>
                    <option value="BOLETO">Boleto Bancário (Split R$ 2,90)</option>
                    <option value="CARTAO">Link de Cartão (Split 1,5%)</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="add-pay-due" className="text-[11px] font-medium text-slate-600 block mb-1">
                    Data de Vencimento
                  </label>
                  <input
                    id="add-pay-due"
                    type="date"
                    value={chargeDueDate}
                    onChange={(e) => setChargeDueDate(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-white text-xs text-slate-900 font-mono"
                  />
                </div>
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="min-h-[40px] px-4 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="min-h-[40px] px-5 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-semibold disabled:opacity-50"
            >
              {isSubmitting ? 'Salvando Aditivo...' : 'Emitir Termo Aditivo'}
            </button>
          </div>
        </form>
      </Modal>

      {/* A4 Preview Modal for Addendum */}
      <Modal
        open={Boolean(previewAddendum)}
        onClose={() => setPreviewAddendum(null)}
        title={
          previewAddendum
            ? `${previewAddendum.contractCode}-AD${String(previewAddendum.number).padStart(2, '0')} · ${previewAddendum.title}`
            : ''
        }
        description="Visualização do Termo Aditivo em folha A4."
        maxWidthClass="max-w-4xl"
      >
        {previewAddendum && (
          <div className="space-y-4">
            <div className="no-print flex justify-end gap-2 pb-3 border-b border-slate-200">
              <button
                type="button"
                onClick={() => {
                  const token = previewAddendum.signatureToken;
                  setPreviewAddendum(null);
                  onOpenPublicSignRoute(token);
                }}
                className="min-h-[38px] px-3 rounded-lg border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-800 text-xs font-medium inline-flex items-center gap-1.5"
              >
                <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                Abrir Assinatura Pública
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="min-h-[38px] px-4 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Printer className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                Exportar / Imprimir PDF
              </button>
            </div>

            <div className="bel-print-root bg-slate-100/80 p-3 sm:p-6 rounded-xl">
              <ContractA4Preview
                code={`${previewAddendum.contractCode}-AD${String(previewAddendum.number).padStart(2, '0')}`}
                title={`Termo Aditivo · ${previewAddendum.title}`}
                companyDisplayName={previewAddendum.companyDisplayName}
                companyLegalName={previewAddendum.companyLegalName}
                companyDocument={previewAddendum.companyDocument}
                companyCityState={previewAddendum.companyCityState}
                clientName={previewAddendum.clientName}
                clientDocument={previewAddendum.clientDocument}
                eventTitle={previewAddendum.eventTitle}
                eventDate={previewAddendum.eventDate}
                eventVenue={previewAddendum.eventVenue}
                totalValue={previewAddendum.additionalValue}
                body={previewAddendum.body}
                signatureCertificate={previewAddendum.signatureCertificate}
              />
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
