import { BRAND_CONFIG } from '../config/brand';
import type { FinancialCharge } from '../modules/financeiro/types';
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
import { formatDateBR } from './formatters';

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

function mapMethodLabel(method: FinancialCharge['method']): ReceivableItem['method'] {
  if (method === 'BOLETO') return 'Boleto';
  if (method === 'CARTAO') return 'Cartão';
  return 'Pix';
}

function mapChargeStatus(status: FinancialCharge['status']): ReceivableItem['status'] {
  if (status === 'PAGO') return 'PAGO';
  if (status === 'VENCIDO') return 'ATRASADO';
  return 'A_VENCER';
}

export function computeDashboardSnapshot(
  company: Company | null,
  mentorshipProgressPercent: number,
  companyEvents: EventItem[] = [],
  companyClients: Client[] = [],
  companyCharges: FinancialCharge[] = []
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

  // Never fabricate growth percentages; real growth requires historical month-over-month comparisons
  const revenueGrowthPercent = 0;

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

  // Compute receivables strictly from real FinancialCharge records (zero fabricated installments)
  const activeCharges = companyCharges
    .filter((ch) => ch.status !== 'CANCELADO')
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));

  const receivables: ReceivableItem[] = activeCharges.slice(0, 5).map((ch) => ({
    id: ch.id,
    description: ch.description,
    dueDate: formatDateBR(ch.dueDate),
    amount: ch.grossAmount,
    method: mapMethodLabel(ch.method),
    status: mapChargeStatus(ch.status),
  }));

  const receivablesTotal = activeCharges
    .filter((ch) => ch.status !== 'PAGO')
    .reduce((sum, ch) => sum + ch.grossAmount, 0);

  const receivablesOverdueCount = activeCharges.filter((ch) => ch.status === 'VENCIDO').length;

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
