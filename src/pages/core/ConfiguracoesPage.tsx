import React, { useState } from 'react';
import { Building2, KeyRound, RotateCcw, ShieldCheck, Smartphone, UserCheck } from 'lucide-react';
import { PWAInstallButton } from '../../components/common/PWAInstallButton';
import { BRAND_CONFIG } from '../../config/brand';
import { useAuth } from '../../contexts/AuthContext';
import { useWorkspace } from '../../contexts/WorkspaceContext';
import { getCompanyDisplayName, getCompanyDocument } from '../../utils/formatters';
import { validateNewPassword } from '../../utils/validation';

export function ConfiguracoesPage() {
  const { user, completeFirstAccessPassword, switchDemoRole, resetPlatformDemo } = useAuth();
  const { activeCompany, subscription, navigate } = useWorkspace();

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [errors, setErrors] = useState<{ password?: string; confirmPassword?: string }>({});
  const [savingPassword, setSavingPassword] = useState(false);

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const validation = validateNewPassword(newPassword, confirmPassword);
    setErrors(validation);
    if (Object.keys(validation).length > 0) return;

    setSavingPassword(true);
    try {
      await completeFirstAccessPassword(newPassword);
      setNewPassword('');
      setConfirmPassword('');
    } finally {
      setSavingPassword(false);
    }
  };

  return (
    <div className="space-y-8 max-w-4xl">
      <div>
        <p className="text-xs text-slate-500">Núcleo Base · Conta & Preferências</p>
        <h1 className="text-2xl sm:text-3xl font-semibold text-slate-900 tracking-tight mt-1">
          Configurações
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          Gerencie credenciais de acesso, contexto do perfil e opções do ambiente de validação.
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
          <button
            type="button"
            onClick={async () => {
              const nextRole = user?.role === 'MENTOR_ADMIN' ? 'CLIENT' : 'MENTOR_ADMIN';
              await switchDemoRole(nextRole);
              navigate(nextRole === 'MENTOR_ADMIN' ? 'torre-mentor' : 'dashboard', { force: true });
            }}
            className="h-10 px-4 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-2 transition-colors whitespace-nowrap self-start sm:self-auto"
          >
            {user?.role === 'MENTOR_ADMIN' ? (
              <>
                <UserCheck className="w-4 h-4 text-amber-600" aria-hidden="true" />
                Alternar para Cliente (Buffet)
              </>
            ) : (
              <>
                <ShieldCheck className="w-4 h-4 text-amber-600" aria-hidden="true" />
                Alternar para Super Admin / Mentor
              </>
            )}
          </button>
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
                Empresa ativa:{' '}
                <strong className="text-slate-900">{getCompanyDisplayName(activeCompany)}</strong> (
                <span className="font-mono tabular-nums">{getCompanyDocument(activeCompany)}</span>)
              </span>
            </div>
            <button
              type="button"
              onClick={() => navigate('empresas')}
              className="text-xs font-semibold text-amber-700 hover:text-amber-800 whitespace-nowrap"
            >
              Gerenciar empresas
            </button>
          </div>
        )}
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
              Atualize sua senha pessoal de acesso à plataforma.
            </p>
          </div>
        </div>

        <form onSubmit={handlePasswordSubmit} className="space-y-4 max-w-lg" noValidate>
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
                placeholder="Mín. 8 caracteres"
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
                placeholder="Repita a senha"
                className="w-full h-10 px-3.5 rounded-lg border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
              />
              {errors.confirmPassword && (
                <p className="text-xs text-red-600 mt-1" role="alert">
                  {errors.confirmPassword}
                </p>
              )}
            </div>
          </div>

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

      {/* Demo Reset Control */}
      <section className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">
            Restaurar dados iniciais de simulação
          </h2>
          <p className="text-xs text-slate-500 mt-1 max-w-xl leading-relaxed">
            Reinicia o banco local simulado (localStorage) para testar novamente o fluxo completo de
            1º acesso com senha provisória e cadastro inicial de PF/PJ.
          </p>
        </div>
        <button
          type="button"
          onClick={resetPlatformDemo}
          className="h-10 px-4 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap self-start sm:self-auto"
        >
          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
          Reiniciar Simulação
        </button>
      </section>
    </div>
  );
}
