import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertOctagon,
  Check,
  Copy,
  KeyRound,
  Link2,
  Lock,
  MailWarning,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Trash2,
  Unlock,
  UserCog,
} from 'lucide-react';
import { Modal } from '../../../components/common/Modal';
import { StatusBadge } from '../../../components/ui';
import { BRAND_CONFIG } from '../../../config/brand';
import { useAuth } from '../../../contexts/AuthContext';
import { useToast } from '../../../contexts/ToastContext';
import { ApiClientError } from '../../../services/apiClient';
import { storageService } from '../../../services/storageService';
import {
  FOUNDER_EMAIL,
  getUserRoleLabel,
  isFounderRole,
  type AdminAccountSummary,
  type SoberaniaSnapshot,
} from '../../../types';
import { validateEmail } from '../../../utils/validation';
import { ConfigDiagnosticsPanel } from './ConfigDiagnosticsPanel';
import { TestAdminsPanel } from './TestAdminsPanel';

function formatAuditDate(iso: string): string {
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

function getAccountStatusBadge(status: AdminAccountSummary['subscriptionStatus']) {
  switch (status) {
    case 'ATIVA':
      return { label: 'Ativa', tone: 'success' as const };
    case 'TRIAL':
      return { label: 'Trial', tone: 'warning' as const };
    case 'PENDENTE_PRIMEIRO_ACESSO':
      return { label: 'Aguardando 1º acesso', tone: 'neutral' as const };
    case 'ATRASADA':
      return { label: 'Pagamento atrasado', tone: 'danger' as const };
    case 'SUSPENSA':
      return { label: 'Bloqueada / Suspensa', tone: 'danger' as const };
    default:
      return { label: status || 'Indefinido', tone: 'neutral' as const };
  }
}

function getAuditActionMeta(action: string): {
  label: string;
  tone: 'success' | 'warning' | 'danger' | 'neutral';
} {
  switch (action) {
    case 'CREATE_MASTER_ADMIN':
      return { label: 'Novo Admin Mestre', tone: 'success' };
    case 'CREATE_CLIENT':
      return { label: 'Novo Cliente', tone: 'success' };
    case 'DELETE_MASTER_ADMIN':
    case 'DELETE_USER':
      return { label: 'Exclusão de Conta', tone: 'danger' };
    case 'EMERGENCY_LOCK':
      return { label: 'Bloqueio Emergencial', tone: 'danger' };
    case 'EMERGENCY_RECOVER':
      return { label: 'Recuperação Emergencial', tone: 'warning' };
    case 'SUSPEND_MASTER_ADMIN':
      return { label: 'Admin Suspenso', tone: 'warning' };
    case 'REACTIVATE_MASTER_ADMIN':
      return { label: 'Admin Reativado', tone: 'success' };
    case 'UPDATE_USER':
      return { label: 'Alteração de Conta', tone: 'neutral' };
    case 'LOGIN_FAILED':
      return { label: 'Senha Incorreta', tone: 'warning' };
    case 'LOGIN_LOCKED_ATTEMPTS':
      return { label: 'Bloqueio 3 Tentativas', tone: 'danger' };
    case 'PASSWORD_RESET_EMAIL_SENT':
      return { label: 'E-mail Redefinição Enviado', tone: 'neutral' };
    case 'PASSWORD_RESET_EMAIL_PENDING_CONFIG':
      return { label: 'E-mail Pendente Config.', tone: 'warning' };
    case 'PASSWORD_RESET_EMAIL_FAILED':
      return { label: 'Falha Envio E-mail', tone: 'danger' };
    case 'PASSWORD_CHANGED':
      return { label: 'Senha Alterada', tone: 'success' };
    case 'PASSWORD_RESET_COMPLETED':
      return { label: 'Senha Redefinida (Link)', tone: 'success' };
    case 'TOTP_ACTIVATED':
      return { label: '2FA Ativado', tone: 'success' };
    case 'TOTP_RECONFIGURED':
      return { label: '2FA Reconfigurado', tone: 'warning' };
    case 'TOTP_SETUP_DENIED_ALREADY_ENABLED':
      return { label: 'Ativação 2FA Bloqueada', tone: 'danger' };
    case 'ADMIN_RESET_2FA':
      return { label: 'Reset de 2FA (Admin)', tone: 'warning' };
    case 'REGENERATE_TEMP_PASSWORD':
      return { label: 'Nova Senha Temp (72h)', tone: 'warning' };
    case 'ADMIN_GENERATED_RESET_LINK':
      return { label: 'Link Manual Redefinição', tone: 'neutral' };
    case 'RECOVERY_CODE_USED':
      return { label: 'Código Recuperação Usado', tone: 'warning' };
    case 'RECOVERY_CODES_REGENERATED':
      return { label: 'Códigos Regenerados', tone: 'neutral' };
    case 'WEBHOOK_PROVISION_USER':
      return { label: 'Provisionamento Webhook', tone: 'success' };
    case 'COMPANY_SOFT_DELETED':
      return { label: 'Operação Excluída (30d)', tone: 'danger' };
    case 'COMPANY_RESTORED':
      return { label: 'Operação Restaurada', tone: 'success' };
    case 'COMPANY_PURGED':
      return { label: 'Expurgo Pós-30 Dias', tone: 'warning' };
    case 'COMPANY_IMMEDIATE_PURGED':
      return { label: 'Expurgo Imediato (Fundador)', tone: 'danger' };
    case 'CONFIG_DIAGNOSTICS_ACCESS_DENIED':
      return { label: 'Acesso Negado (Diagnóstico)', tone: 'danger' };
    case 'TRUSTED_DEVICE_CREATED':
      return { label: 'Dispositivo Confiável Criado', tone: 'success' };
    case 'TRUSTED_DEVICE_LOGIN':
      return { label: 'Login Dispositivo Confiável', tone: 'neutral' };
    case 'TRUSTED_DEVICE_REVOKED':
      return { label: 'Dispositivo Revogado', tone: 'warning' };
    case 'TRUSTED_DEVICES_REVOKED_ALL':
      return { label: 'Dispositivos Revogados (Todos)', tone: 'warning' };
    case 'TRUSTED_DEVICE_EXPIRED':
      return { label: 'Dispositivo Expirado', tone: 'neutral' };
    case 'TEST_ADMIN_CREATED':
      return { label: 'Admin Teste Criado', tone: 'success' };
    case 'TEST_ADMIN_RENEWED':
      return { label: 'Admin Teste Renovado', tone: 'neutral' };
    case 'TEST_DATA_GENERATED':
      return { label: 'Dados Teste PF/PJ Gerados', tone: 'success' };
    case 'TEST_DATA_RECREATED':
      return { label: 'Dados Teste PF/PJ Recriados', tone: 'warning' };
    case 'TEST_DATA_DELETED':
      return { label: 'Dados Teste PF/PJ Apagados', tone: 'warning' };
    case 'TEST_DATA_ACCESS_DENIED':
      return { label: 'Acesso Negado (Dados Teste)', tone: 'danger' };
    case 'TEST_ADMIN_DEACTIVATED':
      return { label: 'Admin Teste Desativado', tone: 'warning' };
    case 'TEST_ADMIN_REACTIVATED':
      return { label: 'Admin Teste Reativado', tone: 'success' };
    case 'TEST_ADMIN_DELETED':
      return { label: 'Admin Teste Excluído', tone: 'danger' };
    case 'TEST_ADMIN_TEMP_PASSWORD_REGENERATED':
      return { label: 'Nova Senha (Admin Teste)', tone: 'warning' };
    case 'TEST_ADMIN_LOGIN':
      return { label: 'Login Admin Teste', tone: 'neutral' };
    case 'TEST_ADMINS_ACCESS_DENIED':
      return { label: 'Acesso Negado (Admin Teste)', tone: 'danger' };
    case 'SOVEREIGNTY_ACCESS_DENIED':
      return { label: 'Acesso Negado (Soberania)', tone: 'danger' };
    default:
      return { label: action, tone: 'neutral' };
  }
}

export function SoberaniaFundadorTab() {
  const { user } = useAuth();
  const { showToast } = useToast();

  const isFounder = isFounderRole(user?.role, user?.email);

  const [snapshot, setSnapshot] = useState<SoberaniaSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyActionId, setBusyActionId] = useState<string | null>(null);

  const DEFAULT_MASTER_ADMIN_EMAIL = 'adm2.adm@buffetech.com.br';

  // Create Master Admin modal (real full master_admin, never test)
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [masterName, setMasterName] = useState('');
  const [masterEmail, setMasterEmail] = useState(DEFAULT_MASTER_ADMIN_EMAIL);
  const [masterPhone, setMasterPhone] = useState('');
  const [createConfirmed, setCreateConfirmed] = useState(false);
  const [createStepUpTotp, setCreateStepUpTotp] = useState('');
  const [createError, setCreateError] = useState<string | null>(null);
  const [creatingMaster, setCreatingMaster] = useState(false);
  const [inventoryRefreshKey, setInventoryRefreshKey] = useState(0);

  // Generated credentials / recovery credentials / one-time reset link modal
  const [credentialsModal, setCredentialsModal] = useState<{
    title: string;
    subtitle: string;
    email: string;
    secretLabel: string;
    password: string;
  } | null>(null);
  const [copiedCreds, setCopiedCreds] = useState(false);

  // Inline confirmation modal (no window.confirm)
  const [confirmModal, setConfirmModal] = useState<{
    type:
      | 'DELETE_MASTER'
      | 'EMERGENCY_LOCK'
      | 'EMERGENCY_RECOVER'
      | 'RESET_2FA'
      | 'REGENERATE_TEMP_PASSWORD'
      | 'TOGGLE_MASTER';
    account: AdminAccountSummary;
    reason: string;
    confirmed?: boolean;
    typedEmail?: string;
    totpCode?: string;
    requireTotp?: boolean;
  } | null>(null);

  // Emergency list search
  const [accountSearch, setAccountSearch] = useState('');

  const loadSnapshot = useCallback(async () => {
    if (!isFounder) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await storageService.getFounderSovereignty();
      setSnapshot(data);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Não foi possível carregar o painel de Soberania do Fundador.'
      );
    } finally {
      setLoading(false);
    }
  }, [isFounder]);

  useEffect(() => {
    loadSnapshot();
  }, [loadSnapshot]);

  const filteredEmergencyAccounts = useMemo(() => {
    if (!snapshot) return [];
    const q = accountSearch.trim().toLowerCase();
    return snapshot.allAccounts.filter((acc) => {
      if (acc.role === 'founder' || acc.email.toLowerCase() === FOUNDER_EMAIL) return false;
      if (!q) return true;
      return `${acc.name} ${acc.email} ${acc.companyName || ''} ${acc.tenantId}`
        .toLowerCase()
        .includes(q);
    });
  }, [snapshot, accountSearch]);

  if (!isFounder) {
    return (
      <section className="bg-white border border-red-200 rounded-2xl p-8 text-center space-y-3">
        <div className="w-12 h-12 rounded-xl bg-red-50 text-red-600 flex items-center justify-center mx-auto">
          <ShieldAlert className="w-6 h-6" aria-hidden="true" />
        </div>
        <h2 className="text-lg font-semibold text-slate-900">
          Acesso Exclusivo do Fundador
        </h2>
        <p className="text-sm text-slate-600 max-w-lg mx-auto leading-relaxed">
          Esta seção é restrita à conta fundadora imutável da plataforma {BRAND_CONFIG.name} e
          possui validação estrita no servidor (HTTP 403).
        </p>
      </section>
    );
  }

  const openCreateMasterModal = () => {
    setCreateError(null);
    setMasterName('');
    setMasterEmail(DEFAULT_MASTER_ADMIN_EMAIL);
    setMasterPhone('');
    setCreateConfirmed(false);
    setCreateStepUpTotp('');
    setCreateModalOpen(true);
  };

  const handleCreateMasterAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    if (masterName.trim().length < 2) {
      setCreateError('Informe o nome completo do administrador.');
      return;
    }
    if (!validateEmail(masterEmail)) {
      setCreateError('Informe um e-mail válido.');
      return;
    }
    if (!createConfirmed) {
      setCreateError('Marque a confirmação reforçada antes de criar o master_admin.');
      return;
    }

    const cleanCreateTotp = createStepUpTotp.replace(/\D/g, '');
    if (cleanCreateTotp.length !== 6) {
      setCreateError('Informe o código atual de 6 dígitos do Google Authenticator do Fundador.');
      return;
    }

    setCreatingMaster(true);
    try {
      const submittedEmail = masterEmail.trim().toLowerCase();
      const result = await storageService.createMasterAdmin({
        name: masterName.trim(),
        email: submittedEmail,
        phone: masterPhone.trim() || undefined,
        isTest: false,
        confirmed: true,
        totpCode: cleanCreateTotp,
      });
      setCreateModalOpen(false);
      setMasterName('');
      setMasterEmail(DEFAULT_MASTER_ADMIN_EMAIL);
      setMasterPhone('');
      setCreateConfirmed(false);
      setCreateStepUpTotp('');
      setCopiedCreds(false);
      setCredentialsModal({
        title: 'Novo master_admin completo provisionado',
        subtitle:
          'Envie esta senha temporária (válida por 72h, uso único) por canal seguro. Esta é a única exibição. O primeiro acesso exigirá troca de senha (12+ caracteres) e ativação do próprio Google Authenticator.',
        email: submittedEmail,
        secretLabel: 'Senha temporária (72h, uso único)',
        password: result.provisionalPassword,
      });
      showToast('master_admin criado com sucesso', { variant: 'success' });
      await loadSnapshot();
      setInventoryRefreshKey((k) => k + 1);
    } catch (err) {
      setCreateError(
        err instanceof Error ? err.message : 'Não foi possível criar o master_admin.'
      );
    } finally {
      setCreatingMaster(false);
    }
  };

  const handleToggleMasterStatus = async (account: AdminAccountSummary) => {
    const nextStatus = account.subscriptionStatus === 'SUSPENSA' ? 'ATIVA' : 'SUSPENSA';
    setBusyActionId(account.id);
    try {
      await storageService.toggleMasterAdminStatus(account.id);
      showToast(
        nextStatus === 'SUSPENSA'
          ? `Admin Mestre ${account.name} desativado e sessões revogadas`
          : `Admin Mestre ${account.name} reativado`,
        { variant: nextStatus === 'SUSPENSA' ? 'warning' : 'success' }
      );
      await loadSnapshot();
      setInventoryRefreshKey((k) => k + 1);
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'TOTP_STEP_UP_REQUIRED') {
        setConfirmModal({
          type: 'TOGGLE_MASTER',
          account,
          reason: '',
          totpCode: '',
          requireTotp: true,
        });
        return;
      }
      showToast(
        err instanceof Error ? err.message : 'Falha ao atualizar status do Admin Mestre.',
        { variant: 'error' }
      );
    } finally {
      setBusyActionId(null);
    }
  };

  const handleSecurityQuickAction = async (
    account: AdminAccountSummary,
    action: 'REGENERATE_TEMP_PASSWORD' | 'GENERATE_RESET_LINK'
  ) => {
    setBusyActionId(account.id);
    setCopiedCreds(false);
    try {
      const res = await storageService.sovereigntySecurityAction(account.id, action);
      if (action === 'REGENERATE_TEMP_PASSWORD' && res.provisionalPassword) {
        setCredentialsModal({
          title: 'Nova Senha Temporária Gerada (72h)',
          subtitle:
            'A senha anterior foi invalidada e todas as sessões foram revogadas. Exibição única.',
          email: account.email,
          secretLabel: 'Senha temporária (uso único)',
          password: res.provisionalPassword,
        });
      } else if (action === 'GENERATE_RESET_LINK' && res.resetUrl) {
        setCredentialsModal({
          title: 'Link Manual de Redefinição de Senha (30 min)',
          subtitle:
            'Envie este link de uso único ao usuário. O Google Authenticator continuará obrigatório no login.',
          email: account.email,
          secretLabel: 'Link de redefinição',
          password: res.resetUrl,
        });
      }
      await loadSnapshot();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Não foi possível concluir a ação de segurança.',
        { variant: 'error' }
      );
    } finally {
      setBusyActionId(null);
    }
  };

  const handleConfirmAction = async () => {
    if (!confirmModal) return;
    const { type, account } = confirmModal;
    const needsStrictConfirm = type === 'DELETE_MASTER' || type === 'REGENERATE_TEMP_PASSWORD';
    if (type === 'DELETE_MASTER') {
      if ((confirmModal.typedEmail || '').trim().toLowerCase() !== account.email.toLowerCase()) {
        showToast('Digite exatamente o e-mail do Admin Mestre para confirmar a exclusão.', {
          variant: 'error',
        });
        return;
      }
    }
    if (needsStrictConfirm && !confirmModal.confirmed) {
      showToast('Marque a confirmação reforçada antes de continuar.', { variant: 'error' });
      return;
    }
    const cleanTotp = (confirmModal.totpCode || '').replace(/\D/g, '');
    if ((confirmModal.requireTotp || needsStrictConfirm) && cleanTotp.length !== 6) {
      showToast('Informe o código atual de 6 dígitos do Google Authenticator do Fundador.', {
        variant: 'error',
      });
      return;
    }
    const totpArg = cleanTotp.length === 6 ? cleanTotp : undefined;
    setBusyActionId(account.id);
    try {
      if (type === 'DELETE_MASTER') {
        await storageService.deleteMasterAdmin(account.id, totpArg, true);
        showToast(`Admin Mestre ${account.email} removido permanentemente`, { variant: 'info' });
      } else if (type === 'TOGGLE_MASTER') {
        const nextStatus = account.subscriptionStatus === 'SUSPENSA' ? 'ATIVA' : 'SUSPENSA';
        await storageService.toggleMasterAdminStatus(account.id, totpArg);
        showToast(
          nextStatus === 'SUSPENSA'
            ? `Admin Mestre ${account.name} desativado e sessões revogadas`
            : `Admin Mestre ${account.name} reativado`,
          { variant: nextStatus === 'SUSPENSA' ? 'warning' : 'success' }
        );
      } else if (type === 'REGENERATE_TEMP_PASSWORD') {
        const result = await storageService.sovereigntySecurityAction(
          account.id,
          'REGENERATE_TEMP_PASSWORD',
          totpArg,
          true
        );
        if (result.provisionalPassword) {
          setCopiedCreds(false);
          setCredentialsModal({
            title: 'Nova Senha Temporária Gerada (72h)',
            subtitle:
              'Sessões, dispositivos confiáveis, Google Authenticator e códigos de recuperação anteriores foram revogados. A conta passará pelo primeiro acesso completo novamente.',
            email: account.email,
            secretLabel: 'Nova senha temporária (72h, uso único)',
            password: result.provisionalPassword,
          });
        }
        showToast(`Nova senha temporária emitida para ${account.email}`, { variant: 'warning' });
      } else if (type === 'EMERGENCY_LOCK') {
        await storageService.emergencyLockAccount(account.id, totpArg);
        showToast(`Conta ${account.email} bloqueada e tokens revogados`, { variant: 'warning' });
      } else if (type === 'RESET_2FA') {
        const result = await storageService.sovereigntySecurityAction(
          account.id,
          'RESET_2FA',
          totpArg
        );
        if (result.provisionalPassword) {
          setCopiedCreds(false);
          setCredentialsModal({
            title: '2FA Resetado — Novo Primeiro Acesso Obrigatório',
            subtitle:
              'O Google Authenticator anterior foi removido e todas as sessões foram revogadas. A conta exigirá esta senha temporária (72h), troca obrigatória de senha e nova ativação do Authenticator.',
            email: account.email,
            secretLabel: 'Nova senha temporária (72h, uso único)',
            password: result.provisionalPassword,
          });
        }
        showToast(
          `2FA de ${account.email} resetado; novo primeiro acesso obrigatório emitido`,
          { variant: 'warning' }
        );
      } else if (type === 'EMERGENCY_RECOVER') {
        const result = await storageService.emergencyRecoverAccount(account.id, totpArg);
        setCopiedCreds(false);
        setCredentialsModal({
          title: 'Conta Recuperada em Modo Emergencial',
          subtitle:
            'A conta foi reativada, todas as sessões anteriores foram invalidadas e uma nova senha temporária (72h) foi emitida.',
          email: account.email,
          secretLabel: 'Senha temporária (72h)',
          password: result.recoveryPassword,
        });
        showToast(`Conta ${account.email} recuperada com nova senha temporária`, {
          variant: 'success',
        });
      }
      setConfirmModal(null);
      await loadSnapshot();
      setInventoryRefreshKey((k) => k + 1);
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'TOTP_STEP_UP_REQUIRED') {
        setConfirmModal((prev) => (prev ? { ...prev, requireTotp: true } : null));
      }
      showToast(
        err instanceof Error ? err.message : 'Não foi possível concluir a ação administrativa.',
        { variant: 'error' }
      );
    } finally {
      setBusyActionId(null);
    }
  };

  const handleCopyCredentials = async () => {
    if (!credentialsModal) return;
    const text = `${credentialsModal.title} — ${BRAND_CONFIG.name}\nE-mail: ${credentialsModal.email}\n${credentialsModal.secretLabel}: ${credentialsModal.password}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCreds(true);
      showToast('Credenciais copiadas para a área de transferência', { variant: 'info' });
    } catch {
      showToast('Copie as informações exibidas na tela', { variant: 'info' });
    }
  };

  return (
    <div className="space-y-6">
      {/* Founder Immutability Guarantee Banner */}
      <section className="bg-zinc-950 text-white rounded-2xl p-6 border border-amber-500/30 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-400 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-lg sm:text-xl font-semibold text-white">
                Soberania do Fundador {BRAND_CONFIG.name}
              </h2>
              <p className="text-xs sm:text-sm text-zinc-300 mt-1 max-w-2xl leading-relaxed">
                A conta fundadora (<span className="font-mono text-amber-300">{snapshot?.founder?.email || FOUNDER_EMAIL}</span>) possui
                imunidade absoluta no backend: nenhum Admin Mestre ou webhook pode excluí-la,
                suspendê-la, rebaixar seu perfil ou alterar suas credenciais.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={loadSnapshot}
              disabled={loading}
              className="h-10 px-3.5 rounded-lg border border-zinc-700 hover:bg-zinc-900 text-zinc-200 text-xs font-medium inline-flex items-center gap-1.5 transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
              Atualizar
            </button>
            <button
              type="button"
              onClick={openCreateMasterModal}
              className="h-10 px-4 rounded-lg bg-amber-500 hover:bg-amber-600 text-zinc-950 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              Criar master_admin
            </button>
          </div>
        </div>

        {snapshot?.founder && (
          <div className="pt-4 border-t border-zinc-800 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
            <div>
              <span className="text-zinc-400 block">Titular Fundador</span>
              <span className="font-semibold text-white mt-0.5 block">{snapshot.founder.name}</span>
            </div>
            <div>
              <span className="text-zinc-400 block">Tenant Isolado</span>
              <span className="font-mono text-zinc-200 mt-0.5 block">{snapshot.founder.tenantId}</span>
            </div>
            <div>
              <span className="text-zinc-400 block">Admins Mestres Delegados</span>
              <span className="font-mono text-amber-400 font-semibold mt-0.5 block">
                {snapshot.masterAdmins.length} conta(s)
              </span>
            </div>
          </div>
        )}
      </section>

      {error && (
        <div
          role="alert"
          className="p-4 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700"
        >
          {error}
        </div>
      )}

      {snapshot?.emailDeliveryStatus &&
        (!snapshot.emailDeliveryStatus.emailConfigured ||
          snapshot.emailDeliveryStatus.pendingCount > 0) && (
          <div
            role="status"
            className="p-4 rounded-xl bg-amber-50 border border-amber-300 flex items-start gap-3 text-xs text-amber-950"
          >
            <MailWarning className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-1">
              <p className="font-semibold">
                Envio automático de e-mails de redefinição pendente de configuração (EMAIL_API_KEY /
                EMAIL_FROM)
              </p>
              <p className="text-amber-900/90 leading-relaxed">
                Enquanto o serviço transacional do domínio buffetech.com.br não estiver configurado,
                solicitações de troca por e-mail ficam registradas como pendentes (
                {snapshot.emailDeliveryStatus.pendingCount} pendente(s)) e você pode gerar um link
                manual de 30 minutos na tabela abaixo.
              </p>
            </div>
          </div>
        )}

      {loading && !snapshot ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-8 space-y-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-12 rounded-lg bg-slate-100" />
          ))}
        </div>
      ) : (
        <>
          {/* Environment Configuration Diagnostics (Founder-only, zero secrets) */}
          <ConfigDiagnosticsPanel diagnostics={snapshot?.configDiagnostics} />

          {/* Founder-only Test Admin Users & Admin Inventory */}
          <TestAdminsPanel
            refreshKey={inventoryRefreshKey}
            onChanged={loadSnapshot}
            onOpenCreateMasterAdmin={openCreateMasterModal}
          />

          {/* Master Admins Management */}
          <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <UserCog className="w-5 h-5 text-amber-600 shrink-0" aria-hidden="true" />
                <div>
                  <h3 className="text-base font-semibold text-slate-900">
                    Administradores Mestres (<span className="font-mono text-xs">master_admin</span>)
                  </h3>
                  <p className="text-xs text-slate-500">
                    Operam a gestão de clientes e mentoria sem permissão para alterar o Fundador ou criar outros administradores.
                  </p>
                </div>
              </div>
              <span className="font-mono tabular-nums text-xs font-semibold text-slate-600">
                {snapshot?.masterAdmins.length || 0} ativo(s)/cadastrado(s)
              </span>
            </div>

            {!snapshot || snapshot.masterAdmins.length === 0 ? (
              <div className="p-8 text-center space-y-2">
                <p className="text-sm font-medium text-slate-700">
                  Nenhum Admin Mestre secundário cadastrado
                </p>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  Apenas sua conta de Fundador tem acesso administrativo hoje. Clique em &quot;Criar Novo Admin Mestre&quot; quando desejar delegar operação.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {snapshot.masterAdmins.map((admin) => {
                  const st = getAccountStatusBadge(admin.subscriptionStatus);
                  const isSuspended = admin.subscriptionStatus === 'SUSPENSA';
                  const isBusy = busyActionId === admin.id;
                  return (
                    <div
                      key={admin.id}
                      className="px-6 py-4 flex flex-col md:flex-row md:items-center justify-between gap-4"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-sm font-semibold text-slate-900">{admin.name}</p>
                          <StatusBadge label={st.label} tone={st.tone} />
                          <span
                            className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${
                              admin.totpEnabled
                                ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                                : 'bg-amber-50 border-amber-200 text-amber-800'
                            }`}
                          >
                            {admin.totpEnabled ? '2FA Ativo' : '2FA Pendente'}
                          </span>
                          {admin.isTest && (
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded border bg-slate-100 border-slate-300 text-slate-700">
                              Conta de Teste
                            </span>
                          )}
                        </div>
                        <p className="text-xs font-mono text-slate-500 break-all">
                          {admin.email} · tenant: {admin.tenantId}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            setConfirmModal({
                              type: 'REGENERATE_TEMP_PASSWORD',
                              account: admin,
                              reason: '',
                              confirmed: false,
                              totpCode: '',
                              requireTotp: true,
                            })
                          }
                          className="h-9 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                        >
                          <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                          Nova senha
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleToggleMasterStatus(admin)}
                          className={`h-9 px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-50 ${
                            isSuspended
                              ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                              : 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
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
                            setConfirmModal({
                              type: 'DELETE_MASTER',
                              account: admin,
                              reason: '',
                              typedEmail: '',
                              confirmed: false,
                              totpCode: '',
                              requireTotp: true,
                            })
                          }
                          className="h-9 px-3 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-50"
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

          {/* Emergency Lock & Recovery Panel */}
          <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <AlertOctagon className="w-5 h-5 text-red-600 shrink-0" aria-hidden="true" />
                <div>
                  <h3 className="text-base font-semibold text-slate-900">
                    Bloqueio &amp; Recuperação de Emergência
                  </h3>
                  <p className="text-xs text-slate-500">
                    Revogue sessões JWT imediatamente, resete 2FA, reemita senha temporária (72h) ou gere link manual de redefinição (30m) para qualquer conta não-fundadora.
                  </p>
                </div>
              </div>

              <div className="relative w-full lg:w-72">
                <Search
                  className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={accountSearch}
                  onChange={(e) => setAccountSearch(e.target.value)}
                  placeholder="Filtrar conta ou tenant..."
                  aria-label="Filtrar contas para ação emergencial"
                  className="w-full h-9 pl-9 pr-3 rounded-lg border border-slate-200 text-xs text-slate-900 placeholder:text-slate-400"
                />
              </div>
            </div>

            {filteredEmergencyAccounts.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                Nenhuma conta secundária encontrada para gestão emergencial.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                      <th className="py-3 px-6">Conta &amp; Tenant</th>
                      <th className="py-3 px-4">Perfil</th>
                      <th className="py-3 px-4">Status &amp; 2FA</th>
                      <th className="py-3 px-6 text-right">Ações de Emergência</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {filteredEmergencyAccounts.map((acc) => {
                      const st = getAccountStatusBadge(acc.subscriptionStatus);
                      const isBusy = busyActionId === acc.id;
                      return (
                        <tr key={acc.id} className="hover:bg-slate-50/70">
                          <td className="py-3.5 px-6">
                            <div className="flex items-center gap-2">
                              <p className="font-semibold text-slate-900 text-sm">{acc.name}</p>
                              {acc.isTest && (
                                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded border bg-slate-100 border-slate-300 text-slate-700">
                                  Teste
                                </span>
                              )}
                            </div>
                            <p className="font-mono text-[11px] text-slate-500 mt-0.5">
                              {acc.email} · {acc.tenantId}
                            </p>
                          </td>
                          <td className="py-3.5 px-4 whitespace-nowrap text-slate-700 font-medium">
                            {getUserRoleLabel(acc.role, acc.email)}
                          </td>
                          <td className="py-3.5 px-4 whitespace-nowrap">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <StatusBadge label={st.label} tone={st.tone} />
                              <span
                                className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${
                                  acc.totpEnabled
                                    ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                                    : 'bg-amber-50 border-amber-200 text-amber-800'
                                }`}
                              >
                                {acc.totpEnabled ? '2FA Ativo' : '2FA Pendente'}
                              </span>
                            </div>
                          </td>
                          <td className="py-3.5 px-6 text-right whitespace-nowrap">
                            <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  setConfirmModal({
                                    type: 'RESET_2FA',
                                    account: acc,
                                    reason: '',
                                  })
                                }
                                className="h-8 px-2.5 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 disabled:opacity-40 text-amber-900 text-xs font-semibold inline-flex items-center gap-1"
                              >
                                <ShieldOff className="w-3.5 h-3.5" aria-hidden="true" />
                                Resetar 2FA
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  handleSecurityQuickAction(acc, 'GENERATE_RESET_LINK')
                                }
                                className="h-8 px-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 text-slate-700 text-xs font-semibold inline-flex items-center gap-1"
                              >
                                <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
                                Link 30m
                              </button>
                              <button
                                type="button"
                                disabled={isBusy || acc.subscriptionStatus === 'SUSPENSA'}
                                onClick={() =>
                                  setConfirmModal({
                                    type: 'EMERGENCY_LOCK',
                                    account: acc,
                                    reason: '',
                                  })
                                }
                                className="h-8 px-2.5 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 disabled:opacity-40 text-red-700 text-xs font-semibold inline-flex items-center gap-1"
                              >
                                <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                                Bloquear
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  setConfirmModal({
                                    type: 'EMERGENCY_RECOVER',
                                    account: acc,
                                    reason: '',
                                  })
                                }
                                className="h-8 px-2.5 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 disabled:opacity-40 text-emerald-800 text-xs font-semibold inline-flex items-center gap-1"
                              >
                                <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                                Recuperar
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

          {/* Immutable Admin Audit Logs */}
          <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Log de Auditoria de Ações Administrativas
                </h3>
                <p className="text-xs text-slate-500">
                  Registro cronológico de criação, suspensão, exclusão, bloqueios e recuperações realizados na plataforma.
                </p>
              </div>
              <span className="font-mono tabular-nums text-xs text-slate-500">
                {snapshot?.auditLogs.length || 0} registro(s)
              </span>
            </div>

            {!snapshot || snapshot.auditLogs.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                Nenhuma ação administrativa registrada ainda.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                      <th className="py-3 px-6">Data / Hora</th>
                      <th className="py-3 px-4">Ação</th>
                      <th className="py-3 px-4">Autor</th>
                      <th className="py-3 px-4">Alvo</th>
                      <th className="py-3 px-6">Detalhe</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {snapshot.auditLogs.map((entry) => {
                      const meta = getAuditActionMeta(entry.action);
                      return (
                        <tr key={entry.id} className="hover:bg-slate-50/60">
                          <td className="py-3 px-6 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                            {formatAuditDate(entry.createdAt)}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <StatusBadge label={meta.label} tone={meta.tone} />
                          </td>
                          <td className="py-3 px-4">
                            <p className="font-mono text-slate-800">{entry.actorEmail}</p>
                            <p className="text-[11px] text-slate-400">
                              {getUserRoleLabel(entry.actorRole, entry.actorEmail)}
                            </p>
                          </td>
                          <td className="py-3 px-4 font-mono text-slate-700">
                            {entry.targetEmail || entry.targetUserId || '—'}
                          </td>
                          <td className="py-3 px-6 text-slate-600 max-w-xs">{entry.detail}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      {/* Create Master Admin Modal */}
      <Modal
        open={createModalOpen}
        title="Criar master_admin"
        description="Provisiona uma conta master_admin completa (sem marca de teste e sem validade). Mantém intactas as travas exclusivas do Fundador (imunidade, diagnóstico de ambiente e expurgo imediato)."
        onClose={() => setCreateModalOpen(false)}
      >
        <form onSubmit={handleCreateMasterAdmin} className="space-y-4" noValidate>
          <div>
            <label
              htmlFor="master-admin-name"
              className="block text-xs font-medium text-slate-700 mb-1.5"
            >
              Nome completo
            </label>
            <input
              id="master-admin-name"
              type="text"
              value={masterName}
              onChange={(e) => setMasterName(e.target.value)}
              placeholder="Ex: Administrador 2 BuffeTech"
              className="w-full h-10 px-3.5 rounded-lg border border-slate-300 text-sm text-slate-900"
            />
          </div>

          <div>
            <label
              htmlFor="master-admin-email"
              className="block text-xs font-medium text-slate-700 mb-1.5"
            >
              E-mail corporativo (editável)
            </label>
            <input
              id="master-admin-email"
              type="email"
              value={masterEmail}
              onChange={(e) => setMasterEmail(e.target.value)}
              placeholder="adm2.adm@buffetech.com.br"
              className="w-full h-10 px-3.5 rounded-lg border border-slate-300 text-sm text-slate-900 font-mono"
            />
          </div>

          <div>
            <label
              htmlFor="master-admin-phone"
              className="block text-xs font-medium text-slate-700 mb-1.5"
            >
              Telefone / WhatsApp (opcional)
            </label>
            <input
              id="master-admin-phone"
              type="tel"
              value={masterPhone}
              onChange={(e) => setMasterPhone(e.target.value)}
              placeholder="(11) 99999-9999"
              className="w-full h-10 px-3.5 rounded-lg border border-slate-300 text-sm text-slate-900"
            />
          </div>

          <label className="flex items-start gap-2.5 p-3 rounded-lg border border-amber-200 bg-amber-50/70 cursor-pointer text-xs text-amber-950">
            <input
              type="checkbox"
              checked={createConfirmed}
              onChange={(e) => setCreateConfirmed(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-amber-400 text-amber-600 focus:ring-amber-500"
            />
            <span>
              Confirmo a criação deste novo <span className="font-mono font-semibold">master_admin</span> completo,
              com senha temporária única (72h) gerada pelo servidor e obrigatoriedade de troca de senha e Google Authenticator próprio no primeiro acesso.
            </span>
          </label>

          <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 space-y-1.5">
            <label
              htmlFor="master-admin-create-totp"
              className="block text-xs font-semibold text-amber-950"
            >
              Código atual do Google Authenticator do Fundador (6 dígitos)
            </label>
            <input
              id="master-admin-create-totp"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={createStepUpTotp}
              onChange={(e) =>
                setCreateStepUpTotp(e.target.value.replace(/\D/g, '').slice(0, 6))
              }
              placeholder="000000"
              className="w-full h-10 px-3.5 rounded-lg border border-amber-300 bg-white font-mono text-base tracking-[0.3em]"
            />
          </div>

          {createError && (
            <div
              role="alert"
              className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700"
            >
              {createError}
            </div>
          )}

          <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setCreateModalOpen(false)}
              className="h-10 px-4 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={creatingMaster || !createConfirmed}
              className="h-10 px-5 rounded-lg bg-zinc-950 hover:bg-zinc-800 disabled:opacity-60 text-amber-400 text-xs font-semibold"
            >
              {creatingMaster ? 'Provisionando...' : 'Criar master_admin'}
            </button>
          </div>
        </form>
      </Modal>

      {/* One-time Credentials Display Modal */}
      <Modal
        open={Boolean(credentialsModal)}
        title={credentialsModal?.title || ''}
        description={credentialsModal?.subtitle || ''}
        onClose={() => setCredentialsModal(null)}
      >
        {credentialsModal && (
          <div className="space-y-5">
            <div className="p-5 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-3">
              <div className="flex items-center gap-2 text-emerald-800 font-semibold text-sm">
                <KeyRound className="w-4 h-4 shrink-0" aria-hidden="true" />
                Informação gerada com segurança (exibição única)
              </div>
              <dl className="bg-white border border-emerald-200/80 rounded-lg p-4 space-y-2 text-xs">
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500">E-mail:</dt>
                  <dd className="font-mono text-slate-900">{credentialsModal.email}</dd>
                </div>
                <div className="space-y-1">
                  <dt className="text-slate-500">{credentialsModal.secretLabel}:</dt>
                  <dd className="font-mono font-semibold text-amber-700 break-all">
                    {credentialsModal.password}
                  </dd>
                </div>
              </dl>
            </div>

            <div className="flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={handleCopyCredentials}
                className="h-10 px-4 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-2"
              >
                {copiedCreds ? (
                  <Check className="w-4 h-4 text-emerald-600" aria-hidden="true" />
                ) : (
                  <Copy className="w-4 h-4" aria-hidden="true" />
                )}
                {copiedCreds ? 'Copiado' : 'Copiar'}
              </button>
              <button
                type="button"
                onClick={() => setCredentialsModal(null)}
                className="h-10 px-5 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-semibold"
              >
                Concluir
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Emergency / Deletion / 2FA Reset / Temp Password Confirmation Modal */}
      <Modal
        open={Boolean(confirmModal)}
        title={
          confirmModal?.type === 'DELETE_MASTER'
            ? 'Confirmar Exclusão de Admin Mestre'
            : confirmModal?.type === 'TOGGLE_MASTER'
              ? confirmModal.account.subscriptionStatus === 'SUSPENSA'
                ? 'Confirmar Reativação de Admin Mestre'
                : 'Confirmar Desativação de Admin Mestre'
              : confirmModal?.type === 'REGENERATE_TEMP_PASSWORD'
                ? 'Gerar Nova Senha Temporária (Admin Mestre)'
                : confirmModal?.type === 'EMERGENCY_LOCK'
                  ? 'Confirmar Bloqueio de Emergência'
                  : confirmModal?.type === 'RESET_2FA'
                    ? 'Confirmar Reset de 2FA (Google Authenticator)'
                    : 'Confirmar Recuperação de Emergência'
        }
        description={
          confirmModal
            ? `Conta alvo: ${confirmModal.account.name} (${confirmModal.account.email})`
            : ''
        }
        onClose={() => setConfirmModal(null)}
      >
        {confirmModal && (
          <div className="space-y-4">
            <p className="text-xs text-slate-600 leading-relaxed">
              {confirmModal.type === 'DELETE_MASTER'
                ? 'Esta ação remove permanentemente este Administrador Mestre, revoga todos os dispositivos confiáveis e registra o evento no log de auditoria.'
                : confirmModal.type === 'TOGGLE_MASTER'
                  ? confirmModal.account.subscriptionStatus === 'SUSPENSA'
                    ? 'Informe o código atual de 6 dígitos do Google Authenticator do Fundador para reativar este Administrador Mestre.'
                    : 'Informe o código atual de 6 dígitos do Google Authenticator do Fundador para desativar este Administrador Mestre e revogar todas as sessões e dispositivos confiáveis.'
                  : confirmModal.type === 'REGENERATE_TEMP_PASSWORD'
                    ? 'Todas as sessões ativas, dispositivos confiáveis, Google Authenticator e códigos de recuperação anteriores serão invalidados e uma nova senha temporária de 72h será emitida, forçando novo primeiro acesso completo.'
                    : confirmModal.type === 'EMERGENCY_LOCK'
                      ? 'A conta será suspensa imediatamente e todas as sessões JWT ativas serão revogadas pelo servidor.'
                      : confirmModal.type === 'RESET_2FA'
                        ? 'O segredo TOTP e os códigos de recuperação atuais serão removidos e todas as sessões ativas serão encerradas. No próximo login, o usuário deverá configurar um novo Google Authenticator.'
                        : 'A conta será reativada, todas as sessões antigas serão encerradas e uma nova senha temporária (72h) será gerada com troca obrigatória.'}
            </p>

            {confirmModal.type === 'DELETE_MASTER' && (
              <div>
                <label
                  htmlFor="confirm-delete-master-email"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Digite o e-mail do Admin Mestre para confirmar ({confirmModal.account.email})
                </label>
                <input
                  id="confirm-delete-master-email"
                  type="email"
                  value={confirmModal.typedEmail || ''}
                  onChange={(e) =>
                    setConfirmModal((prev) =>
                      prev ? { ...prev, typedEmail: e.target.value } : null
                    )
                  }
                  placeholder={confirmModal.account.email}
                  className="w-full h-10 px-3.5 rounded-lg border border-slate-300 text-sm text-slate-900"
                />
              </div>
            )}

            {(confirmModal.type === 'DELETE_MASTER' ||
              confirmModal.type === 'REGENERATE_TEMP_PASSWORD') && (
              <label
                className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer text-xs ${
                  confirmModal.type === 'DELETE_MASTER'
                    ? 'bg-red-50 border-red-200 text-red-900'
                    : 'bg-amber-50 border-amber-200 text-amber-950'
                }`}
              >
                <input
                  type="checkbox"
                  checked={Boolean(confirmModal.confirmed)}
                  onChange={(e) =>
                    setConfirmModal((prev) =>
                      prev ? { ...prev, confirmed: e.target.checked } : null
                    )
                  }
                  className="mt-0.5 h-4 w-4 rounded"
                />
                <span>
                  {confirmModal.type === 'DELETE_MASTER'
                    ? 'Estou ciente de que a exclusão deste master_admin é permanente e irreversível.'
                    : 'Confirmo a revogação de sessões, dispositivos confiáveis e Authenticator atual deste master_admin.'}
                </span>
              </label>
            )}

            {confirmModal.type === 'EMERGENCY_LOCK' && (
              <div>
                <label
                  htmlFor="emergency-lock-reason"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Motivo do bloqueio (registrado em auditoria)
                </label>
                <input
                  id="emergency-lock-reason"
                  type="text"
                  value={confirmModal.reason}
                  onChange={(e) =>
                    setConfirmModal((prev) => (prev ? { ...prev, reason: e.target.value } : null))
                  }
                  placeholder="Ex: Suspeita de acesso indevido ou desligamento"
                  className="w-full h-10 px-3.5 rounded-lg border border-slate-300 text-sm text-slate-900"
                />
              </div>
            )}

            {(confirmModal.requireTotp ||
              confirmModal.type === 'DELETE_MASTER' ||
              confirmModal.type === 'REGENERATE_TEMP_PASSWORD') && (
              <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 space-y-1.5">
                <label
                  htmlFor="confirm-modal-stepup-totp"
                  className="block text-xs font-semibold text-amber-950"
                >
                  Código atual do Google Authenticator do Fundador (6 dígitos)
                </label>
                <input
                  id="confirm-modal-stepup-totp"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={confirmModal.totpCode || ''}
                  onChange={(e) =>
                    setConfirmModal((prev) =>
                      prev
                        ? { ...prev, totpCode: e.target.value.replace(/\D/g, '').slice(0, 6) }
                        : null
                    )
                  }
                  placeholder="000000"
                  className="w-full h-10 px-3.5 rounded-lg border border-amber-300 bg-white font-mono text-base tracking-[0.3em]"
                />
              </div>
            )}

            <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmModal(null)}
                className="h-10 px-4 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={
                  busyActionId === confirmModal.account.id ||
                  ((confirmModal.type === 'DELETE_MASTER' ||
                    confirmModal.type === 'REGENERATE_TEMP_PASSWORD') &&
                    !confirmModal.confirmed)
                }
                onClick={handleConfirmAction}
                className={`h-10 px-5 rounded-lg text-xs font-semibold text-white disabled:opacity-60 ${
                  confirmModal.type === 'EMERGENCY_RECOVER'
                    ? 'bg-emerald-600 hover:bg-emerald-700'
                    : confirmModal.type === 'RESET_2FA' ||
                        confirmModal.type === 'REGENERATE_TEMP_PASSWORD'
                      ? 'bg-amber-600 hover:bg-amber-700'
                      : 'bg-red-600 hover:bg-red-700'
                }`}
              >
                {confirmModal.type === 'DELETE_MASTER'
                  ? 'Excluir Permanentemente'
                  : confirmModal.type === 'TOGGLE_MASTER'
                    ? confirmModal.account.subscriptionStatus === 'SUSPENSA'
                      ? 'Confirmar Reativação'
                      : 'Confirmar Desativação'
                    : confirmModal.type === 'REGENERATE_TEMP_PASSWORD'
                      ? 'Gerar Nova Senha'
                      : confirmModal.type === 'EMERGENCY_LOCK'
                        ? 'Confirmar Bloqueio'
                        : confirmModal.type === 'RESET_2FA'
                          ? 'Confirmar Reset de 2FA'
                          : 'Gerar Senha de Recuperação'}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
