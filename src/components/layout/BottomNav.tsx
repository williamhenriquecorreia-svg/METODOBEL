import { useState } from 'react';
import {
  CalendarHeart,
  GraduationCap,
  LayoutDashboard,
  Lock,
  Menu,
  Store,
  X,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useWorkspace } from '../../contexts/WorkspaceContext';
import { isAdminRole, type AppRouteId } from '../../types';
import { BrandLogo } from '../ui/BrandLogo';
import { BRAND_CONFIG } from '../../config/brand';
import {
  ADDON_NAV_ITEMS,
  ADMIN_NAV_ITEM,
  CORE_NAV_ITEMS,
  SETTINGS_NAV_ITEM,
} from './navigationConfig';

const MOBILE_PRIMARY_TABS: { id: AppRouteId; label: string; icon: typeof LayoutDashboard }[] = [
  { id: 'dashboard', label: 'Início', icon: LayoutDashboard },
  { id: 'clientes-eventos', label: 'Eventos', icon: CalendarHeart },
  { id: 'mentoria', label: 'Mentoria', icon: GraduationCap },
  { id: 'loja-modulos', label: 'Módulos', icon: Store },
];

export function BottomNav() {
  const { user } = useAuth();
  const { currentRoute, navigate, hasModuleAccess } = useWorkspace();
  const [drawerOpen, setDrawerOpen] = useState(false);

  const isMentor = isAdminRole(user?.role, user?.email);

  const handleDrawerNavigate = (route: AppRouteId) => {
    navigate(route);
    setDrawerOpen(false);
  };

  return (
    <>
      {/* Compact fixed mobile bottom tab bar (60px high, keeping combined sticky bars <15%) */}
      <nav
        aria-label="Navegação inferior mobile"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 pb-safe"
      >
        <div className="grid grid-cols-5 h-14 items-center">
          {MOBILE_PRIMARY_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = currentRoute === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => navigate(tab.id)}
                aria-current={active ? 'page' : undefined}
                className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 transition-colors ${
                  active ? 'text-amber-600' : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                <Icon className="w-5 h-5" aria-hidden="true" />
                <span className="text-[10px] font-medium leading-none">{tab.label}</span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-expanded={drawerOpen}
            aria-label="Abrir menu completo de módulos"
            className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 transition-colors ${
              drawerOpen ? 'text-amber-600' : 'text-slate-500 hover:text-slate-900'
            }`}
          >
            <Menu className="w-5 h-5" aria-hidden="true" />
            <span className="text-[10px] font-medium leading-none">Menu</span>
          </button>
        </div>
      </nav>

      {/* Mobile Drawer for all modules & settings */}
      {drawerOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 bg-zinc-950/60 backdrop-blur-xs flex justify-end"
          role="dialog"
          aria-modal="true"
          aria-label={`Menu completo ${BRAND_CONFIG.name}`}
          onClick={(e) => {
            if (e.target === e.currentTarget) setDrawerOpen(false);
          }}
        >
          <div className="w-[86vw] max-w-xs bg-zinc-950 text-zinc-200 h-full flex flex-col shadow-2xl">
            <div className="h-14 px-5 border-b border-zinc-800 flex items-center justify-between shrink-0">
              <BrandLogo variant="full" surface="dark" size="sm" />
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Fechar menu"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center text-zinc-400 hover:text-white rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-4 py-5 space-y-6">
              <div>
                <p className="px-3 mb-2 text-[11px] font-medium text-zinc-500">
                  Núcleo {BRAND_CONFIG.shortName}
                </p>
                <div className="space-y-1">
                  {CORE_NAV_ITEMS.map((item) => {
                    const Icon = item.icon;
                    const active = currentRoute === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleDrawerNavigate(item.id)}
                        className={`w-full min-h-[44px] px-3 py-2.5 rounded-lg text-sm font-medium flex items-center gap-3 ${
                          active
                            ? 'bg-amber-500/15 text-amber-400'
                            : 'text-zinc-300 hover:bg-zinc-900'
                        }`}
                      >
                        <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span className="truncate">{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <p className="px-3 mb-2 text-[11px] font-medium text-zinc-500">
                  Módulos de Gestão
                </p>
                <div className="space-y-1">
                  {ADDON_NAV_ITEMS.map((item) => {
                    const Icon = item.icon;
                    const active = currentRoute === item.id;
                    const unlocked = hasModuleAccess(item.id);
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleDrawerNavigate(item.id)}
                        className={`w-full min-h-[44px] px-3 py-2.5 rounded-lg text-sm font-medium flex items-center justify-between gap-2 ${
                          active
                            ? 'bg-amber-500/15 text-amber-400'
                            : unlocked
                              ? 'text-zinc-300 hover:bg-zinc-900'
                              : 'text-zinc-500 hover:bg-zinc-900/70'
                        }`}
                      >
                        <span className="flex items-center gap-3 min-w-0">
                          <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                          <span className="truncate">{item.label}</span>
                        </span>
                        {!unlocked && (
                          <Lock
                            className="w-3.5 h-3.5 text-zinc-600 shrink-0"
                            aria-label="Módulo bloqueado"
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {isMentor && (
                <div>
                  <p className="px-3 mb-2 text-[11px] font-medium text-amber-500/80">Super Admin</p>
                  <button
                    type="button"
                    onClick={() => handleDrawerNavigate(ADMIN_NAV_ITEM.id)}
                    className={`w-full min-h-[44px] px-3 py-2.5 rounded-lg text-sm font-medium flex items-center gap-3 ${
                      currentRoute === ADMIN_NAV_ITEM.id
                        ? 'bg-amber-500/20 text-amber-300'
                        : 'text-amber-200 hover:bg-zinc-900'
                    }`}
                  >
                    <ADMIN_NAV_ITEM.icon className="w-4 h-4 text-amber-400 shrink-0" />
                    <span>{ADMIN_NAV_ITEM.label}</span>
                  </button>
                </div>
              )}

              <div className="pt-4 border-t border-zinc-800">
                <button
                  type="button"
                  onClick={() => handleDrawerNavigate(SETTINGS_NAV_ITEM.id)}
                  className={`w-full min-h-[44px] px-3 py-2.5 rounded-lg text-sm font-medium flex items-center gap-3 ${
                    currentRoute === SETTINGS_NAV_ITEM.id
                      ? 'bg-amber-500/15 text-amber-400'
                      : 'text-zinc-400 hover:bg-zinc-900'
                  }`}
                >
                  <SETTINGS_NAV_ITEM.icon className="w-4 h-4 shrink-0" />
                  <span>{SETTINGS_NAV_ITEM.label}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
