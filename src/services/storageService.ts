import { BRAND_CONFIG } from '../config/brand';
import {
  FOUNDER_EMAIL,
  isAdminRole,
  isFounderRole,
  normalizeUserRole,
  type ActionPlanItem,
  type AddonModuleId,
  type AdminAccountSummary,
  type AdminAuditLogEntry,
  type AdminConfigDiagnostics,
  type Client,
  type ClientAccount,
  type Company,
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
  type TotpSetupPayload,
  type User,
  type UserRole,
} from '../types';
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
import { apiClient, isCloudflareApiConfigured, type RemoteAdminUser } from './apiClient';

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

interface PersistedDatabase {
  schemaVersion: number;
  credentials: StoredCredential[];
  sessionUserId: string | null;
  pendingAuthSession?: PendingAuthSessionLocal | null;
  resetTokens?: LocalResetTokenRecord[];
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
    name: 'Willian Correia',
    email: FOUNDER_EMAIL,
    passwordHash: FOUNDER_LOCAL_PASSWORD_HASH,
    role: 'founder',
    subscriptionStatus: 'ATIVA',
    planName: `Founder · ${BRAND_CONFIG.name}`,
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
    name: 'Administrador Mestre',
    email: MASTER_ADMIN_LOCAL_EMAIL,
    passwordHash: MASTER_ADMIN_LOCAL_PASSWORD_HASH,
    role: 'master_admin',
    subscriptionStatus: 'ATIVA',
    planName: `Admin Mestre · ${BRAND_CONFIG.name}`,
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
    avatarUrl: cred.avatarUrl,
    createdAt: cred.createdAt,
  };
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
    authStage: 'ONBOARDING' | 'TOTP_CHALLENGE';
    pendingSteps?: PendingAuthSteps;
    user?: User;
  }> {
    if (isCloudflareApiConfigured()) {
      const res = await apiClient.login(email, password, robotProof);
      const normalized = res.user
        ? {
            ...res.user,
            role: normalizeUserRole(res.user.role, res.user.email),
          }
        : undefined;
      return {
        authStage: res.authStage,
        pendingSteps: res.pendingSteps,
        user: normalized,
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
    currentPassword?: string
  ): Promise<{
    authStage: 'ONBOARDING' | 'AUTHENTICATED';
    pendingSteps?: PendingAuthSteps;
    user: User;
  }> {
    if (isCloudflareApiConfigured()) {
      const res = await apiClient.changePassword(newPassword, currentPassword);
      return {
        authStage: res.authStage,
        pendingSteps: res.pendingSteps,
        user: { ...res.user, role: normalizeUserRole(res.user.role, res.user.email) },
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

    cred.passwordHash = await hashLocalPassword(newPassword);
    cred.mustChangePassword = false;
    cred.tempPasswordUsed = true;
    cred.tempPasswordExpiresAt = undefined;
    cred.tokenVersion = (cred.tokenVersion || 1) + 1;
    cred.updatedAt = new Date().toISOString();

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

    if (!cred.totpEnabled) {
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

    writeDatabase(db);
    return {
      authStage: 'AUTHENTICATED',
      user: toPublicUser(cred),
    };
  },

  async setupTotp(payload?: {
    currentPassword?: string;
    currentTotpCode?: string;
  }): Promise<TotpSetupPayload> {
    if (isCloudflareApiConfigured()) {
      return apiClient.setupTotp(payload);
    }

    await delay(50);
    const db = readDatabase();
    const targetId = db.pendingAuthSession?.userId || db.sessionUserId;
    const cred = db.credentials.find((c) => c.id === targetId);
    if (!cred) throw new Error('Sessão não encontrada.');
    if (cred.mustChangePassword) {
      throw new Error('Conclua a criação da nova senha antes de ativar o Google Authenticator.');
    }

    if (cred.totpEnabled) {
      if (!payload?.currentPassword || !payload?.currentTotpCode) {
        throw new Error('Informe sua senha atual e o código atual do Google Authenticator.');
      }
      const passOk = await verifyLocalPassword(payload.currentPassword, cred.passwordHash);
      if (!passOk) throw new Error('Senha atual incorreta.');
      if (!cred.totpSecret) throw new Error('Configuração TOTP ausente.');
      const check = await verifyTotpCodeClient(cred.totpSecret, payload.currentTotpCode, 1);
      if (
        !check.valid ||
        check.matchedStep === null ||
        (cred.totpLastStep !== undefined && check.matchedStep <= cred.totpLastStep)
      ) {
        throw new Error('Código atual do Google Authenticator inválido ou já utilizado.');
      }
      cred.totpLastStep = check.matchedStep;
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
    if (!cred || !cred.totpPendingSecret) {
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

  async verifyTotp(payload: { code?: string; recoveryCode?: string }): Promise<{
    user: User;
    usedRecoveryCode?: boolean;
    remainingRecoveryCodes?: number;
    recoveryWarning?: string;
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
    writeDatabase(db);

    return {
      user: toPublicUser(cred),
      usedRecoveryCode,
      remainingRecoveryCodes,
      ...(usedRecoveryCode
        ? {
            recoveryWarning: `Você entrou usando um código de recuperação de uso único (${remainingRecoveryCodes} restante(s)). Gere novos códigos em Configurações.`,
          }
        : {}),
    };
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
    await delay(25);
    const db = readDatabase();
    return [...(db.companiesByUser[userId] || [])];
  },

  async getActiveCompanyId(userId: string): Promise<string | null> {
    await delay(15);
    const db = readDatabase();
    const companies = db.companiesByUser[userId] || [];
    const savedId = db.activeCompanyByUser[userId] || null;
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
    await delay(80);
    const db = readDatabase();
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
    await delay(60);
    const db = readDatabase();
    const list = db.companiesByUser[userId] || [];
    const index = list.findIndex((c) => c.id === companyId);
    if (index === -1) throw new Error('Empresa não encontrada.');

    const updated: Company = {
      ...list[index],
      ...updates,
      updatedAt: new Date().toISOString(),
    };
    list[index] = updated;
    db.companiesByUser[userId] = list;

    if (db.activeCompanyByUser[userId] === companyId && !updated.active) {
      const nextActive = list.find((c) => c.active && c.id !== companyId);
      db.activeCompanyByUser[userId] = nextActive ? nextActive.id : companyId;
    }

    writeDatabase(db);
    return updated;
  },

  async deleteCompany(userId: string, companyId: string): Promise<void> {
    await delay(50);
    const db = readDatabase();
    const list = (db.companiesByUser[userId] || []).filter((c) => c.id !== companyId);
    db.companiesByUser[userId] = list;
    db.finalClients = db.finalClients.filter((c) => c.companyId !== companyId);
    db.events = db.events.filter((e) => e.companyId !== companyId);
    if (db.activeCompanyByUser[userId] === companyId) {
      const nextActive = list.find((c) => c.active) || list[0];
      db.activeCompanyByUser[userId] = nextActive ? nextActive.id : null;
    }
    writeDatabase(db);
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
    configDiagnostics?: AdminConfigDiagnostics;
  }> {
    if (isCloudflareApiConfigured()) {
      const res = await apiClient.listAdminUsersWithStatus();
      return {
        clients: res.users
          .filter((u) => normalizeUserRole(u.role, u.email) === 'client')
          .map(mapRemoteAdminUserToClientAccount),
        emailDeliveryStatus: res.emailDeliveryStatus,
        configDiagnostics: res.configDiagnostics,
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
      target.totpEnabled = false;
      target.totpSecret = undefined;
      target.totpPendingSecret = undefined;
      target.totpLastStep = undefined;
      target.recoveryCodeHashes = [];
      target.tokenVersion = (target.tokenVersion || 1) + 1;
      target.updatedAt = nowIso;
      appendLocalAuditLog(db, {
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.role,
        action: 'ADMIN_RESET_2FA',
        targetUserId: target.id,
        targetEmail: target.email,
        detail: `2FA resetado e sessões revogadas (v${target.tokenVersion}).`,
      });
      writeDatabase(db);
      return {};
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
  }): Promise<{ provisionalPassword: string; tempPasswordExpiresAt?: string }> {
    if (isCloudflareApiConfigured()) {
      const res = await apiClient.postFounderSovereigntyAction({
        action: 'CREATE_MASTER_ADMIN',
        name: input.name,
        email: input.email,
        phone: input.phone,
        isTest: input.isTest,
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

  async toggleMasterAdminStatus(targetUserId: string): Promise<void> {
    if (isCloudflareApiConfigured()) {
      await apiClient.postFounderSovereigntyAction({
        action: 'TOGGLE_MASTER_STATUS',
        targetUserId,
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

  async deleteMasterAdmin(targetUserId: string): Promise<void> {
    if (isCloudflareApiConfigured()) {
      await apiClient.postFounderSovereigntyAction({
        action: 'DELETE_MASTER_ADMIN',
        targetUserId,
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

  async emergencyLockAccount(targetUserId: string): Promise<void> {
    if (isCloudflareApiConfigured()) {
      await apiClient.postFounderSovereigntyAction({
        action: 'EMERGENCY_LOCK',
        targetUserId,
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
    action: 'RESET_2FA' | 'REGENERATE_TEMP_PASSWORD' | 'GENERATE_RESET_LINK'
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
      });
    }
    return this.adminSecurityAction(targetUserId, action);
  },

  async emergencyRecoverAccount(targetUserId: string): Promise<{ recoveryPassword: string }> {
    if (isCloudflareApiConfigured()) {
      const res = await apiClient.postFounderSovereigntyAction({
        action: 'EMERGENCY_RECOVER',
        targetUserId,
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
    await delay(15);
    const db = readDatabase();
    for (const list of Object.values(db.companiesByUser)) {
      const found = list.find((c) => c.id === companyId);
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
};
