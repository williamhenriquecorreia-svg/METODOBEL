import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Copy,
  ExternalLink,
  FileCheck2,
  MessageCircle,
  Printer,
  Save,
  Send,
} from 'lucide-react';
import { EmptyState } from '../../../components/ui';
import { BRAND_CONFIG } from '../../../config/brand';
import { useToast } from '../../../contexts/ToastContext';
import type { Client, Company, EventItem } from '../../../types';
import {
  formatCurrencyBRL,
  formatDateBR,
  getCompanyDisplayName,
  getCompanyDocument,
} from '../../../utils/formatters';
import type { FinancialCharge } from '../../financeiro/types';
import {
  buildContractVariablesMap,
  buildSignaturePublicUrl,
  buildWhatsAppSignatureUrl,
  CONTRACT_VARIABLES,
  interpolateContractTemplate,
  resolveCompanyLegalName,
  TEMPLATE_CATEGORY_LABELS,
} from '../contractEngine';
import type { ContractTemplate, LegalContract } from '../types';
import { ContractA4Preview } from './ContractA4Preview';

interface GeradorContratoTabProps {
  activeCompany: Company;
  clients: Client[];
  events: EventItem[];
  charges: FinancialCharge[];
  templates: ContractTemplate[];
  preselectedTemplateId?: string | null;
  referenceDateIso: string;
  onGoToClientsEvents: () => void;
  onSaveContract: (input: {
    templateId: string;
    templateTitle: string;
    client: Client;
    event: EventItem;
    totalValue: number;
    paymentSummary: string;
    title: string;
    body: string;
    sendForSignature: boolean;
  }) => Promise<LegalContract>;
  onOpenPublicSignRoute: (token: string) => void;
  onGoToIssuedList: () => void;
}

