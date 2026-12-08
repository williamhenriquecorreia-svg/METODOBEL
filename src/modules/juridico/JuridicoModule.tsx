import { useCallback, useEffect, useState } from 'react';
import {
  BookOpenCheck,
  FilePlus2,
  FileSignature,
  FileText,
  Plus,
  ShieldCheck,
} from 'lucide-react';
import { ModulePaywall } from '../../components/modules/ModulePaywall';
import { useToast } from '../../contexts/ToastContext';
import { useWorkspace } from '../../contexts/WorkspaceContext';
import { financeService } from '../../services/financeService';
import { juridicoService } from '../../services/juridicoService';
import { ADDON_MODULES } from '../../services/seedData';
import { signatureProvider } from '../../services/signatureProvider';
import type { AddonModuleId, Client, EventItem, ModuleDefinition } from '../../types';
import {
  formatCurrencyBRL,
  getCompanyDisplayName,
  getCompanyDocument,
} from '../../utils/formatters';
import type { FinancialCharge, PaymentMethod } from '../financeiro/types';
import { resolveCompanyLegalName } from './contractEngine';
import { AditivosContratuaisTab } from './components/AditivosContratuaisTab';
import { BibliotecaModelosTab } from './components/BibliotecaModelosTab';
import { ContratosEmitidosTab } from './components/ContratosEmitidosTab';
import { GeradorContratoTab } from './components/GeradorContratoTab';
import type {
  AddendumCategory,
  ContractAddendum,
  ContractTemplate,
  JuridicoTabId,
  LegalContract,
  TemplateCategory,
} from './types';

const MODULE_DEF = ADDON_MODULES.find((m) => m.id === 'juridico') as ModuleDefinition & {
  id: AddonModuleId;
};

const REFERENCE_DATE_ISO = '2026-12-07';

const TABS: { id: JuridicoTabId; label: string; icon: typeof FileText }[] = [
  { id: 'contratos', label: 'Contratos Emitidos', icon: FileText },
  { id: 'gerador', label: 'Gerador de Contrato', icon: FileSignature },
  { id: 'aditivos', label: 'Aditivos Contratuais', icon: FilePlus2 },
  { id: 'modelos', label: 'Biblioteca de Modelos', icon: BookOpenCheck },
];

