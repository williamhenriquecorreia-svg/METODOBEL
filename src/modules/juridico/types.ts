export type JuridicoTabId = 'contratos' | 'gerador' | 'aditivos' | 'modelos';

export type ContractStatus =
  | 'RASCUNHO'
  | 'AGUARDANDO_ASSINATURA'
  | 'ASSINADO'
  | 'CANCELADO';

export type TemplateCategory =
  | 'BUFFET_EVENTOS'
  | 'LOCACAO_ESPACO'
  | 'FREELANCER'
  | 'DISTRATO_REAGENDAMENTO'
  | 'PERSONALIZADO';

export type AddendumCategory =
  | 'CONVIDADOS_EXTRAS'
  | 'HORAS_EXTRAS'
  | 'ILHA_OPEN_BAR'
  | 'OUTRO';

export type SignatureProviderName = 'SANDBOX_BEL' | 'ZAPSIGN' | 'AUTENTIQUE' | 'CLICKSIGN';

export interface SignatureCertificate {
  signerName: string;
  signerCpf: string;
  signedAt: string; // ISO timestamp
  sha256Hash: string;
  signatureImageBase64: string;
  acceptedTerms: boolean;
  providerName: SignatureProviderName;
  providerDocumentId: string;
  userAgentSummary?: string;
}

export interface ContractTemplate {
  id: string;
  companyId: string | null; // null = Biblioteca padrão Método B.E.L disponível a todas as empresas
  title: string;
  category: TemplateCategory;
  description: string;
  body: string;
  isSystemDefault: boolean;
  updatedAt: string;
}

export interface LegalContract {
  id: string;
  companyId: string;
  companyDisplayName: string;
  companyLegalName: string;
  companyDocument: string;
  companyCityState: string;
  code: string;
  templateId: string;
  templateTitle: string;
  clientId: string;
  clientName: string;
  clientPersonType?: 'PF' | 'PJ';
  clientLegalName?: string;
  clientDocument: string;
  clientEmail: string;
  clientWhatsapp: string;
  eventId: string;
  eventTitle: string;
  eventDate: string; // YYYY-MM-DD
  eventVenue: string;
  eventGuests: number;
  totalValue: number;
  paymentSummary: string;
  title: string;
  body: string;
  status: ContractStatus;
  signatureToken: string;
  providerDocumentId?: string;
  isTestData?: boolean;
  testBatchId?: string;
  testKind?: 'PF' | 'PJ';
  createdAt: string;
  updatedAt: string;
  sentAt?: string;
  signatureCertificate?: SignatureCertificate;
}

export interface ContractAddendum {
  id: string;
  companyId: string;
  companyDisplayName: string;
  companyLegalName: string;
  companyDocument: string;
  companyCityState: string;
  contractId: string;
  contractCode: string;
  contractTitle: string;
  clientId: string;
  clientName: string;
  clientDocument: string;
  clientWhatsapp: string;
  eventId: string;
  eventTitle: string;
  eventDate: string;
  eventVenue: string;
  number: number;
  title: string;
  category: AddendumCategory;
  description: string;
  additionalValue: number;
  body: string;
  status: 'RASCUNHO' | 'AGUARDANDO_ASSINATURA' | 'ASSINADO' | 'CANCELADO';
  signatureToken: string;
  providerDocumentId?: string;
  generatedChargeId?: string;
  createdAt: string;
  signatureCertificate?: SignatureCertificate;
}

export interface PublicSignableDocument {
  kind: 'CONTRACT' | 'ADDENDUM';
  id: string;
  code: string;
  title: string;
  companyDisplayName: string;
  companyLegalName: string;
  companyDocument: string;
  companyCityState: string;
  clientName: string;
  clientDocument: string;
  eventTitle: string;
  eventDate: string;
  eventVenue: string;
  eventGuests?: number;
  totalValue: number;
  body: string;
  status: ContractStatus;
  signatureToken: string;
  providerDocumentId?: string;
  createdAt: string;
  signatureCertificate?: SignatureCertificate;
  parentContractCode?: string;
}
