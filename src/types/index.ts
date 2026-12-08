export type UserRole = 'CLIENT' | 'MENTOR_ADMIN';

export type CompanyType = 'PF' | 'PJ';

export type TaxRegime = 'MEI' | 'SIMPLES_NACIONAL' | 'LUCRO_PRESUMIDO';

export type CoreRouteId =
  | 'dashboard'
  | 'clientes-eventos'
  | 'mentoria'
  | 'empresas'
  | 'loja-modulos'
  | 'configuracoes';

export type AddonModuleId =
  | 'financeiro'
  | 'juridico'
  | 'comercial'
  | 'operacional'
  | 'equipe'
  | 'acervo';

export type ModuleKey = AddonModuleId;

export type AdminRouteId = 'torre-mentor';

export type AppRouteId = CoreRouteId | AddonModuleId | AdminRouteId;

export interface User {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  mustChangePassword: boolean;
  avatarUrl?: string;
  createdAt: string;
}

export interface Company {
  id: string;
  ownerUserId: string;
  type: CompanyType;
  // PF fields
  fullName?: string;
  cpf?: string;
  commercialName?: string;
  // PJ fields
  legalName?: string;
  tradeName?: string;
  cnpj?: string;
  taxRegime?: TaxRegime;
  // Common fields
  whatsapp: string;
  cityState: string;
  pixKey: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Client {
  id: string;
  companyId: string;
  name: string;
  whatsapp: string;
  email: string;
  document?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export type EventType =
  | 'Casamento'
  | 'Corporativo'
  | 'Aniversário'
  | 'Formatura'
  | 'Batizado'
  | 'Confraternização'
  | 'Outro';

export type EventStatus =
  | 'ORCAMENTO'
  | 'CONFIRMADO'
  | 'EM_PRODUCAO'
  | 'CONCLUIDO'
  | 'CANCELADO';

export interface EventItem {
  id: string;
  companyId: string;
  clientId: string;
  title: string;
  eventType: EventType;
  date: string; // YYYY-MM-DD
  guests: number;
  venue: string;
  estimatedValue: number;
  status: EventStatus;
  createdAt: string;
  updatedAt: string;
}

export interface ModulePlannedTab {
  id: string;
  label: string;
  description: string;
  deliverables: string[];
}

export interface ModuleDefinition {
  id: AddonModuleId | CoreRouteId;
  name: string;
  shortName: string;
  category: 'CORE' | 'ADDON';
  tagline: string;
  description: string;
  monthlyPrice: number;
  benefits: string[];
  outcomeMetric: string;
  plannedTabs: ModulePlannedTab[];
}

export type ModuleConfig = ModuleDefinition;

export interface SubscriptionState {
  planName: string;
  status: 'ATIVA' | 'TRIAL' | 'PENDENTE';
  renewalDate: string;
  enabledAddons: Record<AddonModuleId, boolean>;
}

export interface ClientAccount {
  id: string;
  ownerName: string;
  email: string;
  companyName: string;
  companyType: CompanyType;
  cityState: string;
  subscriptionStatus: 'ATIVA' | 'TRIAL' | 'ATRASADA' | 'SUSPENSA' | 'PENDENTE_PRIMEIRO_ACESSO';
  planName: string;
  mrr: number;
  mentorshipProgress: number;
  enabledAddons: AddonModuleId[];
  provisionalPassword?: string;
  createdAt: string;
}

export interface UpcomingEventItem {
  id: string;
  title: string;
  clientName: string;
  date: string;
  guests: number;
  value: number;
  status: EventStatus;
}

export interface ReceivableItem {
  id: string;
  description: string;
  dueDate: string;
  amount: number;
  method: 'Pix' | 'Boleto' | 'Cartão';
  status: 'A_VENCER' | 'PAGO' | 'ATRASADO';
}

export interface DashboardSnapshot {
  monthlyRevenue: number;
  revenueGrowthPercent: number;
  upcomingEventsCount: number;
  nextEventDateLabel: string;
  receivablesTotal: number;
  receivablesOverdueCount: number;
  mentorshipProgressPercent: number;
  mentorshipStageLabel: string;
  upcomingEvents: UpcomingEventItem[];
  receivables: ReceivableItem[];
}

export interface MentorshipTrackModule {
  id: string;
  order: string;
  title: string;
  summary: string;
  lessonsCount: number;
  durationLabel: string;
  thresholdPercent: number;
}

export interface MentorMeeting {
  id: string;
  title: string;
  dateLabel: string;
  timeLabel: string;
  format: 'Ao Vivo em Grupo' | '1:1 Estratégica' | 'Hotseat Financeiro';
  mentorName: string;
  topic: string;
}

export interface ActionPlanItem {
  id: string;
  pillar: 'Gestão & Margem' | 'Comercial & Ticket' | 'Operação & Escala' | 'Jurídico & Blindagem';
  title: string;
  dueLabel: string;
  completed: boolean;
}

export interface MentorshipPlaybook {
  id: string;
  pillar: ActionPlanItem['pillar'];
  title: string;
  summary: string;
  formatLabel: string;
}

export interface MentorshipCatalog {
  modules: MentorshipTrackModule[];
  playbooks: MentorshipPlaybook[];
  defaultActionTasks: ActionPlanItem[];
}

export interface NotificationItem {
  id: string;
  title: string;
  detail: string;
  timestamp: string;
  read: boolean;
  targetRoute?: AppRouteId;
}

export type ToastVariant = 'success' | 'error' | 'info' | 'warning';

export interface ToastMessage {
  id: string;
  title: string;
  description?: string;
  variant: ToastVariant;
}
