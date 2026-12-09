import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Copy,
  ExternalLink,
  FileDown,
  MessageCircle,
  Plus,
  Send,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { CommercialProposalPdfTemplate, PdfReportModal } from '../../../components/pdf';
import { MaskedInput } from '../../../components/ui';
import { BRAND_CONFIG } from '../../../config/brand';
import { useToast } from '../../../contexts/ToastContext';
import { useWorkspace } from '../../../contexts/WorkspaceContext';
import { financeService } from '../../../services/financeService';
import { operacionalService } from '../../../services/operacionalService';
import type { EventType } from '../../../types';
import {
  formatCurrencyBRL,
  formatDateBR,
  maskCurrencyBRLInput,
  parseCurrencyBRL,
} from '../../../utils/formatters';
import { calculateProposalMarginGuard } from '../../../utils/intelligenceMetrics';
import type { FinancialExpense } from '../../financeiro/types';
import type { IngredientItem, RecipeMenu } from '../../operacional/types';
import {
  calculateDepositAmount,
  calculateProposalLineTotal,
  calculateProposalTotals,
  buildProposalPublicUrl,
  buildWhatsAppProposalUrl,
  PROPOSAL_CATEGORY_LABELS,
} from '../comercialEngine';
import type {
  CommercialProposal,
  CrmLead,
  ProposalItemBillingMode,
  ProposalItemCategory,
  ProposalLineItem,
  ProposalPaymentTerms,
} from '../types';

interface ConstrutorPropostaTabProps {
  companyName: string;
  leads: CrmLead[];
  preselectedLead: CrmLead | null;
  onPreselectedLeadConsumed: () => void;
  onCreateProposal: (input: {
    leadId?: string;
    clientName: string;
    clientWhatsapp: string;
    clientEmail?: string;
    eventType: EventType;
    eventDate: string;
    eventVenue: string;
    guests: number;
    validUntil: string;
    title: string;
    introNote?: string;
    items: ProposalLineItem[];
    paymentTerms: ProposalPaymentTerms;
  }) => Promise<CommercialProposal>;
  onOpenPublicProposalRoute: (token: string) => void;
  onGoToProposalsList: () => void;
}

const EVENT_TYPES: EventType[] = [
  'Casamento',
  'Corporativo',
  'Aniversário',
  'Formatura',
  'Batizado',
  'Confraternização',
  'Outro',
];

const DEFAULT_ITEMS: ProposalLineItem[] = [
  {
    id: 'item-1',
    name: `Cardápio Ouro ${BRAND_CONFIG.shortName} (Coquetel + Jantar Completo)`,
    category: 'CARDAPIO',
    billingMode: 'POR_CONVIDADO',
    unitPrice: 185,
    description: 'Entradas volantes, saladas nobres, 2 pratos principais e sobremesas.',
  },
  {
    id: 'item-2',
    name: 'Pacote de Bebidas & Open Bar Clássico',
    category: 'BEBIDAS',
    billingMode: 'POR_CONVIDADO',
    unitPrice: 65,
    description: 'Água, sucos naturais, refrigerantes, cerveja premium e drinks selecionados.',
  },
  {
    id: 'item-3',
    name: 'Equipe de Salão, Maitre e Cozinha',
    category: 'EQUIPE',
    billingMode: 'VALOR_FIXO',
    unitPrice: 3800,
    quantity: 1,
    description: 'Brigada uniformizada dimensionada para atendimento impecável.',
  },
];

