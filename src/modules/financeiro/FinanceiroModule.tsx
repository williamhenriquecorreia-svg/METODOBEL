import { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  CreditCard,
  FileSpreadsheet,
  Plus,
  Receipt,
  ShieldCheck,
  TrendingUp,
  Zap,
  CalendarClock,
} from 'lucide-react';
import { ModulePaywall } from '../../components/modules/ModulePaywall';
import { BrandLogo } from '../../components/ui/BrandLogo';
import { BRAND_CONFIG } from '../../config/brand';
import { useToast } from '../../contexts/ToastContext';
import { useWorkspace } from '../../contexts/WorkspaceContext';
import { financeService } from '../../services/financeService';
import { paymentGateway, type GatewaySubaccountStatus } from '../../services/paymentGateway';
import { ADDON_MODULES } from '../../services/seedData';
import type { AddonModuleId, ModuleDefinition } from '../../types';
import { getCompanyDisplayName, getCompanyDocument } from '../../utils/formatters';
import { AntecipacaoTab } from './components/AntecipacaoTab';
import { CobrancasSplitTab } from './components/CobrancasSplitTab';
import { ContasPagarTab } from './components/ContasPagarTab';
import { DreGerencialTab } from './components/DreGerencialTab';
import { LancarExtraModal } from './components/LancarExtraModal';
import { LucroPorEventoTab } from './components/LucroPorEventoTab';
import { VisaoFinanceiraTab } from './components/VisaoFinanceiraTab';
import type {
  AnticipationRequest,
  BillingRuleSettings,
  ExpenseCategory,
  ExpenseStatus,
  ExpenseType,
  FinanceTabId,
  FinancialCharge,
  FinancialExpense,
  PaymentMethod,
} from './types';

const MODULE_DEF = ADDON_MODULES.find((m) => m.id === 'financeiro') as ModuleDefinition & {
  id: AddonModuleId;
};

const REFERENCE_DATE_ISO = '2026-12-07';

const TABS: { id: FinanceTabId; label: string; icon: typeof BarChart3 }[] = [
  { id: 'visao', label: 'Visão Financeira', icon: BarChart3 },
  { id: 'cobrancas', label: 'Cobranças & Split', icon: CreditCard },
  { id: 'antecipacao', label: 'Antecipação', icon: CalendarClock },
  { id: 'lucro-evento', label: 'Lucro por Evento', icon: TrendingUp },
  { id: 'contas-pagar', label: 'Contas a Pagar', icon: Receipt },
  { id: 'dre', label: 'DRE Gerencial', icon: FileSpreadsheet },
];

