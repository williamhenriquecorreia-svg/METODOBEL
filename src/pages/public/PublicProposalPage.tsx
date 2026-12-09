import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  CreditCard,
  FileCheck2,
  FileDown,
  MapPin,
  MessageCircle,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react';
import { CommercialProposalPdfTemplate, PdfReportModal } from '../../components/pdf';
import { BrandLogo, Modal, StatusBadge } from '../../components/ui';
import { BRAND_CONFIG } from '../../config/brand';
import { useToast } from '../../contexts/ToastContext';
import {
  buildWhatsAppLeadUrl,
  calculateDepositAmount,
  calculateProposalLineTotal,
  PROPOSAL_CATEGORY_LABELS,
} from '../../modules/comercial/comercialEngine';
import type {
  CommercialProposal,
  ProposalItemCategory,
  ProposalLineItem,
  ProposalStatus,
} from '../../modules/comercial/types';
import { comercialService } from '../../services/comercialService';
import {
  formatCurrencyBRL,
  formatDateBR,
  isValidCNPJ,
  isValidCPF,
  maskCpfOrCnpj,
  maskPhoneBR,
  onlyDigits,
} from '../../utils/formatters';

interface PublicProposalPageProps {
  token: string;
}

const PROPOSAL_STATUS_META: Record<
  ProposalStatus,
  { label: string; tone: 'neutral' | 'gold' | 'success' | 'danger' }
> = {
  RASCUNHO: { label: 'Rascunho', tone: 'neutral' },
  ENVIADA: { label: 'Aguardando Aprovação', tone: 'gold' },
  APROVADA: { label: 'Aprovada e Confirmada', tone: 'success' },
  EXPIRADA: { label: 'Proposta Expirada', tone: 'danger' },
};

