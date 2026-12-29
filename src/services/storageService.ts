import { BRAND_CONFIG } from '../config/brand';
import {
  FOUNDER_EMAIL,
  isAdminRole,
  isFounderRole,
  isTeamMemberRole,
  normalizeUserRole,
  type ActionPlanItem,
  type AddonModuleId,
  type AdminAccountSummary,
  type AdminAuditLogEntry,
  type AdminConfigDiagnostics,
  type Client,
  type ClientAccount,
  type Company,
  type CompanyDeletionBlocker,
  type CompanyDeletionPreview,
  type CompanyLinkCounts,
  type DeleteCompanyConfirmPayload,
  type DeletedCompanyAdminRecord,
  type EmailDeliveryEvent,
  type EmailDeliveryStatusSummary,
  type EventItem,
  type MentorshipCatalog,
  type MentorshipPlaybook,
  type MentorshipTrackModule,
  type NotificationItem,
  type PendingAuthSteps,
  type RobotProofSubmission,
  type SoberaniaSnapshot,
  type SubscriptionState,
  type TestAdminAccountSummary,
  type TestAdminInventorySnapshot,
  type TestAdminStatus,
  type TestAdminValidity,
  type TotpSetupPayload,
  type TrustedDeviceRecord,
  type TrustedDeviceTrustMode,
  type User,
  type UserRole,
} from '../types';
import { getCompanyDisplayName } from '../utils/formatters';
import {
  buildOtpAuthUriClient,
  generateRecoveryCodesClient,
  generateTotpSecretClient,
  normalizeRecoveryCodeClient,
  sha256HexClient,
  verifyTotpCodeClient,
} from '../utils/totpClient';
import {
  ADDON_MODULE_IDS,
  DEFAULT_SUBSCRIPTION,
  SEED_ACTION_PLAN,
  SEED_MENTORSHIP_MODULES,
  SEED_MENTORSHIP_PLAYBOOKS,
} from './seedData';
import {
  ApiClientError,
  apiClient,
  isCloudflareApiConfigured,
  type RemoteAdminUser,
} from './apiClient';

const STORAGE_KEY = 'buffetech_workspace_state_v5';
const LEGACY_STORAGE_KEYS = ['metodo_bel_saas_state_v2'];
const CURRENT_SCHEMA_VERSION = 6;

const FOUNDER_LOCAL_ID = 'usr-founder-william';
const FOUNDER_LOCAL_TENANT_ID = 'tenant-founder-william';
// Precomputed PBKDF2-SHA-256 (100,000 iterations) hash for local-preview fallback only — zero plaintext passwords.
const FOUNDER_LOCAL_PASSWORD_HASH =
  'pbkdf2_sha256$100000$s7tXJU2Q2AtWBrXgktDLEg$YO76OS5NJEdV85W8uCgRA_q36EiwNDciuD-tZThzFQA';

const MASTER_ADMIN_LOCAL_ID = 'usr-master-admin-buffetech';
const MASTER_ADMIN_LOCAL_TENANT_ID = 'tenant-master-admin-buffetech';
const MASTER_ADMIN_LOCAL_EMAIL = 'adm.mestre@buffetech.com.br';
// Precomputed PBKDF2-SHA-256 (100,000 iterations) hash for local-preview fallback only — zero plaintext passwords.
const MASTER_ADMIN_LOCAL_PASSWORD_HASH =
  'pbkdf2_sha256$100000$P7-Blsr6d3c-8hHI0G7Ttw$io5438pKRXuyg_O3zmDFpkO-AV2pYq9nK38FueC_o_s';

export interface StoredCredential {
  id: string;
  tenantId: string;
  name: string;
  email: string;
  passwordHash: string;
  role: UserRole;
  phone?: string;
  companyName?: string;
  subscriptionStatus: 'ATIVA' | 'TRIAL' | 'ATRASADA' | 'SUSPENSA' | 'PENDENTE_PRIMEIRO_ACESSO';
  planName: string;
  mustChangePassword: boolean;
  tempPasswordExpiresAt?: string;
  tempPasswordUsed?: boolean;
  isTest?: boolean;
  testExpiresAt?: string | null;
  testCreatedBy?: string | null;
  lastLoginAt?: string | null;
  totpEnabled?: boolean;
  totpSecret?: string;
  totpPendingSecret?: string;
  totpLastStep?: number;
  recoveryCodeHashes?: string[];
  failedLoginAttempts?: number;
  loginLockedUntil?: string;
  lastResetEmailSentAt?: string;
  tokenVersion: number;
  avatarUrl?: string;
  createdAt: string;
  updatedAt: string;
}

interface PendingAuthSessionLocal {
  userId: string;
  stage: 'ONBOARDING' | 'TOTP_CHALLENGE';
  attempts: number;
  expiresAt: string;
}

interface LocalResetTokenRecord {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: string;
  usedAt?: string;
}

interface LocalTrustedDeviceRecord extends TrustedDeviceRecord {
  userId: string;
}

interface PersistedDatabase {
  schemaVersion: number;
  credentials: StoredCredential[];
  sessionUserId: string | null;
  pendingAuthSession?: PendingAuthSessionLocal | null;
  resetTokens?: LocalResetTokenRecord[];
  trustedDevices?: LocalTrustedDeviceRecord[];
  emailDeliveryEvents?: EmailDeliveryEvent[];
  companiesByUser: Record<string, Company[]>;
  activeCompanyByUser: Record<string, string | null>;
  subscriptionByUser: Record<string, SubscriptionState>;
  actionPlanByUser: Record<string, ActionPlanItem[]>;
  notificationsByUser: Record<string, NotificationItem[]>;
  finalClients: Client[];
  events: EventItem[];
  mentorClients: ClientAccount[];
  mentorshipCatalog: MentorshipCatalog;
  auditLogs: AdminAuditLogEntry[];
}

const textEncoder = new TextEncoder();

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(input: string): Uint8Array<ArrayBuffer> {
  const padded =
    input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (input.length % 4)) % 4);
  const binary = atob(padded);
  const buffer = new ArrayBuffer(binary.length);
  const out = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

async function hashLocalPassword(password: string): Promise<string> {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    textEncoder.encode(password),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );
  const derived = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: 100_000, hash: 'SHA-256' },
    keyMaterial,
    256
  );
  return `pbkdf2_sha256$100000$${bytesToBase64Url(salt)}$${bytesToBase64Url(new Uint8Array(derived))}`;
}

async function verifyLocalPassword(password: string, storedHash: string): Promise<boolean> {
  if (!storedHash) return false;
  const parts = storedHash.split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2_sha256') return false;
  const iterations = Number(parts[1]);
  if (!Number.isInteger(iterations) || iterations < 10_000 || iterations > 100_000) return false;
  try {
    const salt = base64UrlToBytes(parts[2]);
    const expected = base64UrlToBytes(parts[3]);
    const keyMaterial = await crypto.subtle.importKey(
      'raw',
      textEncoder.encode(password),
      { name: 'PBKDF2' },
      false,
      ['deriveBits']
    );
    const derived = new Uint8Array(
      await crypto.subtle.deriveBits(
        { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
        keyMaterial,
        expected.length * 8
      )
    );
    if (derived.length !== expected.length) return false;
    let diff = 0;
    for (let i = 0; i < derived.length; i += 1) {
      diff |= derived[i] ^ expected[i];
    }
    return diff === 0;
  } catch {
    return false;
  }
}

function generateSecureProvisionalPassword(): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnpqrstuvwxyz';
  const digits = '23456789';
  const symbols = '@#$!*';
  const all = upper + lower + digits + symbols;
  const pick = (pool: string, byte: number) => pool[byte % pool.length];
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  const chars = [
    pick(upper, bytes[0]),
    pick(lower, bytes[1]),
    pick(digits, bytes[2]),
    pick(symbols, bytes[3]),
  ];
  for (let i = 4; i < bytes.length; i += 1) chars.push(pick(all, bytes[i]));
  const shuffle = new Uint8Array(chars.length);
  crypto.getRandomValues(shuffle);
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = shuffle[i] % (i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

function generateSecureId(prefix: string): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return `${prefix}-${bytesToBase64Url(bytes)}`;
}

function createFullAddonMap(): Record<AddonModuleId, boolean> {
  return {
    financeiro: true,
    juridico: true,
    comercial: true,
    operacional: true,
    equipe: true,
    acervo: true,
  };
}

function createFounderCredential(now: string): StoredCredential {
  return {
    id: FOUNDER_LOCAL_ID,
    tenantId: FOUNDER_LOCAL_TENANT_ID,
    name: 'Willian Correia (Preview)',
    email: FOUNDER_EMAIL,
    passwordHash: FOUNDER_LOCAL_PASSWORD_HASH,
    role: 'founder',
    subscriptionStatus: 'ATIVA',
    planName: `Preview Local (Teste) · ${BRAND_CONFIG.name}`,
    mustChangePassword: false,
    tokenVersion: 1,
    createdAt: now,
    updatedAt: now,
  };
}

function createMasterAdminCredential(now: string): StoredCredential {
  return {
    id: MASTER_ADMIN_LOCAL_ID,
    tenantId: MASTER_ADMIN_LOCAL_TENANT_ID,
    name: 'Administrador Mestre (Preview)',
    email: MASTER_ADMIN_LOCAL_EMAIL,
    passwordHash: MASTER_ADMIN_LOCAL_PASSWORD_HASH,
    role: 'master_admin',
    subscriptionStatus: 'ATIVA',
    planName: `Preview Local (Teste) · ${BRAND_CONFIG.name}`,
    mustChangePassword: false,
    tokenVersion: 1,
    createdAt: now,
    updatedAt: now,
  };
}

function createInitialDatabase(): PersistedDatabase {
  const now = new Date().toISOString();
  const founder = createFounderCredential(now);
  const masterAdmin = createMasterAdminCredential(now);
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    credentials: [founder, masterAdmin],
    sessionUserId: null,
    pendingAuthSession: null,
    resetTokens: [],
    emailDeliveryEvents: [],
    companiesByUser: {
      [founder.id]: [],
      [masterAdmin.id]: [],
    },
    activeCompanyByUser: {
      [founder.id]: null,
      [masterAdmin.id]: null,
    },
    subscriptionByUser: {
      [founder.id]: {
        planName: founder.planName,
        status: 'ATIVA',
        renewalDate: '',
        enabledAddons: createFullAddonMap(),
      },
      [masterAdmin.id]: {
        planName: masterAdmin.planName,
        status: 'ATIVA',
        renewalDate: '',
        enabledAddons: createFullAddonMap(),
      },
    },
    actionPlanByUser: {
      [founder.id]: SEED_ACTION_PLAN.map((item) => ({ ...item, completed: false })),
      [masterAdmin.id]: SEED_ACTION_PLAN.map((item) => ({ ...item, completed: false })),
    },
    notificationsByUser: {
      [founder.id]: [],
      [masterAdmin.id]: [],
    },
    finalClients: [],
    events: [],
    mentorClients: [],
    mentorshipCatalog: {
      modules: SEED_MENTORSHIP_MODULES.map((m) => ({ ...m })),
      playbooks: SEED_MENTORSHIP_PLAYBOOKS.map((p) => ({ ...p })),
      defaultActionTasks: SEED_ACTION_PLAN.map((a) => ({ ...a, completed: false })),
    },
    auditLogs: [],
  };
}

function isLegacyDemoCompany(company: Company): boolean {
  const legal = (company.legalName || '').toUpperCase();
  const trade = (company.tradeName || '').toUpperCase();
  const commercial = (company.commercialName || '').toUpperCase();
  return (
    legal.includes('TESTE LTDA') ||
    trade.includes('TESTE LTDA') ||
    commercial.includes('TESTE LTDA') ||
    company.id.startsWith('comp-mentor-') ||
    company.id.startsWith('comp-demo-') ||
    company.tradeName === 'Casa Imperial Buffet (Modelo)' ||
    company.commercialName === 'Linhares Private Dining (PF)'
  );
}

function readDatabase(): PersistedDatabase {
  try {
    // Clean legacy demo key from prior builds
    for (const oldKey of LEGACY_STORAGE_KEYS) {
      if (window.localStorage.getItem(oldKey)) {
        window.localStorage.removeItem(oldKey);
      }
    }

    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const fresh = createInitialDatabase();
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(fresh));
      return fresh;
    }

    const parsed = JSON.parse(raw) as PersistedDatabase;
    if (!parsed || !Array.isArray(parsed.credentials)) {
      const fresh = createInitialDatabase();
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(fresh));
      return fresh;
    }

    let mutated = false;
    const now = new Date().toISOString();

    // Ensure Founder account always exists and holds role='founder'
    const founderIdx = parsed.credentials.findIndex(
      (c) => c.email.toLowerCase() === FOUNDER_EMAIL
    );
    if (founderIdx === -1) {
      const founder = createFounderCredential(now);
      parsed.credentials.unshift(founder);
      parsed.subscriptionByUser[founder.id] = {
        planName: founder.planName,
        status: 'ATIVA',
        renewalDate: '',
        enabledAddons: createFullAddonMap(),
      };
      mutated = true;
    } else if (parsed.credentials[founderIdx].role !== 'founder') {
      parsed.credentials[founderIdx].role = 'founder';
      parsed.credentials[founderIdx].subscriptionStatus = 'ATIVA';
      mutated = true;
    }

    // Ensure default Master Admin account exists unless explicitly deleted by Founder
    const masterIdx = parsed.credentials.findIndex(
      (c) => c.email.toLowerCase() === MASTER_ADMIN_LOCAL_EMAIL
    );
    const masterWasDeletedByFounder = Array.isArray(parsed.auditLogs)
      ? parsed.auditLogs.some(
          (log) =>
            (log.action === 'DELETE_MASTER_ADMIN' || log.action === 'DELETE_USER') &&
            typeof log.targetEmail === 'string' &&
            log.targetEmail.toLowerCase() === MASTER_ADMIN_LOCAL_EMAIL
        )
      : false;

    if (masterIdx === -1 && !masterWasDeletedByFounder) {
      const masterAdmin = createMasterAdminCredential(now);
      parsed.credentials.push(masterAdmin);
      parsed.companiesByUser[masterAdmin.id] = parsed.companiesByUser[masterAdmin.id] || [];
      parsed.activeCompanyByUser[masterAdmin.id] =
        parsed.activeCompanyByUser[masterAdmin.id] ?? null;
      parsed.subscriptionByUser[masterAdmin.id] = {
        planName: masterAdmin.planName,
        status: 'ATIVA',
        renewalDate: '',
        enabledAddons: createFullAddonMap(),
      };
      parsed.actionPlanByUser[masterAdmin.id] =
        parsed.actionPlanByUser[masterAdmin.id] ||
        SEED_ACTION_PLAN.map((item) => ({ ...item, completed: false }));
      parsed.notificationsByUser[masterAdmin.id] =
        parsed.notificationsByUser[masterAdmin.id] || [];
      mutated = true;
    }

    // Purge any residual TESTE LTDA / mock companies
    const removedCompanyIds = new Set<string>();
    for (const uid of Object.keys(parsed.companiesByUser || {})) {
      const list = parsed.companiesByUser[uid] || [];
      const cleaned = list.filter((comp) => {
        if (isLegacyDemoCompany(comp)) {
          removedCompanyIds.add(comp.id);
          return false;
        }
        return true;
      });
      if (cleaned.length !== list.length) {
        parsed.companiesByUser[uid] = cleaned;
        if (
          parsed.activeCompanyByUser[uid] &&
          removedCompanyIds.has(parsed.activeCompanyByUser[uid]!)
        ) {
          parsed.activeCompanyByUser[uid] = cleaned[0]?.id ?? null;
        }
        mutated = true;
      }
    }

    if (removedCompanyIds.size > 0) {
      parsed.finalClients = (parsed.finalClients || []).filter(
        (c) => !removedCompanyIds.has(c.companyId)
      );
      parsed.events = (parsed.events || []).filter((e) => !removedCompanyIds.has(e.companyId));
    }

    if (!Array.isArray(parsed.auditLogs)) {
      parsed.auditLogs = [];
      mutated = true;
    }
    if (!Array.isArray(parsed.resetTokens)) {
      parsed.resetTokens = [];
      mutated = true;
    }
    if (!Array.isArray(parsed.emailDeliveryEvents)) {
      parsed.emailDeliveryEvents = [];
      mutated = true;
    }

    // Never leave plaintext provisionalPassword persisted on mentorClients
    if (
      Array.isArray(parsed.mentorClients) &&
      parsed.mentorClients.some((mc) => 'provisionalPassword' in mc)
    ) {
      parsed.mentorClients = parsed.mentorClients.map((mc) => {
        const clean = { ...(mc as ClientAccount & { provisionalPassword?: string }) };
        delete clean.provisionalPassword;
        return clean;
      });
      mutated = true;
    }

    if (!parsed.mentorshipCatalog) {
      parsed.mentorshipCatalog = {
        modules: SEED_MENTORSHIP_MODULES.map((m) => ({ ...m })),
        playbooks: SEED_MENTORSHIP_PLAYBOOKS.map((p) => ({ ...p })),
        defaultActionTasks: SEED_ACTION_PLAN.map((a) => ({ ...a, completed: false })),
      };
      mutated = true;
    }

    if (mutated) {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(parsed));
    }
    return parsed;
  } catch {
    return createInitialDatabase();
  }
}

