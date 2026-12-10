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
  type Client,
  type ClientAccount,
  type Company,
  type EventItem,
  type MentorshipCatalog,
  type MentorshipPlaybook,
  type MentorshipTrackModule,
  type NotificationItem,
  type SoberaniaSnapshot,
  type SubscriptionState,
  type User,
  type UserRole,
} from '../types';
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
const CURRENT_SCHEMA_VERSION = 5;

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
  tokenVersion: number;
  avatarUrl?: string;
  createdAt: string;
  updatedAt: string;
}

interface PersistedDatabase {
  schemaVersion: number;
  credentials: StoredCredential[];
  sessionUserId: string | null;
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
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const bytes = new Uint8Array(10);
  crypto.getRandomValues(bytes);
  let body = '';
  for (let i = 0; i < bytes.length; i += 1) {
    body += alphabet[bytes[i] % alphabet.length];
  }
  return `BT-${body.slice(0, 5)}-${body.slice(5)}`;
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

function toPublicUser(cred: StoredCredential): User {
  return {
    id: cred.id,
    tenantId: cred.tenantId,
    name: cred.name,
    email: cred.email,
    role: normalizeUserRole(cred.role, cred.email),
    mustChangePassword: cred.mustChangePassword,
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
  async getCurrentSession(): Promise<User | null> {
    if (isCloudflareApiConfigured()) {
      const details = await apiClient.getCurrentSessionDetails();
      if (details?.user) {
        const normalized: User = {
          ...details.user,
          role: normalizeUserRole(details.user.role, details.user.email),
        };
        syncCloudflareSubscriptionCache(normalized, details.subscription);
        return normalized;
      }
      return null;
    }
    await delay(20);
    const db = readDatabase();
    if (!db.sessionUserId) return null;
    const found = db.credentials.find((c) => c.id === db.sessionUserId);
    if (!found || found.subscriptionStatus === 'SUSPENSA') return null;
    return toPublicUser(found);
  },

  async authenticate(email: string, password: string): Promise<User> {
    if (isCloudflareApiConfigured()) {
      const res = await apiClient.login(email, password);
      const normalized: User = {
        ...res.user,
        role: normalizeUserRole(res.user.role, res.user.email),
      };
      syncCloudflareSubscriptionCache(normalized, res.subscription);
      return normalized;
    }

    await delay(100);
    const db = readDatabase();
    const normalizedEmail = email.trim().toLowerCase();
    const found = db.credentials.find((c) => c.email.toLowerCase() === normalizedEmail);

    if (!found) {
      throw new Error('E-mail ou senha inválidos. Verifique as credenciais e tente novamente.');
    }

    const passwordValid = await verifyLocalPassword(password, found.passwordHash);
    if (!passwordValid) {
      throw new Error('E-mail ou senha inválidos. Verifique as credenciais e tente novamente.');
    }

    if (found.subscriptionStatus === 'SUSPENSA') {
      throw new Error(
        'Sua conta está bloqueada ou suspensa. Entre em contato com suporte@buffetech.com.br.'
      );
    }

    db.sessionUserId = found.id;
    writeDatabase(db);
    return toPublicUser(found);
  },

  async updatePassword(
    userId: string,
    newPassword: string,
    currentPassword?: string
  ): Promise<User> {
    if (isCloudflareApiConfigured()) {
      const updated = await apiClient.changePassword(newPassword, currentPassword);
      return { ...updated, role: normalizeUserRole(updated.role, updated.email) };
    }
    await delay(80);
    const db = readDatabase();
    const cred = db.credentials.find((c) => c.id === userId);
    if (!cred) throw new Error('Usuário não encontrado.');

    if (!cred.mustChangePassword && currentPassword) {
      const valid = await verifyLocalPassword(currentPassword, cred.passwordHash);
      if (!valid) throw new Error('Senha atual incorreta.');
    }

    cred.passwordHash = await hashLocalPassword(newPassword);
    cred.mustChangePassword = false;
    cred.tokenVersion = (cred.tokenVersion || 1) + 1;
    cred.updatedAt = new Date().toISOString();
    if (cred.subscriptionStatus === 'PENDENTE_PRIMEIRO_ACESSO') {
      cred.subscriptionStatus = 'ATIVA';
    }

    const matchingClient = db.mentorClients.find(
      (c) => c.email.toLowerCase() === cred.email.toLowerCase()
    );
    if (matchingClient && matchingClient.subscriptionStatus === 'PENDENTE_PRIMEIRO_ACESSO') {
      matchingClient.subscriptionStatus = 'ATIVA';
    }

    writeDatabase(db);
    return toPublicUser(cred);
  },

  async logout(): Promise<void> {
    if (isCloudflareApiConfigured()) {
      apiClient.clearToken();
      return;
    }
    await delay(20);
    const db = readDatabase();
    db.sessionUserId = null;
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

  async getMentorClients(): Promise<ClientAccount[]> {
    if (isCloudflareApiConfigured()) {
      const remoteUsers = await apiClient.listAdminUsers();
      return remoteUsers
        .filter((u) => normalizeUserRole(u.role, u.email) === 'client')
        .map(mapRemoteAdminUserToClientAccount);
    }
    await delay(40);
    const db = readDatabase();
    return db.mentorClients.map((c) => ({ ...c, enabledAddons: [...c.enabledAddons] }));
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
  }): Promise<{ client: ClientAccount; provisionalPassword: string }> {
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
      });
      return {
        client: mapRemoteAdminUserToClientAccount(res.user),
        provisionalPassword: res.provisionalPassword,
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
      provisionalPassword,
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
        detail: `Cliente provisionado com tenant isolado (${tenantId}).`,
      });
    }

    writeDatabase(db);
    return { client: newClient, provisionalPassword };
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
      subscriptionStatus: c.subscriptionStatus,
      planName: c.planName,
      tokenVersion: c.tokenVersion || 1,
      createdAt: c.createdAt,
      updatedAt: c.updatedAt,
    });

    const allNonFounder = db.credentials
      .filter((c) => !isFounderRole(c.role, c.email))
      .map(serialize);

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
    };
  },

  async createMasterAdmin(input: {
    name: string;
    email: string;
    phone?: string;
  }): Promise<{ provisionalPassword: string }> {
    if (isCloudflareApiConfigured()) {
      const res = await apiClient.postFounderSovereigntyAction({
        action: 'CREATE_MASTER_ADMIN',
        name: input.name,
        email: input.email,
        phone: input.phone,
      });
      return { provisionalPassword: res.provisionalPassword || '' };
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
      detail: `Novo Admin Mestre (${input.name.trim()}) criado pelo Fundador com tenant ${tenantId}.`,
    });

    writeDatabase(db);
    return { provisionalPassword };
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
      detail: `Recuperação de emergência acionada: conta reativada com senha temporária obrigatória (v${target.tokenVersion}).`,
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
