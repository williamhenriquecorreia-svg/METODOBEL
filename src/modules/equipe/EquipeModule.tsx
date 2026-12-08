import { useCallback, useEffect, useState } from 'react';
import { CalendarCheck2, Users } from 'lucide-react';
import { ModulePaywall } from '../../components/modules/ModulePaywall';
import { useToast } from '../../contexts/ToastContext';
import { useWorkspace } from '../../contexts/WorkspaceContext';
import { equipeService } from '../../services/equipeService';
import { ADDON_MODULES } from '../../services/seedData';
import type { AddonModuleId, EventItem, ModuleDefinition } from '../../types';
import { formatCurrencyBRL, getCompanyDisplayName } from '../../utils/formatters';
import { BancoFreelancersTab } from './components/BancoFreelancersTab';
import { EscalaEventoTab } from './components/EscalaEventoTab';
import type {
  CrewRole,
  EquipeTabId,
  EventCrewAssignment,
  FreelancerProfile,
  ShiftStatus,
} from './types';

const MODULE_DEF = ADDON_MODULES.find((m) => m.id === 'equipe') as ModuleDefinition & {
  id: AddonModuleId;
};

const TABS: { id: EquipeTabId; label: string; icon: typeof CalendarCheck2 }[] = [
  { id: 'escala', label: 'Escala por Evento', icon: CalendarCheck2 },
  { id: 'freelancers', label: 'Banco de Freelancers', icon: Users },
];

export function EquipeModule() {
  const { activeCompany, events, hasModuleAccess } = useWorkspace();
  const { showToast } = useToast();

  const isUnlocked = hasModuleAccess('equipe');

  const [activeTab, setActiveTab] = useState<EquipeTabId>('escala');
  const [freelancers, setFreelancers] = useState<FreelancerProfile[]>([]);
  const [assignments, setAssignments] = useState<EventCrewAssignment[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const loadData = useCallback(async () => {
    if (!isUnlocked || !activeCompany) return;
    setIsLoading(true);
    try {
      const data = await equipeService.getCompanyEquipeData(activeCompany.id);
      setFreelancers(data.freelancers);
      setAssignments(data.assignments);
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
          Selecione ou cadastre uma empresa ativa para utilizar o Módulo Equipe &amp; Freelancers.
        </p>
      </div>
    );
  }

  const companyName = getCompanyDisplayName(activeCompany);

  const handleSaveFreelancer = async (input: {
    id?: string;
    name: string;
    role: CrewRole;
    whatsapp: string;
    dailyRate: number;
    pixKey: string;
    rating: number;
    notes?: string;
  }) => {
    const saved = await equipeService.saveFreelancer(activeCompany.id, input);
    setFreelancers((prev) => {
      const exists = prev.some((f) => f.id === saved.id);
      return exists ? prev.map((f) => (f.id === saved.id ? saved : f)) : [saved, ...prev];
    });
    showToast(input.id ? 'Freelancer atualizado' : 'Freelancer cadastrado no banco', {
      description: `${saved.name} · ${saved.role}`,
      variant: 'success',
    });
  };

  const handleDeleteFreelancer = async (freelancerId: string) => {
    await equipeService.deleteFreelancer(freelancerId);
    setFreelancers((prev) => prev.filter((f) => f.id !== freelancerId));
    setAssignments((prev) => prev.filter((a) => a.freelancerId !== freelancerId));
    showToast('Profissional removido do banco', { variant: 'info' });
  };

  const handleAssignFreelancer = async (input: {
    eventId: string;
    freelancerId: string;
    role: CrewRole;
    arrivalTime: string;
    dailyRate: number;
  }) => {
    const created = await equipeService.assignFreelancerToEvent({
      companyId: activeCompany.id,
      ...input,
    });
    setAssignments((prev) => [created, ...prev]);
    showToast('Profissional adicionado à escala do evento', { variant: 'success' });
  };

  const handleUpdateStatus = async (assignmentId: string, status: ShiftStatus) => {
    const updated = await equipeService.updateAssignmentStatus(assignmentId, status);
    setAssignments((prev) => prev.map((a) => (a.id === assignmentId ? updated : a)));
    showToast('Status da escala atualizado', { variant: 'info' });
  };

  const handleRemoveAssignment = async (assignmentId: string) => {
    await equipeService.removeAssignment(assignmentId);
    setAssignments((prev) => prev.filter((a) => a.id !== assignmentId));
    showToast('Profissional removido da escala', { variant: 'info' });
  };

  const handlePostToFinanceiro = async (event: EventItem) => {
    const res = await equipeService.postEventCrewToFinanceiro({
      companyId: activeCompany.id,
      event,
    });
    setAssignments(res.updatedAssignments);
    if (res.postedCount === 0) {
      showToast('Nenhuma diária pendente para lançar', {
        description: 'Confirme ou faça check-in dos profissionais na escala primeiro.',
        variant: 'warning',
      });
      return;
    }
    showToast(`${res.postedCount} diária(s) lançada(s) no Financeiro!`, {
      description: `Total de ${formatCurrencyBRL(res.totalPostedAmount)} enviado para o Centro de Custos de "${event.title}".`,
      variant: 'success',
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <p className="text-xs text-slate-500">Módulo Equipe &amp; Freelancers · {companyName}</p>
          <h1 className="text-2xl sm:text-3xl font-semibold text-slate-900 tracking-tight mt-1">
            Equipe &amp; Escala de Freelancers
          </h1>
          <p className="text-sm text-slate-600 mt-1 max-w-2xl">
            Gerencie seu banco de profissionais, envie convocações pelo WhatsApp com horário e
            diária e lance o pagamento diretamente no centro de custos do evento.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-4 bg-white border border-slate-200 rounded-xl px-4 py-3 shrink-0">
          <div>
            <p className="text-[11px] text-slate-500">Banco Ativo</p>
            <p className="font-mono tabular-nums text-sm font-semibold text-slate-900">
              {freelancers.length} profissionais
            </p>
          </div>
          <div>
            <p className="text-[11px] text-slate-500">Escalas Ativas</p>
            <p className="font-mono tabular-nums text-sm font-semibold text-amber-700">
              {assignments.length} alocações
            </p>
          </div>
        </div>
      </div>

      <div className="overflow-x-auto pb-1">
        <div
          role="tablist"
          aria-label="Seções do Módulo Equipe"
          className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl min-w-max"
        >
          {TABS.map((tab) => {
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
                    ? 'bg-white text-slate-900 shadow-xs'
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

      {isLoading ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-8 space-y-4">
          {[1, 2, 3].map((row) => (
            <div key={row} className="h-12 bg-slate-100 rounded-lg" />
          ))}
        </div>
      ) : activeTab === 'escala' ? (
        <EscalaEventoTab
          companyName={companyName}
          events={events}
          freelancers={freelancers}
          assignments={assignments}
          onAssignFreelancer={handleAssignFreelancer}
          onUpdateStatus={handleUpdateStatus}
          onRemoveAssignment={handleRemoveAssignment}
          onPostToFinanceiro={handlePostToFinanceiro}
        />
      ) : (
        <BancoFreelancersTab
          freelancers={freelancers}
          onSaveFreelancer={handleSaveFreelancer}
          onDeleteFreelancer={handleDeleteFreelancer}
        />
      )}
    </div>
  );
}