function writeDatabase(db: PersistedDatabase): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
  } catch {
    // Storage quota or restricted mode fallback
  }
}

function toPublicUser(cred: StoredCredential, maskTenantId = false): User {
  return {
    id: cred.id,
    tenantId: maskTenantId ? undefined : cred.tenantId,
    name: cred.name,
    email: cred.email,
    role: normalizeUserRole(cred.role, cred.email),
    mustChangePassword: cred.mustChangePassword,
    totpEnabled: Boolean(cred.totpEnabled),
    isTest: Boolean(cred.isTest),
    testExpiresAt: cred.testExpiresAt || null,
    avatarUrl: cred.avatarUrl,
    createdAt: cred.createdAt,
  };
}

function computeLocalTestAdminStatus(cred: StoredCredential, nowMs = Date.now()): TestAdminStatus {
  if (cred.subscriptionStatus === 'SUSPENSA') return 'DESATIVADO';
  if (cred.isTest && cred.testExpiresAt && Date.parse(cred.testExpiresAt) <= nowMs) {
    return 'EXPIRADO';
  }
  if (cred.mustChangePassword || !cred.totpEnabled) {
    return 'PENDENTE_PRIMEIRO_ACESSO';
  }
  return 'ATIVO';
}

function toLocalTestAdminSummary(cred: StoredCredential): TestAdminAccountSummary {
  const firstAccessCompleted = !cred.mustChangePassword && Boolean(cred.totpEnabled);
  return {
    id: cred.id,
    tenantId: cred.tenantId,
    name: cred.name,
    email: cred.email,
    role: normalizeUserRole(cred.role, cred.email),
    isTest: Boolean(cred.isTest),
    testExpiresAt: cred.testExpiresAt || null,
    testCreatedBy: cred.testCreatedBy || null,
    subscriptionStatus: cred.subscriptionStatus,
    mustChangePassword: cred.mustChangePassword,
    totpEnabled: Boolean(cred.totpEnabled),
    firstAccessCompleted,
    status: computeLocalTestAdminStatus(cred),
    lastLoginAt: cred.lastLoginAt || null,
    createdAt: cred.createdAt,
    updatedAt: cred.updatedAt,
  };
}

function computeLocalValidityExpiresAt(validity: TestAdminValidity): string | null {
  if (validity === 'none') return null;
  const days = validity === '7d' ? 7 : validity === '90d' ? 90 : 30;
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
}

function appendLocalAuditLog(
  db: PersistedDatabase,
  entry: Omit<AdminAuditLogEntry, 'id' | 'createdAt'>
): void {
  db.auditLogs = [
    {
      ...entry,
      id: generateSecureId('aud'),
      createdAt: new Date().toISOString(),
    },
    ...(db.auditLogs || []),
  ].slice(0, 100);
}

const COMPANY_RETENTION_DAYS = 30;
const COMPANY_RETENTION_MS = COMPANY_RETENTION_DAYS * 24 * 60 * 60 * 1000;

function readLocalModuleStorage<T>(key: string): T | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function writeLocalModuleStorage(key: string, payload: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors
  }
}

function findCompanyEntryLocal(
  db: PersistedDatabase,
  companyId: string
): { ownerUserId: string; company: Company; list: Company[]; index: number } | null {
  for (const [ownerUserId, list] of Object.entries(db.companiesByUser || {})) {
    const index = (list || []).findIndex((c) => c.id === companyId);
    if (index !== -1) {
      return { ownerUserId, company: list[index], list, index };
    }
  }
  return null;
}

function computeLocalCompanyCountsAndBlockers(
  db: PersistedDatabase,
  companyId: string,
  nowMs = Date.now()
): { counts: CompanyLinkCounts; blockers: CompanyDeletionBlocker[] } {
  const todayIso = new Date(nowMs).toISOString().slice(0, 10);
  const companyEvents = (db.events || []).filter((e) => e.companyId === companyId);
  const eventsById = new Map(companyEvents.map((e) => [e.id, e]));

  const upcomingEvents = companyEvents.filter(
    (e) => e.date >= todayIso && e.status !== 'CANCELADO'
  ).length;
  const confirmedUpcoming = companyEvents.filter(
    (e) => e.date >= todayIso && (e.status === 'CONFIRMADO' || e.status === 'EM_PRODUCAO')
  ).length;
  const completedEvents = companyEvents.filter(
    (e) => e.status === 'CONCLUIDO' || (e.date < todayIso && e.status !== 'CANCELADO')
  ).length;
  const clients = (db.finalClients || []).filter((c) => c.companyId === companyId).length;

  const financeDb = readLocalModuleStorage<{
    charges?: Array<{ companyId: string; status: string }>;
  }>('buffetech_finance_state_v2');
  const openCharges = (financeDb?.charges || []).filter(
    (ch) => ch.companyId === companyId && (ch.status === 'PENDENTE' || ch.status === 'VENCIDO')
  ).length;

  const juridicoDb = readLocalModuleStorage<{
    contracts?: Array<{ companyId: string; status: string; eventId?: string }>;
  }>('buffetech_juridico_state_v2');
  const companyContracts = (juridicoDb?.contracts || []).filter(
    (ct) => ct.companyId === companyId
  );
  const contracts = companyContracts.filter((ct) => ct.status !== 'CANCELADO').length;
  const activeContracts = companyContracts.filter((ct) => {
    if (ct.status === 'AGUARDANDO_ASSINATURA') return true;
    if (ct.status === 'ASSINADO') {
      const linked = ct.eventId ? eventsById.get(ct.eventId) : undefined;
      return !linked || (linked.status !== 'CONCLUIDO' && linked.status !== 'CANCELADO');
    }
    return false;
  }).length;

  const acervoDb = readLocalModuleStorage<{
    assets?: Array<{ companyId: string }>;
  }>('buffetech_acervo_v2');
  const inventoryItems = (acervoDb?.assets || []).filter((a) => a.companyId === companyId).length;

  const counts: CompanyLinkCounts = {
    upcomingEvents,
    completedEvents,
    clients,
    openCharges,
    contracts,
    inventoryItems,
  };

  const blockers: CompanyDeletionBlocker[] = [];
  if (confirmedUpcoming > 0) {
    blockers.push({
      key: 'CONFIRMED_UPCOMING_EVENTS',
      label: `${confirmedUpcoming} evento(s) futuro(s) confirmado(s) ou em produção`,
      count: confirmedUpcoming,
    });
  }
  if (openCharges > 0) {
    blockers.push({
      key: 'OPEN_CHARGES',
      label: `${openCharges} cobrança(s) em aberto ou vencida(s)`,
      count: openCharges,
    });
  }
  if (activeContracts > 0) {
    blockers.push({
      key: 'ACTIVE_CONTRACTS',
      label: `${activeContracts} contrato(s) vigente(s) ou aguardando assinatura`,
      count: activeContracts,
    });
  }

  return { counts, blockers };
}

function anonymizeLocalCompanyIds(
  db: PersistedDatabase,
  companyIds: string[],
  nowIso: string
): void {
  if (companyIds.length === 0) return;
  const purgedSet = new Set(companyIds);

  for (const [ownerUserId, list] of Object.entries(db.companiesByUser || {})) {
    db.companiesByUser[ownerUserId] = (list || []).map((comp) => {
      if (!purgedSet.has(comp.id) || comp.purgedAt) return comp;
      const anonLabel = `Operação Anonimizada (${comp.id.slice(-6)})`;
      return {
        ...comp,
        fullName: comp.type === 'PF' ? anonLabel : undefined,
        cpf: comp.type === 'PF' ? 'ANONIMIZADO' : undefined,
        commercialName: undefined,
        legalName: comp.type === 'PJ' ? anonLabel : undefined,
        tradeName: undefined,
        cnpj: comp.type === 'PJ' ? 'ANONIMIZADO' : undefined,
        whatsapp: 'ANONIMIZADO',
        cityState: 'ANONIMIZADO',
        pixKey: '',
        active: false,
        purgedAt: nowIso,
        updatedAt: nowIso,
      };
    });
  }

  db.finalClients = (db.finalClients || []).map((c) =>
    purgedSet.has(c.companyId)
      ? {
          ...c,
          name: 'Cliente Anonimizado',
          whatsapp: 'ANONIMIZADO',
          email: '',
          document: undefined,
          notes: undefined,
          updatedAt: nowIso,
        }
      : c
  );

  db.events = (db.events || []).map((ev) =>
    purgedSet.has(ev.companyId)
      ? {
          ...ev,
          title: 'Evento Arquivado',
          venue: 'ANONIMIZADO',
          updatedAt: nowIso,
        }
      : ev
  );

  const financeDb = readLocalModuleStorage<{
    charges?: Array<Record<string, unknown>>;
    expenses?: Array<Record<string, unknown>>;
    billingRulesByCompany?: Record<string, unknown>;
    anticipationRequests?: Array<Record<string, unknown>>;
  }>('buffetech_finance_state_v2');
  if (financeDb) {
    financeDb.charges = (financeDb.charges || []).map((ch) =>
      purgedSet.has(String(ch.companyId || ''))
        ? {
            ...ch,
            description: 'Registro fiscal preservado',
            paymentLink: undefined,
            pixCopyPaste: undefined,
            boletoBarcode: undefined,
          }
        : ch
    );
    financeDb.expenses = (financeDb.expenses || []).filter(
      (ex) => !purgedSet.has(String(ex.companyId || ''))
    );
    writeLocalModuleStorage('buffetech_finance_state_v2', financeDb);
  }

  const juridicoDb = readLocalModuleStorage<{
    templates?: Array<Record<string, unknown>>;
    contracts?: Array<Record<string, unknown>>;
    addenda?: Array<Record<string, unknown>>;
  }>('buffetech_juridico_state_v2');
  if (juridicoDb) {
    juridicoDb.contracts = (juridicoDb.contracts || []).map((ct) =>
      purgedSet.has(String(ct.companyId || ''))
        ? {
            ...ct,
            title: 'Contrato Arquivado',
            body: '[Conteúdo anonimizado após 30 dias da exclusão da operação]',
            signatureToken: '',
            signatureCertificate: undefined,
          }
        : ct
    );
    writeLocalModuleStorage('buffetech_juridico_state_v2', juridicoDb);
  }

  const comercialDb = readLocalModuleStorage<{
    leads?: Array<Record<string, unknown>>;
    proposals?: Array<Record<string, unknown>>;
    portals?: Array<Record<string, unknown>>;
  }>('buffetech_comercial_state_v2');
  if (comercialDb) {
    comercialDb.leads = (comercialDb.leads || []).filter(
      (l) => !purgedSet.has(String(l.companyId || ''))
    );
    comercialDb.proposals = (comercialDb.proposals || []).filter(
      (p) => !purgedSet.has(String(p.companyId || ''))
    );
    comercialDb.portals = (comercialDb.portals || []).filter(
      (p) => !purgedSet.has(String(p.companyId || ''))
    );
    writeLocalModuleStorage('buffetech_comercial_state_v2', comercialDb);
  }

  const acervoDb = readLocalModuleStorage<{
    assets?: Array<Record<string, unknown>>;
    allocations?: Array<Record<string, unknown>>;
  }>('buffetech_acervo_v2');
  if (acervoDb) {
    acervoDb.assets = (acervoDb.assets || []).filter(
      (a) => !purgedSet.has(String(a.companyId || ''))
    );
    writeLocalModuleStorage('buffetech_acervo_v2', acervoDb);
  }

  const equipeDb = readLocalModuleStorage<{
    freelancers?: Array<Record<string, unknown>>;
    assignments?: Array<Record<string, unknown>>;
  }>('buffetech_equipe_v2');
  if (equipeDb) {
    equipeDb.freelancers = (equipeDb.freelancers || []).filter(
      (f) => !purgedSet.has(String(f.companyId || ''))
    );
    writeLocalModuleStorage('buffetech_equipe_v2', equipeDb);
  }
}

function purgeExpiredLocalCompanies(
  db: PersistedDatabase,
  actor?: { id: string; email: string; role: string },
  nowMs = Date.now()
): { purgedCount: number; purgedCompanyIds: string[] } {
  const nowIso = new Date(nowMs).toISOString();
  const purgedCompanyIds: string[] = [];

  for (const list of Object.values(db.companiesByUser || {})) {
    for (const comp of list || []) {
      if (!comp.deletedAt || comp.purgedAt) continue;
      const purgeAfterIso =
        comp.purgeAfter || new Date(Date.parse(comp.deletedAt) + COMPANY_RETENTION_MS).toISOString();
      if (Date.parse(purgeAfterIso) > nowMs) continue;
      purgedCompanyIds.push(comp.id);
    }
  }

  if (purgedCompanyIds.length === 0) {
    return { purgedCount: 0, purgedCompanyIds: [] };
  }

  anonymizeLocalCompanyIds(db, purgedCompanyIds, nowIso);

  for (const companyId of purgedCompanyIds) {
    appendLocalAuditLog(db, {
      actorUserId: actor?.id || 'system-retention-purge',
      actorEmail: actor?.email || 'sistema@buffetech.com.br',
      actorRole: actor?.role || 'system',
      action: 'COMPANY_PURGED',
      targetUserId: companyId,
      targetEmail: null,
      detail: `Expurgo automático/administrativo pós-30 dias executado para operação ${companyId} em ${nowIso}. Dados pessoais removidos e registros fiscais mínimos preservados.`,
    });
  }

  return { purgedCount: purgedCompanyIds.length, purgedCompanyIds };
}

function mapRemoteAdminUserToClientAccount(remote: RemoteAdminUser): ClientAccount {
  const enabledAddons = ADDON_MODULE_IDS.filter((mod) => Boolean(remote.enabledAddons?.[mod]));
  const statusMap: Record<string, ClientAccount['subscriptionStatus']> = {
    ATIVA: 'ATIVA',
    TRIAL: 'TRIAL',
    ATRASADA: 'ATRASADA',
    SUSPENSA: 'SUSPENSA',
    PENDENTE_PRIMEIRO_ACESSO: 'PENDENTE_PRIMEIRO_ACESSO',
    CANCELADA: 'SUSPENSA',
  };
  return {
    id: remote.id,
    tenantId: remote.tenantId,
    role: normalizeUserRole(remote.role, remote.email),
    ownerName: remote.name,
    email: remote.email,
    companyName: remote.companyName || 'Workspace não configurado',
    companyType: remote.companyType === 'PF' ? 'PF' : 'PJ',
    cityState: remote.cityState || '—',
    subscriptionStatus: statusMap[remote.subscriptionStatus] || 'ATIVA',
    planName: remote.planName || DEFAULT_SUBSCRIPTION.planName,
    mrr: 299 + enabledAddons.length * 119,
    mentorshipProgress: 0,
    enabledAddons,
    totpEnabled: Boolean(remote.totpEnabled),
    mustChangePassword: Boolean(remote.mustChangePassword),
    tempPasswordExpiresAt: remote.tempPasswordExpiresAt,
    isTest: Boolean(remote.isTest),
    createdAt: remote.createdAt,
  };
}

const delay = (ms = 40) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function syncCloudflareSubscriptionCache(
  user: User,
  remoteSub?: {
    planName: string;
    status: string;
    enabledAddons: Record<AddonModuleId, boolean>;
  }
): void {
  if (!remoteSub) return;
  try {
    const db = readDatabase();
    const mappedStatus: SubscriptionState['status'] =
      remoteSub.status === 'ATIVA' || remoteSub.status === 'TRIAL' ? 'ATIVA' : 'PENDENTE';
    db.subscriptionByUser[user.id] = {
      planName: remoteSub.planName || DEFAULT_SUBSCRIPTION.planName,
      status: mappedStatus,
      renewalDate: '',
      enabledAddons: {
        ...DEFAULT_SUBSCRIPTION.enabledAddons,
        ...(remoteSub.enabledAddons || {}),
      },
    };
    writeDatabase(db);
  } catch {
    // ignore storage quota errors
  }
}

