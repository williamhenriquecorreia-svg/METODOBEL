import test from 'node:test';
import assert from 'node:assert/strict';
import { BRAND_CONFIG } from '../config/brand';
import { buildGoogleCalendarUrl, generateIcsContent } from './calendarSync';
import {
  calculateProposalMarginGuard,
  computeSectorBenchmark,
} from './intelligenceMetrics';
import { calculateAnticipationSimulation } from '../modules/financeiro/financeCalculations';
import type { FinancialCharge, FinancialExpense } from '../modules/financeiro/types';
import type { IngredientItem, RecipeMenu } from '../modules/operacional/types';
import type { EventItem } from '../types';
import type { CrmLead } from '../modules/comercial/types';

test('BRAND_CONFIG exports centralized platform brand metadata', () => {
  assert.equal(BRAND_CONFIG.name, 'BuffeTech');
  assert.equal(BRAND_CONFIG.shortName, 'BuffeTech');
  assert.equal(BRAND_CONFIG.payName, 'BuffeTech Pay');
  assert.equal(BRAND_CONFIG.supportEmail, 'suporte@buffetech.com.br');
  assert.ok(BRAND_CONFIG.defaultSplitFee.pixFixedFee > 0);
});

test('calendarSync builds valid Google Calendar URL and RFC 5545 ICS content', () => {
  const input = {
    title: 'Casamento Marina & Lucas',
    dateIso: '2026-12-20',
    startTime: '19:00',
    durationHours: 5,
    location: 'Espaço Jardim',
    description: 'Buffet completo para 180 convidados',
  };

  const url = buildGoogleCalendarUrl(input);
  assert.ok(url.startsWith('https://calendar.google.com/calendar/render?'));
  assert.ok(url.includes('action=TEMPLATE'));
  assert.ok(url.includes('20261220T190000'));

  const ics = generateIcsContent(input);
  assert.ok(ics.includes('BEGIN:VCALENDAR'));
  assert.ok(ics.includes('BEGIN:VEVENT'));
  assert.ok(ics.includes('SUMMARY:Casamento Marina & Lucas'));
  assert.ok(ics.includes('LOCATION:Espaço Jardim'));
  assert.ok(ics.includes('END:VCALENDAR'));
});

test('calculateAnticipationSimulation computes gross, fees, spread, and net deposit', () => {
  const charges: FinancialCharge[] = [
    {
      id: 'c1',
      companyId: 'comp-1',
      clientId: 'cli-1',
      clientName: 'Marina',
      description: 'Parcela 2/4',
      method: 'PIX',
      installmentNumber: 2,
      installmentTotal: 4,
      dueDate: '2027-01-06',
      grossAmount: 10000,
      platformFee: 2.9,
      buffetNetAmount: 9997.1,
      status: 'PENDENTE',
      gatewayChargeId: 'GW-1',
      paymentLink: 'https://example.com',
      createdAt: '2026-12-01T00:00:00Z',
    },
  ];

  const sim = calculateAnticipationSimulation(charges, '2026-12-07');
  assert.equal(sim.selectedCount, 1);
  assert.equal(sim.grossTotal, 10000);
  assert.ok(sim.advanceFeeAmount > 0);
  assert.equal(sim.platformSpreadAmount, 85);
  assert.equal(sim.netDepositAmount, Math.round((10000 - sim.totalFeeAmount) * 100) / 100);
  assert.ok(sim.netDepositAmount < sim.grossTotal && sim.netDepositAmount > 9000);
});

