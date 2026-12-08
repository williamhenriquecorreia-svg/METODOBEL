import test from 'node:test';
import assert from 'node:assert/strict';
import type { FinancialCharge } from '../financeiro/types';
import {
  buildPortalPublicUrl,
  buildProposalPublicUrl,
  buildWhatsAppProposalUrl,
  calculateDepositAmount,
  calculateProposalLineTotal,
  calculateProposalTotals,
  computeDaysUntilEvent,
  computeFunnelMetrics,
  computePortalFinanceProgress,
  CRM_STAGES,
  summarizePortalGuests,
} from './comercialEngine';
import type { CrmLead, PortalGuest, ProposalLineItem } from './types';

test('exposes all 7 required Kanban CRM stages in exact order', () => {
  assert.deepEqual(
    CRM_STAGES.map((s) => s.label),
    [
      'Novo Lead',
      'Contato / Qualificação',
      'Degustação Agendada',
      'Proposta Enviada',
      'Em Negociação',
      'Fechado (Ganho)',
      'Perdido',
    ]
  );
});

test('computes CRM funnel pipeline, conversion rate, and average ticket accurately', () => {
  const leads: CrmLead[] = [
    {
      id: 'l1',
      companyId: 'c1',
      clientName: 'Lead 1',
      whatsapp: '(11) 99999-1111',
      eventType: 'Casamento',
      desiredDate: '2026-12-20',
      guests: 200,
      estimatedValue: 40000,
      temperature: 'QUENTE',
      stage: 'PROPOSTA_ENVIADA',
      createdAt: '2026-12-01T10:00:00Z',
      updatedAt: '2026-12-01T10:00:00Z',
    },
    {
      id: 'l2',
      companyId: 'c1',
      clientName: 'Lead 2',
      whatsapp: '(11) 99999-2222',
      eventType: 'Corporativo',
      desiredDate: '2026-12-22',
      guests: 100,
      estimatedValue: 20000,
      temperature: 'MORNO',
      stage: 'FECHADO_GANHO',
      createdAt: '2026-12-01T10:00:00Z',
      updatedAt: '2026-12-02T10:00:00Z',
    },
    {
      id: 'l3',
      companyId: 'c1',
      clientName: 'Lead 3',
      whatsapp: '(11) 99999-3333',
      eventType: 'Aniversário',
      desiredDate: '2026-12-28',
      guests: 80,
      estimatedValue: 15000,
      temperature: 'FRIO',
      stage: 'PERDIDO',
      createdAt: '2026-12-01T10:00:00Z',
      updatedAt: '2026-12-02T10:00:00Z',
    },
    {
      id: 'l4',
      companyId: 'c1',
      clientName: 'Lead 4',
      whatsapp: '(11) 99999-4444',
      eventType: 'Casamento',
      desiredDate: '2027-02-10',
      guests: 150,
      estimatedValue: 30000,
      temperature: 'QUENTE',
      stage: 'DEGUSTACAO_AGENDADA',
      createdAt: '2026-12-01T10:00:00Z',
      updatedAt: '2026-12-02T10:00:00Z',
    },
  ];

  const metrics = computeFunnelMetrics(leads);
  assert.equal(metrics.totalLeads, 4);
  assert.equal(metrics.activePipelineValue, 70000);
  assert.equal(metrics.wonValue, 20000);
  assert.equal(metrics.conversionRatePercent, 25);
  assert.equal(metrics.averageTicket, 30000);
});

test('calculates per-guest and fixed proposal items, total, per-guest investment, and deposit amount', () => {
  const items: ProposalLineItem[] = [
    {
      id: 'i1',
      name: 'Cardápio Ouro',
      category: 'CARDAPIO',
      billingMode: 'POR_CONVIDADO',
      unitPrice: 185,
    },
    {
      id: 'i2',
      name: 'Open Bar Clássico',
      category: 'BEBIDAS',
      billingMode: 'POR_CONVIDADO',
      unitPrice: 65,
    },
    {
      id: 'i3',
      name: 'Equipe de Garçons & Maitre',
      category: 'EQUIPE',
      billingMode: 'VALOR_FIXO',
      unitPrice: 4500,
      quantity: 1,
    },
  ];

  assert.equal(calculateProposalLineTotal(items[0], 150), 27750);
  assert.equal(calculateProposalLineTotal(items[2], 150), 4500);

  const totals = calculateProposalTotals(items, 150);
  // 27750 + 9750 + 4500 = 42000 => 42000 / 150 = 280
  assert.equal(totals.totalValue, 42000);
  assert.equal(totals.perGuestValue, 280);
  assert.equal(calculateDepositAmount(totals.totalValue, 30), 12600);
});

