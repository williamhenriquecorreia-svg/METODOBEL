import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Loader2,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Trash2,
  UserRound,
} from 'lucide-react';
import { EmptyState } from '../../../components/common/EmptyState';
import { Modal } from '../../../components/common/Modal';
import { StatusBadge } from '../../../components/ui';
import { useAuth } from '../../../contexts/AuthContext';
import { useToast } from '../../../contexts/ToastContext';
import { useWorkspace } from '../../../contexts/WorkspaceContext';
import { storageService } from '../../../services/storageService';
import { isAdminRole, isFounderRole, type DeletedCompanyAdminRecord } from '../../../types';

function formatPtBrDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

function computeDaysSinceDeleted(deletedAtIso: string): number {
  const deletedMs = Date.parse(deletedAtIso);
  if (!Number.isFinite(deletedMs)) return 0;
  return Math.max(0, Math.floor((Date.now() - deletedMs) / (24 * 60 * 60 * 1000)));
}

function formatDaysAgoLabel(days: number): string {
  if (days === 0) return 'hoje (0 dias)';
  if (days === 1) return 'há 1 dia';
  return `há ${days} dias`;
}

export function EmpresasExcluidasTab() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const { activeCompany } = useWorkspace();

  const isAdmin = isAdminRole(user?.role, user?.email);
  const isFounder = isFounderRole(user?.role, user?.email);

  const [records, setRecords] = useState<DeletedCompanyAdminRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [purging, setPurging] = useState(false);
  const [restoringTarget, setRestoringTarget] = useState<DeletedCompanyAdminRecord | null>(null);
  const [restoringBusy, setRestoringBusy] = useState(false);

  // Founder-only immediate purge modal state
  const [immediatePurgeTarget, setImmediatePurgeTarget] =
    useState<DeletedCompanyAdminRecord | null>(null);
  const [purgeTypedName, setPurgeTypedName] = useState('');
  const [purgeAcknowledged, setPurgeAcknowledged] = useState(false);
  const [purgeTotpCode, setPurgeTotpCode] = useState('');
  const [purgeError, setPurgeError] = useState<string | null>(null);
  const [purgingNow, setPurgingNow] = useState(false);

  const loadRecords = useCallback(async () => {
    if (!isAdmin) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await storageService.listAdminDeletedCompanies();
      setRecords(res.deletedCompanies);
      if (res.autoPurgedCount > 0) {
        showToast(`${res.autoPurgedCount} operação(ões) expirada(s) purgada(s) automaticamente`, {
          variant: 'info',
        });
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Não foi possível carregar as operações excluídas.'
      );
    } finally {
      setLoading(false);
    }
  }, [isAdmin, showToast]);

  useEffect(() => {
    loadRecords();
  }, [loadRecords]);

  if (!isAdmin) {
    return (
      <section className="bg-white border border-red-200 rounded-2xl p-8 text-center space-y-3">
        <div className="w-12 h-12 rounded-xl bg-red-50 text-red-600 flex items-center justify-center mx-auto">
          <ShieldAlert className="w-6 h-6" aria-hidden="true" />
        </div>
        <h2 className="text-lg font-semibold text-slate-900">
          Acesso Restrito à Administração
        </h2>
        <p className="text-sm text-slate-600 max-w-lg mx-auto">
          A restauração de operações excluídas nos últimos 30 dias é exclusiva dos perfis Fundador e
          Administrador Mestre.
        </p>
      </section>
    );
  }

  const handleConfirmRestore = async () => {
    if (!restoringTarget) return;
    setRestoringBusy(true);
    try {
      const res = await storageService.restoreDeletedCompany(restoringTarget.id);
      showToast(res.message || 'Operação restaurada com sucesso', {
        description: `${restoringTarget.displayName} voltou para a base ativa do assinante.`,
        variant: 'success',
      });
      setRestoringTarget(null);
      await loadRecords();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Não foi possível restaurar esta operação.',
        { variant: 'error' }
      );
    } finally {
      setRestoringBusy(false);
    }
  };

  const handleRunPurge = async () => {
    if (!isFounder) return;
    setPurging(true);
    try {
      const res = await storageService.purgeExpiredDeletedCompanies();
      showToast(
        res.purgedCount > 0
          ? `${res.purgedCount} operação(ões) expirada(s) purgada(s) e anonimizada(s)`
          : 'Nenhuma operação com janela de 30 dias vencida para expurgo',
        { variant: res.purgedCount > 0 ? 'info' : 'success' }
      );
      await loadRecords();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Erro ao executar rotina de expurgo.',
        { variant: 'error' }
      );
    } finally {
      setPurging(false);
    }
  };

  const openImmediatePurgeModal = (rec: DeletedCompanyAdminRecord) => {
    if (!isFounder) return;
    setImmediatePurgeTarget(rec);
    setPurgeTypedName('');
    setPurgeAcknowledged(false);
    setPurgeTotpCode('');
    setPurgeError(null);
  };

  const closeImmediatePurgeModal = () => {
    if (purgingNow) return;
    setImmediatePurgeTarget(null);
    setPurgeTypedName('');
    setPurgeAcknowledged(false);
    setPurgeTotpCode('');
    setPurgeError(null);
  };

  const normalizedTypedName = purgeTypedName.trim();
  const normalizedExpectedName = immediatePurgeTarget?.displayName.trim() || '';
  const nameMatches = Boolean(
    immediatePurgeTarget && normalizedTypedName && normalizedTypedName === normalizedExpectedName
  );
  const cleanedTotp = purgeTotpCode.replace(/\s+/g, '');
  const totpValidFormat = /^\d{6}$/.test(cleanedTotp);
  const canConfirmImmediatePurge = Boolean(
    isFounder &&
      immediatePurgeTarget &&
      purgeAcknowledged &&
      nameMatches &&
      totpValidFormat &&
      !purgingNow
  );

  const handleConfirmImmediatePurge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isFounder || !immediatePurgeTarget || !canConfirmImmediatePurge) return;

    const target = immediatePurgeTarget;
    setPurgeError(null);
    setPurgingNow(true);
    try {
      const res = await storageService.purgeCompanyImmediately(target.id, {
        typedCompanyName: purgeTypedName.trim(),
        acknowledged: purgeAcknowledged,
        totpCode: cleanedTotp,
      });

      // Remove card immediately from UI list
      setRecords((prev) => prev.filter((item) => item.id !== target.id));
      setImmediatePurgeTarget(null);
      setPurgeTypedName('');
      setPurgeAcknowledged(false);
      setPurgeTotpCode('');

      showToast(
        res.message || 'Operação expurgada e anonimizada definitivamente.',
        {
          description: `"${target.displayName}" foi removida definitivamente e não pode mais ser restaurada.`,
          variant: 'success',
        }
      );

      await loadRecords();
    } catch (err) {
      setPurgeError(
        err instanceof Error
          ? err.message
          : 'Não foi possível concluir o expurgo definitivo desta operação.'
      );
    } finally {
      setPurgingNow(false);
    }
  };

  return (
    <div className="space-y-5" data-active-company-id={activeCompany?.id || ''}>
      {/* Summary Header */}
      <section className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-base sm:text-lg font-semibold text-slate-900">
            Operações Excluídas — Janela de Restauração (30 dias)
          </h2>
          <p className="text-xs sm:text-sm text-slate-600 max-w-2xl leading-relaxed">
            Operações excluídas pelos titulares ficam bloqueadas nos módulos e ocultas da seleção por
            30 dias antes da anonimização definitiva dos dados pessoais. Fundador e Admin Mestre podem
            restaurar dentro desse prazo.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={loadRecords}
            disabled={loading}
            className="h-10 px-3.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            Atualizar
          </button>

          {isFounder && (
            <button
              type="button"
              onClick={handleRunPurge}
              disabled={purging || loading}
              className="h-10 px-4 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 disabled:opacity-50 text-red-800 text-xs font-semibold inline-flex items-center gap-1.5"
            >
              {purging ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              Executar Expurgo (&gt; 30 dias)
            </button>
          )}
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

      {loading ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-8 space-y-3">
          {[1, 2, 3].map((row) => (
            <div key={row} className="h-12 bg-slate-100 rounded-lg" />
          ))}
        </div>
      ) : records.length === 0 ? (
        <EmptyState
          icon={<RotateCcw className="w-6 h-6" aria-hidden="true" />}
          title="Nenhuma operação excluída registrada"
          description="Quando um titular excluir uma operação PF/PJ com confirmação reforçada, ela aparecerá aqui durante a janela de retenção de 30 dias."
        />
      ) : (
        <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          {/* Mobile Cards */}
          <div className="md:hidden divide-y divide-slate-100">
            {records.map((rec) => (
              <div key={rec.id} className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900">{rec.displayName}</p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {rec.ownerName} · {rec.type} · {rec.cityState}
                    </p>
                    <p className="text-[11px] font-mono text-slate-400 truncate mt-0.5">
                      {rec.ownerEmail} · {rec.tenantId}
                    </p>
                  </div>
                  <StatusBadge
                    label={
                      rec.purgedAt
                        ? 'Purgada / Anonim.'
                        : rec.isExpired
                          ? 'Prazo expirado'
                          : `${rec.daysRemaining}d restante(s)`
                    }
                    tone={rec.purgedAt || rec.isExpired ? 'danger' : 'warning'}
                  />
                </div>

                <div className="text-xs text-slate-600 space-y-0.5">
                  <p>
                    Excluída em:{' '}
                    <span className="font-mono tabular-nums">{formatPtBrDateTime(rec.deletedAt)}</span>
                  </p>
                  <p>
                    Expurgo após:{' '}
                    <span className="font-mono tabular-nums">{formatPtBrDateTime(rec.purgeAfter)}</span>
                  </p>
                </div>

                <div className="flex flex-col gap-2">
                  <button
                    type="button"
                    disabled={rec.isExpired || Boolean(rec.purgedAt)}
                    onClick={() => setRestoringTarget(rec)}
                    className="w-full h-10 px-3 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 disabled:opacity-40 text-emerald-900 text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    Restaurar Operação
                  </button>

                  {isFounder && !rec.purgedAt && (
                    <button
                      type="button"
                      onClick={() => openImmediatePurgeModal(rec)}
                      className="w-full h-10 px-3 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      Excluir Definitivamente Agora
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* Desktop Table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <th className="py-3.5 px-6">Operação &amp; Titular</th>
                  <th className="py-3.5 px-4">Excluída em</th>
                  <th className="py-3.5 px-4">Retenção</th>
                  <th className="py-3.5 px-4">Vínculos preservados</th>
                  <th className="py-3.5 px-6 text-right">Ação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {records.map((rec) => {
                  const canRestore = !rec.isExpired && !rec.purgedAt;
                  return (
                    <tr key={rec.id} className="hover:bg-slate-50/70">
                      <td className="py-4 px-6">
                        <div className="flex items-center gap-2.5">
                          <span className="w-8 h-8 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
                            {rec.type === 'PJ' ? (
                              <Building2 className="w-4 h-4" aria-hidden="true" />
                            ) : (
                              <UserRound className="w-4 h-4" aria-hidden="true" />
                            )}
                          </span>
                          <div>
                            <p className="text-sm font-semibold text-slate-900">{rec.displayName}</p>
                            <p className="text-slate-500 mt-0.5">
                              {rec.ownerName} ({rec.ownerEmail}) · {rec.cityState}
                            </p>
                            <p className="text-[11px] font-mono text-slate-400 mt-0.5">
                              tenant: {rec.tenantId}
                            </p>
                          </div>
                        </div>
                      </td>

                      <td className="py-4 px-4 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                        {formatPtBrDateTime(rec.deletedAt)}
                      </td>

                      <td className="py-4 px-4 whitespace-nowrap">
                        <StatusBadge
                          label={
                            rec.purgedAt
                              ? 'Anonimizada'
                              : rec.isExpired
                                ? 'Prazo expirado'
                                : `${rec.daysRemaining} dia(s) restante(s)`
                          }
                          tone={rec.purgedAt || rec.isExpired ? 'danger' : 'warning'}
                        />
                        <p className="text-[11px] font-mono tabular-nums text-slate-400 mt-1">
                          até {formatPtBrDateTime(rec.purgeAfter)}
                        </p>
                      </td>

                      <td className="py-4 px-4 font-mono tabular-nums text-slate-600">
                        {rec.counts.clients} clientes · {rec.counts.completedEvents} ev.concl. ·{' '}
                        {rec.counts.contracts} contratos
                      </td>

                      <td className="py-4 px-6 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-2">
                          <button
                            type="button"
                            disabled={!canRestore}
                            onClick={() => setRestoringTarget(rec)}
                            className="h-9 px-3 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 disabled:opacity-40 text-emerald-900 text-xs font-semibold inline-flex items-center gap-1.5"
                          >
                            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                            Restaurar Operação
                          </button>

                          {isFounder && !rec.purgedAt && (
                            <button
                              type="button"
                              onClick={() => openImmediatePurgeModal(rec)}
                              className="h-9 px-3 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                              Excluir Definitivamente Agora
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Restore Confirmation Modal */}
      <Modal
        open={Boolean(restoringTarget)}
        title="Confirmar Restauração de Operação"
        description={
          restoringTarget
            ? `Reativar "${restoringTarget.displayName}" para o titular ${restoringTarget.ownerName}?`
            : ''
        }
        onClose={() => {
          if (!restoringBusy) setRestoringTarget(null);
        }}
      >
        {restoringTarget && (
          <div className="space-y-4">
            <p className="text-xs text-slate-600 leading-relaxed">
              Ao confirmar, a operação voltará imediatamente a aparecer na lista e nos módulos do
              tenant <span className="font-mono">{restoringTarget.tenantId}</span>, preservando todos
              os clientes, eventos, cobranças e contratos vinculados. Esta ação será registrada em
              auditoria.
            </p>

            <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={restoringBusy}
                onClick={() => setRestoringTarget(null)}
                className="h-10 px-4 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={restoringBusy}
                onClick={handleConfirmRestore}
                className="h-10 px-5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                {restoringBusy ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    Restaurando...
                  </>
                ) : (
                  <>
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    Confirmar Restauração
                  </>
                )}
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Founder-Only Immediate Purge Confirmation Modal (3 simultaneous locks) */}
      <Modal
        open={Boolean(immediatePurgeTarget) && isFounder}
        title="Excluir Definitivamente Agora"
        description={
          immediatePurgeTarget
            ? `Encerrar janela de restauração e anonimizar "${immediatePurgeTarget.displayName}"`
            : ''
        }
        onClose={closeImmediatePurgeModal}
      >
        {immediatePurgeTarget && isFounder && (
          <form onSubmit={handleConfirmImmediatePurge} className="space-y-4" noValidate>
            {/* Operation highlight + timing metadata */}
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2">
              <div>
                <p className="text-[11px] font-medium text-slate-500">
                  Operação selecionada para expurgo imediato
                </p>
                <p className="text-base font-semibold text-slate-950 mt-0.5">
                  {immediatePurgeTarget.displayName}
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-slate-200/80 text-xs text-slate-600">
                <p>
                  Excluída{' '}
                  <strong className="text-slate-900">
                    {formatDaysAgoLabel(computeDaysSinceDeleted(immediatePurgeTarget.deletedAt))}
                  </strong>
                </p>
                <p>
                  Expurgo automático seria em{' '}
                  <strong className="font-mono tabular-nums text-slate-900">
                    {formatPtBrDateTime(immediatePurgeTarget.purgeAfter)}
                  </strong>
                </p>
              </div>
            </div>

            {/* Irreversible warning */}
            <div
              role="alert"
              className="rounded-xl border border-red-300 bg-red-50 p-3.5 flex items-start gap-2.5 text-xs text-red-900 leading-relaxed"
            >
              <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
              <p>
                Esta ação encerra a janela de restauração agora. A operação e seus dados pessoais
                serão anonimizados/excluídos definitivamente e não poderão ser restaurados, nem pelo
                fundador.
              </p>
            </div>

            {/* Lock 1: Irreversibility checkbox */}
            <label className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 bg-white cursor-pointer text-xs text-slate-800">
              <input
                type="checkbox"
                checked={purgeAcknowledged}
                onChange={(e) => setPurgeAcknowledged(e.target.checked)}
                className="mt-0.5 rounded border-slate-300 text-red-600 focus:ring-red-500"
              />
              <span>Estou ciente de que esta exclusão é definitiva e irreversível</span>
            </label>

            {/* Lock 2: Exact operation name */}
            <div>
              <label
                htmlFor="immediate-purge-typed-name"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                Digite exatamente o nome da operação:{' '}
                <span className="font-semibold text-slate-950">
                  {immediatePurgeTarget.displayName}
                </span>
              </label>
              <input
                id="immediate-purge-typed-name"
                type="text"
                autoComplete="off"
                value={purgeTypedName}
                onChange={(e) => setPurgeTypedName(e.target.value)}
                placeholder={immediatePurgeTarget.displayName}
                className="w-full h-10 px-3.5 rounded-lg border border-slate-300 text-sm text-slate-900"
              />
            </div>

            {/* Lock 3: Google Authenticator 6-digit TOTP */}
            <div>
              <label
                htmlFor="immediate-purge-totp"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                Código atual do Google Authenticator (6 dígitos)
              </label>
              <input
                id="immediate-purge-totp"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={purgeTotpCode}
                onChange={(e) => setPurgeTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="000000"
                className="w-full h-10 px-3.5 rounded-lg border border-slate-300 text-sm font-mono tracking-widest text-slate-900"
              />
            </div>

            {purgeError && (
              <div
                role="alert"
                className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700"
              >
                {purgeError}
              </div>
            )}

            <div className="pt-3 border-t border-slate-200 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5">
              <button
                type="button"
                autoFocus
                disabled={purgingNow}
                onClick={closeImmediatePurgeModal}
                className="h-10 px-5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={!canConfirmImmediatePurge}
                className="h-10 px-5 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                {purgingNow ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    Expurgando...
                  </>
                ) : (
                  <>
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    Excluir Definitivamente
                  </>
                )}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
