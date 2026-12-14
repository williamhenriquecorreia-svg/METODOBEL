import React, { useMemo, useState } from 'react';
import {
  CalendarDays,
  CalendarPlus,
  ChevronRight,
  Copy,
  Download,
  FilePlus2,
  Flame,
  MessageCircle,
  Plus,
  Search,
  Target,
  TrendingUp,
  Users,
} from 'lucide-react';
import {
  WhatsAppCopilotModal,
  type CopilotContext,
} from '../../../components/common/WhatsAppCopilotModal';
import { EmptyState, MaskedInput, Modal, StatusBadge } from '../../../components/ui';
import { useToast } from '../../../contexts/ToastContext';
import type { EventType } from '../../../types';
import { buildGoogleCalendarUrl, downloadIcsFile } from '../../../utils/calendarSync';
import {
  formatCurrencyBRL,
  formatDateBR,
  parseCurrencyBRL,
} from '../../../utils/formatters';
import {
  buildPortalPublicUrl,
  computeFunnelMetrics,
  CRM_STAGES,
  TEMPERATURE_META,
} from '../comercialEngine';
import type {
  CrmLead,
  EventPortalRecord,
  LeadStage,
  LeadTemperature,
} from '../types';

interface FunilCrmTabProps {
  companyName: string;
  leads: CrmLead[];
  portals: EventPortalRecord[];
  onCreateLead: (input: {
    clientName: string;
    whatsapp: string;
    email?: string;
    eventType: EventType;
    desiredDate: string;
    guests: number;
    venue?: string;
    estimatedValue: number;
    temperature: LeadTemperature;
    stage: LeadStage;
    notes?: string;
  }) => Promise<void>;
  onMoveLeadStage: (leadId: string, nextStage: LeadStage) => Promise<void>;
  onOpenProposalBuilderForLead: (lead: CrmLead) => void;
  onOpenPublicPortalRoute: (token: string) => void;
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

export function FunilCrmTab({
  companyName,
  leads,
  portals,
  onCreateLead,
  onMoveLeadStage,
  onOpenProposalBuilderForLead,
  onOpenPublicPortalRoute,
}: FunilCrmTabProps) {
  const { showToast } = useToast();
  const [search, setSearch] = useState('');
  const [tempFilter, setTempFilter] = useState<'ALL' | LeadTemperature>('ALL');
  const [mobileStage, setMobileStage] = useState<LeadStage>('NOVO_LEAD');
  const [draggedLeadId, setDraggedLeadId] = useState<string | null>(null);
  const [copilotContext, setCopilotContext] = useState<CopilotContext | null>(null);

  // New Lead Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [clientName, setClientName] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [email, setEmail] = useState('');
  const [eventType, setEventType] = useState<EventType>('Casamento');
  const [desiredDate, setDesiredDate] = useState('2027-03-15');
  const [guestsInput, setGuestsInput] = useState('150');
  const [venue, setVenue] = useState('');
  const [valueInput, setValueInput] = useState('R$ 36.000,00');
  const [temperature, setTemperature] = useState<LeadTemperature>('QUENTE');
  const [notes, setNotes] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const metrics = useMemo(() => computeFunnelMetrics(leads), [leads]);

  const portalByEventId = useMemo(
    () => new Map(portals.map((pt) => [pt.eventId, pt])),
    [portals]
  );

  const filteredLeads = useMemo(() => {
    const q = search.trim().toLowerCase();
    return leads.filter((lead) => {
      if (tempFilter !== 'ALL' && lead.temperature !== tempFilter) return false;
      if (!q) return true;
      return `${lead.clientName} ${lead.eventType} ${lead.venue || ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [leads, search, tempFilter]);

  const handleSubmitLead = async (e: React.FormEvent) => {
    e.preventDefault();
    const estimatedValue = parseCurrencyBRL(valueInput);
    const guests = Number(guestsInput) || 0;
    if (!clientName.trim() || !whatsapp.trim() || guests <= 0) {
      showToast('Preencha nome, WhatsApp e nº de convidados do lead', {
        variant: 'warning',
      });
      return;
    }
    setIsSaving(true);
    try {
      await onCreateLead({
        clientName: clientName.trim(),
        whatsapp,
        email: email.trim() || undefined,
        eventType,
        desiredDate,
        guests,
        venue: venue.trim() || undefined,
        estimatedValue,
        temperature,
        stage: 'NOVO_LEAD',
        notes: notes.trim() || undefined,
      });
      setModalOpen(false);
      setClientName('');
      setWhatsapp('');
      setEmail('');
      setVenue('');
      setNotes('');
    } finally {
      setIsSaving(false);
    }
  };

  const renderLeadCard = (lead: CrmLead) => {
    const tempMeta = TEMPERATURE_META[lead.temperature];
    const currentIdx = CRM_STAGES.findIndex((s) => s.id === lead.stage);
    const nextStage =
      currentIdx >= 0 && currentIdx < CRM_STAGES.length - 2
        ? CRM_STAGES[currentIdx + 1]
        : null;
    const portal = lead.convertedEventId
      ? portalByEventId.get(lead.convertedEventId)
      : undefined;
    const currentStageMeta = CRM_STAGES.find((s) => s.id === lead.stage);

    return (
      <article
        key={lead.id}
        draggable
        onDragStart={() => setDraggedLeadId(lead.id)}
        onDragEnd={() => setDraggedLeadId(null)}
        className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-2.5 hover:border-amber-300 transition-colors cursor-grab active:cursor-grabbing"
      >
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-slate-500 truncate min-w-0">
              {lead.eventType}
            </span>
            <StatusBadge label={tempMeta.label} tone={tempMeta.tone} />
          </div>
          <h4 className="text-sm font-semibold text-slate-900 leading-snug">
            {lead.clientName}
          </h4>
          <p className="text-xs text-slate-500 font-mono tabular-nums">
            {formatDateBR(lead.desiredDate)}
          </p>
        </div>

        <div className="flex items-center justify-between gap-2 text-xs pt-1.5 border-t border-slate-100">
          <span className="text-slate-600 inline-flex items-center gap-1 font-mono tabular-nums">
            <Users className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
            {lead.guests} pax
          </span>
          <span className="font-mono tabular-nums font-semibold text-slate-900">
            {formatCurrencyBRL(lead.estimatedValue)}
          </span>
        </div>

        {/* Stage selector & quick actions */}
        <div className="pt-1.5 border-t border-slate-100 space-y-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <label htmlFor={`stage-select-${lead.id}`} className="sr-only">
              Mover fase de {lead.clientName}
            </label>
            <select
              id={`stage-select-${lead.id}`}
              value={lead.stage}
              onChange={(e) => onMoveLeadStage(lead.id, e.target.value as LeadStage)}
              className="flex-1 min-w-0 min-h-[34px] px-2 rounded-lg border border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-700 focus:border-amber-500 focus:outline-none truncate"
            >
              {CRM_STAGES.map((st) => (
                <option key={st.id} value={st.id}>
                  {st.label}
                </option>
              ))}
            </select>

            {nextStage && (
              <button
                type="button"
                title={`Avançar para ${nextStage.label}`}
                aria-label={`Avançar ${lead.clientName} para ${nextStage.label}`}
                onClick={() => onMoveLeadStage(lead.id, nextStage.id)}
                className="min-h-[34px] min-w-[34px] rounded-lg border border-slate-200 bg-white hover:bg-amber-50 hover:border-amber-400 text-slate-700 inline-flex items-center justify-center transition-colors shrink-0"
              >
                <ChevronRight className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                setCopilotContext({
                  kind: 'CRM_LEAD',
                  companyName,
                  clientName: lead.clientName,
                  clientWhatsapp: lead.whatsapp,
                  eventType: lead.eventType,
                  desiredDateIso: lead.desiredDate,
                  guests: lead.guests,
                  estimatedValue: lead.estimatedValue,
                  stageLabel: currentStageMeta?.label || lead.stage,
                })
              }
              aria-label={`Abrir Copiloto WhatsApp para ${lead.clientName}`}
              className="min-h-[34px] px-2.5 rounded-lg border border-emerald-200 bg-emerald-50/70 hover:bg-emerald-100 text-emerald-800 text-[11px] font-medium inline-flex items-center gap-1 transition-colors"
            >
              <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
              WhatsApp
            </button>

            {lead.stage !== 'FECHADO_GANHO' && lead.stage !== 'PERDIDO' && (
              <button
                type="button"
                onClick={() => onOpenProposalBuilderForLead(lead)}
                className="min-h-[34px] px-2.5 rounded-lg border border-amber-200 bg-amber-50/70 hover:bg-amber-100 text-amber-800 text-[11px] font-semibold inline-flex items-center gap-1 transition-colors"
              >
                <FilePlus2 className="w-3.5 h-3.5" aria-hidden="true" />
                Proposta
              </button>
            )}

            {lead.stage === 'DEGUSTACAO_AGENDADA' && (
              <>
                <a
                  href={buildGoogleCalendarUrl({
                    title: `Degustação · ${lead.clientName} (${companyName})`,
                    dateIso: lead.desiredDate,
                    startTime: '19:00',
                    durationHours: 2,
                    location: lead.venue || companyName,
                    description: `Sessão de degustação · ${lead.eventType} (${lead.guests} convidados). Contato: ${lead.whatsapp}`,
                  })}
                  target="_blank"
                  rel="noopener noreferrer"
                  title="Adicionar degustação ao Google Agenda"
                  className="min-h-[34px] px-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-[11px] font-medium inline-flex items-center gap-1 transition-colors"
                >
                  <CalendarPlus className="w-3 h-3 text-amber-600" aria-hidden="true" />
                  Google Agenda
                </a>
                <button
                  type="button"
                  onClick={() => {
                    downloadIcsFile(
                      {
                        title: `Degustação · ${lead.clientName} (${companyName})`,
                        dateIso: lead.desiredDate,
                        startTime: '19:00',
                        durationHours: 2,
                        location: lead.venue || companyName,
                        description: `Sessão de degustação · ${lead.eventType} (${lead.guests} convidados). Contato: ${lead.whatsapp}`,
                      },
                      `degustacao-${lead.clientName}`
                    );
                    showToast('Arquivo .ics da degustação baixado', { variant: 'success' });
                  }}
                  title="Baixar arquivo .ics da degustação"
                  className="min-h-[34px] px-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-[11px] font-medium inline-flex items-center gap-1 transition-colors"
                >
                  <Download className="w-3 h-3" aria-hidden="true" />
                  Baixar .ics
                </button>
              </>
            )}

            {portal && (
              <button
                type="button"
                onClick={async () => {
                  const url = buildPortalPublicUrl(portal.token);
                  try {
                    await navigator.clipboard.writeText(url);
                    showToast('Link do Portal do Cliente copiado', {
                      description: url,
                      variant: 'success',
                    });
                  } catch {
                    onOpenPublicPortalRoute(portal.token);
                  }
                }}
                className="min-h-[34px] px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-[11px] font-medium inline-flex items-center gap-1 transition-colors"
              >
                <Copy className="w-3 h-3" aria-hidden="true" />
                Portal
              </button>
            )}
          </div>
        </div>
      </article>
    );
  };

  return (
    <div className="space-y-6 w-full min-w-0">
      {/* Top Funnel KPI Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-5 flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-slate-500">Total no Pipeline</p>
            <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900 mt-1.5">
              {formatCurrencyBRL(metrics.activePipelineValue)}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              + {formatCurrencyBRL(metrics.wonValue)} fechados no ciclo
            </p>
          </div>
          <TrendingUp className="w-5 h-5 text-amber-600 shrink-0" aria-hidden="true" />
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-5 flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-slate-500">Taxa de Conversão</p>
            <p className="font-mono tabular-nums text-2xl font-semibold text-emerald-600 mt-1.5">
              {metrics.conversionRatePercent.toFixed(1).replace('.', ',')}%
            </p>
            <p className="text-xs text-slate-500 mt-1">
              Base de {metrics.totalLeads} {metrics.totalLeads === 1 ? 'lead' : 'leads'} no funil
            </p>
          </div>
          <Target className="w-5 h-5 text-emerald-600 shrink-0" aria-hidden="true" />
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-5 flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-slate-500">Ticket Médio</p>
            <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900 mt-1.5">
              {formatCurrencyBRL(metrics.averageTicket)}
            </p>
            <p className="text-xs text-slate-500 mt-1">Valor médio por evento ativo</p>
          </div>
          <Flame className="w-5 h-5 text-amber-600 shrink-0" aria-hidden="true" />
        </div>
      </div>

      {/* Search & Temperature Toolbar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search
            className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar lead, evento ou local..."
            aria-label="Buscar leads no funil"
            className="w-full h-10 pl-10 pr-4 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white focus:border-amber-500 focus:outline-none text-sm text-slate-900"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div
            role="group"
            aria-label="Filtrar temperatura do lead"
            className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl"
          >
            {(
              [
                { id: 'ALL', label: 'Todos' },
                { id: 'QUENTE', label: 'Quente' },
                { id: 'MORNO', label: 'Morno' },
                { id: 'FRIO', label: 'Frio' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setTempFilter(opt.id)}
                className={`min-h-[34px] px-3 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                  tempFilter === opt.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="min-h-[40px] px-4 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Plus className="w-4 h-4 text-amber-400" aria-hidden="true" />
            Novo Lead
          </button>
        </div>
      </div>

      {/* MOBILE (< lg): Fluid Single-Handed Stage Tabs (replaces horizontal Kanban drag) */}
      <div className="lg:hidden space-y-4">
        <div
          className="flex items-center gap-1.5 overflow-x-auto pb-1"
          role="tablist"
          aria-label="Etapas do funil comercial no celular"
        >
          {CRM_STAGES.map((stage) => {
            const count = filteredLeads.filter((l) => l.stage === stage.id).length;
            const active = mobileStage === stage.id;
            return (
              <button
                key={stage.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setMobileStage(stage.id)}
                className={`min-h-[42px] px-3.5 rounded-xl border text-xs font-semibold whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 transition-colors ${
                  active
                    ? 'bg-zinc-950 text-white border-zinc-950'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <span>{stage.shortLabel}</span>
                <span
                  className={`font-mono tabular-nums text-[11px] ${
                    active ? 'text-amber-400' : 'text-slate-400'
                  }`}
                >
                  ({count})
                </span>
              </button>
            );
          })}
        </div>

        <div className="space-y-3">
          {filteredLeads.filter((l) => l.stage === mobileStage).length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-6">
              <EmptyState
                icon={<CalendarDays className="w-6 h-6" aria-hidden="true" />}
                title="Nenhum lead nesta etapa"
                description="Cadastre um novo lead ou selecione outra etapa acima."
                actionLabel="Adicionar Lead"
                onAction={() => setModalOpen(true)}
              />
            </div>
          ) : (
            filteredLeads
              .filter((l) => l.stage === mobileStage)
              .map((lead) => renderLeadCard(lead))
          )}
        </div>
      </div>

      {/* DESKTOP (lg+): 7-Column Kanban CRM Board */}
      <div className="hidden lg:block overflow-x-auto pb-3">
        <div className="grid grid-cols-7 gap-3 min-w-[1680px] items-start">
          {CRM_STAGES.map((stage) => {
            const stageLeads = filteredLeads.filter((l) => l.stage === stage.id);
            const stageSum = stageLeads.reduce((acc, l) => acc + l.estimatedValue, 0);

            return (
              <section
                key={stage.id}
                aria-label={`Coluna ${stage.label}`}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (draggedLeadId) {
                    onMoveLeadStage(draggedLeadId, stage.id);
                    setDraggedLeadId(null);
                  }
                }}
                className="bg-slate-100/80 border border-slate-200/90 rounded-2xl p-3 space-y-3 min-h-[380px]"
              >
                <div className="pb-2 border-b border-slate-200/80">
                  <div className="flex items-center justify-between gap-1">
                    <h3 className="text-xs font-semibold text-slate-900 truncate">
                      {stage.label}
                    </h3>
                    <span className="font-mono tabular-nums text-[11px] font-semibold text-slate-600">
                      {stageLeads.length}
                    </span>
                  </div>
                  <p className="font-mono tabular-nums text-[11px] text-slate-500 mt-0.5">
                    {formatCurrencyBRL(stageSum)}
                  </p>
                </div>

                <div className="space-y-2.5">
                  {stageLeads.length === 0 ? (
                    <div className="py-8 px-2 text-center border border-dashed border-slate-300 rounded-xl">
                      <p className="text-[11px] text-slate-400">Sem leads nesta fase</p>
                    </div>
                  ) : (
                    stageLeads.map((lead) => renderLeadCard(lead))
                  )}
                </div>
              </section>
            );
          })}
        </div>
      </div>

      {/* Create Lead Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Cadastrar Novo Lead Comercial"
        description="Adicione uma oportunidade ao funil para acompanhar degustação e emitir proposta interativa."
        maxWidthClass="max-w-xl"
      >
        <form onSubmit={handleSubmitLead} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="lead-name" className="text-xs font-semibold text-slate-700 block mb-1.5">
                Nome do Cliente / Contratante
              </label>
              <input
                id="lead-name"
                type="text"
                required
                value={clientName}
                onChange={(e) => setClientName(e.target.value)}
                placeholder="Ex.: Juliana & Marcos"
                className="w-full h-11 px-3.5 rounded-lg border border-slate-200 bg-white text-sm text-slate-900 focus:border-amber-500 focus:outline-none"
              />
            </div>

            <MaskedInput
              id="lead-whatsapp"
              label="WhatsApp"
              mask="phone"
              value={whatsapp}
              onValueChange={setWhatsapp}
              placeholder="(11) 99999-9999"
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="lead-type" className="text-xs font-semibold text-slate-700 block mb-1.5">
                Tipo de Evento
              </label>
              <select
                id="lead-type"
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

            <div>
              <label htmlFor="lead-date" className="text-xs font-semibold text-slate-700 block mb-1.5">
                Data Desejada
              </label>
              <input
                id="lead-date"
                type="date"
                required
                value={desiredDate}
                onChange={(e) => setDesiredDate(e.target.value)}
                className="w-full h-11 px-3 rounded-lg border border-slate-200 bg-white text-sm font-mono text-slate-900"
              />
            </div>

            <div>
              <label htmlFor="lead-guests" className="text-xs font-semibold text-slate-700 block mb-1.5">
                Nº de Convidados
              </label>
              <input
                id="lead-guests"
                type="number"
                min={1}
                required
                value={guestsInput}
                onChange={(e) => setGuestsInput(e.target.value)}
                className="w-full h-11 px-3 rounded-lg border border-slate-200 bg-white text-sm font-mono text-slate-900"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <MaskedInput
              id="lead-value"
              label="Valor Estimado (R$)"
              mask="currency"
              value={valueInput}
              onValueChange={setValueInput}
              placeholder="R$ 0,00"
              required
            />

            <div>
              <label htmlFor="lead-temp" className="text-xs font-semibold text-slate-700 block mb-1.5">
                Temperatura do Lead
              </label>
              <select
                id="lead-temp"
                value={temperature}
                onChange={(e) => setTemperature(e.target.value as LeadTemperature)}
                className="w-full h-11 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-900"
              >
                <option value="QUENTE">Quente (Alta probabilidade)</option>
                <option value="MORNO">Morno (Em avaliação)</option>
                <option value="FRIO">Frio (Prospecção inicial)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="lead-email" className="text-xs font-semibold text-slate-700 block mb-1.5">
                E-mail (opcional)
              </label>
              <input
                id="lead-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="cliente@email.com"
                className="w-full h-11 px-3.5 rounded-lg border border-slate-200 bg-white text-sm text-slate-900"
              />
            </div>

            <div>
              <label htmlFor="lead-venue" className="text-xs font-semibold text-slate-700 block mb-1.5">
                Local / Espaço (opcional)
              </label>
              <input
                id="lead-venue"
                type="text"
                value={venue}
                onChange={(e) => setVenue(e.target.value)}
                placeholder="Ex.: Espaço Villa Jardins"
                className="w-full h-11 px-3.5 rounded-lg border border-slate-200 bg-white text-sm text-slate-900"
              />
            </div>
          </div>

          <div>
            <label htmlFor="lead-notes" className="text-xs font-semibold text-slate-700 block mb-1.5">
              Observações Comerciais
            </label>
            <textarea
              id="lead-notes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Preferências de cardápio, horário, restrições..."
              className="w-full p-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-900"
            />
          </div>

          <div className="flex justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="min-h-[40px] px-4 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="min-h-[40px] px-5 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-semibold disabled:opacity-50"
            >
              {isSaving ? 'Salvando...' : 'Salvar Lead no Funil'}
            </button>
          </div>
        </form>
      </Modal>

      <WhatsAppCopilotModal
        open={Boolean(copilotContext)}
        context={copilotContext}
        onClose={() => setCopilotContext(null)}
      />
    </div>
  );
}
