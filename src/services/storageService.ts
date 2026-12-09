import { BRAND_CONFIG } from '../config/brand';
import type {
  ActionPlanItem,
  AddonModuleId,
  Client,
  ClientAccount,
  Company,
  EventItem,
  MentorshipCatalog,
  MentorshipPlaybook,
  MentorshipTrackModule,
  NotificationItem,
  SubscriptionState,
  User,
  UserRole,
} from '../types';
import {
  DEFAULT_SUBSCRIPTION,
  MENTOR_PORTRAIT_URL,
  SEED_ACTION_PLAN,
  SEED_CLIENTS,
  SEED_EVENTS,
  SEED_FINAL_CLIENTS,
  SEED_MENTOR_COMPANIES,
  SEED_MENTORSHIP_MODULES,
  SEED_MENTORSHIP_PLAYBOOKS,
  SEED_NOTIFICATIONS,
} from './seedData';
import { apiClient, isCloudflareApiConfigured } from './apiClient';

const STORAGE_KEY = 'metodo_bel_saas_state_v2';

export interface StoredCredential {
  id: string;
  name: string;
  email: string;
  password: string;
  role: UserRole;
  mustChangePassword: boolean;
  avatarUrl?: string;
  createdAt: string;
}

interface PersistedDatabase {
  schemaVersion?: number;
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
}

export const DEMO_CLIENT_CREDENTIALS = {
  email: 'carolina@casaimperialbuffet.com.br',
  provisionalPassword: 'BEL-2026-TEMP',
};

export const DEMO_MENTOR_CREDENTIALS = {
  email: 'mentor@buffetech.com.br',
  password: 'Mentor@2026',
};

const LEGACY_MENTOR_EMAIL = 'mentor@metodobel.com.br';
const CURRENT_SCHEMA_VERSION = 4;

function createInitialDatabase(): PersistedDatabase {
  const now = new Date().toISOString();
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    credentials: [
      {
        id: 'user-client-demo',
        name: 'Carolina Vasconcelos',
        email: DEMO_CLIENT_CREDENTIALS.email,
        password: DEMO_CLIENT_CREDENTIALS.provisionalPassword,
        role: 'CLIENT',
        mustChangePassword: true,
        createdAt: now,
      },
      {
        id: 'user-mentor',
        name: 'Beatriz Linhares',
        email: DEMO_MENTOR_CREDENTIALS.email,
        password: DEMO_MENTOR_CREDENTIALS.password,
        role: 'MENTOR_ADMIN',
        mustChangePassword: false,
        avatarUrl: MENTOR_PORTRAIT_URL,
        createdAt: now,
      },
    ],
    sessionUserId: null,
    companiesByUser: {
      'user-client-demo': [],
      'user-mentor': [...SEED_MENTOR_COMPANIES],
    },
    activeCompanyByUser: {
      'user-client-demo': null,
      'user-mentor': SEED_MENTOR_COMPANIES[0].id,
    },
    subscriptionByUser: {
      'user-client-demo': {
        ...DEFAULT_SUBSCRIPTION,
        enabledAddons: { ...DEFAULT_SUBSCRIPTION.enabledAddons },
      },
      'user-mentor': {
        ...DEFAULT_SUBSCRIPTION,
        planName: `Torre Super Admin ${BRAND_CONFIG.name}`,
        enabledAddons: {
          financeiro: true,
          juridico: true,
          comercial: true,
          operacional: true,
          equipe: true,
          acervo: true,
        },
      },
    },
    actionPlanByUser: {
      'user-client-demo': SEED_ACTION_PLAN.map((item) => ({ ...item })),
      'user-mentor': SEED_ACTION_PLAN.map((item) => ({ ...item })),
    },
    notificationsByUser: {
      'user-client-demo': SEED_NOTIFICATIONS.map((n) => ({ ...n })),
      'user-mentor': SEED_NOTIFICATIONS.map((n) => ({ ...n })),
    },
    finalClients: SEED_FINAL_CLIENTS.map((c) => ({ ...c })),
    events: SEED_EVENTS.map((e) => ({ ...e })),
    mentorClients: SEED_CLIENTS.map((c) => ({ ...c, enabledAddons: [...c.enabledAddons] })),
    mentorshipCatalog: {
      modules: SEED_MENTORSHIP_MODULES.map((m) => ({ ...m })),
      playbooks: SEED_MENTORSHIP_PLAYBOOKS.map((p) => ({ ...p })),
      defaultActionTasks: SEED_ACTION_PLAN.map((a) => ({ ...a })),
    },
  };
}

