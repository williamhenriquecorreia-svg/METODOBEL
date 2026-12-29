import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  isAdminRole,
  type ActionPlanItem,
  type AddonModuleId,
  type AppRouteId,
  type Client,
  type Company,
  type CompanyDeletionPreview,
  type DeleteCompanyConfirmPayload,
  type EventItem,
  type NotificationItem,
  type SubscriptionState,
} from '../types';
import { DEFAULT_SUBSCRIPTION } from '../services/seedData';
import { storageService } from '../services/storageService';
import { testDataService } from '../services/testDataService';
import { isModuleUnlocked } from '../utils/workspaceMetrics';
import { getCompanyDisplayName } from '../utils/formatters';
import { useAuth } from './AuthContext';
import { useToast } from './ToastContext';

const ROUTE_TO_PATH: Record<AppRouteId, string> = {
  dashboard: '/dashboard',
  'clientes-eventos': '/clientes-eventos',
  mentoria: '/mentoria',
  empresas: '/empresas',
  'loja-modulos': '/loja-modulos',
  configuracoes: '/configuracoes',
  financeiro: '/modulos/financeiro',
  juridico: '/modulos/juridico',
  comercial: '/modulos/comercial',
  operacional: '/modulos/operacional',
  equipe: '/modulos/equipe',
  acervo: '/modulos/acervo',
  'torre-mentor': '/torre-mentor',
};

const SHORTHAND_PATHS: Partial<Record<string, AppRouteId>> = {
  '/financeiro': 'financeiro',
  '/juridico': 'juridico',
  '/comercial': 'comercial',
  '/operacional': 'operacional',
  '/equipe': 'equipe',
  '/acervo': 'acervo',
};

function resolveRouteFromPathname(pathname: string): AppRouteId {
  const shorthand = Object.entries(SHORTHAND_PATHS).find(
    ([path]) => pathname === path || pathname.startsWith(`${path}/`)
  );
  if (shorthand) return shorthand[1] as AppRouteId;

  const entry = (Object.entries(ROUTE_TO_PATH) as [AppRouteId, string][]).find(
    ([, path]) => pathname === path || pathname.startsWith(`${path}/`)
  );
  return entry ? entry[0] : 'dashboard';
}

interface WorkspaceContextValue {
  companies: Company[];
  activeCompany: Company | null;
  clients: Client[];
  events: EventItem[];
  subscription: SubscriptionState;
  actionPlan: ActionPlanItem[];
  notifications: NotificationItem[];
  currentRoute: AppRouteId;
  isLoadingWorkspace: boolean;
  needsOnboarding: boolean;
  mentorshipProgressPercent: number;
  navigate: (route: AppRouteId, options?: { force?: boolean }) => void;
  refreshWorkspace: (options?: { selectCompanyId?: string }) => Promise<void>;
  selectActiveCompany: (companyId: string) => Promise<void>;
  createCompany: (
    payload: Omit<Company, 'id' | 'ownerUserId' | 'createdAt' | 'updatedAt' | 'active'>
  ) => Promise<Company>;
  updateCompany: (
    companyId: string,
    updates: Partial<Omit<Company, 'id' | 'ownerUserId' | 'createdAt'>>
  ) => Promise<Company>;
  getCompanyDeletionPreview: (companyId: string) => Promise<CompanyDeletionPreview>;
  deleteCompany: (
    companyId: string,
    confirmation: DeleteCompanyConfirmPayload
  ) => Promise<{ alreadyDeleted: boolean; displayName?: string; message: string }>;
  createClient: (
    payload: Omit<Client, 'id' | 'companyId' | 'createdAt' | 'updatedAt'>
  ) => Promise<Client>;
  updateClient: (
    clientId: string,
    updates: Partial<Omit<Client, 'id' | 'companyId' | 'createdAt'>>
  ) => Promise<Client>;
  deleteClient: (clientId: string) => Promise<void>;
  createEvent: (
    payload: Omit<EventItem, 'id' | 'companyId' | 'createdAt' | 'updatedAt'>
  ) => Promise<EventItem>;
  updateEvent: (
    eventId: string,
    updates: Partial<Omit<EventItem, 'id' | 'companyId' | 'createdAt'>>
  ) => Promise<EventItem>;
  deleteEvent: (eventId: string) => Promise<void>;
  toggleAddonModule: (moduleId: AddonModuleId, nextState?: boolean) => Promise<void>;
  hasModuleAccess: (moduleId: AddonModuleId) => boolean;
  toggleActionItem: (itemId: string) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
}