export function GeradorContratoTab({
  activeCompany,
  clients,
  events,
  charges,
  templates,
  preselectedTemplateId,
  referenceDateIso,
  onGoToClientsEvents,
  onSaveContract,
  onOpenPublicSignRoute,
  onGoToIssuedList,
}: GeradorContratoTabProps) {
  const { showToast } = useToast();
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(
    preselectedTemplateId || templates[0]?.id || ''
  );
  const [selectedClientId, setSelectedClientId] = useState<string>(clients[0]?.id || '');
  const [selectedEventId, setSelectedEventId] = useState<string>(() => {
    const firstClientId = clients[0]?.id;
    const match = events.find((e) => e.clientId === firstClientId);
    return match?.id || events[0]?.id || '';
  });

  const [documentTitle, setDocumentTitle] = useState('');
  const [draftBody, setDraftBody] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [createdContract, setCreatedContract] = useState<LegalContract | null>(null);

  useEffect(() => {
    if (preselectedTemplateId && templates.some((t) => t.id === preselectedTemplateId)) {
      setSelectedTemplateId(preselectedTemplateId);
      setStep(1);
      setCreatedContract(null);
    }
  }, [preselectedTemplateId, templates]);

  useEffect(() => {
    if (!templates.some((t) => t.id === selectedTemplateId) && templates[0]) {
      setSelectedTemplateId(templates[0].id);
    }
  }, [templates, selectedTemplateId]);

  useEffect(() => {
    if (!clients.some((c) => c.id === selectedClientId)) {
      setSelectedClientId(clients[0]?.id || '');
    }
  }, [clients, selectedClientId]);

  const clientEvents = useMemo(() => {
    const filtered = events.filter((e) => e.clientId === selectedClientId);
    return filtered.length > 0 ? filtered : events;
  }, [events, selectedClientId]);

  useEffect(() => {
    if (!clientEvents.some((e) => e.id === selectedEventId)) {
      setSelectedEventId(clientEvents[0]?.id || '');
    }
  }, [clientEvents, selectedEventId]);

  const selectedTemplate = useMemo(
    () => templates.find((t) => t.id === selectedTemplateId) || null,
    [templates, selectedTemplateId]
  );

  const selectedEvent = useMemo(
    () => events.find((e) => e.id === selectedEventId) || null,
    [events, selectedEventId]
  );

  const selectedClient = useMemo(() => {
    if (selectedEvent) {
      const eventOwner = clients.find((c) => c.id === selectedEvent.clientId);
      if (eventOwner) return eventOwner;
    }
    return clients.find((c) => c.id === selectedClientId) || null;
  }, [clients, selectedClientId, selectedEvent]);

  const eventCharges = useMemo(() => {
    if (!selectedEvent) return [];
    return charges.filter(
      (c) => c.eventId === selectedEvent.id && c.status !== 'CANCELADO'
    );
  }, [charges, selectedEvent]);

  const resolvedTotalValue = useMemo(() => {
    const sum = eventCharges.reduce((acc, c) => acc + c.grossAmount, 0);
    if (sum > 0) return sum;
    return selectedEvent?.estimatedValue || 0;
  }, [eventCharges, selectedEvent]);

  const variablesMap = useMemo(() => {
    if (!selectedClient || !selectedEvent) return null;
    return buildContractVariablesMap({
      company: activeCompany,
      client: selectedClient,
      event: selectedEvent,
      eventCharges,
      currentDateIso: referenceDateIso,
    });
  }, [activeCompany, selectedClient, selectedEvent, eventCharges, referenceDateIso]);

  const handleAdvanceToStep2 = () => {
    if (!selectedTemplate || !selectedClient || !selectedEvent || !variablesMap) {
      showToast('Selecione modelo, cliente e evento para avançar', { variant: 'warning' });
      return;
    }
    setDocumentTitle(`${selectedTemplate.title.split('(')[0].trim()} · ${selectedEvent.title}`);
    setDraftBody(interpolateContractTemplate(selectedTemplate.body, variablesMap));
    setStep(2);
  };

  const handleAdvanceToStep3 = () => {
    if (!documentTitle.trim()) {
      showToast('Informe um título para o contrato', { variant: 'warning' });
      return;
    }
    setStep(3);
  };

  const insertTokenAtCursor = (token: string) => {
    const el = textareaRef.current;
    const resolvedVal = variablesMap?.[token] ?? token;
    if (!el) {
      setDraftBody((prev) => `${prev}${resolvedVal}`);
      return;
    }
    const start = el.selectionStart ?? draftBody.length;
    const end = el.selectionEnd ?? draftBody.length;
    const next = draftBody.slice(0, start) + resolvedVal + draftBody.slice(end);
    setDraftBody(next);
    requestAnimationFrame(() => {
      el.focus();
      const cursor = start + resolvedVal.length;
      el.setSelectionRange(cursor, cursor);
    });
  };

  const handlePersist = async (sendForSignature: boolean) => {
    if (!selectedTemplate || !selectedClient || !selectedEvent || !variablesMap) return;
    if (!draftBody.trim()) {
      showToast('O texto do contrato não pode estar vazio', { variant: 'warning' });
      return;
    }
    setIsSaving(true);
    try {
      const saved = await onSaveContract({
        templateId: selectedTemplate.id,
        templateTitle: selectedTemplate.title,
        client: selectedClient,
        event: selectedEvent,
        totalValue: resolvedTotalValue,
        paymentSummary: variablesMap['{{resumo_parcelas}}'],
        title: documentTitle.trim(),
        body: draftBody,
        sendForSignature,
      });
      setCreatedContract(saved);
    } finally {
      setIsSaving(false);
    }
  };

  const handleResetGenerator = () => {
    setCreatedContract(null);
    setStep(1);
  };

  if (clients.length === 0 || events.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-6">
        <EmptyState
          icon={<FileCheck2 className="w-6 h-6" aria-hidden="true" />}
          title="Cadastre ao menos um cliente e evento para gerar contratos"
          description="O Gerador Inteligente puxa automaticamente os dados da operação ativa, do cliente, do evento e das cobranças do Financeiro."
          actionLabel="Ir para Clientes & Eventos"
          onAction={onGoToClientsEvents}
        />
      </div>
    );
  }

  // Post-creation confirmation screen with copyable link + WhatsApp + Print
  if (createdContract) {
    const signUrl = buildSignaturePublicUrl(createdContract.signatureToken);
    const waUrl = buildWhatsAppSignatureUrl({
      phone: createdContract.clientWhatsapp,
      clientName: createdContract.clientName,
      companyName: createdContract.companyDisplayName,
      documentTitle: createdContract.title,
      eventTitle: createdContract.eventTitle,
      signatureUrl: signUrl,
    });

    return (
      <div className="space-y-6">
        <div className="no-print bg-white border border-emerald-200 rounded-2xl p-6 space-y-5">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="text-lg font-semibold text-slate-900">
                {createdContract.code} · {createdContract.title}
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                <span className="font-medium text-emerald-700">
                  {createdContract.status === 'AGUARDANDO_ASSINATURA'
                    ? 'Contrato emitido e liberado para assinatura eletrônica'
                    : 'Rascunho salvo com sucesso'}
                </span>{' '}
                · Link público pronto para envio ao cliente (não exige login no {BRAND_CONFIG.name}):
              </p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 p-3 rounded-xl bg-slate-50 border border-slate-200">
            <code className="text-xs font-mono text-slate-800 break-all flex-1 px-1">
              {signUrl}
            </code>
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(signUrl);
                  showToast('Link de assinatura copiado', { variant: 'success' });
                } catch {
                  showToast('Link disponível para cópia', { description: signUrl, variant: 'info' });
                }
              }}
              className="min-h-[38px] px-3 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-xs font-medium text-slate-800 inline-flex items-center justify-center gap-1.5 shrink-0"
            >
              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              Copiar Link
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => onOpenPublicSignRoute(createdContract.signatureToken)}
              className="min-h-[40px] px-4 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              Abrir Tela Pública de Assinatura
            </button>

            <a
              href={waUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[40px] px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
              Enviar Link no WhatsApp
            </a>

            <button
              type="button"
              onClick={() => window.print()}
              className="min-h-[40px] px-4 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-medium inline-flex items-center gap-1.5"
            >
              <Printer className="w-3.5 h-3.5" aria-hidden="true" />
              Exportar / Imprimir PDF
            </button>

            <button
              type="button"
              onClick={onGoToIssuedList}
              className="min-h-[40px] px-4 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium"
            >
              Ver Contratos Emitidos
            </button>

            <button
              type="button"
              onClick={handleResetGenerator}
              className="min-h-[40px] px-3 rounded-lg text-slate-500 hover:text-slate-800 text-xs font-medium"
            >
              Gerar outro contrato
            </button>
          </div>
        </div>

        <div className="bel-print-root bg-slate-100/70 p-4 sm:p-6 rounded-2xl">
          <ContractA4Preview
            code={createdContract.code}
            title={createdContract.title}
            companyDisplayName={createdContract.companyDisplayName}
            companyLegalName={createdContract.companyLegalName}
            companyDocument={createdContract.companyDocument}
            companyCityState={createdContract.companyCityState}
            clientName={createdContract.clientName}
            clientDocument={createdContract.clientDocument}
            eventTitle={createdContract.eventTitle}
            eventDate={createdContract.eventDate}
            eventVenue={createdContract.eventVenue}
            eventGuests={createdContract.eventGuests}
            totalValue={createdContract.totalValue}
            body={createdContract.body}
            signatureCertificate={createdContract.signatureCertificate}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* 3-Step Stepper */}
      <nav
        aria-label="Etapas do gerador de contrato"
        className="no-print bg-white border border-slate-200 rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-3 gap-3"
      >
        {[
          { num: 1 as const, title: '01. Modelo, Cliente & Evento', desc: 'Escolha a minuta e o vínculo' },
          { num: 2 as const, title: '02. Dados & Parcelas', desc: 'Variáveis preenchidas do sistema' },
          { num: 3 as const, title: '03. Revisão A4 & Envio', desc: 'Editor final, PDF e assinatura' },
        ].map((item) => {
          const isCurrent = step === item.num;
          const isDone = step > item.num;
          return (
            <button
              key={item.num}
              type="button"
              onClick={() => {
                if (item.num < step) setStep(item.num);
              }}
              disabled={item.num > step}
              className={`text-left p-3 rounded-xl border transition-colors ${
                isCurrent
                  ? 'border-amber-500 bg-amber-50/50'
                  : isDone
                  ? 'border-emerald-200 bg-emerald-50/40 hover:bg-emerald-50'
                  : 'border-slate-200 bg-slate-50/60 opacity-70 cursor-not-allowed'
              }`}
            >
              <p
                className={`text-xs font-semibold ${
                  isCurrent ? 'text-amber-800' : isDone ? 'text-emerald-800' : 'text-slate-600'
                }`}
              >
                {item.title}
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">{item.desc}</p>
            </button>
          );
        })}
      </nav>

      {/* STEP 1: Template + Client + Event */}
      {step === 1 && (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-6">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Passo 1 · Selecione o Modelo Blindado e Vincule ao Evento
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              O sistema puxará automaticamente os dados de{' '}
              <strong className="text-slate-700">{getCompanyDisplayName(activeCompany)}</strong>, do
              cliente contratante e das parcelas já lançadas no Módulo Financeiro.
            </p>
          </div>

          <div className="space-y-2.5">
            <label className="text-xs font-semibold text-slate-700 block">
              Modelo da Biblioteca Jurídica
            </label>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {templates.map((tpl) => {
                const selected = tpl.id === selectedTemplateId;
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => setSelectedTemplateId(tpl.id)}
                    className={`text-left p-4 rounded-xl border transition-colors ${
                      selected
                        ? 'border-amber-500 bg-amber-50/50'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <p className="text-[11px] font-medium text-amber-700">
                      {TEMPLATE_CATEGORY_LABELS[tpl.category]}
                    </p>
                    <p className="text-sm font-semibold text-slate-900 mt-0.5">{tpl.title}</p>
                    <p className="text-xs text-slate-500 mt-1 line-clamp-2">{tpl.description}</p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-200">
            <div>
              <label htmlFor="gen-client-select" className="text-xs font-semibold text-slate-700 block mb-1.5">
                Cliente Contratante
              </label>
              <select
                id="gen-client-select"
                value={selectedClientId}
                onChange={(e) => {
                  const nextClientId = e.target.value;
                  setSelectedClientId(nextClientId);
                  const firstMatch = events.find((ev) => ev.clientId === nextClientId);
                  if (firstMatch) setSelectedEventId(firstMatch.id);
                }}
                className="w-full h-11 px-3.5 rounded-lg border border-slate-200 bg-white text-sm text-slate-900 focus:border-amber-500 focus:outline-none"
              >
                {clients.map((client) => (
                  <option key={client.id} value={client.id}>
                    {client.name} {client.document ? `(${client.document})` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="gen-event-select" className="text-xs font-semibold text-slate-700 block mb-1.5">
                Evento Vinculado
              </label>
              <select
                id="gen-event-select"
                value={selectedEventId}
                onChange={(e) => {
                  const nextEvId = e.target.value;
                  setSelectedEventId(nextEvId);
                  const ev = events.find((item) => item.id === nextEvId);
                  if (ev) setSelectedClientId(ev.clientId);
                }}
                className="w-full h-11 px-3.5 rounded-lg border border-slate-200 bg-white text-sm text-slate-900 focus:border-amber-500 focus:outline-none"
              >
                {events.map((ev) => (
                  <option key={ev.id} value={ev.id}>
                    {ev.title} · {formatDateBR(ev.date)} ({formatCurrencyBRL(ev.estimatedValue)})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="button"
              onClick={handleAdvanceToStep2}
              className="min-h-[42px] px-5 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors"
            >
              Preencher Variáveis Automaticamente
              <ArrowRight className="w-4 h-4 text-amber-400" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* STEP 2: Automatic Variable Resolution Review */}
      {step === 2 && variablesMap && selectedClient && selectedEvent && (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Passo 2 · Conferência das Variáveis Dinâmicas Preenchidas
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                Todos os campos abaixo foram sincronizados automaticamente com a operação ativa,
                Clientes &amp; Eventos e {eventCharges.length}{' '}
                {eventCharges.length === 1 ? 'cobrança' : 'cobranças'} do Módulo Financeiro.
              </p>
            </div>
            <span className="text-xs font-mono tabular-nums font-semibold text-emerald-700">
              11/11 variáveis resolvidas
            </span>
          </div>

          <div>
            <label htmlFor="gen-doc-title" className="text-xs font-semibold text-slate-700 block mb-1.5">
              Título Interno / Cabeçalho do Contrato
            </label>
            <input
              id="gen-doc-title"
              type="text"
              value={documentTitle}
              onChange={(e) => setDocumentTitle(e.target.value)}
              className="w-full h-11 px-3.5 rounded-lg border border-slate-200 bg-white text-sm text-slate-900 focus:border-amber-500 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            {CONTRACT_VARIABLES.map((v) => (
              <div
                key={v.token}
                className={`p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 ${
                  v.token === '{{resumo_parcelas}}' ? 'md:col-span-2' : ''
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-slate-700">{v.label}</span>
                  <code className="text-[11px] font-mono text-amber-700">{v.token}</code>
                </div>
                <p className="text-slate-900 font-medium mt-1 whitespace-pre-line">
                  {variablesMap[v.token]}
                </p>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200">
            <button
              type="button"
              onClick={() => setStep(1)}
              className="min-h-[40px] px-4 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium inline-flex items-center gap-1.5"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              Voltar ao Passo 1
            </button>
            <button
              type="button"
              onClick={handleAdvanceToStep3}
              className="min-h-[42px] px-5 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2"
            >
              Avançar para Revisão A4 &amp; Assinatura
              <ArrowRight className="w-4 h-4 text-amber-400" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* STEP 3: Final Editor + Clean A4 Preview + Print PDF + Send for Signature */}
      {step === 3 && selectedClient && selectedEvent && (
        <div className="space-y-5">
          {/* Action Toolbar */}
          <div className="no-print bg-white border border-slate-200 rounded-2xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setStep(2)}
              className="min-h-[38px] px-3.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium inline-flex items-center gap-1.5 self-start"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              Voltar às Variáveis
            </button>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={isSaving}
                onClick={() => handlePersist(false)}
                className="min-h-[40px] px-3.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                Salvar Rascunho
              </button>

              <button
                type="button"
                onClick={() => window.print()}
                className="min-h-[40px] px-3.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-medium inline-flex items-center gap-1.5"
              >
                <Printer className="w-3.5 h-3.5 text-slate-600" aria-hidden="true" />
                Exportar / Imprimir PDF
              </button>

              <button
                type="button"
                disabled={isSaving}
                onClick={() => handlePersist(true)}
                className="min-h-[40px] px-4 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" aria-hidden="true" />
                {isSaving ? 'Emitindo...' : 'Enviar para Assinatura'}
              </button>
            </div>
          </div>

          {/* Side-by-Side Editor + Live A4 Sheet */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
            <div className="no-print xl:col-span-5 bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Editor de Revisão Final</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Ajuste qualquer cláusula antes de emitir. A folha A4 ao lado atualiza em tempo
                  real.
                </p>
              </div>

              <div className="space-y-1.5">
                <span className="text-[11px] font-medium text-slate-500 block">
                  Reinserir dado preenchido no cursor:
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {CONTRACT_VARIABLES.slice(0, 6).map((v) => (
                    <button
                      key={v.token}
                      type="button"
                      onClick={() => insertTokenAtCursor(v.token)}
                      className="px-2 py-1 rounded-md border border-slate-200 bg-slate-50 hover:border-amber-400 hover:bg-amber-50/60 text-[11px] font-mono text-slate-700 transition-colors"
                    >
                      {v.token}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label htmlFor="contract-final-editor" className="sr-only">
                  Texto completo do contrato
                </label>
                <textarea
                  id="contract-final-editor"
                  ref={textareaRef}
                  rows={22}
                  value={draftBody}
                  onChange={(e) => setDraftBody(e.target.value)}
                  className="w-full p-3.5 rounded-xl border border-slate-200 bg-slate-50/50 focus:bg-white focus:border-amber-500 focus:outline-none text-xs leading-relaxed text-slate-800 font-sans"
                />
              </div>
            </div>

            <div className="xl:col-span-7 bel-print-root bg-slate-100/80 p-3 sm:p-5 rounded-2xl border border-slate-200/80">
              <div className="no-print flex items-center justify-between mb-3 px-1">
                <span className="text-xs font-semibold text-slate-700">
                  Pré-visualização · Folha A4
                </span>
                <span className="text-[11px] text-slate-500">
                  Pronto para impressão sem menus (@media print)
                </span>
              </div>

              <ContractA4Preview
                code="PRÉVIA A4"
                title={documentTitle || 'Minuta de Contrato'}
                companyDisplayName={getCompanyDisplayName(activeCompany)}
                companyLegalName={resolveCompanyLegalName(activeCompany)}
                companyDocument={getCompanyDocument(activeCompany)}
                companyCityState={activeCompany.cityState}
                clientName={selectedClient.name}
                clientDocument={selectedClient.document || 'A informar no ato da assinatura'}
                eventTitle={selectedEvent.title}
                eventDate={selectedEvent.date}
                eventVenue={selectedEvent.venue}
                eventGuests={selectedEvent.guests}
                totalValue={resolvedTotalValue}
                body={draftBody}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
