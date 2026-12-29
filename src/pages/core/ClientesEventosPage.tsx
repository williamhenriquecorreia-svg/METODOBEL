import React, { useMemo, useState } from 'react';
import {
  CalendarHeart,
  CalendarPlus,
  ClipboardCheck,
  Download,
  Edit3,
  ExternalLink,
  Link2,
  MapPin,
  Plus,
  Search,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { PersonTypeBadge, TestDataBadge } from '../../components/common/TestDataControls';
import { EmptyState, MaskedInput, Modal, StatusBadge } from '../../components/ui';
import { useToast } from '../../contexts/ToastContext';
import { useWorkspace } from '../../contexts/WorkspaceContext';
import { buildPortalPublicUrl } from '../../modules/comercial/comercialEngine';
import { EventDayModeView } from '../../modules/operacional/components/EventDayModeView';
import { comercialService } from '../../services/comercialService';
import type { Client, CompanyType, EventItem, EventStatus, EventType } from '../../types';
import { buildGoogleCalendarUrl, downloadIcsFile } from '../../utils/calendarSync';
import {
  formatCurrencyBRL,
  formatDateBR,
  getCompanyDisplayName,
  getEventStatusLabel,
  maskCurrencyBRLInput,
  parseCurrencyBRL,
} from '../../utils/formatters';
import {
  type ClientFormInput,
  type EventFormInput,
  type ValidationErrors,
  validateClientForm,
  validateEventForm,
} from '../../utils/validation';

const EVENT_TYPES: EventType[] = [
  'Casamento',
  'Corporativo',
  'Aniversário',
  'Formatura',
  'Batizado',
  'Confraternização',
  'Outro',
];

const EVENT_STATUSES: EventStatus[] = [
  'ORCAMENTO',
  'CONFIRMADO',
  'EM_PRODUCAO',
  'CONCLUIDO',
  'CANCELADO',
];

const EMPTY_CLIENT_FORM: ClientFormInput = {
  name: '',
  whatsapp: '',
  email: '',
  document: '',
  notes: '',
};

const EMPTY_EVENT_FORM: EventFormInput = {
  title: '',
  clientId: '',
  eventType: 'Casamento',
  date: '2026-12-20',
  guests: '120',
  venue: '',
  estimatedValue: 0,
  status: 'ORCAMENTO',
};

function getEventTone(status: EventStatus) {
  switch (status) {
    case 'CONFIRMADO':
    case 'CONCLUIDO':
      return 'success' as const;
    case 'EM_PRODUCAO':
      return 'warning' as const;
    case 'CANCELADO':
      return 'danger' as const;
    default:
      return 'neutral' as const;
  }
}

export function ClientesEventosPage() {
  const {
    activeCompany,
    clients,
    events,
    createClient,
    updateClient,
    deleteClient,
    createEvent,
    updateEvent,
    deleteEvent,
  } = useWorkspace();
  const { showToast } = useToast();

  const [activeTab, setActiveTab] = useState<'EVENTS' | 'CLIENTS'>('EVENTS');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | EventStatus>('ALL');
  const [personTypeFilter, setPersonTypeFilter] = useState<'ALL' | CompanyType>('ALL');
  const [eventDayEvent, setEventDayEvent] = useState<EventItem | null>(null);

  // Client Modal state
  const [clientModalOpen, setClientModalOpen] = useState(false);
  const [editingClient, setEditingClient] = useState<Client | null>(null);
  const [clientForm, setClientForm] = useState<ClientFormInput>(EMPTY_CLIENT_FORM);
  const [clientErrors, setClientErrors] = useState<ValidationErrors>({});
  const [savingClient, setSavingClient] = useState(false);

  // Event Modal state
  const [eventModalOpen, setEventModalOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<EventItem | null>(null);
  const [eventForm, setEventForm] = useState<EventFormInput>(EMPTY_EVENT_FORM);
  const [eventValueInput, setEventValueInput] = useState('');
  const [eventErrors, setEventErrors] = useState<ValidationErrors>({});
  const [savingEvent, setSavingEvent] = useState(false);

  const clientMap = useMemo(() => new Map(clients.map((c) => [c.id, c])), [clients]);

  const resolveClientPersonType = (client: Client | undefined): CompanyType => {
    if (!client) return 'PF';
    if (client.personType === 'PJ' || client.personType === 'PF') return client.personType;
    const digits = (client.document || '').replace(/\D/g, '');
    return digits.length > 11 ? 'PJ' : 'PF';
  };

  const filteredEvents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return events.filter((ev) => {
      if (statusFilter !== 'ALL' && ev.status !== statusFilter) return false;
      if (!q) return true;
      const client = clientMap.get(ev.clientId);
      const clientText = `${client?.name || ''} ${client?.legalName || ''} ${client?.document || ''}`;
      return `${ev.title} ${ev.eventType} ${ev.venue} ${clientText}`.toLowerCase().includes(q);
    });
  }, [events, statusFilter, search, clientMap]);

  const filteredClients = useMemo(() => {
    const q = search.trim().toLowerCase();
    return clients.filter((c) => {
      if (personTypeFilter !== 'ALL' && resolveClientPersonType(c) !== personTypeFilter) {
        return false;
      }
      if (!q) return true;
      return `${c.name} ${c.legalName || ''} ${c.whatsapp} ${c.email} ${c.document || ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [clients, search, personTypeFilter]);

  const openNewClientModal = () => {
    setEditingClient(null);
    setClientForm(EMPTY_CLIENT_FORM);
    setClientErrors({});
    setClientModalOpen(true);
  };

  const openEditClientModal = (client: Client) => {
    setEditingClient(client);
    setClientForm({
      name: client.name,
      whatsapp: client.whatsapp,
      email: client.email,
      document: client.document || '',
      notes: client.notes || '',
    });
    setClientErrors({});
    setClientModalOpen(true);
  };

  const handleSaveClient = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs = validateClientForm(clientForm);
    setClientErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setSavingClient(true);
    try {
      const payload = {
        name: clientForm.name.trim(),
        whatsapp: clientForm.whatsapp,
        email: clientForm.email.trim(),
        document: clientForm.document.trim() || undefined,
        notes: clientForm.notes.trim() || undefined,
      };
      if (editingClient) {
        await updateClient(editingClient.id, payload);
      } else {
        await createClient(payload);
      }
      setClientModalOpen(false);
    } finally {
      setSavingClient(false);
    }
  };

  const openNewEventModal = () => {
    setEditingEvent(null);
    setEventForm({
      ...EMPTY_EVENT_FORM,
      clientId: clients[0]?.id || '',
    });
    setEventValueInput('');
    setEventErrors({});
    setEventModalOpen(true);
  };

  const openEditEventModal = (ev: EventItem) => {
    setEditingEvent(ev);
    setEventForm({
      title: ev.title,
      clientId: ev.clientId,
      eventType: ev.eventType,
      date: ev.date,
      guests: String(ev.guests),
      venue: ev.venue,
      estimatedValue: ev.estimatedValue,
      status: ev.status,
    });
    setEventValueInput(maskCurrencyBRLInput(String(Math.round(ev.estimatedValue * 100))));
    setEventErrors({});
    setEventModalOpen(true);
  };

  const handleSaveEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedValue = parseCurrencyBRL(eventValueInput);
    const candidate: EventFormInput = { ...eventForm, estimatedValue: parsedValue };
    const errs = validateEventForm(candidate);
    setEventErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setSavingEvent(true);
    try {
      const payload = {
        title: candidate.title.trim(),
        clientId: candidate.clientId,
        eventType: candidate.eventType,
        date: candidate.date,
        guests: Number(candidate.guests),
        venue: candidate.venue.trim(),
        estimatedValue: parsedValue,
        status: candidate.status,
      };
      if (editingEvent) {
        await updateEvent(editingEvent.id, payload);
      } else {
        await createEvent(payload);
      }
      setEventModalOpen(false);
    } finally {
      setSavingEvent(false);
    }
  };

  const totalPipelineValue = useMemo(
    () =>
      events
        .filter((e) => e.status !== 'CANCELADO')
        .reduce((acc, ev) => acc + ev.estimatedValue, 0),
    [events]
  );

  const resolvePortalUrl = async (ev: EventItem): Promise<string | null> => {
    if (!activeCompany) return null;
    const client = clientMap.get(ev.clientId);
    const portal = await comercialService.ensurePortalForEvent({
      company: activeCompany,
      eventId: ev.id,
      clientId: ev.clientId,
      clientName: client?.name || ev.title,
    });
    return buildPortalPublicUrl(portal.token);
  };

  const handleCopyPortalLink = async (ev: EventItem) => {
    const url = await resolvePortalUrl(ev);
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      // Clipboard fallback ignored in restricted headless contexts
    }
    showToast('Link do Portal do Cliente copiado!', {
      description: url,
      variant: 'success',
    });
  };

  const handleOpenPortalLink = async (ev: EventItem) => {
    const url = await resolvePortalUrl(ev);
    if (!url) return;
    const parsed = new URL(url);
    window.history.pushState({}, '', parsed.pathname);
    window.dispatchEvent(new PopStateEvent('popstate'));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-semibold text-slate-900 tracking-tight">
            Clientes & Eventos
          </h1>
          <p className="text-sm text-slate-600 mt-1 max-w-2xl">
            Base única de contratantes e eventos da operação ativa, compartilhada automaticamente
            com os módulos Financeiro, Jurídico, Comercial e Operacional.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={openNewClientModal}
            className="h-10 px-4 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs sm:text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap"
          >
            <UserPlus className="w-4 h-4 text-slate-500" aria-hidden="true" />
            Novo Cliente
          </button>
          <button
            type="button"
            onClick={openNewEventModal}
            className="h-10 px-4 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            Novo Evento
          </button>
        </div>
      </div>

      {/* Compact Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl px-5 py-4">
          <p className="text-xs text-slate-500">Eventos na Agenda</p>
          <p className="font-mono tabular-nums text-xl font-semibold text-slate-900 mt-1">
            {events.length} {events.length === 1 ? 'evento' : 'eventos'}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl px-5 py-4">
          <p className="text-xs text-slate-500">Clientes Cadastrados</p>
          <p className="font-mono tabular-nums text-xl font-semibold text-slate-900 mt-1">
            {clients.length} {clients.length === 1 ? 'cliente' : 'clientes'}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl px-5 py-4">
          <p className="text-xs text-slate-500">Volume Total de Eventos Ativos</p>
          <p className="font-mono tabular-nums text-xl font-semibold text-emerald-700 mt-1">
            {formatCurrencyBRL(totalPipelineValue)}
          </p>
        </div>
      </div>

      {/* Primary View Switcher + Search */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div
          className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl self-start"
          role="tablist"
          aria-label="Alternar entre Eventos e Clientes Finais"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'EVENTS'}
            onClick={() => setActiveTab('EVENTS')}
            className={`min-h-[36px] px-4 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              activeTab === 'EVENTS'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Agenda de Eventos ({events.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'CLIENTS'}
            onClick={() => setActiveTab('CLIENTS')}
            className={`min-h-[36px] px-4 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              activeTab === 'CLIENTS'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Clientes Finais ({clients.length})
          </button>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 flex-1 lg:justify-end">
          <div className="relative flex-1 max-w-sm">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                activeTab === 'EVENTS'
                  ? 'Buscar evento, local ou cliente...'
                  : 'Buscar cliente, WhatsApp ou e-mail...'
              }
              aria-label="Buscar na base de clientes e eventos"
              className="w-full h-10 pl-10 pr-4 rounded-lg border border-slate-200 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
            />
          </div>

          {activeTab === 'EVENTS' ? (
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'ALL' | EventStatus)}
              aria-label="Filtrar eventos por status"
              className="h-10 px-3 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
            >
              <option value="ALL">Todos os status</option>
              {EVENT_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {getEventStatusLabel(st)}
                </option>
              ))}
            </select>
          ) : (
            <div
              className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl self-start"
              role="tablist"
              aria-label="Filtrar clientes por PF ou PJ"
            >
              {(
                [
                  { id: 'ALL', label: `Todos (${clients.length})` },
                  {
                    id: 'PF',
                    label: `PF · CPF (${clients.filter((c) => resolveClientPersonType(c) === 'PF').length})`,
                  },
                  {
                    id: 'PJ',
                    label: `PJ · CNPJ (${clients.filter((c) => resolveClientPersonType(c) === 'PJ').length})`,
                  },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  role="tab"
                  aria-selected={personTypeFilter === opt.id}
                  onClick={() => setPersonTypeFilter(opt.id)}
                  className={`min-h-[32px] px-2.5 py-1 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                    personTypeFilter === opt.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Tab Content: EVENTS */}
      {activeTab === 'EVENTS' ? (
        filteredEvents.length === 0 ? (
          <EmptyState
            icon={<CalendarHeart className="w-6 h-6" aria-hidden="true" />}
            title={
              events.length === 0
                ? 'Nenhum evento cadastrado nesta operação'
                : 'Nenhum evento encontrado para este filtro'
            }
            description={
              events.length === 0
                ? 'Cadastre um cliente final e registre o primeiro evento do buffet para alimentar o painel e os módulos integrados.'
                : 'Tente limpar a busca ou alterar o filtro de status.'
            }
            actionLabel={clients.length === 0 ? 'Cadastrar Primeiro Cliente' : 'Cadastrar Evento'}
            onAction={clients.length === 0 ? openNewClientModal : openNewEventModal}
          />
        ) : (
          <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                    <th className="py-3.5 px-6">Evento & Contratante</th>
                    <th className="py-3.5 px-4">Data · Tipo</th>
                    <th className="py-3.5 px-4">Local</th>
                    <th className="py-3.5 px-4 text-right">Convidados</th>
                    <th className="py-3.5 px-4 text-right">Valor</th>
                    <th className="py-3.5 px-4">Status</th>
                    <th className="py-3.5 px-6 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {filteredEvents.map((ev) => {
                    const client = clientMap.get(ev.clientId);
                    return (
                      <tr key={ev.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-4 px-6">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="font-semibold text-slate-900">{ev.title}</p>
                            {ev.isTestData && (
                              <TestDataBadge isTestData testKind={ev.testKind} compact />
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 mt-0.5">
                            <span>{client ? client.name : 'Cliente removido'}</span>
                            {client && (
                              <PersonTypeBadge personType={resolveClientPersonType(client)} />
                            )}
                            {client?.document && (
                              <span className="font-mono tabular-nums text-[11px] text-slate-400">
                                {resolveClientPersonType(client) === 'PJ' ? 'CNPJ:' : 'CPF:'}{' '}
                                {client.document}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-4 px-4 whitespace-nowrap">
                          <p className="font-mono tabular-nums text-xs font-medium text-slate-800">
                            {formatDateBR(ev.date)}
                          </p>
                          <p className="text-xs text-slate-500 mt-0.5">{ev.eventType}</p>
                        </td>
                        <td className="py-4 px-4 max-w-[220px]">
                          <p className="text-xs text-slate-700 truncate flex items-center gap-1.5">
                            <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                            <span className="truncate">{ev.venue}</span>
                          </p>
                        </td>
                        <td className="py-4 px-4 text-right font-mono tabular-nums text-xs text-slate-700 whitespace-nowrap">
                          {ev.guests} pax
                        </td>
                        <td className="py-4 px-4 text-right font-mono tabular-nums text-sm font-semibold text-slate-900 whitespace-nowrap">
                          {formatCurrencyBRL(ev.estimatedValue)}
                        </td>
                        <td className="py-4 px-4 whitespace-nowrap">
                          <StatusBadge
                            label={getEventStatusLabel(ev.status)}
                            tone={getEventTone(ev.status)}
                          />
                        </td>
                        <td className="py-4 px-6 text-right whitespace-nowrap">
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            {(ev.status === 'CONFIRMADO' || ev.status === 'EM_PRODUCAO') && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => setEventDayEvent(ev)}
                                  className="min-h-[34px] px-2.5 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                                >
                                  <ClipboardCheck
                                    className="w-3.5 h-3.5 text-amber-400"
                                    aria-hidden="true"
                                  />
                                  <span>Abrir Modo Dia do Evento</span>
                                </button>
                                <a
                                  href={buildGoogleCalendarUrl({
                                    title: `${ev.title} (${
                                      activeCompany ? getCompanyDisplayName(activeCompany) : 'Buffet'
                                    })`,
                                    dateIso: ev.date,
                                    startTime: '18:00',
                                    durationHours: 6,
                                    location: ev.venue,
                                    description: `Evento confirmado · Contratante: ${
                                      client ? client.name : 'Contratante'
                                    } · ${ev.guests} convidados`,
                                  })}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title="Adicionar ao Google Agenda"
                                  aria-label={`Adicionar ${ev.title} ao Google Agenda`}
                                  className="min-h-[34px] px-2 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-600 text-[11px] font-medium inline-flex items-center gap-1 transition-colors"
                                >
                                  <CalendarPlus className="w-3.5 h-3.5 text-amber-600" aria-hidden="true" />
                                  <span className="hidden 2xl:inline">Google Agenda</span>
                                </a>
                                <button
                                  type="button"
                                  onClick={() => {
                                    downloadIcsFile(
                                      {
                                        title: `${ev.title} (${
                                          activeCompany
                                            ? getCompanyDisplayName(activeCompany)
                                            : 'Buffet'
                                        })`,
                                        dateIso: ev.date,
                                        startTime: '18:00',
                                        durationHours: 6,
                                        location: ev.venue,
                                        description: `Evento confirmado · Contratante: ${
                                          client ? client.name : 'Contratante'
                                        } · ${ev.guests} convidados`,
                                      },
                                      ev.title
                                    );
                                    showToast('Arquivo .ics baixado', {
                                      description: `${ev.title} pronto para Apple Calendar ou Outlook.`,
                                      variant: 'success',
                                    });
                                  }}
                                  title="Baixar arquivo .ics (Apple Calendar / Outlook)"
                                  aria-label={`Baixar .ics de ${ev.title}`}
                                  className="min-h-[34px] px-2 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-600 text-[11px] font-medium inline-flex items-center gap-1 transition-colors"
                                >
                                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>.ics</span>
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              onClick={() => handleCopyPortalLink(ev)}
                              aria-label={`Copiar Link do Portal do Cliente - ${ev.title}`}
                              title="Copiar Link do Portal do Cliente"
                              className="min-h-[34px] px-2.5 rounded-lg border border-amber-200 bg-amber-50/70 hover:bg-amber-100 text-amber-800 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                            >
                              <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Portal</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleOpenPortalLink(ev)}
                              aria-label={`Abrir Portal do Cliente - ${ev.title}`}
                              title="Abrir Portal do Cliente"
                              className="min-h-[34px] min-w-[34px] rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-600 flex items-center justify-center transition-colors"
                            >
                              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditEventModal(ev)}
                              aria-label={`Editar evento ${ev.title}`}
                              className="min-h-[34px] min-w-[34px] rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-600 flex items-center justify-center transition-colors"
                            >
                              <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => deleteEvent(ev.id)}
                              aria-label={`Excluir evento ${ev.title}`}
                              className="min-h-[34px] min-w-[34px] rounded-lg border border-slate-200 hover:border-red-200 hover:bg-red-50 text-slate-500 hover:text-red-600 flex items-center justify-center transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        )
      ) : /* Tab Content: CLIENTS */
      filteredClients.length === 0 ? (
        <EmptyState
          icon={<Users className="w-6 h-6" aria-hidden="true" />}
          title={
            clients.length === 0
              ? 'Nenhum cliente final cadastrado ainda'
              : 'Nenhum cliente encontrado para a busca'
          }
          description="Cadastre noivos, aniversariantes e contratantes corporativos para vinculá-los aos eventos desta operação."
          actionLabel="Cadastrar Novo Cliente"
          onAction={openNewClientModal}
        />
      ) : (
        <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredClients.map((client) => {
            const clientEventsCount = events.filter((e) => e.clientId === client.id).length;
            return (
              <article
                key={client.id}
                className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col justify-between gap-4"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h2 className="text-base font-semibold text-slate-900 truncate">
                          {client.name}
                        </h2>
                        <PersonTypeBadge personType={resolveClientPersonType(client)} />
                        {client.isTestData && (
                          <TestDataBadge isTestData testKind={client.testKind} compact />
                        )}
                      </div>
                      {client.legalName && (
                        <p className="text-xs text-slate-600 mt-0.5 truncate">
                          Razão Social: {client.legalName}
                        </p>
                      )}
                      <p className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
                        {client.whatsapp}
                        {client.email ? ` · ${client.email}` : ''}
                      </p>
                    </div>
                    <span className="text-xs font-mono tabular-nums text-slate-500 whitespace-nowrap shrink-0">
                      {clientEventsCount}{' '}
                      {clientEventsCount === 1 ? 'evento' : 'eventos'}
                    </span>
                  </div>

                  {client.document && (
                    <p className="text-xs text-slate-500 mt-2 font-mono tabular-nums">
                      {resolveClientPersonType(client) === 'PJ' ? 'CNPJ' : 'CPF'}: {client.document}
                    </p>
                  )}

                  {client.notes && (
                    <p className="text-xs text-slate-600 mt-2.5 pt-2.5 border-t border-slate-100 leading-relaxed">
                      {client.notes}
                    </p>
                  )}
                </div>

                <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => openEditClientModal(client)}
                    aria-label={`Editar cliente ${client.name}`}
                    className="h-9 px-3 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 inline-flex items-center gap-1.5 transition-colors"
                  >
                    <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                    Editar
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteClient(client.id)}
                    aria-label={`Excluir cliente ${client.name}`}
                    className="h-9 px-3 rounded-lg border border-slate-200 hover:border-red-200 hover:bg-red-50 text-xs font-medium text-slate-600 hover:text-red-600 inline-flex items-center gap-1.5 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    Excluir
                  </button>
                </div>
              </article>
            );
          })}
        </section>
      )}

      {/* Client Modal */}
      <Modal
        open={clientModalOpen}
        title={editingClient ? 'Editar Cliente Final' : 'Cadastrar Novo Cliente Final'}
        description={`Vinculado à operação ativa: ${activeCompany ? getCompanyDisplayName(activeCompany) : ''}`}
        onClose={() => setClientModalOpen(false)}
      >
        <form onSubmit={handleSaveClient} className="space-y-4" noValidate>
          <div>
            <label htmlFor="client-name" className="block text-sm font-medium text-slate-700 mb-1.5">
              Nome do Cliente / Contratante
            </label>
            <input
              id="client-name"
              type="text"
              value={clientForm.name}
              onChange={(e) => setClientForm((p) => ({ ...p, name: e.target.value }))}
              placeholder="Ex: Ana Paula & Rodrigo"
              className="w-full h-11 px-3.5 rounded-lg border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
            />
            {clientErrors.name && (
              <p className="text-xs text-red-600 mt-1" role="alert">
                {clientErrors.name}
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <MaskedInput
              id="client-whatsapp"
              label="WhatsApp"
              mask="phone"
              value={clientForm.whatsapp}
              onValueChange={(v) => setClientForm((p) => ({ ...p, whatsapp: v }))}
              placeholder="(11) 99999-9999"
              maxLength={15}
              error={clientErrors.whatsapp}
            />

            <div>
              <label
                htmlFor="client-email"
                className="block text-sm font-medium text-slate-700 mb-1.5"
              >
                E-mail (opcional)
              </label>
              <input
                id="client-email"
                type="email"
                value={clientForm.email}
                onChange={(e) => setClientForm((p) => ({ ...p, email: e.target.value }))}
                placeholder="cliente@email.com"
                className="w-full h-11 px-3.5 rounded-lg border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
              />
              {clientErrors.email && (
                <p className="text-xs text-red-600 mt-1" role="alert">
                  {clientErrors.email}
                </p>
              )}
            </div>
          </div>

          <MaskedInput
            id="client-document"
            label="CPF ou CNPJ (opcional)"
            mask="cpf-cnpj"
            value={clientForm.document}
            onValueChange={(v) => setClientForm((p) => ({ ...p, document: v }))}
            placeholder="000.000.000-00 ou 00.000.000/0001-00"
            maxLength={18}
            error={clientErrors.document}
          />

          <div>
            <label
              htmlFor="client-notes"
              className="block text-sm font-medium text-slate-700 mb-1.5"
            >
              Observações do Atendimento
            </label>
            <textarea
              id="client-notes"
              rows={3}
              value={clientForm.notes}
              onChange={(e) => setClientForm((p) => ({ ...p, notes: e.target.value }))}
              placeholder="Preferências de cardápio, restrições alimentares, cerimonialista..."
              className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
            />
          </div>

          <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={() => setClientModalOpen(false)}
              className="h-10 px-4 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 text-sm font-medium"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={savingClient}
              className="h-10 px-5 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white text-sm font-semibold"
            >
              {savingClient ? 'Salvando...' : editingClient ? 'Salvar Cliente' : 'Cadastrar Cliente'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Event Modal */}
      <Modal
        open={eventModalOpen}
        title={editingEvent ? 'Editar Evento' : 'Cadastrar Novo Evento'}
        description="Registre data, convidados, local e valor estimado para alimentar o painel e módulos futuros."
        onClose={() => setEventModalOpen(false)}
      >
        {clients.length === 0 ? (
          <div className="space-y-4 text-center py-4">
            <p className="text-sm text-slate-600">
              Para cadastrar um evento, primeiro cadastre ao menos um cliente contratante na
              operação ativa.
            </p>
            <button
              type="button"
              onClick={() => {
                setEventModalOpen(false);
                openNewClientModal();
              }}
              className="h-10 px-5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-sm font-semibold"
            >
              Cadastrar Primeiro Cliente
            </button>
          </div>
        ) : (
          <form onSubmit={handleSaveEvent} className="space-y-4" noValidate>
            <div>
              <label
                htmlFor="event-title"
                className="block text-sm font-medium text-slate-700 mb-1.5"
              >
                Nome do Evento
              </label>
              <input
                id="event-title"
                type="text"
                value={eventForm.title}
                onChange={(e) => setEventForm((p) => ({ ...p, title: e.target.value }))}
                placeholder="Ex: Casamento Sofia & Thiago"
                className="w-full h-11 px-3.5 rounded-lg border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
              />
              {eventErrors.title && (
                <p className="text-xs text-red-600 mt-1" role="alert">
                  {eventErrors.title}
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="event-client"
                  className="block text-sm font-medium text-slate-700 mb-1.5"
                >
                  Cliente Contratante
                </label>
                <select
                  id="event-client"
                  value={eventForm.clientId}
                  onChange={(e) => setEventForm((p) => ({ ...p, clientId: e.target.value }))}
                  className="w-full h-11 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
                >
                  <option value="">Selecione um cliente...</option>
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                {eventErrors.clientId && (
                  <p className="text-xs text-red-600 mt-1" role="alert">
                    {eventErrors.clientId}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="event-type"
                  className="block text-sm font-medium text-slate-700 mb-1.5"
                >
                  Tipo de Evento
                </label>
                <select
                  id="event-type"
                  value={eventForm.eventType}
                  onChange={(e) =>
                    setEventForm((p) => ({ ...p, eventType: e.target.value as EventType }))
                  }
                  className="w-full h-11 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
                >
                  {EVENT_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {type}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="event-date"
                  className="block text-sm font-medium text-slate-700 mb-1.5"
                >
                  Data do Evento
                </label>
                <input
                  id="event-date"
                  type="date"
                  value={eventForm.date}
                  onChange={(e) => setEventForm((p) => ({ ...p, date: e.target.value }))}
                  className="w-full h-11 px-3.5 rounded-lg border border-slate-300 font-mono text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
                />
                {eventErrors.date && (
                  <p className="text-xs text-red-600 mt-1" role="alert">
                    {eventErrors.date}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="event-guests"
                  className="block text-sm font-medium text-slate-700 mb-1.5"
                >
                  Nº de Convidados
                </label>
                <input
                  id="event-guests"
                  type="number"
                  min={1}
                  value={eventForm.guests}
                  onChange={(e) => setEventForm((p) => ({ ...p, guests: e.target.value }))}
                  placeholder="150"
                  className="w-full h-11 px-3.5 rounded-lg border border-slate-300 font-mono tabular-nums text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
                />
                {eventErrors.guests && (
                  <p className="text-xs text-red-600 mt-1" role="alert">
                    {eventErrors.guests}
                  </p>
                )}
              </div>
            </div>

            <div>
              <label
                htmlFor="event-venue"
                className="block text-sm font-medium text-slate-700 mb-1.5"
              >
                Local / Espaço do Evento
              </label>
              <input
                id="event-venue"
                type="text"
                value={eventForm.venue}
                onChange={(e) => setEventForm((p) => ({ ...p, venue: e.target.value }))}
                placeholder="Ex: Espaço Villa Jardins · São Paulo/SP"
                className="w-full h-11 px-3.5 rounded-lg border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
              />
              {eventErrors.venue && (
                <p className="text-xs text-red-600 mt-1" role="alert">
                  {eventErrors.venue}
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <MaskedInput
                id="event-value"
                label="Valor Estimado (R$)"
                mask="currency"
                value={eventValueInput}
                onValueChange={setEventValueInput}
                placeholder="R$ 0,00"
                error={eventErrors.estimatedValue}
              />

              <div>
                <label
                  htmlFor="event-status"
                  className="block text-sm font-medium text-slate-700 mb-1.5"
                >
                  Status do Evento
                </label>
                <select
                  id="event-status"
                  value={eventForm.status}
                  onChange={(e) =>
                    setEventForm((p) => ({ ...p, status: e.target.value as EventStatus }))
                  }
                  className="w-full h-11 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
                >
                  {EVENT_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {getEventStatusLabel(st)}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setEventModalOpen(false)}
                className="h-10 px-4 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 text-sm font-medium"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingEvent}
                className="h-10 px-5 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white text-sm font-semibold"
              >
                {savingEvent ? 'Salvando...' : editingEvent ? 'Salvar Alterações' : 'Cadastrar Evento'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {eventDayEvent && activeCompany && (
        <EventDayModeView
          companyId={activeCompany.id}
          companyName={getCompanyDisplayName(activeCompany)}
          event={eventDayEvent}
          onClose={() => setEventDayEvent(null)}
        />
      )}
    </div>
  );
}
