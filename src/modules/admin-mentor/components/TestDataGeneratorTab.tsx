import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Database,
  ExternalLink,
  FlaskConical,
  KeyRound,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UserRound,
} from 'lucide-react';
import { Modal } from '../../../components/common/Modal';
import { TestDataBadge } from '../../../components/common/TestDataControls';
import { useAuth } from '../../../contexts/AuthContext';
import { useToast } from '../../../contexts/ToastContext';
import { useWorkspace } from '../../../contexts/WorkspaceContext';
import {
  canManageTestData,
  TEST_DATA_DELETE_PHRASE,
  testDataService,
} from '../../../services/testDataService';
import type { TestDataDeletionResult, TestDataStatusSummary } from '../../../types';
import { formatCurrencyBRL } from '../../../utils/formatters';

function formatTimestamp(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

export function TestDataGeneratorTab({
  onDataChanged,
}: {
  onDataChanged?: () => Promise<void> | void;
}) {
  const { user } = useAuth();
  const { showToast } = useToast();
  const { refreshWorkspace, selectActiveCompany, navigate } = useWorkspace();

  const allowed = canManageTestData(user);

  const [status, setStatus] = useState<TestDataStatusSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyMode, setBusyMode] = useState<'generate' | 'recreate' | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Strict deletion modal state
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [confirmPhrase, setConfirmPhrase] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [lastDeletionSummary, setLastDeletionSummary] = useState<TestDataDeletionResult | null>(null);

  const loadStatus = useCallback(async () => {
    if (!user || !allowed) return;
    setLoading(true);
    setError(null);
    try {
      const res = await testDataService.getStatus({ includeData: false });
      setStatus(res.status);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível consultar o lote de teste.');
    } finally {
      setLoading(false);
    }
  }, [user, allowed]);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  if (!allowed || !user) {
    return null;
  }

  const handleGenerate = async (mode: 'generate' | 'recreate') => {
    setBusyMode(mode);
    setError(null);
    setLastDeletionSummary(null);
    try {
      const res = await testDataService.generate(mode, user.id);
      setStatus(res.status);
      await refreshWorkspace();
      await onDataChanged?.();

      if (res.alreadyExists) {
        showToast('Lote de teste PF/PJ já está ativo', {
          description: res.message || 'Nenhum registro foi duplicado.',
          variant: 'info',
        });
      } else {
        showToast(
          mode === 'recreate'
            ? 'Dados de teste PF/PJ recriados com sucesso'
            : 'Dados de teste PF/PJ gerados com sucesso',
          {
            description: `${res.status.totalMarkedRecords} registros fictícios marcados com is_test_data=1 nas operações TESTE PF e TESTE PJ.`,
            variant: 'success',
          }
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao gerar dados de teste PF/PJ.';
      setError(msg);
      showToast(msg, { variant: 'error' });
    } finally {
      setBusyMode(null);
    }
  };

  const handleOpenOperation = async (companyId: string | null) => {
    if (!companyId) return;
    await refreshWorkspace({ selectCompanyId: companyId });
    await selectActiveCompany(companyId);
    navigate('dashboard');
  };

  const openDeleteModal = () => {
    setConfirmPhrase('');
    setTotpCode('');
    setDeleteError(null);
    setDeleteModalOpen(true);
  };

  const cleanTotp = totpCode.replace(/\s+/g, '');
  const canConfirmDelete =
    confirmPhrase.trim() === TEST_DATA_DELETE_PHRASE && /^\d{6}$/.test(cleanTotp) && !deleting;

  const handleConfirmDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canConfirmDelete) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      const res = await testDataService.deleteAll(confirmPhrase.trim(), cleanTotp, user.id);
      setStatus(res.status);
      setLastDeletionSummary(res);
      setDeleteModalOpen(false);
      await refreshWorkspace();
      await onDataChanged?.();

      showToast('Todos os dados de teste foram removidos', {
        description: `${res.totalRemoved} registros marcados com is_test_data=1 apagados. Nenhum dado real foi alterado.`,
        variant: 'success',
      });
    } catch (err) {
      setDeleteError(
        err instanceof Error ? err.message : 'Não foi possível apagar os dados de teste.'
      );
    } finally {
      setDeleting(false);
    }
  };

  const pf = status?.byOperation.pf;
  const pj = status?.byOperation.pj;
  const pfKpis = status?.kpis.pf;
  const pjKpis = status?.kpis.pj;

  return (
    <div className="space-y-6">
      {/* Intro & Safety Rules */}
      <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div className="space-y-1.5 max-w-3xl">
            <div className="flex flex-wrap items-center gap-2">
              <FlaskConical className="w-5 h-5 text-amber-600 shrink-0" aria-hidden="true" />
              <h2 className="text-lg font-semibold text-slate-900">
                Gerador de Dados de Teste PF e PJ
              </h2>
              <TestDataBadge isTestData testKind="PF" compact />
              <TestDataBadge isTestData testKind="PJ" compact />
            </div>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              Cria duas operações fictícias separadas (<strong>TESTE PF</strong> com CPF e{' '}
              <strong>TESTE PJ</strong> com CNPJ e Razão Social) com clientes PF/PJ, eventos,
              cobranças internas, despesas/compras, contratos, propostas/CRM, acervo e equipe —
              todas marcadas no servidor com <code className="font-mono text-xs">is_test_data = 1</code>{' '}
              e <code className="font-mono text-xs">test_batch_id</code>.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {!status?.exists ? (
              <button
                type="button"
                disabled={loading || busyMode !== null}
                onClick={() => handleGenerate('generate')}
                className="h-11 px-5 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap"
              >
                {busyMode === 'generate' ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    Gerando lote PF/PJ...
                  </>
                ) : (
                  <>
                    <Database className="w-4 h-4" aria-hidden="true" />
                    Gerar dados de teste PF/PJ
                  </>
                )}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={loading || busyMode !== null}
                  onClick={() => handleGenerate('recreate')}
                  className="h-10 px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-60 text-slate-800 text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap"
                >
                  {busyMode === 'recreate' ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                      Recriando lote...
                    </>
                  ) : (
                    <>
                      <RefreshCw className="w-4 h-4" aria-hidden="true" />
                      Recriar dados de teste
                    </>
                  )}
                </button>
                <button
                  type="button"
                  disabled={loading || busyMode !== null}
                  onClick={openDeleteModal}
                  className="h-10 px-4 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap"
                >
                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                  Apagar todos os dados de teste
                </button>
              </>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2 border-t border-slate-100 text-xs text-slate-600">
          <div className="flex items-start gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              <strong>Isolamento total:</strong> invisível para clientes comuns e contas teste
              (HTTP 403 no servidor). KPIs executivos exibem somente dados reais por padrão.
            </span>
          </div>
          <div className="flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              <strong>Zero envios externos:</strong> nenhum e-mail, WhatsApp, webhook ou cobrança em
              gateway real. E-mails fictícios usam <code className="font-mono">@exemplo.invalid</code>.
            </span>
          </div>
          <div className="flex items-start gap-2">
            <KeyRound className="w-4 h-4 text-slate-700 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              <strong>Exclusão segura:</strong> exige frase exata + código 6 dígitos do Google
              Authenticator e apaga somente <code className="font-mono">is_test_data = 1</code>.
            </span>
          </div>
        </div>
      </section>

      {error && (
        <div
          role="alert"
          className="p-4 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700"
        >
          {error}
        </div>
      )}

      {/* Removal Summary Card */}
      {lastDeletionSummary && (
        <section
          role="status"
          className="p-5 rounded-2xl bg-emerald-50 border border-emerald-200 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-emerald-900 font-semibold text-sm">
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
              Resumo da remoção de dados de teste
            </div>
            <span className="font-mono tabular-nums text-xs font-semibold text-emerald-800">
              {lastDeletionSummary.totalRemoved} registro(s) removido(s)
            </span>
          </div>
          <p className="text-xs text-emerald-900/90">
            Todos os registros marcados com <code className="font-mono">is_test_data = 1</code>{' '}
            foram removidos em ordem de integridade. Nenhum dado real foi alterado ou excluído.
          </p>
          <dl className="grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-9 gap-2 text-xs">
            {[
              { label: 'Operações', value: lastDeletionSummary.removedByTable.companies },
              { label: 'Clientes', value: lastDeletionSummary.removedByTable.clients },
              { label: 'Eventos', value: lastDeletionSummary.removedByTable.events },
              { label: 'Cobranças', value: lastDeletionSummary.removedByTable.charges },
              { label: 'Despesas', value: lastDeletionSummary.removedByTable.expenses },
              { label: 'Contratos', value: lastDeletionSummary.removedByTable.contracts },
              { label: 'Propostas', value: lastDeletionSummary.removedByTable.proposals },
              { label: 'Acervo', value: lastDeletionSummary.removedByTable.inventory_items },
              { label: 'Equipe', value: lastDeletionSummary.removedByTable.freelancers },
            ].map((item) => (
              <div
                key={item.label}
                className="p-2.5 rounded-lg bg-white border border-emerald-200/80"
              >
                <dt className="text-[11px] text-slate-500">{item.label}</dt>
                <dd className="font-mono tabular-nums text-sm font-semibold text-slate-900 mt-0.5">
                  {item.value}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      {/* Batch Status Overview */}
      {loading ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-8 flex items-center justify-center gap-2.5 text-sm text-slate-500">
          <Loader2 className="w-4 h-4 animate-spin text-amber-600" aria-hidden="true" />
          Consultando registros de teste PF/PJ no servidor...
        </div>
      ) : !status?.exists ? (
        <section className="bg-white border border-dashed border-slate-300 rounded-2xl p-8 text-center space-y-3">
          <div className="w-11 h-11 rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center mx-auto">
            <Database className="w-5 h-5" aria-hidden="true" />
          </div>
          <h3 className="text-base font-semibold text-slate-900">
            Nenhum dado de teste PF/PJ ativo no momento
          </h3>
          <p className="text-xs sm:text-sm text-slate-500 max-w-xl mx-auto">
            Clique em <strong>Gerar dados de teste PF/PJ</strong> para criar o lote completo com
            uma operação Pessoa Física (CPF) e uma operação Pessoa Jurídica (CNPJ), validar todas as
            telas e apagar tudo com segurança quando terminar.
          </p>
        </section>
      ) : (
        <div className="space-y-5">
          {/* Batch Metadata Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs text-slate-500">Status do lote</p>
              <p className="text-base font-semibold text-emerald-700 mt-1">
                Ativo · {status.totalMarkedRecords} registros marcados
              </p>
              <p className="text-[11px] font-mono text-slate-400 truncate mt-0.5">
                Lote: {status.batchId}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs text-slate-500">Criado em</p>
              <p className="font-mono tabular-nums text-base font-semibold text-slate-900 mt-1">
                {formatTimestamp(status.createdAt)}
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {status.markedTables.length} tabelas marcadas com is_test_data = 1
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs text-slate-500">Resumo por módulo (PF + PJ)</p>
              <p className="font-mono tabular-nums text-xs text-slate-700 mt-1 leading-relaxed">
                {status.byModule.companies} ops · {status.byModule.clients} clientes ·{' '}
                {status.byModule.events} eventos · {status.byModule.charges} cobranças ·{' '}
                {status.byModule.expenses} despesas · {status.byModule.contracts} contratos ·{' '}
                {status.byModule.proposals} propostas · {status.byModule.inventoryItems} acervo ·{' '}
                {status.byModule.freelancers} equipe
              </p>
            </div>
          </div>

          {/* Two Separated Operation Cards: TESTE PF vs TESTE PJ */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {(
              [
                {
                  kind: 'PF' as const,
                  counts: pf,
                  kpis: pfKpis,
                  icon: UserRound,
                  subtitle: 'Operação autônoma com CPF fictício · Clientes PF e PJ',
                },
                {
                  kind: 'PJ' as const,
                  counts: pj,
                  kpis: pjKpis,
                  icon: Building2,
                  subtitle: 'Operação empresarial com CNPJ + Razão Social · Clientes PF e PJ',
                },
              ]
            ).map(({ kind, counts, kpis, icon: Icon, subtitle }) => (
              <article
                key={kind}
                className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                        kind === 'PJ'
                          ? 'bg-indigo-50 text-indigo-700'
                          : 'bg-amber-50 text-amber-700'
                      }`}
                    >
                      <Icon className="w-5 h-5" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm sm:text-base font-semibold text-slate-900 truncate">
                          {counts?.companyName}
                        </h3>
                        <TestDataBadge isTestData testKind={kind} compact />
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={!counts?.companyId}
                    onClick={() => handleOpenOperation(counts?.companyId || null)}
                    className="h-9 px-3 rounded-lg bg-zinc-900 hover:bg-zinc-800 disabled:opacity-40 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <ExternalLink className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                    Abrir {kind}
                  </button>
                </div>

                <dl className="grid grid-cols-3 sm:grid-cols-4 gap-2 text-xs">
                  {[
                    {
                      label: 'Clientes',
                      value: `${counts?.clients ?? 0}`,
                      sub: `${counts?.clientsPF ?? 0} PF · ${counts?.clientsPJ ?? 0} PJ`,
                    },
                    { label: 'Eventos', value: `${counts?.events ?? 0}` },
                    { label: 'Cobranças', value: `${counts?.charges ?? 0}` },
                    { label: 'Despesas', value: `${counts?.expenses ?? 0}` },
                    { label: 'Contratos', value: `${counts?.contracts ?? 0}` },
                    { label: 'Propostas/CRM', value: `${counts?.proposals ?? 0}` },
                    { label: 'Acervo', value: `${counts?.inventoryItems ?? 0}` },
                    { label: 'Equipe', value: `${counts?.freelancers ?? 0}` },
                  ].map((stat) => (
                    <div
                      key={stat.label}
                      className="p-2.5 rounded-lg bg-slate-50 border border-slate-200/70"
                    >
                      <dt className="text-[11px] text-slate-500">{stat.label}</dt>
                      <dd className="font-mono tabular-nums text-sm font-semibold text-slate-900 mt-0.5">
                        {stat.value}
                      </dd>
                      {stat.sub && (
                        <p className="text-[10px] font-mono text-slate-500 mt-0.5">{stat.sub}</p>
                      )}
                    </div>
                  ))}
                </dl>

                {kpis && (
                  <div className="pt-3 border-t border-slate-100 grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                    <div>
                      <p className="text-[11px] text-slate-400">Eventos ativos</p>
                      <p className="font-mono tabular-nums font-semibold text-slate-900">
                        {formatCurrencyBRL(kpis.estimatedEventsValue)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-slate-400">Recebido (interno)</p>
                      <p className="font-mono tabular-nums font-semibold text-emerald-700">
                        {formatCurrencyBRL(kpis.chargesPaidTotal)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-slate-400">Vencido (interno)</p>
                      <p className="font-mono tabular-nums font-semibold text-red-600">
                        {formatCurrencyBRL(kpis.chargesOverdueTotal)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-slate-400">Despesas</p>
                      <p className="font-mono tabular-nums font-semibold text-slate-800">
                        {formatCurrencyBRL(kpis.expensesTotal)}
                      </p>
                    </div>
                  </div>
                )}
              </article>
            ))}
          </div>
        </div>
      )}

      {/* Strict Deletion Confirmation Modal */}
      <Modal
        open={deleteModalOpen}
        title="Apagar todos os dados de teste PF/PJ"
        description="Remove definitivamente apenas os registros marcados com is_test_data = 1. Nenhum dado real será afetado."
        maxWidthClass="max-w-lg"
        onClose={() => {
          if (!deleting) setDeleteModalOpen(false);
        }}
      >
        <form onSubmit={handleConfirmDelete} className="space-y-4" noValidate>
          <div className="p-4 rounded-xl bg-red-50 border border-red-200 flex items-start gap-3 text-xs text-red-900">
            <AlertTriangle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-1">
              <p className="font-semibold">
                Serão removidos {status?.totalMarkedRecords ?? 0} registro(s) de teste em{' '}
                {status?.markedTables.length ?? 9} tabelas.
              </p>
              <p className="text-red-800/90 leading-relaxed">
                A exclusão usa exclusivamente o filtro <code className="font-mono">is_test_data = 1</code>.
                Operações, clientes, eventos e lançamentos reais permanecem 100% preservados, mesmo
                que tenham nomes parecidos.
              </p>
            </div>
          </div>

          <div>
            <label
              htmlFor="confirm-delete-test-data-phrase"
              className="block text-xs font-medium text-slate-700 mb-1.5"
            >
              Digite exatamente{' '}
              <span className="font-mono font-semibold text-slate-900 select-all">
                {TEST_DATA_DELETE_PHRASE}
              </span>{' '}
              para confirmar:
            </label>
            <input
              id="confirm-delete-test-data-phrase"
              type="text"
              value={confirmPhrase}
              onChange={(e) => {
                setConfirmPhrase(e.target.value);
                if (deleteError) setDeleteError(null);
              }}
              placeholder={TEST_DATA_DELETE_PHRASE}
              autoComplete="off"
              className="w-full h-10 px-3.5 rounded-lg border border-slate-300 text-sm font-mono text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-red-500"
            />
          </div>

          <div>
            <label
              htmlFor="confirm-delete-test-data-totp"
              className="flex items-center gap-1.5 text-xs font-medium text-slate-700 mb-1.5"
            >
              <KeyRound className="w-3.5 h-3.5 text-amber-600" aria-hidden="true" />
              Código atual de 6 dígitos do Google Authenticator (obrigatório mesmo em dispositivo
              confiável)
            </label>
            <input
              id="confirm-delete-test-data-totp"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={totpCode}
              onChange={(e) => {
                setTotpCode(e.target.value.replace(/\D+/g, '').slice(0, 6));
                if (deleteError) setDeleteError(null);
              }}
              placeholder="000000"
              className="w-full h-11 px-3.5 rounded-lg border border-slate-300 font-mono tabular-nums tracking-[0.25em] text-base text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-red-500"
            />
          </div>

          {deleteError && (
            <div
              role="alert"
              className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700"
            >
              {deleteError}
            </div>
          )}

          <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2.5">
            <button
              type="button"
              disabled={deleting}
              onClick={() => setDeleteModalOpen(false)}
              className="h-10 px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-sm font-medium"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={!canConfirmDelete}
              className="h-10 px-5 rounded-lg bg-red-600 hover:bg-red-700 disabled:bg-slate-200 disabled:text-slate-400 text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors"
            >
              {deleting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  Apagando...
                </>
              ) : (
                <>
                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                  Confirmar exclusão
                </>
              )}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
