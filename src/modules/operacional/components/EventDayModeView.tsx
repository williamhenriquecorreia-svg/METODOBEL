import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  CalendarPlus,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Download,
  FileText,
  MapPin,
  Package,
  Plus,
  Search,
  ShoppingBasket,
  Trash2,
  UserCheck,
  Users,
  Wifi,
  WifiOff,
  Zap,
} from 'lucide-react';
import { EventDayOsPdfTemplate, PdfReportModal } from '../../../components/pdf';
import { StatusBadge } from '../../../components/ui';
import { useToast } from '../../../contexts/ToastContext';
import { useWorkspace } from '../../../contexts/WorkspaceContext';
import { acervoService } from '../../../services/acervoService';
import { comercialService } from '../../../services/comercialService';
import { equipeService } from '../../../services/equipeService';
import {
  eventDayService,
  type EventDayRecord,
  type EventTimelineStep,
} from '../../../services/eventDayService';
import { operacionalService } from '../../../services/operacionalService';
import type { EventItem } from '../../../types';
import { buildGoogleCalendarUrl, downloadIcsFile } from '../../../utils/calendarSync';
import { formatCurrencyBRL, formatDateBR } from '../../../utils/formatters';
import type { AssetItem, EventAssetAllocation } from '../../acervo/types';
import type { PortalGuest } from '../../comercial/types';
import type { EventCrewAssignment, FreelancerProfile } from '../../equipe/types';
import { LancarExtraModal } from '../../financeiro/components/LancarExtraModal';
import {
  formatQuantityWithUnit,
  generateConsolidatedShoppingList,
} from '../operacionalEngine';
import type { IngredientItem, RecipeMenu } from '../types';

type EventDayTab = 'carga' | 'cronograma' | 'equipe' | 'convidados';

interface EventDayModeViewProps {
  companyId: string;
  companyName: string;
  event: EventItem;
  onClose: () => void;
}

