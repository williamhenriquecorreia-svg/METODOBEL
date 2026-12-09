import { BRAND_CONFIG } from '../config/brand';
import {
  calculateDepositAmount,
  calculateProposalTotals,
} from '../modules/comercial/comercialEngine';
import type {
  CommercialProposal,
  CrmLead,
  EventPortalRecord,
  GuestKind,
  LeadStage,
  LeadTemperature,
  PortalGuest,
  ProposalLineItem,
  ProposalPaymentTerms,
  PublicPortalSnapshot,
} from '../modules/comercial/types';
import {
  buildContractVariablesMap,
  interpolateContractTemplate,
  resolveCompanyLegalName,
} from '../modules/juridico/contractEngine';
import type { Company, EventType } from '../types';
import { getCompanyDisplayName, getCompanyDocument } from '../utils/formatters';
import { financeService } from './financeService';
import { juridicoService, SYSTEM_CONTRACT_TEMPLATES } from './juridicoService';
import { storageService } from './storageService';
import { apiClient, isCloudflareApiConfigured } from './apiClient';

const COMERCIAL_STORAGE_KEY = 'metodo_bel_comercial_state_v1';
const REFERENCE_DATE_ISO = '2026-12-07';

interface PersistedComercialDatabase {
  leads: CrmLead[];
  proposals: CommercialProposal[];
  portals: EventPortalRecord[];
  seededCompanyIds?: string[];
}