function readDatabase(): PersistedDatabase {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const seeded = createInitialDatabase();
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(seeded));
      return seeded;
    }
    const parsed = JSON.parse(raw) as PersistedDatabase;
    if (!parsed || !Array.isArray(parsed.credentials)) {
      const seeded = createInitialDatabase();
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(seeded));
      return seeded;
    }
    let mutated = false;
    if (!Array.isArray(parsed.finalClients)) {
      parsed.finalClients = SEED_FINAL_CLIENTS.map((c) => ({ ...c }));
      mutated = true;
    }
    if (!Array.isArray(parsed.events)) {
      parsed.events = SEED_EVENTS.map((e) => ({ ...e }));
      mutated = true;
    }
    if (!parsed.mentorshipCatalog) {
      parsed.mentorshipCatalog = {
        modules: SEED_MENTORSHIP_MODULES.map((m) => ({ ...m })),
        playbooks: SEED_MENTORSHIP_PLAYBOOKS.map((p) => ({ ...p })),
        defaultActionTasks: SEED_ACTION_PLAN.map((a) => ({ ...a })),
      };
      mutated = true;
    }
    if ((parsed.schemaVersion || 0) < CURRENT_SCHEMA_VERSION) {
      const ev7 = SEED_EVENTS.find((e) => e.id === 'ev-7');
      if (ev7 && !parsed.events.some((e) => e.id === 'ev-7')) {
        parsed.events.push({ ...ev7 });
      }
      const mentorCred = parsed.credentials.find((c) => c.id === 'user-mentor');
      if (mentorCred && mentorCred.email.toLowerCase() === LEGACY_MENTOR_EMAIL) {
        mentorCred.email = DEMO_MENTOR_CREDENTIALS.email;
      }
      if (parsed.subscriptionByUser?.['user-mentor']) {
        parsed.subscriptionByUser['user-mentor'].planName = `Torre Super Admin ${BRAND_CONFIG.name}`;
        parsed.subscriptionByUser['user-mentor'].enabledAddons = {
          ...parsed.subscriptionByUser['user-mentor'].enabledAddons,
          operacional: true,
          equipe: true,
          acervo: true,
        };
      }
      if (parsed.subscriptionByUser?.['user-client-demo']?.planName.includes('B.E.L')) {
        parsed.subscriptionByUser['user-client-demo'].planName = DEFAULT_SUBSCRIPTION.planName;
      }
      if (Array.isArray(parsed.mentorClients)) {
        parsed.mentorClients = parsed.mentorClients.map((cli) => ({
          ...cli,
          planName: cli.planName.replace(/\bB\.E\.L\b/g, BRAND_CONFIG.name),
        }));
      }
      parsed.schemaVersion = CURRENT_SCHEMA_VERSION;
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
    name: cred.name,
    email: cred.email,
    role: cred.role,
    mustChangePassword: cred.mustChangePassword,
    avatarUrl: cred.avatarUrl,
    createdAt: cred.createdAt,
  };
}