function navigateInternal(path: string) {
  window.history.pushState({}, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

export function PublicProposalPage({ token }: PublicProposalPageProps) {
  const { showToast } = useToast();
  const [proposal, setProposal] = useState<CommercialProposal | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  const [approvalModalOpen, setApprovalModalOpen] = useState(false);
  const [clientName, setClientName] = useState('');
  const [clientDoc, setClientDoc] = useState('');
  const [clientWhatsapp, setClientWhatsapp] = useState('');
  const [clientEmail, setClientEmail] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [isApproving, setIsApproving] = useState(false);
  const [pdfOpen, setPdfOpen] = useState(false);

  useEffect(() => {
    let active = true;
    async function load() {
      setIsLoading(true);
      setNotFound(false);
      try {
        const found = await comercialService.getPublicProposalByToken(token);
        if (!active) return;
        if (!found) {
          setNotFound(true);
          setProposal(null);
        } else {
          setProposal(found);
          setClientName(found.clientName);
          setClientWhatsapp(found.clientWhatsapp);
          setClientEmail(found.clientEmail || '');
        }
      } finally {
        if (active) setIsLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [token]);

  const groupedItems = useMemo(() => {
    if (!proposal) return [];
    const map = new Map<ProposalItemCategory, ProposalLineItem[]>();
    for (const item of proposal.items) {
      const list = map.get(item.category) || [];
      list.push(item);
      map.set(item.category, list);
    }
    return Array.from(map.entries());
  }, [proposal]);

  const handleOpenApproval = () => {
    if (!proposal) return;
    setClientName(proposal.clientName);
    setClientWhatsapp(proposal.clientWhatsapp);
    setClientEmail(proposal.clientEmail || '');
    setFormError(null);
    setApprovalModalOpen(true);
  };

  const handleApproveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!proposal) return;
    setFormError(null);

    if (clientName.trim().length < 3) {
      setFormError('Informe seu nome completo ou razão social.');
      return;
    }

    const docDigits = onlyDigits(clientDoc);
    const docValid =
      docDigits.length === 11
        ? isValidCPF(docDigits)
        : docDigits.length === 14
          ? isValidCNPJ(docDigits)
          : false;

    if (!docValid) {
      setFormError('Informe um CPF (11 dígitos) ou CNPJ (14 dígitos) válido para formalizar o evento.');
      return;
    }

    if (onlyDigits(clientWhatsapp).length < 10) {
      setFormError('Informe um WhatsApp válido com DDD.');
      return;
    }

    setIsApproving(true);
    try {
      const approved = await comercialService.approvePublicProposalByToken(token, {
        clientName: clientName.trim(),
        clientCpfOrCnpj: maskCpfOrCnpj(docDigits),
        clientWhatsapp,
        clientEmail: clientEmail.trim() || undefined,
      });
      setProposal(approved);
      setApprovalModalOpen(false);
      showToast('Orçamento aprovado com sucesso!', {
        description: 'Seu evento foi confirmado e o Portal do Cliente já está liberado.',
        variant: 'success',
      });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Não foi possível concluir a aprovação.'
      );
    } finally {
      setIsApproving(false);
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="text-center space-y-3">
          <div className="w-12 h-12 mx-auto rounded-xl bg-zinc-950 flex items-center justify-center">
            <BrandLogo variant="icon" surface="dark" size="sm" />
          </div>
          <p className="text-sm font-medium text-slate-600">
            Preparando sua proposta personalizada...
          </p>
        </div>
      </div>
    );
  }

  if (notFound || !proposal) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-4">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-red-50 text-red-600 flex items-center justify-center">
            <AlertCircle className="w-6 h-6" aria-hidden="true" />
          </div>
          <h1 className="text-lg font-semibold text-slate-900">Proposta não encontrada</h1>
          <p className="text-sm text-slate-500 leading-relaxed">
            O link desta proposta não está ativo ou foi gerado em outro dispositivo. Solicite o
            reenvio ao buffet responsável.
          </p>
          <button
            type="button"
            onClick={() => navigateInternal('/modulos/comercial')}
            className="min-h-[44px] px-5 rounded-xl bg-zinc-950 hover:bg-zinc-800 text-white text-sm font-semibold inline-flex items-center gap-2"
          >
            <ArrowLeft className="w-4 h-4 text-amber-400" aria-hidden="true" />
            Ir para {BRAND_CONFIG.name}
          </button>
        </div>
      </div>
    );
  }

  const statusMeta = PROPOSAL_STATUS_META[proposal.status];
  const depositAmount = calculateDepositAmount(
    proposal.totalValue,
    proposal.paymentTerms.depositPercent
  );
  const remainingAmount = Math.max(0, proposal.totalValue - depositAmount);
  const installmentValue =
    proposal.paymentTerms.installments > 0
      ? remainingAmount / proposal.paymentTerms.installments
      : remainingAmount;

  const isApproved = proposal.status === 'APROVADA';
  const isExpired = proposal.status === 'EXPIRADA';

  const whatsappContactUrl = buildWhatsAppLeadUrl({
    phone: proposal.companyWhatsapp,
    clientName: proposal.clientName,
    companyName: proposal.companyDisplayName,
    eventType: proposal.eventType,
    desiredDate: proposal.eventDate,
  });

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Compact Sticky Header (<=15% viewport height) */}
      <header className="sticky top-0 z-30 bg-zinc-950 text-white border-b border-zinc-800">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-zinc-900 border border-zinc-800 flex items-center justify-center shrink-0">
              <BrandLogo variant="icon" surface="dark" size="sm" />
            </div>
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-semibold text-white truncate">
                {proposal.companyDisplayName}
              </p>
              <p className="text-[11px] text-zinc-400 font-mono truncate">
                {proposal.code} · {proposal.companyCityState}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setPdfOpen(true)}
              className="min-h-[36px] px-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <FileDown className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Baixar Proposta em PDF</span>
              <span className="sm:hidden">PDF</span>
            </button>
            <a
              href={whatsappContactUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[36px] px-3 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-medium text-emerald-300 inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Falar com Atendimento</span>
              <span className="sm:hidden">WhatsApp</span>
            </a>
          </div>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
        {/* Approval Confirmation Banner */}
        {isApproved && (
          <section
            aria-label="Confirmação de orçamento aprovado"
            className="bg-emerald-950 text-white rounded-2xl p-5 sm:p-7 border border-emerald-800 space-y-5"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="w-11 h-11 rounded-xl bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 flex items-center justify-center shrink-0">
                  <CheckCircle2 className="w-6 h-6" aria-hidden="true" />
                </div>
                <div>
                  <p className="text-xs font-medium text-emerald-300">
                    Orçamento Aprovado · Reserva Confirmada
                  </p>
                  <h2 className="text-lg sm:text-xl font-semibold text-white mt-0.5">
                    Parabéns, {proposal.clientName}! Seu evento está confirmado.
                  </h2>
                  <p className="text-xs sm:text-sm text-emerald-100/80 mt-1 leading-relaxed">
                    Todas as etapas iniciais foram liberadas automaticamente para sua comodidade.
                  </p>
                </div>
              </div>

              {proposal.portalToken && (
                <button
                  type="button"
                  onClick={() => navigateInternal(`/portal-cliente/${proposal.portalToken}`)}
                  className="min-h-[48px] px-5 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors shrink-0"
                >
                  Acessar Meu Portal do Cliente
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-4 border-t border-emerald-800/80 text-xs">
              <div className="flex items-center gap-2.5 text-emerald-100">
                <Sparkles className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
                <span>Evento confirmado na agenda do buffet</span>
              </div>
              <div className="flex items-center gap-2.5 text-emerald-100">
                <CreditCard className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
                <span>
                  {proposal.generatedChargeId
                    ? 'Sinal financeiro gerado no Portal'
                    : 'Condições registradas no atendimento'}
                </span>
              </div>
              <div className="flex items-center gap-2.5 text-emerald-100">
                <FileCheck2 className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
                <span>
                  {proposal.generatedContractId
                    ? 'Minuta contratual preparada para revisão'
                    : 'Contrato sob solicitação ao buffet'}
                </span>
              </div>
            </div>
          </section>
        )}

        {/* Executive Presentation Card */}
        <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-7 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <span>Proposta Comercial</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono">{proposal.code}</span>
                <span aria-hidden="true">·</span>
                <StatusBadge label={statusMeta.label} tone={statusMeta.tone} />
              </div>
              <h1 className="text-xl sm:text-3xl font-semibold text-slate-900 tracking-tight mt-1.5 leading-snug">
                {proposal.title}
              </h1>
              <p className="text-xs sm:text-sm text-slate-500 mt-1">
                Preparada especialmente para <strong className="text-slate-800">{proposal.clientName}</strong>
              </p>
            </div>

            <div className="sm:text-right shrink-0">
              <p className="text-xs text-slate-500">Investimento por Convidado</p>
              <p className="font-mono tabular-nums text-lg font-semibold text-amber-700">
                {formatCurrencyBRL(proposal.perGuestValue)}
              </p>
            </div>
          </div>

          {proposal.introNote && (
            <p className="text-sm text-slate-600 leading-relaxed bg-slate-50 border border-slate-200/80 rounded-xl p-4">
              {proposal.introNote}
            </p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-4 border-t border-slate-100 text-xs">
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
              <span className="text-slate-500 flex items-center gap-1.5">
                <CalendarDays className="w-3.5 h-3.5 text-amber-600" aria-hidden="true" />
                Data do Evento
              </span>
              <p className="font-mono tabular-nums font-semibold text-slate-900 mt-1 text-sm">
                {formatDateBR(proposal.eventDate)}
              </p>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
              <span className="text-slate-500 flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-amber-600" aria-hidden="true" />
                Público Previsto
              </span>
              <p className="font-mono tabular-nums font-semibold text-slate-900 mt-1 text-sm">
                {proposal.guests} convidados
              </p>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
              <span className="text-slate-500 flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-amber-600" aria-hidden="true" />
                Local
              </span>
              <p className="font-semibold text-slate-900 mt-1 text-sm truncate" title={proposal.eventVenue}>
                {proposal.eventVenue}
              </p>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
              <span className="text-slate-500">Validade do Orçamento</span>
              <p className="font-mono tabular-nums font-semibold text-slate-900 mt-1 text-sm">
                Até {formatDateBR(proposal.validUntil)}
              </p>
            </div>
          </div>
        </section>

        {/* Detailed Items Breakdown */}
        <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-7 space-y-5">
          <div>
            <h2 className="text-base sm:text-lg font-semibold text-slate-900">
              Experiência &amp; Itens Inclusos
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Detalhamento completo de gastronomia, bebidas e equipe de serviço.
            </p>
          </div>

          <div className="space-y-5">
            {groupedItems.map(([category, items]) => (
              <div key={category} className="space-y-2.5">
                <h3 className="text-xs font-semibold text-amber-700 tracking-wide">
                  {PROPOSAL_CATEGORY_LABELS[category]}
                </h3>
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                  {items.map((item) => {
                    const lineTotal = calculateProposalLineTotal(item, proposal.guests);
                    return (
                      <div
                        key={item.id}
                        className="p-4 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="min-w-0 space-y-1">
                          <p className="text-sm font-semibold text-slate-900">{item.name}</p>
                          {item.description && (
                            <p className="text-xs text-slate-500 leading-relaxed">
                              {item.description}
                            </p>
                          )}
                          <p className="text-xs text-slate-500 font-mono tabular-nums">
                            {item.billingMode === 'POR_CONVIDADO'
                              ? `${formatCurrencyBRL(item.unitPrice)} × ${proposal.guests} convidados`
                              : `${item.quantity || 1}× valor fixo de ${formatCurrencyBRL(item.unitPrice)}`}
                          </p>
                        </div>
                        <div className="sm:text-right shrink-0">
                          <p className="font-mono tabular-nums text-sm sm:text-base font-semibold text-slate-900">
                            {formatCurrencyBRL(lineTotal)}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Investment Total & Payment Terms + Approval CTA */}
        <section className="bg-zinc-950 text-white rounded-2xl p-5 sm:p-7 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-zinc-800">
            <div>
              <p className="text-xs text-zinc-400">Investimento Total Estimado</p>
              <p
                data-testid="public-proposal-total"
                className="font-mono tabular-nums text-3xl sm:text-4xl font-semibold text-white mt-1"
              >
                {formatCurrencyBRL(proposal.totalValue)}
              </p>
              <p className="text-xs text-zinc-400 font-mono tabular-nums mt-1">
                Equivalente a {formatCurrencyBRL(proposal.perGuestValue)} por convidado ({proposal.guests} pax)
              </p>
            </div>

            <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-4 sm:min-w-[260px] space-y-1.5 text-xs">
              <p className="text-amber-400 font-semibold">Condição Sugerida</p>
              <p className="text-zinc-200 font-mono tabular-nums">
                Sinal ({proposal.paymentTerms.depositPercent}%):{' '}
                <strong>{formatCurrencyBRL(depositAmount)}</strong>
              </p>
              {remainingAmount > 0 && (
                <p className="text-zinc-300 font-mono tabular-nums">
                  Saldo: {proposal.paymentTerms.installments}x de{' '}
                  <strong>{formatCurrencyBRL(installmentValue)}</strong>
                </p>
              )}
              {proposal.paymentTerms.notes && (
                <p className="text-[11px] text-zinc-400 pt-1 leading-relaxed">
                  {proposal.paymentTerms.notes}
                </p>
              )}
            </div>
          </div>

          {isApproved ? (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-xs sm:text-sm text-emerald-300 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                Proposta aprovada em {proposal.approvedAt ? formatDateBR(proposal.approvedAt) : 'hoje'}.
              </p>
              {proposal.portalToken && (
                <button
                  type="button"
                  onClick={() => navigateInternal(`/portal-cliente/${proposal.portalToken}`)}
                  className="min-h-[48px] px-5 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
                >
                  Acessar Portal do Cliente
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>
              )}
            </div>
          ) : isExpired ? (
            <div className="p-4 rounded-xl bg-red-950/60 border border-red-800 text-xs text-red-200">
              A validade desta proposta expirou. Entre em contato pelo WhatsApp acima para
              atualizar valores e disponibilidade da data.
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-2.5 text-xs text-zinc-300 max-w-md">
                <ShieldCheck className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  Ao aprovar o orçamento, sua data é reservada, o sinal é liberado para pagamento e
                  você recebe acesso imediato ao Portal do Cliente.
                </span>
              </div>

              <button
                type="button"
                onClick={handleOpenApproval}
                className="min-h-[48px] px-6 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors shrink-0"
              >
                <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                Aprovar Orçamento
              </button>
            </div>
          )}
        </section>

        {/* Quiet Public Footer */}
        <footer className="py-5 text-center space-y-2.5">
          <div className="flex items-center justify-center gap-2 text-xs text-slate-500 flex-wrap">
            <span>Proposta comercial interativa · {proposal.companyDisplayName} ·</span>
            <BrandLogo variant="full" surface="light" size="sm" />
          </div>
          <button
            type="button"
            onClick={() => navigateInternal('/modulos/comercial')}
            className="text-xs font-medium text-slate-500 hover:text-slate-800 underline underline-offset-4"
          >
            Voltar ao painel do buffet
          </button>
        </footer>
      </main>

      {/* Approval Confirmation Modal */}
      <Modal
        open={approvalModalOpen}
        title="Confirmar Aprovação do Orçamento"
        description={`Confirme seus dados cadastrais para reservar ${formatDateBR(proposal.eventDate)} e liberar seu Portal do Cliente.`}
        onClose={() => !isApproving && setApprovalModalOpen(false)}
      >
        <form onSubmit={handleApproveSubmit} className="space-y-4" noValidate>
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between text-xs">
            <span className="text-slate-600">{proposal.title}</span>
            <span className="font-mono tabular-nums font-semibold text-slate-900">
              {formatCurrencyBRL(proposal.totalValue)}
            </span>
          </div>

          <div>
            <label
              htmlFor="approve-client-name"
              className="block text-xs font-semibold text-slate-700 mb-1.5"
            >
              Nome Completo ou Razão Social
            </label>
            <input
              id="approve-client-name"
              type="text"
              value={clientName}
              onChange={(e) => setClientName(e.target.value)}
              placeholder="Seu nome completo"
              className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:border-amber-600"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="approve-client-doc"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                CPF ou CNPJ
              </label>
              <input
                id="approve-client-doc"
                type="text"
                inputMode="numeric"
                value={clientDoc}
                onChange={(e) => setClientDoc(maskCpfOrCnpj(e.target.value))}
                placeholder="000.000.000-00"
                maxLength={18}
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 font-mono tabular-nums text-sm text-slate-900 focus:outline-none focus:border-amber-600"
              />
            </div>

            <div>
              <label
                htmlFor="approve-client-whatsapp"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                WhatsApp
              </label>
              <input
                id="approve-client-whatsapp"
                type="tel"
                value={clientWhatsapp}
                onChange={(e) => setClientWhatsapp(maskPhoneBR(e.target.value))}
                placeholder="(11) 99999-9999"
                maxLength={15}
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 font-mono tabular-nums text-sm text-slate-900 focus:outline-none focus:border-amber-600"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="approve-client-email"
              className="block text-xs font-semibold text-slate-700 mb-1.5"
            >
              E-mail (opcional)
            </label>
            <input
              id="approve-client-email"
              type="email"
              value={clientEmail}
              onChange={(e) => setClientEmail(e.target.value)}
              placeholder="seuemail@exemplo.com"
              className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:border-amber-600"
            />
          </div>

          {formError && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-medium text-red-700 flex items-center gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{formError}</span>
            </div>
          )}

          <div className="pt-4 border-t border-slate-200 flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5">
            <button
              type="button"
              disabled={isApproving}
              onClick={() => setApprovalModalOpen(false)}
              className="min-h-[44px] px-4 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 text-sm font-medium"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isApproving}
              className="min-h-[44px] px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center justify-center gap-2"
            >
              <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
              {isApproving ? 'Confirmando Evento...' : 'Confirmar Aprovação do Orçamento'}
            </button>
          </div>
        </form>
      </Modal>

      <PdfReportModal
        open={pdfOpen}
        onClose={() => setPdfOpen(false)}
        title={`Proposta Comercial — ${proposal.title}`}
        subtitle={`${proposal.clientName} · ${formatDateBR(proposal.eventDate)} · ${proposal.guests} convidados`}
        documentCategory="Proposta Comercial Executiva"
        referencePrefix="PROP"
        referenceCode={proposal.code}
        fileName={`Proposta-${proposal.code}-${proposal.clientName}`}
        companyOverride={{
          displayName: proposal.companyDisplayName,
          whatsapp: proposal.companyWhatsapp,
          cityState: proposal.companyCityState,
          document: 'Cadastro Verificado',
        }}
      >
        <CommercialProposalPdfTemplate proposal={proposal} />
      </PdfReportModal>
    </div>
  );
}
