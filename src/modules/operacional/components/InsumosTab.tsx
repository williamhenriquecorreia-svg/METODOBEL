import React, { useMemo, useState } from 'react';
import { Package, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { EmptyState, MaskedInput, Modal } from '../../../components/ui';
import { formatCurrencyBRL, parseCurrencyBRL } from '../../../utils/formatters';
import { INGREDIENT_CATEGORIES, INGREDIENT_UNITS } from '../operacionalEngine';
import type { IngredientCategory, IngredientItem, IngredientUnit } from '../types';

interface InsumosTabProps {
  ingredients: IngredientItem[];
  onSaveIngredient: (input: {
    id?: string;
    name: string;
    category: IngredientCategory;
    unit: IngredientUnit;
    unitPrice: number;
    supplier?: string;
  }) => Promise<void>;
  onDeleteIngredient: (ingredientId: string) => Promise<void>;
}

export function InsumosTab({
  ingredients,
  onSaveIngredient,
  onDeleteIngredient,
}: InsumosTabProps) {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | IngredientCategory>('ALL');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [name, setName] = useState('');
  const [category, setCategory] = useState<IngredientCategory>('Carnes');
  const [unit, setUnit] = useState<IngredientUnit>('kg');
  const [priceInput, setPriceInput] = useState('R$ 45,00');
  const [supplier, setSupplier] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const filteredIngredients = useMemo(() => {
    const q = search.trim().toLowerCase();
    return ingredients.filter((item) => {
      if (categoryFilter !== 'ALL' && item.category !== categoryFilter) return false;
      if (!q) return true;
      return `${item.name} ${item.category} ${item.supplier || ''}`.toLowerCase().includes(q);
    });
  }, [ingredients, search, categoryFilter]);

  const openCreateModal = () => {
    setEditingId(undefined);
    setName('');
    setCategory('Carnes');
    setUnit('kg');
    setPriceInput('R$ 0,00');
    setSupplier('');
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (item: IngredientItem) => {
    setEditingId(item.id);
    setName(item.name);
    setCategory(item.category);
    setUnit(item.unit);
    setPriceInput(formatCurrencyBRL(item.unitPrice));
    setSupplier(item.supplier || '');
    setFormError(null);
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const numericPrice = parseCurrencyBRL(priceInput);
    if (!name.trim()) {
      setFormError('Informe o nome do insumo.');
      return;
    }
    if (numericPrice <= 0) {
      setFormError('Informe um preço unitário válido maior que zero.');
      return;
    }

    setSaving(true);
    try {
      await onSaveIngredient({
        id: editingId,
        name,
        category,
        unit,
        unitPrice: numericPrice,
        supplier,
      });
      setModalOpen(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Filter & CTA bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 flex-1">
          <div className="relative flex-1 max-w-sm">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar insumo ou fornecedor..."
              aria-label="Buscar insumos"
              className="w-full h-11 pl-10 pr-4 rounded-lg border border-slate-200 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
            />
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as 'ALL' | IngredientCategory)}
            aria-label="Filtrar por categoria de insumo"
            className="h-11 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
          >
            <option value="ALL">Todas as categorias ({ingredients.length})</option>
            {INGREDIENT_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="h-11 px-4 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          Novo Insumo
        </button>
      </div>

      {filteredIngredients.length === 0 ? (
        <EmptyState
          icon={<Package className="w-6 h-6" aria-hidden="true" />}
          title="Nenhum insumo encontrado"
          description="Cadastre ingredientes, bebidas e descartáveis com preço unitário para calcular o CMV dos seus cardápios."
          actionLabel="Cadastrar Primeiro Insumo"
          onAction={openCreateModal}
        />
      ) : (
        <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          {/* Mobile Cards (<768px) */}
          <div className="md:hidden divide-y divide-slate-100">
            {filteredIngredients.map((item) => (
              <div key={item.id} className="p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900">{item.name}</p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {item.category} · Unidade: <span className="font-mono">{item.unit}</span>
                      {item.supplier ? ` · ${item.supplier}` : ''}
                    </p>
                  </div>
                  <p className="font-mono tabular-nums text-sm font-semibold text-slate-900 whitespace-nowrap">
                    {formatCurrencyBRL(item.unitPrice)}
                    <span className="text-[11px] font-normal text-slate-500">/{item.unit}</span>
                  </p>
                </div>

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => openEditModal(item)}
                    className="min-h-[40px] px-3 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5"
                  >
                    <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                    Editar
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteIngredient(item.id)}
                    aria-label={`Remover ${item.name}`}
                    className="min-h-[40px] min-w-[40px] px-2.5 rounded-lg border border-slate-200 text-red-600 hover:bg-red-50 inline-flex items-center justify-center"
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* Desktop Table (>=768px) */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <th className="py-3.5 px-6">Insumo</th>
                  <th className="py-3.5 px-4">Categoria</th>
                  <th className="py-3.5 px-4">Fornecedor</th>
                  <th className="py-3.5 px-4 text-center">Unidade</th>
                  <th className="py-3.5 px-4 text-right">Preço Atual</th>
                  <th className="py-3.5 px-6 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredIngredients.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3.5 px-6 font-medium text-slate-900">{item.name}</td>
                    <td className="py-3.5 px-4 text-xs text-slate-600">{item.category}</td>
                    <td className="py-3.5 px-4 text-xs text-slate-500">
                      {item.supplier || '—'}
                    </td>
                    <td className="py-3.5 px-4 text-center font-mono text-xs text-slate-700">
                      {item.unit}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                      {formatCurrencyBRL(item.unitPrice)}
                    </td>
                    <td className="py-3.5 px-6 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditModal(item)}
                          className="h-8 px-2.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-xs font-medium text-slate-700 inline-flex items-center gap-1"
                        >
                          <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                          Editar
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteIngredient(item.id)}
                          aria-label={`Excluir ${item.name}`}
                          className="h-8 w-8 rounded-lg border border-slate-200 hover:bg-red-50 text-red-600 inline-flex items-center justify-center"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <Modal
        open={modalOpen}
        title={editingId ? 'Editar Insumo' : 'Cadastrar Novo Insumo'}
        description="O preço atualizado recalcula automaticamente o CMV por convidado de todas as fichas técnicas."
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <div>
            <label htmlFor="ing-name" className="block text-xs font-medium text-slate-700 mb-1.5">
              Nome do Insumo
            </label>
            <input
              id="ing-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ex: Filé Mignon Limpo, Espumante Brut..."
              className="w-full h-10 px-3.5 rounded-lg border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="ing-cat" className="block text-xs font-medium text-slate-700 mb-1.5">
                Categoria
              </label>
              <select
                id="ing-cat"
                value={category}
                onChange={(e) => setCategory(e.target.value as IngredientCategory)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
              >
                {INGREDIENT_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="ing-unit" className="block text-xs font-medium text-slate-700 mb-1.5">
                Unidade de Compra
              </label>
              <select
                id="ing-unit"
                value={unit}
                onChange={(e) => setUnit(e.target.value as IngredientUnit)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
              >
                {INGREDIENT_UNITS.map((u) => (
                  <option key={u.value} value={u.value}>
                    {u.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <MaskedInput
              id="ing-price"
              label={`Preço Unitário (R$ por ${unit})`}
              mask="currency"
              value={priceInput}
              onValueChange={setPriceInput}
              placeholder="R$ 0,00"
            />

            <div>
              <label
                htmlFor="ing-supplier"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                Fornecedor Principal (opcional)
              </label>
              <input
                id="ing-supplier"
                type="text"
                value={supplier}
                onChange={(e) => setSupplier(e.target.value)}
                placeholder="Ex: Empório Central"
                className="w-full h-10 px-3.5 rounded-lg border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
              />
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
              {saving ? 'Salvando...' : editingId ? 'Salvar Alterações' : 'Cadastrar Insumo'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
