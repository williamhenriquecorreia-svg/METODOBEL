import { onlyDigits, formatCurrencyBRL, formatDateBR } from '../../utils/formatters';
import type { FinancialCharge } from '../financeiro/types';
import type {
  CrmLead,
  FunnelMetricsSummary,
  LeadStage,
  LeadTemperature,
  PortalGuest,
  ProposalItemCategory,
  ProposalLineItem,
} from './types';

export interface CrmStageDefinition {
  id: LeadStage;
  label: string;
  shortLabel: string;
  tone: 'neutral' | 'info' | 'warning' | 'success' | 'danger';
}

export const CRM_STAGES: CrmStageDefinition[] = [
  { id: 'NOVO_LEAD', label: 'Novo Lead', shortLabel: 'Novo Lead', tone: 'neutral' },
  {
    id: 'CONTATO_QUALIFICACAO',
    label: 'Contato / Qualificação',
    shortLabel: 'Qualificação',
    tone: 'info',
  },
  {
    id: 'DEGUSTACAO_AGENDADA',
    label: 'Degustação Agendada',
    shortLabel: 'Degustação',
    tone: 'warning',
  },
  {
    id: 'PROPOSTA_ENVIADA',
    label: 'Proposta Enviada',
    shortLabel: 'Proposta',
    tone: 'info',
  },
  {
    id: 'EM_NEGOCIACAO',
    label: 'Em Negociação',
    shortLabel: 'Negociação',
    tone: 'warning',
  },
  {
    id: 'FECHADO_GANHO',
    label: 'Fechado (Ganho)',
    shortLabel: 'Fechado',
    tone: 'success',
  },
  { id: 'PERDIDO', label: 'Perdido', shortLabel: 'Perdido', tone: 'danger' },
];

export const TEMPERATURE_META: Record<
  LeadTemperature,
  { label: string; tone: 'danger' | 'warning' | 'neutral' }
> = {
  QUENTE: { label: 'Quente', tone: 'danger' },
  MORNO: { label: 'Morno', tone: 'warning' },
  FRIO: { label: 'Frio', tone: 'neutral' },
};

export const PROPOSAL_CATEGORY_LABELS: Record<ProposalItemCategory, string> = {
  CARDAPIO: 'Cardápio & Gastronomia',
  BEBIDAS: 'Bebidas & Bar',
  EQUIPE: 'Equipe & Serviço',
  DECORACAO: 'Decoração & Estrutura',
  OUTRO: 'Adicionais & Experiência',
};