export function EventDayModeView({
  companyId,
  companyName,
  event,
  onClose,
}: EventDayModeViewProps) {
  const { showToast } = useToast();
  const { activeCompany, clients } = useWorkspace();
  const clientName = useMemo(
    () => clients.find((c) => c.id === event.clientId)?.name || 'Contratante',
    [clients, event.clientId]
  );

  const [activeTab, setActiveTab] = useState<EventDayTab>('carga');
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [record, setRecord] = useState<EventDayRecord>(() =>
    eventDayService.getEventDayRecord(event.id)
  );

  // Operational data loaded from localStorage-backed services (works 100% offline)
  const [assets, setAssets] = useState<AssetItem[]>([]);
  const [allocations, setAllocations] = useState<EventAssetAllocation[]>([]);
  const [ingredients, setIngredients] = useState<IngredientItem[]>([]);
  const [recipes, setRecipes] = useState<RecipeMenu[]>([]);
  const [freelancers, setFreelancers] = useState<FreelancerProfile[]>([]);
  const [assignments, setAssignments] = useState<EventCrewAssignment[]>([]);
  const [guestsList, setGuestsList] = useState<PortalGuest[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // New timeline step form
  const [newStepTime, setNewStepTime] = useState('23:30');
  const [newStepTitle, setNewStepTitle] = useState('');
  const [guestSearch, setGuestSearch] = useState('');

  // Day-D Extra modal & OS PDF modal
  const [extraModalOpen, setExtraModalOpen] = useState(false);
  const [osPdfOpen, setOsPdfOpen] = useState(false);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const loadOperationalSnapshot = useCallback(async () => {
    setIsLoading(true);
    try {
      const [acervoData, opData, equipeData, comercialData] = await Promise.all([
        acervoService.getCompanyAcervoData(companyId),
        operacionalService.getCompanyOperacionalData(companyId),
        equipeService.getCompanyEquipeData(companyId),
        comercialService.getCompanyComercialData(companyId),
      ]);

      setAssets(acervoData.assets);
      setAllocations(acervoData.allocations.filter((al) => al.eventId === event.id));
      setIngredients(opData.ingredients);
      setRecipes(opData.recipes);
      setFreelancers(equipeData.freelancers);
      setAssignments(equipeData.assignments.filter((a) => a.eventId === event.id));

      const eventPortal = comercialData.portals.find((p) => p.eventId === event.id);
      setGuestsList(eventPortal?.guestsList || []);

      const currentRecord = eventDayService.getEventDayRecord(event.id);
      if (!currentRecord.selectedRecipeId && opData.recipes[0]) {
        const updated = eventDayService.saveEventDayRecord({
          ...currentRecord,
          selectedRecipeId: opData.recipes[0].id,
        });
        setRecord(updated);
      } else {
        setRecord(currentRecord);
      }
    } finally {
      setIsLoading(false);
    }
  }, [companyId, event.id]);

  useEffect(() => {
    loadOperationalSnapshot();
  }, [loadOperationalSnapshot]);

  const persistRecord = (next: EventDayRecord) => {
    const saved = eventDayService.saveEventDayRecord(next);
    setRecord(saved);
  };

  // Block 1: Consolidated Load-out / Return Checklist items
  const acervoChecklistItems = useMemo(() => {
    const assetMap = new Map(assets.map((a) => [a.id, a]));
    return allocations.map((al) => {
      const asset = assetMap.get(al.assetId);
      return {
        key: `acervo:${al.id}`,
        title: asset?.name || 'Item de Acervo',
        detail: `${al.quantity} un · ${asset?.category || 'Acervo'}`,
      };
    });
  }, [assets, allocations]);

  const shoppingChecklistItems = useMemo(() => {
    const chosenRecipeId = record.selectedRecipeId || recipes[0]?.id;
    if (!chosenRecipeId) return [];
    const summary = generateConsolidatedShoppingList({
      selections: [{ eventId: event.id, recipeId: chosenRecipeId }],
      events: [event],
      recipes,
      ingredients,
    });
    return summary.items.map((item) => ({
      key: `compra:${item.ingredientId}`,
      title: item.name,
      detail: `${formatQuantityWithUnit(item.totalQuantity, item.unit)} · ${item.category}`,
    }));
  }, [record.selectedRecipeId, recipes, event, ingredients]);

  const totalChecklistCount = acervoChecklistItems.length + shoppingChecklistItems.length;
  const outboundCheckedCount = [...acervoChecklistItems, ...shoppingChecklistItems].filter(
    (item) => record.checklistByItemKey[item.key]?.outboundChecked
  ).length;
  const returnCheckedCount = [...acervoChecklistItems, ...shoppingChecklistItems].filter(
    (item) => record.checklistByItemKey[item.key]?.returnChecked
  ).length;

  const toggleChecklistFlag = (itemKey: string, field: 'outboundChecked' | 'returnChecked') => {
    const prev = record.checklistByItemKey[itemKey] || {
      outboundChecked: false,
      returnChecked: false,
    };
    persistRecord({
      ...record,
      checklistByItemKey: {
        ...record.checklistByItemKey,
        [itemKey]: {
          ...prev,
          [field]: !prev[field],
        },
      },
    });
  };

  // Block 2: Editable Party Timeline
  const toggleTimelineDone = (stepId: string) => {
    persistRecord({
      ...record,
      timeline: record.timeline.map((st) =>
        st.id === stepId ? { ...st, done: !st.done } : st
      ),
    });
  };

  const updateTimelineField = (
    stepId: string,
    field: 'time' | 'title',
    value: string
  ) => {
    persistRecord({
      ...record,
      timeline: record.timeline.map((st) =>
        st.id === stepId ? { ...st, [field]: value } : st
      ),
    });
  };

  const handleAddTimelineStep = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newStepTitle.trim()) return;
    const nextStep: EventTimelineStep = {
      id: `tl-${Date.now()}`,
      time: newStepTime || '20:00',
      title: newStepTitle.trim(),
      done: false,
    };
    persistRecord({
      ...record,
      timeline: [...record.timeline, nextStep],
    });
    setNewStepTitle('');
    showToast('Etapa adicionada ao cronograma', { variant: 'success' });
  };

  const handleRemoveTimelineStep = (stepId: string) => {
    persistRecord({
      ...record,
      timeline: record.timeline.filter((st) => st.id !== stepId),
    });
  };

  // Block 3: Fast Crew Check-in
  const freelancerMap = useMemo(
    () => new Map(freelancers.map((f) => [f.id, f])),
    [freelancers]
  );

  const presentCrewCount = assignments.filter((a) => a.status === 'PRESENTE').length;

  const handleCheckInCrew = async (assignment: EventCrewAssignment) => {
    const nextStatus = assignment.status === 'PRESENTE' ? 'CONFIRMADO' : 'PRESENTE';
    const updated = await equipeService.updateAssignmentStatus(assignment.id, nextStatus);
    setAssignments((prev) => prev.map((a) => (a.id === assignment.id ? updated : a)));
    const prof = freelancerMap.get(assignment.freelancerId);
    showToast(
      nextStatus === 'PRESENTE'
        ? `Check-in confirmado: ${prof?.name || 'Profissional'}`
        : `Presença revertida: ${prof?.name || 'Profissional'}`,
      { variant: nextStatus === 'PRESENTE' ? 'success' : 'info' }
    );
  };

  // Block 4: Offline Guests List
  const filteredGuests = useMemo(() => {
    const q = guestSearch.trim().toLowerCase();
    if (!q) return guestsList;
    return guestsList.filter(
      (g) =>
        g.name.toLowerCase().includes(q) ||
        (g.dietaryNotes || '').toLowerCase().includes(q)
    );
  }, [guestsList, guestSearch]);

  const calendarInput = {
    title: `${event.title} (${companyName})`,
    dateIso: event.date,
    startTime: record.timeline[0]?.time || '18:00',
    durationHours: 6,
    location: event.venue,
    description: `Ordem de Serviço · Cliente: ${clientName} · ${event.guests} convidados · ${companyName}`,
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Modo Dia do Evento — ${event.title}`}
      className="fixed inset-0 z-50 bg-slate-50 overflow-y-auto flex flex-col"
    >
      {/* Compact Sticky Header */}
      <header className="sticky top-0 z-30 bg-zinc-950 text-white border-b border-zinc-800">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onClose}
              aria-label="Voltar para Clientes e Eventos"
              className="min-h-[42px] min-w-[42px] rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 flex items-center justify-center shrink-0"
            >
              <ArrowLeft className="w-5 h-5" aria-hidden="true" />
            </button>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-amber-400 font-medium">
                <span>ORDEM DE SERVIÇO · DIA DO EVENTO</span>
                <span aria-hidden="true">·</span>
                <span
                  className={`inline-flex items-center gap-1 ${
                    isOnline ? 'text-emerald-400' : 'text-amber-300'
                  }`}
                >
                  {isOnline ? (
                    <>
                      <Wifi className="w-3 h-3" aria-hidden="true" />
                      Online
                    </>
                  ) : (
                    <>
                      <WifiOff className="w-3 h-3" aria-hidden="true" />
                      Modo Offline Ativo
                    </>
                  )}
                </span>
              </div>
              <h1 className="text-sm sm:text-lg font-semibold text-white truncate leading-snug">
                {event.title}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setExtraModalOpen(true)}
              className="min-h-[42px] px-3.5 sm:px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Zap className="w-4 h-4" aria-hidden="true" />
              <span>Lançar Extra no Evento</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-5 sm:py-6 space-y-5">
        {/* Event Summary Strip + Calendar Sync */}
        <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs text-slate-600 flex-1">
            <div>
              <span className="text-slate-400 block">Data &amp; Contratante</span>
              <p className="font-semibold text-slate-900 mt-0.5">
                <span className="font-mono tabular-nums">{formatDateBR(event.date)}</span> ·{' '}
                {clientName}
              </p>
            </div>
            <div className="min-w-0">
              <span className="text-slate-400 block">Local</span>
              <p className="font-semibold text-slate-900 mt-0.5 truncate flex items-center gap-1">
                <MapPin className="w-3.5 h-3.5 text-amber-600 shrink-0" aria-hidden="true" />
                <span className="truncate">{event.venue}</span>
              </p>
            </div>
            <div>
              <span className="text-slate-400 block">Público &amp; Status Operacional</span>
              <p className="font-semibold text-slate-900 mt-0.5 font-mono tabular-nums">
                {event.guests} convidados · {presentCrewCount}/{assignments.length} equipe presente
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setOsPdfOpen(true)}
              className="min-h-[38px] px-3.5 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <FileText className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
              Exportar OS (PDF)
            </button>
            <a
              href={buildGoogleCalendarUrl(calendarInput)}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[38px] px-3 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-medium inline-flex items-center gap-1.5"
            >
              <CalendarPlus className="w-3.5 h-3.5 text-amber-600" aria-hidden="true" />
              Google Agenda
            </a>
            <button
              type="button"
              onClick={() => {
                downloadIcsFile(calendarInput, event.title);
                showToast('Arquivo .ics baixado', {
                  description: 'Compatível com Apple Calendar, Outlook e Google.',
                  variant: 'success',
                });
              }}
              className="min-h-[38px] px-3 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-medium inline-flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
              Baixar .ics
            </button>
          </div>
        </section>

        {/* Mobile-First Section Tabs */}
        <nav
          role="tablist"
          aria-label="Blocos do Modo Dia do Evento"
          className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1.5 bg-white border border-slate-200 rounded-2xl"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'carga'}
            onClick={() => setActiveTab('carga')}
            className={`min-h-[46px] px-3 py-2 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
              activeTab === 'carga'
                ? 'bg-zinc-950 text-white'
                : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            <ClipboardCheck
              className={`w-4 h-4 shrink-0 ${activeTab === 'carga' ? 'text-amber-400' : 'text-slate-400'}`}
              aria-hidden="true"
            />
            <span>Carga/Descarga</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'cronograma'}
            onClick={() => setActiveTab('cronograma')}
            className={`min-h-[46px] px-3 py-2 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
              activeTab === 'cronograma'
                ? 'bg-zinc-950 text-white'
                : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            <Clock
              className={`w-4 h-4 shrink-0 ${activeTab === 'cronograma' ? 'text-amber-400' : 'text-slate-400'}`}
              aria-hidden="true"
            />
            <span>Cronograma</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'equipe'}
            onClick={() => setActiveTab('equipe')}
            className={`min-h-[46px] px-3 py-2 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
              activeTab === 'equipe'
                ? 'bg-zinc-950 text-white'
                : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            <UserCheck
              className={`w-4 h-4 shrink-0 ${activeTab === 'equipe' ? 'text-amber-400' : 'text-slate-400'}`}
              aria-hidden="true"
            />
            <span>Check-in ({presentCrewCount}/{assignments.length})</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'convidados'}
            onClick={() => setActiveTab('convidados')}
            className={`min-h-[46px] px-3 py-2 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
              activeTab === 'convidados'
                ? 'bg-zinc-950 text-white'
                : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            <Users
              className={`w-4 h-4 shrink-0 ${activeTab === 'convidados' ? 'text-amber-400' : 'text-slate-400'}`}
              aria-hidden="true"
            />
            <span>Convidados ({guestsList.length})</span>
          </button>
        </nav>

        {isLoading ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-sm text-slate-500">
            Carregando Ordem de Serviço...
          </div>
        ) : (
          <>
            {/* BLOCK 1: CHECKLIST DE CARGA / DESCARGA */}
            {activeTab === 'carga' && (
              <section className="space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  <div className="bg-white border border-slate-200 rounded-xl p-4">
                    <span className="text-xs text-slate-500">Itens na Ordem</span>
                    <p className="font-mono tabular-nums text-xl font-semibold text-slate-900 mt-0.5">
                      {totalChecklistCount}
                    </p>
                  </div>
                  <div className="bg-white border border-slate-200 rounded-xl p-4">
                    <span className="text-xs text-slate-500">Saída da Base</span>
                    <p className="font-mono tabular-nums text-xl font-semibold text-amber-700 mt-0.5">
                      {outboundCheckedCount}/{totalChecklistCount}
                    </p>
                  </div>
                  <div className="col-span-2 sm:col-span-1 bg-white border border-slate-200 rounded-xl p-4">
                    <span className="text-xs text-slate-500">Conferência Retorno</span>
                    <p className="font-mono tabular-nums text-xl font-semibold text-emerald-700 mt-0.5">
                      {returnCheckedCount}/{totalChecklistCount}
                    </p>
                  </div>
                </div>

                {/* Acervo Alocado */}
                <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2 bg-slate-50/70">
                    <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                      <Package className="w-4 h-4 text-amber-600" aria-hidden="true" />
                      Acervo &amp; Louças Alocadas ({acervoChecklistItems.length})
                    </h2>
                    <span className="text-[11px] text-slate-500">Salvo offline automaticamente</span>
                  </div>

                  {acervoChecklistItems.length === 0 ? (
                    <div className="p-5 text-xs text-slate-500">
                      Nenhum item de acervo reservado para este evento ainda. Reserve peças no
                      módulo <strong>Acervo &amp; Estoque</strong> para conferência de carga e
                      retorno.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {acervoChecklistItems.map((item) => {
                        const st = record.checklistByItemKey[item.key] || {
                          outboundChecked: false,
                          returnChecked: false,
                        };
                        return (
                          <div
                            key={item.key}
                            className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                          >
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-slate-900">{item.title}</p>
                              <p className="text-xs text-slate-500 font-mono tabular-nums">
                                {item.detail}
                              </p>
                            </div>
                            <div className="grid grid-cols-2 gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => toggleChecklistFlag(item.key, 'outboundChecked')}
                                className={`min-h-[44px] px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                                  st.outboundChecked
                                    ? 'bg-amber-600 border-amber-600 text-white'
                                    : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                                }`}
                              >
                                <Check className="w-3.5 h-3.5" aria-hidden="true" />
                                Saída da Base
                              </button>
                              <button
                                type="button"
                                onClick={() => toggleChecklistFlag(item.key, 'returnChecked')}
                                className={`min-h-[44px] px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                                  st.returnChecked
                                    ? 'bg-emerald-600 border-emerald-600 text-white'
                                    : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                                }`}
                              >
                                <Check className="w-3.5 h-3.5" aria-hidden="true" />
                                Retorno
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Lista de Compras / Insumos do Cardápio */}
                <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-slate-50/70">
                    <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                      <ShoppingBasket className="w-4 h-4 text-amber-600" aria-hidden="true" />
                      Insumos &amp; Lista de Compras ({shoppingChecklistItems.length})
                    </h2>

                    {recipes.length > 0 && (
                      <select
                        aria-label="Selecionar cardápio base para conferência de insumos"
                        value={record.selectedRecipeId || recipes[0]?.id || ''}
                        onChange={(e) =>
                          persistRecord({ ...record, selectedRecipeId: e.target.value })
                        }
                        className="h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-800 focus:outline-none focus:border-amber-600"
                      >
                        {recipes.map((r) => (
                          <option key={r.id} value={r.id}>
                            Cardápio: {r.name}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>

                  {shoppingChecklistItems.length === 0 ? (
                    <div className="p-5 text-xs text-slate-500">
                      Cadastre fichas técnicas no módulo <strong>Operacional &amp; Compras</strong>{' '}
                      para listar automaticamente os insumos deste evento aqui.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {shoppingChecklistItems.map((item) => {
                        const st = record.checklistByItemKey[item.key] || {
                          outboundChecked: false,
                          returnChecked: false,
                        };
                        return (
                          <div
                            key={item.key}
                            className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                          >
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-slate-900">{item.title}</p>
                              <p className="text-xs text-slate-500 font-mono tabular-nums">
                                {item.detail}
                              </p>
                            </div>
                            <div className="grid grid-cols-2 gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => toggleChecklistFlag(item.key, 'outboundChecked')}
                                className={`min-h-[44px] px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                                  st.outboundChecked
                                    ? 'bg-amber-600 border-amber-600 text-white'
                                    : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                                }`}
                              >
                                <Check className="w-3.5 h-3.5" aria-hidden="true" />
                                Saída da Base
                              </button>
                              <button
                                type="button"
                                onClick={() => toggleChecklistFlag(item.key, 'returnChecked')}
                                className={`min-h-[44px] px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                                  st.returnChecked
                                    ? 'bg-emerald-600 border-emerald-600 text-white'
                                    : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                                }`}
                              >
                                <Check className="w-3.5 h-3.5" aria-hidden="true" />
                                Retorno
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </section>
            )}

            {/* BLOCK 2: CRONOGRAMA EDITÁVEL DA FESTA */}
            {activeTab === 'cronograma' && (
              <section className="space-y-4">
                <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                    <div>
                      <h2 className="text-sm sm:text-base font-semibold text-slate-900">
                        Cronograma da Festa (Editável em Tempo Real)
                      </h2>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Toque para concluir cada etapa ou ajuste os horários direto pelo celular.
                      </p>
                    </div>
                    <span className="font-mono tabular-nums text-xs font-semibold text-emerald-700">
                      {record.timeline.filter((t) => t.done).length}/{record.timeline.length}{' '}
                      concluídas
                    </span>
                  </div>

                  <div className="divide-y divide-slate-100">
                    {record.timeline.map((step) => (
                      <div
                        key={step.id}
                        className={`p-4 flex items-center gap-3 transition-colors ${
                          step.done ? 'bg-emerald-50/40' : 'bg-white'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => toggleTimelineDone(step.id)}
                          aria-label={`Marcar etapa ${step.title} como ${
                            step.done ? 'pendente' : 'concluída'
                          }`}
                          className={`min-h-[44px] min-w-[44px] rounded-xl border flex items-center justify-center shrink-0 transition-colors ${
                            step.done
                              ? 'bg-emerald-600 border-emerald-600 text-white'
                              : 'bg-white border-slate-300 text-slate-400 hover:border-amber-500'
                          }`}
                        >
                          <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
                        </button>

                        <input
                          type="time"
                          aria-label={`Horário da etapa ${step.title}`}
                          value={step.time}
                          onChange={(e) => updateTimelineField(step.id, 'time', e.target.value)}
                          className="h-11 w-24 px-2 rounded-lg border border-slate-200 bg-slate-50 font-mono tabular-nums text-xs sm:text-sm font-semibold text-slate-900 shrink-0 focus:outline-none focus:border-amber-600"
                        />

                        <div className="flex-1 min-w-0">
                          <input
                            type="text"
                            aria-label="Título da etapa do cronograma"
                            value={step.title}
                            onChange={(e) => updateTimelineField(step.id, 'title', e.target.value)}
                            className={`w-full h-10 px-2.5 rounded-lg border border-transparent hover:border-slate-200 focus:border-amber-600 focus:bg-white bg-transparent text-sm font-semibold focus:outline-none ${
                              step.done ? 'line-through text-slate-500' : 'text-slate-900'
                            }`}
                          />
                          {step.notes && (
                            <p className="text-xs text-slate-500 px-2.5 truncate">{step.notes}</p>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() => handleRemoveTimelineStep(step.id)}
                          aria-label={`Remover etapa ${step.title}`}
                          className="min-h-[40px] min-w-[40px] rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 flex items-center justify-center shrink-0"
                        >
                          <Trash2 className="w-4 h-4" aria-hidden="true" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Add New Timeline Milestone */}
                <form
                  onSubmit={handleAddTimelineStep}
                  className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5"
                >
                  <input
                    type="time"
                    value={newStepTime}
                    onChange={(e) => setNewStepTime(e.target.value)}
                    aria-label="Horário da nova etapa"
                    className="h-11 sm:w-28 px-3 rounded-xl border border-slate-300 font-mono text-sm text-slate-900"
                  />
                  <input
                    type="text"
                    value={newStepTitle}
                    onChange={(e) => setNewStepTitle(e.target.value)}
                    placeholder="Adicionar nova etapa (ex: Lanche da Madrugada)"
                    className="flex-1 h-11 px-3.5 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:border-amber-600"
                  />
                  <button
                    type="submit"
                    className="min-h-[44px] px-4 rounded-xl bg-zinc-950 hover:bg-zinc-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                  >
                    <Plus className="w-4 h-4 text-amber-400" aria-hidden="true" />
                    Adicionar Etapa
                  </button>
                </form>
              </section>
            )}

            {/* BLOCK 3: CHECK-IN RÁPIDO DA EQUIPE + EXTRA NO EVENTO */}
            {activeTab === 'equipe' && (
              <section className="space-y-4">
                <div className="bg-zinc-950 text-white rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <p className="text-xs font-medium text-amber-400">
                      Operação de Salão · Ação Rápida
                    </p>
                    <h2 className="text-base font-semibold text-white mt-0.5">
                      Cliente pediu Hora Extra ou Convidados Adicionais agora?
                    </h2>
                    <p className="text-xs text-zinc-400 mt-1">
                      Gere o Mini-Termo com assinatura no dedo e QR Code Pix imediato em segundos.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setExtraModalOpen(true)}
                    className="min-h-[46px] px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 text-sm font-semibold inline-flex items-center justify-center gap-2 shrink-0"
                  >
                    <Zap className="w-4 h-4" aria-hidden="true" />
                    Lançar Extra no Evento
                  </button>
                </div>

                <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                    <div>
                      <h2 className="text-sm sm:text-base font-semibold text-slate-900">
                        Check-in Rápido da Equipe Escalada
                      </h2>
                      <p className="text-xs text-slate-500 mt-0.5">
                        1 toque para marcar presença no evento e liberar o fechamento de diárias.
                      </p>
                    </div>
                    <span className="font-mono tabular-nums text-xs font-semibold text-emerald-700">
                      {presentCrewCount}/{assignments.length} presentes
                    </span>
                  </div>

                  {assignments.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-500">
                      Nenhum freelancer escalado para este evento ainda. Escale profissionais no
                      módulo <strong>Equipe &amp; Freelancers</strong> para fazer check-in aqui.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {assignments.map((asg) => {
                        const prof = freelancerMap.get(asg.freelancerId);
                        const isPresent = asg.status === 'PRESENTE';
                        return (
                          <div
                            key={asg.id}
                            className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                          >
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <p className="text-sm font-semibold text-slate-900">
                                  {prof?.name || 'Profissional Freelancer'}
                                </p>
                                <StatusBadge
                                  label={isPresent ? 'Presente' : asg.status}
                                  tone={isPresent ? 'success' : 'neutral'}
                                />
                              </div>
                              <p className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
                                {asg.role} · Chegada {asg.arrivalTime} · Diária{' '}
                                {formatCurrencyBRL(asg.dailyRate)}
                              </p>
                            </div>

                            <button
                              type="button"
                              onClick={() => handleCheckInCrew(asg)}
                              className={`min-h-[46px] px-4 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors shrink-0 ${
                                isPresent
                                  ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                                  : 'bg-zinc-950 hover:bg-zinc-800 text-white'
                              }`}
                            >
                              <UserCheck className="w-4 h-4" aria-hidden="true" />
                              {isPresent ? 'Presença Confirmada' : 'Marcar Presente'}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </section>
            )}

            {/* BLOCK 4: LISTA DE CONVIDADOS (CACHE OFFLINE) */}
            {activeTab === 'convidados' && (
              <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm sm:text-base font-semibold text-slate-900">
                      Lista de Convidados (Cache Offline do Portal)
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Consulte nomes e restrições alimentares mesmo sem internet no local do evento.
                    </p>
                  </div>
                  <div className="relative w-full sm:w-64">
                    <Search
                      className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
                      aria-hidden="true"
                    />
                    <input
                      type="search"
                      value={guestSearch}
                      onChange={(e) => setGuestSearch(e.target.value)}
                      placeholder="Buscar convidado ou restrição..."
                      className="w-full h-10 pl-9 pr-3 rounded-xl border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-amber-600"
                    />
                  </div>
                </div>

                {filteredGuests.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500">
                    {guestsList.length === 0
                      ? 'Nenhum convidado sincronizado pelo Portal do Cliente para este evento ainda.'
                      : 'Nenhum convidado corresponde ao termo pesquisado.'}
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {filteredGuests.map((guest) => (
                      <div
                        key={guest.id}
                        className="p-4 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-sm font-semibold text-slate-900">{guest.name}</p>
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
                            <p className="text-xs text-amber-800 mt-1">
                              Restrição / Obs.: {guest.dietaryNotes}
                            </p>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}
          </>
        )}
      </main>

      <LancarExtraModal
        open={extraModalOpen}
        preselectedEventId={event.id}
        onClose={() => setExtraModalOpen(false)}
      />

      <PdfReportModal
        open={osPdfOpen}
        onClose={() => setOsPdfOpen(false)}
        title={`Ordem de Serviço (Dia D) — ${event.title}`}
        subtitle={`Cozinha & Maître · ${formatDateBR(event.date)} · ${event.guests} convidados`}
        documentCategory="Ordem de Serviço Operacional"
        referencePrefix="OS"
        fileName={`OS-${event.title}-${event.date}`}
        company={activeCompany}
      >
        <EventDayOsPdfTemplate
          event={event}
          clientName={clientName}
          selectedRecipe={recipes.find((r) => r.id === record.selectedRecipeId) || recipes[0]}
          ingredients={ingredients}
          timeline={record.timeline}
          assignments={assignments}
          freelancers={freelancers}
          assetSummary={allocations.map((al) => {
            const asset = assets.find((a) => a.id === al.assetId);
            return {
              name: asset?.name || 'Item de Acervo',
              quantity: al.quantity,
              category: asset?.category || 'Acervo',
            };
          })}
          dietaryNotesList={guestsList
            .filter((g) => Boolean(g.dietaryNotes && g.dietaryNotes.trim()))
            .map((g) => ({ guestName: g.name, note: g.dietaryNotes!.trim() }))}
        />
      </PdfReportModal>
    </div>
  );
}
