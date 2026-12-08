import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildInstallmentPlan,
  buildWhatsAppChargeUrl,
  calculateSplit,
  computeDreReport,
  computeEventProfitability,
  computeFinancialKpis,
  computeOverduePenalty,
  DEFAULT_PLATFORM_FEE_RULE,
  formatDreCsv,
} from './financeCalculations.ts';
import type { EventItem } from '../../types/index.ts';
import type { FinancialCharge, FinancialExpense } from './types.ts';

test('calculates transparent Split B.E.L fees for Pix, Boleto, and Card', () => {
  const pix = calculateSplit(1000, 'PIX', DEFAULT_PLATFORM_FEE_RULE);
  assert.equal(pix.grossAmount, 1000);
  assert.equal(pix.platformFee, 2.9);
  assert.equal(pix.buffetNetAmount, 997.1);

  const boleto = calculateSplit(2500, 'BOLETO', DEFAULT_PLATFORM_FEE_RULE);
  assert.equal(boleto.platformFee, 2.9);
  assert.equal(boleto.buffetNetAmount, 2497.1);

  const card = calculateSplit(10000, 'CARTAO', DEFAULT_PLATFORM_FEE_RULE);
  assert.equal(card.platformFee, 150);
  assert.equal(card.buffetNetAmount, 9850);
});

test('builds installment plan with 30% deposit + 5x monthly with exact cent reconciliation', () => {
  const plan = buildInstallmentPlan({
    totalAmount: 10000,
    method: 'PIX',
    firstDueDate: '2026-12-10',
    isInstallment: true,
    depositPercent: 30,
    remainingInstallments: 5,
  });

  assert.equal(plan.length, 6);
  assert.equal(plan[0].grossAmount, 3000);
  assert.equal(plan[0].dueDate, '2026-12-10');
  assert.equal(plan[1].dueDate, '2027-01-10');
  assert.equal(plan[5].dueDate, '2027-05-10');

  const totalSum = plan.reduce((acc, item) => acc + item.grossAmount, 0);
  assert.equal(Math.round(totalSum * 100) / 100, 10000);
});

test('computes overdue penalty with 2% fine and 1% monthly pro-rata interest', () => {
  const penalty = computeOverduePenalty(1000, '2026-11-01', '2026-12-01', {
    lateFinePercent: 2,
    monthlyInterestPercent: 1,
  });
  assert.equal(penalty.daysOverdue, 30);
  assert.equal(penalty.fineAmount, 20);
  assert.equal(penalty.interestAmount, 10);
  assert.equal(penalty.updatedTotal, 1030);
});

test('computes Event Profitability health thresholds (<20% CRITICA, >=35% SAUDAVEL)', () => {
  const events: EventItem[] = [
    {
      id: 'ev-healthy',
      companyId: 'c1',
      clientId: 'cl1',
      title: 'Casamento Premium',
      eventType: 'Casamento',
      date: '2026-12-14',
      guests: 200,
      venue: 'Salão A',
      estimatedValue: 50000,
      status: 'CONFIRMADO',
      createdAt: '',
      updatedAt: '',
    },
    {
      id: 'ev-critical',
      companyId: 'c1',
      clientId: 'cl2',
      title: 'Evento Baixa Margem',
      eventType: 'Corporativo',
      date: '2026-12-18',
      guests: 100,
      venue: 'Salão B',
      estimatedValue: 10000,
      status: 'EM_PRODUCAO',
      createdAt: '',
      updatedAt: '',
    },
  ];

  const charges: FinancialCharge[] = [
    {
      id: 'ch1',
      companyId: 'c1',
      clientId: 'cl1',
      clientName: 'Cliente 1',
      eventId: 'ev-healthy',
      description: 'Parcela Única',
      method: 'PIX',
      installmentNumber: 1,
      installmentTotal: 1,
      dueDate: '2026-12-10',
      paidAt: '2026-12-05',
      grossAmount: 50000,
      platformFee: 2.9,
      buffetNetAmount: 49997.1,
      status: 'PAGO',
      gatewayChargeId: 'gw1',
      paymentLink: 'https://pay.metodobel.com.br/gw1',
      createdAt: '',
    },
  ];

  const expenses: FinancialExpense[] = [
    {
      id: 'ex1',
      companyId: 'c1',
      eventId: 'ev-healthy',
      type: 'VARIAVEL_EVENTO',
      category: 'INSUMOS',
      description: 'Insumos',
      dueDate: '2026-12-12',
      amount: 20000,
      status: 'PAGO',
      createdAt: '',
    },
    {
      id: 'ex2',
      companyId: 'c1',
      eventId: 'ev-critical',
      type: 'VARIAVEL_EVENTO',
      category: 'INSUMOS',
      description: 'Insumos altos',
      dueDate: '2026-12-15',
      amount: 8500,
      status: 'PENDENTE',
      createdAt: '',
    },
  ];

  const rows = computeEventProfitability(events, charges, expenses);
  assert.equal(rows[0].health, 'SAUDAVEL');
  assert.ok(rows[0].marginPercent > 35);
  assert.equal(rows[1].health, 'CRITICA');
  assert.equal(rows[1].marginPercent, 15);
});