export const storageService = {
  async getCurrentSessionState(): Promise<{
    authStage: 'ONBOARDING' | 'TOTP_CHALLENGE' | 'AUTHENTICATED';
    pendingSteps?: PendingAuthSteps;
    user: User | null;
  } | null> {
    if (isCloudflareApiConfigured()) {
      const details = await apiClient.getCurrentSessionDetails();
      if (!details?.user) return null;
      const normalized: User = {
        ...details.user,
        role: normalizeUserRole(details.user.role, details.user.email),
      };
      if (details.authStage === 'AUTHENTICATED') {
        syncCloudflareSubscriptionCache(normalized, details.subscription);
      }
      return {
        authStage: details.authStage,
        pendingSteps: details.pendingSteps,
        user: normalized,
      };
    }

    await delay(20);
    const db = readDatabase();
    if (db.pendingAuthSession) {
      const pending = db.pendingAuthSession;
      if (Date.parse(pending.expiresAt) > Date.now()) {
        const cred = db.credentials.find((c) => c.id === pending.userId);
        if (cred && cred.subscriptionStatus !== 'SUSPENSA') {
          return {
            authStage: pending.stage,
            pendingSteps: {
              mustChangePassword: cred.mustChangePassword,
              mustSetupTotp: !cred.totpEnabled,
            },
            user: pending.stage === 'ONBOARDING' ? toPublicUser(cred, true) : null,
          };
        }
      }
      db.pendingAuthSession = null;
      writeDatabase(db);
    }

    if (!db.sessionUserId) return null;
    const found = db.credentials.find((c) => c.id === db.sessionUserId);
    if (!found || found.subscriptionStatus === 'SUSPENSA') return null;

    // Force existing local users without 2FA to complete 2FA activation immediately
    if (found.mustChangePassword || !found.totpEnabled) {
      db.sessionUserId = null;
      db.pendingAuthSession = {
        userId: found.id,
        stage: 'ONBOARDING',
        attempts: 0,
        expiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
      };
      writeDatabase(db);
      return {
        authStage: 'ONBOARDING',
        pendingSteps: {
          mustChangePassword: found.mustChangePassword,
          mustSetupTotp: !found.totpEnabled,
        },
        user: toPublicUser(found, true),
      };
    }

    return {
      authStage: 'AUTHENTICATED',
      user: toPublicUser(found),
    };
  },

  async getCurrentSession(): Promise<User | null> {
    const state = await this.getCurrentSessionState();
    return state?.authStage === 'AUTHENTICATED' ? state.user : null;
  },

  async authenticate(
    email: string,
    password: string,
    robotProof: RobotProofSubmission
  ): Promise<{
    authStage: 'AUTHENTICATED' | 'ONBOARDING' | 'TOTP_CHALLENGE';
    pendingSteps?: PendingAuthSteps;
    user?: User;
    trustedDeviceUsed?: boolean;
  }> {
    if (isCloudflareApiConfigured()) {
      const res = await apiClient.login(email, password, robotProof);
      const normalized = res.user
        ? {
            ...res.user,
            role: normalizeUserRole(res.user.role, res.user.email),
          }
        : undefined;
      if (res.authStage === 'AUTHENTICATED' && normalized) {
        syncCloudflareSubscriptionCache(normalized, res.subscription);
      }
      return {
        authStage: res.authStage,
        pendingSteps: res.pendingSteps,
        user: normalized,
        trustedDeviceUsed: res.trustedDeviceUsed,
      };
    }

    await delay(100);
    if (
      !robotProof ||
      !robotProof.challengeId ||
      !robotProof.nonce ||
      typeof robotProof.counter !== 'number' ||
      (typeof robotProof.honeypot === 'string' && robotProof.honeypot.trim().length > 0)
    ) {
      throw new Error('Conclua a verificação anti-robô ("Não sou um robô") para continuar.');
    }

    const db = readDatabase();
    const normalizedEmail = email.trim().toLowerCase();
    const found = db.credentials.find((c) => c.email.toLowerCase() === normalizedEmail);

    if (!found) {
      throw new Error('E-mail ou senha incorretos.');
    }

    const nowMs = Date.now();
    if (found.loginLockedUntil && Date.parse(found.loginLockedUntil) > nowMs) {
      const minsLeft = Math.max(1, Math.ceil((Date.parse(found.loginLockedUntil) - nowMs) / 60000));
      throw new Error(
        `Login por senha pausado temporariamente após tentativas incorretas. Aguarde ${minsLeft} minuto(s) ou utilize a recuperação por e-mail.`
      );
    }

    const passwordValid = await verifyLocalPassword(password, found.passwordHash);
    if (!passwordValid) {
      const prevFails =
        found.loginLockedUntil && Date.parse(found.loginLockedUntil) <= nowMs
          ? 0
          : found.failedLoginAttempts || 0;
      const nextFails = prevFails + 1;
      found.failedLoginAttempts = nextFails;

      appendLocalAuditLog(db, {
        actorUserId: found.id,
        actorEmail: found.email,
        actorRole: found.role,
        action: 'LOGIN_FAILED',
        targetUserId: found.id,
        targetEmail: found.email,
        detail: `Tentativa de login com senha incorreta (${nextFails}/3).`,
      });

      if (nextFails >= 3) {
        found.loginLockedUntil = new Date(nowMs + 15 * 60 * 1000).toISOString();
        const lastSentMs = found.lastResetEmailSentAt
          ? Date.parse(found.lastResetEmailSentAt)
          : 0;
        if (!lastSentMs || nowMs - lastSentMs >= 15 * 60 * 1000) {
          found.lastResetEmailSentAt = new Date(nowMs).toISOString();
          db.emailDeliveryEvents = [
            {
              id: generateSecureId('eml'),
              recipientEmail: found.email,
              emailType: 'PASSWORD_RESET',
              status: 'PENDING_CONFIG' as const,
              detail:
                'Envio pendente (LOCKOUT_3_FAILS): modo Preview local sem serviço transacional configurado.',
              createdAt: new Date(nowMs).toISOString(),
            },
            ...(db.emailDeliveryEvents || []),
          ].slice(0, 20);
        }
        writeDatabase(db);
        throw new Error(
          'Login por senha pausado temporariamente após tentativas incorretas. Aguarde 15 minuto(s) antes de tentar novamente.'
        );
      }

      writeDatabase(db);
      throw new Error('E-mail ou senha incorretos.');
    }

    if (found.mustChangePassword) {
      if (found.tempPasswordUsed) {
        throw new Error('Senha temporária já utilizada ou invalidada.');
      }
      if (found.tempPasswordExpiresAt && nowMs > Date.parse(found.tempPasswordExpiresAt)) {
        throw new Error(
          'Senha temporária expirada (validade de 72 horas). Solicite uma nova ao administrador.'
        );
      }
    }

    if (found.subscriptionStatus === 'SUSPENSA') {
      throw new Error(
        'Sua conta está bloqueada ou suspensa. Entre em contato com suporte@buffetech.com.br.'
      );
    }

    if (found.isTest && found.testExpiresAt && Date.parse(found.testExpiresAt) <= nowMs) {
      throw new Error('E-mail ou senha incorretos.');
    }

    found.failedLoginAttempts = 0;
    found.loginLockedUntil = undefined;
    db.sessionUserId = null;

    if (found.mustChangePassword || !found.totpEnabled) {
      db.pendingAuthSession = {
        userId: found.id,
        stage: 'ONBOARDING',
        attempts: 0,
        expiresAt: new Date(nowMs + 15 * 60 * 1000).toISOString(),
      };
      writeDatabase(db);
      return {
        authStage: 'ONBOARDING',
        pendingSteps: {
          mustChangePassword: found.mustChangePassword,
          mustSetupTotp: !found.totpEnabled,
        },
        user: toPublicUser(found, true),
      };
    }

    // Local preview trusted-device check
    const activeTrusted = (db.trustedDevices || []).find(
      (td) =>
        td.userId === found.id &&
        td.isCurrent &&
        (!td.expiresAt || Date.parse(td.expiresAt) > nowMs)
    );
    if (activeTrusted) {
      activeTrusted.lastUsedAt = new Date(nowMs).toISOString();
      found.lastLoginAt = new Date(nowMs).toISOString();
      db.pendingAuthSession = null;
      db.sessionUserId = found.id;
      writeDatabase(db);
      return {
        authStage: 'AUTHENTICATED',
        user: toPublicUser(found),
        trustedDeviceUsed: true,
      };
    }

    db.pendingAuthSession = {
      userId: found.id,
      stage: 'TOTP_CHALLENGE',
      attempts: 0,
      expiresAt: new Date(nowMs + 5 * 60 * 1000).toISOString(),
    };
    writeDatabase(db);
    return {
      authStage: 'TOTP_CHALLENGE',
    };
  },

  async updatePassword(
    userId: string,
    newPassword: string,
    currentPassword?: string,
    totpCode?: string
  ): Promise<{
    authStage: 'ONBOARDING' | 'TOTP_CHALLENGE' | 'AUTHENTICATED';
    pendingSteps?: PendingAuthSteps;
    user?: User;
  }> {
    if (isCloudflareApiConfigured()) {
      const res = await apiClient.changePassword(newPassword, currentPassword, totpCode);
      return {
        authStage: res.authStage,
        pendingSteps: res.pendingSteps,
        user: res.user
          ? { ...res.user, role: normalizeUserRole(res.user.role, res.user.email) }
          : undefined,
      };
    }

    await delay(80);
    const db = readDatabase();
    const cred = db.credentials.find((c) => c.id === userId);
    if (!cred) throw new Error('Usuário não encontrado.');

    if (!cred.mustChangePassword) {
      if (!currentPassword) throw new Error('Informe sua senha atual para confirmar.');
      const valid = await verifyLocalPassword(currentPassword, cred.passwordHash);
      if (!valid) throw new Error('Senha atual incorreta.');
    }

    const sameAsOld = await verifyLocalPassword(newPassword, cred.passwordHash);
    if (sameAsOld) {
      throw new Error('A nova senha deve ser diferente da senha temporária ou atual.');
    }

    const wasOnboarding = db.pendingAuthSession?.stage === 'ONBOARDING';

    cred.passwordHash = await hashLocalPassword(newPassword);
    cred.mustChangePassword = false;
    cred.tempPasswordUsed = true;
    cred.tempPasswordExpiresAt = undefined;
    cred.tokenVersion = (cred.tokenVersion || 1) + 1;
    cred.updatedAt = new Date().toISOString();
    db.trustedDevices = (db.trustedDevices || []).filter((td) => td.userId !== cred.id);

    if (cred.totpEnabled && cred.subscriptionStatus === 'PENDENTE_PRIMEIRO_ACESSO') {
      cred.subscriptionStatus = 'ATIVA';
    }

    appendLocalAuditLog(db, {
      actorUserId: cred.id,
      actorEmail: cred.email,
      actorRole: cred.role,
      action: 'PASSWORD_CHANGED',
      targetUserId: cred.id,
      targetEmail: cred.email,
      detail: 'Senha pessoal atualizada.',
    });

    if (!cred.totpEnabled || !cred.totpSecret) {
      db.pendingAuthSession = {
        userId: cred.id,
        stage: 'ONBOARDING',
        attempts: 0,
        expiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
      };
      writeDatabase(db);
      return {
        authStage: 'ONBOARDING',
        pendingSteps: {
          mustChangePassword: false,
          mustSetupTotp: true,
        },
        user: toPublicUser(cred, true),
      };
    }

    if (wasOnboarding) {
      db.pendingAuthSession = {
        userId: cred.id,
        stage: 'TOTP_CHALLENGE',
        attempts: 0,
        expiresAt: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
      };
      writeDatabase(db);
      return {
        authStage: 'TOTP_CHALLENGE',
      };
    }

    writeDatabase(db);
    return {
      authStage: 'AUTHENTICATED',
      user: toPublicUser(cred),
    };
  },

  async setupTotp(): Promise<TotpSetupPayload> {
    if (isCloudflareApiConfigured()) {
      return apiClient.setupTotp();
    }

    await delay(50);
    const db = readDatabase();
    const targetId = db.pendingAuthSession?.userId || db.sessionUserId;
    const cred = db.credentials.find((c) => c.id === targetId);
    if (!cred) throw new Error('Sessão não encontrada.');

    if (cred.totpEnabled || Boolean(cred.totpSecret)) {
      appendLocalAuditLog(db, {
        actorUserId: cred.id,
        actorEmail: cred.email,
        actorRole: cred.role,
        action: 'TOTP_SETUP_DENIED_ALREADY_ENABLED',
        targetUserId: cred.id,
        targetEmail: cred.email,
        detail: 'Tentativa bloqueada de acessar ativação inicial com Google Authenticator já ativo.',
      });
      writeDatabase(db);
      throw new Error('Acesso negado: esta conta já possui Google Authenticator ativo.');
    }

    if (db.pendingAuthSession?.stage !== 'ONBOARDING') {
      throw new Error(
        'Acesso negado: a ativação inicial do Google Authenticator só é permitida no primeiro acesso.'
      );
    }

    if (cred.mustChangePassword) {
      throw new Error('Conclua a criação da nova senha antes de ativar o Google Authenticator.');
    }

    const secret = generateTotpSecretClient();
    cred.totpPendingSecret = secret;
    writeDatabase(db);

    return {
      issuer: 'BuffeTech',
      account: cred.email,
      manualSecret: secret,
      otpauthUri: buildOtpAuthUriClient(cred.email, secret, 'BuffeTech'),
    };
  },

  async activateTotp(code: string): Promise<{
    user: User;
    recoveryCodes: string[];
  }> {
    if (isCloudflareApiConfigured()) {
      const res = await apiClient.activateTotp(code);
      const normalized: User = {
        ...res.user,
        role: normalizeUserRole(res.user.role, res.user.email),
      };
      syncCloudflareSubscriptionCache(normalized, res.subscription);
      return {
        user: normalized,
        recoveryCodes: res.recoveryCodes || [],
      };
    }

    await delay(60);
    const db = readDatabase();
    const targetId = db.pendingAuthSession?.userId || db.sessionUserId;
    const cred = db.credentials.find((c) => c.id === targetId);
    if (!cred) throw new Error('Sessão não encontrada.');

    if (cred.totpEnabled || Boolean(cred.totpSecret)) {
      appendLocalAuditLog(db, {
        actorUserId: cred.id,
        actorEmail: cred.email,
        actorRole: cred.role,
        action: 'TOTP_SETUP_DENIED_ALREADY_ENABLED',
        targetUserId: cred.id,
        targetEmail: cred.email,
        detail: 'Tentativa bloqueada de confirmar ativação inicial com Google Authenticator já ativo.',
      });
      writeDatabase(db);
      throw new Error('Acesso negado: esta conta já possui Google Authenticator ativo.');
    }

    if (db.pendingAuthSession?.stage !== 'ONBOARDING' || !cred.totpPendingSecret) {
      throw new Error('Gere o QR Code do autenticador antes de validar o código.');
    }

    const check = await verifyTotpCodeClient(cred.totpPendingSecret, code, 1);
    if (!check.valid || check.matchedStep === null) {
      throw new Error(
        'Código incorreto ou expirado. Confira o relógio do celular e digite os 6 dígitos atuais.'
      );
    }

    const recoveryCodes = generateRecoveryCodesClient(10);
    const recoveryHashes = await Promise.all(
      recoveryCodes.map((rc) => sha256HexClient(normalizeRecoveryCodeClient(rc)))
    );

    cred.totpSecret = cred.totpPendingSecret;
    cred.totpPendingSecret = undefined;
    cred.totpEnabled = true;
    cred.totpLastStep = check.matchedStep;
    cred.recoveryCodeHashes = recoveryHashes;
    cred.tokenVersion = (cred.tokenVersion || 1) + 1;
    if (cred.subscriptionStatus === 'PENDENTE_PRIMEIRO_ACESSO') {
      cred.subscriptionStatus = 'ATIVA';
    }
    cred.updatedAt = new Date().toISOString();

    const matchingClient = db.mentorClients.find(
      (c) => c.email.toLowerCase() === cred.email.toLowerCase()
    );
    if (matchingClient && matchingClient.subscriptionStatus === 'PENDENTE_PRIMEIRO_ACESSO') {
      matchingClient.subscriptionStatus = 'ATIVA';
    }

    db.pendingAuthSession = null;
    db.sessionUserId = cred.id;

    appendLocalAuditLog(db, {
      actorUserId: cred.id,
      actorEmail: cred.email,
      actorRole: cred.role,
      action: 'TOTP_ACTIVATED',
      targetUserId: cred.id,
      targetEmail: cred.email,
      detail: 'Google Authenticator (2FA) ativado e 10 códigos de recuperação gerados.',
    });

    writeDatabase(db);
    return {
      user: toPublicUser(cred),
      recoveryCodes,
    };
  },

  async startTotpRotation(payload: {
    currentPassword: string;
    currentTotpCode?: string;
    currentRecoveryCode?: string;
    confirmed: boolean;
  }): Promise<{
    rotationToken: string;
    issuer: string;
    account: string;
    manualSecret: string;
    otpauthUri: string;
  }> {
    if (isCloudflareApiConfigured()) {
      return apiClient.startTotpRotation(payload);
    }

    await delay(50);
    if (!payload.confirmed) {
      throw new Error(
        'Confirme que está ciente de que a troca encerrará todas as outras sessões e substituirá os códigos de recuperação.'
      );
    }
    const db = readDatabase();
    const cred = db.credentials.find((c) => c.id === db.sessionUserId);
    if (!cred || !cred.totpEnabled || !cred.totpSecret) {
      throw new Error('Autenticação em dois fatores não está ativa.');
    }

    const passOk = await verifyLocalPassword(payload.currentPassword, cred.passwordHash);
    if (!passOk) throw new Error('Senha atual incorreta.');

    if (payload.currentRecoveryCode) {
      const normalized = normalizeRecoveryCodeClient(payload.currentRecoveryCode);
      const hash = await sha256HexClient(normalized);
      if (!(cred.recoveryCodeHashes || []).includes(hash)) {
        throw new Error('Código de recuperação inválido ou já utilizado.');
      }
    } else if (payload.currentTotpCode) {
      const check = await verifyTotpCodeClient(cred.totpSecret, payload.currentTotpCode, 1);
      if (
        !check.valid ||
        check.matchedStep === null ||
        (cred.totpLastStep !== undefined && check.matchedStep <= cred.totpLastStep)
      ) {
        throw new Error('Código atual do Google Authenticator inválido ou já utilizado.');
      }
      cred.totpLastStep = check.matchedStep;
    } else {
      throw new Error('Informe o código atual do Google Authenticator ou um código de recuperação.');
    }

    const secret = generateTotpSecretClient();
    cred.totpPendingSecret = secret;
    writeDatabase(db);

    return {
      rotationToken: `local-rot-${await sha256HexClient(`${cred.id}:${secret}`)}`,
      issuer: 'BuffeTech',
      account: cred.email,
      manualSecret: secret,
      otpauthUri: buildOtpAuthUriClient(cred.email, secret, 'BuffeTech'),
    };
  },

  async confirmTotpRotation(
    rotationToken: string,
    code: string
  ): Promise<{
    user: User;
    recoveryCodes: string[];
  }> {
    if (isCloudflareApiConfigured()) {
      const res = await apiClient.confirmTotpRotation(rotationToken, code);
      const normalized: User = {
        ...res.user,
        role: normalizeUserRole(res.user.role, res.user.email),
      };
      syncCloudflareSubscriptionCache(normalized, res.subscription);
      return {
        user: normalized,
        recoveryCodes: res.recoveryCodes || [],
      };
    }

    await delay(60);
    const db = readDatabase();
    const cred = db.credentials.find((c) => c.id === db.sessionUserId);
    if (!cred || !cred.totpEnabled || !cred.totpPendingSecret) {
      throw new Error('Inicie a troca do autenticador novamente em Configurações.');
    }
    const expectedToken = `local-rot-${await sha256HexClient(`${cred.id}:${cred.totpPendingSecret}`)}`;
    if (rotationToken !== expectedToken) {
      throw new Error('Autorização de troca inválida ou expirada.');
    }

    const check = await verifyTotpCodeClient(cred.totpPendingSecret, code, 1);
    if (!check.valid || check.matchedStep === null) {
      throw new Error(
        'Código incorreto ou expirado. Confira o novo Google Authenticator e digite os 6 dígitos atuais.'
      );
    }

    const recoveryCodes = generateRecoveryCodesClient(10);
    const recoveryHashes = await Promise.all(
      recoveryCodes.map((rc) => sha256HexClient(normalizeRecoveryCodeClient(rc)))
    );

    cred.totpSecret = cred.totpPendingSecret;
    cred.totpPendingSecret = undefined;
    cred.totpEnabled = true;
    cred.totpLastStep = check.matchedStep;
    cred.recoveryCodeHashes = recoveryHashes;
    cred.tokenVersion = (cred.tokenVersion || 1) + 1;
    cred.updatedAt = new Date().toISOString();

    appendLocalAuditLog(db, {
      actorUserId: cred.id,
      actorEmail: cred.email,
      actorRole: cred.role,
      action: 'TOTP_RECONFIGURED',
      targetUserId: cred.id,
      targetEmail: cred.email,
      detail: `Google Authenticator trocado em Configurações; outras sessões revogadas (v${cred.tokenVersion}) e 10 novos códigos emitidos.`,
    });

    writeDatabase(db);
    return {
      user: toPublicUser(cred),
      recoveryCodes,
    };
  },

  async verifyTotp(payload: {
    code?: string;
    recoveryCode?: string;
    trustMode?: TrustedDeviceTrustMode;
  }): Promise<{
    user: User;
    usedRecoveryCode?: boolean;
    remainingRecoveryCodes?: number;
    recoveryWarning?: string;
    trustedDeviceNotice?: string;
  }> {
    if (isCloudflareApiConfigured()) {
      const res = await apiClient.verifyTotp(payload);
      const normalized: User = {
        ...res.user,
        role: normalizeUserRole(res.user.role, res.user.email),
      };
      syncCloudflareSubscriptionCache(normalized, res.subscription);
      return {
        user: normalized,
        usedRecoveryCode: res.usedRecoveryCode,
        remainingRecoveryCodes: res.remainingRecoveryCodes,
        recoveryWarning: res.recoveryWarning,
        trustedDeviceNotice: res.trustedDeviceNotice,
      };
    }

    await delay(60);
    const db = readDatabase();
    const pending = db.pendingAuthSession;
    if (
      !pending ||
      pending.stage !== 'TOTP_CHALLENGE' ||
      Date.parse(pending.expiresAt) <= Date.now() ||
      pending.attempts >= 5
    ) {
      db.pendingAuthSession = null;
      writeDatabase(db);
      throw new Error(
        'Desafio de verificação expirado ou invalidado. Faça login novamente com e-mail e senha.'
      );
    }

    const cred = db.credentials.find((c) => c.id === pending.userId);
    if (!cred || !cred.totpEnabled || !cred.totpSecret) {
      throw new Error('Autenticação em dois fatores não configurada.');
    }

    const failChallenge = (msg: string): never => {
      pending.attempts += 1;
      if (pending.attempts >= 5) {
        db.pendingAuthSession = null;
        writeDatabase(db);
        throw new Error(
          'Desafio invalidado após 5 códigos incorretos. Faça login novamente com e-mail e senha.'
        );
      }
      writeDatabase(db);
      throw new Error(`${msg} (${5 - pending.attempts} tentativa(s) restante(s)).`);
    };

    let usedRecoveryCode = false;
    let remainingRecoveryCodes: number | undefined;

    if (payload.recoveryCode) {
      const normalized = normalizeRecoveryCodeClient(payload.recoveryCode);
      const hash = await sha256HexClient(normalized);
      const list = cred.recoveryCodeHashes || [];
      const idx = list.indexOf(hash);
      if (idx === -1) {
        failChallenge('Código de recuperação inválido ou já utilizado.');
      }
      cred.recoveryCodeHashes = list.filter((_, i) => i !== idx);
      usedRecoveryCode = true;
      remainingRecoveryCodes = cred.recoveryCodeHashes.length;
      appendLocalAuditLog(db, {
        actorUserId: cred.id,
        actorEmail: cred.email,
        actorRole: cred.role,
        action: 'RECOVERY_CODE_USED',
        targetUserId: cred.id,
        targetEmail: cred.email,
        detail: `Código de recuperação consumido no login. Restam ${remainingRecoveryCodes}.`,
      });
    } else if (payload.code) {
      const check = await verifyTotpCodeClient(cred.totpSecret, payload.code, 1);
      if (!check.valid || check.matchedStep === null) {
        failChallenge('Código do Google Authenticator incorreto.');
      }
      if (cred.totpLastStep !== undefined && check.matchedStep! <= cred.totpLastStep) {
        failChallenge('Este código já foi utilizado. Aguarde o próximo código de 30 segundos.');
      }
      cred.totpLastStep = check.matchedStep!;
    } else {
      throw new Error('Informe o código de 6 dígitos ou um código de recuperação.');
    }

    db.pendingAuthSession = null;
    db.sessionUserId = cred.id;
    cred.lastLoginAt = new Date().toISOString();

    const requestedTrustMode = payload.trustMode || 'none';
    let trustedDeviceNotice: string | undefined;
    if (usedRecoveryCode) {
      if (requestedTrustMode !== 'none') {
        trustedDeviceNotice =
          'Por segurança, dispositivo confiável só pode ser criado com o código normal do aplicativo.';
      }
    } else if (requestedTrustMode === '30_days' || requestedTrustMode === 'permanent') {
      const nowIso = new Date().toISOString();
      const expiresAt =
        requestedTrustMode === '30_days'
          ? new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString()
          : null;
      db.trustedDevices = [
        ...(db.trustedDevices || []).map((td) =>
          td.userId === cred.id ? { ...td, isCurrent: false } : td
        ),
        {
          id: generateSecureId('td'),
          userId: cred.id,
          deviceLabel: 'Navegador atual (Preview)',
          trustMode: requestedTrustMode,
          createdAt: nowIso,
          lastUsedAt: nowIso,
          expiresAt,
          isCurrent: true,
        },
      ];
    }

    writeDatabase(db);

    return {
      user: toPublicUser(cred),
      usedRecoveryCode,
      remainingRecoveryCodes,
      trustedDeviceNotice,
      ...(usedRecoveryCode
        ? {
            recoveryWarning: `Você entrou usando um código de recuperação de uso único (${remainingRecoveryCodes} restante(s)). Gere novos códigos em Configurações.`,
          }
        : {}),
    };
  },

  async listTrustedDevices(): Promise<TrustedDeviceRecord[]> {
    if (isCloudflareApiConfigured()) {
      return apiClient.listTrustedDevices();
    }
    await delay(30);
    const db = readDatabase();
    if (!db.sessionUserId) return [];
    const nowMs = Date.now();
    return (db.trustedDevices || [])
      .filter(
        (td) =>
          td.userId === db.sessionUserId && (!td.expiresAt || Date.parse(td.expiresAt) > nowMs)
      )
      .map(({ userId: _uid, ...rest }) => rest);
  },

  async revokeTrustedDevice(deviceId: string): Promise<void> {
    if (isCloudflareApiConfigured()) {
      await apiClient.revokeTrustedDevice(deviceId);
      return;
    }
    await delay(30);
    const db = readDatabase();
    db.trustedDevices = (db.trustedDevices || []).filter(
      (td) => !(td.id === deviceId && td.userId === db.sessionUserId)
    );
    writeDatabase(db);
  },

  async revokeAllTrustedDevices(): Promise<void> {
    if (isCloudflareApiConfigured()) {
      await apiClient.revokeAllTrustedDevices();
      return;
    }
    await delay(30);
    const db = readDatabase();
    db.trustedDevices = (db.trustedDevices || []).filter((td) => td.userId !== db.sessionUserId);
    writeDatabase(db);
  },

  async regenerateRecoveryCodes(
    currentPassword: string,
    totpCode: string
  ): Promise<string[]> {
    if (isCloudflareApiConfigured()) {
      const res = await apiClient.regenerateRecoveryCodes(currentPassword, totpCode);
      return res.recoveryCodes;
    }

    await delay(50);
    const db = readDatabase();
    const cred = db.credentials.find((c) => c.id === db.sessionUserId);
    if (!cred || !cred.totpEnabled || !cred.totpSecret) {
      throw new Error('Autenticador 2FA não está ativo.');
    }
    const passOk = await verifyLocalPassword(currentPassword, cred.passwordHash);
    if (!passOk) throw new Error('Senha atual incorreta.');
    const check = await verifyTotpCodeClient(cred.totpSecret, totpCode, 1);
    if (
      !check.valid ||
      check.matchedStep === null ||
      (cred.totpLastStep !== undefined && check.matchedStep <= cred.totpLastStep)
    ) {
      throw new Error('Código do Google Authenticator inválido ou já utilizado.');
    }
    const codes = generateRecoveryCodesClient(10);
    cred.totpLastStep = check.matchedStep;
    cred.recoveryCodeHashes = await Promise.all(
      codes.map((rc) => sha256HexClient(normalizeRecoveryCodeClient(rc)))
    );
    writeDatabase(db);
    return codes;
  },

  async forgotPassword(email: string, robotProof: RobotProofSubmission): Promise<string> {
    if (isCloudflareApiConfigured()) {
      const res = await apiClient.forgotPassword(email, robotProof);
      return res.message;
    }

    await delay(80);
    if (
      !robotProof ||
      !robotProof.challengeId ||
      !robotProof.nonce ||
      typeof robotProof.counter !== 'number' ||
      (typeof robotProof.honeypot === 'string' && robotProof.honeypot.trim().length > 0)
    ) {
      throw new Error('Conclua a verificação anti-robô ("Não sou um robô") para continuar.');
    }

    const db = readDatabase();
    const normalizedEmail = email.trim().toLowerCase();
    const found = db.credentials.find((c) => c.email.toLowerCase() === normalizedEmail);
    const nowMs = Date.now();
    if (
      found &&
      (!found.lastResetEmailSentAt || nowMs - Date.parse(found.lastResetEmailSentAt) >= 15 * 60 * 1000)
    ) {
      found.lastResetEmailSentAt = new Date(nowMs).toISOString();
      db.emailDeliveryEvents = [
        {
          id: generateSecureId('eml'),
          recipientEmail: found.email,
          emailType: 'PASSWORD_RESET',
          status: 'PENDING_CONFIG' as const,
          detail: 'Solicitação registrada em modo Preview local (sem serviço transacional).',
          createdAt: new Date(nowMs).toISOString(),
        },
        ...(db.emailDeliveryEvents || []),
      ].slice(0, 20);
      writeDatabase(db);
    }

    return 'Se o e-mail informado estiver cadastrado, enviaremos um link para alterar a senha nos próximos instantes.';
  },

  async resetPassword(token: string, newPassword: string): Promise<string> {
    if (isCloudflareApiConfigured()) {
      const res = await apiClient.resetPassword(token, newPassword);
      return res.message;
    }

    await delay(80);
    const db = readDatabase();
    const tokenHash = await sha256HexClient(token.trim());
    const rec = (db.resetTokens || []).find((t) => t.tokenHash === tokenHash);
    if (!rec || rec.usedAt || Date.parse(rec.expiresAt) <= Date.now()) {
      throw new Error('Este link de redefinição já foi utilizado ou expirou.');
    }
    const cred = db.credentials.find((c) => c.id === rec.userId);
    if (!cred) throw new Error('Conta não encontrada.');

    const same = await verifyLocalPassword(newPassword, cred.passwordHash);
    if (same) throw new Error('A nova senha deve ser diferente da senha anterior.');

    const nowIso = new Date().toISOString();
    cred.passwordHash = await hashLocalPassword(newPassword);
    cred.mustChangePassword = false;
    cred.tempPasswordUsed = true;
    cred.tempPasswordExpiresAt = undefined;
    cred.failedLoginAttempts = 0;
    cred.loginLockedUntil = undefined;
    cred.tokenVersion = (cred.tokenVersion || 1) + 1;
    cred.updatedAt = nowIso;

    db.resetTokens = (db.resetTokens || []).map((t) =>
      t.userId === cred.id && !t.usedAt ? { ...t, usedAt: nowIso } : t
    );
    db.sessionUserId = null;
    db.pendingAuthSession = null;
    writeDatabase(db);

    return 'Senha redefinida com sucesso. Faça login com sua nova senha e o código do Google Authenticator.';
  },

  async logout(): Promise<void> {
    if (isCloudflareApiConfigured()) {
      apiClient.clearToken();
      return;
    }
    await delay(20);
    const db = readDatabase();
    db.sessionUserId = null;
    db.pendingAuthSession = null;
    writeDatabase(db);
  },

  async getCompanies(userId: string): Promise<Company[]> {
    if (isCloudflareApiConfigured()) {
      return apiClient.listCompanies();
    }
    await delay(25);
    const db = readDatabase();
    const { purgedCount } = purgeExpiredLocalCompanies(db);
    if (purgedCount > 0) writeDatabase(db);
    return (db.companiesByUser[userId] || [])
      .filter((c) => !c.deletedAt)
      .map((c) => ({ ...c }));
  },

  async getActiveCompanyId(userId: string): Promise<string | null> {
    await delay(15);
    const db = readDatabase();
    const companies = (db.companiesByUser[userId] || []).filter((c) => !c.deletedAt);
    const savedId = db.activeCompanyByUser[userId] || null;
    if (isCloudflareApiConfigured()) {
      return savedId;
    }
    if (savedId && companies.some((c) => c.id === savedId && c.active)) {
      return savedId;
    }
    const firstActive = companies.find((c) => c.active) || companies[0];
    return firstActive ? firstActive.id : null;
  },

  async setActiveCompanyId(userId: string, companyId: string | null): Promise<void> {
    await delay(15);
    const db = readDatabase();
    db.activeCompanyByUser[userId] = companyId;
    writeDatabase(db);
  },

  async createCompany(
    userId: string,
    payload: Omit<Company, 'id' | 'ownerUserId' | 'createdAt' | 'updatedAt' | 'active'>
  ): Promise<Company> {
    if (isCloudflareApiConfigured()) {
      const created = await apiClient.createCompany(payload);
      const db = readDatabase();
      db.activeCompanyByUser[userId] = created.id;
      writeDatabase(db);
      return created;
    }
    await delay(80);
    const db = readDatabase();
    const actor = db.credentials.find((c) => c.id === userId);
    if (actor && isTeamMemberRole(actor.role, actor.email)) {
      throw new Error('Usuários da equipe operacional não têm permissão para cadastrar operações.');
    }
    const now = new Date().toISOString();
    const newCompany: Company = {
      ...payload,
      id: generateSecureId('comp'),
      ownerUserId: userId,
      active: true,
      createdAt: now,
      updatedAt: now,
    };
    const list = db.companiesByUser[userId] || [];
    db.companiesByUser[userId] = [newCompany, ...list];
    db.activeCompanyByUser[userId] = newCompany.id;
    // Production mode: new companies always start 100% clean (zero seeded clients/events)
    writeDatabase(db);
    return newCompany;
  },

  async updateCompany(
    userId: string,
    companyId: string,
    updates: Partial<Omit<Company, 'id' | 'ownerUserId' | 'createdAt'>>
  ): Promise<Company> {
    if (isCloudflareApiConfigured()) {
      return apiClient.updateCompany(companyId, updates);
    }
    await delay(60);
    const db = readDatabase();
    const actor = db.credentials.find((c) => c.id === userId);
    if (actor && isTeamMemberRole(actor.role, actor.email)) {
      throw new Error('Usuários da equipe operacional não têm permissão para editar operações.');
    }
    const list = db.companiesByUser[userId] || [];
    const index = list.findIndex((c) => c.id === companyId && !c.deletedAt);
    if (index === -1) throw new Error('Operação não encontrada.');

    const updated: Company = {
      ...list[index],
      ...updates,
      updatedAt: new Date().toISOString(),
    };
    list[index] = updated;
    db.companiesByUser[userId] = list;

    if (db.activeCompanyByUser[userId] === companyId && !updated.active) {
      const nextActive = list.find((c) => !c.deletedAt && c.active && c.id !== companyId);
      db.activeCompanyByUser[userId] = nextActive ? nextActive.id : companyId;
    }

    writeDatabase(db);
    return updated;
  },

  async getCompanyDeletionPreview(
    userId: string,
    companyId: string
  ): Promise<CompanyDeletionPreview> {
    if (isCloudflareApiConfigured()) {
      return apiClient.getCompanyDeletionPreview(companyId);
    }

    await delay(40);
    const db = readDatabase();
    const actor = db.credentials.find((c) => c.id === userId);
    if (!actor) throw new Error('Sessão inválida. Faça login novamente.');
    if (isTeamMemberRole(actor.role, actor.email)) {
      throw new Error('Usuários da equipe operacional não têm permissão para excluir operações.');
    }

    const found = findCompanyEntryLocal(db, companyId);
    if (!found) {
      throw new Error('Operação não encontrada.');
    }
    const ownerCred = db.credentials.find((c) => c.id === found.ownerUserId);
    const ownerTenantId = ownerCred?.tenantId || '';
    if (ownerTenantId && ownerTenantId !== actor.tenantId) {
      throw new Error('Operação não encontrada.');
    }
    if (!isAdminRole(actor.role, actor.email) && found.company.ownerUserId !== actor.id) {
      throw new Error('Você não tem permissão para excluir esta operação.');
    }

    const displayName = getCompanyDisplayName(found.company);
    if (found.company.deletedAt) {
      return {
        companyId: found.company.id,
        displayName,
        alreadyDeleted: true,
        canDelete: false,
        counts: {
          upcomingEvents: 0,
          completedEvents: 0,
          clients: 0,
          openCharges: 0,
          contracts: 0,
          inventoryItems: 0,
        },
        blockers: [],
      };
    }

    const { counts, blockers } = computeLocalCompanyCountsAndBlockers(db, found.company.id);
    return {
      companyId: found.company.id,
      displayName,
      alreadyDeleted: false,
      canDelete: blockers.length === 0,
      counts,
      blockers,
    };
  },

  async deleteCompanyWithConfirmation(
    userId: string,
    companyId: string,
    confirmation: DeleteCompanyConfirmPayload
  ): Promise<{
    ok: boolean;
    alreadyDeleted: boolean;
    companyId: string;
    displayName?: string;
    deletedAt?: string;
    purgeAfter?: string;
    message: string;
  }> {
    if (isCloudflareApiConfigured()) {
      const res = await apiClient.deleteCompanyWithConfirmation(companyId, confirmation);
      const db = readDatabase();
      if (db.activeCompanyByUser[userId] === companyId) {
        db.activeCompanyByUser[userId] = null;
        writeDatabase(db);
      }
      return res;
    }

    await delay(60);
    const db = readDatabase();
    const actor = db.credentials.find((c) => c.id === userId);
    if (!actor) throw new Error('Sessão inválida. Faça login novamente.');
    if (isTeamMemberRole(actor.role, actor.email)) {
      throw new Error('Usuários da equipe operacional não têm permissão para excluir operações.');
    }

    const found = findCompanyEntryLocal(db, companyId);
    if (!found) {
      throw new Error('Operação não encontrada.');
    }
    const ownerCred = db.credentials.find((c) => c.id === found.ownerUserId);
    const ownerTenantId = ownerCred?.tenantId || '';
    if (ownerTenantId && ownerTenantId !== actor.tenantId) {
      throw new Error('Operação não encontrada.');
    }
    if (!isAdminRole(actor.role, actor.email) && found.company.ownerUserId !== actor.id) {
      throw new Error('Você não tem permissão para excluir esta operação.');
    }

    const displayName = getCompanyDisplayName(found.company);
    if (found.company.deletedAt) {
      return {
        ok: true,
        alreadyDeleted: true,
        companyId: found.company.id,
        displayName,
        deletedAt: found.company.deletedAt,
        purgeAfter: found.company.purgeAfter,
        message: 'Esta operação já foi excluída anteriormente.',
      };
    }

    const { counts, blockers } = computeLocalCompanyCountsAndBlockers(db, found.company.id);
    if (blockers.length > 0) {
      throw new Error(
        `Não é possível excluir "${displayName}" porque ainda existem pendências ativas: ${blockers.map((b) => b.label).join('; ')}.`
      );
    }

    const typed = (confirmation.typedCompanyName || '').trim();
    if (!typed || typed !== displayName.trim()) {
      throw new Error(`Digite exatamente o nome "${displayName}" para confirmar a exclusão.`);
    }

    if (confirmation.acknowledged !== true) {
      throw new Error('Marque a caixa de ciência antes de confirmar a exclusão da operação.');
    }

    const totpCode = (confirmation.totpCode || '').replace(/\s+/g, '');
    if (!/^\d{6}$/.test(totpCode)) {
      throw new Error('Informe o código de 6 dígitos do Google Authenticator.');
    }
    if (!actor.totpEnabled || !actor.totpSecret) {
      throw new Error('Ative o Google Authenticator na sua conta antes de excluir uma operação.');
    }

    const totpCheck = await verifyTotpCodeClient(actor.totpSecret, totpCode, 1);
    if (!totpCheck.valid || totpCheck.matchedStep === null) {
      throw new Error('Código do Google Authenticator incorreto ou expirado.');
    }
    if (actor.totpLastStep !== undefined && totpCheck.matchedStep <= actor.totpLastStep) {
      throw new Error(
        'Este código do Google Authenticator já foi utilizado. Aguarde o próximo código de 30 segundos.'
      );
    }

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const purgeAfter = new Date(nowMs + COMPANY_RETENTION_MS).toISOString();

    found.list[found.index] = {
      ...found.company,
      active: false,
      deletedAt: nowIso,
      deletedBy: actor.id,
      purgeAfter,
      updatedAt: nowIso,
    };
    db.companiesByUser[found.ownerUserId] = found.list;

    actor.totpLastStep = totpCheck.matchedStep;
    actor.updatedAt = nowIso;

    if (db.activeCompanyByUser[userId] === companyId) {
      const remaining = (db.companiesByUser[userId] || []).filter((c) => !c.deletedAt);
      const nextActive = remaining.find((c) => c.active) || remaining[0];
      db.activeCompanyByUser[userId] = nextActive ? nextActive.id : null;
    }

    appendLocalAuditLog(db, {
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: normalizeUserRole(actor.role, actor.email),
      action: 'COMPANY_SOFT_DELETED',
      targetUserId: found.company.id,
      targetEmail: null,
      detail: `Operação "${displayName}" (${found.company.id}) do tenant ${actor.tenantId} excluída (soft delete em ${nowIso}; expurgo após ${purgeAfter}). Vínculos: ${counts.upcomingEvents} ev.futuros, ${counts.completedEvents} ev.concluídos, ${counts.clients} clientes, ${counts.openCharges} cob.abertas, ${counts.contracts} contratos, ${counts.inventoryItems} itens acervo.`,
    });

    writeDatabase(db);
    return {
      ok: true,
      alreadyDeleted: false,
      companyId: found.company.id,
      displayName,
      deletedAt: nowIso,
      purgeAfter,
      message: `Operação "${displayName}" excluída com sucesso. Suporte administrativo pode restaurá-la em até 30 dias.`,
    };
  },

  async listAdminDeletedCompanies(): Promise<{
    deletedCompanies: DeletedCompanyAdminRecord[];
    autoPurgedCount: number;
  }> {
    if (isCloudflareApiConfigured()) {
      return apiClient.listAdminDeletedCompanies();
    }

    await delay(40);
    const db = readDatabase();
    const actor = db.credentials.find((c) => c.id === db.sessionUserId);
    if (!actor || !isAdminRole(actor.role, actor.email)) {
      throw new Error('Acesso restrito a administradores da plataforma.');
    }

    const { purgedCount } = purgeExpiredLocalCompanies(db, {
      id: actor.id,
      email: actor.email,
      role: normalizeUserRole(actor.role, actor.email),
    });
    if (purgedCount > 0) writeDatabase(db);

    const nowMs = Date.now();
    const deletedCompanies: DeletedCompanyAdminRecord[] = [];
    for (const [ownerUserId, list] of Object.entries(db.companiesByUser || {})) {
      const owner = db.credentials.find((c) => c.id === ownerUserId);
      for (const comp of list || []) {
        if (!comp.deletedAt || comp.purgedAt) continue;
        const purgeAfter =
          comp.purgeAfter ||
          new Date(Date.parse(comp.deletedAt) + COMPANY_RETENTION_MS).toISOString();
        const msLeft = Date.parse(purgeAfter) - nowMs;
        const isExpired = Boolean(comp.purgedAt) || msLeft <= 0;
        const daysRemaining = isExpired ? 0 : Math.max(1, Math.ceil(msLeft / (24 * 60 * 60 * 1000)));
        const { counts } = computeLocalCompanyCountsAndBlockers(db, comp.id, nowMs);
        deletedCompanies.push({
          id: comp.id,
          tenantId: owner?.tenantId || '',
          ownerId: comp.ownerUserId,
          ownerName: owner?.name || 'Proprietário',
          ownerEmail: owner?.email || '',
          type: comp.type,
          displayName: getCompanyDisplayName(comp),
          cityState: comp.cityState,
          deletedAt: comp.deletedAt,
          deletedBy: comp.deletedBy || comp.ownerUserId,
          purgeAfter,
          purgedAt: comp.purgedAt,
          daysRemaining,
          isExpired,
          counts,
        });
      }
    }

    deletedCompanies.sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
    return { deletedCompanies, autoPurgedCount: purgedCount };
  },

  async restoreDeletedCompany(companyId: string): Promise<{
    alreadyActive: boolean;
    company: Company;
    message: string;
  }> {
    if (isCloudflareApiConfigured()) {
      return apiClient.restoreAdminDeletedCompany(companyId);
    }

    await delay(50);
    const db = readDatabase();
    const actor = db.credentials.find((c) => c.id === db.sessionUserId);
    if (!actor || !isAdminRole(actor.role, actor.email)) {
      throw new Error('Acesso restrito a administradores da plataforma.');
    }

    const found = findCompanyEntryLocal(db, companyId);
    if (!found) {
      throw new Error('Operação não encontrada.');
    }
    if (found.company.purgedAt) {
      throw new Error(
        'Esta operação já passou pelo expurgo definitivo após 30 dias e não pode ser restaurada.'
      );
    }

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    if (
      found.company.deletedAt &&
      found.company.purgeAfter &&
      Date.parse(found.company.purgeAfter) <= nowMs
    ) {
      purgeExpiredLocalCompanies(
        db,
        { id: actor.id, email: actor.email, role: normalizeUserRole(actor.role, actor.email) },
        nowMs
      );
      writeDatabase(db);
      throw new Error(
        'O prazo administrativo de 30 dias expirou; a operação foi purgada e não pode mais ser restaurada.'
      );
    }

    if (!found.company.deletedAt) {
      return {
        alreadyActive: true,
        company: { ...found.company },
        message: 'A operação já estava ativa.',
      };
    }

    const restored: Company = {
      ...found.company,
      deletedAt: undefined,
      deletedBy: undefined,
      purgeAfter: undefined,
      active: true,
      updatedAt: nowIso,
    };
    found.list[found.index] = restored;
    db.companiesByUser[found.ownerUserId] = found.list;

    const owner = db.credentials.find((c) => c.id === found.ownerUserId);
    appendLocalAuditLog(db, {
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: normalizeUserRole(actor.role, actor.email),
      action: 'COMPANY_RESTORED',
      targetUserId: restored.id,
      targetEmail: null,
      detail: `Operação "${getCompanyDisplayName(restored)}" (${restored.id}) do tenant ${owner?.tenantId || ''} restaurada dentro da janela de 30 dias em ${nowIso}.`,
    });

    writeDatabase(db);
    return {
      alreadyActive: false,
      company: restored,
      message: 'Operação restaurada com sucesso.',
    };
  },

  async purgeExpiredDeletedCompanies(): Promise<{
    purgedCount: number;
    purgedCompanyIds: string[];
  }> {
    if (isCloudflareApiConfigured()) {
      return apiClient.purgeExpiredDeletedCompanies();
    }

    await delay(50);
    const db = readDatabase();
    const actor = db.credentials.find((c) => c.id === db.sessionUserId);
    if (!actor || !isFounderRole(actor.role, actor.email)) {
      throw new Error('Acesso restrito ao Fundador autenticado.');
    }

    const res = purgeExpiredLocalCompanies(db, {
      id: actor.id,
      email: actor.email,
      role: 'founder',
    });
    if (res.purgedCount > 0) writeDatabase(db);
    return res;
  },

  async purgeCompanyImmediately(
    companyId: string,
    confirmation: DeleteCompanyConfirmPayload
  ): Promise<{
    ok: boolean;
    alreadyPurged: boolean;
    companyId: string;
    purgedAt?: string;
    message: string;
  }> {
    if (isCloudflareApiConfigured()) {
      return apiClient.purgeCompanyImmediately(companyId, confirmation);
    }

    await delay(60);
    const db = readDatabase();
    const actor = db.credentials.find((c) => c.id === db.sessionUserId);
    if (!actor || !isFounderRole(actor.role, actor.email)) {
      throw new Error('Acesso restrito ao Fundador autenticado.');
    }

    const found = findCompanyEntryLocal(db, companyId);
    if (!found) {
      throw new Error('Operação não encontrada.');
    }
    if (found.company.purgedAt) {
      return {
        ok: true,
        alreadyPurged: true,
        companyId: found.company.id,
        purgedAt: found.company.purgedAt,
        message: 'Esta operação já foi expurgada definitivamente.',
      };
    }
    if (!found.company.deletedAt) {
      throw new Error('Esta operação não está na janela de restauração para expurgo imediato.');
    }

    const displayName = getCompanyDisplayName(found.company);
    const typed = (confirmation.typedCompanyName || '').trim();
    if (!typed || typed !== displayName.trim()) {
      throw new Error('O nome digitado não confere exatamente com o nome da operação.');
    }

    if (confirmation.acknowledged !== true) {
      throw new Error('Confirme a ciência de que esta exclusão é definitiva e irreversível.');
    }

    const totpCode = (confirmation.totpCode || '').replace(/\s+/g, '');
    if (!/^\d{6}$/.test(totpCode)) {
      throw new Error('Informe o código de 6 dígitos do Google Authenticator.');
    }
    if (!actor.totpEnabled || !actor.totpSecret) {
      throw new Error('Ative o Google Authenticator na sua conta antes de executar o expurgo definitivo.');
    }

    const totpCheck = await verifyTotpCodeClient(actor.totpSecret, totpCode, 1);
    if (!totpCheck.valid || totpCheck.matchedStep === null) {
      throw new Error('Código do Google Authenticator incorreto ou expirado.');
    }
    if (actor.totpLastStep !== undefined && totpCheck.matchedStep <= actor.totpLastStep) {
      throw new Error(
        'Este código do Google Authenticator já foi utilizado. Aguarde o próximo código de 30 segundos.'
      );
    }

    const nowIso = new Date().toISOString();
    const owner = db.credentials.find((c) => c.id === found.ownerUserId);
    anonymizeLocalCompanyIds(db, [found.company.id], nowIso);

    actor.totpLastStep = totpCheck.matchedStep;
    actor.updatedAt = nowIso;

    appendLocalAuditLog(db, {
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: 'founder',
      action: 'COMPANY_IMMEDIATE_PURGED',
      targetUserId: found.company.id,
      targetEmail: null,
      detail: `Expurgo imediato (antes do prazo de 30 dias) executado pelo Fundador para operação ${found.company.id} (tenant ${owner?.tenantId || ''}) em ${nowIso}; prazo normal seria ${found.company.purgeAfter || 'N/A'}. Dados pessoais removidos/anonimizados e registros fiscais mínimos preservados.`,
    });

    writeDatabase(db);
    return {
      ok: true,
      alreadyPurged: false,
      companyId: found.company.id,
      purgedAt: nowIso,
      message: 'Operação expurgada e anonimizada definitivamente antes do prazo de 30 dias.',
    };
  },

  // --- Shared Base: Final Clients (scoped by companyId) ---
  async getClientsByCompany(companyId: string): Promise<Client[]> {
    await delay(20);
    const db = readDatabase();
    return db.finalClients.filter((c) => c.companyId === companyId).map((c) => ({ ...c }));
  },

  async createClient(
    companyId: string,
    payload: Omit<Client, 'id' | 'companyId' | 'createdAt' | 'updatedAt'>
  ): Promise<Client> {
    await delay(50);
    const db = readDatabase();
    const now = new Date().toISOString();
    const created: Client = {
      ...payload,
      id: generateSecureId('fc'),
      companyId,
      createdAt: now,
      updatedAt: now,
    };
    db.finalClients = [created, ...db.finalClients];
    writeDatabase(db);
    return created;
  },

  async updateClient(
    clientId: string,
    updates: Partial<Omit<Client, 'id' | 'companyId' | 'createdAt'>>
  ): Promise<Client> {
    await delay(50);
    const db = readDatabase();
    const index = db.finalClients.findIndex((c) => c.id === clientId);
    if (index === -1) throw new Error('Cliente não encontrado.');
    const updated: Client = {
      ...db.finalClients[index],
      ...updates,
      updatedAt: new Date().toISOString(),
    };
    db.finalClients[index] = updated;
    writeDatabase(db);
    return updated;
  },

  async deleteClient(clientId: string): Promise<void> {
    await delay(50);
    const db = readDatabase();
    db.finalClients = db.finalClients.filter((c) => c.id !== clientId);
    writeDatabase(db);
  },

  // --- Shared Base: Events (scoped by companyId) ---
  async getEventsByCompany(companyId: string): Promise<EventItem[]> {
    await delay(20);
    const db = readDatabase();
    return db.events
      .filter((e) => e.companyId === companyId)
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((e) => ({ ...e }));
  },

  async createEvent(
    companyId: string,
    payload: Omit<EventItem, 'id' | 'companyId' | 'createdAt' | 'updatedAt'>
  ): Promise<EventItem> {
    await delay(50);
    const db = readDatabase();
    const now = new Date().toISOString();
    const created: EventItem = {
      ...payload,
      id: generateSecureId('ev'),
      companyId,
      createdAt: now,
      updatedAt: now,
    };
    db.events = [created, ...db.events];
    writeDatabase(db);
    return created;
  },

  async updateEvent(
    eventId: string,
    updates: Partial<Omit<EventItem, 'id' | 'companyId' | 'createdAt'>>
  ): Promise<EventItem> {
    await delay(50);
    const db = readDatabase();
    const index = db.events.findIndex((e) => e.id === eventId);
    if (index === -1) throw new Error('Evento não encontrado.');
    const updated: EventItem = {
      ...db.events[index],
      ...updates,
      updatedAt: new Date().toISOString(),
    };
    db.events[index] = updated;
    writeDatabase(db);
    return updated;
  },

  async deleteEvent(eventId: string): Promise<void> {
    await delay(50);
    const db = readDatabase();
    db.events = db.events.filter((e) => e.id !== eventId);
    writeDatabase(db);
  },

  async getSubscription(userId: string): Promise<SubscriptionState> {
    await delay(20);
    const db = readDatabase();
    if (!db.subscriptionByUser[userId]) {
      const cred = db.credentials.find((c) => c.id === userId);
      const isAdmin = cred ? isAdminRole(cred.role, cred.email) : false;
      db.subscriptionByUser[userId] = {
        ...DEFAULT_SUBSCRIPTION,
        enabledAddons: isAdmin
          ? createFullAddonMap()
          : { ...DEFAULT_SUBSCRIPTION.enabledAddons },
      };
      writeDatabase(db);
    }
    return {
      ...db.subscriptionByUser[userId],
      enabledAddons: { ...db.subscriptionByUser[userId].enabledAddons },
    };
  },

  async setAddonEnabled(
    userId: string,
    moduleId: AddonModuleId,
    enabled: boolean
  ): Promise<SubscriptionState> {
    await delay(50);
    const db = readDatabase();
    const current = db.subscriptionByUser[userId] || {
      ...DEFAULT_SUBSCRIPTION,
      enabledAddons: { ...DEFAULT_SUBSCRIPTION.enabledAddons },
    };
    const updated: SubscriptionState = {
      ...current,
      enabledAddons: {
        ...current.enabledAddons,
        [moduleId]: enabled,
      },
    };
    db.subscriptionByUser[userId] = updated;
    writeDatabase(db);
    return updated;
  },

  async getActionPlan(userId: string): Promise<ActionPlanItem[]> {
    await delay(20);
    const db = readDatabase();
    if (!db.actionPlanByUser[userId]) {
      db.actionPlanByUser[userId] = SEED_ACTION_PLAN.map((i) => ({ ...i, completed: false }));
      writeDatabase(db);
    }
    return db.actionPlanByUser[userId].map((i) => ({ ...i }));
  },

  async toggleActionPlanItem(userId: string, itemId: string): Promise<ActionPlanItem[]> {
    await delay(30);
    const db = readDatabase();
    const list =
      db.actionPlanByUser[userId] || SEED_ACTION_PLAN.map((i) => ({ ...i, completed: false }));
    const updated = list.map((item) =>
      item.id === itemId
        ? {
            ...item,
            completed: !item.completed,
            dueLabel: !item.completed ? 'Concluído' : 'Pendente',
          }
        : item
    );
    db.actionPlanByUser[userId] = updated;
    writeDatabase(db);
    return updated;
  },

  async getNotifications(userId: string): Promise<NotificationItem[]> {
    await delay(15);
    const db = readDatabase();
    if (!db.notificationsByUser[userId]) {
      db.notificationsByUser[userId] = [];
      writeDatabase(db);
    }
    return db.notificationsByUser[userId].map((n) => ({ ...n }));
  },

  async markAllNotificationsRead(userId: string): Promise<NotificationItem[]> {
    await delay(25);
    const db = readDatabase();
    const list = (db.notificationsByUser[userId] || []).map((n) => ({ ...n, read: true }));
    db.notificationsByUser[userId] = list;
    writeDatabase(db);
    return list;
  },

  async getMentorClientsWithStatus(): Promise<{
    clients: ClientAccount[];
    emailDeliveryStatus?: EmailDeliveryStatusSummary;
  }> {
    if (isCloudflareApiConfigured()) {
      const res = await apiClient.listAdminUsersWithStatus();
      return {
        clients: res.users
          .filter((u) => normalizeUserRole(u.role, u.email) === 'client')
          .map(mapRemoteAdminUserToClientAccount),
        emailDeliveryStatus: res.emailDeliveryStatus,
      };
    }
    await delay(40);
    const db = readDatabase();
    const clients = db.mentorClients.map((c) => {
      const cred = db.credentials.find((cr) => cr.id === c.id || cr.email === c.email);
      return {
        ...c,
        enabledAddons: [...c.enabledAddons],
        totpEnabled: cred ? Boolean(cred.totpEnabled) : c.totpEnabled,
        mustChangePassword: cred ? Boolean(cred.mustChangePassword) : c.mustChangePassword,
        tempPasswordExpiresAt: cred?.tempPasswordExpiresAt || c.tempPasswordExpiresAt,
        isTest: cred ? Boolean(cred.isTest) : c.isTest,
      };
    });
    const events = db.emailDeliveryEvents || [];
    return {
      clients,
      emailDeliveryStatus: {
        emailConfigured: false,
        pendingCount: events.filter((e) => e.status !== 'SENT').length,
        recentEvents: events.slice(0, 10),
      },
    };
  },

  async getConfigDiagnostics(): Promise<AdminConfigDiagnostics | null> {
    if (isCloudflareApiConfigured()) {
      return apiClient.getConfigDiagnostics();
    }

    await delay(30);
    const db = readDatabase();
    const actor = db.credentials.find((c) => c.id === db.sessionUserId);
    if (!actor || !isFounderRole(actor.role, actor.email)) {
      return null;
    }
    const sov = await this.getFounderSovereignty();
    return sov.configDiagnostics || null;
  },

  async getMentorClients(): Promise<ClientAccount[]> {
    const res = await this.getMentorClientsWithStatus();
    return res.clients;
  },

  async toggleClientAddon(clientId: string, moduleId: AddonModuleId): Promise<ClientAccount[]> {
    if (isCloudflareApiConfigured()) {
      const current = await this.getMentorClients();
      const target = current.find((c) => c.id === clientId);
      if (!target) return current;
      const enabledMap: Record<AddonModuleId, boolean> = {
        financeiro: target.enabledAddons.includes('financeiro'),
        juridico: target.enabledAddons.includes('juridico'),
        comercial: target.enabledAddons.includes('comercial'),
        operacional: target.enabledAddons.includes('operacional'),
        equipe: target.enabledAddons.includes('equipe'),
        acervo: target.enabledAddons.includes('acervo'),
      };
      enabledMap[moduleId] = !enabledMap[moduleId];
      await apiClient.updateAdminUser({ userId: clientId, enabledAddons: enabledMap });
      return this.getMentorClients();
    }

    await delay(50);
    const db = readDatabase();
    let targetEmail = '';
    let nextEnabledState = false;

    db.mentorClients = db.mentorClients.map((client) => {
      if (client.id !== clientId) return client;
      targetEmail = client.email.toLowerCase();
      const hasAddon = client.enabledAddons.includes(moduleId);
      nextEnabledState = !hasAddon;
      const nextAddons = hasAddon
        ? client.enabledAddons.filter((m) => m !== moduleId)
        : [...client.enabledAddons, moduleId];
      return {
        ...client,
        enabledAddons: nextAddons,
        mrr: 299 + nextAddons.length * 119,
      };
    });

    if (targetEmail) {
      const matchingCred = db.credentials.find((c) => c.email.toLowerCase() === targetEmail);
      if (matchingCred && db.subscriptionByUser[matchingCred.id]) {
        db.subscriptionByUser[matchingCred.id].enabledAddons[moduleId] = nextEnabledState;
      }
    }

    writeDatabase(db);
    return db.mentorClients.map((c) => ({ ...c, enabledAddons: [...c.enabledAddons] }));
  },

  async toggleClientSuspension(clientId: string): Promise<ClientAccount[]> {
    if (isCloudflareApiConfigured()) {
      const current = await this.getMentorClients();
      const target = current.find((c) => c.id === clientId);
      if (!target) return current;
      const nextStatus = target.subscriptionStatus === 'SUSPENSA' ? 'ATIVA' : 'SUSPENSA';
      await apiClient.updateAdminUser({ userId: clientId, subscriptionStatus: nextStatus });
      return this.getMentorClients();
    }

    await delay(50);
    const db = readDatabase();
    const targetCred = db.credentials.find((c) => c.id === clientId);
    if (targetCred && isFounderRole(targetCred.role, targetCred.email)) {
      throw new Error(
        'Operação bloqueada pela Garantia do Criador: contas com cargo founder não podem ser suspensas.'
      );
    }

    let targetEmail = '';
    let isSuspended = false;

    db.mentorClients = db.mentorClients.map((client) => {
      if (client.id !== clientId) return client;
      targetEmail = client.email.toLowerCase();
      const nextStatus: ClientAccount['subscriptionStatus'] =
        client.subscriptionStatus === 'SUSPENSA' ? 'ATIVA' : 'SUSPENSA';
      isSuspended = nextStatus === 'SUSPENSA';
      return {
        ...client,
        subscriptionStatus: nextStatus,
      };
    });

    if (targetEmail) {
      const matchingCred = db.credentials.find((c) => c.email.toLowerCase() === targetEmail);
      if (matchingCred) {
        matchingCred.subscriptionStatus = isSuspended ? 'SUSPENSA' : 'ATIVA';
        matchingCred.tokenVersion = (matchingCred.tokenVersion || 1) + 1;
        if (db.subscriptionByUser[matchingCred.id]) {
          db.subscriptionByUser[matchingCred.id].status = isSuspended ? 'PENDENTE' : 'ATIVA';
        }
      }
    }

    writeDatabase(db);
    return db.mentorClients.map((c) => ({ ...c, enabledAddons: [...c.enabledAddons] }));
  },

  async generateClientAccess(input: {
    ownerName: string;
    email: string;
    companyName: string;
    companyType: 'PF' | 'PJ';
    cityState: string;
    planName: string;
    enabledAddons: AddonModuleId[];
    isTest?: boolean;
  }): Promise<{ client: ClientAccount; provisionalPassword: string; tempPasswordExpiresAt?: string }> {
    if (isCloudflareApiConfigured()) {
      const res = await apiClient.createAdminUser({
        name: input.ownerName,
        email: input.email,
        companyName: input.companyName,
        companyType: input.companyType,
        cityState: input.cityState,
        planName: input.planName,
        planModules: input.enabledAddons,
        role: 'client',
        isTest: input.isTest,
      });
      return {
        client: mapRemoteAdminUserToClientAccount(res.user),
        provisionalPassword: res.provisionalPassword,
        tempPasswordExpiresAt: res.tempPasswordExpiresAt,
      };
    }

    await delay(80);
    const db = readDatabase();
    const normalizedEmail = input.email.trim().toLowerCase();

    if (db.credentials.some((c) => c.email.toLowerCase() === normalizedEmail)) {
      throw new Error('Já existe uma conta cadastrada com este e-mail.');
    }

    const provisionalPassword = generateSecureProvisionalPassword();
    const passwordHash = await hashLocalPassword(provisionalPassword);
    const userId = generateSecureId('usr');
    const tenantId = generateSecureId('tenant');
    const now = new Date().toISOString();
    const tempPasswordExpiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000).toISOString();

    db.credentials.push({
      id: userId,
      tenantId,
      name: input.ownerName.trim(),
      email: normalizedEmail,
      passwordHash,
      role: 'client',
      companyName: input.companyName.trim(),
      subscriptionStatus: 'PENDENTE_PRIMEIRO_ACESSO',
      planName: input.planName,
      mustChangePassword: true,
      tempPasswordExpiresAt,
      tempPasswordUsed: false,
      isTest: Boolean(input.isTest),
      totpEnabled: false,
      tokenVersion: 1,
      createdAt: now,
      updatedAt: now,
    });

    db.companiesByUser[userId] = [];
    db.activeCompanyByUser[userId] = null;
    const enabledMap: Record<AddonModuleId, boolean> = {
      financeiro: input.enabledAddons.includes('financeiro'),
      juridico: input.enabledAddons.includes('juridico'),
      comercial: input.enabledAddons.includes('comercial'),
      operacional: input.enabledAddons.includes('operacional'),
      equipe: input.enabledAddons.includes('equipe'),
      acervo: input.enabledAddons.includes('acervo'),
    };
    db.subscriptionByUser[userId] = {
      planName: input.planName,
      status: 'ATIVA',
      renewalDate: '',
      enabledAddons: enabledMap,
    };

    const newClient: ClientAccount = {
      id: userId,
      tenantId,
      role: 'client',
      ownerName: input.ownerName.trim(),
      email: normalizedEmail,
      companyName: input.companyName.trim(),
      companyType: input.companyType,
      cityState: input.cityState.trim(),
      subscriptionStatus: 'PENDENTE_PRIMEIRO_ACESSO',
      planName: input.planName,
      mrr: 299 + input.enabledAddons.length * 119,
      mentorshipProgress: 0,
      enabledAddons: [...input.enabledAddons],
      totpEnabled: false,
      mustChangePassword: true,
      tempPasswordExpiresAt,
      isTest: Boolean(input.isTest),
      createdAt: now,
    };

    db.mentorClients = [newClient, ...db.mentorClients];

    const actor = db.credentials.find((c) => c.id === db.sessionUserId);
    if (actor) {
      appendLocalAuditLog(db, {
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.role,
        action: 'CREATE_CLIENT',
        targetUserId: userId,
        targetEmail: normalizedEmail,
        detail: `Cliente${input.isTest ? ' (conta de teste)' : ''} provisionado com senha temporária de 72h e tenant (${tenantId}).`,
      });
    }

    writeDatabase(db);
    return { client: newClient, provisionalPassword, tempPasswordExpiresAt };
  },

  async adminSecurityAction(
    userId: string,
    securityAction: 'RESET_2FA' | 'REGENERATE_TEMP_PASSWORD' | 'GENERATE_RESET_LINK'
  ): Promise<{
    provisionalPassword?: string;
    tempPasswordExpiresAt?: string;
    resetUrl?: string;
    expiresAt?: string;
  }> {
    if (isCloudflareApiConfigured()) {
      return apiClient.adminSecurityAction(userId, securityAction);
    }

    await delay(50);
    const db = readDatabase();
    const actor = db.credentials.find((c) => c.id === db.sessionUserId);
    if (!actor || !isAdminRole(actor.role, actor.email)) {
      throw new Error('Acesso restrito a administradores.');
    }
    const target = db.credentials.find((c) => c.id === userId);
    if (!target) throw new Error('Conta não encontrada.');
    if (isFounderRole(target.role, target.email)) {
      throw new Error(
        'Operação bloqueada pela Garantia do Criador: contas founder são imutáveis (HTTP 403).'
      );
    }
    if (
      normalizeUserRole(target.role, target.email) === 'master_admin' &&
      !isFounderRole(actor.role, actor.email)
    ) {
      throw new Error('Apenas o Fundador pode gerenciar credenciais de Admin Mestre.');
    }

    const nowIso = new Date().toISOString();
    if (securityAction === 'RESET_2FA') {
      const provisionalPassword = generateSecureProvisionalPassword();
      const tempPasswordExpiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000).toISOString();
      target.passwordHash = await hashLocalPassword(provisionalPassword);
      target.mustChangePassword = true;
      target.tempPasswordUsed = false;
      target.tempPasswordExpiresAt = tempPasswordExpiresAt;
      target.failedLoginAttempts = 0;
      target.loginLockedUntil = undefined;
      target.totpEnabled = false;
      target.totpSecret = undefined;
      target.totpPendingSecret = undefined;
      target.totpLastStep = undefined;
      target.recoveryCodeHashes = [];
      if (target.subscriptionStatus !== 'SUSPENSA') {
        target.subscriptionStatus = 'PENDENTE_PRIMEIRO_ACESSO';
      }
      target.tokenVersion = (target.tokenVersion || 1) + 1;
      target.updatedAt = nowIso;
      appendLocalAuditLog(db, {
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.role,
        action: 'ADMIN_RESET_2FA',
        targetUserId: target.id,
        targetEmail: target.email,
        detail: `2FA resetado com obrigação de novo primeiro acesso completo (senha temporária 72h + troca obrigatória + nova ativação 2FA). Sessões revogadas (v${target.tokenVersion}).`,
      });
      writeDatabase(db);
      return { provisionalPassword, tempPasswordExpiresAt };
    }

    if (securityAction === 'REGENERATE_TEMP_PASSWORD') {
      const provisionalPassword = generateSecureProvisionalPassword();
      const tempPasswordExpiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000).toISOString();
      target.passwordHash = await hashLocalPassword(provisionalPassword);
      target.mustChangePassword = true;
      target.tempPasswordUsed = false;
      target.tempPasswordExpiresAt = tempPasswordExpiresAt;
      target.failedLoginAttempts = 0;
      target.loginLockedUntil = undefined;
      target.tokenVersion = (target.tokenVersion || 1) + 1;
      target.updatedAt = nowIso;
      appendLocalAuditLog(db, {
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.role,
        action: 'REGENERATE_TEMP_PASSWORD',
        targetUserId: target.id,
        targetEmail: target.email,
        detail: `Nova senha temporária (72h) emitida; sessões revogadas (v${target.tokenVersion}).`,
      });
      writeDatabase(db);
      return { provisionalPassword, tempPasswordExpiresAt };
    }

    const rawToken = generateSecureId('rst');
    const tokenHash = await sha256HexClient(rawToken);
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
    db.resetTokens = [
      ...(db.resetTokens || []),
      { id: generateSecureId('prt'), userId: target.id, tokenHash, expiresAt },
    ];
    const origin =
      typeof window !== 'undefined' ? window.location.origin : 'https://app.buffetech.com.br';
    const resetUrl = `${origin}/redefinir-senha?token=${encodeURIComponent(rawToken)}`;
    appendLocalAuditLog(db, {
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: actor.role,
      action: 'ADMIN_GENERATED_RESET_LINK',
      targetUserId: target.id,
      targetEmail: target.email,
      detail: 'Link manual de redefinição de senha (30 min, uso único) gerado.',
    });
    writeDatabase(db);
    return { resetUrl, expiresAt };
  },

  // --- Soberania do Fundador (exclusively `role === 'founder'`) ---
  async getFounderSovereignty(): Promise<SoberaniaSnapshot> {
    if (isCloudflareApiConfigured()) {
      return apiClient.getFounderSovereignty();
    }

    await delay(40);
    const db = readDatabase();
    const actor = db.credentials.find((c) => c.id === db.sessionUserId);
    if (!actor || !isFounderRole(actor.role, actor.email)) {
      throw new Error('Acesso exclusivo do Fundador (Soberania do Fundador).');
    }

    const founder =
      db.credentials.find((c) => isFounderRole(c.role, c.email)) ||
      createFounderCredential(new Date().toISOString());

    const serialize = (c: StoredCredential): AdminAccountSummary => ({
      id: c.id,
      tenantId: c.tenantId,
      name: c.name,
      email: c.email,
      role: normalizeUserRole(c.role, c.email),
      phone: c.phone || '',
      companyName: c.companyName || '',
      mustChangePassword: c.mustChangePassword,
      tempPasswordExpiresAt: c.tempPasswordExpiresAt,
      totpEnabled: Boolean(c.totpEnabled),
      isTest: Boolean(c.isTest),
      testExpiresAt: c.testExpiresAt || null,
      lastLoginAt: c.lastLoginAt || null,
      subscriptionStatus: c.subscriptionStatus,
      planName: c.planName,
      tokenVersion: c.tokenVersion || 1,
      createdAt: c.createdAt,
      updatedAt: c.updatedAt,
    });

    const allNonFounder = db.credentials
      .filter((c) => !isFounderRole(c.role, c.email))
      .map(serialize);

    const events = db.emailDeliveryEvents || [];

    return {
      founder: {
        id: founder.id,
        tenantId: founder.tenantId,
        name: founder.name,
        email: founder.email,
        role: 'founder',
        createdAt: founder.createdAt,
      },
      masterAdmins: allNonFounder.filter((a) => a.role === 'master_admin'),
      allAccounts: allNonFounder,
      auditLogs: [...(db.auditLogs || [])],
      emailDeliveryStatus: {
        emailConfigured: false,
        pendingCount: events.filter((e) => e.status !== 'SENT').length,
        recentEvents: events.slice(0, 10),
      },
    };
  },

  async createMasterAdmin(input: {
    name: string;
    email: string;
    phone?: string;
    isTest?: boolean;
    confirmed?: boolean;
    totpCode?: string;
  }): Promise<{ provisionalPassword: string; tempPasswordExpiresAt?: string }> {
    if (isCloudflareApiConfigured()) {
      const res = await apiClient.postFounderSovereigntyAction({
        action: 'CREATE_MASTER_ADMIN',
        name: input.name,
        email: input.email,
        phone: input.phone,
        isTest: false,
        confirmed: input.confirmed ?? true,
        totpCode: input.totpCode,
      });
      return {
        provisionalPassword: res.provisionalPassword || '',
        tempPasswordExpiresAt: res.tempPasswordExpiresAt,
      };
    }

    await delay(70);
    const db = readDatabase();
    const actor = db.credentials.find((c) => c.id === db.sessionUserId);
    if (!actor || !isFounderRole(actor.role, actor.email)) {
      throw new Error('Apenas o Fundador pode criar contas de Admin Mestre.');
    }

    const email = input.email.trim().toLowerCase();
    if (db.credentials.some((c) => c.email.toLowerCase() === email)) {
      throw new Error('Já existe uma conta cadastrada com este e-mail.');
    }

    const provisionalPassword = generateSecureProvisionalPassword();
    const passwordHash = await hashLocalPassword(provisionalPassword);
    const userId = generateSecureId('adm');
    const tenantId = generateSecureId('tenant');
    const now = new Date().toISOString();
    const tempPasswordExpiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000).toISOString();

    db.credentials.push({
      id: userId,
      tenantId,
      name: input.name.trim(),
      email,
      passwordHash,
      role: 'master_admin',
      phone: input.phone?.trim() || '',
      subscriptionStatus: 'PENDENTE_PRIMEIRO_ACESSO',
      planName: `Admin Mestre ${BRAND_CONFIG.name}`,
      mustChangePassword: true,
      tempPasswordExpiresAt,
      tempPasswordUsed: false,
      isTest: Boolean(input.isTest),
      totpEnabled: false,
      tokenVersion: 1,
      createdAt: now,
      updatedAt: now,
    });
    db.companiesByUser[userId] = [];
    db.activeCompanyByUser[userId] = null;
    db.subscriptionByUser[userId] = {
      planName: `Admin Mestre ${BRAND_CONFIG.name}`,
      status: 'ATIVA',
      renewalDate: '',
      enabledAddons: createFullAddonMap(),
    };

    appendLocalAuditLog(db, {
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: 'founder',
      action: 'CREATE_MASTER_ADMIN',
      targetUserId: userId,
      targetEmail: email,
      detail: `Novo Admin Mestre (${input.name.trim()}) criado pelo Fundador com senha temporária de 72h e tenant ${tenantId}.`,
    });

    writeDatabase(db);
    return { provisionalPassword, tempPasswordExpiresAt };
  },

  async toggleMasterAdminStatus(targetUserId: string, totpCode?: string): Promise<void> {
    if (isCloudflareApiConfigured()) {
      await apiClient.postFounderSovereigntyAction({
        action: 'TOGGLE_MASTER_STATUS',
        targetUserId,
        totpCode,
      });
      return;
    }

    await delay(50);
    const db = readDatabase();
    const actor = db.credentials.find((c) => c.id === db.sessionUserId);
    if (!actor || !isFounderRole(actor.role, actor.email)) {
      throw new Error('Acesso exclusivo do Fundador.');
    }
    const target = db.credentials.find((c) => c.id === targetUserId);
    if (!target) throw new Error('Conta alvo não encontrada.');
    if (isFounderRole(target.role, target.email)) {
      throw new Error(
        'Operação bloqueada pela Garantia do Criador: conta founder não pode ser suspensa.'
      );
    }

    const nextStatus = target.subscriptionStatus === 'SUSPENSA' ? 'ATIVA' : 'SUSPENSA';
    target.subscriptionStatus = nextStatus;
    target.tokenVersion = (target.tokenVersion || 1) + 1;
    target.updatedAt = new Date().toISOString();

    appendLocalAuditLog(db, {
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: 'founder',
      action: nextStatus === 'SUSPENSA' ? 'SUSPEND_MASTER_ADMIN' : 'REACTIVATE_MASTER_ADMIN',
      targetUserId: target.id,
      targetEmail: target.email,
      detail: `Admin Mestre alterado para ${nextStatus}.`,
    });

    writeDatabase(db);
  },

  async deleteMasterAdmin(
    targetUserId: string,
    totpCode?: string,
    confirmed = true
  ): Promise<void> {
    if (isCloudflareApiConfigured()) {
      await apiClient.postFounderSovereigntyAction({
        action: 'DELETE_MASTER_ADMIN',
        targetUserId,
        confirmed,
        totpCode,
      });
      return;
    }

    await delay(50);
    const db = readDatabase();
    const actor = db.credentials.find((c) => c.id === db.sessionUserId);
    if (!actor || !isFounderRole(actor.role, actor.email)) {
      throw new Error('Acesso exclusivo do Fundador.');
    }
    const target = db.credentials.find((c) => c.id === targetUserId);
    if (!target) throw new Error('Conta alvo não encontrada.');
    if (isFounderRole(target.role, target.email)) {
      throw new Error(
        'Operação bloqueada pela Garantia do Criador: conta founder não pode ser excluída.'
      );
    }

    db.credentials = db.credentials.filter((c) => c.id !== targetUserId);
    appendLocalAuditLog(db, {
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: 'founder',
      action: 'DELETE_MASTER_ADMIN',
      targetUserId: target.id,
      targetEmail: target.email,
      detail: `Admin Mestre (${target.name}) removido permanentemente pelo Fundador.`,
    });

    writeDatabase(db);
  },

  async emergencyLockAccount(targetUserId: string, totpCode?: string): Promise<void> {
    if (isCloudflareApiConfigured()) {
      await apiClient.postFounderSovereigntyAction({
        action: 'EMERGENCY_LOCK',
        targetUserId,
        totpCode,
      });
      return;
    }

    await delay(50);
    const db = readDatabase();
    const actor = db.credentials.find((c) => c.id === db.sessionUserId);
    if (!actor || !isFounderRole(actor.role, actor.email)) {
      throw new Error('Acesso exclusivo do Fundador.');
    }
    const target = db.credentials.find((c) => c.id === targetUserId);
    if (!target) throw new Error('Conta alvo não encontrada.');
    if (isFounderRole(target.role, target.email)) {
      throw new Error(
        'Operação bloqueada pela Garantia do Criador: conta founder não pode ser bloqueada.'
      );
    }

    target.subscriptionStatus = 'SUSPENSA';
    target.tokenVersion = (target.tokenVersion || 1) + 1;
    target.updatedAt = new Date().toISOString();
    db.mentorClients = db.mentorClients.map((c) =>
      c.email.toLowerCase() === target.email.toLowerCase()
        ? { ...c, subscriptionStatus: 'SUSPENSA' }
        : c
    );

    appendLocalAuditLog(db, {
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: 'founder',
      action: 'EMERGENCY_LOCK',
      targetUserId: target.id,
      targetEmail: target.email,
      detail: `Bloqueio de emergência acionado: conta suspensa e sessões revogadas (v${target.tokenVersion}).`,
    });

    writeDatabase(db);
  },

  async sovereigntySecurityAction(
    targetUserId: string,
    action: 'RESET_2FA' | 'REGENERATE_TEMP_PASSWORD' | 'GENERATE_RESET_LINK',
    totpCode?: string,
    confirmed?: boolean
  ): Promise<{
    provisionalPassword?: string;
    tempPasswordExpiresAt?: string;
    resetUrl?: string;
    expiresAt?: string;
  }> {
    if (isCloudflareApiConfigured()) {
      return apiClient.postFounderSovereigntyAction({
        action,
        targetUserId,
        ...(confirmed !== undefined ? { confirmed } : {}),
        totpCode,
      });
    }
    return this.adminSecurityAction(
      targetUserId,
      action === 'REGENERATE_TEMP_PASSWORD' ? 'RESET_2FA' : action
    );
  },

  async emergencyRecoverAccount(
    targetUserId: string,
    totpCode?: string
  ): Promise<{ recoveryPassword: string }> {
    if (isCloudflareApiConfigured()) {
      const res = await apiClient.postFounderSovereigntyAction({
        action: 'EMERGENCY_RECOVER',
        targetUserId,
        totpCode,
      });
      return { recoveryPassword: res.recoveryPassword || '' };
    }

    await delay(60);
    const db = readDatabase();
    const actor = db.credentials.find((c) => c.id === db.sessionUserId);
    if (!actor || !isFounderRole(actor.role, actor.email)) {
      throw new Error('Acesso exclusivo do Fundador.');
    }
    const target = db.credentials.find((c) => c.id === targetUserId);
    if (!target) throw new Error('Conta alvo não encontrada.');
    if (isFounderRole(target.role, target.email)) {
      throw new Error('Operação bloqueada pela Garantia do Criador.');
    }

    const recoveryPassword = generateSecureProvisionalPassword();
    target.passwordHash = await hashLocalPassword(recoveryPassword);
    target.subscriptionStatus = 'ATIVA';
    target.mustChangePassword = true;
    target.tempPasswordUsed = false;
    target.tempPasswordExpiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000).toISOString();
    target.failedLoginAttempts = 0;
    target.loginLockedUntil = undefined;
    target.tokenVersion = (target.tokenVersion || 1) + 1;
    target.updatedAt = new Date().toISOString();
    db.mentorClients = db.mentorClients.map((c) =>
      c.email.toLowerCase() === target.email.toLowerCase()
        ? { ...c, subscriptionStatus: 'ATIVA' }
        : c
    );

    appendLocalAuditLog(db, {
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: 'founder',
      action: 'EMERGENCY_RECOVER',
      targetUserId: target.id,
      targetEmail: target.email,
      detail: `Recuperação de emergência acionada: conta reativada com senha temporária de 72h (v${target.tokenVersion}).`,
    });

    writeDatabase(db);
    return { recoveryPassword };
  },

  async listTestAdmins(): Promise<TestAdminInventorySnapshot> {
    if (isCloudflareApiConfigured()) {
      return apiClient.listTestAdmins();
    }
    await delay(30);
    const db = readDatabase();
    const actor = db.credentials.find((c) => c.id === db.sessionUserId);
    if (!actor || !isFounderRole(actor.role, actor.email)) {
      throw new Error('Acesso exclusivo do Fundador.');
    }
    const masterAdmins = db.credentials
      .filter((c) => !isFounderRole(c.role, c.email) && normalizeUserRole(c.role, c.email) === 'master_admin')
      .map(toLocalTestAdminSummary);
    return {
      testAdmins: masterAdmins.filter((a) => a.isTest),
      adminInventory: masterAdmins,
    };
  },

  async createTestAdmin(payload: {
    name: string;
    email: string;
    validity: TestAdminValidity;
    totpCode?: string;
  }): Promise<{
    user: TestAdminAccountSummary;
    provisionalPassword: string;
    tempPasswordExpiresAt: string;
  }> {
    if (isCloudflareApiConfigured()) {
      const res = await apiClient.createTestAdmin(payload);
      return {
        user: res.user,
        provisionalPassword: res.provisionalPassword,
        tempPasswordExpiresAt: res.tempPasswordExpiresAt,
      };
    }

    await delay(60);
    const db = readDatabase();
    const actor = db.credentials.find((c) => c.id === db.sessionUserId);
    if (!actor || !isFounderRole(actor.role, actor.email)) {
      throw new Error('Apenas o Fundador pode criar usuários teste administradores.');
    }
    const email = payload.email.trim().toLowerCase();
    const existing = db.credentials.find((c) => c.email.toLowerCase() === email);
    if (existing) {
      const existingIsTestAdmin =
        Boolean(existing.isTest) &&
        !isFounderRole(existing.role, existing.email) &&
        normalizeUserRole(existing.role, existing.email) === 'master_admin';
      throw new ApiClientError(
        existingIsTestAdmin
          ? 'Já existe um usuário teste administrador com este e-mail. Nada foi sobrescrito — use a opção de gerar nova senha temporária se desejar resetá-lo.'
          : 'Já existe uma conta cadastrada com este e-mail.',
        409,
        'EMAIL_ALREADY_EXISTS',
        existingIsTestAdmin
          ? { existingIsTestAdmin: true, existingUserId: existing.id }
          : undefined
      );
    }

    const provisionalPassword = generateSecureProvisionalPassword();
    const passwordHash = await hashLocalPassword(provisionalPassword);
    const userId = generateSecureId('tadm');
    const tenantId = generateSecureId('tenant');
    const nowIso = new Date().toISOString();
    const tempPasswordExpiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000).toISOString();
    const testExpiresAt = computeLocalValidityExpiresAt(payload.validity);

    const newCred: StoredCredential = {
      id: userId,
      tenantId,
      name: payload.name.trim(),
      email,
      passwordHash,
      role: 'master_admin',
      subscriptionStatus: 'PENDENTE_PRIMEIRO_ACESSO',
      planName: `Admin Mestre Teste ${BRAND_CONFIG.name}`,
      mustChangePassword: true,
      tempPasswordExpiresAt,
      tempPasswordUsed: false,
      isTest: true,
      testExpiresAt,
      testCreatedBy: actor.id,
      totpEnabled: false,
      tokenVersion: 1,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    db.credentials.push(newCred);
    db.companiesByUser[userId] = [];
    db.activeCompanyByUser[userId] = null;
    db.subscriptionByUser[userId] = {
      planName: `Admin Mestre Teste ${BRAND_CONFIG.name}`,
      status: 'ATIVA',
      renewalDate: '',
      enabledAddons: createFullAddonMap(),
    };
    appendLocalAuditLog(db, {
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: 'founder',
      action: 'TEST_ADMIN_CREATED',
      targetUserId: userId,
      targetEmail: email,
      detail: `Usuário teste administrador (${newCred.name}) criado com validade ${payload.validity}.`,
    });
    writeDatabase(db);
    return {
      user: toLocalTestAdminSummary(newCred),
      provisionalPassword,
      tempPasswordExpiresAt,
    };
  },

  async manageTestAdmin(payload: {
    userId: string;
    action: 'RENEW' | 'DEACTIVATE' | 'REACTIVATE' | 'REGENERATE_TEMP_PASSWORD';
    validity?: TestAdminValidity;
    confirmed?: boolean;
    totpCode?: string;
  }): Promise<{
    user: TestAdminAccountSummary;
    provisionalPassword?: string;
    tempPasswordExpiresAt?: string;
  }> {
    if (isCloudflareApiConfigured()) {
      const res = await apiClient.manageTestAdmin(payload);
      return {
        user: res.user,
        provisionalPassword: res.provisionalPassword,
        tempPasswordExpiresAt: res.tempPasswordExpiresAt,
      };
    }

    await delay(50);
    const db = readDatabase();
    const actor = db.credentials.find((c) => c.id === db.sessionUserId);
    if (!actor || !isFounderRole(actor.role, actor.email)) {
      throw new Error('Acesso exclusivo do Fundador.');
    }
    const target = db.credentials.find((c) => c.id === payload.userId);
    if (!target || isFounderRole(target.role, target.email)) {
      throw new Error('Conta alvo inválida ou protegida.');
    }

    const nowIso = new Date().toISOString();
    let provisionalPassword: string | undefined;
    let tempPasswordExpiresAt: string | undefined;

    if (payload.action === 'RENEW') {
      target.testExpiresAt = computeLocalValidityExpiresAt(payload.validity || '30d');
      target.updatedAt = nowIso;
      appendLocalAuditLog(db, {
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: 'founder',
        action: 'TEST_ADMIN_RENEWED',
        targetUserId: target.id,
        targetEmail: target.email,
        detail: `Validade da conta teste renovada (${payload.validity || '30d'}).`,
      });
    } else if (payload.action === 'DEACTIVATE') {
      target.subscriptionStatus = 'SUSPENSA';
      target.tokenVersion = (target.tokenVersion || 1) + 1;
      target.updatedAt = nowIso;
      db.trustedDevices = (db.trustedDevices || []).filter((td) => td.userId !== target.id);
      appendLocalAuditLog(db, {
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: 'founder',
        action: 'TEST_ADMIN_DEACTIVATED',
        targetUserId: target.id,
        targetEmail: target.email,
        detail: 'Conta administradora desativada e sessões revogadas.',
      });
    } else if (payload.action === 'REACTIVATE') {
      target.subscriptionStatus =
        target.mustChangePassword || !target.totpEnabled ? 'PENDENTE_PRIMEIRO_ACESSO' : 'ATIVA';
      target.updatedAt = nowIso;
      appendLocalAuditLog(db, {
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: 'founder',
        action: 'TEST_ADMIN_REACTIVATED',
        targetUserId: target.id,
        targetEmail: target.email,
        detail: 'Conta administradora reativada pelo Fundador.',
      });
    } else if (payload.action === 'REGENERATE_TEMP_PASSWORD') {
      if (!payload.confirmed) {
        throw new Error('Confirmação obrigatória.');
      }
      provisionalPassword = generateSecureProvisionalPassword();
      tempPasswordExpiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000).toISOString();
      target.passwordHash = await hashLocalPassword(provisionalPassword);
      target.mustChangePassword = true;
      target.tempPasswordUsed = false;
      target.tempPasswordExpiresAt = tempPasswordExpiresAt;
      target.totpEnabled = false;
      target.totpSecret = undefined;
      target.totpPendingSecret = undefined;
      target.recoveryCodeHashes = [];
      target.subscriptionStatus = 'PENDENTE_PRIMEIRO_ACESSO';
      target.tokenVersion = (target.tokenVersion || 1) + 1;
      target.updatedAt = nowIso;
      db.trustedDevices = (db.trustedDevices || []).filter((td) => td.userId !== target.id);
      appendLocalAuditLog(db, {
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: 'founder',
        action: 'TEST_ADMIN_TEMP_PASSWORD_REGENERATED',
        targetUserId: target.id,
        targetEmail: target.email,
        detail: 'Nova senha temporária emitida; sessões, 2FA e dispositivos confiáveis invalidados.',
      });
    }

    writeDatabase(db);
    return {
      user: toLocalTestAdminSummary(target),
      provisionalPassword,
      tempPasswordExpiresAt,
    };
  },

  async deleteTestAdmin(payload: {
    userId: string;
    confirmed: boolean;
    totpCode: string;
  }): Promise<void> {
    if (isCloudflareApiConfigured()) {
      await apiClient.deleteTestAdmin(payload);
      return;
    }

    await delay(50);
    const db = readDatabase();
    const actor = db.credentials.find((c) => c.id === db.sessionUserId);
    if (!actor || !isFounderRole(actor.role, actor.email)) {
      throw new Error('Acesso exclusivo do Fundador.');
    }
    const target = db.credentials.find((c) => c.id === payload.userId);
    if (!target || !target.isTest || isFounderRole(target.role, target.email)) {
      throw new Error('Conta teste inválida ou protegida.');
    }
    db.credentials = db.credentials.filter((c) => c.id !== payload.userId);
    db.trustedDevices = (db.trustedDevices || []).filter((td) => td.userId !== payload.userId);
    appendLocalAuditLog(db, {
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorRole: 'founder',
      action: 'TEST_ADMIN_DELETED',
      targetUserId: target.id,
      targetEmail: target.email,
      detail: `Usuário teste administrador (${target.name}) excluído permanentemente.`,
    });
    writeDatabase(db);
  },

  async getMentorshipCatalog(): Promise<MentorshipCatalog> {
    await delay(20);
    const db = readDatabase();
    return {
      modules: db.mentorshipCatalog.modules.map((m) => ({ ...m })),
      playbooks: db.mentorshipCatalog.playbooks.map((p) => ({ ...p })),
      defaultActionTasks: db.mentorshipCatalog.defaultActionTasks.map((t) => ({ ...t })),
    };
  },

  async saveMentorshipModule(input: MentorshipTrackModule): Promise<MentorshipCatalog> {
    await delay(30);
    const db = readDatabase();
    const idx = db.mentorshipCatalog.modules.findIndex((m) => m.id === input.id);
    if (idx !== -1) {
      db.mentorshipCatalog.modules[idx] = { ...input };
    } else {
      db.mentorshipCatalog.modules.push({ ...input });
    }
    writeDatabase(db);
    return this.getMentorshipCatalog();
  },

  async deleteMentorshipModule(moduleId: string): Promise<MentorshipCatalog> {
    await delay(25);
    const db = readDatabase();
    db.mentorshipCatalog.modules = db.mentorshipCatalog.modules.filter((m) => m.id !== moduleId);
    writeDatabase(db);
    return this.getMentorshipCatalog();
  },

  async saveMentorshipPlaybook(input: MentorshipPlaybook): Promise<MentorshipCatalog> {
    await delay(30);
    const db = readDatabase();
    const idx = db.mentorshipCatalog.playbooks.findIndex((p) => p.id === input.id);
    if (idx !== -1) {
      db.mentorshipCatalog.playbooks[idx] = { ...input };
    } else {
      db.mentorshipCatalog.playbooks.unshift({ ...input });
    }
    writeDatabase(db);
    return this.getMentorshipCatalog();
  },

  async deleteMentorshipPlaybook(playbookId: string): Promise<MentorshipCatalog> {
    await delay(25);
    const db = readDatabase();
    db.mentorshipCatalog.playbooks = db.mentorshipCatalog.playbooks.filter(
      (p) => p.id !== playbookId
    );
    writeDatabase(db);
    return this.getMentorshipCatalog();
  },

  async saveDefaultActionTask(input: Omit<ActionPlanItem, 'completed'>): Promise<MentorshipCatalog> {
    await delay(30);
    const db = readDatabase();
    const idx = db.mentorshipCatalog.defaultActionTasks.findIndex((t) => t.id === input.id);
    const taskRecord: ActionPlanItem = { ...input, completed: false };

    if (idx !== -1) {
      db.mentorshipCatalog.defaultActionTasks[idx] = taskRecord;
      for (const uid of Object.keys(db.actionPlanByUser)) {
        db.actionPlanByUser[uid] = db.actionPlanByUser[uid].map((t) =>
          t.id === input.id
            ? { ...t, title: input.title, pillar: input.pillar, dueLabel: input.dueLabel }
            : t
        );
      }
    } else {
      db.mentorshipCatalog.defaultActionTasks.push(taskRecord);
      for (const uid of Object.keys(db.actionPlanByUser)) {
        db.actionPlanByUser[uid] = [...db.actionPlanByUser[uid], { ...taskRecord }];
      }
    }

    writeDatabase(db);
    return this.getMentorshipCatalog();
  },

  async deleteDefaultActionTask(taskId: string): Promise<MentorshipCatalog> {
    await delay(25);
    const db = readDatabase();
    db.mentorshipCatalog.defaultActionTasks = db.mentorshipCatalog.defaultActionTasks.filter(
      (t) => t.id !== taskId
    );
    for (const uid of Object.keys(db.actionPlanByUser)) {
      db.actionPlanByUser[uid] = db.actionPlanByUser[uid].filter((t) => t.id !== taskId);
    }
    writeDatabase(db);
    return this.getMentorshipCatalog();
  },

  async getCompanyById(companyId: string): Promise<Company | null> {
    if (isCloudflareApiConfigured()) {
      try {
        const list = await apiClient.listCompanies();
        return list.find((c) => c.id === companyId && !c.deletedAt) || null;
      } catch {
        return null;
      }
    }
    await delay(15);
    const db = readDatabase();
    for (const list of Object.values(db.companiesByUser)) {
      const found = list.find((c) => c.id === companyId && !c.deletedAt);
      if (found) return { ...found };
    }
    return null;
  },

  async getEventById(eventId: string): Promise<EventItem | null> {
    await delay(15);
    const db = readDatabase();
    const found = db.events.find((e) => e.id === eventId);
    return found ? { ...found } : null;
  },

  async getClientById(clientId: string): Promise<Client | null> {
    await delay(15);
    const db = readDatabase();
    const found = db.finalClients.find((c) => c.id === clientId);
    return found ? { ...found } : null;
  },

  async isAddonEnabledForCompany(
    companyId: string,
    addonId: AddonModuleId
  ): Promise<boolean> {
    await delay(15);
    const db = readDatabase();
    for (const [ownerId, list] of Object.entries(db.companiesByUser)) {
      if (list.some((c) => c.id === companyId)) {
        const sub = db.subscriptionByUser[ownerId];
        return Boolean(sub?.enabledAddons?.[addonId]);
      }
    }
    return false;
  },

  async verifyCurrentUserTotpStepUp(userId: string, code: string): Promise<boolean> {
    const db = readDatabase();
    const cred = db.credentials.find((c) => c.id === userId);
    if (!cred || !cred.totpEnabled || !cred.totpSecret) {
      return false;
    }
    const clean = code.replace(/\s+/g, '');
    if (!/^\d{6}$/.test(clean)) return false;
    const verification = await verifyTotpCodeClient(cred.totpSecret, clean);
    if (!verification.valid || verification.matchedStep === null) return false;
    if (
      typeof cred.totpLastStep === 'number' &&
      verification.matchedStep <= cred.totpLastStep
    ) {
      return false;
    }
    cred.totpLastStep = verification.matchedStep;
    writeDatabase(db);
    return true;
  },
};
