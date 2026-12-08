import { useCallback, useEffect, useState } from 'react';
import {
  FileSpreadsheet,
  FileText,
  Kanban,
  Plus,
  Sparkles,
} from 'lucide-react';
import { ModulePaywall } from '../../components/modules/ModulePaywall';
import { useToast } from '../../contexts/ToastContext';
import { useWorkspace } from '../../contexts/WorkspaceContext';
import { comercialService } from '../../services/comercialService';
import { ADDON_MODULES } from '../../services/seedData';
import type { AddonModuleId, EventType, ModuleDefinition } from '../../types';
import { getCompanyDisplayName, getCompanyDocument } from '../../utils/formatters';
import { ConstrutorPropostaTab } from './components/ConstrutorPropostaTab';
import { FunilCrmTab } from './components/FunilCrmTab';
import { PropostasListTab } from './components/PropostasListTab';
import type {
  ComercialTabId,
  CommercialProposal,
  CrmLead,
  EventPortalRecord,
  LeadStage,
  LeadTemperature,
  ProposalLineItem,
  ProposalPaymentTerms,
} from './types';

const MODULE_DEF = ADDON_MODULES.find((m) => m.id === 'comercial') as ModuleDefinition & {
  id: AddonModuleId;
};

const TABS: { id: ComercialTabId; label: string; icon: typeof Kanban }[] = [
  { id: 'funil', label: 'Funil de Vendas (CRM)', icon: Kanban },
  { id: 'construtor', label: 'Construtor de Propostas', icon: FileSpreadsheet },
  { id: 'propostas', label: 'Propostas Emitidas', icon: FileText },
];

