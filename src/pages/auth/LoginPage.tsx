import React, { useState } from 'react';
import { ArrowLeft, ArrowRight, Eye, EyeOff, KeyRound } from 'lucide-react';
import { RobotCheckBox } from '../../components/auth/RobotCheckBox';
import { BrandLogo } from '../../components/ui/BrandLogo';
import { BRAND_CONFIG } from '../../config/brand';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import {
  ApiClientError,
  GENERIC_API_UNAVAILABLE_MESSAGE,
  isCloudflareApiConfigured,
} from '../../services/apiClient';
import { PREVIEW_ENVIRONMENT_WARNING } from '../../components/common/PreviewEnvironmentBanner';
import { LOGIN_BANNER_URL } from '../../services/seedData';
import { storageService } from '../../services/storageService';
import type { RobotProofSubmission } from '../../types';
import { sanitizePublicAuthError, validateEmail } from '../../utils/validation';

function resolveAuthErrorFallback(err: unknown, defaultFallback: string): string {
  if (
    err instanceof ApiClientError &&
    (err.status === 0 || err.status === 404 || err.status === 405 || err.status >= 500)
  ) {
    return GENERIC_API_UNAVAILABLE_MESSAGE;
  }
  return defaultFallback;
}

export function LoginPage() {
  const { login } = useAuth();
  const { showToast } = useToast();

  const [mode, setMode] = useState<'login' | 'forgot'>('login');

  // Login state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [robotProof, setRobotProof] = useState<RobotProofSubmission | null>(null);
  const [robotResetKey, setRobotResetKey] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [bannerLoadError, setBannerLoadError] = useState(false);

  // Forgot password state
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotRobotProof, setForgotRobotProof] = useState<RobotProofSubmission | null>(null);
  const [forgotRobotResetKey, setForgotRobotResetKey] = useState(0);
  const [forgotSubmitting, setForgotSubmitting] = useState(false);
  const [forgotFeedback, setForgotFeedback] = useState<string | null>(null);
  const [forgotError, setForgotError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (!validateEmail(email)) {
      setErrorMessage('Informe um endereço de e-mail válido.');
      return;
    }
    if (!password.trim()) {
      setErrorMessage('Informe sua senha de acesso.');
      return;
    }
    if (!robotProof) {
      setErrorMessage('Conclua a verificação anti-robô ("Não sou um robô") antes de entrar.');
      return;
    }

    setSubmitting(true);
    try {
      const result = await login(email, password, robotProof);
      if (result.authStage === 'ONBOARDING') {
        showToast('Primeiro acesso identificado', {
          description: result.pendingSteps?.mustChangePassword
            ? 'Crie sua nova senha pessoal e ative o Google Authenticator.'
            : 'Ative o Google Authenticator para liberar o acesso.',
          variant: 'info',
        });
      } else if (result.authStage === 'TOTP_CHALLENGE') {
        showToast('Verificação em duas etapas', {
          description: 'Informe o código de 6 dígitos do Google Authenticator.',
          variant: 'info',
        });
      }
    } catch (err) {
      setErrorMessage(
        sanitizePublicAuthError(
          err,
          resolveAuthErrorFallback(err, 'Não foi possível validar suas credenciais. Tente novamente.')
        )
      );
      setRobotResetKey((k) => k + 1);
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setForgotError(null);
    setForgotFeedback(null);

    if (!validateEmail(forgotEmail)) {
      setForgotError('Informe um endereço de e-mail válido.');
      return;
    }
    if (!forgotRobotProof) {
      setForgotError('Conclua a verificação anti-robô ("Não sou um robô") antes de solicitar a redefinição.');
      return;
    }

    setForgotSubmitting(true);
    try {
      const msg = await storageService.forgotPassword(forgotEmail, forgotRobotProof);
      setForgotFeedback(msg);
      setForgotRobotResetKey((k) => k + 1);
    } catch (err) {
      setForgotError(
        sanitizePublicAuthError(
          err,
          resolveAuthErrorFallback(err, 'Não foi possível processar a solicitação. Tente novamente.')
        )
      );
      setForgotRobotResetKey((k) => k + 1);
    } finally {
      setForgotSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 grid grid-cols-1 lg:grid-cols-12">
      {/* Left institutional panel */}
      <section className="relative lg:col-span-6 xl:col-span-7 bg-zinc-950 text-white flex flex-col justify-between overflow-hidden min-h-[260px] lg:min-h-screen">
        {!bannerLoadError ? (
          <img
            src={LOGIN_BANNER_URL}
            alt="Salão de banquetes e eventos de alto padrão preparado para recepção"
            referrerPolicy="no-referrer"
            onError={() => setBannerLoadError(true)}
            className="absolute inset-0 w-full h-full object-cover opacity-45"
          />
        ) : (
          <div className="absolute inset-0 bg-gradient-to-br from-zinc-900 via-zinc-950 to-amber-950/40" />
        )}
        <div
          className="absolute inset-0 bg-gradient-to-t from-zinc-950 via-zinc-950/75 to-zinc-950/45"
          aria-hidden="true"
        />

        <div className="relative z-10 p-6 sm:p-10 lg:p-14 flex items-center justify-between">
          <BrandLogo variant="full" surface="dark" size="lg" />
          <span className="text-xs text-zinc-300 tracking-wide hidden sm:inline">
            Buffets &amp; Eventos
          </span>
        </div>

        <div className="relative z-10 px-6 pb-8 sm:px-10 sm:pb-12 lg:px-14 lg:pb-16 max-w-2xl">
          <h1 className="font-serif text-3xl sm:text-4xl xl:text-5xl font-semibold text-white leading-[1.14] tracking-tight">
            Transforme seu buffet em uma operação previsível, lucrativa e escalável.
          </h1>
          <p className="mt-4 text-sm sm:text-base text-zinc-300 leading-relaxed max-w-xl">
            Centralize múltiplas operações PF e PJ, gerencie clientes e eventos em uma base
            unificada,
            acompanhe a Mentoria {BRAND_CONFIG.shortName} e ative módulos sob demanda.
          </p>

          <div className="mt-8 pt-6 border-t border-white/15 grid grid-cols-1 sm:grid-cols-3 gap-6">
            <div>
              <p className="font-mono tabular-nums text-2xl font-semibold text-amber-400">+32%</p>
              <p className="text-xs text-zinc-300 mt-1">
                Margem líquida média após 6 meses de governança {BRAND_CONFIG.shortName}
              </p>
            </div>
            <div>
              <p className="font-mono tabular-nums text-2xl font-semibold text-white">Multi-CNPJ</p>
              <p className="text-xs text-zinc-300 mt-1">
                Alternância instantânea entre operações PF e PJ
              </p>
            </div>
            <div>
              <p className="font-mono tabular-nums text-2xl font-semibold text-emerald-400">
                2FA Obrigatório
              </p>
              <p className="text-xs text-zinc-300 mt-1">
                Acesso protegido por senha forte e Google Authenticator
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Right login / recovery panel */}
      <main className="lg:col-span-6 xl:col-span-5 flex items-center justify-center p-6 sm:p-10 lg:p-14 bg-white">
        <div className="w-full max-w-md">
          {mode === 'forgot' ? (
            <>
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setForgotError(null);
                  setForgotFeedback(null);
                }}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900 mb-6"
              >
                <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                Voltar para o login
              </button>

              <div className="mb-6">
                <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center mb-4">
                  <KeyRound className="w-5 h-5" aria-hidden="true" />
                </div>
                <h2 className="text-2xl font-semibold text-slate-900 tracking-tight">
                  Redefinir senha
                </h2>
                <p className="text-sm text-slate-500 mt-1.5 leading-relaxed">
                  Informe seu e-mail cadastrado. Enviaremos um link temporário (30 minutos, uso
                  único) para criar uma nova senha.
                </p>
              </div>

              <form onSubmit={handleForgotSubmit} className="space-y-4" noValidate>
                <div>
                  <label
                    htmlFor="forgot-email"
                    className="block text-sm font-medium text-slate-700 mb-1.5"
                  >
                    E-mail cadastrado
                  </label>
                  <input
                    id="forgot-email"
                    type="email"
                    autoComplete="email"
                    value={forgotEmail}
                    onChange={(e) => setForgotEmail(e.target.value)}
                    placeholder="voce@seubuffet.com.br"
                    className="w-full h-11 px-3.5 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600 transition-colors"
                  />
                </div>

                <RobotCheckBox
                  action="forgot-password"
                  email={forgotEmail}
                  resetKey={forgotRobotResetKey}
                  onProofChange={setForgotRobotProof}
                />

                {forgotError && (
                  <div
                    role="alert"
                    className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700"
                  >
                    {forgotError}
                  </div>
                )}

                {forgotFeedback && (
                  <div
                    role="status"
                    className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 leading-relaxed"
                  >
                    {forgotFeedback}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={forgotSubmitting}
                  className="w-full h-11 px-4 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
                >
                  {forgotSubmitting ? 'Enviando solicitação...' : 'Enviar link de redefinição'}
                  {!forgotSubmitting && <ArrowRight className="w-4 h-4" aria-hidden="true" />}
                </button>
              </form>
            </>
          ) : (
            <>
              <div className="mb-8">
                <h2 className="text-2xl font-semibold text-slate-900 tracking-tight">
                  Acesse sua conta
                </h2>
                <p className="text-sm text-slate-500 mt-1.5 leading-relaxed">
                  Use o e-mail e a senha temporária fornecidos pela equipe {BRAND_CONFIG.name} ou sua
                  senha pessoal com Google Authenticator.
                </p>
                {!isCloudflareApiConfigured() && (
                  <div
                    role="status"
                    className="mt-4 p-3 rounded-lg bg-amber-50 border border-amber-300 text-xs text-amber-950 leading-relaxed"
                  >
                    <p className="font-semibold">{PREVIEW_ENVIRONMENT_WARNING}</p>
                    <p className="mt-0.5 text-amber-900">
                      Este login usa apenas uma base isolada de demonstração no seu navegador e não
                      valida nem altera sua conta real de produção.
                    </p>
                  </div>
                )}
              </div>

              <form onSubmit={handleSubmit} className="space-y-4" noValidate>
                <div>
                  <label
                    htmlFor="login-email"
                    className="block text-sm font-medium text-slate-700 mb-1.5"
                  >
                    E-mail corporativo ou pessoal
                  </label>
                  <input
                    id="login-email"
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="voce@seubuffet.com.br"
                    className="w-full h-11 px-3.5 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600 transition-colors"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label
                      htmlFor="login-password"
                      className="block text-sm font-medium text-slate-700"
                    >
                      Senha
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setForgotEmail(email);
                        setForgotError(null);
                        setForgotFeedback(null);
                        setMode('forgot');
                      }}
                      className="text-xs font-medium text-amber-700 hover:text-amber-800"
                    >
                      Esqueci minha senha
                    </button>
                  </div>
                  <div className="relative">
                    <input
                      id="login-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Digite sua senha"
                      className="w-full h-11 pl-3.5 pr-11 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600 transition-colors"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Ocultar senha' : 'Exibir senha'}
                      className="absolute right-1 top-1/2 -translate-y-1/2 h-9 w-9 flex items-center justify-center rounded-md text-slate-400 hover:text-slate-700 transition-colors"
                    >
                      {showPassword ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <RobotCheckBox
                  action="login"
                  email={email}
                  resetKey={robotResetKey}
                  onProofChange={setRobotProof}
                />

                {errorMessage && (
                  <div
                    className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 leading-relaxed"
                    role="alert"
                  >
                    {errorMessage}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full h-11 px-4 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                >
                  {submitting ? 'Validando acesso...' : 'Continuar'}
                  {!submitting && <ArrowRight className="w-4 h-4" aria-hidden="true" />}
                </button>
              </form>
            </>
          )}

          <p className="mt-7 pt-5 border-t border-slate-100 text-xs text-slate-400 text-center leading-relaxed">
            Acesso protegido por isolamento multi-tenant e verificação em dois fatores. Dúvidas:{' '}
            <span className="text-slate-600 font-medium">{BRAND_CONFIG.supportEmail}</span>.
          </p>
        </div>
      </main>
    </div>
  );
}
