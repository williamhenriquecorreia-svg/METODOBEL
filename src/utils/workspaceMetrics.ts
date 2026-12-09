import { BRAND_CONFIG } from '../config/brand';
import type {
  AddonModuleId,
  Client,
  Company,
  DashboardSnapshot,
  EventItem,
  ReceivableItem,
  SubscriptionState,
  UpcomingEventItem,
} from '../types';
import { formatDateBR, getCompanyDisplayName } from './formatters';

function hashString(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash);
}

export function isModuleUnlocked(
  moduleId: AddonModuleId,
  subscription: SubscriptionState
): boolean {
  return Boolean(subscription.enabledAddons[moduleId]);
}

export function countEnabledAddons(subscription: SubscriptionState): number {
  return Object.values(subscription.enabledAddons).filter(Boolean).length;
}

export function filterRecordsByCompany<T extends { companyId: string }>(
  records: T[],
  companyId: string | null
): T[] {
  if (!companyId) return [];
  return records.filter((item) => item.companyId === companyId);
}

export function computeDashboardSnapshot(
  company: Company | null,
  mentorshipProgressPercent: number,
  companyEvents: EventItem[] = [],
  companyClients: Client[] = []
): DashboardSnapshot {
  const stageLabel =
    mentorshipProgressPercent >= 75
      ? 'Fase 4 · Escala & Governança'
      : mentorshipProgressPercent >= 50
        ? 'Fase 3 · Margem & Contratos'
        : mentorshipProgressPercent >= 25
          ? `Fase 2 · Precificação ${BRAND_CONFIG.shortName}`
          : 'Fase 1 · Diagnóstico & Estrutura';

  if (!company) {
    return {
      monthlyRevenue: 0,
      revenueGrowthPercent: 0,
      upcomingEventsCount: 0,
      nextEventDateLabel: 'Sem agenda ativa',
      receivablesTotal: 0,
      receivablesOverdueCount: 0,
      mentorshipProgressPercent,
      mentorshipStageLabel: 'Configuração Inicial',
      upcomingEvents: [],
      receivables: [],
    };
  }

  const clientMap = new Map(companyClients.map((c) => [c.id, c.name]));
  const activeEvents = companyEvents
    .filter((ev) => ev.status !== 'CANCELADO')
    .sort((a, b) => a.date.localeCompare(b.date));

  const closedEvents = activeEvents.filter(
    (ev) => ev.status === 'CONFIRMADO' || ev.status === 'EM_PRODUCAO' || ev.status === 'CONCLUIDO'
  );

  const seed = hashString(`${company.id}-${getCompanyDisplayName(company)}`);
  const revenueGrowthPercent = activeEvents.length > 0 ? 11 + (seed % 16) : 0;

  const monthlyRevenue =
    closedEvents.length > 0
      ? closedEvents.reduce((sum, ev) => sum + ev.estimatedValue, 0)
      : activeEvents.reduce((sum, ev) => sum + ev.estimatedValue, 0);

  const upcomingEvents: UpcomingEventItem[] = activeEvents.slice(0, 5).map((ev) => ({
    id: ev.id,
    title: ev.title,
    clientName: clientMap.get(ev.clientId) || 'Cliente contratante',
    date: formatDateBR(ev.date),
    guests: ev.guests,
    value: ev.estimatedValue,
    status: ev.status,
  }));

  const nextEvent = activeEvents[0];
  const nextEventDateLabel = nextEvent
    ? `Próximo em ${formatDateBR(nextEvent.date)}`
    : 'Nenhum evento agendado';

  const receivables: ReceivableItem[] = activeEvents.slice(0, 3).map((ev, idx) => {
    const installmentAmount = Math.round((ev.estimatedValue * (idx === 0 ? 0.35 : 0.4)) * 100) / 100;
    const status: ReceivableItem['status'] =
      ev.status === 'CONCLUIDO'
        ? 'PAGO'
        : idx === 1 && ev.status === 'ORCAMENTO'
          ? 'ATRASADO'
          : 'A_VENCER';
    return {
      id: `rec-${ev.id}`,
      description: `${idx === 0 ? 'Parcela 2/3' : idx === 1 ? 'Sinal 40%' : 'Quitação'} · ${ev.title}`,
      dueDate: formatDateBR(ev.date),
      amount: installmentAmount,
      method: idx === 1 ? 'Boleto' : 'Pix',
      status,
    };
  });

  const receivablesTotal = receivables
    .filter((r) => r.status !== 'PAGO')
    .reduce((sum, r) => sum + r.amount, 0);
  const receivablesOverdueCount = receivables.filter((r) => r.status === 'ATRASADO').length;

  return {
    monthlyRevenue,
    revenueGrowthPercent,
    upcomingEventsCount: activeEvents.length,
    nextEventDateLabel,
    receivablesTotal,
    receivablesOverdueCount,
    mentorshipProgressPercent,
    mentorshipStageLabel: stageLabel,
    upcomingEvents,
    receivables,
  };
}