export function ComercialModule() {
  const { activeCompany, hasModuleAccess } = useWorkspace();
  const { showToast } = useToast();

  const isUnlocked = hasModuleAccess('comercial');

  const [activeTab, setActiveTab] = useState<ComercialTabId>('funil');
  const [leads, setLeads] = useState<CrmLead[]>([]);
  const [proposals, setProposals] = useState<CommercialProposal[]>([]);
  const [portals, setPortals] = useState<EventPortalRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [preselectedLead, setPreselectedLead] = useState<CrmLead | null>(null);

  const loadComercialData = useCallback(async () => {
    if (!isUnlocked || !activeCompany) return;
    setIsLoading(true);
    try {
      const data = await comercialService.getCompanyComercialData(activeCompany.id);
      setLeads(data.leads);
      setProposals(data.proposals);
      setPortals(data.portals);
    } finally {
      setIsLoading(false);
    }
  }, [isUnlocked, activeCompany?.id]);

  useEffect(() => {
    loadComercialData();
  }, [loadComercialData]);

  if (!isUnlocked) {
    return <ModulePaywall module={MODULE_DEF} />;
  }

  if (!activeCompany) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center">
        <p className="text-sm text-slate-600">
          Selecione ou cadastre uma empresa ativa para utilizar o Módulo Comercial &amp; CRM.
        </p>
      </div>
    );
  }

  const companyName = getCompanyDisplayName(activeCompany);

  const openPublicRoute = (path: string) => {
    window.history.pushState({}, '', path);
    window.dispatchEvent(new PopStateEvent('popstate'));
  };

  const handleCreateLead = async (input: {
    clientName: string;
    whatsapp: string;
    email?: string;
    eventType: EventType;
    desiredDate: string;
    guests: number;
    venue?: string;
    estimatedValue: number;
    temperature: LeadTemperature;
    stage: LeadStage;
    notes?: string;
  }) => {
    const created = await comercialService.createLead({
      companyId: activeCompany.id,
      ...input,
    });
    setLeads((prev) => [created, ...prev]);
    showToast('Lead adicionado ao Funil Comercial', {
      description: created.clientName,
      variant: 'success',
    });
  };

  const handleMoveLeadStage = async (leadId: string, nextStage: LeadStage) => {
    const updated = await comercialService.updateLeadStage(leadId, nextStage);
    setLeads((prev) => prev.map((l) => (l.id === leadId ? updated : l)));
    showToast('Fase do lead atualizada', {
      description: updated.clientName,
      variant: 'info',
    });
  };

  const handleCreateProposal = async (input: {
    leadId?: string;
    clientName: string;
    clientWhatsapp: string;
    clientEmail?: string;
    eventType: EventType;
    eventDate: string;
    eventVenue: string;
    guests: number;
    validUntil: string;
    title: string;
    introNote?: string;
    items: ProposalLineItem[];
    paymentTerms: ProposalPaymentTerms;
  }) => {
    const created = await comercialService.createProposal({
      company: activeCompany,
      ...input,
      sendImmediately: true,
    });
    setProposals((prev) => [created, ...prev]);
    if (input.leadId) {
      await loadComercialData();
    }
    showToast('Proposta comercial gerada', {
      description: `${created.code} · Link público pronto para envio`,
      variant: 'success',
    });
    return created;
  };

  return (
    <div className="space-y-6 w-full min-w-0">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span>{companyName}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">{getCompanyDocument(activeCompany)}</span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              Automação Ponta a Ponta Ativa
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-semibold text-slate-900 tracking-tight mt-1">
            Comercial &amp; CRM
          </h1>
        </div>

        <button
          type="button"
          onClick={() => {
            setPreselectedLead(null);
            setActiveTab('construtor');
          }}
          className="h-10 px-4 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap self-start lg:self-auto"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          Nova Proposta Interativa
        </button>
      </div>

      <div
        role="tablist"
        aria-label="Seções do módulo Comercial e CRM"
        className="flex flex-wrap items-center gap-1.5 p-1.5 bg-white border border-slate-200 rounded-2xl"
      >
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          const count =
            tab.id === 'funil'
              ? leads.length
              : tab.id === 'propostas'
              ? proposals.length
              : null;

          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveTab(tab.id)}
              className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs sm:text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap ${
                isActive
                  ? 'bg-zinc-950 text-white'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              <Icon
                className={`w-4 h-4 shrink-0 ${isActive ? 'text-amber-400' : 'text-slate-400'}`}
                aria-hidden="true"
              />
              <span>{tab.label}</span>
              {count !== null && (
                <span
                  className={`font-mono tabular-nums text-[11px] ${
                    isActive ? 'text-amber-300' : 'text-slate-400'
                  }`}
                >
                  ({count})
                </span>
              )}
            </button>
          );
        })}
      </div>

      {isLoading ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center">
          <p className="text-sm text-slate-500">Carregando funil e propostas comerciais...</p>
        </div>
      ) : (
        <>
          {activeTab === 'funil' && (
            <FunilCrmTab
              companyName={companyName}
              leads={leads}
              portals={portals}
              onCreateLead={handleCreateLead}
              onMoveLeadStage={handleMoveLeadStage}
              onOpenProposalBuilderForLead={(lead) => {
                setPreselectedLead(lead);
                setActiveTab('construtor');
              }}
              onOpenPublicPortalRoute={(token) =>
                openPublicRoute(`/portal-cliente/${encodeURIComponent(token)}`)
              }
            />
          )}

          {activeTab === 'construtor' && (
            <ConstrutorPropostaTab
              companyName={companyName}
              leads={leads}
              preselectedLead={preselectedLead}
              onPreselectedLeadConsumed={() => setPreselectedLead(null)}
              onCreateProposal={handleCreateProposal}
              onOpenPublicProposalRoute={(token) =>
                openPublicRoute(`/proposta/${encodeURIComponent(token)}`)
              }
              onGoToProposalsList={() => setActiveTab('propostas')}
            />
          )}

          {activeTab === 'propostas' && (
            <PropostasListTab
              companyName={companyName}
              proposals={proposals}
              onStartNewProposal={() => setActiveTab('construtor')}
              onOpenPublicProposalRoute={(token) =>
                openPublicRoute(`/proposta/${encodeURIComponent(token)}`)
              }
              onOpenPublicPortalRoute={(token) =>
                openPublicRoute(`/portal-cliente/${encodeURIComponent(token)}`)
              }
            />
          )}
        </>
      )}
    </div>
  );
}
