import test from 'node:test';
import assert from 'node:assert/strict';
import type { Client, Company, EventItem } from '../../types';
import type { FinancialCharge } from '../financeiro/types';
import {
  buildAddendumBody,
  buildContractVariablesMap,
  buildSignaturePublicUrl,
  buildWhatsAppSignatureUrl,
  CONTRACT_VARIABLES,
  formatPaymentSummary,
  generateSha256Hex,
  interpolateContractTemplate,
} from './contractEngine';

const sampleCompany: Company = {
  id: 'comp-1',
  ownerUserId: 'user-1',
  type: 'PJ',
  legalName: 'Casa Imperial Eventos e Gastronomia Ltda',
  tradeName: 'Casa Imperial Buffet',
  cnpj: '11.222.333/0001-81',
  taxRegime: 'SIMPLES_NACIONAL',
  whatsapp: '(11) 98765-4321',
  cityState: 'São Paulo/SP',
  pixKey: 'financeiro@casaimperial.com.br',
  active: true,
  createdAt: '2026-08-01T10:00:00Z',
  updatedAt: '2026-11-01T10:00:00Z',
};

const sampleClient: Client = {
  id: 'fc-1',
  companyId: 'comp-1',
  name: 'Marina Vasconcelos & Lucas',
  whatsapp: '(11) 98211-4409',
  email: 'marina@email.com',
  document: '529.982.247-25',
  createdAt: '2026-09-10T10:00:00Z',
  updatedAt: '2026-10-10T10:00:00Z',
};

const sampleEvent: EventItem = {
  id: 'ev-1',
  companyId: 'comp-1',
  clientId: 'fc-1',
  title: 'Casamento Marina & Lucas',
  eventType: 'Casamento',
  date: '2026-12-14',
  guests: 220,
  venue: 'Espaço Villa Jardins · São Paulo/SP',
  estimatedValue: 48600,
  status: 'CONFIRMADO',
  createdAt: '2026-09-12T10:00:00Z',
  updatedAt: '2026-11-10T10:00:00Z',
};

const sampleCharges: FinancialCharge[] = [
  {
    id: 'ch-1',
    companyId: 'comp-1',
    clientId: 'fc-1',
    clientName: 'Marina Vasconcelos & Lucas',
    eventId: 'ev-1',
    eventTitle: 'Casamento Marina & Lucas',
    description: 'Sinal 30%',
    method: 'PIX',
    installmentNumber: 1,
    installmentTotal: 2,
    dueDate: '2026-10-15',
    paidAt: '2026-10-14',
    grossAmount: 14580,
    platformFee: 2.9,
    buffetNetAmount: 14577.1,
    status: 'PAGO',
    gatewayChargeId: 'GW-1',
    paymentLink: 'https://faturas.metodobel.com.br/c/GW-1',
    createdAt: '2026-10-01T10:00:00Z',
  },
  {
    id: 'ch-2',
    companyId: 'comp-1',
    clientId: 'fc-1',
    clientName: 'Marina Vasconcelos & Lucas',
    eventId: 'ev-1',
    eventTitle: 'Casamento Marina & Lucas',
    description: 'Saldo Final 70%',
    method: 'BOLETO',
    installmentNumber: 2,
    installmentTotal: 2,
    dueDate: '2026-12-05',
    grossAmount: 34020,
    platformFee: 2.9,
    buffetNetAmount: 34017.1,
    status: 'PENDENTE',
    gatewayChargeId: 'GW-2',
    paymentLink: 'https://faturas.metodobel.com.br/c/GW-2',
    createdAt: '2026-10-01T10:00:00Z',
  },
  {
    id: 'ch-cancelled',
    companyId: 'comp-1',
    clientId: 'fc-1',
    clientName: 'Marina Vasconcelos & Lucas',
    eventId: 'ev-1',
    eventTitle: 'Casamento Marina & Lucas',
    description: 'Cancelada',
    method: 'PIX',
    installmentNumber: 1,
    installmentTotal: 1,
    dueDate: '2026-10-20',
    grossAmount: 9999,
    platformFee: 2.9,
    buffetNetAmount: 9996.1,
    status: 'CANCELADO',
    gatewayChargeId: 'GW-3',
    paymentLink: 'https://faturas.metodobel.com.br/c/GW-3',
    createdAt: '2026-10-01T10:00:00Z',
  },
];

test('exposes all 11 required dynamic contract variables', () => {
  const tokens = CONTRACT_VARIABLES.map((v) => v.token);
  const expected = [
    '{{empresa_razao}}',
    '{{empresa_cnpj_cpf}}',
    '{{cliente_nome}}',
    '{{cliente_documento}}',
    '{{evento_nome}}',
    '{{evento_data}}',
    '{{evento_local}}',
    '{{evento_convidados}}',
    '{{valor_total}}',
    '{{resumo_parcelas}}',
    '{{data_atual}}',
  ];
  assert.deepEqual(tokens, expected);
});

