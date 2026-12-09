import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Ban,
  BarChart3,
  BookOpen,
  Check,
  CheckCircle2,
  Copy,
  Crown,
  Eye,
  FileText,
  KeyRound,
  Plus,
  Search,
  ShieldAlert,
  Users,
} from 'lucide-react';
import { EmptyState } from '../../components/common/EmptyState';
import { Modal } from '../../components/common/Modal';
import { MentorDiagnosisPdfTemplate, PdfReportModal } from '../../components/pdf';
import { StatusBadge } from '../../components/ui';
import { BRAND_CONFIG } from '../../config/brand';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { useWorkspace } from '../../contexts/WorkspaceContext';
import { financeService } from '../../services/financeService';
import { ADDON_MODULES, SEED_MENTORSHIP_MODULES, SEED_MENTORSHIP_PLAYBOOKS, SEED_ACTION_PLAN } from '../../services/seedData';
import { storageService } from '../../services/storageService';
import {
  isFounderRole,
  type ActionPlanItem,
  type AddonModuleId,
  type ClientAccount,
  type CompanyType,
  type MentorshipCatalog,
  type MentorshipPlaybook,
  type MentorshipTrackModule,
} from '../../types';
import { formatCurrencyBRL } from '../../utils/formatters';
import { type ValidationErrors, validateMentorInviteForm } from '../../utils/validation';
import { GestorMentoriaTab } from './components/GestorMentoriaTab';
import { SoberaniaFundadorTab } from './components/SoberaniaFundadorTab';
import { type PlatformFinanceSnapshot, VisaoExecutivaTab } from './components/VisaoExecutivaTab';

type MentorTabId = 'executiva' | 'assinantes' | 'conteudo' | 'soberania';

const ADDON_SHORT_LABELS: Record<AddonModuleId, string> = {
  financeiro: 'Fin',
  juridico: 'Jur',
  comercial: 'CRM',
  operacional: 'Op',
  equipe: 'Eqp',
  acervo: 'Acr',
};

const EMPTY_FINANCE: PlatformFinanceSnapshot = {
  totalTPV: 0,
  paidTPV: 0,
  totalSplitRevenue: 0,
  overdueAmount: 0,
  overdueChargesCount: 0,
  totalActiveChargesCount: 0,
  averageOverdueRatePercent: 0,
  byCompany: {},
};

