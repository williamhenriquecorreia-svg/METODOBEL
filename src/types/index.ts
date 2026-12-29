export type UserRole = 'founder' | 'master_admin' | 'client' | 'team_member';

export const FOUNDER_EMAIL = 'willian.correia@buffetech.com.br';

export function normalizeUserRole(role: unknown, email?: string): UserRole {
  if (typeof email === 'string' && email.trim().toLowerCase() === FOUNDER_EMAIL) {
    return 'founder';
  }
  if (typeof role !== 'string') return 'client';
  const normalized = role.trim().toLowerCase();
  if (normalized === 'founder') return 'founder';
  if (normalized === 'master_admin' || normalized === 'mentor_admin' || normalized === 'admin') {
    return 'master_admin';
  }
  if (
    normalized === 'team_member' ||
    normalized === 'staff' ||
    normalized === 'operacional' ||
    normalized === 'equipe'
  ) {
    return 'team_member';
  }
  return 'client';
}

export function isFounderRole(role: unknown, email?: string): boolean {
  return normalizeUserRole(role, email) === 'founder';
}

export function isAdminRole(role: unknown, email?: string): boolean {
  const resolved = normalizeUserRole(role, email);
  return resolved === 'founder' || resolved === 'master_admin';
}

export function isTeamMemberRole(role: unknown, email?: string): boolean {
  return normalizeUserRole(role, email) === 'team_member';
}

export function canUserDeleteCompany(
  user: { id?: string; role?: unknown; email?: string } | null | undefined,
  company: { ownerUserId?: string }
): boolean {
  if (!user) return false;
  if (isTeamMemberRole(user.role, user.email)) return false;
  if (isAdminRole(user.role, user.email)) return true;
  return Boolean(user.id && company.ownerUserId && user.id === company.ownerUserId);
}

export function getUserRoleLabel(role: unknown, email?: string): string {
  const resolved = normalizeUserRole(role, email);
  if (resolved === 'founder') return 'Fundador';
  if (resolved === 'master_admin') return 'Admin Mestre';
  if (resolved === 'team_member') return 'Equipe Operacional';
  return 'Dono de Buffet';
}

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

export type AuthStage =
  | 'UNAUTHENTICATED'
  | 'ONBOARDING'
  | 'TOTP_CHALLENGE'
  | 'RECOVERY_CODES'
  | 'AUTHENTICATED';

export interface PendingAuthSteps {
  mustChangePassword: boolean;
  mustSetupTotp: boolean;
}

export interface TotpSetupPayload {
  issuer: string;
  account: string;
  manualSecret: string;
  otpauthUri: string;
}

export interface TotpRotationStartPayload extends TotpSetupPayload {
  rotationToken: string;
}

export interface EmailDeliveryEvent {
  id: string;
  recipientEmail: string;
  emailType: string;
  status: 'SENT' | 'PENDING_CONFIG' | 'FAILED';
  detail: string;
  createdAt: string;
}

export interface EmailDeliveryStatusSummary {
  emailConfigured: boolean;
  pendingCount: number;
  recentEvents: EmailDeliveryEvent[];
}

export type RobotChallengeAction = 'login' | 'forgot-password';

export interface RobotChallengeEnvelope {
  challengeId: string;
  nonce: string;
  action: RobotChallengeAction;
  difficulty: number;
  expiresAt: string;
  expiresInSeconds: number;
  signature: string;
}

export interface RobotProofSubmission {
  challengeId: string;
  nonce: string;
  difficulty: number;
  expiresAt: string;
  signature: string;
  counter: number;
  honeypot?: string;
  elapsedMs?: number;
}

export interface ConfigDiagnosticItem {
  key:
    | 'ROBOT_VERIFICATION'
    | 'JWT_SECRET'
    | 'TOTP_ENCRYPTION_KEY'
    | 'EMAIL_PROVIDER'
    | 'EMAIL_API_KEY'
    | 'EMAIL_FROM'
    | 'APP_URL';
  label: string;
  category: 'SEGURANCA' | 'EMAIL' | 'DOMINIO';
  status: 'CONFIGURED' | 'PENDING';
  required: boolean;
  modeLabel?: string;
  warning?: string;
  cloudflarePath: string;
  instruction: string;
}