export function ConstrutorPropostaTab({
  companyName,
  leads,
  preselectedLead,
  onPreselectedLeadConsumed,
  onCreateProposal,
  onOpenPublicProposalRoute,
  onGoToProposalsList,
}: ConstrutorPropostaTabProps) {
  const { showToast } = useToast();
  const { activeCompany, events } = useWorkspace();

  const [recipes, setRecipes] = useState<RecipeMenu[]>([]);
  const [ingredients, setIngredients] = useState<IngredientItem[]>([]);
  const [historicalExpenses, setHistoricalExpenses] = useState<FinancialExpense[]>([]);
  const [pdfOpen, setPdfOpen] = useState(false);

  useEffect(() => {
    if (!activeCompany?.id) return;
    let active = true;
    Promise.all([
      operacionalService.getCompanyOperacionalData(activeCompany.id),
      financeService.getCompanyFinanceData(activeCompany.id),
    ])
      .then(([opData, finData]) => {
        if (!active) return;
        setRecipes(opData.recipes);
        setIngredients(opData.ingredients);
        setHistoricalExpenses(finData.expenses);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [activeCompany?.id]);

  const [leadId, setLeadId] = useState<string>('');
  const [clientName, setClientName] = useState('');
  const [clientWhatsapp, setClientWhatsapp] = useState('');
  const [clientEmail, setClientEmail] = useState('');
  const [eventType, setEventType] = useState<EventType>('Casamento');
  const [eventDate, setEventDate] = useState('2027-04-25');
  const [eventVenue, setEventVenue] = useState('Espaço Villa Jardins · São Paulo/SP');
  const [guestsInput, setGuestsInput] = useState('150');
  const [validUntil, setValidUntil] = useState('2026-12-22');
  const [title, setTitle] = useState('Proposta Gastronômica Personalizada');
  const [introNote, setIntroNote] = useState(
    'Cardápio exclusivo preparado com ingredientes frescos selecionados e serviço completo de buffet.'
  );

  const [items, setItems] = useState<ProposalLineItem[]>(DEFAULT_ITEMS);
  const [depositPercent, setDepositPercent] = useState(30);
  const [installments, setInstallments] = useState(4);
  const [paymentNotes, setPaymentNotes] = useState(
    '30% de sinal na aprovação para reserva imediata da data e saldo parcelado até 10 dias antes do evento.'
  );

  const [isSaving, setIsSaving] = useState(false);
  const [createdProposal, setCreatedProposal] = useState<CommercialProposal | null>(null);

  const applyLead = (lead: CrmLead) => {
    setLeadId(lead.id);
    setClientName(lead.clientName);
    setClientWhatsapp(lead.whatsapp);
    setClientEmail(lead.email || '');
    setEventType(lead.eventType);
    setEventDate(lead.desiredDate);
    setEventVenue(lead.venue || 'Local a confirmar');
    setGuestsInput(String(lead.guests));
    setTitle(`Proposta · ${lead.eventType} ${lead.clientName}`);
    setCreatedProposal(null);
  };

  useEffect(() => {
    if (preselectedLead) {
      applyLead(preselectedLead);
      onPreselectedLeadConsumed();
    }
  }, [preselectedLead, onPreselectedLeadConsumed]);

  const guests = Math.max(1, Number(guestsInput) || 1);

  const totals = useMemo(
    () => calculateProposalTotals(items, guests),
    [items, guests]
  );

  const depositAmount = useMemo(
    () => calculateDepositAmount(totals.totalValue, depositPercent),
    [totals.totalValue, depositPercent]
  );

  const marginGuard = useMemo(
    () =>
      calculateProposalMarginGuard({
        perGuestValue: totals.perGuestValue,
        guests,
        totalValue: totals.totalValue,
        recipes,
        ingredients,
        historicalEvents: events,
        historicalExpenses,
      }),
    [totals.perGuestValue, totals.totalValue, guests, recipes, ingredients, events, historicalExpenses]
  );

  const handleAddItem = () => {
    setItems((prev) => [
      ...prev,
      {
        id: `item-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        name: 'Decoração / Louças Adicionais',
        category: 'DECORACAO',
        billingMode: 'VALOR_FIXO',
        unitPrice: 2500,
        quantity: 1,
      },
    ]);
  };

  const handleUpdateItem = (
    id: string,
    patch: Partial<ProposalLineItem>
  ) => {
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));
  };

  const handleRemoveItem = (id: string) => {
    setItems((prev) => (prev.length > 1 ? prev.filter((it) => it.id !== id) : prev));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clientName.trim() || !clientWhatsapp.trim() || !title.trim()) {
      showToast('Preencha nome do cliente, WhatsApp e título da proposta', {
        variant: 'warning',
      });
      return;
    }
    if (totals.totalValue <= 0) {
      showToast('Adicione pelo menos um item com valor maior que zero', {
        variant: 'warning',
      });
      return;
    }

    setIsSaving(true);
    try {
      const saved = await onCreateProposal({
        leadId: leadId || undefined,
        clientName: clientName.trim(),
        clientWhatsapp,
        clientEmail: clientEmail.trim() || undefined,
        eventType,
        eventDate,
        eventVenue: eventVenue.trim(),
        guests,
        validUntil,
        title: title.trim(),
        introNote: introNote.trim() || undefined,
        items,
        paymentTerms: {
          depositPercent,
          installments,
          notes: paymentNotes.trim() || undefined,
        },
      });
      setCreatedProposal(saved);
    } finally {
      setIsSaving(false);
    }
  };

  if (createdProposal) {
    const publicUrl = buildProposalPublicUrl(createdProposal.publicToken);
    const waUrl = buildWhatsAppProposalUrl({
      phone: createdProposal.clientWhatsapp,
      clientName: createdProposal.clientName,
      companyName,
      proposalTitle: createdProposal.title,
      eventDate: createdProposal.eventDate,
      totalValue: createdProposal.totalValue,
      proposalUrl: publicUrl,
    });

    return (
      <div className="bg-white border border-emerald-200 rounded-2xl p-6 sm:p-8 space-y-6">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-6 h-6" aria-hidden="true" />
          </div>
          <div>
            <p className="text-xs font-semibold text-emerald-700">
              Proposta Interativa Gerada com Sucesso
            </p>
            <h2 className="text-xl font-semibold text-slate-900 mt-0.5">
              {createdProposal.code} · {createdProposal.title}
            </h2>
            <p className="text-xs text-slate-600 mt-1">
              {createdProposal.guests} convidados ·{' '}
              <span className="font-mono tabular-nums font-semibold">
                {formatCurrencyBRL(createdProposal.perGuestValue)}/pessoa
              </span>{' '}
              · Total:{' '}
              <span className="font-mono tabular-nums font-semibold text-slate-900">
                {formatCurrencyBRL(createdProposal.totalValue)}
              </span>
            </p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
          <code className="text-xs font-mono text-slate-800 break-all flex-1 px-1">
            {publicUrl}
          </code>
          <button
            type="button"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(publicUrl);
                showToast('Link público da proposta copiado', { variant: 'success' });
              } catch {
                showToast('Link da proposta disponível', { description: publicUrl, variant: 'info' });
              }
            }}
            className="min-h-[38px] px-3.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-xs font-medium text-slate-800 inline-flex items-center justify-center gap-1.5 shrink-0"
          >
            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
            Copiar Link
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => onOpenPublicProposalRoute(createdProposal.publicToken)}
            className="min-h-[42px] px-4 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2"
          >
            <ExternalLink className="w-4 h-4" aria-hidden="true" />
            Abrir Proposta Interativa
          </button>

          <button
            type="button"
            onClick={() => setPdfOpen(true)}
            className="min-h-[42px] px-4 rounded-xl bg-zinc-950 hover:bg-zinc-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2"
          >
            <FileDown className="w-4 h-4 text-amber-400" aria-hidden="true" />
            Baixar Proposta em PDF
          </button>

          <a
            href={waUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-[42px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2"
          >
            <MessageCircle className="w-4 h-4" aria-hidden="true" />
            Enviar no WhatsApp
          </a>

          <button
            type="button"
            onClick={onGoToProposalsList}
            className="min-h-[42px] px-4 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs sm:text-sm font-medium"
          >
            Ver Lista de Propostas
          </button>

          <button
            type="button"
            onClick={() => setCreatedProposal(null)}
            className="min-h-[42px] px-3 rounded-xl text-slate-500 hover:text-slate-800 text-xs font-medium"
          >
            Criar nova proposta
          </button>
        </div>

        <PdfReportModal
          open={pdfOpen}
          onClose={() => setPdfOpen(false)}
          title={`Proposta Comercial — ${createdProposal.title}`}
          subtitle={`${createdProposal.clientName} · ${formatDateBR(createdProposal.eventDate)} · ${createdProposal.guests} convidados`}
          documentCategory="Proposta Comercial Executiva"
          referencePrefix="PROP"
          referenceCode={createdProposal.code}
          fileName={`Proposta-${createdProposal.code}-${createdProposal.clientName}`}
          company={activeCompany}
        >
          <CommercialProposalPdfTemplate proposal={createdProposal} />
        </PdfReportModal>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      {/* Left Column: Event Info + Dynamic Line Items + Payment Conditions */}
      <div className="xl:col-span-8 space-y-6">
        {/* Optional Lead Link + Event Metadata */}
        <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-slate-900">
              1. Dados do Lead &amp; Evento
            </h2>
            {leads.length > 0 && (
              <select
                aria-label="Importar dados de um lead do funil"
                value={leadId}
                onChange={(e) => {
                  const found = leads.find((l) => l.id === e.target.value);
                  if (found) applyLead(found);
                  else setLeadId('');
                }}
                className="h-9 px-3 rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-700"
              >
                <option value="">Puxar dados de um Lead do Funil...</option>
                {leads.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.clientName} · {l.eventType} ({l.guests} pax)
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="prop-title" className="text-xs font-semibold text-slate-700 block mb-1.5">
                Título da Proposta Comercial
              </label>
              <input
                id="prop-title"
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full h-11 px-3.5 rounded-lg border border-slate-200 bg-white text-sm text-slate-900 focus:border-amber-500 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="prop-client-name" className="text-xs font-semibold text-slate-700 block mb-1.5">
                Nome do Cliente / Contratante
              </label>
              <input
                id="prop-client-name"
                type="text"
                required
                value={clientName}
                onChange={(e) => setClientName(e.target.value)}
                placeholder="Ex.: Fernanda & Gabriel"
                className="w-full h-11 px-3.5 rounded-lg border border-slate-200 bg-white text-sm text-slate-900 focus:border-amber-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <MaskedInput
              id="prop-whatsapp"
              label="WhatsApp do Cliente"
              mask="phone"
              value={clientWhatsapp}
              onValueChange={setClientWhatsapp}
              placeholder="(11) 99999-9999"
              required
            />

            <div>
              <label htmlFor="prop-email" className="text-xs font-semibold text-slate-700 block mb-1.5">
                E-mail (opcional)
              </label>
              <input
                id="prop-email"
                type="email"
                value={clientEmail}
                onChange={(e) => setClientEmail(e.target.value)}
                placeholder="cliente@email.com"
                className="w-full h-11 px-3.5 rounded-lg border border-slate-200 bg-white text-sm text-slate-900"
              />
            </div>

            <div>
              <label htmlFor="prop-type" className="text-xs font-semibold text-slate-700 block mb-1.5">
                Tipo de Evento
              </label>
              <select
                id="prop-type"
                value={eventType}
                onChange={(e) => setEventType(e.target.value as EventType)}
                className="w-full h-11 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-900"
              >
                {EVENT_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <div>
              <label htmlFor="prop-date" className="text-xs font-semibold text-slate-700 block mb-1.5">
                Data do Evento
              </label>
              <input
                id="prop-date"
                type="date"
                required
                value={eventDate}
                onChange={(e) => setEventDate(e.target.value)}
                className="w-full h-11 px-3 rounded-lg border border-slate-200 bg-white text-sm font-mono text-slate-900"
              />
            </div>

            <div>
              <label htmlFor="prop-guests" className="text-xs font-semibold text-slate-700 block mb-1.5">
                Convidados (pax)
              </label>
              <input
                id="prop-guests"
                type="number"
                min={1}
                required
                value={guestsInput}
                onChange={(e) => setGuestsInput(e.target.value)}
                className="w-full h-11 px-3 rounded-lg border border-slate-200 bg-white text-sm font-mono text-slate-900"
              />
            </div>

            <div>
              <label htmlFor="prop-valid" className="text-xs font-semibold text-slate-700 block mb-1.5">
                Validade Proposta
              </label>
              <input
                id="prop-valid"
                type="date"
                required
                value={validUntil}
                onChange={(e) => setValidUntil(e.target.value)}
                className="w-full h-11 px-3 rounded-lg border border-slate-200 bg-white text-sm font-mono text-slate-900"
              />
            </div>

            <div>
              <label htmlFor="prop-venue" className="text-xs font-semibold text-slate-700 block mb-1.5">
                Local do Evento
              </label>
              <input
                id="prop-venue"
                type="text"
                required
                value={eventVenue}
                onChange={(e) => setEventVenue(e.target.value)}
                className="w-full h-11 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-900"
              />
            </div>
          </div>

          <div>
            <label htmlFor="prop-intro" className="text-xs font-semibold text-slate-700 block mb-1.5">
              Apresentação Comercial ao Cliente
            </label>
            <textarea
              id="prop-intro"
              rows={2}
              value={introNote}
              onChange={(e) => setIntroNote(e.target.value)}
              className="w-full p-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-900"
            />
          </div>
        </section>

        {/* Line Items & Packages Builder */}
        <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                2. Itens, Cardápios &amp; Pacotes Inclusos
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Combine itens cobrados por convidado com valores fixos (equipe, louças, estrutura).
              </p>
            </div>
            <button
              type="button"
              onClick={handleAddItem}
              className="min-h-[38px] px-3.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5 text-amber-600" aria-hidden="true" />
              Adicionar Item
            </button>
          </div>

          <div className="space-y-3">
            {items.map((item, idx) => {
              const lineTotal = calculateProposalLineTotal(item, guests);
              return (
                <div
                  key={item.id}
                  className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-500">
                      Item {String(idx + 1).padStart(2, '0')}
                    </span>
                    <div className="flex items-center gap-3">
                      <span className="font-mono tabular-nums text-xs font-semibold text-slate-900">
                        Subtotal: {formatCurrencyBRL(lineTotal)}
                      </span>
                      {items.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleRemoveItem(item.id)}
                          aria-label={`Remover item ${item.name}`}
                          className="text-slate-400 hover:text-red-600 p-1"
                        >
                          <Trash2 className="w-4 h-4" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                    <div className="sm:col-span-5">
                      <label className="text-[11px] font-medium text-slate-600 block mb-1">
                        Nome do Item / Pacote
                      </label>
                      <input
                        type="text"
                        required
                        value={item.name}
                        onChange={(e) => handleUpdateItem(item.id, { name: e.target.value })}
                        className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-white text-xs text-slate-900"
                      />
                    </div>

                    <div className="sm:col-span-3">
                      <label className="text-[11px] font-medium text-slate-600 block mb-1">
                        Categoria
                      </label>
                      <select
                        value={item.category}
                        onChange={(e) =>
                          handleUpdateItem(item.id, {
                            category: e.target.value as ProposalItemCategory,
                          })
                        }
                        className="w-full h-10 px-2.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-900"
                      >
                        {(
                          Object.entries(PROPOSAL_CATEGORY_LABELS) as [
                            ProposalItemCategory,
                            string,
                          ][]
                        ).map(([k, label]) => (
                          <option key={k} value={k}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="sm:col-span-2">
                      <label className="text-[11px] font-medium text-slate-600 block mb-1">
                        Cobrança
                      </label>
                      <select
                        value={item.billingMode}
                        onChange={(e) =>
                          handleUpdateItem(item.id, {
                            billingMode: e.target.value as ProposalItemBillingMode,
                          })
                        }
                        className="w-full h-10 px-2 rounded-lg border border-slate-200 bg-white text-xs text-slate-900"
                      >
                        <option value="POR_CONVIDADO">Por convidado</option>
                        <option value="VALOR_FIXO">Valor fixo</option>
                      </select>
                    </div>

                    <div className="sm:col-span-2">
                      <label className="text-[11px] font-medium text-slate-600 block mb-1">
                        Valor Unit.
                      </label>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={maskCurrencyBRLInput(String(Math.round(item.unitPrice * 100)))}
                        onChange={(e) =>
                          handleUpdateItem(item.id, {
                            unitPrice: parseCurrencyBRL(e.target.value),
                          })
                        }
                        className="w-full h-10 px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-mono tabular-nums text-slate-900"
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Payment Conditions */}
        <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
          <h2 className="text-base font-semibold text-slate-900">
            3. Condições de Pagamento Sugeridas
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="prop-deposit" className="text-xs font-semibold text-slate-700 block mb-1.5">
                Percentual do Sinal na Aprovação (%)
              </label>
              <input
                id="prop-deposit"
                type="number"
                min={10}
                max={100}
                value={depositPercent}
                onChange={(e) => setDepositPercent(Number(e.target.value) || 30)}
                className="w-full h-11 px-3.5 rounded-lg border border-slate-200 bg-white text-sm font-mono text-slate-900"
              />
            </div>

            <div>
              <label htmlFor="prop-installments" className="text-xs font-semibold text-slate-700 block mb-1.5">
                Parcelas do Saldo Restante
              </label>
              <input
                id="prop-installments"
                type="number"
                min={1}
                max={18}
                value={installments}
                onChange={(e) => setInstallments(Number(e.target.value) || 1)}
                className="w-full h-11 px-3.5 rounded-lg border border-slate-200 bg-white text-sm font-mono text-slate-900"
              />
            </div>
          </div>

          <div>
            <label htmlFor="prop-pay-notes" className="text-xs font-semibold text-slate-700 block mb-1.5">
              Texto das Condições para o Cliente
            </label>
            <input
              id="prop-pay-notes"
              type="text"
              value={paymentNotes}
              onChange={(e) => setPaymentNotes(e.target.value)}
              className="w-full h-11 px-3.5 rounded-lg border border-slate-200 bg-white text-sm text-slate-900"
            />
          </div>
        </section>
      </div>

      {/* Right Column: Live Investment Summary & Submit */}
      <aside className="xl:col-span-4 bg-zinc-950 text-white rounded-2xl p-6 space-y-5 xl:sticky xl:top-24">
        <div>
          <p className="text-xs text-amber-400 font-medium">Resumo Comercial em Tempo Real</p>
          <h3 className="text-lg font-semibold text-white mt-0.5 truncate">
            {title || 'Nova Proposta'}
          </h3>
          <p className="text-xs text-zinc-400 mt-1">
            {guests} convidados · {eventType}
          </p>
        </div>

        <div className="space-y-3 pt-4 border-t border-zinc-800 text-xs">
          <div className="flex items-center justify-between">
            <span className="text-zinc-400">Investimento por Convidado</span>
            <span
              data-testid="proposal-per-guest"
              className="font-mono tabular-nums text-sm font-semibold text-white"
            >
              {formatCurrencyBRL(totals.perGuestValue)}
            </span>
          </div>

          <div className="flex items-center justify-between">
            <span className="text-zinc-400">Valor Total da Proposta</span>
            <span
              data-testid="proposal-total"
              className="font-mono tabular-nums text-xl font-bold text-amber-400"
            >
              {formatCurrencyBRL(totals.totalValue)}
            </span>
          </div>

          <div className="pt-3 border-t border-zinc-800 flex items-center justify-between">
            <span className="text-zinc-400">Sinal sugerido ({depositPercent}%)</span>
            <span className="font-mono tabular-nums font-semibold text-emerald-400">
              {formatCurrencyBRL(depositAmount)}
            </span>
          </div>
        </div>

        {/* Guardião de Margem em Tempo Real */}
        <div
          data-testid="margin-guard-card"
          data-status={marginGuard.status}
          className={`p-4 rounded-xl border space-y-2.5 ${
            marginGuard.status === 'CRITICA'
              ? 'bg-red-950/70 border-red-500/60 text-red-100'
              : marginGuard.status === 'ATENCAO'
                ? 'bg-amber-950/60 border-amber-500/60 text-amber-100'
                : 'bg-emerald-950/60 border-emerald-500/50 text-emerald-100'
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2 min-w-0">
              {marginGuard.status === 'CRITICA' ? (
                <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
              ) : marginGuard.status === 'ATENCAO' ? (
                <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
              ) : (
                <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
              )}
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-wide opacity-80">
                  Guardião de Margem
                </p>
                <p className="text-xs font-semibold leading-snug mt-0.5">{marginGuard.headline}</p>
              </div>
            </div>
            <span
              data-testid="margin-guard-percent"
              className={`font-mono tabular-nums text-base font-bold shrink-0 ${
                marginGuard.status === 'CRITICA'
                  ? 'text-red-300'
                  : marginGuard.status === 'ATENCAO'
                    ? 'text-amber-300'
                    : 'text-emerald-300'
              }`}
            >
              {marginGuard.estimatedMarginPercent.toFixed(1).replace('.', ',')}%
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2 pt-2 border-t border-white/10 text-[11px]">
            <div>
              <span className="opacity-75 block">CMV + Operação/pax</span>
              <span className="font-mono tabular-nums font-semibold">
                {formatCurrencyBRL(marginGuard.estimatedTotalCostPerGuest)}
              </span>
            </div>
            <div className="text-right">
              <span className="opacity-75 block">Lucro Est. Evento</span>
              <span className="font-mono tabular-nums font-semibold">
                {formatCurrencyBRL(marginGuard.estimatedNetProfit)}
              </span>
            </div>
          </div>

          <p className="text-[11px] opacity-85 leading-relaxed">{marginGuard.guidance}</p>
          <p className="text-[10px] opacity-65">Base: {marginGuard.referenceSource}</p>
        </div>

        <div className="p-3.5 rounded-xl bg-zinc-900 border border-zinc-800 text-[11px] text-zinc-300 leading-relaxed">
          Ao gerar o link público, o cliente poderá aprovar online com 1 clique — disparando
          automaticamente a criação do Evento, Sinal no Financeiro e Rascunho de Contrato.
        </div>

        <button
          type="submit"
          disabled={isSaving}
          className="w-full min-h-[46px] px-5 rounded-xl bg-amber-500 hover:bg-amber-600 text-zinc-950 text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
        >
          <Send className="w-4 h-4" aria-hidden="true" />
          {isSaving ? 'Gerando Proposta...' : 'Gerar Link Público da Proposta'}
        </button>
      </aside>
    </form>
  );
}
