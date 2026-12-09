import { useState } from 'react';
import { ArrowUpRight, CheckCircle2, Lock } from 'lucide-react';
import { MODULE_ICON_MAP } from '../../components/layout/navigationConfig';
import { BRAND_CONFIG } from '../../config/brand';
import { useWorkspace } from '../../contexts/WorkspaceContext';
import { ADDON_MODULES, CORE_MODULES } from '../../services/seedData';
import type { AddonModuleId } from '../../types';
import { formatCurrencyBRL } from '../../utils/formatters';
import { countEnabledAddons } from '../../utils/workspaceMetrics';

export function LojaModulosPage() {
  const { subscription, toggleAddonModule, navigate } = useWorkspace();
  const [filter, setFilter] = useState<'ALL' | 'ACTIVE' | 'AVAILABLE'>('ALL');

  const activeCount = countEnabledAddons(subscription);
  const monthlyAddonTotal = ADDON_MODULES.reduce(
    (sum, mod) => sum + (subscription.enabledAddons[mod.id as AddonModuleId] ? mod.monthlyPrice : 0),
    0
  );

  const visibleAddons = ADDON_MODULES.filter((mod) => {
    const enabled = subscription.enabledAddons[mod.id as AddonModuleId];
    if (filter === 'ACTIVE') return enabled;
    if (filter === 'AVAILABLE') return !enabled;
    return true;
  });

  return (
    <div className="space-y-8">
      {/* Header & Summary */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <p className="text-xs text-slate-500">
            {subscription.planName} · Renovação {subscription.renewalDate}
          </p>
          <h1 className="text-2xl sm:text-3xl font-semibold text-slate-900 tracking-tight mt-1">
            Loja de Módulos (Planos & Add-ons)
          </h1>
          <p className="text-sm text-slate-600 mt-1 max-w-2xl">
            Ative ou desative módulos sob demanda para simular em tempo real o comportamento de
            feature flags, cadeados na barra lateral e telas de bloqueio da plataforma.
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl px-5 py-3.5 flex items-center gap-6 self-start lg:self-auto">
          <div>
            <p className="text-[11px] text-slate-500">Módulos Ativos</p>
            <p className="font-mono tabular-nums text-lg font-semibold text-slate-900">
              {activeCount} / {ADDON_MODULES.length}
            </p>
          </div>
          <div className="w-px h-8 bg-slate-200" aria-hidden="true" />
          <div>
            <p className="text-[11px] text-slate-500">Total Add-ons / mês</p>
            <p className="font-mono tabular-nums text-lg font-semibold text-emerald-700">
              {formatCurrencyBRL(monthlyAddonTotal)}
            </p>
          </div>
        </div>
      </div>

      {/* Filter Tabs */}
      <div
        className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl"
        role="tablist"
        aria-label="Filtrar módulos adicionais"
      >
        {(
          [
            { id: 'ALL', label: `Todos os Add-ons (${ADDON_MODULES.length})` },
            { id: 'ACTIVE', label: `Ativos (${activeCount})` },
            {
              id: 'AVAILABLE',
              label: `Disponíveis (${ADDON_MODULES.length - activeCount})`,
            },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={filter === tab.id}
            onClick={() => setFilter(tab.id)}
            className={`min-h-[36px] px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
              filter === tab.id
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Add-on Modules Showcase Grid */}
      <section aria-label="Módulos contratados separadamente" className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
        {visibleAddons.map((mod) => {
          const addonId = mod.id as AddonModuleId;
          const enabled = subscription.enabledAddons[addonId];
          const Icon = MODULE_ICON_MAP[addonId];

          return (
            <article
              key={mod.id}
              className={`bg-white rounded-2xl border p-6 flex flex-col justify-between gap-6 transition-colors ${
                enabled ? 'border-emerald-300/80' : 'border-slate-200'
              }`}
            >
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div
                    className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
                      enabled ? 'bg-zinc-900 text-amber-400' : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    <Icon className="w-5 h-5" aria-hidden="true" />
                  </div>

                  {/* Interactive Activation Switch */}
                  <button
                    type="button"
                    role="switch"
                    aria-checked={enabled}
                    aria-label={`${enabled ? 'Desativar' : 'Ativar'} módulo ${mod.name}`}
                    onClick={() => toggleAddonModule(addonId)}
                    className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
                      enabled ? 'bg-emerald-600' : 'bg-slate-300'
                    }`}
                  >
                    <span
                      className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition-transform ${
                        enabled ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>

                <div>
                  <div className="flex items-center gap-2 text-xs mb-1">
                    {enabled ? (
                      <span className="font-semibold text-emerald-700">Ativo na conta</span>
                    ) : (
                      <span className="font-medium text-slate-500 inline-flex items-center gap-1">
                        <Lock className="w-3 h-3" aria-hidden="true" />
                        Disponível para contratação
                      </span>
                    )}
                    <span className="text-slate-300" aria-hidden="true">
                      ·
                    </span>
                    <span className="font-mono tabular-nums font-medium text-slate-700">
                      {formatCurrencyBRL(mod.monthlyPrice)}/mês
                    </span>
                  </div>

                  <h2 className="text-lg font-semibold text-slate-900">{mod.name}</h2>
                  <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">{mod.tagline}</p>
                </div>

                <ul className="space-y-2 pt-3 border-t border-slate-100">
                  {mod.benefits.slice(0, 3).map((benefit) => (
                    <li
                      key={benefit}
                      className="flex items-start gap-2 text-xs text-slate-700 leading-relaxed"
                    >
                      <CheckCircle2
                        className={`w-3.5 h-3.5 mt-0.5 shrink-0 ${
                          enabled ? 'text-emerald-600' : 'text-amber-600'
                        }`}
                        aria-hidden="true"
                      />
                      <span>{benefit}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="pt-4 border-t border-slate-100 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => toggleAddonModule(addonId)}
                  className={`h-9 px-3.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                    enabled
                      ? 'border border-slate-200 text-slate-700 hover:bg-slate-50'
                      : 'bg-amber-600 hover:bg-amber-700 text-white'
                  }`}
                >
                  {enabled ? 'Simular Desativação' : 'Simular Ativação'}
                </button>

                <button
                  type="button"
                  onClick={() => navigate(addonId)}
                  className="text-xs font-semibold text-slate-700 hover:text-amber-700 inline-flex items-center gap-1 whitespace-nowrap"
                >
                  {enabled ? 'Abrir módulo' : 'Ver prévia'}
                  <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </article>
          );
        })}
      </section>

      {/* Included Core Modules Reference */}
      <section className="pt-4 border-t border-slate-200 space-y-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Núcleo Base (Sempre Ativos na Assinatura)
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Recursos essenciais incluídos sem custo adicional em todos os planos {BRAND_CONFIG.name}.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {CORE_MODULES.map((core) => {
            const Icon = MODULE_ICON_MAP[core.id];
            return (
              <div
                key={core.id}
                className="bg-white border border-slate-200 rounded-xl p-5 flex items-start gap-3.5"
              >
                <div className="w-9 h-9 rounded-lg bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
                  <Icon className="w-4 h-4" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-slate-900">{core.name}</h3>
                    <span className="text-[11px] font-medium text-emerald-700 whitespace-nowrap">
                      Incluído
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-1 leading-relaxed">{core.tagline}</p>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