export interface InitialPasswordVarDiagnostic {
  key: 'INITIAL_ADMIN_PASSWORD' | 'INITIAL_MASTER_ADMIN_PASSWORD';
  targetEmail: string;
  roleLabel: string;
  varPresent: boolean;
  accountExists: boolean;
  firstAccessCompleted: boolean;
  canRemove: boolean;
  needsSetupToCreateAccount: boolean;
}

export interface AdminConfigDiagnostics {
  items: ConfigDiagnosticItem[];
  initialPasswordVars: InitialPasswordVarDiagnostic[];
  summary: {
    configuredCount: number;
    totalCount: number;
    hasCriticalPending: boolean;
    removableInitialVarsCount: number;
  };
}

export type TrustedDeviceTrustMode = 'none' | '30_days' | 'permanent';

export interface TrustedDeviceRecord {
  id: string;
  deviceLabel: string;
  trustMode: '30_days' | 'permanent';
  createdAt: string;
  lastUsedAt: string;
  expiresAt: string | null;
  isCurrent: boolean;
}

export type TestAdminValidity = '7d' | '30d' | '90d' | 'none';

export type TestAdminStatus =
  | 'ATIVO'
  | 'EXPIRADO'
  | 'DESATIVADO'
  | 'PENDENTE_PRIMEIRO_ACESSO';

export interface TestAdminAccountSummary {
  id: string;
  tenantId: string;
  name: string;
  email: string;
  role: UserRole;
  isTest: boolean;
  testExpiresAt: string | null;
  testCreatedBy?: string | null;
  subscriptionStatus: string;
  mustChangePassword: boolean;
  totpEnabled: boolean;
  firstAccessCompleted: boolean;
  status: TestAdminStatus;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt?: string;
}

export interface TestAdminInventorySnapshot {
  testAdmins: TestAdminAccountSummary[];
  adminInventory: TestAdminAccountSummary[];
}

export interface User {
  id: string;
  tenantId?: string;
  name: string;
  email: string;
  role: UserRole;
  mustChangePassword: boolean;
  totpEnabled?: boolean;
  totpActivatedAt?: string;
  isTest?: boolean;
  testExpiresAt?: string | null;
  avatarUrl?: string;
  createdAt: string;
}

export interface AdminAccountSummary {
  id: string;
  tenantId: string;
  name: string;
  email: string;
  role: UserRole;
  phone?: string;
  companyName?: string;
  mustChangePassword: boolean;
  tempPasswordExpiresAt?: string;
  totpEnabled?: boolean;
  isTest?: boolean;
  testExpiresAt?: string | null;
  lastLoginAt?: string | null;
  subscriptionStatus: string;
  planName: string;
  tokenVersion?: number;
  createdAt: string;
  updatedAt?: string;
}

export interface AdminAuditLogEntry {
  id: string;
  actorUserId: string;
  actorEmail: string;
  actorRole: string;
  action: string;
  targetUserId?: string | null;
  targetEmail?: string | null;
  detail: string;
  createdAt: string;
}

export interface SoberaniaSnapshot {
  founder: {
    id: string;
    tenantId: string;
    name: string;
    email: string;
    role: 'founder';
    createdAt: string;
  };
  masterAdmins: AdminAccountSummary[];
  allAccounts: AdminAccountSummary[];
  auditLogs: AdminAuditLogEntry[];
  emailDeliveryStatus?: EmailDeliveryStatusSummary;
  configDiagnostics?: AdminConfigDiagnostics;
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
  deletedAt?: string;
  deletedBy?: string;
  purgeAfter?: string;
  purgedAt?: string;
  isTestData?: boolean;
  testBatchId?: string;
  testKind?: 'PF' | 'PJ';
  createdAt: string;
  updatedAt: string;
}

export interface CompanyLinkCounts {
  upcomingEvents: number;
  completedEvents: number;
  clients: number;
  openCharges: number;
  contracts: number;
  inventoryItems: number;
}

