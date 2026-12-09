import { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Award,
  Building2,
  CalendarDays,
  CalendarHeart,
  CircleDollarSign,
  ClipboardCheck,
  GraduationCap,
  Lock,
  Plus,
  Store,
  TrendingUp,
  Wallet,
  Zap,
} from 'lucide-react';
import { EmptyState, StatusBadge } from '../../components/ui';
import { BRAND_CONFIG } from '../../config/brand';
import { useAuth } from '../../contexts/AuthContext';
import { useWorkspace } from '../../contexts/WorkspaceContext';
import type { CrmLead } from '../../modules/comercial/types';
import { LancarExtraModal } from '../../modules/financeiro/components/LancarExtraModal';
import type { FinancialCharge, FinancialExpense } from '../../modules/financeiro/types';
import { EventDayModeView } from '../../modules/operacional/components/EventDayModeView';
import type { IngredientItem, RecipeMenu } from '../../modules/operacional/types';
import { comercialService } from '../../services/comercialService';
import { financeService } from '../../services/financeService';
import { operacionalService } from '../../services/operacionalService';
import { ADDON_MODULES } from '../../services/seedData';
import { isAdminRole, type EventItem, type EventStatus } from '../../types';
import {
  formatCurrencyBRL,
  getCompanyDisplayName,
  getCompanyDocument,
  getEventStatusLabel,
  getTaxRegimeLabel,
} from '../../utils/formatters';
import { computeSectorBenchmark } from '../../utils/intelligenceMetrics';
import { computeDashboardSnapshot, countEnabledAddons } from '../../utils/workspaceMetrics';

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

