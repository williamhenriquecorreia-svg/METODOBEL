import { useCallback, useEffect, useMemo, useState } from 'react';
import { ChefHat, Package, ShoppingBasket } from 'lucide-react';
import { ModulePaywall } from '../../components/modules/ModulePaywall';
import { useToast } from '../../contexts/ToastContext';
import { useWorkspace } from '../../contexts/WorkspaceContext';
import { operacionalService } from '../../services/operacionalService';
import { ADDON_MODULES } from '../../services/seedData';
import type { AddonModuleId, ModuleDefinition } from '../../types';
import { formatCurrencyBRL, getCompanyDisplayName } from '../../utils/formatters';
import { CardapiosTab } from './components/CardapiosTab';
import { InsumosTab } from './components/InsumosTab';
import { ListaComprasTab } from './components/ListaComprasTab';
import { calculateRecipeCmv } from './operacionalEngine';
import type {
  IngredientCategory,
  IngredientItem,
  IngredientUnit,
  OperacionalTabId,
  RecipeIngredientLine,
  RecipeMenu,
} from './types';

const MODULE_DEF = ADDON_MODULES.find((m) => m.id === 'operacional') as ModuleDefinition & {
  id: AddonModuleId;
};

const TABS: { id: OperacionalTabId; label: string; icon: typeof Package }[] = [
  { id: 'insumos', label: 'Cadastro de Insumos', icon: Package },
  { id: 'cardapios', label: 'Cardápios & CMV', icon: ChefHat },
  { id: 'compras', label: 'Lista de Compras', icon: ShoppingBasket },
];

export function OperacionalModule() {
  const { activeCompany, events, hasModuleAccess } = useWorkspace();
  const { showToast } = useToast();

  const isUnlocked = hasModuleAccess('operacional');

  const [activeTab, setActiveTab] = useState<OperacionalTabId>('insumos');
  const [ingredients, setIngredients] = useState<IngredientItem[]>([]);
  const [recipes, setRecipes] = useState<RecipeMenu[]>([]);
  const [checkedIds, setCheckedIds] = useState<string[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const loadData = useCallback(async () => {
    if (!isUnlocked || !activeCompany) return;
    setIsLoading(true);
    try {
      const data = await operacionalService.getCompanyOperacionalData(activeCompany.id);
      setIngredients(data.ingredients);
      setRecipes(data.recipes);
      setCheckedIds(data.checkedIngredientIds);
    } finally {
      setIsLoading(false);
    }
  }, [isUnlocked, activeCompany?.id]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const averageCmvPerGuest = useMemo(() => {
    if (!recipes.length) return 0;
    const sum = recipes.reduce(
      (acc, r) => acc + calculateRecipeCmv(r, ingredients).cmvPerGuest,
      0
    );
    return Math.round((sum / recipes.length) * 100) / 100;
  }, [recipes, ingredients]);

  if (!isUnlocked) {
    return <ModulePaywall module={MODULE_DEF} />;
  }

  if (!activeCompany) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center">
        <p className="text-sm text-slate-600">
          Selecione ou cadastre uma empresa ativa para utilizar o Módulo Operacional.
        </p>
      </div>
    );
  }

  const companyName = getCompanyDisplayName(activeCompany);

  const handleSaveIngredient = async (input: {
    id?: string;
    name: string;
    category: IngredientCategory;
    unit: IngredientUnit;
    unitPrice: number;
    supplier?: string;
  }) => {
    const saved = await operacionalService.saveIngredient(activeCompany.id, input);
    setIngredients((prev) => {
      const exists = prev.some((i) => i.id === saved.id);
      return exists ? prev.map((i) => (i.id === saved.id ? saved : i)) : [saved, ...prev];
    });
    showToast(input.id ? 'Insumo atualizado' : 'Insumo cadastrado', {
      description: `${saved.name} · ${formatCurrencyBRL(saved.unitPrice)}/${saved.unit}`,
      variant: 'success',
    });
  };

  const handleDeleteIngredient = async (ingredientId: string) => {
    await operacionalService.deleteIngredient(ingredientId);
    setIngredients((prev) => prev.filter((i) => i.id !== ingredientId));
    setRecipes((prev) =>
      prev.map((r) => ({
        ...r,
        items: r.items.filter((line) => line.ingredientId !== ingredientId),
      }))
    );
    showToast('Insumo removido do catálogo', { variant: 'info' });
  };

  const handleSaveRecipe = async (input: {
    id?: string;
    name: string;
    description: string;
    targetMarginPercent: number;
    items: RecipeIngredientLine[];
  }) => {
    const saved = await operacionalService.saveRecipe(activeCompany.id, input);
    setRecipes((prev) => {
      const exists = prev.some((r) => r.id === saved.id);
      return exists ? prev.map((r) => (r.id === saved.id ? saved : r)) : [saved, ...prev];
    });
    showToast(input.id ? 'Ficha técnica atualizada' : 'Cardápio cadastrado', {
      description: saved.name,
      variant: 'success',
    });
  };

  const handleDeleteRecipe = async (recipeId: string) => {
    await operacionalService.deleteRecipe(recipeId);
    setRecipes((prev) => prev.filter((r) => r.id !== recipeId));
    showToast('Cardápio removido', { variant: 'info' });
  };

  const handleToggleChecked = async (ingredientId: string) => {
    const next = await operacionalService.toggleShoppingChecked(activeCompany.id, ingredientId);
    setCheckedIds(next);
  };

  const handleClearChecked = async () => {
    await operacionalService.clearShoppingChecked(activeCompany.id);
    setCheckedIds([]);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 no-print">
        <div>
          <p className="text-xs text-slate-500">Módulo Operacional · {companyName}</p>
          <h1 className="text-2xl sm:text-3xl font-semibold text-slate-900 tracking-tight mt-1">
            Fichas Técnicas, CMV &amp; Compras
          </h1>
          <p className="text-sm text-slate-600 mt-1 max-w-2xl">
            Controle preços de insumos, calcule o CMV exato por convidado e gere listas consolidadas
            de compras para os eventos da semana.
          </p>
        </div>

        <div className="grid grid-cols-3 gap-3 bg-white border border-slate-200 rounded-xl px-4 py-3 shrink-0">
          <div>
            <p className="text-[11px] text-slate-500">Insumos</p>
            <p className="font-mono tabular-nums text-sm font-semibold text-slate-900">
              {ingredients.length}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-slate-500">Cardápios</p>
            <p className="font-mono tabular-nums text-sm font-semibold text-slate-900">
              {recipes.length}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-slate-500">CMV Médio</p>
            <p className="font-mono tabular-nums text-sm font-semibold text-amber-700">
              {formatCurrencyBRL(averageCmvPerGuest)}
            </p>
          </div>
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="overflow-x-auto pb-1 no-print">
        <div
          role="tablist"
          aria-label="Seções do Módulo Operacional"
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
      ) : activeTab === 'insumos' ? (
        <InsumosTab
          ingredients={ingredients}
          onSaveIngredient={handleSaveIngredient}
          onDeleteIngredient={handleDeleteIngredient}
        />
      ) : activeTab === 'cardapios' ? (
        <CardapiosTab
          recipes={recipes}
          ingredients={ingredients}
          onSaveRecipe={handleSaveRecipe}
          onDeleteRecipe={handleDeleteRecipe}
        />
      ) : (
        <ListaComprasTab
          companyName={companyName}
          events={events}
          recipes={recipes}
          ingredients={ingredients}
          checkedIngredientIds={checkedIds}
          onToggleChecked={handleToggleChecked}
          onClearChecked={handleClearChecked}
        />
      )}
    </div>
  );
}
