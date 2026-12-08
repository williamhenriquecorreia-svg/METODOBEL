import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Boxes, CalendarRange, ClipboardCheck } from 'lucide-react';
import { ModulePaywall } from '../../components/modules/ModulePaywall';
import { useToast } from '../../contexts/ToastContext';
import { useWorkspace } from '../../contexts/WorkspaceContext';
import { acervoService } from '../../services/acervoService';
import { ADDON_MODULES } from '../../services/seedData';
import type { AddonModuleId, ModuleDefinition } from '../../types';
import { formatCurrencyBRL, getCompanyDisplayName } from '../../utils/formatters';
import { findAllOverbookingConflicts, summarizeInventory } from './acervoEngine';
import { DevolucoesQuebrasTab } from './components/DevolucoesQuebrasTab';
import { InventarioTab } from './components/InventarioTab';
import { ReservasEventosTab } from './components/ReservasEventosTab';
import type {
  AcervoTabId,
  AssetCategory,
  AssetItem,
  EventAssetAllocation,
} from './types';

const MODULE_DEF = ADDON_MODULES.find((m) => m.id === 'acervo') as ModuleDefinition & {
  id: AddonModuleId;
};

const TABS: { id: AcervoTabId; label: string; icon: typeof Boxes }[] = [
  { id: 'reservas', label: 'Reserva por Evento', icon: CalendarRange },
  { id: 'inventario', label: 'Inventário', icon: Boxes },
  { id: 'devolucoes', label: 'Devolução & Quebras', icon: ClipboardCheck },
];

