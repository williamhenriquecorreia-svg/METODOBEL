import { AlertTriangle, Building2, Coins, Eye, FlaskConical, Percent, TrendingUp } from 'lucide-react';
import { StatusBadge } from '../../../components/ui';
import type { ClientAccount } from '../../../types';
import { formatCurrencyBRL } from '../../../utils/formatters';

export interface PlatformFinanceSnapshot {
  totalTPV: number;
  paidTPV: number;
  totalSplitRevenue: number;
  overdueAmount: number;
  overdueChargesCount: number;
  totalActiveChargesCount: number;
  averageOverdueRatePercent: number;
  byCompany: Record<
    string,
    {
      tpv: number;
      paidRevenue: number;
      overdueAmount: number;
      expensesTotal: number;
      marginPercent: number;
    }
  >;
}

interface VisaoExecutivaTabProps {
  clients: ClientAccount[];
  financeMetrics: PlatformFinanceSnapshot;
  canToggleTestData?: boolean;
  includeTestData?: boolean;
  onToggleIncludeTestData?: (next: boolean) => void;
  onInspectClient: (client: ClientAccount) => void;
  onToggleSuspension: (clientId: string) => Promise<void>;
}

export function VisaoExecutivaTab({
  clients,
  financeMetrics,
  canToggleTestData = false,
  includeTestData = false,
  onToggleIncludeTestData,
  onInspectClient,
  onToggleSuspension,
}: VisaoExecutivaTabProps) {
  const visibleClients = includeTestData ? clients : clients.filter((c) => !c.isTest);
  const activeCount = visibleClients.filter((c) => c.subscriptionStatus === 'ATIVA').length;
  const totalMRR = visibleClients
    .filter((c) => c.subscriptionStatus !== 'SUSPENSA')
    .reduce((sum, c) => sum + c.mrr, 0);

  const atRiskClients = visibleClients.filter(
    (c) =>
      c.subscriptionStatus === 'ATRASADA' ||
      c.subscriptionStatus === 'SUSPENSA' ||
      c.subscriptionStatus === 'PENDENTE_PRIMEIRO_ACESSO' ||
      c.mentorshipProgress < 40
  );

  return (
    <div className="space-y-6">
      {canToggleTestData && onToggleIncludeTestData && (
        <div className="bg-white border border-slate-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-slate-600">
            <FlaskConical className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />
            <span>
              {includeTestData
                ? 'Indicadores executivos incluindo dados de teste PF/PJ (modo validação).'
                : 'Indicadores executivos exibindo exclusivamente dados reais (dados de teste ocultos por padrão).'}
            </span>
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={includeTestData}
              onChange={(e) => onToggleIncludeTestData(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-amber-600 focus:ring-amber-500"
            />
            Incluir dados de teste
          </label>
        </div>
      )}

      {/* Executive KPI Grid (SaaS + Fintech) */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Buffets Ativos &amp; MRR</span>
            <Building2 className="w-4 h-4 text-amber-600" aria-hidden="true" />
          </div>
          <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900 mt-2">
            {activeCount} / {visibleClients.length}
          </p>
          <p className="text-xs text-emerald-700 font-medium mt-1 font-mono tabular-nums">
            MRR: {formatCurrencyBRL(totalMRR)}/mês
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Volume Transacionado (TPV)</span>
            <TrendingUp className="w-4 h-4 text-emerald-600" aria-hidden="true" />
          </div>
          <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900 mt-2">
            {formatCurrencyBRL(financeMetrics.totalTPV)}
          </p>
          <p className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
            Liquidado: {formatCurrencyBRL(financeMetrics.paidTPV)}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Receita Split Plataforma</span>
            <Coins className="w-4 h-4 text-amber-600" aria-hidden="true" />
          </div>
          <p className="font-mono tabular-nums text-2xl font-semibold text-amber-700 mt-2">
            {formatCurrencyBRL(financeMetrics.totalSplitRevenue)}
          </p>
          <p className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
            Sobre {financeMetrics.totalActiveChargesCount} cobranças ativas
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Inadimplência Média da Base</span>
            <Percent className="w-4 h-4 text-red-600" aria-hidden="true" />
          </div>
          <p
            className={`font-mono tabular-nums text-2xl font-semibold mt-2 ${
              financeMetrics.averageOverdueRatePercent > 15 ? 'text-red-600' : 'text-slate-900'
            }`}
          >
            {financeMetrics.averageOverdueRatePercent}%
          </p>
          <p className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
            {financeMetrics.overdueChargesCount} título(s) vencido(s) ·{' '}
            {formatCurrencyBRL(financeMetrics.overdueAmount)}
          </p>
        </div>
      </section>

      {/* At-Risk Mentees Radar */}
      <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-5 sm:px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" aria-hidden="true" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Alerta de Alunos em Risco &amp; Atenção Prioritária
              </h2>
              <p className="text-xs text-slate-500">
                Contas com atraso financeiro, acesso pendente, suspensão ou baixo avanço na trilha.
              </p>
            </div>
          </div>
          <span className="font-mono tabular-nums text-xs font-semibold text-amber-700 shrink-0">
            {atRiskClients.length} alerta(s)
          </span>
        </div>

        {atRiskClients.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Nenhum aluno em zona de risco no momento. Toda a base está ativa e em dia.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {atRiskClients.map((client) => {
              const reason =
                client.subscriptionStatus === 'SUSPENSA'
                  ? 'Acesso suspenso manualmente'
                  : client.subscriptionStatus === 'ATRASADA'
                    ? 'Fatura em atraso na plataforma'
                    : client.subscriptionStatus === 'PENDENTE_PRIMEIRO_ACESSO'
                      ? 'Ainda não realizou o 1º acesso'
                      : `Avanço baixo na mentoria (${client.mentorshipProgress}%)`;

              return (
                <div
                  key={client.id}
                  className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-semibold text-slate-900">{client.companyName}</p>
                      <StatusBadge
                        label={reason}
                        tone={
                          client.subscriptionStatus === 'SUSPENSA' ||
                          client.subscriptionStatus === 'ATRASADA'
                            ? 'danger'
                            : 'warning'
                        }
                      />
                    </div>
                    <p className="text-xs text-slate-500">
                      {client.ownerName} · {client.cityState} · MRR:{' '}
                      <span className="font-mono tabular-nums">
                        {formatCurrencyBRL(client.mrr)}
                      </span>
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onInspectClient(client)}
                      className="h-9 px-3 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5"
                    >
                      <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                      Inspecionar
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleSuspension(client.id)}
                      className={`h-9 px-3 rounded-lg text-xs font-semibold border transition-colors ${
                        client.subscriptionStatus === 'SUSPENSA'
                          ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                          : 'border-red-200 bg-red-50 text-red-700 hover:bg-red-100'
                      }`}
                    >
                      {client.subscriptionStatus === 'SUSPENSA' ? 'Reativar' : 'Suspender'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