export function DashboardPage() {
  const { user } = useAuth();
  const {
    activeCompany,
    clients,
    events,
    subscription,
    mentorshipProgressPercent,
    navigate,
    hasModuleAccess,
  } = useWorkspace();

  const [extraModalOpen, setExtraModalOpen] = useState(false);
  const [eventDayEvent, setEventDayEvent] = useState<EventItem | null>(null);
  const [benchData, setBenchData] = useState<{
    charges: FinancialCharge[];
    expenses: FinancialExpense[];
    recipes: RecipeMenu[];
    ingredients: IngredientItem[];
    leads: CrmLead[];
  }>({
    charges: [],
    expenses: [],
    recipes: [],
    ingredients: [],
    leads: [],
  });

  useEffect(() => {
    if (!activeCompany?.id) return;
    let active = true;
    Promise.all([
      financeService.getCompanyFinanceData(activeCompany.id),
      operacionalService.getCompanyOperacionalData(activeCompany.id),
      comercialService.getCompanyComercialData(activeCompany.id),
    ])
      .then(([fin, op, com]) => {
        if (!active) return;
        setBenchData({
          charges: fin.charges,
          expenses: fin.expenses,
          recipes: op.recipes,
          ingredients: op.ingredients,
          leads: com.leads,
        });
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [activeCompany?.id]);

  const benchmark = useMemo(
    () =>
      computeSectorBenchmark({
        events,
        charges: benchData.charges,
        expenses: benchData.expenses,
        recipes: benchData.recipes,
        ingredients: benchData.ingredients,
        leads: benchData.leads,
      }),
    [events, benchData]
  );

  const eventById = useMemo(() => new Map(events.map((e) => [e.id, e])), [events]);

  const snapshot = computeDashboardSnapshot(
    activeCompany,
    mentorshipProgressPercent,
    events,
    clients,
    benchData.charges
  );
  const activeAddonsCount = countEnabledAddons(subscription);

  const receivableStatusMeta = {
    PAGO: { label: 'Recebido', className: 'text-emerald-700' },
    A_VENCER: { label: 'A vencer', className: 'text-slate-600' },
    ATRASADO: { label: 'Em atraso', className: 'text-red-600' },
  };

  return (
    <div className="space-y-8">
      {/* Executive Page Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span>
              {activeCompany
                ? getCompanyDisplayName(activeCompany)
                : `Painel ${BRAND_CONFIG.shortName}`}
            </span>
            {activeCompany && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{getCompanyDocument(activeCompany)}</span>
                <span aria-hidden="true">·</span>
                <span>{getTaxRegimeLabel(activeCompany.taxRegime)}</span>
              </>
            )}
          </div>
          <h1 className="text-2xl sm:text-3xl font-semibold text-slate-900 tracking-tight mt-1">
            Visão Geral da Operação
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setExtraModalOpen(true)}
            className="min-h-[42px] px-4 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap"
          >
            <Zap className="w-4 h-4 text-amber-400" aria-hidden="true" />
            Lançar Extra no Evento
          </button>
          <button
            type="button"
            onClick={() => navigate('clientes-eventos')}
            className="min-h-[42px] px-4 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs sm:text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap"
          >
            <Plus className="w-4 h-4 text-slate-500" aria-hidden="true" />
            Novo Evento
          </button>
          <button
            type="button"
            onClick={() => navigate('loja-modulos')}
            className="min-h-[42px] px-4 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap"
          >
            <Store className="w-4 h-4" aria-hidden="true" />
            Loja de Módulos ({activeAddonsCount}/{ADDON_MODULES.length})
          </button>
        </div>
      </div>

      {/* 4 Strategic KPI Cards */}
      <section aria-label="Indicadores estratégicos" className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* KPI 1: Faturamento */}
        <div className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">Faturamento Previsto</span>
            <CircleDollarSign className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
          </div>
          <div className="mt-3">
            <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900">
              {formatCurrencyBRL(snapshot.monthlyRevenue)}
            </p>
            <p className="text-xs text-emerald-700 font-medium mt-1.5 flex items-center gap-1">
              {snapshot.revenueGrowthPercent > 0 ? (
                <>
                  <TrendingUp className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="font-mono tabular-nums">+{snapshot.revenueGrowthPercent}%</span>
                  <span className="text-slate-500 font-normal">vs. mês anterior</span>
                </>
              ) : (
                <span className="text-slate-500 font-normal">Cadastre eventos para projetar</span>
              )}
            </p>
          </div>
        </div>

        {/* KPI 2: Próximos Eventos */}
        <div className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">Próximos Eventos</span>
            <CalendarDays className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />
          </div>
          <div className="mt-3">
            <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900">
              {snapshot.upcomingEventsCount}{' '}
              {snapshot.upcomingEventsCount === 1 ? 'evento' : 'eventos'}
            </p>
            <p className="text-xs text-slate-500 mt-1.5">
              {snapshot.nextEventDateLabel} · {clients.length}{' '}
              {clients.length === 1 ? 'cliente' : 'clientes'}
            </p>
          </div>
        </div>

        {/* KPI 3: Cobranças a Receber */}
        <div className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">Cobranças a Receber</span>
            <Wallet className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />
          </div>
          <div className="mt-3">
            <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900">
              {formatCurrencyBRL(snapshot.receivablesTotal)}
            </p>
            <p className="text-xs mt-1.5">
              {snapshot.receivablesOverdueCount > 0 ? (
                <span className="text-red-600 font-medium">
                  {snapshot.receivablesOverdueCount}{' '}
                  {snapshot.receivablesOverdueCount === 1
                    ? 'cobrança em atraso'
                    : 'cobranças em atraso'}
                </span>
              ) : snapshot.receivablesTotal > 0 ? (
                <span className="text-emerald-700 font-medium">100% em dia no período</span>
              ) : (
                <span className="text-slate-500 font-normal">Nenhuma cobrança em aberto</span>
              )}
            </p>
          </div>
        </div>

        {/* KPI 4: Progresso na Mentoria */}
        <div className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">Progresso na Mentoria</span>
            <GraduationCap className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />
          </div>
          <div className="mt-3">
            <div className="flex items-baseline justify-between gap-2">
              <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900">
                {snapshot.mentorshipProgressPercent}%
              </p>
              <button
                type="button"
                onClick={() => navigate('mentoria')}
                className="text-xs font-medium text-amber-700 hover:text-amber-800 whitespace-nowrap"
              >
                Abrir trilha
              </button>
            </div>
            <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden mt-2">
              <div
                className="h-full bg-amber-500 rounded-full transition-all duration-300"
                style={{ width: `${snapshot.mentorshipProgressPercent}%` }}
              />
            </div>
            <p className="text-xs text-slate-500 mt-1.5 truncate">{snapshot.mentorshipStageLabel}</p>
          </div>
        </div>
      </section>

      {/* Main Content Split: Upcoming Events + Receivables & Quick Shortcuts */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Upcoming Events Table */}
        <section className="xl:col-span-8 bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="px-6 py-5 border-b border-slate-200 flex items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Agenda de Próximos Eventos</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Eventos vinculados a{' '}
                {activeCompany ? getCompanyDisplayName(activeCompany) : 'sua empresa'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate('clientes-eventos')}
              className="text-xs font-semibold text-amber-700 hover:text-amber-800 inline-flex items-center gap-1 whitespace-nowrap"
            >
              Gerenciar Clientes & Eventos
              <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          {snapshot.upcomingEvents.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={<CalendarHeart className="w-6 h-6" aria-hidden="true" />}
                title="Nenhum evento cadastrado nesta empresa ainda"
                description="Registre seu primeiro cliente contratante e evento para acompanhar o faturamento previsto e a agenda operacional aqui."
                actionLabel="Cadastrar em Clientes & Eventos"
                onAction={() => navigate('clientes-eventos')}
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                    <th className="py-3 px-6">Evento / Contratante</th>
                    <th className="py-3 px-4">Data</th>
                    <th className="py-3 px-4 text-right">Convidados</th>
                    <th className="py-3 px-4 text-right">Valor Contrato</th>
                    <th className="py-3 px-6 text-right">Situação</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {snapshot.upcomingEvents.map((ev) => {
                    const fullEvent = eventById.get(ev.id);
                    const canOpenDayMode =
                      fullEvent &&
                      (fullEvent.status === 'CONFIRMADO' || fullEvent.status === 'EM_PRODUCAO');
                    return (
                      <tr key={ev.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-3.5 px-6">
                          <p className="font-medium text-slate-900">{ev.title}</p>
                          <p className="text-xs text-slate-500 mt-0.5">{ev.clientName}</p>
                        </td>
                        <td className="py-3.5 px-4 font-mono tabular-nums text-xs text-slate-600 whitespace-nowrap">
                          {ev.date}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono tabular-nums text-xs text-slate-700 whitespace-nowrap">
                          {ev.guests} pax
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono tabular-nums text-sm font-semibold text-slate-900 whitespace-nowrap">
                          {formatCurrencyBRL(ev.value)}
                        </td>
                        <td className="py-3.5 px-6 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            <StatusBadge
                              label={getEventStatusLabel(ev.status)}
                              tone={getEventTone(ev.status)}
                            />
                            {canOpenDayMode && (
                              <button
                                type="button"
                                onClick={() => setEventDayEvent(fullEvent)}
                                title="Abrir Modo Dia do Evento"
                                className="min-h-[30px] px-2.5 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-white text-[11px] font-semibold inline-flex items-center gap-1"
                              >
                                <ClipboardCheck
                                  className="w-3 h-3 text-amber-400"
                                  aria-hidden="true"
                                />
                                Dia D
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Right Column: Receivables + Quick Actions */}
        <div className="xl:col-span-4 space-y-6">
          {/* Receivables List */}
          <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900">Próximos Recebimentos</h2>
              <button
                type="button"
                onClick={() => navigate('financeiro')}
                className="text-xs font-medium text-amber-700 hover:text-amber-800 whitespace-nowrap"
              >
                Abrir Financeiro
              </button>
            </div>

            {snapshot.receivables.length === 0 ? (
              <div className="px-5 py-6 text-center">
                <p className="text-xs text-slate-500">
                  As parcelas previstas aparecerão aqui assim que houver eventos cadastrados.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {snapshot.receivables.map((rec) => {
                  const st = receivableStatusMeta[rec.status];
                  return (
                    <div key={rec.id} className="px-5 py-3.5 flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-slate-900 truncate">
                          {rec.description}
                        </p>
                        <p className="text-[11px] text-slate-500 mt-1 font-mono tabular-nums">
                          Venc. {rec.dueDate} · {rec.method}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-xs font-mono tabular-nums font-semibold text-slate-900">
                          {formatCurrencyBRL(rec.amount)}
                        </p>
                        <p className={`text-[11px] font-medium mt-0.5 ${st.className}`}>
                          {st.label}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Quick Shortcuts */}
          <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">Atalhos Rápidos</h2>
              <span className="text-xs text-slate-400">Acesso direto</span>
            </div>

            <div className="space-y-2">
              <button
                type="button"
                onClick={() => navigate('clientes-eventos')}
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-200 hover:border-amber-400 hover:bg-amber-50/40 text-left flex items-center justify-between gap-3 transition-colors"
              >
                <span className="flex items-center gap-3 min-w-0">
                  <CalendarHeart className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />
                  <span className="text-xs font-medium text-slate-800 truncate">
                    Cadastrar Clientes & Eventos
                  </span>
                </span>
                <ArrowUpRight className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={() => navigate('mentoria')}
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-200 hover:border-amber-400 hover:bg-amber-50/40 text-left flex items-center justify-between gap-3 transition-colors"
              >
                <span className="flex items-center gap-3 min-w-0">
                  <GraduationCap className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />
                  <span className="text-xs font-medium text-slate-800 truncate">
                    Atualizar Plano de Ação da Mentoria
                  </span>
                </span>
                <ArrowUpRight className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={() => navigate('empresas')}
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-200 hover:border-amber-400 hover:bg-amber-50/40 text-left flex items-center justify-between gap-3 transition-colors"
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Building2 className="w-4 h-4 text-slate-600 shrink-0" aria-hidden="true" />
                  <span className="text-xs font-medium text-slate-800 truncate">
                    Gerenciar Empresas PF e CNPJs
                  </span>
                </span>
                <ArrowUpRight className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={() => navigate('juridico')}
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-200 hover:border-amber-400 hover:bg-amber-50/40 text-left flex items-center justify-between gap-3 transition-colors"
              >
                <span className="flex items-center gap-3 min-w-0">
                  {hasModuleAccess('juridico') ? (
                    <ArrowUpRight className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
                  ) : (
                    <Lock className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                  )}
                  <span className="text-xs font-medium text-slate-800 truncate">
                    {hasModuleAccess('juridico')
                      ? 'Abrir Jurídico & Contratos'
                      : 'Conhecer Jurídico & Contratos'}
                  </span>
                </span>
                <ArrowUpRight className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
              </button>

              {isAdminRole(user?.role, user?.email) && (
                <button
                  type="button"
                  onClick={() => navigate('torre-mentor')}
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-zinc-950 text-white hover:bg-zinc-900 text-left flex items-center justify-between gap-3 transition-colors"
                >
                  <span className="text-xs font-medium text-amber-400 truncate">
                    Abrir Torre do Mentor (Super Admin)
                  </span>
                  <ArrowUpRight className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
                </button>
              )}
            </div>
          </section>
        </div>
      </div>

      {/* Benchmark Anônimo do Setor */}
      <section
        aria-label="Benchmark Anônimo do Setor"
        data-testid="sector-benchmark-card"
        className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100">
          <div className="flex items-start gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-zinc-950 text-amber-400 flex items-center justify-center shrink-0">
              <Award className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-semibold text-slate-900">
                Benchmark Anônimo do Setor
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">{benchmark.overallHeadline}</p>
            </div>
          </div>
          <span className="text-[11px] font-medium text-slate-500 whitespace-nowrap">
            Referência: Top 20% da plataforma {BRAND_CONFIG.shortName}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {benchmark.metrics.map((m) => (
            <div
              key={m.id}
              className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-700">{m.label}</span>
                <span
                  className={`text-[11px] font-semibold ${
                    m.tone === 'success'
                      ? 'text-emerald-700'
                      : m.tone === 'warning'
                        ? 'text-amber-700'
                        : 'text-red-600'
                  }`}
                >
                  {m.statusLabel}
                </span>
              </div>

              <div className="flex items-baseline justify-between gap-2">
                <p className="font-mono tabular-nums text-xl font-semibold text-slate-900">
                  {m.companyValue.toFixed(1).replace('.', ',')}%
                </p>
                <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                  Top 20%: {m.lowerIsBetter ? '≤ ' : '≥ '}
                  {m.top20Value.toFixed(1).replace('.', ',')}%
                </p>
              </div>

              <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    m.tone === 'success'
                      ? 'bg-emerald-600'
                      : m.tone === 'warning'
                        ? 'bg-amber-500'
                        : 'bg-red-500'
                  }`}
                  style={{ width: `${Math.max(6, m.positionPercent)}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      </section>

      <LancarExtraModal
        open={extraModalOpen}
        onClose={() => setExtraModalOpen(false)}
      />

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