test('computes countdown, portal finance progress, and guest breakdown cleanly', () => {
  assert.deepEqual(computeDaysUntilEvent('2026-12-14', '2026-12-07'), {
    daysRemaining: 7,
    label: 'Faltam 7 dias para o seu evento',
  });
  assert.deepEqual(computeDaysUntilEvent('2026-12-07', '2026-12-07'), {
    daysRemaining: 0,
    label: 'É hoje o grande dia do seu evento!',
  });

  const charges: FinancialCharge[] = [
    {
      id: 'c1',
      companyId: 'comp1',
      clientId: 'fc1',
      clientName: 'Ana',
      eventId: 'ev1',
      description: 'Sinal',
      method: 'PIX',
      installmentNumber: 1,
      installmentTotal: 2,
      dueDate: '2026-12-01',
      paidAt: '2026-12-01',
      grossAmount: 15000,
      platformFee: 2.9,
      buffetNetAmount: 14997.1,
      status: 'PAGO',
      gatewayChargeId: 'G1',
      paymentLink: 'https://faturas.metodobel.com.br/c/G1',
      createdAt: '2026-11-01T10:00:00Z',
    },
    {
      id: 'c2',
      companyId: 'comp1',
      clientId: 'fc1',
      clientName: 'Ana',
      eventId: 'ev1',
      description: 'Parcela 2',
      method: 'BOLETO',
      installmentNumber: 2,
      installmentTotal: 2,
      dueDate: '2026-12-15',
      grossAmount: 35000,
      platformFee: 2.9,
      buffetNetAmount: 34997.1,
      status: 'PENDENTE',
      gatewayChargeId: 'G2',
      paymentLink: 'https://faturas.metodobel.com.br/c/G2',
      createdAt: '2026-11-01T10:00:00Z',
    },
  ];

  const progress = computePortalFinanceProgress(charges);
  assert.equal(progress.totalScheduled, 50000);
  assert.equal(progress.paidAmount, 15000);
  assert.equal(progress.remainingAmount, 35000);
  assert.equal(progress.progressPercent, 30);

  const guests: PortalGuest[] = [
    { id: 'g1', name: 'Maria', kind: 'ADULTO', confirmed: true },
    { id: 'g2', name: 'Pedro', kind: 'ADULTO', confirmed: true },
    { id: 'g3', name: 'Sofia', kind: 'CRIANCA', confirmed: false },
  ];
  assert.deepEqual(summarizePortalGuests(guests), {
    total: 3,
    adults: 2,
    children: 1,
    confirmed: 2,
  });
});

test('builds clean public proposal, portal, and WhatsApp URLs', () => {
  const proposalUrl = buildProposalPublicUrl('prop-demo-1', 'https://app.metodobel.com.br/');
  const portalUrl = buildPortalPublicUrl('portal-demo-1', 'https://app.metodobel.com.br/');

  assert.equal(proposalUrl, 'https://app.metodobel.com.br/proposta/prop-demo-1');
  assert.equal(portalUrl, 'https://app.metodobel.com.br/portal-cliente/portal-demo-1');

  const waUrl = buildWhatsAppProposalUrl({
    phone: '(11) 98211-4409',
    clientName: 'Juliana',
    companyName: 'Casa Imperial Buffet',
    proposalTitle: 'Casamento Juliana & Marcos',
    eventDate: '2027-03-20',
    totalValue: 45000,
    proposalUrl,
  });
  assert.ok(waUrl.startsWith('https://wa.me/5511982114409?text='));
  assert.ok(decodeURIComponent(waUrl).includes(proposalUrl));
});
