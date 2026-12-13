import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatCurrencyBRL,
  formatDateBR,
  isValidCNPJ,
  isValidCPF,
  maskCNPJ,
  maskCPF,
  maskCpfOrCnpj,
  maskCurrencyBRLInput,
  maskPhoneBR,
  parseCurrencyBRL,
} from './formatters.ts';
import {
  evaluatePasswordStrength,
  validateClientForm,
  validateCompanyForm,
  validateEventForm,
  validateNewPassword,
} from './validation.ts';
import { computeDashboardSnapshot, filterRecordsByCompany } from './workspaceMetrics.ts';
import type { Client, Company, EventItem } from '../types/index.ts';

test('masks CPF, CNPJ, phone, BRL currency and formats dates accurately', () => {
  assert.equal(maskCPF('52998224725'), '529.982.247-25');
  assert.equal(maskCNPJ('11222333000181'), '11.222.333/0001-81');
  assert.equal(maskCpfOrCnpj('52998224725'), '529.982.247-25');
  assert.equal(maskCpfOrCnpj('11222333000181'), '11.222.333/0001-81');
  assert.equal(maskPhoneBR('11987654321'), '(11) 98765-4321');
  assert.equal(maskPhoneBR('1132654321'), '(11) 3265-4321');

  const maskedBrl = maskCurrencyBRLInput('4500000').replace(/\u00a0/g, ' ');
  assert.equal(maskedBrl, 'R$ 45.000,00');
  assert.equal(parseCurrencyBRL('R$ 45.000,00'), 45000);
  assert.equal(formatDateBR('2026-12-14'), '14/12/2026');
});

test('validates CPF and CNPJ check digits', () => {
  assert.equal(isValidCPF('529.982.247-25'), true);
  assert.equal(isValidCPF('111.111.111-11'), false);
  assert.equal(isValidCPF('529.982.247-20'), false);

  assert.equal(isValidCNPJ('11.222.333/0001-81'), true);
  assert.equal(isValidCNPJ('00.000.000/0000-00'), false);
  assert.equal(isValidCNPJ('11.222.333/0001-80'), false);
});

test('formats BRL currency with pt-BR conventions', () => {
  const formatted = formatCurrencyBRL(42800.5).replace(/\u00a0/g, ' ');
  assert.equal(formatted, 'R$ 42.800,50');
});

test('enforces secure 12+ character password rules and local QR code generation', async () => {
  const { generateQrSvgString } = await import('./qrCode.ts');

  assert.equal(evaluatePasswordStrength('abc').isStrong, false);
  // 11 characters must fail under the 12-char policy
  assert.equal(evaluatePasswordStrength('Buffet@2026').isStrong, false);
  assert.equal(evaluatePasswordStrength('BuffeTech@2026').isStrong, true);

  const tooShort = validateNewPassword('Buffet@2026', 'Buffet@2026');
  assert.ok(tooShort.password);

  const mismatch = validateNewPassword('BuffeTech@2026', 'OutraSenha@2026');
  assert.ok(mismatch.confirmPassword);

  const containsEmail = validateNewPassword('willian.correia2026', 'willian.correia2026', {
    email: 'willian.correia@buffetech.com.br',
  });
  assert.ok(containsEmail.password);

  const sameAsTemp = validateNewPassword('TempPass#2026X', 'TempPass#2026X', {
    currentOrTempPassword: 'TempPass#2026X',
  });
  assert.ok(sameAsTemp.password);

  const valid = validateNewPassword('BuffeTech@2026', 'BuffeTech@2026', {
    email: 'gestor@buffetech.com.br',
    currentOrTempPassword: 'OldTempPass#99',
  });
  assert.deepEqual(valid, {});

  const uri =
    'otpauth://totp/BuffeTech:gestor%40buffetech.com.br?secret=JBSWY3DPEHPK3PXP&issuer=BuffeTech&algorithm=SHA1&digits=6&period=30';
  const svg = generateQrSvgString(uri);
  assert.ok(svg.startsWith('<svg '));
  assert.ok(svg.includes('<path d="M'));
  assert.ok(svg.endsWith('</svg>'));
});