const WorkspaceContext = createContext<WorkspaceContextValue | undefined>(undefined);

export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  const { user, authStage, isLoading: isAuthLoading } = useAuth();
  const { showToast } = useToast();

  const [companies, setCompanies] = useState<Company[]>([]);
  const [activeCompanyId, setActiveCompanyId] = useState<string | null>(null);
  const [clients, setClients] = useState<Client[]>([]);
  const [events, setEvents] = useState<EventItem[]>([]);
  const [subscription, setSubscription] = useState<SubscriptionState>(DEFAULT_SUBSCRIPTION);
  const [actionPlan, setActionPlan] = useState<ActionPlanItem[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [isLoadingWorkspace, setIsLoadingWorkspace] = useState(false);
  const [currentRoute, setCurrentRoute] = useState<AppRouteId>(() =>
    resolveRouteFromPathname(window.location.pathname)
  );

  // Sync browser back/forward navigation
  useEffect(() => {
    const handlePopState = () => {
      setCurrentRoute(resolveRouteFromPathname(window.location.pathname));
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Load workspace data strictly when session is fully authenticated (after password + 2FA)
  useEffect(() => {
    let active = true;

    async function loadUserWorkspace() {
      if (!user || authStage !== 'AUTHENTICATED') {
        setCompanies([]);
        setActiveCompanyId(null);
        setClients([]);
        setEvents([]);
        setActionPlan([]);
        setNotifications([]);
        if (!isAuthLoading && authStage === 'UNAUTHENTICATED') {
          setCurrentRoute('dashboard');
        }
        setIsLoadingWorkspace(false);
        return;
      }

      setIsLoadingWorkspace(true);
      try {
        // Sync D1 test-data bundle for founder/real master_admin, or strip leftover test items for other roles
        await testDataService.syncForAuthenticatedUser(user);

        const [loadedCompanies, savedActiveId, loadedSub, loadedPlan, loadedNotifications] =
          await Promise.all([
            storageService.getCompanies(user.id),
            storageService.getActiveCompanyId(user.id),
            storageService.getSubscription(user.id),
            storageService.getActionPlan(user.id),
            storageService.getNotifications(user.id),
          ]);

        if (!active) return;

        setCompanies(loadedCompanies);
        setActiveCompanyId(savedActiveId);
        setSubscription(loadedSub);
        setActionPlan(loadedPlan);
        setNotifications(loadedNotifications);

        if (!isAdminRole(user.role, user.email) && currentRoute === 'torre-mentor') {
          setCurrentRoute('dashboard');
          window.history.replaceState({}, '', '/dashboard');
        }
      } finally {
        if (active) setIsLoadingWorkspace(false);
      }
    }

    loadUserWorkspace();
    return () => {
      active = false;
    };
  }, [user, authStage, isAuthLoading]);

  const refreshWorkspace = useCallback(
    async (options?: { selectCompanyId?: string }) => {
      if (!user || authStage !== 'AUTHENTICATED') return;
      const [loadedCompanies, savedActiveId] = await Promise.all([
        storageService.getCompanies(user.id),
        storageService.getActiveCompanyId(user.id),
      ]);
      setCompanies(loadedCompanies);
      const targetId =
        options?.selectCompanyId && loadedCompanies.some((c) => c.id === options.selectCompanyId)
          ? options.selectCompanyId
          : savedActiveId && loadedCompanies.some((c) => c.id === savedActiveId)
          ? savedActiveId
          : loadedCompanies[0]?.id || null;
      await storageService.setActiveCompanyId(user.id, targetId);
      setActiveCompanyId(targetId);
      if (targetId) {
        const [companyClients, companyEvents] = await Promise.all([
          storageService.getClientsByCompany(targetId),
          storageService.getEventsByCompany(targetId),
        ]);
        setClients(companyClients);
        setEvents(companyEvents);
      } else {
        setClients([]);
        setEvents([]);
      }
    },
    [user, authStage]
  );

  const activeCompany = useMemo(() => {
    if (!companies.length) return null;
    return companies.find((c) => c.id === activeCompanyId) || companies[0] || null;
  }, [companies, activeCompanyId]);

  // Load company-scoped shared base (Clients & Events) whenever activeCompany changes
  useEffect(() => {
    let active = true;

    async function loadCompanyRecords() {
      if (!activeCompany) {
        setClients([]);
        setEvents([]);
        return;
      }
      const [companyClients, companyEvents] = await Promise.all([
        storageService.getClientsByCompany(activeCompany.id),
        storageService.getEventsByCompany(activeCompany.id),
      ]);
      if (!active) return;
      setClients(companyClients);
      setEvents(companyEvents);
    }

    loadCompanyRecords();
    return () => {
      active = false;
    };
  }, [activeCompany?.id]);

  const navigate = useCallback(
    (route: AppRouteId, options?: { force?: boolean }) => {
      if (
        route === 'torre-mentor' &&
        !options?.force &&
        !isAdminRole(user?.role, user?.email)
      ) {
        showToast('Acesso restrito aos administradores da plataforma', { variant: 'warning' });
        return;
      }
      setCurrentRoute(route);
      if (route === 'mentoria' && user) {
        storageService.getActionPlan(user.id).then((plan) => setActionPlan(plan));
      }
      const targetPath = ROUTE_TO_PATH[route];
      if (window.location.pathname !== targetPath) {
        window.history.pushState({}, '', targetPath);
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [user, showToast]
  );

  const needsOnboarding = useMemo(() => {
    if (!user || user.mustChangePassword) return false;
    if (isAdminRole(user.role, user.email)) return false;
    if (currentRoute === 'empresas') return false;
    return !isLoadingWorkspace && companies.length === 0;
  }, [user, isLoadingWorkspace, companies.length, currentRoute]);

  // Keep URL aligned during login / onboarding transitions
  useEffect(() => {
    if (isAuthLoading) return;
    if (
      window.location.pathname.startsWith('/assinar/') ||
      window.location.pathname.startsWith('/proposta/') ||
      window.location.pathname.startsWith('/portal-cliente/')
    ) {
      return;
    }
    if (!user) {
      if (window.location.pathname !== '/login') {
        window.history.replaceState({}, '', '/login');
      }
      return;
    }
    if (user.mustChangePassword) {
      if (window.location.pathname !== '/primeiro-acesso') {
        window.history.replaceState({}, '', '/primeiro-acesso');
      }
      return;
    }
    if (needsOnboarding) {
      if (window.location.pathname !== '/onboarding') {
        window.history.replaceState({}, '', '/onboarding');
      }
      return;
    }
    const expectedPath = ROUTE_TO_PATH[currentRoute];
    if (
      window.location.pathname === '/' ||
      window.location.pathname === '/login' ||
      window.location.pathname === '/onboarding' ||
      window.location.pathname === '/primeiro-acesso'
    ) {
      window.history.replaceState({}, '', expectedPath);
    }
  }, [isAuthLoading, user, needsOnboarding, currentRoute]);

  const mentorshipProgressPercent = useMemo(() => {
    if (!actionPlan.length) return 0;
    const completed = actionPlan.filter((item) => item.completed).length;
    return Math.round((completed / actionPlan.length) * 100);
  }, [actionPlan]);

  const selectActiveCompany = useCallback(
    async (companyId: string) => {
      if (!user) return;
      const target = companies.find((c) => c.id === companyId);
      if (!target) return;
      await storageService.setActiveCompanyId(user.id, companyId);
      setActiveCompanyId(companyId);
      showToast(`Operação ativa alterada para ${getCompanyDisplayName(target)}`, {
        description: `${target.type === 'PJ' ? 'Pessoa Jurídica' : 'Pessoa Física'} · ${target.cityState}`,
        variant: 'info',
      });
    },
    [user, companies, showToast]
  );

  const createCompany = useCallback(
    async (
      payload: Omit<Company, 'id' | 'ownerUserId' | 'createdAt' | 'updatedAt' | 'active'>
    ) => {
      if (!user) throw new Error('Usuário não autenticado.');
      const created = await storageService.createCompany(user.id, payload);
      setCompanies((prev) => [created, ...prev]);
      setActiveCompanyId(created.id);
      showToast('Operação cadastrada com sucesso', {
        description: `${getCompanyDisplayName(created)} foi definida como sua operação ativa.`,
        variant: 'success',
      });
      return created;
    },
    [user, showToast]
  );

  const updateCompany = useCallback(
    async (
      companyId: string,
      updates: Partial<Omit<Company, 'id' | 'ownerUserId' | 'createdAt'>>
    ) => {
      if (!user) throw new Error('Usuário não autenticado.');
      const updated = await storageService.updateCompany(user.id, companyId, updates);
      setCompanies((prev) => prev.map((c) => (c.id === companyId ? updated : c)));
      showToast('Cadastro atualizado com sucesso', {
        description: getCompanyDisplayName(updated),
        variant: 'success',
      });
      return updated;
    },
    [user, showToast]
  );

  const getCompanyDeletionPreview = useCallback(
    async (companyId: string) => {
      if (!user) throw new Error('Usuário não autenticado.');
      return storageService.getCompanyDeletionPreview(user.id, companyId);
    },
    [user]
  );

  const deleteCompany = useCallback(
    async (companyId: string, confirmation: DeleteCompanyConfirmPayload) => {
      if (!user) throw new Error('Usuário não autenticado.');
      const target = companies.find((c) => c.id === companyId);
      const res = await storageService.deleteCompanyWithConfirmation(
        user.id,
        companyId,
        confirmation
      );

      const nextList = companies.filter((c) => c.id !== companyId);
      setCompanies(nextList);

      const fallback = nextList.find((c) => c.active) || nextList[0] || null;
      if (activeCompanyId === companyId || activeCompany?.id === companyId || !fallback) {
        const nextActiveId = fallback ? fallback.id : null;
        await storageService.setActiveCompanyId(user.id, nextActiveId);
        setActiveCompanyId(nextActiveId);
        if (!nextActiveId) {
          setClients([]);
          setEvents([]);
        }
      }

      const displayName = res.displayName || (target ? getCompanyDisplayName(target) : 'Operação');
      showToast(res.alreadyDeleted ? 'Operação já havia sido excluída' : 'Operação excluída com sucesso', {
        description: fallback
          ? `${displayName} foi removida. Operação ativa alterada para ${getCompanyDisplayName(fallback)}.`
          : `${displayName} foi removida. Cadastre uma nova operação quando desejar.`,
        variant: 'info',
      });

      return {
        alreadyDeleted: res.alreadyDeleted,
        displayName,
        message: res.message,
      };
    },
    [user, companies, activeCompanyId, activeCompany?.id, showToast]
  );

  const createClient = useCallback(
    async (payload: Omit<Client, 'id' | 'companyId' | 'createdAt' | 'updatedAt'>) => {
      if (!activeCompany) throw new Error('Selecione uma operação ativa primeiro.');
      const created = await storageService.createClient(activeCompany.id, payload);
      setClients((prev) => [created, ...prev]);
      showToast('Cliente cadastrado na operação ativa', {
        description: created.name,
        variant: 'success',
      });
      return created;
    },
    [activeCompany, showToast]
  );

  const updateClient = useCallback(
    async (
      clientId: string,
      updates: Partial<Omit<Client, 'id' | 'companyId' | 'createdAt'>>
    ) => {
      const updated = await storageService.updateClient(clientId, updates);
      setClients((prev) => prev.map((c) => (c.id === clientId ? updated : c)));
      showToast('Dados do cliente atualizados', {
        description: updated.name,
        variant: 'success',
      });
      return updated;
    },
    [showToast]
  );

  const deleteClient = useCallback(
    async (clientId: string) => {
      const target = clients.find((c) => c.id === clientId);
      await storageService.deleteClient(clientId);
      setClients((prev) => prev.filter((c) => c.id !== clientId));
      showToast('Cliente removido', {
        description: target?.name,
        variant: 'info',
      });
    },
    [clients, showToast]
  );

  const createEvent = useCallback(
    async (payload: Omit<EventItem, 'id' | 'companyId' | 'createdAt' | 'updatedAt'>) => {
      if (!activeCompany) throw new Error('Selecione uma operação ativa primeiro.');
      const created = await storageService.createEvent(activeCompany.id, payload);
      setEvents((prev) => [...prev, created].sort((a, b) => a.date.localeCompare(b.date)));
      showToast('Evento registrado na agenda', {
        description: created.title,
        variant: 'success',
      });
      return created;
    },
    [activeCompany, showToast]
  );

  const updateEvent = useCallback(
    async (
      eventId: string,
      updates: Partial<Omit<EventItem, 'id' | 'companyId' | 'createdAt'>>
    ) => {
      const updated = await storageService.updateEvent(eventId, updates);
      setEvents((prev) =>
        prev
          .map((e) => (e.id === eventId ? updated : e))
          .sort((a, b) => a.date.localeCompare(b.date))
      );
      showToast('Evento atualizado com sucesso', {
        description: updated.title,
        variant: 'success',
      });
      return updated;
    },
    [showToast]
  );

  const deleteEvent = useCallback(
    async (eventId: string) => {
      const target = events.find((e) => e.id === eventId);
      await storageService.deleteEvent(eventId);
      setEvents((prev) => prev.filter((e) => e.id !== eventId));
      showToast('Evento removido da agenda', {
        description: target?.title,
        variant: 'info',
      });
    },
    [events, showToast]
  );

  const toggleAddonModule = useCallback(
    async (moduleId: AddonModuleId, nextState?: boolean) => {
      if (!user) return;
      const targetState =
        typeof nextState === 'boolean' ? nextState : !subscription.enabledAddons[moduleId];
      const updated = await storageService.setAddonEnabled(user.id, moduleId, targetState);
      setSubscription(updated);
      showToast(
        targetState ? 'Módulo ativado na sua conta' : 'Módulo desativado na sua conta',
        {
          description: targetState
            ? 'O acesso já está liberado imediatamente na barra lateral.'
            : 'O módulo voltou ao estado bloqueado com tela de contratação.',
          variant: targetState ? 'success' : 'info',
        }
      );
    },
    [user, subscription.enabledAddons, showToast]
  );

  const hasModuleAccess = useCallback(
    (moduleId: AddonModuleId) => isModuleUnlocked(moduleId, subscription),
    [subscription]
  );

  const toggleActionItem = useCallback(
    async (itemId: string) => {
      if (!user) return;
      const updated = await storageService.toggleActionPlanItem(user.id, itemId);
      setActionPlan(updated);
    },
    [user]
  );

  const markAllNotificationsRead = useCallback(async () => {
    if (!user) return;
    const updated = await storageService.markAllNotificationsRead(user.id);
    setNotifications(updated);
  }, [user]);

  return (
    <WorkspaceContext.Provider
      value={{
        companies,
        activeCompany,
        clients,
        events,
        subscription,
        actionPlan,
        notifications,
        currentRoute,
        isLoadingWorkspace,
        needsOnboarding,
        mentorshipProgressPercent,
        navigate,
        refreshWorkspace,
        selectActiveCompany,
        createCompany,
        updateCompany,
        getCompanyDeletionPreview,
        deleteCompany,
        createClient,
        updateClient,
        deleteClient,
        createEvent,
        updateEvent,
        deleteEvent,
        toggleAddonModule,
        hasModuleAccess,
        toggleActionItem,
        markAllNotificationsRead,
      }}
    >
      {children}
    </WorkspaceContext.Provider>
  );
}

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) {
    throw new Error('useWorkspace deve ser usado dentro de WorkspaceProvider.');
  }
  return ctx;
}