export interface CompanyDeletionBlocker {
  key: 'CONFIRMED_UPCOMING_EVENTS' | 'OPEN_CHARGES' | 'ACTIVE_CONTRACTS';
  label: string;
  count: number;
}

export interface CompanyDeletionPreview {
  companyId: string;
  displayName: string;
  alreadyDeleted: boolean;
  canDelete: boolean;
  counts: CompanyLinkCounts;
  blockers: CompanyDeletionBlocker[];
}

export interface DeleteCompanyConfirmPayload {
  typedCompanyName: string;
  acknowledged: boolean;
  totpCode: string;
}

export interface DeletedCompanyAdminRecord {
  id: string;
  tenantId: string;
  ownerId: string;
  ownerName: string;
  ownerEmail: string;
  type: CompanyType;
  displayName: string;
  cityState: string;
  deletedAt: string;
  deletedBy: string;
  purgeAfter: string;
  purgedAt?: string;
  daysRemaining: number;
  isExpired: boolean;
  counts: CompanyLinkCounts;
}

export interface Client {
  id: string;
  companyId: string;
  name: string;
  personType?: CompanyType;
  legalName?: string;
  whatsapp: string;
  email: string;
  document?: string;
  address?: string;
  notes?: string;
  isTestData?: boolean;
  testBatchId?: string;
  testKind?: 'PF' | 'PJ';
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
  isTestData?: boolean;
  testBatchId?: string;
  testKind?: 'PF' | 'PJ';
  createdAt: string;
  updatedAt: string;
}

export type DataOriginFilter = 'REAL' | 'TEST_PF' | 'TEST_PJ' | 'ALL';

export interface TestDataOperationCounts {
  companyId: string | null;
  companyName: string;
  clients: number;
  clientsPF: number;
  clientsPJ: number;
  events: number;
  charges: number;
  expenses: number;
  contracts: number;
  proposals: number;
  inventoryItems: number;
  freelancers: number;
  total: number;
}

export interface TestDataOperationKpis {
  eventsCount: number;
  activeEventsCount: number;
  estimatedEventsValue: number;
  chargesGrossTotal: number;
  chargesPaidTotal: number;
  chargesPendingTotal: number;
  chargesOverdueTotal: number;
  expensesTotal: number;
  proposalsTotalValue: number;
  proposalsApprovedValue: number;
}

export interface TestDataStatusSummary {
  exists: boolean;
  batchId: string | null;
  createdAt: string | null;
  markedTables: string[];
  byOperation: {
    pf: TestDataOperationCounts;
    pj: TestDataOperationCounts;
  };
  byModule: {
    companies: number;
    clients: number;
    events: number;
    charges: number;
    expenses: number;
    contracts: number;
    proposals: number;
    inventoryItems: number;
    freelancers: number;
  };
  totalMarkedRecords: number;
  kpis: {
    pf: TestDataOperationKpis;
    pj: TestDataOperationKpis;
  };
}

export interface TestDataClientBundle {
  batchId: string;
  companies: Company[];
  clients: Client[];
  events: EventItem[];
  charges: Array<Record<string, unknown>>;
  expenses: Array<Record<string, unknown>>;
  contracts: Array<Record<string, unknown>>;
  leads: Array<Record<string, unknown>>;
  proposals: Array<Record<string, unknown>>;
  ingredients: Array<Record<string, unknown>>;
  recipes: Array<Record<string, unknown>>;
  freelancers: Array<Record<string, unknown>>;
  assets: Array<Record<string, unknown>>;
}

export interface TestDataRemovedByTable {
  companies: number;
  clients: number;
  events: number;
  charges: number;
  expenses: number;
  contracts: number;
  proposals: number;
  inventory_items: number;
  freelancers: number;
}

export interface TestDataDeletionResult {
  ok: boolean;
  deleted: boolean;
  totalRemoved: number;
  removedByTable: TestDataRemovedByTable;
  status: TestDataStatusSummary;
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
  tenantId?: string;
  role?: UserRole;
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
  totpEnabled?: boolean;
  mustChangePassword?: boolean;
  tempPasswordExpiresAt?: string;
  isTest?: boolean;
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