test('interpolates all 11 dynamic variables pulling active company, client, event and finance charges', () => {
  const map = buildContractVariablesMap({
    company: sampleCompany,
    client: sampleClient,
    event: sampleEvent,
    eventCharges: sampleCharges,
    currentDateIso: '2026-12-07',
  });

  const template =
    'CONTRATADA: {{empresa_razao}} ({{empresa_cnpj_cpf}})\n' +
    'CONTRATANTE: {{cliente_nome}} ({{cliente_documento}})\n' +
    'EVENTO: {{evento_nome}} em {{evento_data}} no {{evento_local}} para {{evento_convidados}}\n' +
    'TOTAL: {{valor_total}}\n' +
    'PARCELAS: {{resumo_parcelas}}\n' +
    'EMISSAO: {{data_atual}}';

  const resolved = interpolateContractTemplate(template, map);

  assert.ok(!resolved.includes('{{'), 'No unresolved tokens should remain');
  assert.ok(resolved.includes('Casa Imperial Eventos e Gastronomia Ltda'));
  assert.ok(resolved.includes('11.222.333/0001-81'));
  assert.ok(resolved.includes('Marina Vasconcelos & Lucas'));
  assert.ok(resolved.includes('529.982.247-25'));
  assert.ok(resolved.includes('Casamento Marina & Lucas'));
  assert.ok(resolved.includes('14/12/2026'));
  assert.ok(resolved.includes('Espaço Villa Jardins · São Paulo/SP'));
  assert.ok(resolved.includes('220 convidados'));
  assert.ok(resolved.includes('48.600,00'));
  assert.ok(resolved.includes('Sinal 30%'));
  assert.ok(resolved.includes('Saldo Final 70%'));
  assert.ok(!resolved.includes('Cancelada'), 'Cancelled charges must be ignored');
  assert.ok(resolved.includes('07/12/2026'));
});

test('formatPaymentSummary falls back gracefully when no charges exist', () => {
  const summary = formatPaymentSummary([], 18900);
  assert.ok(summary.includes('18.900,00'));
  assert.ok(summary.includes('setor financeiro'));
});

test('buildAddendumBody references parent contract and additional value', () => {
  const text = buildAddendumBody({
    addendumNumber: 2,
    contractCode: 'CTR-2026-001',
    contractTitle: 'Contrato de Prestação de Serviços de Buffet e Eventos',
    companyLegalName: 'Casa Imperial Eventos e Gastronomia Ltda',
    companyDocument: '11.222.333/0001-81',
    companyCityState: 'São Paulo/SP',
    clientName: 'Marina Vasconcelos & Lucas',
    clientDocument: '529.982.247-25',
    eventTitle: 'Casamento Marina & Lucas',
    eventDate: '2026-12-14',
    eventVenue: 'Espaço Villa Jardins',
    category: 'CONVIDADOS_EXTRAS',
    description: 'Inclusão de 30 convidados adicionais no cardápio Signature.',
    additionalValue: 4500,
    currentDateIso: '2026-12-07',
  });

  assert.ok(text.includes('TERMO ADITIVO Nº 02 AO CONTRATO CTR-2026-001'));
  assert.ok(text.includes('Aumento de nº de convidados'));
  assert.ok(text.includes('4.500,00'));
  assert.ok(text.includes('07/12/2026'));
});

test('generateSha256Hex returns valid 64-char hex digest', async () => {
  const hash1 = await generateSha256Hex('contrato|52998224725|2026-12-07T15:00:00Z');
  const hash2 = await generateSha256Hex('contrato|52998224725|2026-12-07T15:00:00Z');
  const hash3 = await generateSha256Hex('contrato-alterado|52998224725|2026-12-07T15:00:00Z');

  assert.match(hash1, /^[a-f0-9]{64}$/);
  assert.equal(hash1, hash2);
  assert.notEqual(hash1, hash3);
});

test('buildSignaturePublicUrl and buildWhatsAppSignatureUrl encode cleanly', () => {
  const publicUrl = buildSignaturePublicUrl('bel-vertice-2026', 'https://app.metodobel.com.br/');
  assert.equal(publicUrl, 'https://app.metodobel.com.br/assinar/bel-vertice-2026');

  const waUrl = buildWhatsAppSignatureUrl({
    phone: '(11) 98211-4409',
    clientName: 'Marina',
    companyName: 'Casa Imperial Buffet',
    documentTitle: 'Contrato de Buffet',
    eventTitle: 'Casamento Marina & Lucas',
    signatureUrl: publicUrl,
  });

  assert.ok(waUrl.startsWith('https://wa.me/5511982114409?text='));
  assert.ok(decodeURIComponent(waUrl).includes(publicUrl));
});
