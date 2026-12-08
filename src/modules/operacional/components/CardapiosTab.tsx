import React, { useMemo, useState } from 'react';
import { Calculator, ChefHat, Pencil, Plus, Trash2 } from 'lucide-react';
import { EmptyState, Modal } from '../../../components/ui';
import { formatCurrencyBRL } from '../../../utils/formatters';
import {
  calculateRecipeCmv,
  calculateSuggestedSalePrice,
  formatQuantityWithUnit,
} from '../operacionalEngine';
import type { IngredientItem, RecipeIngredientLine, RecipeMenu } from '../types';

interface CardapiosTabProps {
  recipes: RecipeMenu[];
  ingredients: IngredientItem[];
  onSaveRecipe: (input: {
    id?: string;
    name: string;
    description: string;
    targetMarginPercent: number;
    items: RecipeIngredientLine[];
  }) => Promise<void>;
  onDeleteRecipe: (recipeId: string) => Promise<void>;
}

export function CardapiosTab({
  recipes,
  ingredients,
  onSaveRecipe,
  onDeleteRecipe,
}: CardapiosTabProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [targetMargin, setTargetMargin] = useState(68);
  const [lines, setLines] = useState<RecipeIngredientLine[]>([]);
  const [selectedIngredientId, setSelectedIngredientId] = useState('');
  const [qtyInput, setQtyInput] = useState('0.15');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const ingredientMap = useMemo(
    () => new Map(ingredients.map((i) => [i.id, i])),
    [ingredients]
  );

  const draftPreview = useMemo(() => {
    const cmv = calculateRecipeCmv({ items: lines }, ingredients);
    const pricing = calculateSuggestedSalePrice(cmv.cmvPerGuest, targetMargin);
    return { ...cmv, ...pricing };
  }, [lines, ingredients, targetMargin]);

  const openCreateModal = () => {
    setEditingId(undefined);
    setName('');
    setDescription('');
    setTargetMargin(70);
    setLines([]);
    setSelectedIngredientId(ingredients[0]?.id || '');
    setQtyInput('0.15');
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (recipe: RecipeMenu) => {
    setEditingId(recipe.id);
    setName(recipe.name);
    setDescription(recipe.description);
    setTargetMargin(recipe.targetMarginPercent);
    setLines(recipe.items.map((l) => ({ ...l })));
    setSelectedIngredientId(ingredients[0]?.id || '');
    setQtyInput('0.15');
    setFormError(null);
    setModalOpen(true);
  };

  const handleAddLine = () => {
    if (!selectedIngredientId) return;
    const parsedQty = Number(qtyInput.replace(',', '.'));
    if (!Number.isFinite(parsedQty) || parsedQty <= 0) {
      setFormError('Informe uma quantidade por convidado maior que zero.');
      return;
    }
    setFormError(null);
    setLines((prev) => {
      const existingIdx = prev.findIndex((l) => l.ingredientId === selectedIngredientId);
      if (existingIdx !== -1) {
        return prev.map((l, idx) =>
          idx === existingIdx
            ? { ...l, quantityPerGuest: Math.round((l.quantityPerGuest + parsedQty) * 1000) / 1000 }
            : l
        );
      }
      return [...prev, { ingredientId: selectedIngredientId, quantityPerGuest: parsedQty }];
    });
  };

  const handleUpdateLineQty = (ingredientId: string, rawVal: string) => {
    const parsed = Number(rawVal.replace(',', '.'));
    setLines((prev) =>
      prev.map((l) =>
        l.ingredientId === ingredientId
          ? { ...l, quantityPerGuest: Number.isFinite(parsed) && parsed > 0 ? parsed : 0 }
          : l
      )
    );
  };

  const handleRemoveLine = (ingredientId: string) => {
    setLines((prev) => prev.filter((l) => l.ingredientId !== ingredientId));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setFormError('Informe o nome do cardápio.');
      return;
    }
    const validLines = lines.filter((l) => l.quantityPerGuest > 0);
    if (validLines.length === 0) {
      setFormError('Adicione pelo menos 1 insumo na ficha técnica.');
      return;
    }

    setSaving(true);
    try {
      await onSaveRecipe({
        id: editingId,
        name,
        description,
        targetMarginPercent: targetMargin,
        items: validLines,
      });
      setModalOpen(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Fichas Técnicas & Engenharia de Cardápio
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Defina a quantidade de cada insumo por convidado e obtenha o CMV exato + preço sugerido.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="h-11 px-4 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          Novo Cardápio / Ficha
        </button>
      </div>

      {recipes.length === 0 ? (
        <EmptyState
          icon={<ChefHat className="w-6 h-6" aria-hidden="true" />}
          title="Nenhum cardápio cadastrado"
          description="Monte sua primeira ficha técnica vinculando insumos por convidado para calcular seu CMV automático."
          actionLabel="Criar Ficha Técnica"
          onAction={openCreateModal}
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {recipes.map((recipe) => {
            const cmv = calculateRecipeCmv(recipe, ingredients);
            const pricing = calculateSuggestedSalePrice(cmv.cmvPerGuest, recipe.targetMarginPercent);

            return (
              <article
                key={recipe.id}
                className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 flex flex-col justify-between gap-5"
              >
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="text-base font-semibold text-slate-900 leading-snug">
                        {recipe.name}
                      </h3>
                      <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                        {recipe.description || 'Ficha técnica padronizada por convidado.'}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEditModal(recipe)}
                        aria-label={`Editar ${recipe.name}`}
                        className="h-9 w-9 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 inline-flex items-center justify-center"
                      >
                        <Pencil className="w-4 h-4" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteRecipe(recipe.id)}
                        aria-label={`Excluir ${recipe.name}`}
                        className="h-9 w-9 rounded-lg border border-slate-200 hover:bg-red-50 text-red-600 inline-flex items-center justify-center"
                      >
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  {/* CMV & Pricing KPI strip */}
                  <div className="grid grid-cols-3 gap-2.5 bg-slate-50 rounded-xl p-3.5">
                    <div>
                      <p className="text-[11px] text-slate-500">CMV / Convidado</p>
                      <p className="font-mono tabular-nums text-sm sm:text-base font-semibold text-slate-900 mt-0.5">
                        {formatCurrencyBRL(cmv.cmvPerGuest)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-slate-500">
                        Margem ({recipe.targetMarginPercent}%)
                      </p>
                      <p className="font-mono tabular-nums text-sm sm:text-base font-semibold text-emerald-700 mt-0.5">
                        +{formatCurrencyBRL(pricing.grossContributionPerGuest)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-slate-500">Preço Sugerido</p>
                      <p className="font-mono tabular-nums text-sm sm:text-base font-semibold text-amber-700 mt-0.5">
                        {formatCurrencyBRL(pricing.suggestedPricePerGuest)}
                      </p>
                    </div>
                  </div>

                  {/* Ingredients table */}
                  <div className="divide-y divide-slate-100 text-xs">
                    {cmv.lineCosts.map((line) => (
                      <div
                        key={line.ingredientId}
                        className="py-2 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="font-medium text-slate-800 truncate">
                            {line.ingredientName}
                          </p>
                          <p className="text-[11px] text-slate-400 font-mono tabular-nums">
                            {formatQuantityWithUnit(line.quantityPerGuest, line.unit)} / conv. ·{' '}
                            {formatCurrencyBRL(line.unitPrice)}/{line.unit}
                          </p>
                        </div>
                        <span className="font-mono tabular-nums font-semibold text-slate-700 whitespace-nowrap">
                          {formatCurrencyBRL(line.costPerGuest)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
                  <span>{recipe.items.length} insumos na composição</span>
                  <span className="font-mono tabular-nums">
                    CMV representa {pricing.cmvPercentOfSale}% do preço sugerido
                  </span>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Recipe Builder Modal */}
      <Modal
        open={modalOpen}
        title={editingId ? 'Editar Ficha Técnica' : 'Nova Ficha Técnica de Cardápio'}
        description="Adicione os insumos por convidado e ajuste a margem bruta desejada."
        maxWidthClass="max-w-2xl"
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleSubmit} className="space-y-5" noValidate>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label htmlFor="rec-name" className="block text-xs font-medium text-slate-700 mb-1.5">
                Nome do Cardápio / Pacote
              </label>
              <input
                id="rec-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex: Cardápio Ouro Jantar Completo"
                className="w-full h-10 px-3.5 rounded-lg border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
              />
            </div>

            <div>
              <label
                htmlFor="rec-margin"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                Margem Desejada (%)
              </label>
              <input
                id="rec-margin"
                type="number"
                min={10}
                max={90}
                value={targetMargin}
                onChange={(e) => setTargetMargin(Number(e.target.value) || 65)}
                className="w-full h-10 px-3.5 rounded-lg border border-slate-300 font-mono text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
              />
            </div>
          </div>

          <div>
            <label htmlFor="rec-desc" className="block text-xs font-medium text-slate-700 mb-1.5">
              Descrição do Serviço
            </label>
            <input
              id="rec-desc"
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Entradas, pratos principais, sobremesas e bebidas inclusas..."
              className="w-full h-10 px-3.5 rounded-lg border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
            />
          </div>

          {/* Add ingredient row */}
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
            <p className="text-xs font-semibold text-slate-800">Adicionar Insumo por Convidado</p>
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
              <div className="sm:col-span-7">
                <select
                  value={selectedIngredientId}
                  onChange={(e) => setSelectedIngredientId(e.target.value)}
                  aria-label="Selecionar insumo"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-xs sm:text-sm text-slate-900"
                >
                  {ingredients.map((ing) => (
                    <option key={ing.id} value={ing.id}>
                      {ing.name} ({formatCurrencyBRL(ing.unitPrice)}/{ing.unit})
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-3">
                <input
                  type="number"
                  step="0.01"
                  min="0.001"
                  value={qtyInput}
                  onChange={(e) => setQtyInput(e.target.value)}
                  aria-label="Quantidade por convidado"
                  placeholder="Qtd/conv."
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white font-mono text-sm text-slate-900"
                />
              </div>
              <div className="sm:col-span-2">
                <button
                  type="button"
                  onClick={handleAddLine}
                  className="w-full h-10 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-semibold"
                >
                  Incluir
                </button>
              </div>
            </div>

            {lines.length > 0 && (
              <div className="divide-y divide-slate-200/80 pt-2">
                {lines.map((line) => {
                  const ing = ingredientMap.get(line.ingredientId);
                  if (!ing) return null;
                  return (
                    <div
                      key={line.ingredientId}
                      className="py-2 flex items-center justify-between gap-3 text-xs"
                    >
                      <span className="font-medium text-slate-800 flex-1 min-w-0 truncate">
                        {ing.name} ({ing.unit})
                      </span>
                      <input
                        type="number"
                        step="0.01"
                        min="0.001"
                        value={line.quantityPerGuest}
                        onChange={(e) => handleUpdateLineQty(line.ingredientId, e.target.value)}
                        aria-label={`Quantidade de ${ing.name} por convidado`}
                        className="w-20 h-8 px-2 rounded border border-slate-300 bg-white font-mono text-right text-slate-900"
                      />
                      <span className="font-mono tabular-nums text-slate-600 w-20 text-right">
                        {formatCurrencyBRL(line.quantityPerGuest * ing.unitPrice)}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRemoveLine(line.ingredientId)}
                        aria-label={`Remover ${ing.name}`}
                        className="h-8 w-8 rounded text-red-600 hover:bg-red-50 inline-flex items-center justify-center"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Live CMV + Suggested Price summary */}
          <div className="bg-zinc-950 text-white rounded-xl p-4 grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="flex items-center gap-2.5">
              <Calculator className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
              <div>
                <p className="text-[11px] text-zinc-400">CMV / Convidado</p>
                <p className="font-mono tabular-nums text-base font-semibold">
                  {formatCurrencyBRL(draftPreview.cmvPerGuest)}
                </p>
              </div>
            </div>
            <div>
              <p className="text-[11px] text-zinc-400">CMV % sobre Venda</p>
              <p className="font-mono tabular-nums text-base font-semibold text-zinc-200">
                {draftPreview.cmvPercentOfSale}%
              </p>
            </div>
            <div>
              <p className="text-[11px] text-amber-400">Preço de Venda Sugerido</p>
              <p className="font-mono tabular-nums text-lg font-semibold text-amber-400">
                {formatCurrencyBRL(draftPreview.suggestedPricePerGuest)}
              </p>
            </div>
          </div>

          {formError && (
            <p className="text-xs text-red-600" role="alert">
              {formError}
            </p>
          )}

          <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="h-10 px-4 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="h-10 px-5 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white text-xs font-semibold"
            >
              {saving ? 'Salvando...' : 'Salvar Ficha Técnica'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