function roundCurrency(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function getStageDefinition(stage: LeadStage): CrmStageDefinition {
  return CRM_STAGES.find((s) => s.id === stage) || CRM_STAGES[0];
}

export function computeFunnelMetrics(leads: CrmLead[]): FunnelMetricsSummary {
  if (leads.length === 0) {
    return {
      totalLeads: 0,
      activePipelineValue: 0,
      wonValue: 0,
      conversionRatePercent: 0,
      averageTicket: 0,
    };
  }

  const nonLost = leads.filter((l) => l.stage !== 'PERDIDO');
  const activeOpen = leads.filter(
    (l) => l.stage !== 'PERDIDO' && l.stage !== 'FECHADO_GANHO'
  );
  const won = leads.filter((l) => l.stage === 'FECHADO_GANHO');

  const activePipelineValue = roundCurrency(
    activeOpen.reduce((sum, l) => sum + l.estimatedValue, 0)
  );
  const wonValue = roundCurrency(won.reduce((sum, l) => sum + l.estimatedValue, 0));
  const totalNonLostValue = roundCurrency(
    nonLost.reduce((sum, l) => sum + l.estimatedValue, 0)
  );

  const conversionRatePercent =
    leads.length > 0 ? roundCurrency((won.length / leads.length) * 100) : 0;

  const averageTicket =
    nonLost.length > 0 ? roundCurrency(totalNonLostValue / nonLost.length) : 0;

  return {
    totalLeads: leads.length,
    activePipelineValue,
    wonValue,
    conversionRatePercent,
    averageTicket,
  };
}

export function calculateProposalLineTotal(
  item: Pick<ProposalLineItem, 'billingMode' | 'unitPrice' | 'quantity'>,
  guests: number
): number {
  const safeGuests = Math.max(1, Math.round(guests));
  const qty = item.billingMode === 'POR_CONVIDADO' ? safeGuests : Math.max(1, item.quantity || 1);
  return roundCurrency(Math.max(0, item.unitPrice) * qty);
}

export function calculateProposalTotals(
  items: Pick<ProposalLineItem, 'billingMode' | 'unitPrice' | 'quantity'>[],
  guests: number
): { totalValue: number; perGuestValue: number } {
  const safeGuests = Math.max(1, Math.round(guests));
  const totalValue = roundCurrency(
    items.reduce((sum, item) => sum + calculateProposalLineTotal(item, safeGuests), 0)
  );
  const perGuestValue = roundCurrency(totalValue / safeGuests);
  return { totalValue, perGuestValue };
}

export function calculateDepositAmount(totalValue: number, depositPercent: number): number {
  const clampedPercent = Math.min(100, Math.max(1, depositPercent));
  return roundCurrency(totalValue * (clampedPercent / 100));
}

export function computeDaysUntilEvent(
  eventDateIso: string,
  referenceDateIso: string
): { daysRemaining: number; label: string } {
  const eventMs = Date.parse(`${eventDateIso}T00:00:00Z`);
  const refMs = Date.parse(`${referenceDateIso}T00:00:00Z`);
  if (Number.isNaN(eventMs) || Number.isNaN(refMs)) {
    return { daysRemaining: 0, label: 'Data a confirmar' };
  }
  const daysRemaining = Math.round((eventMs - refMs) / 86_400_000);
  if (daysRemaining > 1) {
    return { daysRemaining, label: `Faltam ${daysRemaining} dias para o seu evento` };
  }
  if (daysRemaining === 1) {
    return { daysRemaining, label: 'Falta 1 dia para o seu evento' };
  }
  if (daysRemaining === 0) {
    return { daysRemaining: 0, label: 'É hoje o grande dia do seu evento!' };
  }
  const pastDays = Math.abs(daysRemaining);
  return {
    daysRemaining,
    label: `Evento realizado há ${pastDays} ${pastDays === 1 ? 'dia' : 'dias'}`,
  };
}

export function computePortalFinanceProgress(charges: FinancialCharge[]): {
  totalScheduled: number;
  paidAmount: number;
  remainingAmount: number;
  progressPercent: number;
} {
  const active = charges.filter((c) => c.status !== 'CANCELADO');
  const totalScheduled = roundCurrency(
    active.reduce((sum, c) => sum + c.grossAmount, 0)
  );
  const paidAmount = roundCurrency(
    active.filter((c) => c.status === 'PAGO').reduce((sum, c) => sum + c.grossAmount, 0)
  );
  const remainingAmount = roundCurrency(Math.max(0, totalScheduled - paidAmount));
  const progressPercent =
    totalScheduled > 0 ? Math.min(100, Math.round((paidAmount / totalScheduled) * 100)) : 0;

  return {
    totalScheduled,
    paidAmount,
    remainingAmount,
    progressPercent,
  };
}

export function summarizePortalGuests(guestsList: PortalGuest[]): {
  total: number;
  adults: number;
  children: number;
  confirmed: number;
} {
  const adults = guestsList.filter((g) => g.kind === 'ADULTO').length;
  const children = guestsList.filter((g) => g.kind === 'CRIANCA').length;
  const confirmed = guestsList.filter((g) => g.confirmed).length;
  return {
    total: guestsList.length,
    adults,
    children,
    confirmed,
  };
}

export function buildProposalPublicUrl(token: string, origin?: string): string {
  const safeOrigin =
    origin ||
    (typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://app.metodobel.com.br');
  return `${safeOrigin.replace(/\/$/, '')}/proposta/${encodeURIComponent(token)}`;
}

export function buildPortalPublicUrl(token: string, origin?: string): string {
  const safeOrigin =
    origin ||
    (typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://app.metodobel.com.br');
  return `${safeOrigin.replace(/\/$/, '')}/portal-cliente/${encodeURIComponent(token)}`;
}

function buildWaBase(phone?: string): string {
  const digits = onlyDigits(phone || '');
  if (!digits) return 'https://wa.me/';
  const normalized = digits.startsWith('55') ? digits : `55${digits}`;
  return `https://wa.me/${normalized}`;
}

export function buildWhatsAppLeadUrl(input: {
  phone?: string;
  clientName: string;
  companyName: string;
  eventType: string;
  desiredDate: string;
}): string {
  const message = [
    `Olá, ${input.clientName}!`,
    `Aqui é da equipe *${input.companyName}*.`,
    `Recebemos seu interesse para o evento (*${input.eventType}* previsto para ${formatDateBR(input.desiredDate)}) e gostaríamos de conversar sobre os detalhes do cardápio e disponibilidade!`,
  ].join('\n');
  return `${buildWaBase(input.phone)}?text=${encodeURIComponent(message)}`;
}

export function buildWhatsAppProposalUrl(input: {
  phone?: string;
  clientName: string;
  companyName: string;
  proposalTitle: string;
  eventDate: string;
  totalValue: number;
  proposalUrl: string;
}): string {
  const message = [
    `Olá, ${input.clientName}!`,
    `Preparamos sua proposta personalizada na *${input.companyName}*:`,
    ``,
    `• Proposta: *${input.proposalTitle}*`,
    `• Data do Evento: ${formatDateBR(input.eventDate)}`,
    `• Investimento Total: ${formatCurrencyBRL(input.totalValue)}`,
    ``,
    `Acesse o orçamento interativo completo pelo link abaixo e aprove com 1 clique:`,
    input.proposalUrl,
  ].join('\n');
  return `${buildWaBase(input.phone)}?text=${encodeURIComponent(message)}`;
}
