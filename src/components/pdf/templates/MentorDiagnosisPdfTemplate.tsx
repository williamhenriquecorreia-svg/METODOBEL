import { BRAND_CONFIG } from '../../../config/brand';
import { ADDON_MODULES } from '../../../services/seedData';
import type { ActionPlanItem, AddonModuleId, ClientAccount } from '../../../types';
import { formatCurrencyBRL } from '../../../utils/formatters';

interface MentorDiagnosisPdfTemplateProps {
  client: ClientAccount;
  metrics: {
    tpv: number;
    overdue: number;
    margin: number;
    eventsCount: number;
  };
  actionTasks: Omit<ActionPlanItem, 'completed'>[];
}

const SUBSCRIPTION_LABELS: Record<ClientAccount['subscriptionStatus'], string> = {
  ATIVA: 'Assinatura Ativa',
  TRIAL: 'Período Trial (14 dias)',
  ATRASADA: 'Pagamento em Atraso',
  PENDENTE_PRIMEIRO_ACESSO: 'Pendente de 1º Acesso',
  SUSPENSA: 'Acesso Suspenso',
};

export function MentorDiagnosisPdfTemplate({
  client,
  metrics,
  actionTasks,
}: MentorDiagnosisPdfTemplateProps) {
  const completedCount = Math.round((client.mentorshipProgress / 100) * actionTasks.length);

  return (
    <div className="space-y-6">
      {/* Mentee Executive Profile */}
      <section className="border-2 border-slate-900 rounded-lg p-4 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs pdf-avoid-break">
        <div className="sm:col-span-2">
          <p className="text-[10px] font-bold uppercase tracking-wider text-amber-700">
            Diagnóstico Executivo de Mentoria · Uso Exclusivo do Mentor
          </p>
          <h2 className="font-serif text-lg font-bold text-slate-950 mt-0.5">
            {client.companyName}
          </h2>
          <p className="text-slate-700 mt-0.5">
            Responsável: <strong>{client.ownerName}</strong> · {client.companyType} ·{' '}
            {client.cityState}
          </p>
          <p className="text-[11px] font-mono text-slate-500 mt-0.5">{client.email}</p>
        </div>
        <div className="sm:text-right border-t sm:border-t-0 pt-2 sm:pt-0 border-slate-200">
          <span className="text-[10px] uppercase tracking-wide text-slate-500 block">
            Plano &amp; Situação
          </span>
          <p className="font-bold text-slate-950 mt-0.5">{client.planName}</p>
          <p className="font-mono tabular-nums text-slate-700 mt-0.5">
            MRR: {formatCurrencyBRL(client.mrr)}/mês
          </p>
          <p className="text-[11px] font-semibold text-slate-800 mt-0.5">
            {SUBSCRIPTION_LABELS[client.subscriptionStatus]}
          </p>
        </div>
      </section>

      {/* 1. Mentee Performance KPIs */}
      <section className="pdf-avoid-break">
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900 pb-2 border-b border-slate-300 mb-3">
          1. Indicadores de Performance do Mentorado
        </h3>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="border border-slate-300 rounded-lg p-3">
            <p className="text-[10px] uppercase tracking-wide text-slate-500">
              Faturamento / TPV
            </p>
            <p className="font-mono tabular-nums text-sm font-bold text-slate-950 mt-1">
              {formatCurrencyBRL(metrics.tpv)}
            </p>
          </div>
          <div className="border border-slate-300 rounded-lg p-3">
            <p className="text-[10px] uppercase tracking-wide text-slate-500">Margem Média</p>
            <p className="font-mono tabular-nums text-sm font-bold text-slate-950 mt-1">
              {metrics.margin}%
            </p>
            <p className="text-[10px] text-slate-500 mt-0.5">
              Meta {BRAND_CONFIG.shortName}: ≥ 35%
            </p>
          </div>
          <div className="border border-slate-300 rounded-lg p-3">
            <p className="text-[10px] uppercase tracking-wide text-slate-500">Inadimplência</p>
            <p className="font-mono tabular-nums text-sm font-bold text-slate-950 mt-1">
              {formatCurrencyBRL(metrics.overdue)}
            </p>
            <p className="text-[10px] text-slate-500 mt-0.5">
              {metrics.eventsCount} evento(s) no ciclo
            </p>
          </div>
          <div className="border-2 border-slate-900 rounded-lg p-3">
            <p className="text-[10px] uppercase tracking-wide text-slate-600 font-semibold">
              Progresso Mentoria
            </p>
            <p className="font-mono tabular-nums text-base font-bold text-slate-950 mt-1">
              {client.mentorshipProgress}%
            </p>
            <p className="text-[10px] text-slate-600 mt-0.5">
              {completedCount}/{actionTasks.length} marcos concluídos
            </p>
          </div>
        </div>
      </section>

      {/* 2. Active Modules Matrix */}
      <section className="pdf-avoid-break">
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900 pb-2 border-b border-slate-300 mb-3">
          2. Módulos Contratados &amp; Adoção na Plataforma
        </h3>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
          {ADDON_MODULES.map((mod) => {
            const active = client.enabledAddons.includes(mod.id as AddonModuleId);
            return (
              <div
                key={mod.id}
                className={`rounded-md p-2.5 border flex items-center justify-between gap-2 ${
                  active ? 'border-slate-900 bg-slate-50' : 'border-slate-200 text-slate-400'
                }`}
              >
                <span className={active ? 'font-semibold text-slate-950' : 'text-slate-500'}>
                  {mod.shortName}
                </span>
                <span className="font-mono text-[10px] font-bold">
                  {active ? '[ ATIVO ]' : '[ OFF ]'}
                </span>
              </div>
            );
          })}
        </div>
      </section>

      {/* 3. Mentorship Tasks Progress */}
      <section className="pdf-avoid-break">
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900 pb-2 border-b border-slate-300 mb-3">
          3. Trilha de Tarefas da Mentoria ({client.mentorshipProgress}% concluído)
        </h3>
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-slate-400 text-[10px] uppercase tracking-wide text-slate-600">
              <th className="py-1.5 pr-2 w-16 text-center">Status</th>
              <th className="py-1.5 px-2 w-36">Pilar</th>
              <th className="py-1.5 px-2">Entrega / Tarefa</th>
              <th className="py-1.5 pl-2 text-right w-24">Prazo Ref.</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {actionTasks.map((task, idx) => {
              const isDone = idx < completedCount;
              return (
                <tr key={task.id}>
                  <td className="py-2 pr-2 text-center font-mono text-[11px] font-bold text-slate-900">
                    {isDone ? '[ X ]' : '[   ]'}
                  </td>
                  <td className="py-2 px-2 font-medium text-slate-700 whitespace-nowrap">
                    {task.pillar}
                  </td>
                  <td className="py-2 px-2 text-slate-950">{task.title}</td>
                  <td className="py-2 pl-2 text-right font-mono text-[11px] text-slate-600 whitespace-nowrap">
                    {task.dueLabel}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      {/* 4. Meeting Notes & Next 30-Day Action Plan */}
      <section className="border border-slate-300 rounded-lg p-4 space-y-4 pdf-avoid-break">
        <div>
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900">
            4. Anotações do Encontro &amp; Plano de Ação (Próximos 30 Dias)
          </h3>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Gargalos identificados, decisões de precificação/margem e compromissos para a próxima sessão:
          </p>
        </div>

        <div className="space-y-4 pt-1">
          {[1, 2, 3, 4, 5, 6].map((line) => (
            <div key={line} className="border-b border-dotted border-slate-400 h-5" />
          ))}
        </div>

        <div className="pt-4 grid grid-cols-1 sm:grid-cols-2 gap-6 text-xs">
          <div>
            <p className="text-slate-600">Próximo encontro agendado: ____ / ____ / ________</p>
          </div>
          <div className="sm:text-right">
            <p className="text-slate-600">
              Mentor Responsável: __________________________________
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
