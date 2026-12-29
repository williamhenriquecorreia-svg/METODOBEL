import { AlertTriangle, ArrowLeftRight, FlaskConical } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useWorkspace } from '../../contexts/WorkspaceContext';
import { canManageTestData } from '../../services/testDataService';
import type { DataOriginFilter } from '../../types';
import { getCompanyDisplayName } from '../../utils/formatters';

export function TestDataBadge({
  isTestData,
  testKind,
  compact = false,
}: {
  isTestData?: boolean;
  testKind?: 'PF' | 'PJ';
  compact?: boolean;
}) {
  if (!isTestData) return null;
  const label = testKind === 'PJ' ? 'TESTE PJ' : testKind === 'PF' ? 'TESTE PF' : 'DADO TESTE';
  return (
    <span
      title="Registro fictício gerado para validação de telas (is_test_data = 1)"
      className={`inline-flex items-center gap-1 rounded border font-mono font-semibold uppercase tracking-wide whitespace-nowrap ${
        compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[11px]'
      } ${
        testKind === 'PJ'
          ? 'bg-indigo-50 border-indigo-300 text-indigo-800'
          : 'bg-amber-50 border-amber-300 text-amber-900'
      }`}
    >
      <FlaskConical className={compact ? 'w-2.5 h-2.5 shrink-0' : 'w-3 h-3 shrink-0'} aria-hidden="true" />
      {label}
    </span>
  );
}

export function PersonTypeBadge({ personType }: { personType?: 'PF' | 'PJ' }) {
  if (!personType) return null;
  return (
    <span
      className={`inline-flex items-center px-1.5 py-0.5 rounded border font-mono text-[10px] font-semibold uppercase whitespace-nowrap ${
        personType === 'PJ'
          ? 'bg-slate-100 border-slate-300 text-slate-800'
          : 'bg-emerald-50 border-emerald-200 text-emerald-800'
      }`}
    >
      {personType === 'PJ' ? 'PJ · CNPJ' : 'PF · CPF'}
    </span>
  );
}

export function matchesDataOrigin(
  item: { isTestData?: boolean; testKind?: 'PF' | 'PJ'; type?: 'PF' | 'PJ' },
  filter: DataOriginFilter
): boolean {
  const isTest = Boolean(item.isTestData);
  const kind = item.testKind || item.type;
  if (filter === 'REAL') return !isTest;
  if (filter === 'TEST_PF') return isTest && kind === 'PF';
  if (filter === 'TEST_PJ') return isTest && kind === 'PJ';
  return true;
}

export function DataOriginFilterBar({
  value,
  onChange,
  counts,
  ariaLabel = 'Filtrar origem dos registros',
}: {
  value: DataOriginFilter;
  onChange: (next: DataOriginFilter) => void;
  counts?: { real: number; testPf: number; testPj: number; all: number };
  ariaLabel?: string;
}) {
  const { user } = useAuth();
  if (!canManageTestData(user)) return null;

  const options: Array<{ id: DataOriginFilter; label: string }> = [
    { id: 'REAL', label: counts ? `Reais (${counts.real})` : 'Reais' },
    { id: 'TEST_PF', label: counts ? `Teste PF (${counts.testPf})` : 'Teste PF' },
    { id: 'TEST_PJ', label: counts ? `Teste PJ (${counts.testPj})` : 'Teste PJ' },
    { id: 'ALL', label: counts ? `Todos (${counts.all})` : 'Todos' },
  ];

  return (
    <div
      className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl"
      role="tablist"
      aria-label={ariaLabel}
    >
      {options.map((opt) => {
        const active = value === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(opt.id)}
            className={`min-h-[34px] px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
              active ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

export function ActiveTestOperationBanner() {
  const { user } = useAuth();
  const { activeCompany, companies, selectActiveCompany, navigate } = useWorkspace();

  if (!canManageTestData(user) || !activeCompany?.isTestData) {
    return null;
  }

  const realCompany = companies.find((c) => !c.isTestData && c.active);
  const testKind = activeCompany.testKind || activeCompany.type;

  return (
    <div
      role="status"
      className="bg-amber-50 border-b border-amber-300 px-4 lg:px-8 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-950"
    >
      <div className="flex flex-wrap items-center gap-2 min-w-0">
        <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" aria-hidden="true" />
        <TestDataBadge isTestData testKind={testKind} compact />
        <span className="font-semibold">Dados de teste — não são clientes reais.</span>
        <span className="text-amber-900/90 hidden sm:inline truncate">
          Operação ativa: {getCompanyDisplayName(activeCompany)} (nenhum envio externo ou cobrança real).
        </span>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {realCompany && (
          <button
            type="button"
            onClick={() => selectActiveCompany(realCompany.id)}
            className="h-8 px-2.5 rounded-lg border border-amber-400 bg-white hover:bg-amber-100/70 text-amber-950 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
          >
            <ArrowLeftRight className="w-3.5 h-3.5" aria-hidden="true" />
            Voltar para operação real
          </button>
        )}
        <button
          type="button"
          onClick={() => navigate('torre-mentor')}
          className="h-8 px-2.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-amber-400 text-xs font-semibold transition-colors"
        >
          Gerenciar lote
        </button>
      </div>
    </div>
  );
}