export function FinanceiroModule() {
  const { activeCompany, clients, events, hasModuleAccess, navigate } = useWorkspace();
  const { showToast } = useToast();

  const isUnlocked = hasModuleAccess('financeiro');

  const [activeTab, setActiveTab] = useState<FinanceTabId>('visao');
  const [charges, setCharges] = useState<FinancialCharge[]>([]);
  const [expenses, setExpenses] = useState<FinancialExpense[]>([]);
  const [billingRules, setBillingRules] = useState<BillingRuleSettings | null>(null);
  const [anticipationRequests, setAnticipationRequests] = useState<AnticipationRequest[]>([]);
  const [subaccount, setSubaccount] = useState<GatewaySubaccountStatus | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [openNewChargeModal, setOpenNewChargeModal] = useState(false);
  const [extraModalOpen, setExtraModalOpen] = useState(false);

  const loadFinanceData = useCallback(async () => {
    if (!isUnlocked || !activeCompany) return;
    setIsLoading(true);
    try {
      const [data, sub] = await Promise.all([
        financeService.getCompanyFinanceData(activeCompany.id),
        paymentGateway.getSubaccountStatus(activeCompany.id),
      ]);
      setCharges(data.charges);
      setExpenses(data.expenses);
      setBillingRules(data.billingRules);
      setAnticipationRequests(data.anticipationRequests);
      setSubaccount(sub);
    } finally {
      setIsLoading(false);
    }
  }, [isUnlocked, activeCompany?.id]);

  useEffect(() => {
    loadFinanceData();
  }, [loadFinanceData]);

  if (!isUnlocked) {
    return <ModulePaywall module={MODULE_DEF} />;
  }

  if (!activeCompany) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center">
        <p className="text-sm text-slate-600">
          Selecione ou cadastre uma empresa ativa para utilizar o Módulo Financeiro &amp; Cobranças.
        </p>
      </div>
    );
  }

  const companyName = getCompanyDisplayName(activeCompany);

  const handleOpenNewChargeShortcut = () => {
    setActiveTab('cobrancas');
    setOpenNewChargeModal(true);
  };

  const handleCreateCharges = async (input: {
    clientId: string;
    clientName: string;
    clientWhatsapp?: string;
    eventId?: string;
    eventTitle?: string;
    description: string;
    method: PaymentMethod;
    totalAmount: number;
    firstDueDate: string;
    isInstallment: boolean;
    depositPercent?: number;
    remainingInstallments?: number;
  }) => {
    const created = await financeService.createChargesWithSplit({
      companyId: activeCompany.id,
      ...input,
    });
    setCharges((prev) => [...created, ...prev]);
    showToast(
      created.length > 1
        ? `${created.length} cobranças parceladas geradas com ${BRAND_CONFIG.payName}`
        : `Cobrança gerada com ${BRAND_CONFIG.payName}`,
      {
        description: input.description,
        variant: 'success',
      }
    );
  };

  const handleMarkPaid = async (chargeId: string) => {
    const updated = await financeService.markChargePaid(chargeId, REFERENCE_DATE_ISO);
    setCharges((prev) => prev.map((c) => (c.id === chargeId ? updated : c)));
    showToast('Baixa manual registrada', {
      description: updated.description,
      variant: 'success',
    });
  };

  const handleCancelCharge = async (chargeId: string) => {
    const updated = await financeService.cancelCharge(chargeId);
    setCharges((prev) => prev.map((c) => (c.id === chargeId ? updated : c)));
    showToast('Cobrança cancelada', {
      description: updated.description,
      variant: 'info',
    });
  };

  const handleSaveBillingRules = async (next: BillingRuleSettings) => {
    const saved = await financeService.saveBillingRules(next);
    setBillingRules(saved);
    showToast('Régua de cobrança automática atualizada', { variant: 'success' });
  };

  const handleCreateEventCost = async (payload: {
    eventId: string;
    eventTitle: string;
    category: ExpenseCategory;
    description: string;
    supplier?: string;
    dueDate: string;
    amount: number;
    status: ExpenseStatus;
  }) => {
    const created = await financeService.createExpense({
      companyId: activeCompany.id,
      type: 'VARIAVEL_EVENTO',
      eventId: payload.eventId,
      eventTitle: payload.eventTitle,
      category: payload.category,
      description: payload.description,
      supplier: payload.supplier,
      dueDate: payload.dueDate,
      paidAt: payload.status === 'PAGO' ? REFERENCE_DATE_ISO : undefined,
      amount: payload.amount,
      status: payload.status,
    });
    setExpenses((prev) => [created, ...prev]);
    showToast('Custo lançado no centro de custos do evento', {
      description: `${payload.eventTitle} · ${payload.description}`,
      variant: 'success',
    });
  };

  const handleCreateExpense = async (payload: {
    type: ExpenseType;
    category: ExpenseCategory;
    description: string;
    supplier?: string;
    eventId?: string;
    eventTitle?: string;
    dueDate: string;
    amount: number;
    status: ExpenseStatus;
  }) => {
    const created = await financeService.createExpense({
      companyId: activeCompany.id,
      ...payload,
      paidAt: payload.status === 'PAGO' ? REFERENCE_DATE_ISO : undefined,
    });
    setExpenses((prev) => [created, ...prev]);
    showToast('Despesa registrada em Contas a Pagar', {
      description: payload.description,
      variant: 'success',
    });
  };

  const handleToggleExpenseStatus = async (expenseId: string) => {
    const updated = await financeService.toggleExpenseStatus(expenseId, REFERENCE_DATE_ISO);
    setExpenses((prev) => prev.map((e) => (e.id === expenseId ? updated : e)));
    showToast(updated.status === 'PAGO' ? 'Despesa marcada como paga' : 'Despesa reaberta', {
      description: updated.description,
      variant: 'info',
    });
  };

  const handleDeleteExpense = async (expenseId: string) => {
    await financeService.deleteExpense(expenseId);
    setExpenses((prev) => prev.filter((e) => e.id !== expenseId));
    showToast('Despesa excluída', { variant: 'info' });
  };

  const handleCreateAnticipation = async (payload: {
    chargeIds: string[];
    chargeDescriptions: string[];
    grossAmount: number;
    advanceFeeAmount: number;
    platformSpreadAmount: number;
    totalFeeAmount: number;
    netAmount: number;
  }) => {
    const created = await financeService.createAnticipationRequest({
      companyId: activeCompany.id,
      ...payload,
    });
    setAnticipationRequests((prev) => [created, ...prev]);
    showToast('Solicitação de antecipação registrada', {
      description: `Status: Em Análise · ${payload.chargeIds.length} parcela(s)`,
      variant: 'success',
    });
  };

  const handleSimulateApproveAnticipation = async (requestId: string) => {
    const updated = await financeService.approveAnticipationRequest(requestId);
    setAnticipationRequests((prev) => prev.map((r) => (r.id === requestId ? updated : r)));
    showToast('Antecipação aprovada (modo simulação)', {
      description: 'Crédito previsto em até 24h úteis na subconta do buffet.',
      variant: 'success',
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span>{companyName}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">{getCompanyDocument(activeCompany)}</span>
            {subaccount && (
              <>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                  <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                  {BRAND_CONFIG.payName} Ativo · Subconta verificada
                </span>
              </>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-3 mt-1">
            <h1 className="text-2xl sm:text-3xl font-semibold text-slate-900 tracking-tight">
              Financeiro &amp; Cobranças
            </h1>
            <BrandLogo variant="pay" surface="light" size="sm" />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start lg:self-auto">
          <button
            type="button"
            onClick={() => setExtraModalOpen(true)}
            className="min-h-[42px] px-4 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap"
          >
            <Zap className="w-4 h-4 text-amber-400" aria-hidden="true" />
            Lançar Extra no Evento
          </button>

          <button
            type="button"
            onClick={handleOpenNewChargeShortcut}
            className="min-h-[42px] px-4 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            Nova Cobrança
          </button>
        </div>
      </div>

      <div
        role="tablist"
        aria-label="Seções do módulo Financeiro e Cobranças"
        className="flex flex-wrap items-center gap-1.5 p-1.5 bg-white border border-slate-200 rounded-2xl"
      >
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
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
            </button>
          );
        })}
      </div>

      {isLoading || !billingRules ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center">
          <p className="text-sm text-slate-500">Carregando indicadores financeiros...</p>
        </div>
      ) : (
        <>
          {activeTab === 'visao' && (
            <VisaoFinanceiraTab
              charges={charges}
              expenses={expenses}
              referenceDateIso={REFERENCE_DATE_ISO}
              onOpenNewCharge={handleOpenNewChargeShortcut}
              onGoToTab={(tab) => setActiveTab(tab)}
            />
          )}

          {activeTab === 'cobrancas' && (
            <CobrancasSplitTab
              companyName={companyName}
              clients={clients}
              events={events}
              charges={charges}
              billingRules={billingRules}
              referenceDateIso={REFERENCE_DATE_ISO}
              externalModalOpen={openNewChargeModal}
              onExternalModalHandled={() => setOpenNewChargeModal(false)}
              onCreateCharges={handleCreateCharges}
              onMarkPaid={handleMarkPaid}
              onCancelCharge={handleCancelCharge}
              onSaveBillingRules={handleSaveBillingRules}
            />
          )}

          {activeTab === 'antecipacao' && (
            <AntecipacaoTab
              charges={charges}
              anticipationRequests={anticipationRequests}
              referenceDateIso={REFERENCE_DATE_ISO}
              onCreateRequest={handleCreateAnticipation}
              onSimulateApprove={handleSimulateApproveAnticipation}
            />
          )}

          {activeTab === 'lucro-evento' && (
            <LucroPorEventoTab
              events={events}
              charges={charges}
              expenses={expenses}
              onCreateEventCost={handleCreateEventCost}
              onGoToEvents={() => navigate('clientes-eventos')}
            />
          )}

          {activeTab === 'contas-pagar' && (
            <ContasPagarTab
              events={events}
              expenses={expenses}
              onCreateExpense={handleCreateExpense}
              onToggleExpenseStatus={handleToggleExpenseStatus}
              onDeleteExpense={handleDeleteExpense}
            />
          )}

          {activeTab === 'dre' && (
            <DreGerencialTab
              companyName={companyName}
              charges={charges}
              expenses={expenses}
            />
          )}
        </>
      )}

      <LancarExtraModal
        open={extraModalOpen}
        onClose={() => setExtraModalOpen(false)}
        onSuccess={({ charge }) => {
          setCharges((prev) => [charge, ...prev]);
        }}
      />
    </div>
  );
}
