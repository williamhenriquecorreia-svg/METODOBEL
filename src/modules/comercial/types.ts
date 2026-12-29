import type { EventStatus, EventType } from '../../types';
import type { FinancialCharge } from '../financeiro/types';
import type { ContractAddendum, LegalContract } from '../juridico/types';

export type ComercialTabId = 'funil' | 'construtor' | 'propostas';

export type LeadStage =
  | 'NOVO_LEAD'
  | 'CONTATO_QUALIFICACAO'
  | 'DEGUSTACAO_AGENDADA'
  | 'PROPOSTA_ENVIADA'
  | 'EM_NEGOCIACAO'
  | 'FECHADO_GANHO'
  | 'PERDIDO';

export type LeadTemperature = 'QUENTE' | 'MORNO' | 'FRIO';

export interface CrmLead {
  id: string;
  companyId: string;
  clientName: string;
  whatsapp: string;
  email?: string;
  eventType: EventType;
  desiredDate: string; // YYYY-MM-DD
  guests: number;
  venue?: string;
  estimatedValue: number;
  temperature: LeadTemperature;
  stage: LeadStage;
  notes?: string;
  linkedProposalId?: string;
  convertedClientId?: string;
  convertedEventId?: string;
  isTestData?: boolean;
  testBatchId?: string;
  testKind?: 'PF' | 'PJ';
  createdAt: string;
  updatedAt: string;
}

export type ProposalItemCategory =
  | 'CARDAPIO'
  | 'BEBIDAS'
  | 'EQUIPE'
  | 'DECORACAO'
  | 'OUTRO';

export type ProposalItemBillingMode = 'POR_CONVIDADO' | 'VALOR_FIXO';

export interface ProposalLineItem {
  id: string;
  name: string;
  category: ProposalItemCategory;
  billingMode: ProposalItemBillingMode;
  unitPrice: number;
  quantity?: number;
  description?: string;
}

export interface ProposalPaymentTerms {
  depositPercent: number;
  installments: number;
  notes?: string;
}

export type ProposalStatus = 'RASCUNHO' | 'ENVIADA' | 'APROVADA' | 'EXPIRADA';

export interface CommercialProposal {
  id: string;
  code: string;
  companyId: string;
  companyDisplayName: string;
  companyCityState: string;
  companyWhatsapp: string;
  leadId?: string;
  clientName: string;
  clientWhatsapp: string;
  clientEmail?: string;
  eventType: EventType;
  eventDate: string; // YYYY-MM-DD
  eventVenue: string;
  guests: number;
  validUntil: string; // YYYY-MM-DD
  title: string;
  introNote?: string;
  items: ProposalLineItem[];
  paymentTerms: ProposalPaymentTerms;
  perGuestValue: number;
  totalValue: number;
  status: ProposalStatus;
  publicToken: string;
  approvedAt?: string;
  approvedClientId?: string;
  approvedEventId?: string;
  portalToken?: string;
  generatedChargeId?: string;
  generatedContractId?: string;
  isTestData?: boolean;
  testBatchId?: string;
  testKind?: 'PF' | 'PJ';
  createdAt: string;
  updatedAt: string;
}

export type GuestKind = 'ADULTO' | 'CRIANCA';

export interface PortalGuest {
  id: string;
  name: string;
  kind: GuestKind;
  dietaryNotes?: string;
  confirmed: boolean;
}

export interface EventPortalRecord {
  token: string;
  companyId: string;
  companyDisplayName: string;
  companyWhatsapp: string;
  companyCityState: string;
  eventId: string;
  clientId: string;
  clientName: string;
  guestsList: PortalGuest[];
  updatedAt: string;
}

export interface PublicPortalSnapshot {
  portal: EventPortalRecord;
  event: {
    id: string;
    title: string;
    eventType: EventType;
    date: string;
    guests: number;
    venue: string;
    estimatedValue: number;
    status: EventStatus;
  };
  charges: FinancialCharge[];
  contracts: LegalContract[];
  addenda: ContractAddendum[];
}

export interface FunnelMetricsSummary {
  totalLeads: number;
  activePipelineValue: number;
  wonValue: number;
  conversionRatePercent: number;
  averageTicket: number;
}