export function TorreMentorModule() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const { activeCompany } = useWorkspace();
  const isFounder = isFounderRole(user?.role, user?.email);

  const [activeTab, setActiveTab] = useState<MentorTabId>('executiva');
  const [clients, setClients] = useState<ClientAccount[]>([]);
  const [financeMetrics, setFinanceMetrics] = useState<PlatformFinanceSnapshot>(EMPTY_FINANCE);
  const [catalog, setCatalog] = useState<MentorshipCatalog>({
    modules: SEED_MENTORSHIP_MODULES,
    playbooks: SEED_MENTORSHIP_PLAYBOOKS,
    defaultActionTasks: SEED_ACTION_PLAN,
  });
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<
    'ALL' | 'ATIVA' | 'TRIAL' | 'ATENCAO' | 'SUSPENSA'
  >('ALL');

  const [inspectClient, setInspectClient] = useState<ClientAccount | null>(null);
  const [diagnosisPdfClient, setDiagnosisPdfClient] = useState<ClientAccount | null>(null);

  const [inviteModalOpen, setInviteModalOpen] = useState(false);
  const [ownerName, setOwnerName] = useState('');
  const [email, setEmail] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [companyType, setCompanyType] = useState<CompanyType>('PJ');
  const [cityState, setCityState] = useState('');
  const [planName, setPlanName] = useState(`Aceleração ${BRAND_CONFIG.name}`);
  const [selectedAddons, setSelectedAddons] = useState<AddonModuleId[]>(['financeiro', 'comercial']);
  const [formErrors, setFormErrors] = useState<ValidationErrors>({});
  const [submitting, setSubmitting] = useState(false);

  const [generatedAccess, setGeneratedAccess] = useState<{
    email: string;
    password: string;
    companyName: string;
  } | null>(null);
  const [copiedCreds, setCopiedCreds] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [clientsData, finData, catData] = await Promise.all([
        storageService.getMentorClients(),
        financeService.getPlatformFinanceMetrics(),
        storageService.getMentorshipCatalog(),
      ]);
      setClients(clientsData);
      setFinanceMetrics(finData);
      setCatalog(catData);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const filteredClients = useMemo(() => {
    const q = search.trim().toLowerCase();
    return clients.filter((c) => {
      if (statusFilter === 'ATIVA' && c.subscriptionStatus !== 'ATIVA') return false;
      if (statusFilter === 'TRIAL' && c.subscriptionStatus !== 'TRIAL') return false;
      if (statusFilter === 'SUSPENSA' && c.subscriptionStatus !== 'SUSPENSA') return false;
      if (
        statusFilter === 'ATENCAO' &&
        c.subscriptionStatus !== 'ATRASADA' &&
        c.subscriptionStatus !== 'PENDENTE_PRIMEIRO_ACESSO'
      ) {
        return false;
      }
      if (!q) return true;
      return `${c.ownerName} ${c.companyName} ${c.email} ${c.cityState}`
        .toLowerCase()
        .includes(q);
    });
  }, [clients, search, statusFilter]);

  const handleToggleAddonSelection = (modId: AddonModuleId) => {
    setSelectedAddons((prev) =>
      prev.includes(modId) ? prev.filter((id) => id !== modId) : [...prev, modId]
    );
  };

  const handleToggleExistingClientAddon = async (clientId: string, modId: AddonModuleId) => {
    const updated = await storageService.toggleClientAddon(clientId, modId);
    setClients(updated);
    if (inspectClient?.id === clientId) {
      setInspectClient(updated.find((c) => c.id === clientId) || null);
    }
    showToast('Módulos do assinante atualizados em tempo real', { variant: 'success' });
  };

  const handleToggleSuspension = async (clientId: string) => {
    const updated = await storageService.toggleClientSuspension(clientId);
    setClients(updated);
    const target = updated.find((c) => c.id === clientId);
    if (inspectClient?.id === clientId && target) {
      setInspectClient(target);
    }
    showToast(
      target?.subscriptionStatus === 'SUSPENSA'
        ? 'Acesso suspenso por inadimplência/bloqueio'
        : 'Acesso reativado com sucesso',
      { variant: target?.subscriptionStatus === 'SUSPENSA' ? 'warning' : 'success' }
    );
  };

  const handleOpenInviteModal = () => {
    setOwnerName('');
    setEmail('');
    setCompanyName('');
    setCompanyType('PJ');
    setCityState('');
    setPlanName(`Aceleração ${BRAND_CONFIG.name}`);
    setSelectedAddons(['financeiro', 'comercial']);
    setFormErrors({});
    setGeneratedAccess(null);
    setCopiedCreds(false);
    setInviteModalOpen(true);
  };

  const handleCreateAccess = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs = validateMentorInviteForm({ ownerName, email, companyName, cityState });
    setFormErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setSubmitting(true);
    try {
      const { client, provisionalPassword } = await storageService.generateClientAccess({
        ownerName,
        email,
        companyName,
        companyType,
        cityState,
        planName,
        enabledAddons: selectedAddons,
      });

      setClients((prev) => [client, ...prev]);
      setGeneratedAccess({
        email: client.email,
        password: provisionalPassword,
        companyName: client.companyName,
      });
      showToast('Acesso inicial gerado com sucesso', {
        description: `Credenciais provisórias prontas para ${client.ownerName}.`,
        variant: 'success',
      });
    } catch (err) {
      setFormErrors({
        email: err instanceof Error ? err.message : 'Erro ao gerar novo acesso.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyCredentials = async () => {
    if (!generatedAccess) return;
    const text = `Acesso ${BRAND_CONFIG.name} (${generatedAccess.companyName})\nE-mail: ${generatedAccess.email}\nSenha provisória: ${generatedAccess.password}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCreds(true);
      showToast('Credenciais copiadas para a área de transferência', { variant: 'info' });
    } catch {
      showToast('Copie as credenciais exibidas na tela', { variant: 'info' });
    }
  };

  // Mentorship Catalog handlers
  const handleSaveModule = async (mod: MentorshipTrackModule) => {
    const next = await storageService.saveMentorshipModule(mod);
    setCatalog(next);
    showToast(`Módulo da Mentoria ${BRAND_CONFIG.name} publicado`, { variant: 'success' });
  };
  const handleDeleteModule = async (id: string) => {
    const next = await storageService.deleteMentorshipModule(id);
    setCatalog(next);
    showToast('Módulo removido da trilha', { variant: 'info' });
  };
  const handleSavePlaybook = async (pb: MentorshipPlaybook) => {
    const next = await storageService.saveMentorshipPlaybook(pb);
    setCatalog(next);
    showToast(`Playbook salvo na Mentoria ${BRAND_CONFIG.name}`, { variant: 'success' });
  };
  const handleDeletePlaybook = async (id: string) => {
    const next = await storageService.deleteMentorshipPlaybook(id);
    setCatalog(next);
    showToast('Playbook removido', { variant: 'info' });
  };
  const handleSaveDefaultTask = async (task: Omit<ActionPlanItem, 'completed'>) => {
    const next = await storageService.saveDefaultActionTask(task);
    setCatalog(next);
    showToast('Tarefa sincronizada no Plano de Ação dos alunos', { variant: 'success' });
  };
  const handleDeleteDefaultTask = async (id: string) => {
    const next = await storageService.deleteDefaultActionTask(id);
    setCatalog(next);
    showToast('Tarefa padrão removida', { variant: 'info' });
  };

  const statusMeta: Record<
    ClientAccount['subscriptionStatus'],
    { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' }
  > = {
    ATIVA: { label: 'Ativa', tone: 'success' },
    TRIAL: { label: 'Trial 14 dias', tone: 'warning' },
    ATRASADA: { label: 'Pagamento atrasado', tone: 'danger' },
    PENDENTE_PRIMEIRO_ACESSO: { label: 'Aguardando 1º acesso', tone: 'neutral' },
    SUSPENSA: { label: 'Suspensa', tone: 'danger' },
  };

  // Real per-company metrics (never fabricated — starts at 0 until real charges/events exist)
  const computeMenteeMetrics = useCallback(
    (target: ClientAccount) => {
      const companySnapshot = financeMetrics.byCompany[target.id];
      return {
        tpv: companySnapshot?.tpv ?? 0,
        overdue: companySnapshot?.overdueAmount ?? 0,
        margin: companySnapshot?.marginPercent ?? 0,
        eventsCount: 0,
      };
    },
    [financeMetrics]
  );

  const inspectMetrics = useMemo(
    () => (inspectClient ? computeMenteeMetrics(inspectClient) : null),
    [inspectClient, computeMenteeMetrics]
  );

  const diagnosisPdfMetrics = useMemo(
    () => (diagnosisPdfClient ? computeMenteeMetrics(diagnosisPdfClient) : null),
    [diagnosisPdfClient, computeMenteeMetrics]
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-amber-700 inline-flex items-center gap-1.5">
            <Crown className="w-3.5 h-3.5" aria-hidden="true" />
            Torre de Controle Super Admin / Mentor
          </p>
          <h1 className="text-2xl sm:text-3xl font-semibold text-slate-900 tracking-tight mt-1">
            Torre do Mentor {BRAND_CONFIG.name}
          </h1>
          <p className="text-sm text-slate-600 mt-1 max-w-2xl">
            Monitore métricas SaaS + Fintech da base, gerencie módulos e suspensões de assinantes,
            inspecione indicadores para reuniões e edite o conteúdo da Mentoria.
          </p>
        </div>

        <button
          type="button"
          onClick={handleOpenInviteModal}
          className="h-11 px-5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap self-start md:self-auto"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          Gerar Novo Acesso Inicial
        </button>
      </div>

      {/* Tabs */}
      <div className="overflow-x-auto pb-1">
        <div
          role="tablist"
          aria-label="Seções da Torre do Mentor"
          className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl min-w-max"
        >
          {(
            [
              { id: 'executiva' as const, label: 'Visão Executiva (SaaS + Fintech)', icon: BarChart3 },
              { id: 'assinantes' as const, label: 'Assinantes & Módulos', icon: Users },
              {
                id: 'conteudo' as const,
                label: `Gestor da Mentoria ${BRAND_CONFIG.shortName}`,
                icon: BookOpen,
              },
              ...(isFounder
                ? [
                    {
                      id: 'soberania' as const,
                      label: 'Soberania do Fundador',
                      icon: ShieldAlert,
                    },
                  ]
                : []),
            ]
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={`min-h-[40px] px-3.5 py-2 rounded-lg text-xs sm:text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap ${
                  active
                    ? tab.id === 'soberania'
                      ? 'bg-zinc-950 text-amber-400 shadow-xs'
                      : 'bg-white text-slate-900 shadow-xs'
                    : tab.id === 'soberania'
                      ? 'text-amber-800 hover:text-zinc-950'
                      : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {activeTab === 'soberania' && isFounder ? (
        <SoberaniaFundadorTab />
      ) : loading ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-8 space-y-4">
          {[1, 2, 3].map((row) => (
            <div key={row} className="h-12 bg-slate-100 rounded-lg" />
          ))}
        </div>
      ) : activeTab === 'executiva' ? (
        <VisaoExecutivaTab
          clients={clients}
          financeMetrics={financeMetrics}
          onInspectClient={setInspectClient}
          onToggleSuspension={handleToggleSuspension}
        />
      ) : activeTab === 'conteudo' ? (
        <GestorMentoriaTab
          catalog={catalog}
          onSaveModule={handleSaveModule}
          onDeleteModule={handleDeleteModule}
          onSavePlaybook={handleSavePlaybook}
          onDeletePlaybook={handleDeletePlaybook}
          onSaveDefaultTask={handleSaveDefaultTask}
          onDeleteDefaultTask={handleDeleteDefaultTask}
        />
      ) : (
        <div className="space-y-5">
          {/* Search & Filters */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search
                className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar buffet, dono, e-mail ou cidade..."
                aria-label="Buscar clientes na Torre do Mentor"
                className="w-full h-11 pl-10 pr-4 rounded-lg border border-slate-200 bg-white text-sm text-slate-900 placeholder:text-slate-400"
              />
            </div>

            <div className="overflow-x-auto pb-1">
              <div
                className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl min-w-max"
                role="tablist"
                aria-label="Filtrar clientes por assinatura"
              >
                {(
                  [
                    { id: 'ALL', label: 'Todos' },
                    { id: 'ATIVA', label: 'Ativas' },
                    { id: 'TRIAL', label: 'Trial' },
                    { id: 'ATENCAO', label: 'Pendências' },
                    { id: 'SUSPENSA', label: 'Suspensas' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={statusFilter === tab.id}
                    onClick={() => setStatusFilter(tab.id)}
                    className={`min-h-[34px] px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                      statusFilter === tab.id
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {filteredClients.length === 0 ? (
            <EmptyState
              icon={<Users className="w-6 h-6" aria-hidden="true" />}
              title="Nenhum buffet encontrado"
              description="Ajuste o filtro ou gere um novo acesso inicial para cadastrar um cliente."
              actionLabel="Gerar Novo Acesso Inicial"
              onAction={handleOpenInviteModal}
            />
          ) : (
            <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
              {/* Mobile Cards (<768px) */}
              <div className="md:hidden divide-y divide-slate-100">
                {filteredClients.map((client) => {
                  const st = statusMeta[client.subscriptionStatus];
                  const isSuspended = client.subscriptionStatus === 'SUSPENSA';
                  return (
                    <div key={client.id} className="p-4 space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900">{client.companyName}</p>
                          <p className="text-xs text-slate-500 mt-0.5">
                            {client.ownerName} · {client.cityState}
                          </p>
                          <p className="text-[11px] font-mono text-slate-400 truncate mt-0.5">
                            {client.email}
                          </p>
                        </div>
                        <StatusBadge label={st.label} tone={st.tone} />
                      </div>

                      <div className="flex items-center justify-between text-xs">
                        <span className="font-mono tabular-nums font-semibold text-slate-900">
                          MRR: {formatCurrencyBRL(client.mrr)}
                        </span>
                        <span className="font-mono tabular-nums text-slate-600">
                          Mentoria: {client.mentorshipProgress}%
                        </span>
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {ADDON_MODULES.map((mod) => {
                          const modId = mod.id as AddonModuleId;
                          const active = client.enabledAddons.includes(modId);
                          return (
                            <button
                              key={modId}
                              type="button"
                              onClick={() => handleToggleExistingClientAddon(client.id, modId)}
                              className={`h-8 px-2.5 rounded-md text-[11px] font-medium border ${
                                active
                                  ? 'bg-zinc-900 border-zinc-900 text-amber-400'
                                  : 'bg-white border-slate-200 text-slate-400'
                              }`}
                            >
                              {ADDON_SHORT_LABELS[modId]}
                            </button>
                          );
                        })}
                      </div>

                      <div className="flex items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => setInspectClient(client)}
                          className="flex-1 h-9 px-3 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 inline-flex items-center justify-center gap-1.5"
                        >
                          <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                          Inspecionar
                        </button>
                        <button
                          type="button"
                          onClick={() => setDiagnosisPdfClient(client)}
                          title={`Relatório Diagnóstico PDF — ${client.companyName}`}
                          className="h-9 px-3 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                        >
                          <FileText className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                          PDF
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleSuspension(client.id)}
                          className={`flex-1 h-9 px-3 rounded-lg text-xs font-semibold border ${
                            isSuspended
                              ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                              : 'border-red-200 bg-red-50 text-red-700'
                          }`}
                        >
                          {isSuspended ? 'Reativar' : 'Suspender'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Desktop Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                      <th className="py-3.5 px-6">Buffet &amp; Responsável</th>
                      <th className="py-3.5 px-4">Assinatura</th>
                      <th className="py-3.5 px-4 text-right">MRR</th>
                      <th className="py-3.5 px-4">Módulos Ativos (clique para alternar)</th>
                      <th className="py-3.5 px-4 text-right">Mentoria</th>
                      <th className="py-3.5 px-6 text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {filteredClients.map((client) => {
                      const st = statusMeta[client.subscriptionStatus];
                      const isSuspended = client.subscriptionStatus === 'SUSPENSA';
                      return (
                        <tr key={client.id} className="hover:bg-slate-50/70 transition-colors">
                          <td className="py-4 px-6">
                            <p className="font-semibold text-slate-900">{client.companyName}</p>
                            <p className="text-xs text-slate-500 mt-0.5">
                              {client.ownerName} · {client.companyType} · {client.cityState}
                            </p>
                            <p className="text-[11px] font-mono text-slate-400 mt-0.5">
                              {client.email}
                              {client.provisionalPassword && (
                                <span className="text-amber-700 ml-2">
                                  Senha temp: {client.provisionalPassword}
                                </span>
                              )}
                            </p>
                          </td>

                          <td className="py-4 px-4 whitespace-nowrap">
                            <StatusBadge label={st.label} tone={st.tone} />
                            <p className="text-[11px] text-slate-500 mt-1">{client.planName}</p>
                          </td>

                          <td className="py-4 px-4 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                            {formatCurrencyBRL(client.mrr)}
                          </td>

                          <td className="py-4 px-4">
                            <div className="flex flex-wrap gap-1.5">
                              {ADDON_MODULES.map((mod) => {
                                const modId = mod.id as AddonModuleId;
                                const active = client.enabledAddons.includes(modId);
                                return (
                                  <button
                                    key={modId}
                                    type="button"
                                    onClick={() => handleToggleExistingClientAddon(client.id, modId)}
                                    title={`${active ? 'Desativar' : 'Ativar'} ${mod.name} para ${client.companyName}`}
                                    className={`h-7 px-2 rounded-md text-[11px] font-medium border transition-colors ${
                                      active
                                        ? 'bg-zinc-900 border-zinc-900 text-amber-400'
                                        : 'bg-white border-slate-200 text-slate-400 hover:border-slate-300 hover:text-slate-700'
                                    }`}
                                  >
                                    {ADDON_SHORT_LABELS[modId]}
                                  </button>
                                );
                              })}
                            </div>
                          </td>

                          <td className="py-4 px-4 text-right whitespace-nowrap">
                            <span className="font-mono tabular-nums text-xs font-semibold text-slate-800">
                              {client.mentorshipProgress}%
                            </span>
                          </td>

                          <td className="py-4 px-6 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setInspectClient(client)}
                                className="h-8 px-2.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-xs font-medium text-slate-700 inline-flex items-center gap-1"
                              >
                                <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                                Inspecionar
                              </button>
                              <button
                                type="button"
                                onClick={() => setDiagnosisPdfClient(client)}
                                title={`Gerar Relatório de Diagnóstico PDF — ${client.companyName}`}
                                className="h-8 px-2.5 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-semibold inline-flex items-center gap-1"
                              >
                                <FileText className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                                PDF
                              </button>
                              <button
                                type="button"
                                onClick={() => handleToggleSuspension(client.id)}
                                title={isSuspended ? 'Reativar acesso' : 'Suspender acesso'}
                                className={`h-8 px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1 ${
                                  isSuspended
                                    ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                                    : 'border-red-200 bg-red-50 text-red-700 hover:bg-red-100'
                                }`}
                              >
                                {isSuspended ? (
                                  <>
                                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                                    Reativar
                                  </>
                                ) : (
                                  <>
                                    <Ban className="w-3.5 h-3.5" aria-hidden="true" />
                                    Suspender
                                  </>
                                )}
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>
      )}

      {/* Mentee Performance Inspection Modal */}
      <Modal
        open={Boolean(inspectClient && inspectMetrics)}
        title={inspectClient ? `Indicadores — ${inspectClient.companyName}` : ''}
        description={
          inspectClient
            ? `Painel executivo para reunião de mentoria · Responsável: ${inspectClient.ownerName} (${inspectClient.cityState})`
            : ''
        }
        maxWidthClass="max-w-2xl"
        onClose={() => setInspectClient(null)}
      >
        {inspectClient && inspectMetrics && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5">
                <p className="text-[11px] text-slate-500">Faturamento / TPV</p>
                <p className="font-mono tabular-nums text-base font-semibold text-slate-900 mt-1">
                  {formatCurrencyBRL(inspectMetrics.tpv)}
                </p>
              </div>
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5">
                <p className="text-[11px] text-slate-500">Margem Média</p>
                <p className="font-mono tabular-nums text-base font-semibold text-emerald-700 mt-1">
                  {inspectMetrics.margin}%
                </p>
              </div>
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5">
                <p className="text-[11px] text-slate-500">Inadimplência</p>
                <p
                  className={`font-mono tabular-nums text-base font-semibold mt-1 ${
                    inspectMetrics.overdue > 0 ? 'text-red-600' : 'text-slate-900'
                  }`}
                >
                  {formatCurrencyBRL(inspectMetrics.overdue)}
                </p>
              </div>
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5">
                <p className="text-[11px] text-slate-500">Avanço Mentoria</p>
                <p className="font-mono tabular-nums text-base font-semibold text-amber-700 mt-1">
                  {inspectClient.mentorshipProgress}%
                </p>
              </div>
            </div>

            <div className="border border-slate-200 rounded-xl p-4 space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500">Plano &amp; MRR</span>
                <span className="font-semibold text-slate-900 font-mono">
                  {inspectClient.planName} ({formatCurrencyBRL(inspectClient.mrr)}/mês)
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Eventos ativos no ciclo</span>
                <span className="font-semibold text-slate-900 font-mono">
                  {inspectMetrics.eventsCount} eventos
                </span>
              </div>
              <div className="flex justify-between items-center pt-2 border-t border-slate-100">
                <span className="text-slate-500">Status de Acesso</span>
                <StatusBadge
                  label={statusMeta[inspectClient.subscriptionStatus].label}
                  tone={statusMeta[inspectClient.subscriptionStatus].tone}
                />
              </div>
            </div>

            <div>
              <p className="text-xs font-medium text-slate-700 mb-2">
                Módulos Contratados (clique para liberar ou bloquear na hora):
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {ADDON_MODULES.map((mod) => {
                  const modId = mod.id as AddonModuleId;
                  const active = inspectClient.enabledAddons.includes(modId);
                  return (
                    <button
                      key={modId}
                      type="button"
                      onClick={() => handleToggleExistingClientAddon(inspectClient.id, modId)}
                      className={`h-10 px-3 rounded-lg border text-xs font-medium text-left flex items-center justify-between ${
                        active
                          ? 'bg-zinc-900 border-zinc-900 text-amber-400'
                          : 'bg-white border-slate-200 text-slate-500 hover:bg-slate-50'
                      }`}
                    >
                      <span className="truncate">{mod.shortName}</span>
                      <span>{active ? 'Ativo' : 'Off'}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2.5">
              <button
                type="button"
                onClick={() => handleToggleSuspension(inspectClient.id)}
                className={`h-10 px-4 rounded-lg text-xs font-semibold border ${
                  inspectClient.subscriptionStatus === 'SUSPENSA'
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                    : 'border-red-200 bg-red-50 text-red-700'
                }`}
              >
                {inspectClient.subscriptionStatus === 'SUSPENSA'
                  ? 'Reativar Assinatura'
                  : 'Suspender Acesso'}
              </button>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setDiagnosisPdfClient(inspectClient)}
                  className="h-10 px-4 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                  Relatório Diagnóstico PDF
                </button>
                <button
                  type="button"
                  onClick={() => setInspectClient(null)}
                  className="h-10 px-4 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-semibold"
                >
                  Fechar
                </button>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Generate New Access Modal */}
      <Modal
        open={inviteModalOpen}
        title="Provisionar Novo Cliente"
        description="Cria um novo tenant totalmente limpo e isolado com senha provisória. No primeiro acesso, o cliente definirá sua senha pessoal e cadastrará sua empresa PF/PJ."
        onClose={() => setInviteModalOpen(false)}
      >
        {generatedAccess ? (
          <div className="space-y-5">
            <div className="p-5 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-3">
              <div className="flex items-center gap-2 text-emerald-800 font-semibold text-sm">
                <KeyRound className="w-4 h-4 shrink-0" aria-hidden="true" />
                Credenciais provisórias geradas e ativas!
              </div>
              <p className="text-xs text-emerald-900/80 leading-relaxed">
                Esta conta já pode fazer login na tela inicial. No primeiro acesso, o sistema
                exigirá definição de nova senha segura e cadastro PF/PJ.
              </p>

              <dl className="bg-white border border-emerald-200/80 rounded-lg p-4 space-y-2 text-xs">
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500">Buffet:</dt>
                  <dd className="font-semibold text-slate-900">{generatedAccess.companyName}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500">E-mail de acesso:</dt>
                  <dd className="font-mono text-slate-900">{generatedAccess.email}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500">Senha provisória:</dt>
                  <dd className="font-mono font-semibold text-amber-700">
                    {generatedAccess.password}
                  </dd>
                </div>
              </dl>
            </div>

            <div className="flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={handleCopyCredentials}
                className="h-10 px-4 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-2 transition-colors"
              >
                {copiedCreds ? (
                  <Check className="w-4 h-4 text-emerald-600" aria-hidden="true" />
                ) : (
                  <Copy className="w-4 h-4" aria-hidden="true" />
                )}
                {copiedCreds ? 'Copiado' : 'Copiar Credenciais'}
              </button>
              <button
                type="button"
                onClick={() => setInviteModalOpen(false)}
                className="h-10 px-5 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-semibold transition-colors"
              >
                Concluir
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleCreateAccess} className="space-y-4" noValidate>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="invite-owner"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Nome do Dono / Responsável
                </label>
                <input
                  id="invite-owner"
                  type="text"
                  value={ownerName}
                  onChange={(e) => setOwnerName(e.target.value)}
                  placeholder="Ex: Marcelo Nogueira"
                  className="w-full h-10 px-3.5 rounded-lg border border-slate-300 text-sm text-slate-900"
                />
                {formErrors.ownerName && (
                  <p className="text-xs text-red-600 mt-1" role="alert">
                    {formErrors.ownerName}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="invite-email"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  E-mail do Cliente
                </label>
                <input
                  id="invite-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="contato@buffetexemplo.com.br"
                  className="w-full h-10 px-3.5 rounded-lg border border-slate-300 text-sm text-slate-900"
                />
                {formErrors.email && (
                  <p className="text-xs text-red-600 mt-1" role="alert">
                    {formErrors.email}
                  </p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="invite-company"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Nome do Buffet
                </label>
                <input
                  id="invite-company"
                  type="text"
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  placeholder="Ex: Espaço Nogueira Eventos"
                  className="w-full h-10 px-3.5 rounded-lg border border-slate-300 text-sm text-slate-900"
                />
                {formErrors.companyName && (
                  <p className="text-xs text-red-600 mt-1" role="alert">
                    {formErrors.companyName}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="invite-city"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Cidade / UF
                </label>
                <input
                  id="invite-city"
                  type="text"
                  value={cityState}
                  onChange={(e) => setCityState(e.target.value)}
                  placeholder="Ex: Florianópolis/SC"
                  className="w-full h-10 px-3.5 rounded-lg border border-slate-300 text-sm text-slate-900"
                />
                {formErrors.cityState && (
                  <p className="text-xs text-red-600 mt-1" role="alert">
                    {formErrors.cityState}
                  </p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="invite-type"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Perfil Inicial
                </label>
                <select
                  id="invite-type"
                  value={companyType}
                  onChange={(e) => setCompanyType(e.target.value as CompanyType)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
                >
                  <option value="PJ">Pessoa Jurídica (CNPJ)</option>
                  <option value="PF">Pessoa Física (CPF)</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="invite-plan"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Plano Contratado
                </label>
                <select
                  id="invite-plan"
                  value={planName}
                  onChange={(e) => setPlanName(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
                >
                  <option value="Base Mentoria">Base Mentoria</option>
                  <option value={`Aceleração ${BRAND_CONFIG.name}`}>Aceleração {BRAND_CONFIG.name}</option>
                  <option value={`Scale ${BRAND_CONFIG.name} Full`}>Scale {BRAND_CONFIG.name} Full</option>
                </select>
              </div>
            </div>

            <div>
              <span className="block text-xs font-medium text-slate-700 mb-2">
                Módulos Adicionais Liberados
              </span>
              <div className="grid grid-cols-2 gap-2">
                {ADDON_MODULES.map((mod) => {
                  const modId = mod.id as AddonModuleId;
                  const checked = selectedAddons.includes(modId);
                  return (
                    <label
                      key={modId}
                      className={`flex items-center gap-2.5 p-2.5 rounded-lg border cursor-pointer text-xs transition-colors ${
                        checked
                          ? 'border-amber-500 bg-amber-50/50 text-slate-900 font-medium'
                          : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => handleToggleAddonSelection(modId)}
                        className="rounded border-slate-300 text-amber-600 focus:ring-amber-500"
                      />
                      <span className="truncate">{mod.shortName}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setInviteModalOpen(false)}
                className="h-10 px-4 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 text-xs font-semibold"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="h-10 px-5 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white text-xs font-semibold"
              >
                {submitting ? 'Provisionando...' : 'Gerar Acesso e Senha Provisória'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      <PdfReportModal
        open={Boolean(diagnosisPdfClient && diagnosisPdfMetrics)}
        onClose={() => setDiagnosisPdfClient(null)}
        title={
          diagnosisPdfClient
            ? `Relatório de Diagnóstico — ${diagnosisPdfClient.companyName}`
            : 'Relatório de Diagnóstico do Mentorado'
        }
        subtitle={`Relatório Executivo de Mentoria (${BRAND_CONFIG.name})`}
        documentCategory="Torre do Mentor · Diagnóstico Executivo"
        referencePrefix="MNT"
        fileName={
          diagnosisPdfClient ? `Diagnostico-Mentoria-${diagnosisPdfClient.companyName}` : undefined
        }
        company={activeCompany}
      >
        {diagnosisPdfClient && diagnosisPdfMetrics && (
          <MentorDiagnosisPdfTemplate
            client={diagnosisPdfClient}
            metrics={diagnosisPdfMetrics}
            actionTasks={catalog.defaultActionTasks}
          />
        )}
      </PdfReportModal>
    </div>
  );
}
