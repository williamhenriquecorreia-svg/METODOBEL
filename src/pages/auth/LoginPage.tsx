import React, { useState } from 'react';
import { ArrowRight, Eye, EyeOff, KeyRound, ShieldCheck } from 'lucide-react';
import { BrandLogo } from '../../components/ui/BrandLogo';
import { BRAND_CONFIG } from '../../config/brand';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { LOGIN_BANNER_URL } from '../../services/seedData';
import { DEMO_CLIENT_CREDENTIALS, DEMO_MENTOR_CREDENTIALS } from '../../services/storageService';
import { validateEmail } from '../../utils/validation';

export function LoginPage() {
  const { login, prepareFirstAccessSimulation } = useAuth();
  const { showToast } = useToast();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [bannerLoadError, setBannerLoadError] = useState(false);

  const handleSimulateFirstAccess = async () => {
    setErrorMessage(null);
    setSubmitting(true);
    try {
      await prepareFirstAccessSimulation();
      setEmail(DEMO_CLIENT_CREDENTIALS.email);
      setPassword(DEMO_CLIENT_CREDENTIALS.provisionalPassword);
      const authenticated = await login(
        DEMO_CLIENT_CREDENTIALS.email,
        DEMO_CLIENT_CREDENTIALS.provisionalPassword
      );
      if (authenticated.mustChangePassword) {
        showToast('Primeiro acesso identificado', {
          description: 'Defina sua nova senha segura antes de cadastrar sua empresa.',
          variant: 'info',
        });
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Não foi possível iniciar a simulação de 1º acesso.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleEnterAsMentor = async () => {
    setErrorMessage(null);
    setSubmitting(true);
    try {
      setEmail(DEMO_MENTOR_CREDENTIALS.email);
      setPassword(DEMO_MENTOR_CREDENTIALS.password);
      const authenticated = await login(
        DEMO_MENTOR_CREDENTIALS.email,
        DEMO_MENTOR_CREDENTIALS.password
      );
      showToast(`Bem-vinda, ${authenticated.name.split(' ')[0]}`, {
        description: 'Acesso Super Admin / Mentor liberado com Torre do Mentor.',
        variant: 'success',
      });
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Não foi possível entrar como Mentor / Super Admin.'
      );
    } finally {
      setSubmitting(false);
    }
  };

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

    setSubmitting(true);
    try {
      const authenticated = await login(email, password);
      if (authenticated.mustChangePassword) {
        showToast('Primeiro acesso identificado', {
          description: 'Defina sua nova senha segura para continuar.',
          variant: 'info',
        });
      } else {
        showToast(`Bem-vindo(a), ${authenticated.name.split(' ')[0]}`, {
          variant: 'success',
        });
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Não foi possível validar suas credenciais.'
      );
    } finally {
      setSubmitting(false);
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
            Plataforma SaaS · Buffets &amp; Eventos
          </span>
        </div>

        <div className="relative z-10 px-6 pb-8 sm:px-10 sm:pb-12 lg:px-14 lg:pb-16 max-w-2xl">
          <p className="text-xs font-medium text-amber-400 tracking-wide mb-3">
            {BRAND_CONFIG.tagline}
          </p>
          <h1 className="font-serif text-3xl sm:text-4xl xl:text-5xl font-semibold text-white leading-[1.14] tracking-tight">
            Transforme seu buffet em uma operação previsível, lucrativa e escalável.
          </h1>
          <p className="mt-4 text-sm sm:text-base text-zinc-300 leading-relaxed max-w-xl">
            Centralize múltiplas empresas PF e PJ, gerencie clientes e eventos em uma base unificada,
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
                6 Módulos
              </p>
              <p className="text-xs text-zinc-300 mt-1">
                Arquitetura sob demanda: financeiro, jurídico, CRM e mais
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Right login form panel */}
      <main className="lg:col-span-6 xl:col-span-5 flex items-center justify-center p-6 sm:p-10 lg:p-14 bg-white">
        <div className="w-full max-w-md">
          <div className="mb-8">
            <h2 className="text-2xl font-semibold text-slate-900 tracking-tight">
              Acesse sua conta
            </h2>
            <p className="text-sm text-slate-500 mt-1.5 leading-relaxed">
              Use o e-mail e a senha inicial enviados após a confirmação da sua assinatura no site{' '}
              {BRAND_CONFIG.name}.
            </p>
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
                <label htmlFor="login-password" className="block text-sm font-medium text-slate-700">
                  Senha
                </label>
                <span className="text-xs text-slate-400">Senha provisória ou pessoal</span>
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
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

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
              {submitting ? 'Validando acesso...' : 'Entrar na Plataforma'}
              {!submitting && <ArrowRight className="w-4 h-4" aria-hidden="true" />}
            </button>
          </form>

          {/* Two discrete quick-validation test buttons */}
          <div className="mt-7 pt-6 border-t border-slate-200 space-y-2.5">
            <p className="text-xs font-medium text-slate-400">Atalhos rápidos de validação</p>

            <button
              type="button"
              disabled={submitting}
              onClick={handleSimulateFirstAccess}
              className="w-full min-h-[42px] px-4 py-2.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 hover:border-slate-300 disabled:opacity-60 text-slate-700 text-xs font-medium flex items-center justify-center gap-2 transition-colors"
            >
              <KeyRound className="w-3.5 h-3.5 text-amber-600 shrink-0" aria-hidden="true" />
              Simular 1º Acesso (Cliente Buffet)
            </button>

            <button
              type="button"
              disabled={submitting}
              onClick={handleEnterAsMentor}
              className="w-full min-h-[42px] px-4 py-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 hover:border-slate-300 disabled:opacity-60 text-slate-700 text-xs font-medium flex items-center justify-center gap-2 transition-colors"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-zinc-800 shrink-0" aria-hidden="true" />
              Entrar como Mentor / Super Admin
            </button>
          </div>
        </div>
      </main>
    </div>
  );
}