test('calculateProposalMarginGuard classifies CRITICA (<20%), ATENCAO (20-30%), and SAUDAVEL (>30%)', () => {
  const ingredients: IngredientItem[] = [
    {
      id: 'ing-1',
      companyId: 'comp-1',
      name: 'Filé Mignon',
      category: 'Carnes',
      unit: 'kg',
      unitPrice: 100,
      updatedAt: '2026-12-01T00:00:00Z',
    },
  ];
  const recipes: RecipeMenu[] = [
    {
      id: 'rec-1',
      companyId: 'comp-1',
      name: 'Jantar Clássico',
      description: 'Base',
      targetMarginPercent: 60,
      items: [{ ingredientId: 'ing-1', quantityPerGuest: 0.8 }], // CMV = R$ 80/pax -> +50% op = R$ 120/pax
      updatedAt: '2026-12-01T00:00:00Z',
    },
  ];

  const critical = calculateProposalMarginGuard({
    perGuestValue: 135, // cost 120 -> margin ~11.1%
    guests: 100,
    totalValue: 13500,
    recipes,
    ingredients,
    historicalEvents: [],
    historicalExpenses: [],
  });
  assert.equal(critical.status, 'CRITICA');
  assert.ok(critical.headline.includes('margem abaixo do seguro'));

  const warning = calculateProposalMarginGuard({
    perGuestValue: 160, // cost 120 -> margin 25%
    guests: 100,
    totalValue: 16000,
    recipes,
    ingredients,
    historicalEvents: [],
    historicalExpenses: [],
  });
  assert.equal(warning.status, 'ATENCAO');

  const healthy = calculateProposalMarginGuard({
    perGuestValue: 260, // cost 120 -> margin ~53.8%
    guests: 100,
    totalValue: 26000,
    recipes,
    ingredients,
    historicalEvents: [],
    historicalExpenses: [],
  });
  assert.equal(healthy.status, 'SAUDAVEL');
});

test('computeSectorBenchmark compares real company KPIs against Top 20% benchmarks', () => {
  const events: EventItem[] = [
    {
      id: 'ev-1',
      companyId: 'comp-1',
      clientId: 'cli-1',
      title: 'Casamento Ana',
      eventType: 'Casamento',
      date: '2026-12-20',
      guests: 100,
      venue: 'Salão Real',
      estimatedValue: 30000,
      status: 'CONFIRMADO',
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    },
  ];
  const expenses: FinancialExpense[] = [
    {
      id: 'exp-1',
      companyId: 'comp-1',
      eventId: 'ev-1',
      type: 'VARIAVEL_EVENTO',
      category: 'INSUMOS',
      description: 'Carnes',
      dueDate: '2026-12-18',
      amount: 15000,
      status: 'PAGO',
      createdAt: '2026-12-01T00:00:00Z',
    },
  ];
  const leads: CrmLead[] = [
    {
      id: 'l1',
      companyId: 'comp-1',
      clientName: 'Ana',
      whatsapp: '11999999999',
      eventType: 'Casamento',
      desiredDate: '2026-12-20',
      guests: 100,
      estimatedValue: 30000,
      temperature: 'QUENTE',
      stage: 'FECHADO_GANHO',
      createdAt: '2026-11-01T00:00:00Z',
      updatedAt: '2026-11-10T00:00:00Z',
    },
    {
      id: 'l2',
      companyId: 'comp-1',
      clientName: 'Bruno',
      whatsapp: '11988888888',
      eventType: 'Corporativo',
      desiredDate: '2027-01-15',
      guests: 80,
      estimatedValue: 20000,
      temperature: 'MORNO',
      stage: 'PROPOSTA_ENVIADA',
      createdAt: '2026-11-05T00:00:00Z',
      updatedAt: '2026-11-12T00:00:00Z',
    },
  ];

  const bench = computeSectorBenchmark({
    events,
    charges: [],
    expenses,
    recipes: [],
    ingredients: [],
    leads,
  });

  assert.equal(bench.metrics.length, 3);
  const marginMetric = bench.metrics.find((m) => m.id === 'margem');
  const convMetric = bench.metrics.find((m) => m.id === 'conversao');
  assert.equal(marginMetric?.companyValue, 50);
  assert.equal(convMetric?.companyValue, 50);
});
