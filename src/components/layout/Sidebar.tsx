import { Cloud, Database, Lock, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { BrandLogo } from '../ui/BrandLogo';
import { BRAND_CONFIG } from '../../config/brand';
import { useAuth } from '../../contexts/AuthContext';
import { useWorkspace } from '../../contexts/WorkspaceContext';
import { getBackendModeLabel, isCloudflareApiConfigured } from '../../services/apiClient';
import { isAdminRole } from '../../types';
import {
  ADDON_NAV_ITEMS,
  ADMIN_NAV_ITEM,
  CORE_NAV_ITEMS,
  SETTINGS_NAV_ITEM,
} from './navigationConfig';

interface SidebarProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
}

export function Sidebar({ collapsed, onToggleCollapse }: SidebarProps) {
  const { user } = useAuth();
  const { currentRoute, navigate, hasModuleAccess } = useWorkspace();

  const isMentor = isAdminRole(user?.role, user?.email);
  const cloudflareConnected = isCloudflareApiConfigured();
  const backendModeLabel = getBackendModeLabel();

  return (
    <aside
      aria-label="Navegação principal"
      className={`hidden lg:flex flex-col shrink-0 bg-zinc-950 text-zinc-300 border-r border-zinc-800/80 h-screen sticky top-0 transition-[width] duration-200 ${
        collapsed ? 'w-[76px]' : 'w-[264px]'
      }`}
    >
      {/* Top brand bar */}
      <div className="h-16 px-4 flex items-center justify-between border-b border-zinc-800/80 shrink-0">
        <button
          type="button"
          onClick={() => navigate('dashboard')}
          className="text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 rounded-lg"
          aria-label={`Ir para Visão Geral do ${BRAND_CONFIG.name}`}
        >
          <BrandLogo variant={collapsed ? 'icon' : 'full'} surface="dark" size="sm" />
        </button>
        {!collapsed && (
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label="Recolher menu lateral"
            className="h-8 w-8 rounded-lg flex items-center justify-center text-zinc-400 hover:text-white hover:bg-zinc-900 transition-colors shrink-0"
          >
            <PanelLeftClose className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Scrollable menu */}
      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-6">
        {/* Core Section */}
        <div>
          {!collapsed && (
            <p className="px-3 mb-2 text-[11px] font-medium text-zinc-500 tracking-wide">
              Núcleo {BRAND_CONFIG.shortName}
            </p>
          )}
          <ul className="space-y-1">
            {CORE_NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = currentRoute === item.id;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => navigate(item.id)}
                    title={collapsed ? item.label : undefined}
                    aria-current={active ? 'page' : undefined}
                    className={`w-full min-h-[40px] px-3 py-2 rounded-lg text-sm font-medium flex items-center gap-3 transition-colors ${
                      collapsed ? 'justify-center' : 'justify-start'
                    } ${
                      active
                        ? 'bg-amber-500/15 text-amber-400'
                        : 'text-zinc-300 hover:text-white hover:bg-zinc-900'
                    }`}
                  >
                    <Icon
                      className={`w-[18px] h-[18px] shrink-0 ${
                        active ? 'text-amber-400' : 'text-zinc-400'
                      }`}
                      aria-hidden="true"
                    />
                    {!collapsed && <span className="truncate">{item.label}</span>}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>

        {/* Add-on Modules Section */}
        <div>
          {!collapsed && (
            <p className="px-3 mb-2 text-[11px] font-medium text-zinc-500 tracking-wide">
              Módulos de Gestão
            </p>
          )}
          <ul className="space-y-1">
            {ADDON_NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = currentRoute === item.id;
              const unlocked = hasModuleAccess(item.id);

              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => navigate(item.id)}
                    title={collapsed ? `${item.label}${unlocked ? '' : ' (Bloqueado)'}` : undefined}
                    aria-current={active ? 'page' : undefined}
                    className={`w-full min-h-[40px] px-3 py-2 rounded-lg text-sm font-medium flex items-center gap-3 transition-colors ${
                      collapsed ? 'justify-center relative' : 'justify-between'
                    } ${
                      active
                        ? 'bg-amber-500/15 text-amber-400'
                        : unlocked
                          ? 'text-zinc-300 hover:text-white hover:bg-zinc-900'
                          : 'text-zinc-500 hover:text-zinc-300 hover:bg-zinc-900/70'
                    }`}
                  >
                    <span className="flex items-center gap-3 min-w-0">
                      <Icon
                        className={`w-[18px] h-[18px] shrink-0 ${
                          active
                            ? 'text-amber-400'
                            : unlocked
                              ? 'text-zinc-400'
                              : 'text-zinc-600'
                        }`}
                        aria-hidden="true"
                      />
                      {!collapsed && <span className="truncate">{item.label}</span>}
                    </span>
                    {!unlocked && !collapsed && (
                      <Lock
                        className="w-3.5 h-3.5 text-zinc-600 shrink-0"
                        aria-label="Módulo não contratado"
                      />
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>

        {/* Exclusive Mentor Admin Section */}
        {isMentor && (
          <div>
            {!collapsed && (
              <p className="px-3 mb-2 text-[11px] font-medium text-amber-500/80 tracking-wide">
                Super Admin
              </p>
            )}
            <ul className="space-y-1">
              <li>
                <button
                  type="button"
                  onClick={() => navigate(ADMIN_NAV_ITEM.id)}
                  title={collapsed ? ADMIN_NAV_ITEM.label : undefined}
                  aria-current={currentRoute === ADMIN_NAV_ITEM.id ? 'page' : undefined}
                  className={`w-full min-h-[40px] px-3 py-2 rounded-lg text-sm font-medium flex items-center gap-3 transition-colors ${
                    collapsed ? 'justify-center' : 'justify-start'
                  } ${
                    currentRoute === ADMIN_NAV_ITEM.id
                      ? 'bg-amber-500/20 text-amber-300'
                      : 'text-amber-200/90 hover:text-white hover:bg-zinc-900'
                  }`}
                >
                  <ADMIN_NAV_ITEM.icon
                    className="w-[18px] h-[18px] text-amber-400 shrink-0"
                    aria-hidden="true"
                  />
                  {!collapsed && <span className="truncate">{ADMIN_NAV_ITEM.label}</span>}
                </button>
              </li>
            </ul>
          </div>
        )}
      </nav>

      {/* Bottom settings & expand trigger */}
      <div className="p-3 border-t border-zinc-800/80 space-y-1 shrink-0">
        <button
          type="button"
          onClick={() => navigate(SETTINGS_NAV_ITEM.id)}
          title={collapsed ? SETTINGS_NAV_ITEM.label : undefined}
          aria-current={currentRoute === SETTINGS_NAV_ITEM.id ? 'page' : undefined}
          className={`w-full min-h-[40px] px-3 py-2 rounded-lg text-sm font-medium flex items-center gap-3 transition-colors ${
            collapsed ? 'justify-center' : 'justify-start'
          } ${
            currentRoute === SETTINGS_NAV_ITEM.id
              ? 'bg-amber-500/15 text-amber-400'
              : 'text-zinc-400 hover:text-white hover:bg-zinc-900'
          }`}
        >
          <SETTINGS_NAV_ITEM.icon className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
          {!collapsed && <span className="truncate">{SETTINGS_NAV_ITEM.label}</span>}
        </button>

        {collapsed && (
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label="Expandir menu lateral"
            className="w-full min-h-[40px] px-3 py-2 rounded-lg flex items-center justify-center text-zinc-400 hover:text-white hover:bg-zinc-900 transition-colors"
          >
            <PanelLeftOpen className="w-4 h-4" />
          </button>
        )}

        {/* Discrete backend infrastructure badge */}
        <div
          title={backendModeLabel}
          className={`mt-1.5 pt-2 border-t border-zinc-800/70 flex items-center gap-2 text-[11px] font-medium ${
            collapsed ? 'justify-center px-1' : 'px-3'
          } ${cloudflareConnected ? 'text-emerald-400/90' : 'text-zinc-500'}`}
        >
          {cloudflareConnected ? (
            <Cloud className="w-3.5 h-3.5 shrink-0 text-emerald-400" aria-hidden="true" />
          ) : (
            <Database className="w-3.5 h-3.5 shrink-0 text-zinc-500" aria-hidden="true" />
          )}
          {!collapsed && <span className="truncate">{backendModeLabel}</span>}
        </div>
      </div>
    </aside>
  );
}
