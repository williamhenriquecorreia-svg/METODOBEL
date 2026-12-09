import { useState } from 'react';
import { Building2, CheckCircle2, Layers, Settings2 } from 'lucide-react';
import { BRAND_CONFIG } from '../../config/brand';
import { useWorkspace } from '../../contexts/WorkspaceContext';
import type { AddonModuleId, ModuleDefinition } from '../../types';
import { getCompanyDisplayName, getCompanyDocument } from '../../utils/formatters';
import { MODULE_ICON_MAP } from '../layout/navigationConfig';

interface ModuleSkeletonLayoutProps {
  module: ModuleDefinition & { id: AddonModuleId };
}

export function ModuleSkeletonLayout({ module }: ModuleSkeletonLayoutProps) {
  const { activeCompany, navigate } = useWorkspace();
  const [activeTabId, setActiveTabId] = useState(module.plannedTabs[0]?.id || '');

  const Icon = MODULE_ICON_MAP[module.id];
  const currentTab =
    module.plannedTabs.find((tab) => tab.id === activeTabId) || module.plannedTabs[0];

  return (
    <div className="space-y-6">
      {/* Standardized Module Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-5 border-b border-slate-200">
        <div className="flex items-start gap-4">
          <div className="w-11 h-11 rounded-xl bg-zinc-900 text-amber-400 flex items-center justify-center shrink-0">
            <Icon className="w-5 h-5" aria-hidden="true" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span className="font-medium text-emerald-700">Módulo Ativo</span>
              <span aria-hidden="true">·</span>
              <span>
                {activeCompany ? getCompanyDisplayName(activeCompany) : 'Sem empresa ativa'}
              </span>
              {activeCompany && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{getCompanyDocument(activeCompany)}</span>
                </>
              )}
            </div>
            <h1 className="text-2xl font-semibold text-slate-900 tracking-tight mt-1">
              {module.name}
            </h1>
            <p className="text-sm text-slate-600 mt-1 max-w-2xl">{module.tagline}</p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => navigate('loja-modulos')}
          className="h-10 px-4 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap self-start lg:self-auto"
        >
          <Settings2 className="w-3.5 h-3.5" aria-hidden="true" />
          Gerenciar na Loja de Módulos
        </button>
      </div>

      {/* Planned Internal Tabs */}
      <div
        className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-xl"
        role="tablist"
        aria-label={`Abas internas de ${module.name}`}
      >
        {module.plannedTabs.map((tab) => {
          const isSelected = tab.id === currentTab?.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => setActiveTabId(tab.id)}
              className={`min-h-[38px] px-4 py-2 rounded-lg text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                isSelected
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Clean Architecture Ready Notice & Tab Blueprint */}
      {currentTab && (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-6 border-b border-slate-100">
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-amber-700">
                Estrutura Base Pronta · Próxima Etapa de Desenvolvimento
              </p>
              <h2 className="text-lg font-semibold text-slate-900">{currentTab.label}</h2>
              <p className="text-sm text-slate-600 max-w-2xl leading-relaxed">
                {currentTab.description}
              </p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
              <Layers className="w-5 h-5" aria-hidden="true" />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {currentTab.deliverables.map((deliverable, index) => (
              <div
                key={deliverable}
                className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2"
              >
                <span className="text-xs font-mono tabular-nums text-slate-400">
                  0{index + 1}.
                </span>
                <p className="text-sm font-semibold text-slate-900">{deliverable}</p>
                <p className="text-xs text-slate-500 leading-relaxed">
                  Entidade preparada para persistência isolada por empresa ativa.
                </p>
              </div>
            ))}
          </div>

          <div className="pt-4 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-500">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
              <span>
                Módulo desbloqueado e conectado ao contexto multi-empresa da {BRAND_CONFIG.name}.
              </span>
            </div>
            {activeCompany && (
              <div className="flex items-center gap-1.5 text-slate-600 font-medium">
                <Building2 className="w-3.5 h-3.5 text-amber-600 shrink-0" aria-hidden="true" />
                <span>Escopo ativo: {getCompanyDisplayName(activeCompany)}</span>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