function createSeededDatabase(): PersistedComercialDatabase {
  const leads: CrmLead[] = [
    {
      id: 'lead-1',
      companyId: 'comp-mentor-1',
      clientName: 'Beatriz & Thiago Alencar',
      whatsapp: '(11) 98412-7730',
      email: 'beatriz.alencar@email.com',
      eventType: 'Casamento',
      desiredDate: '2027-04-18',
      guests: 180,
      venue: 'Fazenda Vila Rica · Itatiba/SP',
      estimatedValue: 46800,
      temperature: 'QUENTE',
      stage: 'PROPOSTA_ENVIADA',
      notes: 'Pediu ilha de massas frescas e open bar clássico.',
      linkedProposalId: 'prop-seed-1',
      createdAt: '2026-12-02T10:00:00Z',
      updatedAt: '2026-12-06T15:00:00Z',
    },
    {
      id: 'lead-2',
      companyId: 'comp-mentor-1',
      clientName: 'Nexa Health Corporativo',
      whatsapp: '(11) 97120-9045',
      email: 'eventos@nexahealth.com.br',
      eventType: 'Corporativo',
      desiredDate: '2027-02-12',
      guests: 140,
      venue: 'WTC Events Center · São Paulo/SP',
      estimatedValue: 29400,
      temperature: 'QUENTE',
      stage: 'EM_NEGOCIACAO',
      notes: 'Aguardando aprovação final da diretoria financeira.',
      linkedProposalId: 'prop-seed-2',
      createdAt: '2026-11-29T09:00:00Z',
      updatedAt: '2026-12-05T18:00:00Z',
    },
    {
      id: 'lead-3',
      companyId: 'comp-mentor-1',
      clientName: 'Família Monteiro (15 Anos Sofia)',
      whatsapp: '(11) 99541-3318',
      email: 'patricia.monteiro@email.com',
      eventType: 'Aniversário',
      desiredDate: '2027-03-27',
      guests: 150,
      venue: 'Espaço Gardens · São Paulo/SP',
      estimatedValue: 34500,
      temperature: 'QUENTE',
      stage: 'DEGUSTACAO_AGENDADA',
      notes: 'Degustação marcada para quinta-feira às 19h.',
      createdAt: '2026-12-04T11:30:00Z',
      updatedAt: '2026-12-06T11:30:00Z',
    },
    {
      id: 'lead-4',
      companyId: 'comp-mentor-1',
      clientName: 'Dra. Camila Duarte',
      whatsapp: '(11) 96331-2080',
      eventType: 'Batizado',
      desiredDate: '2027-01-24',
      guests: 60,
      venue: 'Casa Higienópolis · São Paulo/SP',
      estimatedValue: 13200,
      temperature: 'MORNO',
      stage: 'CONTATO_QUALIFICACAO',
      notes: 'Interesse em brunch dominical completo.',
      createdAt: '2026-12-05T14:00:00Z',
      updatedAt: '2026-12-05T14:00:00Z',
    },
    {
      id: 'lead-5',
      companyId: 'comp-mentor-1',
      clientName: 'Construtora Horizonte Ltda',
      whatsapp: '(11) 98891-4402',
      eventType: 'Confraternização',
      desiredDate: '2027-05-15',
      guests: 220,
      venue: 'A definir (Zona Sul SP)',
      estimatedValue: 41800,
      temperature: 'MORNO',
      stage: 'NOVO_LEAD',
      notes: `Solicitou contato via Instagram ${BRAND_CONFIG.name}.`,
      createdAt: '2026-12-07T08:40:00Z',
      updatedAt: '2026-12-07T08:40:00Z',
    },
    {
      id: 'lead-6',
      companyId: 'comp-mentor-1',
      clientName: 'Marina Vasconcelos & Lucas',
      whatsapp: '(11) 98211-4409',
      email: 'marina.vasconcelos@email.com',
      eventType: 'Casamento',
      desiredDate: '2026-12-14',
      guests: 220,
      venue: 'Espaço Villa Jardins · São Paulo/SP',
      estimatedValue: 48600,
      temperature: 'QUENTE',
      stage: 'FECHADO_GANHO',
      convertedClientId: 'fc-1',
      convertedEventId: 'ev-1',
      createdAt: '2026-08-05T10:00:00Z',
      updatedAt: '2026-08-11T14:00:00Z',
    },
    {
      id: 'lead-7',
      companyId: 'comp-mentor-1',
      clientName: 'Evento Clube Pinheiros (Data Lotada)',
      whatsapp: '(11) 95512-0094',
      eventType: 'Corporativo',
      desiredDate: '2026-12-18',
      guests: 90,
      estimatedValue: 18500,
      temperature: 'FRIO',
      stage: 'PERDIDO',
      notes: 'Data já bloqueada com Grupo Vértice.',
      createdAt: '2026-11-10T10:00:00Z',
      updatedAt: '2026-11-18T10:00:00Z',
    },
    // Isolated lead for Company 2 (PF — Linhares Private Dining)
    {
      id: 'lead-pf-1',
      companyId: 'comp-mentor-2',
      clientName: 'Eduardo & Renata Paiva',
      whatsapp: '(19) 99741-5520',
      email: 'renata.paiva@email.com',
      eventType: 'Aniversário',
      desiredDate: '2027-01-30',
      guests: 40,
      venue: 'Residência Gramado · Campinas/SP',
      estimatedValue: 11200,
      temperature: 'QUENTE',
      stage: 'PROPOSTA_ENVIADA',
      linkedProposalId: 'prop-seed-pf-1',
      createdAt: '2026-12-04T12:00:00Z',
      updatedAt: '2026-12-06T12:00:00Z',
    },
  ];

  const itemsSeed1: ProposalLineItem[] = [
    {
      id: 'pi-1',
      name: `Cardápio Signature ${BRAND_CONFIG.name} (Coquetel + Jantar Empratado)`,
      category: 'CARDAPIO',
      billingMode: 'POR_CONVIDADO',
      unitPrice: 175,
      description: '6 canapés volantes, 2 ilhas de antepastos, 2 opções de prato principal e mesa de sobremesas.',
    },
    {
      id: 'pi-2',
      name: 'Bar de Drinks Autorais & Espumante Brut',
      category: 'BEBIDAS',
      billingMode: 'POR_CONVIDADO',
      unitPrice: 60,
      description: '5 horas de serviço completo com bartenders, insumos frescos e taças de cristal.',
    },
    {
      id: 'pi-3',
      name: 'Brigada Completa (Maitre, Garçons e Cozinha)',
      category: 'EQUIPE',
      billingMode: 'VALOR_FIXO',
      unitPrice: 4500,
      quantity: 1,
      description: '1 garçom para cada 12 convidados, 2 maitres e chef executivo no local.',
    },
  ];
  const totals1 = calculateProposalTotals(itemsSeed1, 180);

  const itemsSeed2: ProposalLineItem[] = [
    {
      id: 'pi-4',
      name: 'Buffet Executivo Finger Food & Almoço Corporativo',
      category: 'CARDAPIO',
      billingMode: 'POR_CONVIDADO',
      unitPrice: 165,
    },
    {
      id: 'pi-5',
      name: 'Pacote Bebidas Não Alcoólicas + Café Especial',
      category: 'BEBIDAS',
      billingMode: 'POR_CONVIDADO',
      unitPrice: 35,
    },
    {
      id: 'pi-6',
      name: 'Montagem, Louças e Equipe de Salão',
      category: 'EQUIPE',
      billingMode: 'VALOR_FIXO',
      unitPrice: 1400,
      quantity: 1,
    },
  ];
  const totals2 = calculateProposalTotals(itemsSeed2, 140);

  const itemsPf1: ProposalLineItem[] = [
    {
      id: 'pi-pf-1',
      name: 'Menu Degustação Autoral 5 Tempos',
      category: 'CARDAPIO',
      billingMode: 'POR_CONVIDADO',
      unitPrice: 240,
    },
    {
      id: 'pi-pf-2',
      name: 'Chef + Auxiliar + Serviço de Mesa',
      category: 'EQUIPE',
      billingMode: 'VALOR_FIXO',
      unitPrice: 1600,
      quantity: 1,
    },
  ];
  const totalsPf1 = calculateProposalTotals(itemsPf1, 40);

  const proposals: CommercialProposal[] = [
    {
      id: 'prop-seed-1',
      code: 'ORC-2026-001',
      companyId: 'comp-mentor-1',
      companyDisplayName: 'Casa Imperial Buffet (Modelo)',
      companyCityState: 'São Paulo/SP',
      companyWhatsapp: '(11) 98765-4321',
      leadId: 'lead-1',
      clientName: 'Beatriz & Thiago Alencar',
      clientWhatsapp: '(11) 98412-7730',
      clientEmail: 'beatriz.alencar@email.com',
      eventType: 'Casamento',
      eventDate: '2027-04-18',
      eventVenue: 'Fazenda Vila Rica · Itatiba/SP',
      guests: 180,
      validUntil: '2026-12-22',
      title: 'Proposta Gastronômica · Casamento Beatriz & Thiago',
      introNote:
        'Preparamos um cardápio autoral com ingredientes sazonais selecionados e brigada exclusiva para tornar sua celebração inesquecível.',
      items: itemsSeed1,
      paymentTerms: {
        depositPercent: 30,
        installments: 4,
        notes: '30% de sinal na aprovação para bloqueio da data e saldo em até 4x mensais via Pix ou Boleto.',
      },
      perGuestValue: totals1.perGuestValue,
      totalValue: totals1.totalValue,
      status: 'ENVIADA',
      publicToken: 'bel-orc-alencar-2027',
      createdAt: '2026-12-06T14:30:00Z',
      updatedAt: '2026-12-06T15:00:00Z',
    },
    {
      id: 'prop-seed-2',
      code: 'ORC-2026-002',
      companyId: 'comp-mentor-1',
      companyDisplayName: 'Casa Imperial Buffet (Modelo)',
      companyCityState: 'São Paulo/SP',
      companyWhatsapp: '(11) 98765-4321',
      leadId: 'lead-2',
      clientName: 'Nexa Health Corporativo',
      clientWhatsapp: '(11) 97120-9045',
      clientEmail: 'eventos@nexahealth.com.br',
      eventType: 'Corporativo',
      eventDate: '2027-02-12',
      eventVenue: 'WTC Events Center · São Paulo/SP',
      guests: 140,
      validUntil: '2026-12-20',
      title: 'Convenção Anual · Nexa Health Corporativo',
      introNote: 'Operação cronometrada para pausas executivas e almoço servido com agilidade.',
      items: itemsSeed2,
      paymentTerms: {
        depositPercent: 50,
        installments: 1,
        notes: '50% na aprovação com emissão de NF e 50% 5 dias antes do evento.',
      },
      perGuestValue: totals2.perGuestValue,
      totalValue: totals2.totalValue,
      status: 'ENVIADA',
      publicToken: 'bel-orc-nexa-2027',
      createdAt: '2026-12-05T17:00:00Z',
      updatedAt: '2026-12-05T18:00:00Z',
    },
    {
      id: 'prop-seed-pf-1',
      code: 'ORC-2026-101',
      companyId: 'comp-mentor-2',
      companyDisplayName: 'Linhares Private Dining (PF)',
      companyCityState: 'Campinas/SP',
      companyWhatsapp: '(11) 99442-1188',
      leadId: 'lead-pf-1',
      clientName: 'Eduardo & Renata Paiva',
      clientWhatsapp: '(19) 99741-5520',
      clientEmail: 'renata.paiva@email.com',
      eventType: 'Aniversário',
      eventDate: '2027-01-30',
      eventVenue: 'Residência Gramado · Campinas/SP',
      guests: 40,
      validUntil: '2026-12-21',
      title: 'Jantar Degustação · Eduardo & Renata',
      items: itemsPf1,
      paymentTerms: {
        depositPercent: 40,
        installments: 1,
      },
      perGuestValue: totalsPf1.perGuestValue,
      totalValue: totalsPf1.totalValue,
      status: 'ENVIADA',
      publicToken: 'bel-orc-paiva-2027',
      createdAt: '2026-12-06T12:00:00Z',
      updatedAt: '2026-12-06T12:00:00Z',
    },
  ];

  const portals: EventPortalRecord[] = [
    {
      token: 'portal-marina-lucas-2026',
      companyId: 'comp-mentor-1',
      companyDisplayName: 'Casa Imperial Buffet (Modelo)',
      companyWhatsapp: '(11) 98765-4321',
      companyCityState: 'São Paulo/SP',
      eventId: 'ev-1',
      clientId: 'fc-1',
      clientName: 'Marina Vasconcelos & Lucas',
      guestsList: [
        { id: 'pg-1', name: 'Marina Vasconcelos (Noiva)', kind: 'ADULTO', confirmed: true },
        { id: 'pg-2', name: 'Lucas Ferreira (Noivo)', kind: 'ADULTO', confirmed: true },
        { id: 'pg-3', name: 'Helena Vasconcelos', kind: 'ADULTO', dietaryNotes: 'Sem glúten', confirmed: true },
        { id: 'pg-4', name: 'Roberto Ferreira', kind: 'ADULTO', confirmed: true },
        { id: 'pg-5', name: 'Alice Ferreira', kind: 'CRIANCA', dietaryNotes: 'Menu kids', confirmed: true },
      ],
      updatedAt: '2026-12-06T10:00:00Z',
    },
    {
      token: 'portal-vertice-2026',
      companyId: 'comp-mentor-1',
      companyDisplayName: 'Casa Imperial Buffet (Modelo)',
      companyWhatsapp: '(11) 98765-4321',
      companyCityState: 'São Paulo/SP',
      eventId: 'ev-2',
      clientId: 'fc-2',
      clientName: 'Grupo Vértice Logística S/A',
      guestsList: [
        { id: 'pg-6', name: 'Diretor Marcos Azevedo', kind: 'ADULTO', confirmed: true },
        { id: 'pg-7', name: 'Gerente Paula Nogueira', kind: 'ADULTO', dietaryNotes: 'Vegetariana', confirmed: true },
      ],
      updatedAt: '2026-12-05T10:00:00Z',
    },
    {
      token: 'portal-helena-jorge-2026',
      companyId: 'comp-mentor-2',
      companyDisplayName: 'Linhares Private Dining (PF)',
      companyWhatsapp: '(11) 99442-1188',
      companyCityState: 'Campinas/SP',
      eventId: 'ev-5',
      clientId: 'fc-4',
      clientName: 'Helena & Jorge Andrade',
      guestsList: [
        { id: 'pg-8', name: 'Helena Andrade', kind: 'ADULTO', confirmed: true },
        { id: 'pg-9', name: 'Jorge Andrade', kind: 'ADULTO', confirmed: true },
      ],
      updatedAt: '2026-12-05T10:00:00Z',
    },
  ];

  return {
    leads,
    proposals,
    portals,
    seededCompanyIds: ['comp-mentor-1', 'comp-mentor-2'],
  };
}

