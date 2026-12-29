import { useEffect, useRef, useState } from 'react';
import {
  Bell,
  Building2,
  Check,
  ChevronDown,
  LogOut,
  Plus,
  Settings,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useWorkspace } from '../../contexts/WorkspaceContext';
import { getUserRoleLabel } from '../../types';
import { getCompanyDisplayName, getCompanyDocument, getInitials } from '../../utils/formatters';
import { ConnectionStatusBadge } from '../common/OfflineIndicator';
import { PWAInstallButton } from '../common/PWAInstallButton';
import { TestDataBadge } from '../common/TestDataControls';
import { BrandLogo } from '../ui/BrandLogo';
import { BRAND_CONFIG } from '../../config/brand';
import { ROUTE_TITLES } from './navigationConfig';

function formatShortExpiry(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(date);
}

export function Header() {
  const { user, logout } = useAuth();
  const {
    companies,
    activeCompany,
    selectActiveCompany,
    currentRoute,
    navigate,
    notifications,
    markAllNotificationsRead,
  } = useWorkspace();

  const [companyMenuOpen, setCompanyMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);

  const headerRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (headerRef.current && !headerRef.current.contains(event.target as Node)) {
        setCompanyMenuOpen(false);
        setNotifOpen(false);
        setUserMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const unreadCount = notifications.filter((n) => !n.read).length;

  return (
    <header
      ref={headerRef}
      className="sticky top-0 z-30 h-14 lg:h-16 bg-white/95 backdrop-blur-sm border-b border-slate-200 px-4 lg:px-8 flex items-center justify-between gap-3"
    >
      {/* Left: Brand Logo (mobile/tablet), Workspace Switcher & Page Title */}
      <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
        <button
          type="button"
          onClick={() => navigate('dashboard')}
          aria-label={`Ir para Visão Geral ${BRAND_CONFIG.name}`}
          className="lg:hidden flex items-center shrink-0 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
        >
          <span className="sm:hidden">
            <BrandLogo variant="icon" surface="light" size="sm" />
          </span>
          <span className="hidden sm:inline-flex">
            <BrandLogo variant="full" surface="light" size="sm" />
          </span>
        </button>
        <div className="relative">
          <button
            type="button"
            onClick={() => {
              setCompanyMenuOpen((prev) => !prev);
              setNotifOpen(false);
              setUserMenuOpen(false);
            }}
            aria-expanded={companyMenuOpen}
            aria-haspopup="listbox"
            aria-label="Selecionar operação ativa"
            className="min-h-[40px] max-w-[185px] sm:max-w-[280px] px-2.5 sm:px-3 py-1.5 rounded-lg border border-slate-200 hover:border-slate-300 bg-slate-50/80 hover:bg-slate-100/80 flex items-center gap-2 transition-colors text-left"
          >
            <span className="w-7 h-7 rounded-md bg-zinc-900 text-amber-400 flex items-center justify-center shrink-0">
              <Building2 className="w-3.5 h-3.5" aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-slate-900 leading-tight">
                <span className="truncate">
                  {activeCompany ? getCompanyDisplayName(activeCompany) : 'Selecionar Operação'}
                </span>
                {activeCompany?.isTestData && (
                  <TestDataBadge
                    isTestData
                    testKind={activeCompany.testKind || activeCompany.type}
                    compact
                  />
                )}
              </span>
              {activeCompany && (
                <span className="hidden sm:block text-[11px] text-slate-500 truncate leading-tight mt-0.5">
                  {activeCompany.type} · {activeCompany.cityState}
                </span>
              )}
            </span>
            <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
          </button>

          {companyMenuOpen && (
            <div
              role="listbox"
              aria-label="Operações cadastradas"
              className="absolute left-0 mt-2 w-72 sm:w-80 bg-white border border-slate-200 rounded-xl shadow-xl shadow-slate-900/10 py-2 z-50"
            >
              <div className="px-3.5 py-2 border-b border-slate-100 flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-700">Operação Ativa</span>
                <span className="text-[11px] text-slate-400 font-mono tabular-nums">
                  {companies.length} {companies.length === 1 ? 'operação' : 'operações'}
                </span>
              </div>

              <div className="max-h-64 overflow-y-auto py-1">
                {companies.map((company) => {
                  const isSelected = activeCompany?.id === company.id;
                  return (
                    <button
                      key={company.id}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onClick={async () => {
                        await selectActiveCompany(company.id);
                        setCompanyMenuOpen(false);
                      }}
                      className={`w-full px-3.5 py-2.5 text-left flex items-start justify-between gap-2.5 transition-colors ${
                        isSelected ? 'bg-amber-50/70' : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <p className="text-sm font-medium text-slate-900 truncate">
                            {getCompanyDisplayName(company)}
                          </p>
                          {company.isTestData && (
                            <TestDataBadge
                              isTestData
                              testKind={company.testKind || company.type}
                              compact
                            />
                          )}
                        </div>
                        <p className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums truncate">
                          {company.type} · {getCompanyDocument(company)}
                        </p>
                      </div>
                      {isSelected && (
                        <Check
                          className="w-4 h-4 text-amber-600 mt-0.5 shrink-0"
                          aria-hidden="true"
                        />
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="pt-1.5 mt-1 border-t border-slate-100 px-2">
                <button
                  type="button"
                  onClick={() => {
                    setCompanyMenuOpen(false);
                    navigate('empresas');
                  }}
                  className="w-full min-h-[40px] px-3 py-2 rounded-lg text-xs font-semibold text-amber-700 hover:bg-amber-50 flex items-center gap-2 transition-colors"
                >
                  <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
                  Gerenciar ou adicionar operação PF/PJ
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="hidden xl:flex items-center gap-2 text-sm text-slate-400 min-w-0">
          <span aria-hidden="true">/</span>
          <span className="font-medium text-slate-700 truncate">
            {ROUTE_TITLES[currentRoute]}
          </span>
        </div>
      </div>

      {/* Right: Test Account Badge, Connection Status, PWA Install, Notifications & User Account */}
      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
        {user?.isTest && (
          <span
            title={
              formatShortExpiry(user.testExpiresAt)
                ? `Conta teste · expira em ${formatShortExpiry(user.testExpiresAt)}`
                : 'Conta teste'
            }
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-amber-300 bg-amber-50 text-amber-900 text-[11px] font-semibold whitespace-nowrap"
          >
            <span>Conta teste</span>
            {formatShortExpiry(user.testExpiresAt) && (
              <span className="hidden sm:inline font-normal text-amber-800">
                · expira em {formatShortExpiry(user.testExpiresAt)}
              </span>
            )}
          </span>
        )}
        <ConnectionStatusBadge />
        <div className="hidden sm:block">
          <PWAInstallButton compact />
        </div>
        {/* Notifications */}
        <div className="relative">
          <button
            type="button"
            onClick={() => {
              setNotifOpen((prev) => !prev);
              setCompanyMenuOpen(false);
              setUserMenuOpen(false);
            }}
            aria-expanded={notifOpen}
            aria-label={`Notificações${unreadCount > 0 ? `, ${unreadCount} não lidas` : ''}`}
            className="relative min-h-[44px] min-w-[44px] lg:min-h-[40px] lg:min-w-[40px] rounded-lg flex items-center justify-center text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors"
          >
            <Bell className="w-[18px] h-[18px]" aria-hidden="true" />
            {unreadCount > 0 && (
              <span className="absolute top-2 right-2 min-w-[16px] h-4 px-1 rounded-full bg-amber-600 text-white text-[10px] font-semibold font-mono tabular-nums flex items-center justify-center">
                {unreadCount}
              </span>
            )}
          </button>

          {notifOpen && (
            <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-white border border-slate-200 rounded-xl shadow-xl shadow-slate-900/10 overflow-hidden z-50">
              <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
                <span className="text-sm font-semibold text-slate-900">Notificações</span>
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={() => markAllNotificationsRead()}
                    className="text-xs font-medium text-amber-700 hover:text-amber-800"
                  >
                    Marcar como lidas
                  </button>
                )}
              </div>
              <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
                {notifications.length === 0 ? (
                  <div className="px-4 py-8 text-center">
                    <p className="text-xs font-medium text-slate-700">
                      Nenhuma notificação no momento
                    </p>
                    <p className="text-[11px] text-slate-400 mt-1">
                      Os avisos operacionais da sua conta aparecerão aqui.
                    </p>
                  </div>
                ) : (
                  notifications.map((notif) => (
                    <button
                      key={notif.id}
                      type="button"
                      onClick={() => {
                        setNotifOpen(false);
                        if (notif.targetRoute) navigate(notif.targetRoute);
                      }}
                      className={`w-full text-left px-4 py-3 hover:bg-slate-50 transition-colors ${
                        notif.read ? 'bg-white' : 'bg-amber-50/40'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-xs font-semibold text-slate-900 leading-snug">
                          {notif.title}
                        </p>
                        <span className="text-[11px] text-slate-400 whitespace-nowrap shrink-0">
                          {notif.timestamp}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 mt-1 leading-relaxed">{notif.detail}</p>
                    </button>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        {/* User Menu */}
        <div className="relative">
          <button
            type="button"
            onClick={() => {
              setUserMenuOpen((prev) => !prev);
              setCompanyMenuOpen(false);
              setNotifOpen(false);
            }}
            aria-expanded={userMenuOpen}
            aria-label="Menu do usuário"
            className="min-h-[44px] lg:min-h-[40px] pl-1.5 pr-2 py-1 rounded-lg hover:bg-slate-100 flex items-center gap-2.5 transition-colors"
          >
            {user?.avatarUrl ? (
              <img
                src={user.avatarUrl}
                alt={user.name}
                referrerPolicy="no-referrer"
                className="w-8 h-8 rounded-full object-cover border border-slate-200 shrink-0"
              />
            ) : (
              <span className="w-8 h-8 rounded-full bg-zinc-900 text-amber-400 text-xs font-semibold flex items-center justify-center shrink-0">
                {getInitials(user?.name || BRAND_CONFIG.monogram)}
              </span>
            )}
            <span className="hidden md:block text-left min-w-0 max-w-[140px]">
              <span className="block text-xs font-semibold text-slate-900 truncate leading-tight">
                {user?.name}
              </span>
              <span className="block text-[11px] text-slate-500 truncate leading-tight mt-0.5">
                {getUserRoleLabel(user?.role, user?.email)}
              </span>
            </span>
            <ChevronDown className="w-3.5 h-3.5 text-slate-400 hidden md:block shrink-0" />
          </button>

          {userMenuOpen && (
            <div className="absolute right-0 mt-2 w-64 bg-white border border-slate-200 rounded-xl shadow-xl shadow-slate-900/10 py-2 z-50">
              <div className="px-4 py-2.5 border-b border-slate-100">
                <p className="text-sm font-semibold text-slate-900 truncate">{user?.name}</p>
                <p className="text-xs text-slate-500 truncate mt-0.5">{user?.email}</p>
                <p className="text-[11px] font-medium text-amber-700 mt-1">
                  {getUserRoleLabel(user?.role, user?.email)}
                </p>
                {user?.isTest && (
                  <p className="text-[11px] font-medium text-amber-900 bg-amber-50 border border-amber-200 rounded px-2 py-1 mt-1.5">
                    Conta teste
                    {formatShortExpiry(user.testExpiresAt)
                      ? ` · expira em ${formatShortExpiry(user.testExpiresAt)}`
                      : ''}
                  </p>
                )}
              </div>

              <div className="py-1.5 px-2 space-y-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setUserMenuOpen(false);
                    navigate('configuracoes');
                  }}
                  className="w-full min-h-[40px] px-3 py-2 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-100 flex items-center gap-2.5 transition-colors"
                >
                  <Settings className="w-4 h-4 text-slate-500 shrink-0" aria-hidden="true" />
                  <span>Configurações da Conta</span>
                </button>
              </div>

              <div className="pt-1.5 mt-1 border-t border-slate-100 px-2">
                <button
                  type="button"
                  onClick={async () => {
                    setUserMenuOpen(false);
                    await logout();
                  }}
                  className="w-full min-h-[40px] px-3 py-2 rounded-lg text-xs font-medium text-red-600 hover:bg-red-50 flex items-center gap-2.5 transition-colors"
                >
                  <LogOut className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Sair da plataforma</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