export function JuridicoModule() {
  const { activeCompany, clients, events, hasModuleAccess, navigate } = useWorkspace();
  const { showToast } = useToast();

  const isUnlocked = hasModuleAccess('juridico');
  const hasFinanceiro = hasModuleAccess('financeiro');

  const [activeTab, setActiveTab] = useState<JuridicoTabId>('contratos');
  const [contracts, setContracts] = useState<LegalContract[]>([]);
  const [addenda, setAddenda] = useState<ContractAddendum[]>([]);
  const [templates, setTemplates] = useState<ContractTemplate[]>([]);
  const [companyCharges, setCompanyCharges] = useState<FinancialCharge[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const [preselectedTemplateId, setPreselectedTemplateId] = useState<string | null>(null);
  const [preselectedAddendumContractId, setPreselectedAddendumContractId] = useState<string | null>(
    null
  );

  const providerStatus = signatureProvider.getProviderStatus();

  const loadData = useCallback(async () => {
    if (!isUnlocked || !activeCompany) return;
    setIsLoading(true);
    try {
      const [legalData, financeData] = await Promise.all([
        juridicoService.getCompanyLegalData(activeCompany.id),
        financeService.getCompanyFinanceData(activeCompany.id),
      ]);
      setContracts(legalData.contracts);
      setAddenda(legalData.addenda);
      setTemplates(legalData.templates);
      setCompanyCharges(financeData.charges);
    } finally {
      setIsLoading(false);
    }
  }, [isUnlocked, activeCompany?.id]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  if (!isUnlocked) {
    return <ModulePaywall module={MODULE_DEF} />;
  }

  if (!activeCompany) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center">
        <p className="text-sm text-slate-600">
          Selecione ou cadastre uma empresa ativa para utilizar o Módulo Jurídico &amp; Contratos.
        </p>
      </div>
    );
  }

  const openPublicSignRoute = (token: string) => {
    const targetPath = `/assinar/${encodeURIComponent(token)}`;
    window.history.pushState({}, '', targetPath);
    window.dispatchEvent(new PopStateEvent('popstate'));
  };

  const handleSaveContract = async (input: {
    templateId: string;
    templateTitle: string;
    client: Client;
    event: EventItem;
    totalValue: number;
    paymentSummary: string;
    title: string;
    body: string;
    sendForSignature: boolean;
  }) => {
    const created = await juridicoService.createContract({
      companyId: activeCompany.id,
      companyDisplayName: getCompanyDisplayName(activeCompany),
      companyLegalName: resolveCompanyLegalName(activeCompany),
      companyDocument: getCompanyDocument(activeCompany),
      companyCityState: activeCompany.cityState,
      templateId: input.templateId,
      templateTitle: input.templateTitle,
      clientId: input.client.id,
      clientName: input.client.name,
      clientDocument: input.client.document || 'A informar no ato da assinatura',
      clientEmail: input.client.email,
      clientWhatsapp: input.client.whatsapp,
      eventId: input.event.id,
      eventTitle: input.event.title,
      eventDate: input.event.date,
      eventVenue: input.event.venue,
      eventGuests: input.event.guests,
      totalValue: input.totalValue,
      paymentSummary: input.paymentSummary,
      title: input.title,
      body: input.body,
      sendForSignature: input.sendForSignature,
    });
    setContracts((prev) => [created, ...prev]);
    showToast(
      input.sendForSignature
        ? 'Contrato emitido e enviado para assinatura eletrônica'
        : 'Rascunho de contrato salvo',
      {
        description: `${created.code} · ${created.eventTitle}`,
        variant: 'success',
      }
    );
    return created;
  };

  const handleSendForSignature = async (contractId: string) => {
    const updated = await juridicoService.updateContractStatus(
      contractId,
      'AGUARDANDO_ASSINATURA'
    );
    setContracts((prev) => prev.map((c) => (c.id === contractId ? updated : c)));
    showToast('Contrato liberado para assinatura eletrônica', {
      description: `Link público ativo em /assinar/${updated.signatureToken}`,
      variant: 'success',
    });
  };

  const handleCancelContract = async (contractId: string) => {
    const updated = await juridicoService.updateContractStatus(contractId, 'CANCELADO');
    setContracts((prev) => prev.map((c) => (c.id === contractId ? updated : c)));
    showToast('Contrato cancelado', {
      description: updated.code,
      variant: 'info',
    });
  };

  const handleCreateAddendum = async (input: {
    contract: LegalContract;
    title: string;
    category: AddendumCategory;
    description: string;
    additionalValue: number;
    generateFinancialCharge: boolean;
    chargeMethod: PaymentMethod;
    chargeDueDate: string;
  }) => {
    let generatedChargeId: string | undefined;

    if (input.generateFinancialCharge && hasFinanceiro) {
      const createdCharges = await financeService.createChargesWithSplit({
        companyId: activeCompany.id,
        clientId: input.contract.clientId,
        clientName: input.contract.clientName,
        clientWhatsapp: input.contract.clientWhatsapp,
        eventId: input.contract.eventId,
        eventTitle: input.contract.eventTitle,
        description: `Aditivo Contratual · ${input.title}`,
        method: input.chargeMethod,
        totalAmount: input.additionalValue,
        firstDueDate: input.chargeDueDate,
        isInstallment: false,
      });
      generatedChargeId = createdCharges[0]?.id;
      setCompanyCharges((prev) => [...createdCharges, ...prev]);
    }

    const created = await juridicoService.createAddendum({
      contract: input.contract,
      title: input.title,
      category: input.category,
      description: input.description,
      additionalValue: input.additionalValue,
      currentDateIso: REFERENCE_DATE_ISO,
      generatedChargeId,
    });

    setAddenda((prev) => [created, ...prev]);
    showToast('Termo aditivo emitido com sucesso', {
      description: generatedChargeId
        ? `Cobrança de ${formatCurrencyBRL(input.additionalValue)} criada automaticamente no Módulo Financeiro.`
        : `Link de assinatura disponível para ${input.contract.clientName}.`,
      variant: 'success',
    });
  };

  const handleSaveTemplate = async (input: {
    id?: string;
    title: string;
    category: TemplateCategory;
    description: string;
    body: string;
  }) => {
    const saved = await juridicoService.saveTemplate({
      id: input.id,
      companyId: activeCompany.id,
      title: input.title,
      category: input.category,
      description: input.description,
      body: input.body,
    });
    setTemplates((prev) => {
      const exists = prev.some((t) => t.id === saved.id);
      return exists ? prev.map((t) => (t.id === saved.id ? saved : t)) : [saved, ...prev];
    });
    showToast(input.id ? 'Modelo atualizado com sucesso' : 'Novo modelo salvo na biblioteca', {
      description: saved.title,
      variant: 'success',
    });
  };

  const handleDuplicateTemplate = async (templateId: string) => {
    const copy = await juridicoService.duplicateTemplate(templateId, activeCompany.id);
    setTemplates((prev) => [copy, ...prev]);
    showToast('Modelo duplicado', {
      description: copy.title,
      variant: 'success',
    });
  };

  const handleDeleteTemplate = async (templateId: string) => {
    await juridicoService.deleteTemplate(templateId);
    setTemplates((prev) => prev.filter((t) => t.id !== templateId));
    showToast('Modelo removido', { variant: 'info' });
  };

  return (
    <div className="space-y-6">
      {/* Executive Header */}
      <div className="no-print flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span>{getCompanyDisplayName(activeCompany)}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">{getCompanyDocument(activeCompany)}</span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
              <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
              {providerStatus.label}
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-semibold text-slate-900 tracking-tight mt-1">
            Jurídico &amp; Contratos
          </h1>
        </div>

        <button
          type="button"
          onClick={() => setActiveTab('gerador')}
          className="h-10 px-4 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap self-start lg:self-auto"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          Novo Contrato
        </button>
      </div>

      {/* 4-Tab Navigation Bar */}
      <div
        role="tablist"
        aria-label="Seções do módulo Jurídico e Contratos"
        className="no-print flex flex-wrap items-center gap-1.5 p-1.5 bg-white border border-slate-200 rounded-2xl"
      >
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          const count =
            tab.id === 'contratos'
              ? contracts.length
              : tab.id === 'aditivos'
              ? addenda.length
              : tab.id === 'modelos'
              ? templates.length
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

      {/* Active Tab Content */}
      {isLoading ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center">
          <p className="text-sm text-slate-500">Carregando documentos jurídicos da empresa ativa...</p>
        </div>
      ) : (
        <>
          {activeTab === 'contratos' && (
            <ContratosEmitidosTab
              contracts={contracts}
              onStartNewContract={() => setActiveTab('gerador')}
              onCreateAddendumFor={(contractId) => {
                setPreselectedAddendumContractId(contractId);
                setActiveTab('aditivos');
              }}
              onSendForSignature={handleSendForSignature}
              onCancelContract={handleCancelContract}
              onOpenPublicSignRoute={openPublicSignRoute}
            />
          )}

          {activeTab === 'gerador' && (
            <GeradorContratoTab
              activeCompany={activeCompany}
              clients={clients}
              events={events}
              charges={companyCharges}
              templates={templates}
              preselectedTemplateId={preselectedTemplateId}
              referenceDateIso={REFERENCE_DATE_ISO}
              onGoToClientsEvents={() => navigate('clientes-eventos')}
              onSaveContract={handleSaveContract}
              onOpenPublicSignRoute={openPublicSignRoute}
              onGoToIssuedList={() => setActiveTab('contratos')}
            />
          )}

          {activeTab === 'aditivos' && (
            <AditivosContratuaisTab
              contracts={contracts}
              addenda={addenda}
              hasFinanceiroAccess={hasFinanceiro}
              preselectedContractId={preselectedAddendumContractId}
              referenceDateIso={REFERENCE_DATE_ISO}
              onPreselectionConsumed={() => setPreselectedAddendumContractId(null)}
              onCreateAddendum={handleCreateAddendum}
              onOpenPublicSignRoute={openPublicSignRoute}
              onGoToFinanceiro={() => navigate('financeiro')}
            />
          )}

          {activeTab === 'modelos' && (
            <BibliotecaModelosTab
              templates={templates}
              onSaveTemplate={handleSaveTemplate}
              onDuplicateTemplate={handleDuplicateTemplate}
              onDeleteTemplate={handleDeleteTemplate}
              onUseTemplateInGenerator={(templateId) => {
                setPreselectedTemplateId(templateId);
                setActiveTab('gerador');
              }}
            />
          )}
        </>
      )}
    </div>
  );
}