export function AcervoModule() {
  const { activeCompany, events, hasModuleAccess } = useWorkspace();
  const { showToast } = useToast();

  const isUnlocked = hasModuleAccess('acervo');

  const [activeTab, setActiveTab] = useState<AcervoTabId>('reservas');
  const [assets, setAssets] = useState<AssetItem[]>([]);
  const [allocations, setAllocations] = useState<EventAssetAllocation[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const loadData = useCallback(async () => {
    if (!isUnlocked || !activeCompany) return;
    setIsLoading(true);
    try {
      const data = await acervoService.getCompanyAcervoData(activeCompany.id);
      setAssets(data.assets);
      setAllocations(data.allocations);
    } finally {
      setIsLoading(false);
    }
  }, [isUnlocked, activeCompany?.id]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const conflicts = useMemo(
    () => findAllOverbookingConflicts({ assets, events, allocations }),
    [assets, events, allocations]
  );

  const summary = useMemo(
    () => summarizeInventory(assets, allocations),
    [assets, allocations]
  );

  if (!isUnlocked) {
    return <ModulePaywall module={MODULE_DEF} />;
  }

  if (!activeCompany) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center">
        <p className="text-sm text-slate-600">
          Selecione ou cadastre uma empresa ativa para utilizar o Módulo Acervo &amp; Estoque.
        </p>
      </div>
    );
  }

  const companyName = getCompanyDisplayName(activeCompany);

  const handleSaveAsset = async (input: {
    id?: string;
    sku: string;
    name: string;
    category: AssetCategory;
    totalQuantity: number;
    replacementCost: number;
  }) => {
    const saved = await acervoService.saveAsset(activeCompany.id, input);
    setAssets((prev) => {
      const exists = prev.some((a) => a.id === saved.id);
      return exists ? prev.map((a) => (a.id === saved.id ? saved : a)) : [saved, ...prev];
    });
    showToast(input.id ? 'Item de acervo atualizado' : 'Item adicionado ao inventário', {
      description: `${saved.name} · ${saved.totalQuantity} un`,
      variant: 'success',
    });
  };

  const handleDeleteAsset = async (assetId: string) => {
    await acervoService.deleteAsset(assetId);
    setAssets((prev) => prev.filter((a) => a.id !== assetId));
    setAllocations((prev) => prev.filter((al) => al.assetId !== assetId));
    showToast('Item removido do acervo', { variant: 'info' });
  };

  const handleUpsertAllocation = async (input: {
    eventId: string;
    assetId: string;
    quantity: number;
  }) => {
    const saved = await acervoService.upsertAllocation({
      companyId: activeCompany.id,
      ...input,
    });
    setAllocations((prev) => {
      const exists = prev.some((al) => al.id === saved.id);
      return exists ? prev.map((al) => (al.id === saved.id ? saved : al)) : [saved, ...prev];
    });
    showToast('Reserva de acervo salva no evento', { variant: 'success' });
  };

  const handleRemoveAllocation = async (allocationId: string) => {
    await acervoService.removeAllocation(allocationId);
    setAllocations((prev) => prev.filter((al) => al.id !== allocationId));
    showToast('Reserva liberada para a data', { variant: 'info' });
  };

  const handleRecordReturn = async (input: {
    allocationId: string;
    brokenQuantity: number;
    notes?: string;
    deductFromStock?: boolean;
  }) => {
    const res = await acervoService.recordReturnAndBreakage(input);
    setAllocations((prev) =>
      prev.map((al) => (al.id === res.allocation.id ? res.allocation : al))
    );
    if (res.updatedAsset) {
      setAssets((prev) =>
        prev.map((a) => (a.id === res.updatedAsset!.id ? res.updatedAsset! : a))
      );
    }
    showToast('Conferência de devolução registrada', {
      variant: input.brokenQuantity > 0 ? 'warning' : 'success',
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <p className="text-xs text-slate-500">Módulo Acervo &amp; Patrimônio · {companyName}</p>
          <h1 className="text-2xl sm:text-3xl font-semibold text-slate-900 tracking-tight mt-1">
            Acervo, Reservas &amp; Quebras
          </h1>
          <p className="text-sm text-slate-600 mt-1 max-w-2xl">
            Controle louças, taças e mobiliário com trava automática anti-overbooking em eventos na
            mesma data e apuração pós-evento de avarias.
          </p>
        </div>

        <div className="grid grid-cols-3 gap-3 bg-white border border-slate-200 rounded-xl px-4 py-3 shrink-0">
          <div>
            <p className="text-[11px] text-slate-500">Peças</p>
            <p className="font-mono tabular-nums text-sm font-semibold text-slate-900">
              {summary.totalPieces}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-slate-500">Patrimônio</p>
            <p className="font-mono tabular-nums text-sm font-semibold text-slate-900">
              {formatCurrencyBRL(summary.totalPatrimonyValue)}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-slate-500">Conflitos</p>
            <p
              className={`font-mono tabular-nums text-sm font-semibold inline-flex items-center gap-1 ${
                conflicts.length > 0 ? 'text-red-600' : 'text-emerald-700'
              }`}
            >
              {conflicts.length > 0 && <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />}
              {conflicts.length}
            </p>
          </div>
        </div>
      </div>

      <div className="overflow-x-auto pb-1">
        <div
          role="tablist"
          aria-label="Seções do Módulo Acervo"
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
                {tab.id === 'reservas' && conflicts.length > 0 && (
                  <span className="ml-1 px-1.5 py-0.5 rounded-full bg-red-600 text-white text-[10px] font-mono tabular-nums">
                    {conflicts.length}
                  </span>
                )}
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
      ) : activeTab === 'reservas' ? (
        <ReservasEventosTab
          events={events}
          assets={assets}
          allocations={allocations}
          allConflicts={conflicts}
          onUpsertAllocation={handleUpsertAllocation}
          onRemoveAllocation={handleRemoveAllocation}
        />
      ) : activeTab === 'inventario' ? (
        <InventarioTab
          assets={assets}
          onSaveAsset={handleSaveAsset}
          onDeleteAsset={handleDeleteAsset}
        />
      ) : (
        <DevolucoesQuebrasTab
          events={events}
          assets={assets}
          allocations={allocations}
          onRecordReturn={handleRecordReturn}
        />
      )}
    </div>
  );
}
