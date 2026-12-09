/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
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

function WorkspaceRouter() {
  const { user, isLoading } = useAuth();
  const { currentRoute, isLoadingWorkspace, needsOnboarding } = useWorkspace();

  if (isLoading || (user && isLoadingWorkspace)) {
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

  if (!user) {
    return <LoginPage />;
  }

  if (user.mustChangePassword) {
    return <FirstAccessPasswordPage />;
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

  return <AppShell>{renderPage()}</AppShell>;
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

  useEffect(() => {
    const syncPublicRoute = () => {
      setPublicSignToken(extractPublicSignToken(window.location.pathname));
      setPublicProposalToken(extractPublicProposalToken(window.location.pathname));
      setPublicPortalToken(extractPublicPortalToken(window.location.pathname));
    };
    window.addEventListener('popstate', syncPublicRoute);
    return () => window.removeEventListener('popstate', syncPublicRoute);
  }, []);

  if (publicSignToken) {
    return (
      <ToastProvider>
        <PublicSignPage token={publicSignToken} />
        <ToastContainer />
      </ToastProvider>
    );
  }

  if (publicProposalToken) {
    return (
      <ToastProvider>
        <PublicProposalPage token={publicProposalToken} />
        <ToastContainer />
      </ToastProvider>
    );
  }

  if (publicPortalToken) {
    return (
      <ToastProvider>
        <PublicClientPortalPage token={publicPortalToken} />
        <ToastContainer />
      </ToastProvider>
    );
  }

  return (
    <ToastProvider>
      <AuthProvider>
        <WorkspaceProvider>
          <WorkspaceRouter />
          <ToastContainer />
        </WorkspaceProvider>
      </AuthProvider>
    </ToastProvider>
  );
}
