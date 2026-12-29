import React, { useCallback, useEffect, useState } from 'react';
import {
  CalendarClock,
  Check,
  Copy,
  FlaskConical,
  KeyRound,
  Lock,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Unlock,
  Users,
} from 'lucide-react';
import { Modal } from '../../../components/common/Modal';
import { StatusBadge } from '../../../components/ui';
import { BRAND_CONFIG } from '../../../config/brand';
import { useAuth } from '../../../contexts/AuthContext';
import { useToast } from '../../../contexts/ToastContext';
import { ApiClientError } from '../../../services/apiClient';
import { storageService } from '../../../services/storageService';
import {
  isFounderRole,
  type TestAdminAccountSummary,
  type TestAdminInventorySnapshot,
  type TestAdminStatus,
  type TestAdminValidity,
} from '../../../types';
import { validateEmail } from '../../../utils/validation';

const DEFAULT_SUGGESTED_EMAIL = 'teste.admin@buffetech.com.br';

const VALIDITY_OPTIONS: ReadonlyArray<{ value: TestAdminValidity; label: string }> = [
  { value: '7d', label: '7 dias' },
  { value: '30d', label: '30 dias' },
  { value: '90d', label: '90 dias' },
  { value: 'none', label: 'Sem prazo' },
];

function formatDateTimePt(iso: string | null | undefined): string {
  if (!iso) return 'Nunca acessou';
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

function formatDateShortPt(iso: string | null | undefined): string {
  if (!iso) return 'Sem prazo';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(date);
}

function getTestStatusBadge(status: TestAdminStatus) {
  switch (status) {
    case 'ATIVO':
      return { label: 'Ativo', tone: 'success' as const };
    case 'EXPIRADO':
      return { label: 'Expirado', tone: 'warning' as const };
    case 'DESATIVADO':
      return { label: 'Desativado', tone: 'danger' as const };
    case 'PENDENTE_PRIMEIRO_ACESSO':
    default:
      return { label: '1º acesso pendente', tone: 'neutral' as const };
  }
}

interface TestAdminsPanelProps {
  onChanged?: () => void;
  refreshKey?: number;
  onOpenCreateMasterAdmin?: () => void;
}

export function TestAdminsPanel({
  onChanged,
  refreshKey = 0,
  onOpenCreateMasterAdmin,
}: TestAdminsPanelProps) {
  const { user } = useAuth();
  const { showToast } = useToast();

  const isFounder = isFounderRole(user?.role, user?.email);

  const [data, setData] = useState<TestAdminInventorySnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Create form state
  const [name, setName] = useState('Teste Admin');
  const [email, setEmail] = useState(DEFAULT_SUGGESTED_EMAIL);
  const [validity, setValidity] = useState<TestAdminValidity>('30d');
  const [createStepUpTotp, setCreateStepUpTotp] = useState('');
  const [showCreateStepUp, setShowCreateStepUp] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [duplicateTestAdmin, setDuplicateTestAdmin] = useState<{
    userId: string;
    email: string;
  } | null>(null);

  // One-time temporary password modal
  const [issuedModal, setIssuedModal] = useState<{
    title: string;
    subtitle: string;
    email: string;
    password: string;
    expiresAt?: string;
  } | null>(null);
  const [copiedIssued, setCopiedIssued] = useState(false);

  // Renew validity modal
  const [renewModal, setRenewModal] = useState<{
    account: TestAdminAccountSummary;
    validity: TestAdminValidity;
    totpCode: string;
    requireTotp: boolean;
    error: string | null;
  } | null>(null);

  // Regenerate temp password modal (ALWAYS requires confirmation + Founder TOTP)
  const [regenModal, setRegenModal] = useState<{
    userId: string;
    email: string;
    name: string;
    isTest: boolean;
    confirmed: boolean;
    totpCode: string;
    error: string | null;
  } | null>(null);

  // Delete test admin modal (ALWAYS requires confirmation + Founder TOTP)
  const [deleteModal, setDeleteModal] = useState<{
    account: TestAdminAccountSummary;
    typedEmail: string;
    confirmed: boolean;
    totpCode: string;
    error: string | null;
  } | null>(null);

  // Step-up modal for quick toggle actions (Deactivate / Reactivate) when on trusted device
  const [toggleStepUpModal, setToggleStepUpModal] = useState<{
    account: TestAdminAccountSummary;
    action: 'DEACTIVATE' | 'REACTIVATE';
    totpCode: string;
    error: string | null;
  } | null>(null);

  const loadInventory = useCallback(async () => {
    if (!isFounder) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const snapshot = await storageService.listTestAdmins();
      setData(snapshot);
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : 'Não foi possível carregar os usuários teste administradores.'
      );
    } finally {
      setLoading(false);
    }
  }, [isFounder]);

  useEffect(() => {
    loadInventory();
  }, [loadInventory, refreshKey]);

  if (!isFounder) {
    return null;
  }

  const refreshAll = async () => {
    await loadInventory();
    onChanged?.();
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    setDuplicateTestAdmin(null);

    const trimmedName = name.trim();
    const normalizedEmail = email.trim().toLowerCase();
    if (trimmedName.length < 2) {
      setCreateError('Informe o nome completo da conta teste.');
      return;
    }
    if (!validateEmail(normalizedEmail)) {
      setCreateError('Informe um e-mail válido.');
      return;
    }
    const cleanTotp = createStepUpTotp.replace(/\D/g, '');
    if (showCreateStepUp && cleanTotp.length !== 6) {
      setCreateError('Informe o código atual de 6 dígitos do Google Authenticator do Fundador.');
      return;
    }

    setCreating(true);
    try {
      const res = await storageService.createTestAdmin({
        name: trimmedName,
        email: normalizedEmail,
        validity,
        totpCode: cleanTotp.length === 6 ? cleanTotp : undefined,
      });
      setCreateStepUpTotp('');
      setShowCreateStepUp(false);
      setCopiedIssued(false);
      setIssuedModal({
        title: 'Usuário teste administrador criado',
        subtitle:
          'Esta senha temporária (válida por 72h, uso único) é exibida uma única vez. No primeiro acesso a conta precisará trocar a senha e ativar o Google Authenticator.',
        email: res.user.email,
        password: res.provisionalPassword,
        expiresAt: res.tempPasswordExpiresAt,
      });
      showToast('Usuário teste administrador criado com sucesso', { variant: 'success' });
      await refreshAll();
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'TOTP_STEP_UP_REQUIRED') {
        setShowCreateStepUp(true);
      }
      if (
        err instanceof ApiClientError &&
        err.status === 409 &&
        err.existingIsTestAdmin &&
        err.existingUserId
      ) {
        setDuplicateTestAdmin({ userId: err.existingUserId, email: normalizedEmail });
      }
      setCreateError(
        err instanceof Error ? err.message : 'Não foi possível criar o usuário teste.'
      );
    } finally {
      setCreating(false);
    }
  };

  const handleToggleAccount = async (
    account: TestAdminAccountSummary,
    action: 'DEACTIVATE' | 'REACTIVATE',
    totpCode?: string
  ) => {
    setBusyId(account.id);
    try {
      await storageService.manageTestAdmin({
        userId: account.id,
        action,
        ...(totpCode ? { totpCode } : {}),
      });
      setToggleStepUpModal(null);
      showToast(
        action === 'DEACTIVATE'
          ? `Conta ${account.email} desativada e sessões revogadas`
          : `Conta ${account.email} reativada`,
        { variant: action === 'DEACTIVATE' ? 'warning' : 'success' }
      );
      await refreshAll();
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'TOTP_STEP_UP_REQUIRED') {
        setToggleStepUpModal({
          account,
          action,
          totpCode: '',
          error: null,
        });
      } else if (toggleStepUpModal) {
        setToggleStepUpModal((prev) =>
          prev
            ? {
                ...prev,
                error: err instanceof Error ? err.message : 'Código inválido.',
              }
            : null
        );
      } else {
        showToast(
          err instanceof Error ? err.message : 'Não foi possível alterar o status da conta.',
          { variant: 'error' }
        );
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmRenew = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renewModal) return;
    const cleanTotp = renewModal.totpCode.replace(/\D/g, '');
    if (renewModal.requireTotp && cleanTotp.length !== 6) {
      setRenewModal((prev) =>
        prev
          ? { ...prev, error: 'Informe os 6 dígitos do Google Authenticator do Fundador.' }
          : null
      );
      return;
    }

    setBusyId(renewModal.account.id);
    try {
      await storageService.manageTestAdmin({
        userId: renewModal.account.id,
        action: 'RENEW',
        validity: renewModal.validity,
        ...(cleanTotp.length === 6 ? { totpCode: cleanTotp } : {}),
      });
      showToast(`Validade de ${renewModal.account.email} atualizada`, { variant: 'success' });
      setRenewModal(null);
      await refreshAll();
    } catch (err) {
      const needsStepUp = err instanceof ApiClientError && err.code === 'TOTP_STEP_UP_REQUIRED';
      setRenewModal((prev) =>
        prev
          ? {
              ...prev,
              requireTotp: prev.requireTotp || needsStepUp,
              error: err instanceof Error ? err.message : 'Falha ao renovar validade.',
            }
          : null
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmRegen = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!regenModal) return;
    if (!regenModal.confirmed) {
      setRegenModal((prev) =>
        prev ? { ...prev, error: 'Marque a confirmação antes de gerar a nova senha.' } : null
      );
      return;
    }
    const cleanTotp = regenModal.totpCode.replace(/\D/g, '');
    if (cleanTotp.length !== 6) {
      setRegenModal((prev) =>
        prev
          ? {
              ...prev,
              error: 'Digite o código atual de 6 dígitos do Google Authenticator do Fundador.',
            }
          : null
      );
      return;
    }

    setBusyId(regenModal.userId);
    try {
      const res = regenModal.isTest
        ? await storageService.manageTestAdmin({
            userId: regenModal.userId,
            action: 'REGENERATE_TEMP_PASSWORD',
            confirmed: true,
            totpCode: cleanTotp,
          })
        : await storageService.sovereigntySecurityAction(
            regenModal.userId,
            'REGENERATE_TEMP_PASSWORD',
            cleanTotp,
            true
          );
      const targetEmail = regenModal.email;
      const targetLabel = regenModal.isTest ? 'desta conta teste' : 'deste Admin Mestre';
      setRegenModal(null);
      setDuplicateTestAdmin(null);
      setCreateError(null);
      setCopiedIssued(false);
      setIssuedModal({
        title: 'Nova senha temporária gerada',
        subtitle: `Todas as sessões antigas, dispositivos confiáveis, códigos de recuperação e o Google Authenticator anterior ${targetLabel} foram invalidados. A conta passará pelo primeiro acesso completo novamente.`,
        email: targetEmail,
        password: res.provisionalPassword || '',
        expiresAt: res.tempPasswordExpiresAt,
      });
      showToast('Nova senha temporária emitida com sucesso', { variant: 'warning' });
      await refreshAll();
    } catch (err) {
      setRegenModal((prev) =>
        prev
          ? {
              ...prev,
              error:
                err instanceof Error ? err.message : 'Não foi possível gerar nova senha temporária.',
            }
          : null
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deleteModal) return;
    const isTestTarget = deleteModal.account.isTest;
    if (deleteModal.typedEmail.trim().toLowerCase() !== deleteModal.account.email.toLowerCase()) {
      setDeleteModal((prev) =>
        prev
          ? {
              ...prev,
              error: `Digite exatamente o e-mail ${isTestTarget ? 'da conta teste' : 'do Admin Mestre'} para confirmar.`,
            }
          : null
      );
      return;
    }
    if (!deleteModal.confirmed) {
      setDeleteModal((prev) =>
        prev ? { ...prev, error: 'Marque a confirmação de ciência da exclusão permanente.' } : null
      );
      return;
    }
    const cleanTotp = deleteModal.totpCode.replace(/\D/g, '');
    if (cleanTotp.length !== 6) {
      setDeleteModal((prev) =>
        prev
          ? {
              ...prev,
              error: 'Digite o código atual de 6 dígitos do Google Authenticator do Fundador.',
            }
          : null
      );
      return;
    }

    setBusyId(deleteModal.account.id);
    try {
      if (isTestTarget) {
        await storageService.deleteTestAdmin({
          userId: deleteModal.account.id,
          confirmed: true,
          totpCode: cleanTotp,
        });
      } else {
        await storageService.deleteMasterAdmin(deleteModal.account.id, cleanTotp, true);
      }
      showToast(
        `${isTestTarget ? 'Usuário teste' : 'Admin Mestre'} ${deleteModal.account.email} excluído permanentemente`,
        { variant: 'info' }
      );
      setDeleteModal(null);
      await refreshAll();
    } catch (err) {
      setDeleteModal((prev) =>
        prev
          ? {
              ...prev,
              error:
                err instanceof Error
                  ? err.message
                  : `Não foi possível excluir ${isTestTarget ? 'a conta teste' : 'o Admin Mestre'}.`,
            }
          : null
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleCopyIssued = async () => {
    if (!issuedModal) return;
    const text = `${issuedModal.title} — ${BRAND_CONFIG.name}\nE-mail: ${issuedModal.email}\nSenha temporária (72h, uso único): ${issuedModal.password}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedIssued(true);
      showToast('Credenciais copiadas', { variant: 'info' });
    } catch {
      showToast('Copie a senha exibida na tela', { variant: 'info' });
    }
  };

  const testAdmins = data?.testAdmins || [];
  const adminInventory = data?.adminInventory || [];

  return (
    <div className="space-y-6">
      {/* Usuários teste administradores */}
      <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <FlaskConical className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Usuários teste administradores
              </h3>
              <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                Exclusivo do Fundador. Cria contas administradoras de teste com validade controlada,
                tenant próprio e bloqueio total de ações exclusivas do Fundador.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={loadInventory}
            disabled={loading}
            className="h-9 px-3 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-medium inline-flex items-center gap-1.5 self-start sm:self-auto"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            Atualizar
          </button>
        </div>

        {/* Create Test Admin Form */}
        <form
          onSubmit={handleCreateSubmit}
          className="p-6 bg-slate-50/70 border-b border-slate-200 space-y-4"
          noValidate
        >
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label
                htmlFor="test-admin-name"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                Nome da conta teste
              </label>
              <input
                id="test-admin-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex: Teste Admin"
                className="w-full h-10 px-3.5 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
              />
            </div>

            <div>
              <label
                htmlFor="test-admin-email"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                E-mail (editável)
              </label>
              <input
                id="test-admin-email"
                type="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setDuplicateTestAdmin(null);
                }}
                placeholder={DEFAULT_SUGGESTED_EMAIL}
                className="w-full h-10 px-3.5 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
              />
            </div>

            <div>
              <label
                htmlFor="test-admin-validity"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                Validade da conta
              </label>
              <select
                id="test-admin-validity"
                value={validity}
                onChange={(e) => setValidity(e.target.value as TestAdminValidity)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
              >
                {VALIDITY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {showCreateStepUp && (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 flex flex-col sm:flex-row sm:items-center gap-3">
              <div className="flex-1">
                <label
                  htmlFor="test-admin-create-totp"
                  className="block text-xs font-semibold text-amber-950"
                >
                  Código do Google Authenticator do Fundador (6 dígitos)
                </label>
                <p className="text-[11px] text-amber-900 mt-0.5">
                  Confirmação obrigatória em dispositivo confiável para criar contas administradoras.
                </p>
              </div>
              <input
                id="test-admin-create-totp"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={createStepUpTotp}
                onChange={(e) =>
                  setCreateStepUpTotp(e.target.value.replace(/\D/g, '').slice(0, 6))
                }
                placeholder="000000"
                className="w-full sm:w-40 h-10 px-3.5 rounded-lg border border-amber-300 bg-white font-mono text-base tracking-[0.3em] text-slate-900"
              />
            </div>
          )}

          {createError && (
            <div
              role="alert"
              className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 space-y-2"
            >
              <p>{createError}</p>
              {duplicateTestAdmin && (
                <button
                  type="button"
                  onClick={() =>
                    setRegenModal({
                      userId: duplicateTestAdmin.userId,
                      email: duplicateTestAdmin.email,
                      name: duplicateTestAdmin.email,
                      isTest: true,
                      confirmed: false,
                      totpCode: '',
                      error: null,
                    })
                  }
                  className="h-8 px-3 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                  Gerar nova senha temporária para esta conta teste
                </button>
              )}
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-[11px] text-slate-500 leading-relaxed">
              A senha temporária (72h, uso único) é gerada automaticamente no servidor e exibida uma
              única vez. A conta teste passa por troca de senha e Google Authenticator obrigatórios.
            </p>
            <button
              type="submit"
              disabled={creating}
              className="h-10 px-4 rounded-lg bg-zinc-950 hover:bg-zinc-800 disabled:opacity-60 text-amber-400 text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              {creating ? 'Criando...' : 'Criar usuário teste administrador'}
            </button>
          </div>
        </form>

        {loadError && (
          <div className="p-4 text-xs text-red-700 bg-red-50 border-b border-red-200">
            {loadError}
          </div>
        )}

        {/* Test Admins List */}
        {loading && !data ? (
          <div className="p-6 space-y-2.5">
            <div className="h-12 rounded-lg bg-slate-100" />
          </div>
        ) : testAdmins.length === 0 ? (
          <div className="p-8 text-center space-y-1.5">
            <p className="text-sm font-medium text-slate-700">
              Nenhum usuário teste administrador cadastrado
            </p>
            <p className="text-xs text-slate-500">
              Use o formulário acima quando precisar testar a plataforma como Admin Mestre sem
              arriscar a conta do Fundador.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {testAdmins.map((acc) => {
              const badge = getTestStatusBadge(acc.status);
              const isBusy = busyId === acc.id;
              const isSuspended = acc.subscriptionStatus === 'SUSPENSA';
              return (
                <div
                  key={acc.id}
                  className="px-6 py-4 flex flex-col xl:flex-row xl:items-center justify-between gap-4"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900">{acc.name}</span>
                      <StatusBadge label={badge.label} tone={badge.tone} />
                      <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded border bg-amber-50 border-amber-200 text-amber-900">
                        Conta teste
                      </span>
                      <span
                        className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${
                          acc.firstAccessCompleted
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                            : 'bg-slate-100 border-slate-200 text-slate-600'
                        }`}
                      >
                        {acc.firstAccessCompleted ? '1º acesso concluído' : '1º acesso pendente'}
                      </span>
                    </div>
                    <p className="text-xs font-mono text-slate-500 break-all">{acc.email}</p>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-500">
                      <span>
                        Validade:{' '}
                        <strong className="text-slate-700">
                          {formatDateShortPt(acc.testExpiresAt)}
                        </strong>
                      </span>
                      <span>Último acesso: {formatDateTimePt(acc.lastLoginAt)}</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() =>
                        setRenewModal({
                          account: acc,
                          validity: '30d',
                          totpCode: '',
                          requireTotp: false,
                          error: null,
                        })
                      }
                      className="h-9 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <CalendarClock className="w-3.5 h-3.5" aria-hidden="true" />
                      Renovar
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() =>
                        handleToggleAccount(acc, isSuspended ? 'REACTIVATE' : 'DEACTIVATE')
                      }
                      className={`h-9 px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 ${
                        isSuspended
                          ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                          : 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                      }`}
                    >
                      {isSuspended ? (
                        <>
                          <Unlock className="w-3.5 h-3.5" aria-hidden="true" />
                          Reativar
                        </>
                      ) : (
                        <>
                          <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                          Desativar
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() =>
                        setRegenModal({
                          userId: acc.id,
                          email: acc.email,
                          name: acc.name,
                          isTest: true,
                          confirmed: false,
                          totpCode: '',
                          error: null,
                        })
                      }
                      className="h-9 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                      Nova senha temp.
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() =>
                        setDeleteModal({
                          account: acc,
                          typedEmail: '',
                          confirmed: false,
                          totpCode: '',
                          error: null,
                        })
                      }
                      className="h-9 px-3 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      Excluir
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Inventário de administradores */}
      <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <Users className="w-5 h-5 text-slate-700 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Inventário de administradores
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Visão completa e gestão de todas as contas com perfil administrador (exceto o
                Fundador): desativar/reativar, emitir nova senha temporária e excluir
                definitivamente.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <span className="font-mono tabular-nums text-xs font-semibold text-slate-600">
              {adminInventory.length} conta(s)
            </span>
            {onOpenCreateMasterAdmin && (
              <button
                type="button"
                onClick={onOpenCreateMasterAdmin}
                className="h-9 px-3.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-zinc-950 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                Criar master_admin
              </button>
            )}
          </div>
        </div>

        {adminInventory.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            Nenhuma conta administradora secundária cadastrada no momento.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <th className="py-3 px-6">Nome &amp; E-mail</th>
                  <th className="py-3 px-4">Tipo</th>
                  <th className="py-3 px-4">Criado em</th>
                  <th className="py-3 px-4">Último login</th>
                  <th className="py-3 px-4">Primeiro acesso</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-6 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {adminInventory.map((acc) => {
                  const badge = getTestStatusBadge(acc.status);
                  const isSuspended = acc.subscriptionStatus === 'SUSPENSA';
                  const firstAccessDone = !acc.mustChangePassword && acc.totpEnabled;
                  const isBusy = busyId === acc.id;
                  return (
                    <tr key={acc.id} className="hover:bg-slate-50/70">
                      <td className="py-3.5 px-6">
                        <p className="font-semibold text-slate-900 text-sm">{acc.name}</p>
                        <p className="font-mono text-[11px] text-slate-500 mt-0.5">{acc.email}</p>
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        {acc.isTest ? (
                          <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-900">
                            Usuário teste
                          </span>
                        ) : (
                          <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-700">
                            Admin Mestre
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap text-slate-600 font-mono tabular-nums">
                        {formatDateShortPt(acc.createdAt)}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap text-slate-600">
                        {formatDateTimePt(acc.lastLoginAt)}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        {firstAccessDone ? (
                          <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-700">
                            Concluído (2FA ativo)
                          </span>
                        ) : (
                          <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-700">
                            Pendente ({acc.mustChangePassword ? 'senha + 2FA' : '2FA'})
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <StatusBadge label={badge.label} tone={badge.tone} />
                      </td>
                      <td className="py-3.5 px-6 text-right whitespace-nowrap">
                        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              handleToggleAccount(acc, isSuspended ? 'REACTIVATE' : 'DEACTIVATE')
                            }
                            className={`h-8 px-2.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-50 ${
                              isSuspended
                                ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                                : 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                            }`}
                          >
                            {isSuspended ? (
                              <>
                                <Unlock className="w-3.5 h-3.5" aria-hidden="true" />
                                Reativar
                              </>
                            ) : (
                              <>
                                <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                                Desativar
                              </>
                            )}
                          </button>

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              setRegenModal({
                                userId: acc.id,
                                email: acc.email,
                                name: acc.name,
                                isTest: acc.isTest,
                                confirmed: false,
                                totpCode: '',
                                error: null,
                              })
                            }
                            className="h-8 px-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-50"
                          >
                            <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                            Nova senha
                          </button>

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              setDeleteModal({
                                account: acc,
                                typedEmail: '',
                                confirmed: false,
                                totpCode: '',
                                error: null,
                              })
                            }
                            className="h-8 px-2.5 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            Excluir
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Issued One-Time Temp Password Modal */}
      <Modal
        open={Boolean(issuedModal)}
        title={issuedModal?.title || ''}
        description={issuedModal?.subtitle || ''}
        onClose={() => setIssuedModal(null)}
      >
        {issuedModal && (
          <div className="space-y-5">
            <div className="p-4 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-3">
              <div className="flex items-center gap-2 text-emerald-800 font-semibold text-sm">
                <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                Exibição única — guarde agora antes de fechar
              </div>
              <dl className="bg-white border border-emerald-200 rounded-lg p-4 space-y-2 text-xs">
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500">E-mail:</dt>
                  <dd className="font-mono text-slate-900 break-all">{issuedModal.email}</dd>
                </div>
                <div className="space-y-1">
                  <dt className="text-slate-500">Senha temporária (72h, uso único):</dt>
                  <dd className="font-mono font-semibold text-amber-700 break-all text-sm">
                    {issuedModal.password}
                  </dd>
                </div>
              </dl>
            </div>
            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={handleCopyIssued}
                className="h-10 px-4 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5"
              >
                {copiedIssued ? (
                  <Check className="w-4 h-4 text-emerald-600" aria-hidden="true" />
                ) : (
                  <Copy className="w-4 h-4" aria-hidden="true" />
                )}
                {copiedIssued ? 'Copiado' : 'Copiar'}
              </button>
              <button
                type="button"
                onClick={() => setIssuedModal(null)}
                className="h-10 px-5 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-semibold"
              >
                Concluir
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Renew Validity Modal */}
      <Modal
        open={Boolean(renewModal)}
        title="Renovar validade da conta teste"
        description={
          renewModal ? `${renewModal.account.name} (${renewModal.account.email})` : ''
        }
        onClose={() => setRenewModal(null)}
      >
        {renewModal && (
          <form onSubmit={handleConfirmRenew} className="space-y-4" noValidate>
            <div>
              <label
                htmlFor="renew-test-validity"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                Nova validade a partir de hoje
              </label>
              <select
                id="renew-test-validity"
                value={renewModal.validity}
                onChange={(e) =>
                  setRenewModal((prev) =>
                    prev ? { ...prev, validity: e.target.value as TestAdminValidity } : null
                  )
                }
                className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
              >
                {VALIDITY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            {renewModal.requireTotp && (
              <div>
                <label
                  htmlFor="renew-test-totp"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Código do Google Authenticator do Fundador (6 dígitos)
                </label>
                <input
                  id="renew-test-totp"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={renewModal.totpCode}
                  onChange={(e) =>
                    setRenewModal((prev) =>
                      prev
                        ? { ...prev, totpCode: e.target.value.replace(/\D/g, '').slice(0, 6) }
                        : null
                    )
                  }
                  placeholder="000000"
                  className="w-full h-10 px-3.5 rounded-lg border border-slate-300 font-mono text-base tracking-[0.3em]"
                />
              </div>
            )}

            {renewModal.error && (
              <p role="alert" className="text-xs text-red-600">
                {renewModal.error}
              </p>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setRenewModal(null)}
                className="h-10 px-4 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={busyId === renewModal.account.id}
                className="h-10 px-4 rounded-lg bg-zinc-900 hover:bg-zinc-800 disabled:opacity-60 text-white text-xs font-semibold"
              >
                Salvar validade
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Regenerate Temp Password Modal (ALWAYS requires confirmation + Founder TOTP) */}
      <Modal
        open={Boolean(regenModal)}
        title="Gerar nova senha temporária"
        description={
          regenModal
            ? `${regenModal.isTest ? 'Conta teste' : 'Admin Mestre'}: ${regenModal.email}`
            : ''
        }
        onClose={() => setRegenModal(null)}
      >
        {regenModal && (
          <form onSubmit={handleConfirmRegen} className="space-y-4" noValidate>
            <p className="text-xs text-slate-600 leading-relaxed">
              Esta ação revoga todas as sessões ativas e dispositivos confiáveis{' '}
              {regenModal.isTest ? 'da conta teste' : 'deste Admin Mestre'}, remove o Google
              Authenticator e códigos de recuperação anteriores e emite uma nova senha temporária de
              72h, forçando um novo primeiro acesso completo.
            </p>

            <label className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-50 border border-amber-200 cursor-pointer">
              <input
                type="checkbox"
                checked={regenModal.confirmed}
                onChange={(e) =>
                  setRegenModal((prev) => (prev ? { ...prev, confirmed: e.target.checked } : null))
                }
                className="mt-0.5 h-4 w-4 rounded border-amber-400 text-amber-600"
              />
              <span className="text-xs text-amber-950 leading-relaxed">
                Confirmo que desejo redefinir{' '}
                {regenModal.isTest ? 'esta conta teste' : 'este Admin Mestre'} e invalidar seu
                acesso, dispositivos confiáveis e Authenticator atuais.
              </span>
            </label>

            <div>
              <label
                htmlFor="regen-test-totp"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                Código atual do Google Authenticator do Fundador (6 dígitos)
              </label>
              <input
                id="regen-test-totp"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={regenModal.totpCode}
                onChange={(e) =>
                  setRegenModal((prev) =>
                    prev
                      ? { ...prev, totpCode: e.target.value.replace(/\D/g, '').slice(0, 6) }
                      : null
                  )
                }
                placeholder="000000"
                className="w-full h-10 px-3.5 rounded-lg border border-slate-300 font-mono text-base tracking-[0.3em]"
              />
            </div>

            {regenModal.error && (
              <p role="alert" className="text-xs text-red-600">
                {regenModal.error}
              </p>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setRegenModal(null)}
                className="h-10 px-4 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={busyId === regenModal.userId || !regenModal.confirmed}
                className="h-10 px-4 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white text-xs font-semibold"
              >
                Gerar nova senha
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Delete Admin Modal (ALWAYS requires typed email + confirmation + Founder TOTP) */}
      <Modal
        open={Boolean(deleteModal)}
        title={
          deleteModal?.account.isTest
            ? 'Excluir usuário teste administrador'
            : 'Excluir master_admin definitivamente'
        }
        description={
          deleteModal ? `${deleteModal.account.name} (${deleteModal.account.email})` : ''
        }
        onClose={() => setDeleteModal(null)}
      >
        {deleteModal && (
          <form onSubmit={handleConfirmDelete} className="space-y-4" noValidate>
            <p className="text-xs text-slate-600 leading-relaxed">
              Esta ação exclui permanentemente{' '}
              {deleteModal.account.isTest ? 'a conta teste' : 'este Admin Mestre'}, revoga todos os
              dispositivos confiáveis e registra o evento no log de auditoria.
            </p>

            <div>
              <label
                htmlFor="delete-test-email"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                Digite o e-mail {deleteModal.account.isTest ? 'da conta teste' : 'do Admin Mestre'}{' '}
                para confirmar ({deleteModal.account.email})
              </label>
              <input
                id="delete-test-email"
                type="email"
                value={deleteModal.typedEmail}
                onChange={(e) =>
                  setDeleteModal((prev) => (prev ? { ...prev, typedEmail: e.target.value } : null))
                }
                placeholder={deleteModal.account.email}
                className="w-full h-10 px-3.5 rounded-lg border border-slate-300 text-sm text-slate-900"
              />
            </div>

            <label className="flex items-start gap-2.5 p-3 rounded-xl bg-red-50 border border-red-200 cursor-pointer">
              <input
                type="checkbox"
                checked={deleteModal.confirmed}
                onChange={(e) =>
                  setDeleteModal((prev) =>
                    prev ? { ...prev, confirmed: e.target.checked } : null
                  )
                }
                className="mt-0.5 h-4 w-4 rounded border-red-400 text-red-600"
              />
              <span className="text-xs text-red-900 leading-relaxed">
                Estou ciente de que a exclusão{' '}
                {deleteModal.account.isTest ? 'desta conta teste' : 'deste master_admin'} é
                permanente e irreversível.
              </span>
            </label>

            <div>
              <label
                htmlFor="delete-test-totp"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                Código atual do Google Authenticator do Fundador (6 dígitos)
              </label>
              <input
                id="delete-test-totp"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={deleteModal.totpCode}
                onChange={(e) =>
                  setDeleteModal((prev) =>
                    prev
                      ? { ...prev, totpCode: e.target.value.replace(/\D/g, '').slice(0, 6) }
                      : null
                  )
                }
                placeholder="000000"
                className="w-full h-10 px-3.5 rounded-lg border border-slate-300 font-mono text-base tracking-[0.3em]"
              />
            </div>

            {deleteModal.error && (
              <p role="alert" className="text-xs text-red-600">
                {deleteModal.error}
              </p>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setDeleteModal(null)}
                className="h-10 px-4 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={busyId === deleteModal.account.id || !deleteModal.confirmed}
                className="h-10 px-4 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white text-xs font-semibold"
              >
                Excluir permanentemente
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Step-up 2FA Modal for Deactivate / Reactivate when needed */}
      <Modal
        open={Boolean(toggleStepUpModal)}
        title="Confirmação do Google Authenticator"
        description={
          toggleStepUpModal
            ? `Confirme seu código de 6 dígitos para ${
                toggleStepUpModal.action === 'DEACTIVATE' ? 'desativar' : 'reativar'
              } ${toggleStepUpModal.account.email}.`
            : ''
        }
        onClose={() => setToggleStepUpModal(null)}
      >
        {toggleStepUpModal && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const clean = toggleStepUpModal.totpCode.replace(/\D/g, '');
              if (clean.length !== 6) {
                setToggleStepUpModal((prev) =>
                  prev ? { ...prev, error: 'Informe os 6 dígitos do Google Authenticator.' } : null
                );
                return;
              }
              handleToggleAccount(toggleStepUpModal.account, toggleStepUpModal.action, clean);
            }}
            className="space-y-4"
            noValidate
          >
            <div>
              <label
                htmlFor="toggle-stepup-totp"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                Código de 6 dígitos do Fundador
              </label>
              <input
                id="toggle-stepup-totp"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={toggleStepUpModal.totpCode}
                onChange={(e) =>
                  setToggleStepUpModal((prev) =>
                    prev
                      ? { ...prev, totpCode: e.target.value.replace(/\D/g, '').slice(0, 6) }
                      : null
                  )
                }
                placeholder="000000"
                className="w-full h-10 px-3.5 rounded-lg border border-slate-300 font-mono text-base tracking-[0.3em]"
              />
            </div>
            {toggleStepUpModal.error && (
              <p role="alert" className="text-xs text-red-600">
                {toggleStepUpModal.error}
              </p>
            )}
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setToggleStepUpModal(null)}
                className="h-10 px-4 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={busyId === toggleStepUpModal.account.id}
                className="h-10 px-4 rounded-lg bg-zinc-900 hover:bg-zinc-800 disabled:opacity-60 text-white text-xs font-semibold"
              >
                Confirmar
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
