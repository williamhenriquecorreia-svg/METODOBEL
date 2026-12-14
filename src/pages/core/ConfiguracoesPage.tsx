import React, { useState } from 'react';
import {
  Building2,
  Check,
  Copy,
  Download,
  KeyRound,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import { Modal } from '../../components/common/Modal';
import { PWAInstallButton } from '../../components/common/PWAInstallButton';
import { BRAND_CONFIG } from '../../config/brand';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { useWorkspace } from '../../contexts/WorkspaceContext';
import { LocalQrCodeSvg } from '../auth/TotpSetupPage';
import { getUserRoleLabel, type TotpRotationStartPayload } from '../../types';
import { getCompanyDisplayName, getCompanyDocument } from '../../utils/formatters';
import { evaluatePasswordStrength, validateNewPassword } from '../../utils/validation';

export function ConfiguracoesPage() {
  const {
    user,
    recoveryWarning,
    updateAccountPassword,
    startTotpRotation,
    confirmTotpRotation,
    regenerateRecoveryCodes,
    dismissRecoveryWarning,
  } = useAuth();
  const { activeCompany, subscription, navigate } = useWorkspace();
  const { showToast } = useToast();

  // Password form state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [errors, setErrors] = useState<{
    currentPassword?: string;
    password?: string;
    confirmPassword?: string;
    api?: string;
  }>({});
  const [savingPassword, setSavingPassword] = useState(false);

  // 2FA self-service modal state
  const [totpModalMode, setTotpModalMode] = useState<'none' | 'reconfigure' | 'regenerate'>('none');
  const [authConfirmPassword, setAuthConfirmPassword] = useState('');
  const [authCurrentTotp, setAuthCurrentTotp] = useState('');
  const [rotationUseRecovery, setRotationUseRecovery] = useState(false);
  const [authRecoveryCode, setAuthRecoveryCode] = useState('');
  const [rotationConfirmed, setRotationConfirmed] = useState(false);
  const [totpSetupData, setTotpSetupData] = useState<TotpRotationStartPayload | null>(null);
  const [newDeviceTotp, setNewDeviceTotp] = useState('');
  const [freshRecoveryCodes, setFreshRecoveryCodes] = useState<string[] | null>(null);
  const [totpBusy, setTotpBusy] = useState(false);
  const [totpError, setTotpError] = useState<string | null>(null);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [copiedCodes, setCopiedCodes] = useState(false);

  const strength = evaluatePasswordStrength(newPassword);

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const validation = validateNewPassword(newPassword, confirmPassword, {
      email: user?.email,
      currentOrTempPassword: currentPassword,
    });
    if (!currentPassword.trim()) {
      validation.currentPassword = 'Informe sua senha atual.';
    }
    setErrors(validation);
    if (Object.keys(validation).length > 0) return;

    setSavingPassword(true);
    try {
      await updateAccountPassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      setErrors({
        api:
          err instanceof Error
            ? err.message
            : 'Não foi possível atualizar a senha. Verifique sua senha atual.',
      });
    } finally {
      setSavingPassword(false);
    }
  };

  const resetTotpModal = () => {
    setTotpModalMode('none');
    setAuthConfirmPassword('');
    setAuthCurrentTotp('');
    setRotationUseRecovery(false);
    setAuthRecoveryCode('');
    setRotationConfirmed(false);
    setTotpSetupData(null);
    setNewDeviceTotp('');
    setFreshRecoveryCodes(null);
    setTotpError(null);
    setCopiedSecret(false);
    setCopiedCodes(false);
  };

  const handleStartReconfigureTotp = async (e: React.FormEvent) => {
    e.preventDefault();
    setTotpError(null);
    if (!authConfirmPassword.trim()) {
      setTotpError('Informe sua senha atual.');
      return;
    }
    if (rotationUseRecovery) {
      const cleaned = authRecoveryCode.trim().replace(/[\s-]+/g, '');
      if (cleaned.length < 8) {
        setTotpError('Informe um código de recuperação válido (ex.: ABCD-EFGH).');
        return;
      }
    } else if (authCurrentTotp.replace(/\D/g, '').length !== 6) {
      setTotpError('Informe os 6 dígitos atuais do Google Authenticator.');
      return;
    }
    if (!rotationConfirmed) {
      setTotpError(
        'Marque a confirmação ciente de que todas as outras sessões e códigos anteriores serão invalidados.'
      );
      return;
    }

    setTotpBusy(true);
    try {
      const payload = await startTotpRotation({
        currentPassword: authConfirmPassword,
        ...(rotationUseRecovery
          ? { currentRecoveryCode: authRecoveryCode.trim() }
          : { currentTotpCode: authCurrentTotp.replace(/\D/g, '') }),
        confirmed: true,
      });
      setTotpSetupData(payload);
    } catch (err) {
      setTotpError(
        err instanceof Error ? err.message : 'Não foi possível validar suas credenciais.'
      );
    } finally {
      setTotpBusy(false);
    }
  };

  const handleConfirmNewAuthenticator = async (e: React.FormEvent) => {
    e.preventDefault();
    setTotpError(null);
    if (!totpSetupData?.rotationToken) {
      setTotpError('Solicitação expirada. Inicie a troca novamente.');
      return;
    }
    const digits = newDeviceTotp.replace(/\D/g, '');
    if (digits.length !== 6) {
      setTotpError('Digite os 6 dígitos gerados pelo novo Google Authenticator.');
      return;
    }

    setTotpBusy(true);
    try {
      const res = await confirmTotpRotation(totpSetupData.rotationToken, digits);
      setTotpSetupData(null);
      setFreshRecoveryCodes(res.recoveryCodes);
    } catch (err) {
      setTotpError(err instanceof Error ? err.message : 'Código inválido ou expirado.');
    } finally {
      setTotpBusy(false);
    }
  };

  const handleRegenerateRecoveryCodes = async (e: React.FormEvent) => {
    e.preventDefault();
    setTotpError(null);
    if (!authConfirmPassword.trim()) {
      setTotpError('Informe sua senha atual.');
      return;
    }
    const digits = authCurrentTotp.replace(/\D/g, '');
    if (digits.length !== 6) {
      setTotpError('Informe os 6 dígitos do Google Authenticator.');
      return;
    }

    setTotpBusy(true);
    try {
      const codes = await regenerateRecoveryCodes(authConfirmPassword, digits);
      setFreshRecoveryCodes(codes);
    } catch (err) {
      setTotpError(
        err instanceof Error ? err.message : 'Não foi possível gerar novos códigos.'
      );
    } finally {
      setTotpBusy(false);
    }
  };

  const formatRecoveryText = (codes: string[]) =>
    [
      'BuffeTech — Códigos de Recuperação (2FA Google Authenticator)',
      `Conta: ${user?.email || ''}`,
      `Emitido em: ${new Date().toLocaleString('pt-BR')}`,
      '',
      ...codes.map((c, i) => `${String(i + 1).padStart(2, '0')}. ${c}`),
    ].join('\n');

  const handleCopyCodes = async () => {
    if (!freshRecoveryCodes) return;
    try {
      await navigator.clipboard.writeText(formatRecoveryText(freshRecoveryCodes));
      setCopiedCodes(true);
      showToast('Códigos copiados', { variant: 'info' });
    } catch {
      showToast('Baixe o arquivo .txt ou anote os códigos exibidos', { variant: 'info' });
    }
  };

  const handleDownloadCodes = () => {
    if (!freshRecoveryCodes) return;
    const blob = new Blob([formatRecoveryText(freshRecoveryCodes)], {
      type: 'text/plain;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'buffetech-codigos-recuperacao-2fa.txt';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-8 max-w-4xl">
      <div>
        <h1 className="text-2xl sm:text-3xl font-semibold text-slate-900 tracking-tight">
          Configurações
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          Gerencie suas credenciais de acesso, autenticação em dois fatores e preferências do
          aplicativo.
        </p>
      </div>

      {/* Account Summary */}
      <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-100">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Perfil Autenticado</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Dados principais vinculados à sua conta {BRAND_CONFIG.name}.
            </p>
          </div>
          <span className="h-9 px-3.5 rounded-lg border border-amber-200 bg-amber-50 text-xs font-semibold text-amber-800 inline-flex items-center gap-2 self-start sm:self-auto">
            <ShieldCheck className="w-4 h-4 text-amber-600" aria-hidden="true" />
            {getUserRoleLabel(user?.role, user?.email)}
          </span>
        </div>

        <dl className="grid grid-cols-1 sm:grid-cols-3 gap-5 text-sm">
          <div>
            <dt className="text-xs text-slate-500">Nome</dt>
            <dd className="font-medium text-slate-900 mt-1">{user?.name}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">E-mail de acesso</dt>
            <dd className="font-mono text-xs text-slate-800 mt-1.5 break-all">{user?.email}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Plano atual</dt>
            <dd className="font-medium text-slate-900 mt-1">
              {subscription.planName} ·{' '}
              <span className="text-emerald-700">{subscription.status}</span>
            </dd>
          </div>
        </dl>

        {activeCompany && (
          <div className="pt-4 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3 text-xs text-slate-600">
              <Building2 className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />
              <span>
                Operação ativa:{' '}
                <strong className="text-slate-900">{getCompanyDisplayName(activeCompany)}</strong> (
                <span className="font-mono tabular-nums">{getCompanyDocument(activeCompany)}</span>)
              </span>
            </div>
            <button
              type="button"
              onClick={() => navigate('empresas')}
              className="text-xs font-semibold text-amber-700 hover:text-amber-800 whitespace-nowrap"
            >
              Gerenciar operações
            </button>
          </div>
        )}
      </section>

      {/* Google Authenticator 2FA Management */}
      <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Autenticação em Dois Fatores (Google Authenticator)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                Obrigatória em todo acesso. Caso troque de aparelho celular ou tenha usado um código
                de recuperação, atualize suas credenciais abaixo.
              </p>
            </div>
          </div>
          <span className="h-8 px-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold inline-flex items-center gap-1.5 self-start sm:self-auto whitespace-nowrap">
            <Check className="w-3.5 h-3.5" aria-hidden="true" />
            2FA Ativo
          </span>
        </div>

        {recoveryWarning && (
          <div
            role="alert"
            className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-950"
          >
            <div className="flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{recoveryWarning}</span>
            </div>
            <button
              type="button"
              onClick={dismissRecoveryWarning}
              className="text-xs font-semibold text-amber-800 hover:underline self-end sm:self-auto"
            >
              Fechar aviso
            </button>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => {
              resetTotpModal();
              setTotpModalMode('reconfigure');
            }}
            className="h-10 px-4 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-800 text-xs font-semibold inline-flex items-center gap-2 transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            Trocar Autenticador (Novo Celular)
          </button>
          <button
            type="button"
            onClick={() => {
              resetTotpModal();
              setTotpModalMode('regenerate');
            }}
            className="h-10 px-4 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-semibold inline-flex items-center gap-2 transition-colors"
          >
            <KeyRound className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
            Gerar Novos Códigos de Recuperação
          </button>
        </div>
      </section>

      {/* Change Password */}
      <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
            <KeyRound className="w-4 h-4" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-slate-900">Segurança e Senha</h2>
            <p className="text-xs text-slate-500">
              Atualize sua senha pessoal (mínimo de 12 caracteres, diferente da senha atual e do
              e-mail).
            </p>
          </div>
        </div>

        <form onSubmit={handlePasswordSubmit} className="space-y-4 max-w-lg" noValidate>
          <div>
            <label
              htmlFor="settings-current-pass"
              className="block text-xs font-medium text-slate-700 mb-1.5"
            >
              Senha atual
            </label>
            <input
              id="settings-current-pass"
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="Digite sua senha atual"
              className="w-full h-10 px-3.5 rounded-lg border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
            />
            {errors.currentPassword && (
              <p className="text-xs text-red-600 mt-1" role="alert">
                {errors.currentPassword}
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="settings-new-pass"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                Nova senha
              </label>
              <input
                id="settings-new-pass"
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Mín. 12 caracteres"
                className="w-full h-10 px-3.5 rounded-lg border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
              />
              {errors.password && (
                <p className="text-xs text-red-600 mt-1" role="alert">
                  {errors.password}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="settings-confirm-pass"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                Confirmar nova senha
              </label>
              <input
                id="settings-confirm-pass"
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Repita a nova senha"
                className="w-full h-10 px-3.5 rounded-lg border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
              />
              {errors.confirmPassword && (
                <p className="text-xs text-red-600 mt-1" role="alert">
                  {errors.confirmPassword}
                </p>
              )}
            </div>
          </div>

          {newPassword.length > 0 && (
            <div className="grid grid-cols-5 gap-1.5" aria-hidden="true">
              {[1, 2, 3, 4, 5].map((level) => (
                <div
                  key={level}
                  className={`h-1.5 rounded-full transition-colors ${
                    strength.score >= level
                      ? strength.score >= 4
                        ? 'bg-emerald-600'
                        : 'bg-amber-500'
                      : 'bg-slate-200'
                  }`}
                />
              ))}
            </div>
          )}

          {errors.api && (
            <div
              role="alert"
              className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700"
            >
              {errors.api}
            </div>
          )}

          <button
            type="submit"
            disabled={savingPassword}
            className="h-10 px-5 rounded-lg bg-zinc-900 hover:bg-zinc-800 disabled:opacity-60 text-white text-xs font-semibold transition-colors"
          >
            {savingPassword ? 'Atualizando...' : 'Atualizar Senha'}
          </button>
        </form>
      </section>

      {/* PWA Mobile Install Card */}
      <section className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-lg bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
            <Smartphone className="w-4 h-4" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Aplicativo no Smartphone (PWA)
            </h2>
            <p className="text-xs text-slate-500 mt-1 max-w-xl leading-relaxed">
              Instale a {BRAND_CONFIG.name} na tela inicial do seu Android ou iPhone para abrir em tela
              cheia sem barra do navegador durante eventos.
            </p>
          </div>
        </div>
        <div className="shrink-0">
          <PWAInstallButton />
        </div>
      </section>

      {/* 2FA Self-Service Modal */}
      <Modal
        open={totpModalMode !== 'none'}
        title={
          freshRecoveryCodes
            ? 'Novos Códigos de Recuperação'
            : totpModalMode === 'reconfigure'
              ? 'Trocar Google Authenticator'
              : 'Gerar Novos Códigos de Recuperação'
        }
        description={
          freshRecoveryCodes
            ? 'Os códigos anteriores foram invalidados. Salve estes 10 códigos em local seguro (exibição única).'
            : totpSetupData
              ? 'Escaneie o novo QR Code no novo aparelho e digite o código de 6 dígitos para concluir.'
              : totpModalMode === 'reconfigure'
                ? 'Confirme sua senha atual e o código do autenticador atual (ou um código de recuperação) para autorizar a troca.'
                : 'Para sua segurança, confirme sua senha atual e o código de 6 dígitos do aplicativo atual.'
        }
        onClose={resetTotpModal}
      >
        {freshRecoveryCodes ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 p-4 rounded-xl bg-slate-50 border border-slate-200">
              {freshRecoveryCodes.map((rc) => (
                <div
                  key={rc}
                  className="bg-white border border-slate-200 rounded-lg py-2 px-2 text-center font-mono text-xs font-semibold text-slate-900"
                >
                  {rc}
                </div>
              ))}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopyCodes}
                  className="h-9 px-3 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5"
                >
                  {copiedCodes ? (
                    <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  {copiedCodes ? 'Copiados' : 'Copiar'}
                </button>
                <button
                  type="button"
                  onClick={handleDownloadCodes}
                  className="h-9 px-3 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  Baixar .txt
                </button>
              </div>
              <button
                type="button"
                onClick={resetTotpModal}
                className="h-9 px-4 rounded-lg bg-zinc-900 text-white text-xs font-semibold"
              >
                Concluir
              </button>
            </div>
          </div>
        ) : totpSetupData ? (
          <form onSubmit={handleConfirmNewAuthenticator} className="space-y-4" noValidate>
            <div className="flex flex-col sm:flex-row items-center gap-4 p-4 rounded-xl bg-slate-50 border border-slate-200">
              <LocalQrCodeSvg
                value={totpSetupData.otpauthUri}
                label="Novo QR Code Google Authenticator"
              />
              <div className="space-y-2 flex-1">
                <p className="text-xs font-semibold text-slate-900">Chave manual:</p>
                <p className="font-mono text-xs text-slate-800 break-all bg-white border border-slate-200 rounded-lg p-2.5">
                  {totpSetupData.manualSecret}
                </p>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(totpSetupData.manualSecret);
                      setCopiedSecret(true);
                    } catch {
                      // ignore clipboard restrictions
                    }
                  }}
                  className="h-8 px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 inline-flex items-center gap-1.5"
                >
                  {copiedSecret ? (
                    <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  {copiedSecret ? 'Copiada' : 'Copiar chave'}
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor="settings-new-totp-code"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                Código de 6 dígitos do novo autenticador
              </label>
              <input
                id="settings-new-totp-code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={newDeviceTotp}
                onChange={(e) => setNewDeviceTotp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="000000"
                className="w-full h-11 px-3.5 rounded-lg border border-slate-300 font-mono text-base tracking-[0.3em] text-slate-900"
              />
            </div>

            {totpError && (
              <p role="alert" className="text-xs text-red-600">
                {totpError}
              </p>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={resetTotpModal}
                className="h-10 px-4 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={totpBusy}
                className="h-10 px-4 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white text-xs font-semibold"
              >
                {totpBusy ? 'Validando...' : 'Ativar Novo Autenticador'}
              </button>
            </div>
          </form>
        ) : (
          <form
            onSubmit={
              totpModalMode === 'reconfigure'
                ? handleStartReconfigureTotp
                : handleRegenerateRecoveryCodes
            }
            className="space-y-4"
            noValidate
          >
            <div>
              <label
                htmlFor="totp-modal-pass"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                Senha atual
              </label>
              <input
                id="totp-modal-pass"
                type="password"
                value={authConfirmPassword}
                onChange={(e) => setAuthConfirmPassword(e.target.value)}
                placeholder="Digite sua senha atual"
                className="w-full h-10 px-3.5 rounded-lg border border-slate-300 text-sm text-slate-900"
              />
            </div>

            {totpModalMode === 'reconfigure' && rotationUseRecovery ? (
              <div>
                <label
                  htmlFor="totp-modal-recovery"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Código de recuperação (uso único)
                </label>
                <input
                  id="totp-modal-recovery"
                  type="text"
                  autoComplete="off"
                  maxLength={12}
                  value={authRecoveryCode}
                  onChange={(e) => setAuthRecoveryCode(e.target.value.toUpperCase())}
                  placeholder="ABCD-EFGH"
                  className="w-full h-10 px-3.5 rounded-lg border border-slate-300 font-mono text-sm tracking-widest text-slate-900"
                />
              </div>
            ) : (
              <div>
                <label
                  htmlFor="totp-modal-code"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Código atual do Google Authenticator (6 dígitos)
                </label>
                <input
                  id="totp-modal-code"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={authCurrentTotp}
                  onChange={(e) => setAuthCurrentTotp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="000000"
                  className="w-full h-10 px-3.5 rounded-lg border border-slate-300 font-mono text-base tracking-[0.3em] text-slate-900"
                />
              </div>
            )}

            {totpModalMode === 'reconfigure' && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setRotationUseRecovery((prev) => !prev);
                    setTotpError(null);
                  }}
                  className="text-xs font-semibold text-amber-700 hover:text-amber-800 hover:underline"
                >
                  {rotationUseRecovery
                    ? 'Usar código de 6 dígitos do Google Authenticator atual'
                    : 'Sem acesso ao aparelho atual? Usar um código de recuperação'}
                </button>

                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-50/70 border border-amber-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={rotationConfirmed}
                    onChange={(e) => setRotationConfirmed(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-amber-400 text-amber-600 focus:ring-amber-500"
                  />
                  <span className="text-xs text-amber-950 leading-relaxed">
                    Estou ciente de que trocar o Google Authenticator encerrará todas as outras
                    sessões abertas e invalidará meus códigos de recuperação anteriores.
                  </span>
                </label>
              </>
            )}

            {totpError && (
              <p role="alert" className="text-xs text-red-600">
                {totpError}
              </p>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={resetTotpModal}
                className="h-10 px-4 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={totpBusy || (totpModalMode === 'reconfigure' && !rotationConfirmed)}
                className="h-10 px-4 rounded-lg bg-zinc-900 hover:bg-zinc-800 disabled:opacity-60 text-white text-xs font-semibold"
              >
                {totpBusy ? 'Confirmando...' : 'Confirmar Identidade'}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
