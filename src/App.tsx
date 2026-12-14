/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
import { PreviewEnvironmentBanner } from './components/common/PreviewEnvironmentBanner';
import { ToastContainer } from './components/common/ToastContainer';
import { AppShell } from './components/layout/AppShell';
import { BrandLogo } from './components/ui/BrandLogo';
import { BRAND_CONFIG } from './config/brand';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { ToastProvider } from './contexts/ToastContext';
import { WorkspaceProvider, useWorkspace } from './contexts/WorkspaceContext';
import { isAdminRole } from './types';
import { AcervoModule } from './modules/acervo/AcervoModule';
import { TorreMentorModule } from './modules/admin-mentor/TorreMentorModule';
import { ComercialModule } from './modules/comercial/ComercialModule';
import { EquipeModule } from './modules/equipe/EquipeModule';
import { FinanceiroModule } from './modules/financeiro/FinanceiroModule';
import { JuridicoModule } from './modules/juridico/JuridicoModule';
import { OperacionalModule } from './modules/operacional/OperacionalModule';
import { FirstAccessPasswordPage } from './pages/auth/FirstAccessPasswordPage';
import { LoginPage } from './pages/auth/LoginPage';
import { ResetPasswordPage } from './pages/auth/ResetPasswordPage';
import { TotpChallengePage } from './pages/auth/TotpChallengePage';
import { TotpSetupPage } from './pages/auth/TotpSetupPage';
import { ClientesEventosPage } from './pages/core/ClientesEventosPage';
import { ConfiguracoesPage } from './pages/core/ConfiguracoesPage';
import { DashboardPage } from './pages/core/DashboardPage';
import { EmpresasPage } from './pages/core/EmpresasPage';
import { LojaModulosPage } from './pages/core/LojaModulosPage';
import { MentoriaPage } from './pages/core/MentoriaPage';
import { OnboardingPage } from './pages/onboarding/OnboardingPage';
import { PublicClientPortalPage } from './pages/public/PublicClientPortalPage';
import { PublicProposalPage } from './pages/public/PublicProposalPage';
import { PublicSignPage } from './pages/public/PublicSignPage';

function extractPublicSignToken(pathname: string): string | null {
  const match = /^\/assinar\/([^/]+)\/?$/.exec(pathname);
  return match ? decodeURIComponent(match[1]) : null;
}

function extractPublicProposalToken(pathname: string): string | null {
  const match = /^\/proposta\/([^/]+)\/?$/.exec(pathname);
  return match ? decodeURIComponent(match[1]) : null;
}

function extractPublicPortalToken(pathname: string): string | null {
  const match = /^\/portal-cliente\/([^/]+)\/?$/.exec(pathname);
  return match ? decodeURIComponent(match[1]) : null;
}

function extractPasswordResetToken(pathname: string, search: string): string | null {
  if (!/^\/redefinir-senha\/?$/.test(pathname)) return null;
  const params = new URLSearchParams(search);
  const token = params.get('token')?.trim();
  return token && token.length > 0 ? token : null;
}