test('validates PF/PJ company, client, and event forms completely', () => {
  const pfErrors = validateCompanyForm({
    type: 'PF',
    fullName: 'Jo',
    cpf: '111.111.111-11',
    commercialName: '',
    legalName: '',
    tradeName: '',
    cnpj: '',
    taxRegime: 'MEI',
    whatsapp: '1199',
    cityState: 'SP',
    pixKey: '123',
  });
  assert.ok(pfErrors.fullName);
  assert.ok(pfErrors.cpf);
  assert.ok(pfErrors.commercialName);
  assert.ok(pfErrors.whatsapp);
  assert.ok(pfErrors.cityState);
  assert.ok(pfErrors.pixKey);

  const pjOk = validateCompanyForm({
    type: 'PJ',
    fullName: '',
    cpf: '',
    commercialName: '',
    legalName: 'Casa Imperial Eventos Ltda',
    tradeName: 'Casa Imperial Buffet',
    cnpj: '11.222.333/0001-81',
    taxRegime: 'SIMPLES_NACIONAL',
    whatsapp: '(11) 98765-4321',
    cityState: 'São Paulo/SP',
    pixKey: 'financeiro@casaimperial.com.br',
  });
  assert.deepEqual(pjOk, {});

  const clientOk = validateClientForm({
    name: 'Marina Vasconcelos',
    whatsapp: '(11) 98888-7777',
    email: 'marina@email.com',
    document: '529.982.247-25',
    notes: '',
  });
  assert.deepEqual(clientOk, {});

  const eventBad = validateEventForm({
    title: 'A',
    clientId: '',
    eventType: 'Casamento',
    date: '',
    guests: '0',
    venue: '',
    estimatedValue: 0,
    status: 'ORCAMENTO',
  });
  assert.ok(eventBad.title);
  assert.ok(eventBad.clientId);
  assert.ok(eventBad.date);
  assert.ok(eventBad.guests);
  assert.ok(eventBad.venue);
  assert.ok(eventBad.estimatedValue);
});

test('filters records strictly by activeCompany.id and aggregates Dashboard KPIs', () => {
  const companyA: Company = {
    id: 'comp-a',
    ownerUserId: 'u1',
    type: 'PJ',
    legalName: 'Buffet A Ltda',
    tradeName: 'Buffet A',
    cnpj: '11.222.333/0001-81',
    taxRegime: 'SIMPLES_NACIONAL',
    whatsapp: '(11) 99999-1111',
    cityState: 'São Paulo/SP',
    pixKey: 'a@buffet.com',
    active: true,
    createdAt: '',
    updatedAt: '',
  };

  const clients: Client[] = [
    {
      id: 'c1',
      companyId: 'comp-a',
      name: 'Cliente A',
      whatsapp: '(11) 99999-0001',
      email: 'a@test.com',
      createdAt: '',
      updatedAt: '',
    },
    {
      id: 'c2',
      companyId: 'comp-b',
      name: 'Cliente B',
      whatsapp: '(11) 99999-0002',
      email: 'b@test.com',
      createdAt: '',
      updatedAt: '',
    },
  ];

  const events: EventItem[] = [
    {
      id: 'e1',
      companyId: 'comp-a',
      clientId: 'c1',
      title: 'Casamento A',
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
      id: 'e2',
      companyId: 'comp-b',
      clientId: 'c2',
      title: 'Evento B',
      eventType: 'Corporativo',
      date: '2026-12-18',
      guests: 100,
      venue: 'Salão B',
      estimatedValue: 20000,
      status: 'CONFIRMADO',
      createdAt: '',
      updatedAt: '',
    },
  ];

  const scopedClients = filterRecordsByCompany(clients, companyA.id);
  const scopedEvents = filterRecordsByCompany(events, companyA.id);
  assert.equal(scopedClients.length, 1);
  assert.equal(scopedEvents.length, 1);

  const snapshot = computeDashboardSnapshot(companyA, 50, scopedEvents, scopedClients);
  assert.equal(snapshot.monthlyRevenue, 50000);
  assert.equal(snapshot.upcomingEventsCount, 1);
  assert.equal(snapshot.upcomingEvents[0].clientName, 'Cliente A');
});