test('computes DRE Gerencial and sanitizes CSV export against formula injection', () => {
  const charges: FinancialCharge[] = [
    {
      id: 'ch1',
      companyId: 'c1',
      clientId: 'cl1',
      clientName: 'Cliente',
      description: 'Sinal',
      method: 'CARTAO',
      installmentNumber: 1,
      installmentTotal: 1,
      dueDate: '2026-12-10',
      paidAt: '2026-12-02',
      grossAmount: 40000,
      platformFee: 600,
      buffetNetAmount: 39400,
      status: 'PAGO',
      gatewayChargeId: 'gw1',
      paymentLink: 'https://pay.metodobel.com.br/gw1',
      createdAt: '',
    },
  ];

  const expenses: FinancialExpense[] = [
    {
      id: 'e1',
      companyId: 'c1',
      type: 'VARIAVEL_EVENTO',
      category: 'IMPOSTOS',
      description: 'DAS Simples',
      dueDate: '2026-12-20',
      amount: 2400,
      status: 'PENDENTE',
      createdAt: '',
    },
    {
      id: 'e2',
      companyId: 'c1',
      type: 'VARIAVEL_EVENTO',
      category: 'INSUMOS',
      description: 'Carnes e insumos',
      dueDate: '2026-12-12',
      amount: 12000,
      status: 'PAGO',
      paidAt: '2026-12-10',
      createdAt: '',
    },
    {
      id: 'e3',
      companyId: 'c1',
      type: 'FIXA_EMPRESA',
      category: 'FIXA_ALUGUEL',
      description: 'Aluguel cozinha',
      dueDate: '2026-12-05',
      amount: 5000,
      status: 'PAGO',
      paidAt: '2026-12-05',
      createdAt: '',
    },
  ];

  const dre = computeDreReport(charges, expenses, '2026-12');
  assert.equal(dre.grossRevenue, 40000);
  assert.equal(dre.taxesAndPlatformFees, 3000);
  assert.equal(dre.netRevenue, 37000);
  assert.equal(dre.directEventCosts, 12000);
  assert.equal(dre.contributionMargin, 25000);
  assert.equal(dre.fixedExpenses, 5000);
  assert.equal(dre.operatingProfit, 20000);
  assert.equal(dre.operatingMarginPercent, 50);

  const kpis = computeFinancialKpis(charges, expenses, '2026-12-01', '2026-12-31');
  assert.equal(kpis.receivedRevenue, 40000);
  assert.equal(kpis.accountsPayable, 2400);

  const csv = formatDreCsv(dre, '=CMD() Buffet');
  assert.ok(csv.includes("'=CMD() Buffet"));
  assert.ok(csv.includes('Lucro Operacional'));
});

test('builds safe WhatsApp wa.me charge URL with encoded message', () => {
  const url = buildWhatsAppChargeUrl(
    {
      clientName: 'Marina Vasconcelos',
      clientWhatsapp: '(11) 98211-4409',
      description: 'Sinal Casamento',
      grossAmount: 14580,
      dueDate: '2026-12-10',
      paymentLink: 'https://pay.metodobel.com.br/inv/123',
      method: 'PIX',
    },
    'Casa Imperial Buffet'
  );
  assert.ok(url.startsWith('https://wa.me/5511982114409?text='));
  assert.ok(url.includes(encodeURIComponent('10/12/2026')));
});
