import type { EventItem } from '../../types';
import { formatCurrencyBRL, formatDateBR, onlyDigits } from '../../utils/formatters';
import type { CrewRole, EventCrewAssignment, FreelancerProfile, ShiftStatus } from './types';

export const CREW_ROLES: CrewRole[] = [
  'Garçom',
  'Copeiro',
  'Cozinheiro',
  'Bartender',
  'Recepcionista',
  'Segurança',
  'Maitre',
];

export const SHIFT_STATUS_META: Record<
  ShiftStatus,
  { label: string; tone: 'neutral' | 'gold' | 'success' | 'danger' }
> = {
  CONVIDADO: { label: 'Convidado', tone: 'neutral' },
  CONFIRMADO: { label: 'Confirmado', tone: 'gold' },
  PRESENTE: { label: 'Presente / Check-in', tone: 'success' },
  FALTOU: { label: 'Faltou', tone: 'danger' },
};

export function computeConfirmedCrewPayroll(
  assignments: EventCrewAssignment[]
): EventCrewAssignment[] {
  return assignments.filter(
    (a) => (a.status === 'CONFIRMADO' || a.status === 'PRESENTE') && !a.postedToFinance
  );
}

export function summarizeEventCrew(assignments: EventCrewAssignment[]): {
  totalAssigned: number;
  confirmedOrPresentCount: number;
  eligibleForPayrollCount: number;
  eligiblePayrollAmount: number;
  alreadyPostedAmount: number;
  totalEstimatedPayroll: number;
} {
  let confirmedOrPresentCount = 0;
  let eligibleForPayrollCount = 0;
  let eligiblePayrollAmount = 0;
  let alreadyPostedAmount = 0;
  let totalEstimatedPayroll = 0;

  for (const a of assignments) {
    if (a.status !== 'FALTOU') {
      totalEstimatedPayroll += a.dailyRate;
    }
    if (a.status === 'CONFIRMADO' || a.status === 'PRESENTE') {
      confirmedOrPresentCount += 1;
      if (a.postedToFinance) {
        alreadyPostedAmount += a.dailyRate;
      } else {
        eligibleForPayrollCount += 1;
        eligiblePayrollAmount += a.dailyRate;
      }
    }
  }

  return {
    totalAssigned: assignments.length,
    confirmedOrPresentCount,
    eligibleForPayrollCount,
    eligiblePayrollAmount: Math.round(eligiblePayrollAmount * 100) / 100,
    alreadyPostedAmount: Math.round(alreadyPostedAmount * 100) / 100,
    totalEstimatedPayroll: Math.round(totalEstimatedPayroll * 100) / 100,
  };
}

export function buildWhatsAppCrewInviteUrl(input: {
  companyName: string;
  freelancer: FreelancerProfile;
  event: EventItem;
  assignment: EventCrewAssignment;
}): string {
  const digits = onlyDigits(input.freelancer.whatsapp);
  const phoneWithCountry = digits.startsWith('55') ? digits : `55${digits}`;
  const msg = [
    `Olá, *${input.freelancer.name}*!`,
    `Aqui é da equipe *${input.companyName}*.`,
    ``,
    `Você está escalado(a) para o evento *${input.event.title}*!`,
    `• *Data:* ${formatDateBR(input.event.date)}`,
    `• *Função:* ${input.assignment.role}`,
    `• *Horário de Chegada:* ${input.assignment.arrivalTime}`,
    `• *Local:* ${input.event.venue}`,
    `• *Diária acordada:* ${formatCurrencyBRL(input.assignment.dailyRate)}`,
    ``,
    `Por favor, confirme sua presença respondendo esta mensagem.`,
  ].join('\n');

  return `https://wa.me/${phoneWithCountry}?text=${encodeURIComponent(msg)}`;
}
