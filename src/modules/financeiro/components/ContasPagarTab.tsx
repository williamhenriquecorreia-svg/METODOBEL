import React, { useMemo, useState } from 'react';
import { CheckCircle2, Plus, Receipt, Search, Trash2 } from 'lucide-react';
import { EmptyState, MaskedInput, Modal, StatusBadge } from '../../../components/ui';
import type { EventItem } from '../../../types';
import {
  formatCurrencyBRL,
  formatDateBR,
  parseCurrencyBRL,
} from '../../../utils/formatters';
import {
  EVENT_EXPENSE_CATEGORIES,
  EXPENSE_CATEGORY_LABELS,
  FIXED_EXPENSE_CATEGORIES,
} from '../financeCalculations';
import type {
  ExpenseCategory,
  ExpenseStatus,
  ExpenseType,
  FinancialExpense,
} from '../types';

interface ContasPagarTabProps {
  events: EventItem[];
  expenses: FinancialExpense[];
  onCreateExpense: (payload: {
    type: ExpenseType;
    category: ExpenseCategory;
    description: string;
    supplier?: string;
    eventId?: string;
    eventTitle?: string;
    dueDate: string;
    amount: number;
    status: ExpenseStatus;
  }) => Promise<void>;
  onToggleExpenseStatus: (expenseId: string) => Promise<void>;
  onDeleteExpense: (expenseId: string) => Promise<void>;
}

