import { ArrowRight, CheckCircle2, Lock, Store } from 'lucide-react';
import { BRAND_CONFIG } from '../../config/brand';
import { useWorkspace } from '../../contexts/WorkspaceContext';
import type { AddonModuleId, ModuleDefinition } from '../../types';
import { formatCurrencyBRL } from '../../utils/formatters';
import { MODULE_ICON_MAP } from '../layout/navigationConfig';

interface ModulePaywallProps {
  module: ModuleDefinition & { id: AddonModuleId };
}

export function ModulePaywall({ module }: ModulePaywallProps) {
  const { toggleAddonModule, navigate } = useWorkspace();
  const Icon = MODULE_ICON_MAP[module.id];

  return (
    <div className="max-w-4xl mx-auto">
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        {/* Top executive banner */}
        <div className="bg-zinc-950 text-white px-6 sm:px-10 py-8 sm:py-10">
          <div className="flex items-center gap-3 text-xs text-amber-400 font-medium mb-4">
            <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Módulo Adicional · Não contratado na sua conta</span>
          </div>

          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
            <div className="max-w-xl">
              <div className="flex items-center gap-3.5 mb-3">
                <div className="w-11 h-11 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-400 flex items-center justify-center shrink-0">
                  <Icon className="w-5 h-5" aria-hidden="true" />
                </div>
                <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-white">
                  {module.name}
                </h1>
              </div>
              <p className="text-sm sm:text-base text-zinc-300 leading-relaxed">
                {module.description}
              </p>
            </div>

            <div className="md:text-right shrink-0">
              <p className="text-xs text-zinc-400">Adicional mensal</p>
              <p className="font-mono tabular-nums text-2xl sm:text-3xl font-semibold text-white mt-0.5">
                {formatCurrencyBRL(module.monthlyPrice)}
                <span className="text-xs font-sans font-normal text-zinc-400"> /mês</span>
              </p>
            </div>
          </div>
        </div>

        {/* Benefits & Mechanism-to-Outcome */}
        <div className="p-6 sm:p-10 space-y-8">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-8">
            <div className="md:col-span-7 space-y-4">
              <h2 className="text-base font-semibold text-slate-900">
                O que é liberado imediatamente ao ativar
              </h2>
              <ul className="space-y-3">
                {module.benefits.map((benefit) => (
                  <li key={benefit} className="flex items-start gap-3 text-sm text-slate-700">
                    <CheckCircle2
                      className="w-4 h-4 text-emerald-600 mt-0.5 shrink-0"
                      aria-hidden="true"
                    />
                    <span>{benefit}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="md:col-span-5 bg-slate-50 border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-5">
              <div>
                <p className="text-xs font-medium text-slate-500">Impacto esperado na operação</p>
                <p className="text-base font-semibold text-slate-900 mt-1.5 leading-snug">
                  {module.outcomeMetric}
                </p>
                <p className="text-xs text-slate-600 mt-3 leading-relaxed">
                  Totalmente integrado às suas empresas PF e PJ cadastradas na {BRAND_CONFIG.name}. Sem
                  retrabalho de cadastro.
                </p>
              </div>

              <div className="pt-4 border-t border-slate-200">
                <p className="text-xs text-slate-500 mb-3">
                  Abas estruturadas incluídas: {module.plannedTabs.map((t) => t.label).join(' · ')}
                </p>
                <button
                  type="button"
                  onClick={() => toggleAddonModule(module.id, true)}
                  className="w-full h-11 px-4 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                >
                  Ativar Módulo Agora
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>

          <div className="pt-6 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <p className="text-xs text-slate-500">
              Ambiente de simulação ativo: você pode ativar ou desativar qualquer módulo a qualquer
              momento na Loja de Módulos.
            </p>
            <button
              type="button"
              onClick={() => navigate('loja-modulos')}
              className="text-xs font-semibold text-slate-700 hover:text-amber-700 flex items-center gap-1.5 whitespace-nowrap"
            >
              <Store className="w-4 h-4" aria-hidden="true" />
              Ver todos os módulos na Loja
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
