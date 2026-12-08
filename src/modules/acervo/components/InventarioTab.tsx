import React, { useMemo, useState } from 'react';
import { Boxes, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { EmptyState, MaskedInput, Modal } from '../../../components/ui';
import { formatCurrencyBRL, parseCurrencyBRL } from '../../../utils/formatters';
import { ASSET_CATEGORIES } from '../acervoEngine';
import type { AssetCategory, AssetItem } from '../types';

interface InventarioTabProps {
  assets: AssetItem[];
  onSaveAsset: (input: {
    id?: string;
    sku: string;
    name: string;
    category: AssetCategory;
    totalQuantity: number;
    replacementCost: number;
  }) => Promise<void>;
  onDeleteAsset: (assetId: string) => Promise<void>;
}

export function InventarioTab({
  assets,
  onSaveAsset,
  onDeleteAsset,
}: InventarioTabProps) {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | AssetCategory>('ALL');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [sku, setSku] = useState('');
  const [name, setName] = useState('');
  const [category, setCategory] = useState<AssetCategory>('Louças');
  const [totalQuantity, setTotalQuantity] = useState('100');
  const [replacementCostInput, setReplacementCostInput] = useState('R$ 35,00');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return assets.filter((a) => {
      if (categoryFilter !== 'ALL' && a.category !== categoryFilter) return false;
      if (!q) return true;
      return `${a.sku} ${a.name} ${a.category}`.toLowerCase().includes(q);
    });
  }, [assets, search, categoryFilter]);

  const openCreateModal = () => {
    setEditingId(undefined);
    setSku(`ACV-${String(assets.length + 1).padStart(3, '0')}`);
    setName('');
    setCategory('Louças');
    setTotalQuantity('100');
    setReplacementCostInput('R$ 35,00');
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (item: AssetItem) => {
    setEditingId(item.id);
    setSku(item.sku);
    setName(item.name);
    setCategory(item.category);
    setTotalQuantity(String(item.totalQuantity));
    setReplacementCostInput(formatCurrencyBRL(item.replacementCost));
    setFormError(null);
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const qty = Number(totalQuantity);
    const cost = parseCurrencyBRL(replacementCostInput);
    if (!name.trim()) {
      setFormError('Informe a descrição do item de acervo.');
      return;
    }
    if (!Number.isFinite(qty) || qty < 0) {
      setFormError('Informe uma quantidade disponível válida.');
      return;
    }
    if (cost <= 0) {
      setFormError('Informe o valor unitário de reposição.');
      return;
    }

    setSaving(true);
    try {
      await onSaveAsset({
        id: editingId,
        sku: sku.trim() || 'ACV-001',
        name,
        category,
        totalQuantity: qty,
        replacementCost: cost,
      });
      setModalOpen(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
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
              placeholder="Buscar louça, taça, SKU ou mobiliário..."
              aria-label="Buscar itens do acervo"
              className="w-full h-11 pl-10 pr-4 rounded-lg border border-slate-200 bg-white text-sm text-slate-900 placeholder:text-slate-400"
            />
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as 'ALL' | AssetCategory)}
            aria-label="Filtrar por categoria"
            className="h-11 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-700"
          >
            <option value="ALL">Todas as categorias ({assets.length})</option>
            {ASSET_CATEGORIES.map((cat) => (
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
          Novo Item de Acervo
        </button>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<Boxes className="w-6 h-6" aria-hidden="true" />}
          title="Nenhum item no inventário"
          description="Cadastre louças, taças, talheres, rechauds, toalhas e mobiliário com quantidade total e valor de reposição."
          actionLabel="Cadastrar Primeiro Item"
          onAction={openCreateModal}
        />
      ) : (
        <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          {/* Mobile Cards */}
          <div className="md:hidden divide-y divide-slate-100">
            {filtered.map((item) => (
              <div key={item.id} className="p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[11px] font-mono text-slate-400">
                      {item.sku} · {item.category}
                    </p>
                    <p className="text-sm font-semibold text-slate-900 mt-0.5">{item.name}</p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="font-mono tabular-nums text-sm font-semibold text-slate-900">
                      {item.totalQuantity} un
                    </p>
                    <p className="font-mono tabular-nums text-[11px] text-slate-500">
                      Rep.: {formatCurrencyBRL(item.replacementCost)}
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => openEditModal(item)}
                    className="h-9 px-3 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5"
                  >
                    <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                    Editar
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteAsset(item.id)}
                    aria-label={`Excluir ${item.name}`}
                    className="h-9 w-9 rounded-lg border border-slate-200 text-red-600 hover:bg-red-50 inline-flex items-center justify-center"
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* Desktop Table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <th className="py-3.5 px-6">Código SKU</th>
                  <th className="py-3.5 px-4">Item de Patrimônio</th>
                  <th className="py-3.5 px-4">Categoria</th>
                  <th className="py-3.5 px-4 text-right">Estoque Total</th>
                  <th className="py-3.5 px-4 text-right">Valor Reposição (un)</th>
                  <th className="py-3.5 px-6 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filtered.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3.5 px-6 font-mono text-xs text-slate-500">{item.sku}</td>
                    <td className="py-3.5 px-4 font-medium text-slate-900">{item.name}</td>
                    <td className="py-3.5 px-4 text-xs text-slate-600">{item.category}</td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                      {item.totalQuantity} un
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {formatCurrencyBRL(item.replacementCost)}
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
                          onClick={() => onDeleteAsset(item.id)}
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
        title={editingId ? 'Editar Item de Patrimônio' : 'Cadastrar Item no Acervo'}
        description="Defina o estoque físico próprio e o valor unitário de reposição para cálculo de avarias."
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="ast-sku" className="block text-xs font-medium text-slate-700 mb-1.5">
                Código SKU
              </label>
              <input
                id="ast-sku"
                type="text"
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                className="w-full h-10 px-3.5 rounded-lg border border-slate-300 font-mono text-sm text-slate-900"
              />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="ast-cat" className="block text-xs font-medium text-slate-700 mb-1.5">
                Categoria
              </label>
              <select
                id="ast-cat"
                value={category}
                onChange={(e) => setCategory(e.target.value as AssetCategory)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
              >
                {ASSET_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="ast-name" className="block text-xs font-medium text-slate-700 mb-1.5">
              Descrição do Item
            </label>
            <input
              id="ast-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ex: Prato Raso Porcelana Branca 28cm"
              className="w-full h-10 px-3.5 rounded-lg border border-slate-300 text-sm text-slate-900"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="ast-qty" className="block text-xs font-medium text-slate-700 mb-1.5">
                Quantidade Total Disponível
              </label>
              <input
                id="ast-qty"
                type="number"
                min={0}
                value={totalQuantity}
                onChange={(e) => setTotalQuantity(e.target.value)}
                className="w-full h-10 px-3.5 rounded-lg border border-slate-300 font-mono text-sm text-slate-900"
              />
            </div>

            <MaskedInput
              id="ast-cost"
              label="Valor Unitário de Reposição"
              mask="currency"
              value={replacementCostInput}
              onValueChange={setReplacementCostInput}
            />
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
              {saving ? 'Salvando...' : editingId ? 'Salvar Alterações' : 'Cadastrar Item'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