export function ContasPagarTab({
  events,
  expenses,
  onCreateExpense,
  onToggleExpenseStatus,
  onDeleteExpense,
}: ContasPagarTabProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | ExpenseStatus>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | ExpenseCategory>('ALL');
  const [costCenterFilter, setCostCenterFilter] = useState<string>('ALL');

  // New Expense Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [type, setType] = useState<ExpenseType>('FIXA_EMPRESA');
  const [category, setCategory] = useState<ExpenseCategory>('FIXA_ALUGUEL');
  const [eventId, setEventId] = useState('');
  const [description, setDescription] = useState('');
  const [supplier, setSupplier] = useState('');
  const [dueDate, setDueDate] = useState('2026-12-20');
  const [amountInput, setAmountInput] = useState('');
  const [status, setStatus] = useState<ExpenseStatus>('PENDENTE');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const openModal = () => {
    setType('FIXA_EMPRESA');
    setCategory('FIXA_ALUGUEL');
    setEventId('');
    setDescription('');
    setSupplier('');
    setDueDate('2026-12-20');
    setAmountInput('');
    setStatus('PENDENTE');
    setFormError(null);
    setModalOpen(true);
  };

  const handleTypeChange = (nextType: ExpenseType) => {
    setType(nextType);
    if (nextType === 'FIXA_EMPRESA') {
      setCategory('FIXA_ALUGUEL');
      setEventId('');
    } else {
      setCategory('INSUMOS');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const amount = parseCurrencyBRL(amountInput);
    if (description.trim().length < 2) {
      setFormError('Informe a descrição da despesa.');
      return;
    }
    if (amount <= 0) {
      setFormError('Informe um valor maior que zero.');
      return;
    }

    const linkedEvent =
      type === 'VARIAVEL_EVENTO' && eventId
        ? events.find((ev) => ev.id === eventId)
        : undefined;

    setSaving(true);
    try {
      await onCreateExpense({
        type,
        category,
        description: description.trim(),
        supplier: supplier.trim() || undefined,
        eventId: linkedEvent?.id,
        eventTitle: linkedEvent?.title,
        dueDate,
        amount,
        status,
      });
      setModalOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const filteredExpenses = useMemo(() => {
    const q = search.trim().toLowerCase();
    return expenses.filter((exp) => {
      if (statusFilter !== 'ALL' && exp.status !== statusFilter) return false;
      if (categoryFilter !== 'ALL' && exp.category !== categoryFilter) return false;
      if (costCenterFilter === 'FIXA' && exp.type !== 'FIXA_EMPRESA') return false;
      if (
        costCenterFilter !== 'ALL' &&
        costCenterFilter !== 'FIXA' &&
        exp.eventId !== costCenterFilter
      ) {
        return false;
      }
      if (!q) return true;
      return `${exp.description} ${exp.supplier || ''} ${exp.eventTitle || ''} ${EXPENSE_CATEGORY_LABELS[exp.category]}`
        .toLowerCase()
        .includes(q);
    });
  }, [expenses, statusFilter, categoryFilter, costCenterFilter, search]);

  const summary = useMemo(() => {
    const totalPending = filteredExpenses
      .filter((e) => e.status === 'PENDENTE')
      .reduce((s, e) => s + e.amount, 0);
    const totalPaid = filteredExpenses
      .filter((e) => e.status === 'PAGO')
      .reduce((s, e) => s + e.amount, 0);
    return { totalPending, totalPaid };
  }, [filteredExpenses]);

  const availableCategories =
    type === 'FIXA_EMPRESA' ? FIXED_EXPENSE_CATEGORIES : EVENT_EXPENSE_CATEGORIES;

  return (
    <div className="space-y-6">
      {/* Summary & Action Row */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="grid grid-cols-2 gap-3 sm:w-auto">
          <div className="bg-white border border-slate-200 rounded-xl px-4 py-3">
            <p className="text-[11px] text-slate-500">Em Aberto (Filtro)</p>
            <p className="font-mono tabular-nums text-base font-semibold text-amber-700 mt-0.5">
              {formatCurrencyBRL(summary.totalPending)}
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl px-4 py-3">
            <p className="text-[11px] text-slate-500">Pago (Filtro)</p>
            <p className="font-mono tabular-nums text-base font-semibold text-slate-900 mt-0.5">
              {formatCurrencyBRL(summary.totalPaid)}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={openModal}
          className="h-10 px-4 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 self-start lg:self-auto transition-colors whitespace-nowrap"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          Nova Despesa
        </button>
      </div>

      {/* Filters */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        <div className="relative">
          <Search
            className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar despesa ou fornecedor..."
            aria-label="Buscar despesas"
            className="w-full h-10 pl-10 pr-3 rounded-lg border border-slate-200 bg-white text-xs sm:text-sm text-slate-900 placeholder:text-slate-400"
          />
        </div>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'ALL' | ExpenseStatus)}
          aria-label="Filtrar despesas por status"
          className="h-10 px-3 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700"
        >
          <option value="ALL">Todos os status</option>
          <option value="PENDENTE">A Pagar (Pendente)</option>
          <option value="PAGO">Pago</option>
        </select>

        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value as 'ALL' | ExpenseCategory)}
          aria-label="Filtrar despesas por categoria"
          className="h-10 px-3 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700"
        >
          <option value="ALL">Todas as categorias</option>
          {(Object.keys(EXPENSE_CATEGORY_LABELS) as ExpenseCategory[]).map((cat) => (
            <option key={cat} value={cat}>
              {EXPENSE_CATEGORY_LABELS[cat]}
            </option>
          ))}
        </select>

        <select
          value={costCenterFilter}
          onChange={(e) => setCostCenterFilter(e.target.value)}
          aria-label="Filtrar despesas por centro de custo"
          className="h-10 px-3 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700"
        >
          <option value="ALL">Todos os centros de custo</option>
          <option value="FIXA">Operação · Despesas Fixas</option>
          {events.map((ev) => (
            <option key={ev.id} value={ev.id}>
              Evento · {ev.title}
            </option>
          ))}
        </select>
      </div>

      {/* Expenses Table */}
      {filteredExpenses.length === 0 ? (
        <EmptyState
          icon={<Receipt className="w-6 h-6" aria-hidden="true" />}
          title="Nenhuma despesa encontrada para os filtros atuais"
          description="Registre despesas fixas da operação (aluguel, energia, contador) ou variáveis de eventos para controlar o fluxo de caixa."
          actionLabel="Lançar Nova Despesa"
          onAction={openModal}
        />
      ) : (
        <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <th className="py-3.5 px-5">Despesa & Fornecedor</th>
                  <th className="py-3.5 px-4">Categoria</th>
                  <th className="py-3.5 px-4">Centro de Custo</th>
                  <th className="py-3.5 px-4">Vencimento</th>
                  <th className="py-3.5 px-4 text-right">Valor</th>
                  <th className="py-3.5 px-4">Status</th>
                  <th className="py-3.5 px-5 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredExpenses.map((exp) => (
                  <tr key={exp.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-4 px-5">
                      <p className="font-semibold text-slate-900">{exp.description}</p>
                      {exp.supplier && (
                        <p className="text-xs text-slate-500 mt-0.5">{exp.supplier}</p>
                      )}
                    </td>
                    <td className="py-4 px-4 text-xs text-slate-700 whitespace-nowrap">
                      {EXPENSE_CATEGORY_LABELS[exp.category]}
                    </td>
                    <td className="py-4 px-4 text-xs text-slate-600 max-w-[200px] truncate">
                      {exp.eventTitle
                        ? `Evento · ${exp.eventTitle}`
                        : exp.type === 'FIXA_EMPRESA'
                          ? 'Fixa da Operação'
                          : 'Variável Geral'}
                    </td>
                    <td className="py-4 px-4 font-mono tabular-nums text-xs text-slate-700 whitespace-nowrap">
                      {formatDateBR(exp.dueDate)}
                    </td>
                    <td className="py-4 px-4 text-right font-mono tabular-nums text-sm font-semibold text-slate-900 whitespace-nowrap">
                      {formatCurrencyBRL(exp.amount)}
                    </td>
                    <td className="py-4 px-4 whitespace-nowrap">
                      <StatusBadge
                        label={exp.status === 'PAGO' ? 'Pago' : 'A pagar'}
                        tone={exp.status === 'PAGO' ? 'success' : 'warning'}
                      />
                    </td>
                    <td className="py-4 px-5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onToggleExpenseStatus(exp.id)}
                          aria-label={
                            exp.status === 'PAGO'
                              ? `Reabrir despesa ${exp.description}`
                              : `Marcar como paga ${exp.description}`
                          }
                          className={`h-[34px] px-2.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1 transition-colors ${
                            exp.status === 'PAGO'
                              ? 'border-slate-200 text-slate-600 hover:bg-slate-100'
                              : 'border-emerald-200 text-emerald-700 hover:bg-emerald-600 hover:text-white'
                          }`}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                          {exp.status === 'PAGO' ? 'Reabrir' : 'Pagar'}
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteExpense(exp.id)}
                          aria-label={`Excluir despesa ${exp.description}`}
                          className="min-h-[34px] min-w-[34px] rounded-lg border border-slate-200 hover:border-red-200 hover:bg-red-50 text-slate-500 hover:text-red-600 flex items-center justify-center transition-colors"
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

      {/* Modal: Nova Despesa */}
      <Modal
        open={modalOpen}
        title="Lançar Conta a Pagar / Despesa"
        description="Classifique entre despesa fixa da estrutura ou custo variável vinculado a um evento."
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-xl">
            <button
              type="button"
              onClick={() => handleTypeChange('FIXA_EMPRESA')}
              className={`h-9 rounded-lg text-xs font-semibold transition-colors ${
                type === 'FIXA_EMPRESA'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Despesa Fixa (Operação)
            </button>
            <button
              type="button"
              onClick={() => handleTypeChange('VARIAVEL_EVENTO')}
              className={`h-9 rounded-lg text-xs font-semibold transition-colors ${
                type === 'VARIAVEL_EVENTO'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Variável / Evento
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="exp-category"
                className="block text-sm font-medium text-slate-700 mb-1.5"
              >
                Categoria
              </label>
              <select
                id="exp-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as ExpenseCategory)}
                className="w-full h-11 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
              >
                {availableCategories.map((cat) => (
                  <option key={cat} value={cat}>
                    {EXPENSE_CATEGORY_LABELS[cat]}
                  </option>
                ))}
              </select>
            </div>

            <MaskedInput
              id="exp-amount"
              label="Valor (R$)"
              mask="currency"
              value={amountInput}
              onValueChange={setAmountInput}
              placeholder="R$ 0,00"
            />
          </div>

          {type === 'VARIAVEL_EVENTO' && (
            <div>
              <label
                htmlFor="exp-event"
                className="block text-sm font-medium text-slate-700 mb-1.5"
              >
                Vincular a um Evento (opcional)
              </label>
              <select
                id="exp-event"
                value={eventId}
                onChange={(e) => setEventId(e.target.value)}
                className="w-full h-11 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
              >
                <option value="">Sem vínculo específico (Variável Geral)</option>
                {events.map((ev) => (
                  <option key={ev.id} value={ev.id}>
                    {ev.title} ({formatDateBR(ev.date)})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label
              htmlFor="exp-description"
              className="block text-sm font-medium text-slate-700 mb-1.5"
            >
              Descrição
            </label>
            <input
              id="exp-description"
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Ex: Energia elétrica da cozinha central"
              className="w-full h-11 px-3.5 rounded-lg border border-slate-300 text-sm text-slate-900"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label
                htmlFor="exp-supplier"
                className="block text-sm font-medium text-slate-700 mb-1.5"
              >
                Fornecedor
              </label>
              <input
                id="exp-supplier"
                type="text"
                value={supplier}
                onChange={(e) => setSupplier(e.target.value)}
                placeholder="Ex: Enel SP"
                className="w-full h-11 px-3.5 rounded-lg border border-slate-300 text-sm text-slate-900"
              />
            </div>
            <div>
              <label
                htmlFor="exp-due"
                className="block text-sm font-medium text-slate-700 mb-1.5"
              >
                Vencimento
              </label>
              <input
                id="exp-due"
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full h-11 px-3 rounded-lg border border-slate-300 font-mono text-sm text-slate-900"
              />
            </div>
            <div>
              <label
                htmlFor="exp-status"
                className="block text-sm font-medium text-slate-700 mb-1.5"
              >
                Status
              </label>
              <select
                id="exp-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as ExpenseStatus)}
                className="w-full h-11 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
              >
                <option value="PENDENTE">A Pagar</option>
                <option value="PAGO">Pago</option>
              </select>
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
              className="h-10 px-4 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 text-sm font-medium"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="h-10 px-5 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white text-sm font-semibold"
            >
              {saving ? 'Salvando...' : 'Registrar Despesa'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