function readDb(): PersistedComercialDatabase {
  try {
    const raw = window.localStorage.getItem(COMERCIAL_STORAGE_KEY);
    if (!raw) {
      const seeded = createSeededDatabase();
      window.localStorage.setItem(COMERCIAL_STORAGE_KEY, JSON.stringify(seeded));
      return seeded;
    }
    const parsed = JSON.parse(raw) as PersistedComercialDatabase;
    if (
      !parsed ||
      !Array.isArray(parsed.leads) ||
      !Array.isArray(parsed.proposals) ||
      !Array.isArray(parsed.portals)
    ) {
      const seeded = createSeededDatabase();
      window.localStorage.setItem(COMERCIAL_STORAGE_KEY, JSON.stringify(seeded));
      return seeded;
    }
    return parsed;
  } catch {
    return createSeededDatabase();
  }
}

function writeDb(db: PersistedComercialDatabase): void {
  try {
    window.localStorage.setItem(COMERCIAL_STORAGE_KEY, JSON.stringify(db));
  } catch {
    // Ignore storage quota fallback
  }
}

const delay = (ms = 30) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function generateToken(prefix: string): string {
  const random = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now().toString(36)}-${random}`;
}

function ensureCompanyComercialSeeded(db: PersistedComercialDatabase, companyId: string): PersistedComercialDatabase {
  const seeded = new Set(db.seededCompanyIds || ['comp-mentor-1', 'comp-mentor-2']);
  const hasLeadsOrProposals =
    db.leads.some((l) => l.companyId === companyId) ||
    db.proposals.some((p) => p.companyId === companyId);

  if (!seeded.has(companyId) && !hasLeadsOrProposals) {
    const base = createSeededDatabase();
    const clonedLeads = base.leads
      .filter((l) => l.companyId === 'comp-mentor-1')
      .map((l) => ({
        ...l,
        id: `${companyId}-${l.id}`,
        companyId,
        linkedProposalId: l.linkedProposalId ? `${companyId}-${l.linkedProposalId}` : undefined,
        convertedClientId: l.convertedClientId ? `${companyId}-${l.convertedClientId}` : undefined,
        convertedEventId: l.convertedEventId ? `${companyId}-${l.convertedEventId}` : undefined,
      }));
    const clonedProposals = base.proposals
      .filter((p) => p.companyId === 'comp-mentor-1')
      .map((p) => ({
        ...p,
        id: `${companyId}-${p.id}`,
        companyId,
        leadId: p.leadId ? `${companyId}-${p.leadId}` : undefined,
        publicToken: `${companyId}-${p.publicToken}`,
        items: p.items.map((it) => ({ ...it })),
      }));
    const clonedPortals = base.portals
      .filter((pt) => pt.companyId === 'comp-mentor-1')
      .map((pt) => ({
        ...pt,
        token: `${companyId}-${pt.token}`,
        companyId,
        eventId: `${companyId}-${pt.eventId}`,
        clientId: `${companyId}-${pt.clientId}`,
        guestsList: pt.guestsList.map((g) => ({ ...g })),
      }));

    db.leads = [...clonedLeads, ...db.leads];
    db.proposals = [...clonedProposals, ...db.proposals];
    db.portals = [...clonedPortals, ...db.portals];
    seeded.add(companyId);
    db.seededCompanyIds = Array.from(seeded);
    writeDb(db);
  } else if (!db.seededCompanyIds) {
    db.seededCompanyIds = Array.from(seeded);
  }
  return db;
}

export const comercialService = {
  async getCompanyComercialData(companyId: string): Promise<{
    leads: CrmLead[];
    proposals: CommercialProposal[];
    portals: EventPortalRecord[];
  }> {
    await delay(25);
    const db = ensureCompanyComercialSeeded(readDb(), companyId);
    return {
      leads: db.leads
        .filter((l) => l.companyId === companyId)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .map((l) => ({ ...l })),
      proposals: db.proposals
        .filter((p) => p.companyId === companyId)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .map((p) => ({ ...p, items: p.items.map((i) => ({ ...i })) })),
      portals: db.portals
        .filter((pt) => pt.companyId === companyId)
        .map((pt) => ({ ...pt, guestsList: pt.guestsList.map((g) => ({ ...g })) })),
    };
  },

  async createLead(input: {
    companyId: string;
    clientName: string;
    whatsapp: string;
    email?: string;
    eventType: EventType;
    desiredDate: string;
    guests: number;
    venue?: string;
    estimatedValue: number;
    temperature: LeadTemperature;
    stage?: LeadStage;
    notes?: string;
  }): Promise<CrmLead> {
    await delay(40);
    const db = readDb();
    const now = new Date().toISOString();
    const created: CrmLead = {
      id: `lead-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      companyId: input.companyId,
      clientName: input.clientName.trim(),
      whatsapp: input.whatsapp,
      email: input.email?.trim() || undefined,
      eventType: input.eventType,
      desiredDate: input.desiredDate,
      guests: Math.max(1, Math.round(input.guests)),
      venue: input.venue?.trim() || undefined,
      estimatedValue: Math.max(0, input.estimatedValue),
      temperature: input.temperature,
      stage: input.stage || 'NOVO_LEAD',
      notes: input.notes?.trim() || undefined,
      createdAt: now,
      updatedAt: now,
    };
    db.leads = [created, ...db.leads];
    writeDb(db);
    return { ...created };
  },

  async updateLeadStage(leadId: string, stage: LeadStage): Promise<CrmLead> {
    await delay(30);
    const db = readDb();
    const idx = db.leads.findIndex((l) => l.id === leadId);
    if (idx === -1) throw new Error('Lead não encontrado.');
    const updated: CrmLead = {
      ...db.leads[idx],
      stage,
      updatedAt: new Date().toISOString(),
    };
    db.leads[idx] = updated;
    writeDb(db);
    return { ...updated };
  },

  async updateLeadTemperature(
    leadId: string,
    temperature: LeadTemperature
  ): Promise<CrmLead> {
    await delay(25);
    const db = readDb();
    const idx = db.leads.findIndex((l) => l.id === leadId);
    if (idx === -1) throw new Error('Lead não encontrado.');
    const updated: CrmLead = {
      ...db.leads[idx],
      temperature,
      updatedAt: new Date().toISOString(),
    };
    db.leads[idx] = updated;
    writeDb(db);
    return { ...updated };
  },

  async deleteLead(leadId: string): Promise<void> {
    await delay(30);
    const db = readDb();
    db.leads = db.leads.filter((l) => l.id !== leadId);
    writeDb(db);
  },

  async createProposal(input: {
    company: Company;
    leadId?: string;
    clientName: string;
    clientWhatsapp: string;
    clientEmail?: string;
    eventType: EventType;
    eventDate: string;
    eventVenue: string;
    guests: number;
    validUntil: string;
    title: string;
    introNote?: string;
    items: ProposalLineItem[];
    paymentTerms: ProposalPaymentTerms;
    sendImmediately?: boolean;
  }): Promise<CommercialProposal> {
    await delay(50);
    const db = readDb();
    const now = new Date().toISOString();
    const safeGuests = Math.max(1, Math.round(input.guests));
    const totals = calculateProposalTotals(input.items, safeGuests);
    const code = `ORC-2026-${String(db.proposals.length + 1).padStart(3, '0')}`;
    const publicToken = generateToken('bel-orc');

    const created: CommercialProposal = {
      id: `prop-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      code,
      companyId: input.company.id,
      companyDisplayName: getCompanyDisplayName(input.company),
      companyCityState: input.company.cityState,
      companyWhatsapp: input.company.whatsapp,
      leadId: input.leadId,
      clientName: input.clientName.trim(),
      clientWhatsapp: input.clientWhatsapp,
      clientEmail: input.clientEmail?.trim() || undefined,
      eventType: input.eventType,
      eventDate: input.eventDate,
      eventVenue: input.eventVenue.trim() || input.company.cityState,
      guests: safeGuests,
      validUntil: input.validUntil,
      title: input.title.trim(),
      introNote: input.introNote?.trim() || undefined,
      items: input.items.map((item) => ({ ...item })),
      paymentTerms: { ...input.paymentTerms },
      perGuestValue: totals.perGuestValue,
      totalValue: totals.totalValue,
      status: input.sendImmediately === false ? 'RASCUNHO' : 'ENVIADA',
      publicToken,
      createdAt: now,
      updatedAt: now,
    };

    db.proposals = [created, ...db.proposals];

    // If linked to an existing CRM lead, sync value and move to Proposta Enviada
    if (input.leadId) {
      const leadIdx = db.leads.findIndex((l) => l.id === input.leadId);
      if (leadIdx !== -1) {
        db.leads[leadIdx] = {
          ...db.leads[leadIdx],
          estimatedValue: totals.totalValue,
          guests: safeGuests,
          desiredDate: input.eventDate,
          venue: created.eventVenue,
          linkedProposalId: created.id,
          stage:
            db.leads[leadIdx].stage === 'FECHADO_GANHO'
              ? 'FECHADO_GANHO'
              : 'PROPOSTA_ENVIADA',
          updatedAt: now,
        };
      }
    }

    writeDb(db);
    return { ...created, items: created.items.map((i) => ({ ...i })) };
  },

  async getPublicProposalByToken(token: string): Promise<CommercialProposal | null> {
    const normalized = decodeURIComponent(token.trim());
    if (!normalized) return null;
    if (isCloudflareApiConfigured()) {
      return apiClient.getPublicProposal(normalized);
    }
    await delay(25);
    const db = readDb();
    const found = db.proposals.find((p) => p.publicToken === normalized);
    return found ? { ...found, items: found.items.map((i) => ({ ...i })) } : null;
  },

  /**
   * End-to-End Automation triggered when the end client approves an interactive proposal on /proposta/:token:
   * 1. Moves CRM lead card to FECHADO_GANHO (or creates a won record).
   * 2. Creates Client and Confirmed Event in the active company base.
   * 3. Creates Event Portal record (/portal-cliente/:token).
   * 4. If Financeiro is active, generates Deposit Charge (status PENDENTE).
   * 5. If Jurídico is active, generates a pre-filled Draft Contract (status RASCUNHO).
   */
  async approvePublicProposalByToken(
    token: string,
    confirmation: {
      clientName: string;
      clientCpfOrCnpj: string;
      clientWhatsapp: string;
      clientEmail?: string;
    }
  ): Promise<CommercialProposal> {
    const normalized = decodeURIComponent(token.trim());
    if (isCloudflareApiConfigured()) {
      const approved = await apiClient.approvePublicProposal({
        token: normalized,
        clientName: confirmation.clientName,
        clientCpfOrCnpj: confirmation.clientCpfOrCnpj,
        clientWhatsapp: confirmation.clientWhatsapp,
        clientEmail: confirmation.clientEmail,
      });
      const refreshed = await apiClient.getPublicProposal(normalized);
      if (refreshed) {
        return {
          ...refreshed,
          status: 'APROVADA',
          portalToken: approved.portalToken || refreshed.portalToken,
          generatedChargeId: approved.generatedChargeId,
          generatedContractId: approved.generatedContractId,
        };
      }
      throw new Error('Proposta aprovada, mas não foi possível recarregar o resumo.');
    }
    await delay(70);
    const db = readDb();
    const idx = db.proposals.findIndex((p) => p.publicToken === normalized);
    if (idx === -1) {
      throw new Error('Proposta comercial não encontrada.');
    }

    const proposal = db.proposals[idx];
    if (proposal.status === 'APROVADA') {
      return { ...proposal, items: proposal.items.map((i) => ({ ...i })) };
    }

    const now = new Date().toISOString();
    const finalClientName = confirmation.clientName.trim() || proposal.clientName;
    const finalWhatsapp = confirmation.clientWhatsapp.trim() || proposal.clientWhatsapp;
    const finalEmail = confirmation.clientEmail?.trim() || proposal.clientEmail || '';
    const finalDocument = confirmation.clientCpfOrCnpj.trim();

    // 1. Create (or reuse) Client in the company's shared base
    const existingClients = await storageService.getClientsByCompany(proposal.companyId);
    const matchingClient = existingClients.find(
      (c) =>
        c.name.toLowerCase() === finalClientName.toLowerCase() ||
        (finalDocument && c.document === finalDocument)
    );

    const createdClient = matchingClient
      ? await storageService.updateClient(matchingClient.id, {
          whatsapp: finalWhatsapp,
          email: finalEmail || matchingClient.email,
          document: finalDocument || matchingClient.document,
        })
      : await storageService.createClient(proposal.companyId, {
          name: finalClientName,
          whatsapp: finalWhatsapp,
          email: finalEmail,
          document: finalDocument,
          notes: `Originado da proposta ${proposal.code} (${proposal.title}).`,
        });

    // 2. Create Confirmed Event in the company's shared base
    const eventTitle = `${proposal.eventType} ${finalClientName}`;
    const createdEvent = await storageService.createEvent(proposal.companyId, {
      clientId: createdClient.id,
      title: eventTitle,
      eventType: proposal.eventType,
      date: proposal.eventDate,
      guests: proposal.guests,
      venue: proposal.eventVenue,
      estimatedValue: proposal.totalValue,
      status: 'CONFIRMADO',
    });

    // 3. Create / link Event Portal for the client
    const portalToken = generateToken('portal');
    const portalRecord: EventPortalRecord = {
      token: portalToken,
      companyId: proposal.companyId,
      companyDisplayName: proposal.companyDisplayName,
      companyWhatsapp: proposal.companyWhatsapp,
      companyCityState: proposal.companyCityState,
      eventId: createdEvent.id,
      clientId: createdClient.id,
      clientName: finalClientName,
      guestsList: [],
      updatedAt: now,
    };
    db.portals = [portalRecord, ...db.portals];

    // 4. Move CRM Lead to FECHADO_GANHO
    if (proposal.leadId) {
      const leadIdx = db.leads.findIndex((l) => l.id === proposal.leadId);
      if (leadIdx !== -1) {
        db.leads[leadIdx] = {
          ...db.leads[leadIdx],
          clientName: finalClientName,
          whatsapp: finalWhatsapp,
          stage: 'FECHADO_GANHO',
          estimatedValue: proposal.totalValue,
          convertedClientId: createdClient.id,
          convertedEventId: createdEvent.id,
          linkedProposalId: proposal.id,
          updatedAt: now,
        };
      }
    } else {
      const newWonLead: CrmLead = {
        id: `lead-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        companyId: proposal.companyId,
        clientName: finalClientName,
        whatsapp: finalWhatsapp,
        email: finalEmail || undefined,
        eventType: proposal.eventType,
        desiredDate: proposal.eventDate,
        guests: proposal.guests,
        venue: proposal.eventVenue,
        estimatedValue: proposal.totalValue,
        temperature: 'QUENTE',
        stage: 'FECHADO_GANHO',
        linkedProposalId: proposal.id,
        convertedClientId: createdClient.id,
        convertedEventId: createdEvent.id,
        createdAt: now,
        updatedAt: now,
      };
      db.leads = [newWonLead, ...db.leads];
    }

    // 5. If Financeiro is active, automatically create the Pending Deposit Charge
    let generatedChargeId: string | undefined;
    const financeiroActive = await storageService.isAddonEnabledForCompany(
      proposal.companyId,
      'financeiro'
    );
    let createdChargesList: Awaited<ReturnType<typeof financeService.createChargesWithSplit>> = [];

    if (financeiroActive && proposal.totalValue > 0) {
      const depositAmount = calculateDepositAmount(
        proposal.totalValue,
        proposal.paymentTerms.depositPercent
      );
      createdChargesList = await financeService.createChargesWithSplit({
        companyId: proposal.companyId,
        clientId: createdClient.id,
        clientName: finalClientName,
        clientWhatsapp: finalWhatsapp,
        eventId: createdEvent.id,
        eventTitle: createdEvent.title,
        description: `Sinal ${proposal.paymentTerms.depositPercent}% · ${createdEvent.title}`,
        method: 'PIX',
        totalAmount: depositAmount,
        firstDueDate: '2026-12-10',
        isInstallment: false,
      });
      generatedChargeId = createdChargesList[0]?.id;
    }

    // 6. If Jurídico is active, automatically generate a Draft Contract ready for review
    let generatedContractId: string | undefined;
    const juridicoActive = await storageService.isAddonEnabledForCompany(
      proposal.companyId,
      'juridico'
    );
    if (juridicoActive) {
      const company = await storageService.getCompanyById(proposal.companyId);
      const template = SYSTEM_CONTRACT_TEMPLATES[0];
      if (company && template) {
        const variablesMap = buildContractVariablesMap({
          company,
          client: createdClient,
          event: createdEvent,
          eventCharges: createdChargesList,
          currentDateIso: REFERENCE_DATE_ISO,
          overrideTotalValue: proposal.totalValue,
        });
        const body = interpolateContractTemplate(template.body, variablesMap);
        const draftContract = await juridicoService.createContract({
          companyId: company.id,
          companyDisplayName: getCompanyDisplayName(company),
          companyLegalName: resolveCompanyLegalName(company),
          companyDocument: getCompanyDocument(company),
          companyCityState: company.cityState,
          templateId: template.id,
          templateTitle: template.title,
          clientId: createdClient.id,
          clientName: createdClient.name,
          clientDocument: createdClient.document || finalDocument,
          clientEmail: createdClient.email,
          clientWhatsapp: createdClient.whatsapp,
          eventId: createdEvent.id,
          eventTitle: createdEvent.title,
          eventDate: createdEvent.date,
          eventVenue: createdEvent.venue,
          eventGuests: createdEvent.guests,
          totalValue: proposal.totalValue,
          paymentSummary: variablesMap['{{resumo_parcelas}}'],
          title: `Contrato de Buffet · ${createdEvent.title}`,
          body,
          sendForSignature: false, // Rascunho para revisão antes do envio!
        });
        generatedContractId = draftContract.id;
      }
    }

    const updatedProposal: CommercialProposal = {
      ...proposal,
      clientName: finalClientName,
      clientWhatsapp: finalWhatsapp,
      clientEmail: finalEmail || proposal.clientEmail,
      status: 'APROVADA',
      approvedAt: now,
      approvedClientId: createdClient.id,
      approvedEventId: createdEvent.id,
      portalToken,
      generatedChargeId,
      generatedContractId,
      updatedAt: now,
    };

    db.proposals[idx] = updatedProposal;
    writeDb(db);
    return { ...updatedProposal, items: updatedProposal.items.map((i) => ({ ...i })) };
  },

  async ensurePortalForEvent(input: {
    company: Company;
    eventId: string;
    clientId: string;
    clientName: string;
  }): Promise<EventPortalRecord> {
    await delay(25);
    const db = readDb();
    const existing = db.portals.find((p) => p.eventId === input.eventId);
    if (existing) {
      return { ...existing, guestsList: existing.guestsList.map((g) => ({ ...g })) };
    }
    const created: EventPortalRecord = {
      token: generateToken('portal'),
      companyId: input.company.id,
      companyDisplayName: getCompanyDisplayName(input.company),
      companyWhatsapp: input.company.whatsapp,
      companyCityState: input.company.cityState,
      eventId: input.eventId,
      clientId: input.clientId,
      clientName: input.clientName,
      guestsList: [],
      updatedAt: new Date().toISOString(),
    };
    db.portals = [created, ...db.portals];
    writeDb(db);
    return { ...created };
  },

  async getPublicPortalSnapshotByToken(
    token: string
  ): Promise<PublicPortalSnapshot | null> {
    const normalized = decodeURIComponent(token.trim());
    if (!normalized) return null;
    if (isCloudflareApiConfigured()) {
      return apiClient.getPublicPortal(normalized);
    }
    await delay(30);
    const db = readDb();
    const portal = db.portals.find((p) => p.token === normalized);
    if (!portal) return null;

    const event = await storageService.getEventById(portal.eventId);
    if (!event) return null;

    const [financeData, legalData] = await Promise.all([
      financeService.getCompanyFinanceData(portal.companyId),
      juridicoService.getCompanyLegalData(portal.companyId),
    ]);

    const eventCharges = financeData.charges.filter((c) => c.eventId === event.id);
    const eventContracts = legalData.contracts.filter((c) => c.eventId === event.id);
    const eventAddenda = legalData.addenda.filter((a) => a.eventId === event.id);

    return {
      portal: { ...portal, guestsList: portal.guestsList.map((g) => ({ ...g })) },
      event: {
        id: event.id,
        title: event.title,
        eventType: event.eventType,
        date: event.date,
        guests: event.guests,
        venue: event.venue,
        estimatedValue: event.estimatedValue,
        status: event.status,
      },
      charges: eventCharges,
      contracts: eventContracts,
      addenda: eventAddenda,
    };
  },

  async upsertPortalGuest(
    token: string,
    guest: {
      id?: string;
      name: string;
      kind: GuestKind;
      dietaryNotes?: string;
      confirmed: boolean;
    }
  ): Promise<{ portal: EventPortalRecord; updatedEventGuestsCount: number }> {
    const normalized = decodeURIComponent(token.trim());
    if (isCloudflareApiConfigured()) {
      const updated = await apiClient.upsertPublicPortalGuest(normalized, guest);
      const snapshot = await apiClient.getPublicPortal(normalized);
      if (!snapshot) throw new Error('Portal do evento não encontrado.');
      return {
        portal: { ...snapshot.portal, guestsList: updated.guestsList },
        updatedEventGuestsCount: updated.updatedEventGuestsCount,
      };
    }
    await delay(40);
    const db = readDb();
    const idx = db.portals.findIndex((p) => p.token === normalized);
    if (idx === -1) throw new Error('Portal do evento não encontrado.');

    const current = db.portals[idx];
    const now = new Date().toISOString();
    let nextGuestsList: PortalGuest[];

    if (guest.id) {
      nextGuestsList = current.guestsList.map((g) =>
        g.id === guest.id
          ? {
              ...g,
              name: guest.name.trim(),
              kind: guest.kind,
              dietaryNotes: guest.dietaryNotes?.trim() || undefined,
              confirmed: guest.confirmed,
            }
          : g
      );
    } else {
      const created: PortalGuest = {
        id: `pg-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        name: guest.name.trim(),
        kind: guest.kind,
        dietaryNotes: guest.dietaryNotes?.trim() || undefined,
        confirmed: guest.confirmed,
      };
      nextGuestsList = [created, ...current.guestsList];
    }

    const updatedPortal: EventPortalRecord = {
      ...current,
      guestsList: nextGuestsList,
      updatedAt: now,
    };
    db.portals[idx] = updatedPortal;
    writeDb(db);

    // Sync guest counter directly to the Event inside the buffet system
    const updatedEvent = await storageService.updateEvent(current.eventId, {
      guests: nextGuestsList.length,
    });

    return {
      portal: { ...updatedPortal, guestsList: nextGuestsList.map((g) => ({ ...g })) },
      updatedEventGuestsCount: updatedEvent.guests,
    };
  },

  async removePortalGuest(
    token: string,
    guestId: string
  ): Promise<{ portal: EventPortalRecord; updatedEventGuestsCount: number }> {
    const normalized = decodeURIComponent(token.trim());
    if (isCloudflareApiConfigured()) {
      const updated = await apiClient.removePublicPortalGuest(normalized, guestId);
      const snapshot = await apiClient.getPublicPortal(normalized);
      if (!snapshot) throw new Error('Portal do evento não encontrado.');
      return {
        portal: { ...snapshot.portal, guestsList: updated.guestsList },
        updatedEventGuestsCount: updated.updatedEventGuestsCount,
      };
    }
    await delay(35);
    const db = readDb();
    const idx = db.portals.findIndex((p) => p.token === normalized);
    if (idx === -1) throw new Error('Portal do evento não encontrado.');

    const current = db.portals[idx];
    const nextGuestsList = current.guestsList.filter((g) => g.id !== guestId);
    const updatedPortal: EventPortalRecord = {
      ...current,
      guestsList: nextGuestsList,
      updatedAt: new Date().toISOString(),
    };
    db.portals[idx] = updatedPortal;
    writeDb(db);

    const updatedEvent = await storageService.updateEvent(current.eventId, {
      guests: nextGuestsList.length,
    });

    return {
      portal: { ...updatedPortal, guestsList: nextGuestsList.map((g) => ({ ...g })) },
      updatedEventGuestsCount: updatedEvent.guests,
    };
  },
};