function WorkspaceRouter() {
  const {
    user,
    authStage,
    pendingSteps,
    recoveryWarning,
    dismissRecoveryWarning,
    isLoading,
  } = useAuth();
  const { currentRoute, isLoadingWorkspace, needsOnboarding, navigate } = useWorkspace();

  if (isLoading || (authStage === 'AUTHENTICATED' && user && isLoadingWorkspace)) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="text-center space-y-3">
          <div className="w-12 h-12 mx-auto rounded-xl bg-zinc-950 flex items-center justify-center shadow-sm">
            <BrandLogo variant="icon" surface="dark" size="sm" />
          </div>
          <p className="text-sm font-medium text-slate-600">Carregando {BRAND_CONFIG.name}...</p>
        </div>
      </div>
    );
  }

  if (authStage === 'UNAUTHENTICATED') {
    return <LoginPage />;
  }

  if (authStage === 'TOTP_CHALLENGE') {
    return <TotpChallengePage />;
  }

  if (authStage === 'ONBOARDING') {
    if (pendingSteps.mustChangePassword || user?.mustChangePassword) {
      return <FirstAccessPasswordPage />;
    }
    if (pendingSteps.mustSetupTotp && user?.totpEnabled !== true) {
      return <TotpSetupPage mode="onboarding" />;
    }
    return <LoginPage />;
  }

  if (authStage === 'RECOVERY_CODES') {
    return <TotpSetupPage mode="recovery_only" />;
  }

  if (!user) {
    return <LoginPage />;
  }

  if (user.mustChangePassword) {
    return <FirstAccessPasswordPage />;
  }

  if (user.totpEnabled === false && pendingSteps.mustSetupTotp) {
    return <TotpSetupPage mode="onboarding" />;
  }

  if (needsOnboarding) {
    return <OnboardingPage />;
  }

  const renderPage = () => {
    switch (currentRoute) {
      case 'dashboard':
        return <DashboardPage />;
      case 'clientes-eventos':
        return <ClientesEventosPage />;
      case 'mentoria':
        return <MentoriaPage />;
      case 'empresas':
        return <EmpresasPage />;
      case 'loja-modulos':
        return <LojaModulosPage />;
      case 'configuracoes':
        return <ConfiguracoesPage />;
      case 'financeiro':
        return <FinanceiroModule />;
      case 'juridico':
        return <JuridicoModule />;
      case 'comercial':
        return <ComercialModule />;
      case 'operacional':
        return <OperacionalModule />;
      case 'equipe':
        return <EquipeModule />;
      case 'acervo':
        return <AcervoModule />;
      case 'torre-mentor':
        return isAdminRole(user.role, user.email) ? <TorreMentorModule /> : <DashboardPage />;
      default:
        return <DashboardPage />;
    }
  };

  return (
    <AppShell>
      {recoveryWarning && (
        <div
          role="alert"
          className="mb-6 p-4 rounded-xl bg-amber-50 border border-amber-300 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <p className="text-xs text-amber-950 font-medium leading-relaxed">{recoveryWarning}</p>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => navigate('configuracoes')}
              className="h-8 px-3 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold"
            >
              Gerar novos códigos
            </button>
            <button
              type="button"
              onClick={dismissRecoveryWarning}
              className="h-8 px-2.5 rounded-lg border border-amber-300 text-amber-900 text-xs font-medium hover:bg-amber-100"
            >
              Dispensar
            </button>
          </div>
        </div>
      )}
      {renderPage()}
    </AppShell>
  );
}

export default function App() {
  const [publicSignToken, setPublicSignToken] = useState<string | null>(() =>
    extractPublicSignToken(window.location.pathname)
  );
  const [publicProposalToken, setPublicProposalToken] = useState<string | null>(() =>
    extractPublicProposalToken(window.location.pathname)
  );
  const [publicPortalToken, setPublicPortalToken] = useState<string | null>(() =>
    extractPublicPortalToken(window.location.pathname)
  );
  const [passwordResetToken, setPasswordResetToken] = useState<string | null>(() =>
    extractPasswordResetToken(window.location.pathname, window.location.search)
  );

  useEffect(() => {
    const syncPublicRoute = () => {
      setPublicSignToken(extractPublicSignToken(window.location.pathname));
      setPublicProposalToken(extractPublicProposalToken(window.location.pathname));
      setPublicPortalToken(extractPublicPortalToken(window.location.pathname));
      setPasswordResetToken(
        extractPasswordResetToken(window.location.pathname, window.location.search)
      );
    };
    window.addEventListener('popstate', syncPublicRoute);
    return () => window.removeEventListener('popstate', syncPublicRoute);
  }, []);

  if (passwordResetToken) {
    return (
      <ToastProvider>
        <PreviewEnvironmentBanner />
        <ResetPasswordPage token={passwordResetToken} />
        <ToastContainer />
      </ToastProvider>
    );
  }

  if (publicSignToken) {
    return (
      <ToastProvider>
        <PreviewEnvironmentBanner />
        <PublicSignPage token={publicSignToken} />
        <ToastContainer />
      </ToastProvider>
    );
  }

  if (publicProposalToken) {
    return (
      <ToastProvider>
        <PreviewEnvironmentBanner />
        <PublicProposalPage token={publicProposalToken} />
        <ToastContainer />
      </ToastProvider>
    );
  }

  if (publicPortalToken) {
    return (
      <ToastProvider>
        <PreviewEnvironmentBanner />
        <PublicClientPortalPage token={publicPortalToken} />
        <ToastContainer />
      </ToastProvider>
    );
  }

  return (
    <ToastProvider>
      <AuthProvider>
        <WorkspaceProvider>
          <PreviewEnvironmentBanner />
          <WorkspaceRouter />
          <ToastContainer />
        </WorkspaceProvider>
      </AuthProvider>
    </ToastProvider>
  );
}