const delay = (ms = 60) => new Promise<void>((resolve) => setTimeout(resolve, ms));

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
      remoteSub.status === 'ATIVA' || remoteSub.status === 'TRIAL'
        ? 'ATIVA'
        : remoteSub.status === 'PENDENTE_PRIMEIRO_ACESSO'
          ? 'PENDENTE'
          : 'PENDENTE';
    db.subscriptionByUser[user.id] = {
      planName: remoteSub.planName || DEFAULT_SUBSCRIPTION.planName,
      status: mappedStatus,
      renewalDate: DEFAULT_SUBSCRIPTION.renewalDate,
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
        syncCloudflareSubscriptionCache(details.user, details.subscription);
        return details.user;
      }
      return null;
    }
    await delay(20);
    const db = readDatabase();
    if (!db.sessionUserId) return null;
    const found = db.credentials.find((c) => c.id === db.sessionUserId);
    return found ? toPublicUser(found) : null;
  },

  async authenticate(email: string, password: string): Promise<User> {
    if (isCloudflareApiConfigured()) {
      const res = await apiClient.login(email, password);
      syncCloudflareSubscriptionCache(res.user, res.subscription);
      return res.user;
    }
    await delay(120);
    const db = readDatabase();
    const rawEmail = email.trim().toLowerCase();
    const normalizedEmail =
      rawEmail === LEGACY_MENTOR_EMAIL ? DEMO_MENTOR_CREDENTIALS.email : rawEmail;
    const found = db.credentials.find(
      (c) => c.email.toLowerCase() === normalizedEmail && c.password === password
    );

    if (!found) {
      throw new Error('E-mail ou senha inválidos. Verifique as credenciais e tente novamente.');
    }

    db.sessionUserId = found.id;
    writeDatabase(db);
    return toPublicUser(found);
  },

  async resetDemoFirstAccessCredentials(): Promise<void> {
    await delay(30);
    const db = readDatabase();
    const demoClient = db.credentials.find((c) => c.id === 'user-client-demo');
    if (demoClient) {
      demoClient.password = DEMO_CLIENT_CREDENTIALS.provisionalPassword;
      demoClient.mustChangePassword = true;
      db.companiesByUser[demoClient.id] = [];
      db.activeCompanyByUser[demoClient.id] = null;
      writeDatabase(db);
    }
  },

  async autostartDemoWorkspace(): Promise<User> {
    await delay(40);
    const db = readDatabase();
    const demoClient = db.credentials.find((c) => c.id === 'user-client-demo');
    if (!demoClient) {
      throw new Error('Conta de demonstração indisponível.');
    }
    demoClient.mustChangePassword = false;
    const existingCompanies = db.companiesByUser[demoClient.id] || [];
    if (existingCompanies.length === 0) {
      const seededCompanies: Company[] = SEED_MENTOR_COMPANIES.map((c, idx) => ({
        ...c,
        id: `comp-demo-${idx + 1}`,
        ownerUserId: demoClient.id,
        tradeName: idx === 0 ? 'Casa Imperial Buffet & Eventos' : undefined,
        commercialName: idx === 1 ? 'Carolina Gastronomia Autoral' : undefined,
        fullName: idx === 1 ? 'Carolina Vasconcelos' : undefined,
      }));
      db.companiesByUser[demoClient.id] = seededCompanies;
      db.activeCompanyByUser[demoClient.id] = seededCompanies[0].id;

      // Clone sample clients and events for demo companies if not yet present
      const companyIdMap: Record<string, string> = {
        'comp-mentor-1': seededCompanies[0].id,
        'comp-mentor-2': seededCompanies[1].id,
      };
      const clientIdMap: Record<string, string> = {};
      const demoClients: Client[] = SEED_FINAL_CLIENTS.map((c) => {
        const newId = `demo-${c.id}`;
        clientIdMap[c.id] = newId;
        return {
          ...c,
          id: newId,
          companyId: companyIdMap[c.companyId] || seededCompanies[0].id,
        };
      });
      const demoEvents: EventItem[] = SEED_EVENTS.map((e) => ({
        ...e,
        id: `demo-${e.id}`,
        companyId: companyIdMap[e.companyId] || seededCompanies[0].id,
        clientId: clientIdMap[e.clientId] || demoClients[0].id,
      }));
      db.finalClients = [
        ...db.finalClients.filter((c) => !c.id.startsWith('demo-')),
        ...demoClients,
      ];
      db.events = [...db.events.filter((e) => !e.id.startsWith('demo-')), ...demoEvents];
    }
    db.sessionUserId = demoClient.id;
    writeDatabase(db);
    return toPublicUser(demoClient);
  },

  async switchDemoRole(targetRole: UserRole): Promise<User> {
    await delay(80);
    const db = readDatabase();
    const target =
      targetRole === 'MENTOR_ADMIN'
        ? db.credentials.find((c) => c.role === 'MENTOR_ADMIN')
        : db.credentials.find((c) => c.id === 'user-client-demo') ||
          db.credentials.find((c) => c.role === 'CLIENT');

    if (!target) {
      throw new Error('Perfil solicitado não encontrado.');
    }

    if (target.role === 'CLIENT' && target.mustChangePassword) {
      const companies = db.companiesByUser[target.id] || [];
      if (companies.length > 0) {
        target.mustChangePassword = false;
      }
    }

    db.sessionUserId = target.id;
    writeDatabase(db);
    return toPublicUser(target);
  },

  async updatePassword(userId: string, newPassword: string): Promise<User> {
    if (isCloudflareApiConfigured()) {
      return apiClient.changePassword(newPassword);
    }
    await delay(100);
    const db = readDatabase();
    const cred = db.credentials.find((c) => c.id === userId);
    if (!cred) throw new Error('Usuário não encontrado.');

    cred.password = newPassword;
    cred.mustChangePassword = false;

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
    await delay(30);
    const db = readDatabase();
    db.sessionUserId = null;
    writeDatabase(db);
  },

  async getCompanies(userId: string): Promise<Company[]> {
    await delay(30);
    const db = readDatabase();
    return [...(db.companiesByUser[userId] || [])];
  },

  async getActiveCompanyId(userId: string): Promise<string | null> {
    await delay(20);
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
    await delay(20);
    const db = readDatabase();
    db.activeCompanyByUser[userId] = companyId;
    writeDatabase(db);
  },

  async createCompany(
    userId: string,
    payload: Omit<Company, 'id' | 'ownerUserId' | 'createdAt' | 'updatedAt' | 'active'>
  ): Promise<Company> {
    await delay(100);
    const db = readDatabase();
    const now = new Date().toISOString();
    const newCompany: Company = {
      ...payload,
      id: `comp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      ownerUserId: userId,
      active: true,
      createdAt: now,
      updatedAt: now,
    };
    const list = db.companiesByUser[userId] || [];
    db.companiesByUser[userId] = [newCompany, ...list];
    db.activeCompanyByUser[userId] = newCompany.id;

    // Seed sample clients and events for a newly created company so Dashboard & modules start populated
    const clientMap: Record<string, string> = {};
    const seededClients: Client[] = SEED_FINAL_CLIENTS.filter(
      (c) => c.companyId === 'comp-mentor-1'
    ).map((c) => {
      const newClientId = `${newCompany.id}-${c.id}`;
      clientMap[c.id] = newClientId;
      return {
        ...c,
        id: newClientId,
        companyId: newCompany.id,
        createdAt: now,
        updatedAt: now,
      };
    });
    const seededEvents: EventItem[] = SEED_EVENTS.filter(
      (e) => e.companyId === 'comp-mentor-1'
    ).map((e) => ({
      ...e,
      id: `${newCompany.id}-${e.id}`,
      companyId: newCompany.id,
      clientId: clientMap[e.clientId] || seededClients[0]?.id || `${newCompany.id}-fc-1`,
      createdAt: now,
      updatedAt: now,
    }));
    db.finalClients = [...seededClients, ...db.finalClients];
    db.events = [...seededEvents, ...db.events];

    writeDatabase(db);
    return newCompany;
  },

  async updateCompany(
    userId: string,
    companyId: string,
    updates: Partial<Omit<Company, 'id' | 'ownerUserId' | 'createdAt'>>
  ): Promise<Company> {
    await delay(80);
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
    await delay(70);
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
    await delay(30);
    const db = readDatabase();
    return db.finalClients.filter((c) => c.companyId === companyId).map((c) => ({ ...c }));
  },

  async createClient(
    companyId: string,
    payload: Omit<Client, 'id' | 'companyId' | 'createdAt' | 'updatedAt'>
  ): Promise<Client> {
    await delay(70);
    const db = readDatabase();
    const now = new Date().toISOString();
    const created: Client = {
      ...payload,
      id: `fc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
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
    await delay(60);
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
    await delay(60);
    const db = readDatabase();
    db.finalClients = db.finalClients.filter((c) => c.id !== clientId);
    writeDatabase(db);
  },

  // --- Shared Base: Events (scoped by companyId) ---
  async getEventsByCompany(companyId: string): Promise<EventItem[]> {
    await delay(30);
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
    await delay(70);
    const db = readDatabase();
    const now = new Date().toISOString();
    const created: EventItem = {
      ...payload,
      id: `ev-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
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
    await delay(60);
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
    await delay(60);
    const db = readDatabase();
    db.events = db.events.filter((e) => e.id !== eventId);
    writeDatabase(db);
  },

  async getSubscription(userId: string): Promise<SubscriptionState> {
    await delay(25);
    const db = readDatabase();
    if (!db.subscriptionByUser[userId]) {
      db.subscriptionByUser[userId] = {
        ...DEFAULT_SUBSCRIPTION,
        enabledAddons: { ...DEFAULT_SUBSCRIPTION.enabledAddons },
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
    await delay(60);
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
    await delay(25);
    const db = readDatabase();
    if (!db.actionPlanByUser[userId]) {
      db.actionPlanByUser[userId] = SEED_ACTION_PLAN.map((i) => ({ ...i }));
      writeDatabase(db);
    }
    return db.actionPlanByUser[userId].map((i) => ({ ...i }));
  },

  async toggleActionPlanItem(userId: string, itemId: string): Promise<ActionPlanItem[]> {
    await delay(40);
    const db = readDatabase();
    const list = db.actionPlanByUser[userId] || SEED_ACTION_PLAN.map((i) => ({ ...i }));
    const updated = list.map((item) =>
      item.id === itemId
        ? {
            ...item,
            completed: !item.completed,
            dueLabel: !item.completed ? 'Concluído' : 'Em andamento',
          }
        : item
    );
    db.actionPlanByUser[userId] = updated;
    writeDatabase(db);
    return updated;
  },

  async getNotifications(userId: string): Promise<NotificationItem[]> {
    await delay(20);
    const db = readDatabase();
    if (!db.notificationsByUser[userId]) {
      db.notificationsByUser[userId] = SEED_NOTIFICATIONS.map((n) => ({ ...n }));
      writeDatabase(db);
    }
    return db.notificationsByUser[userId].map((n) => ({ ...n }));
  },

  async markAllNotificationsRead(userId: string): Promise<NotificationItem[]> {
    await delay(30);
    const db = readDatabase();
    const list = (db.notificationsByUser[userId] || []).map((n) => ({ ...n, read: true }));
    db.notificationsByUser[userId] = list;
    writeDatabase(db);
    return list;
  },

  async getMentorClients(): Promise<ClientAccount[]> {
    await delay(50);
    const db = readDatabase();
    return db.mentorClients.map((c) => ({ ...c, enabledAddons: [...c.enabledAddons] }));
  },

  async toggleClientAddon(clientId: string, moduleId: AddonModuleId): Promise<ClientAccount[]> {
    await delay(60);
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
      const delta = hasAddon ? -119 : 119;
      return {
        ...client,
        enabledAddons: nextAddons,
        mrr: Math.max(299, client.mrr + delta),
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
    await delay(60);
    const db = readDatabase();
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
      if (matchingCred && db.subscriptionByUser[matchingCred.id]) {
        db.subscriptionByUser[matchingCred.id].status = isSuspended ? 'PENDENTE' : 'ATIVA';
      }
    }

    writeDatabase(db);
    return db.mentorClients.map((c) => ({ ...c, enabledAddons: [...c.enabledAddons] }));
  },

  async getMentorshipCatalog(): Promise<MentorshipCatalog> {
    await delay(25);
    const db = readDatabase();
    return {
      modules: db.mentorshipCatalog.modules.map((m) => ({ ...m })),
      playbooks: db.mentorshipCatalog.playbooks.map((p) => ({ ...p })),
      defaultActionTasks: db.mentorshipCatalog.defaultActionTasks.map((t) => ({ ...t })),
    };
  },

  async saveMentorshipModule(input: MentorshipTrackModule): Promise<MentorshipCatalog> {
    await delay(40);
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
    await delay(30);
    const db = readDatabase();
    db.mentorshipCatalog.modules = db.mentorshipCatalog.modules.filter((m) => m.id !== moduleId);
    writeDatabase(db);
    return this.getMentorshipCatalog();
  },

  async saveMentorshipPlaybook(input: MentorshipPlaybook): Promise<MentorshipCatalog> {
    await delay(40);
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
    await delay(30);
    const db = readDatabase();
    db.mentorshipCatalog.playbooks = db.mentorshipCatalog.playbooks.filter(
      (p) => p.id !== playbookId
    );
    writeDatabase(db);
    return this.getMentorshipCatalog();
  },

  async saveDefaultActionTask(input: Omit<ActionPlanItem, 'completed'>): Promise<MentorshipCatalog> {
    await delay(40);
    const db = readDatabase();
    const idx = db.mentorshipCatalog.defaultActionTasks.findIndex((t) => t.id === input.id);
    const taskRecord: ActionPlanItem = { ...input, completed: false };

    if (idx !== -1) {
      db.mentorshipCatalog.defaultActionTasks[idx] = taskRecord;
      for (const uid of Object.keys(db.actionPlanByUser)) {
        db.actionPlanByUser[uid] = db.actionPlanByUser[uid].map((t) =>
          t.id === input.id ? { ...t, title: input.title, pillar: input.pillar, dueLabel: input.dueLabel } : t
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
    await delay(30);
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

  async generateClientAccess(input: {
    ownerName: string;
    email: string;
    companyName: string;
    companyType: 'PF' | 'PJ';
    cityState: string;
    planName: string;
    enabledAddons: AddonModuleId[];
  }): Promise<{ client: ClientAccount; provisionalPassword: string }> {
    await delay(100);
    const db = readDatabase();
    const normalizedEmail = input.email.trim().toLowerCase();

    if (db.credentials.some((c) => c.email.toLowerCase() === normalizedEmail)) {
      throw new Error('Já existe uma conta cadastrada com este e-mail.');
    }

    const randomCode = Math.floor(1000 + Math.random() * 9000);
    const provisionalPassword = `BEL-${randomCode}-TMP`;
    const userId = `user-cli-${Date.now()}`;
    const now = new Date().toISOString();

    db.credentials.push({
      id: userId,
      name: input.ownerName.trim(),
      email: normalizedEmail,
      password: provisionalPassword,
      role: 'CLIENT',
      mustChangePassword: true,
      createdAt: now,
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
      renewalDate: '15/01/2027',
      enabledAddons: enabledMap,
    };

    const newClient: ClientAccount = {
      id: `cli-${Date.now()}`,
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
    writeDatabase(db);
    return { client: newClient, provisionalPassword };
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

  async resetAllDemoData(): Promise<void> {
    await delay(50);
    try {
      const keysToClear: string[] = [];
      for (let i = 0; i < window.localStorage.length; i += 1) {
        const key = window.localStorage.key(i);
        if (key && key.startsWith('metodo_bel_')) {
          keysToClear.push(key);
        }
      }
      keysToClear.forEach((key) => window.localStorage.removeItem(key));
    } catch {
      // Ignore storage access errors in restricted contexts
    }
    const fresh = createInitialDatabase();
    writeDatabase(fresh);
  },
};
