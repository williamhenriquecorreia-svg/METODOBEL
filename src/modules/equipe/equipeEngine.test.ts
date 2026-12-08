import assert from 'node:assert/strict';
import test from 'node:test';
import type { EventItem } from '../../types';
import {
  buildWhatsAppCrewInviteUrl,
  computeConfirmedCrewPayroll,
  summarizeEventCrew,
} from './equipeEngine';
import type { EventCrewAssignment, FreelancerProfile } from './types';

const SAMPLE_EVENT: EventItem = {
  id: 'ev-1',
  companyId: 'comp-1',
  clientId: 'cli-1',
  title: 'Casamento Marina & Lucas',
  eventType: 'Casamento',
  date: '2026-12-14',
  guests: 220,
  venue: 'Espaço Villa Jardins',
  estimatedValue: 48600,
  status: 'CONFIRMADO',
  createdAt: '',
  updatedAt: '',
};

const SAMPLE_FREELANCER: FreelancerProfile = {
  id: 'fr-1',
  companyId: 'comp-1',
  name: 'Rodrigo Alencar',
  role: 'Maitre',
  whatsapp: '(11) 99123-4410',
  dailyRate: 380,
  pixKey: 'rodrigo@pix.com',
  rating: 5,
  createdAt: '',
};

const SAMPLE_ASSIGNMENTS: EventCrewAssignment[] = [
  {
    id: 'a-1',
    companyId: 'comp-1',
    eventId: 'ev-1',
    freelancerId: 'fr-1',
    role: 'Maitre',
    arrivalTime: '15:30',
    dailyRate: 380,
    status: 'CONFIRMADO',
    postedToFinance: false,
    createdAt: '',
  },
  {
    id: 'a-2',
    companyId: 'comp-1',
    eventId: 'ev-1',
    freelancerId: 'fr-2',
    role: 'Garçom',
    arrivalTime: '16:30',
    dailyRate: 220,
    status: 'PRESENTE',
    postedToFinance: false,
    createdAt: '',
  },
  {
    id: 'a-3',
    companyId: 'comp-1',
    eventId: 'ev-1',
    freelancerId: 'fr-3',
    role: 'Garçom',
    arrivalTime: '16:30',
    dailyRate: 220,
    status: 'CONVIDADO',
    postedToFinance: false,
    createdAt: '',
  },
  {
    id: 'a-4',
    companyId: 'comp-1',
    eventId: 'ev-1',
    freelancerId: 'fr-4',
    role: 'Copeiro',
    arrivalTime: '16:00',
    dailyRate: 190,
    status: 'FALTOU',
    postedToFinance: false,
    createdAt: '',
  },
  {
    id: 'a-5',
    companyId: 'comp-1',
    eventId: 'ev-1',
    freelancerId: 'fr-5',
    role: 'Bartender',
    arrivalTime: '17:00',
    dailyRate: 300,
    status: 'PRESENTE',
    postedToFinance: true,
    financeExpenseId: 'exp-99',
    createdAt: '',
  },
];

test('computeConfirmedCrewPayroll selects only unposted CONFIRMADO or PRESENTE crew', () => {
  const eligible = computeConfirmedCrewPayroll(SAMPLE_ASSIGNMENTS);
  assert.equal(eligible.length, 2);
  assert.deepEqual(
    eligible.map((e) => e.id),
    ['a-1', 'a-2']
  );
});

test('summarizeEventCrew calculates payroll totals excluding FALTOU and already posted', () => {
  const summary = summarizeEventCrew(SAMPLE_ASSIGNMENTS);
  assert.equal(summary.totalAssigned, 5);
  assert.equal(summary.confirmedOrPresentCount, 3);
  assert.equal(summary.eligibleForPayrollCount, 2);
  assert.equal(summary.eligiblePayrollAmount, 600);
  assert.equal(summary.alreadyPostedAmount, 300);
  assert.equal(summary.totalEstimatedPayroll, 380 + 220 + 220 + 300);
});

test('buildWhatsAppCrewInviteUrl includes event date, venue, arrival time and daily rate', () => {
  const url = buildWhatsAppCrewInviteUrl({
    companyName: 'Casa Imperial Buffet',
    freelancer: SAMPLE_FREELANCER,
    event: SAMPLE_EVENT,
    assignment: SAMPLE_ASSIGNMENTS[0],
  });
  assert.ok(url.startsWith('https://wa.me/5511991234410?text='));
  const decoded = decodeURIComponent(url.split('?text=')[1]);
  assert.match(decoded, /14\/12\/2026/);
  assert.match(decoded, /15:30/);
  assert.match(decoded, /Espaço Villa Jardins/);
});
