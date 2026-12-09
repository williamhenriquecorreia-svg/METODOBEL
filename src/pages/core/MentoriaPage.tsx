import { useEffect, useState } from 'react';
import { BookOpen, Calendar, CheckCircle2, Circle, Clock, FileText, Video } from 'lucide-react';
import { StatusBadge } from '../../components/ui';
import { BRAND_CONFIG } from '../../config/brand';
import { useToast } from '../../contexts/ToastContext';
import { useWorkspace } from '../../contexts/WorkspaceContext';
import {
  MENTOR_PORTRAIT_URL,
  SEED_ACTION_PLAN,
  SEED_MENTOR_MEETINGS,
  SEED_MENTORSHIP_MODULES,
  SEED_MENTORSHIP_PLAYBOOKS,
} from '../../services/seedData';
import { storageService } from '../../services/storageService';
import type { MentorshipCatalog } from '../../types';
import { getCompanyDisplayName } from '../../utils/formatters';

export function MentoriaPage() {
  const { activeCompany, actionPlan, mentorshipProgressPercent, toggleActionItem } = useWorkspace();
  const { showToast } = useToast();

  const [catalog, setCatalog] = useState<MentorshipCatalog>({
    modules: SEED_MENTORSHIP_MODULES,
    playbooks: SEED_MENTORSHIP_PLAYBOOKS,
    defaultActionTasks: SEED_ACTION_PLAN,
  });

  useEffect(() => {
    let active = true;
    storageService.getMentorshipCatalog().then((loaded) => {
      if (active) setCatalog(loaded);
    });
    return () => {
      active = false;
    };
  }, []);

  const completedCount = actionPlan.filter((i) => i.completed).length;

  const pillars = [
    { name: '01. Diagnóstico & Estrutura', done: true },
    { name: `02. Precificação & Margem ${BRAND_CONFIG.shortName}`, done: mentorshipProgressPercent >= 35 },
    { name: '03. Blindagem Jurídica & Comercial', done: mentorshipProgressPercent >= 65 },
    { name: '04. Escala Multi-Evento & Governança', done: mentorshipProgressPercent >= 90 },
  ];

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <p className="text-xs text-slate-500">
            Núcleo Base · {activeCompany ? getCompanyDisplayName(activeCompany) : 'Trilha Ativa'}
          </p>
          <h1 className="text-2xl sm:text-3xl font-semibold text-slate-900 tracking-tight mt-1">
            Mentoria {BRAND_CONFIG.shortName}
          </h1>
          <p className="text-sm text-slate-600 mt-1 max-w-2xl">
            Acompanhe sua evolução na metodologia de gestão de buffets, trilha de módulos gravados,
            playbooks práticos, encontros ao vivo e entregas prioritárias do plano de ação.
          </p>
        </div>
      </div>

      {/* Track Progress Banner */}
      <section className="bg-zinc-950 text-white rounded-2xl p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-8">
        <div className="flex items-start gap-4 max-w-xl">
          <img
            src={MENTOR_PORTRAIT_URL}
            alt={`Beatriz Linhares, Mentora Líder da ${BRAND_CONFIG.name}`}
            referrerPolicy="no-referrer"
            className="w-14 h-14 rounded-full object-cover border border-amber-500/40 shrink-0"
          />
          <div>
            <p className="text-xs font-medium text-amber-400">Trilha de Aceleração 2026/2027</p>
            <h2 className="text-lg sm:text-xl font-semibold text-white mt-0.5">
              Governança &amp; Lucratividade para Buffets
            </h2>
            <p className="text-xs sm:text-sm text-zinc-400 mt-1.5 leading-relaxed">
              Mentora Líder: Beatriz Linhares ·{' '}
              <span className="font-mono tabular-nums text-zinc-200">
                {completedCount} de {actionPlan.length}
              </span>{' '}
              marcos concluídos
            </p>
          </div>
        </div>

        <div className="w-full lg:w-80 shrink-0 space-y-2.5">
          <div className="flex items-baseline justify-between">
            <span className="text-xs text-zinc-400">Conclusão da Trilha</span>
            <span className="font-mono tabular-nums text-2xl font-semibold text-amber-400">
              {mentorshipProgressPercent}%
            </span>
          </div>
          <div className="w-full h-2.5 bg-zinc-800 rounded-full overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-amber-500 to-emerald-500 rounded-full transition-all duration-300"
              style={{ width: `${mentorshipProgressPercent}%` }}
            />
          </div>
          <div className="grid grid-cols-2 gap-x-4 gap-y-1 pt-1">
            {pillars.map((pillar) => (
              <p
                key={pillar.name}
                className={`text-[11px] truncate ${
                  pillar.done ? 'text-emerald-400 font-medium' : 'text-zinc-500'
                }`}
              >
                {pillar.name}
              </p>
            ))}
          </div>
        </div>
      </section>

      {/* Mentorship Track Modules Grid */}
      <section className="space-y-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Trilha de Módulos da Mentoria</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Aulas e materiais práticos liberados conforme o avanço da sua operação na {BRAND_CONFIG.name}.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          {catalog.modules.map((mod) => {
            const isCompleted = mentorshipProgressPercent >= mod.thresholdPercent + 20;
            const isInProgress = !isCompleted && mentorshipProgressPercent >= mod.thresholdPercent - 15;
            return (
              <article
                key={mod.id}
                className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col justify-between gap-4"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-mono tabular-nums font-medium text-amber-700">
                      {mod.order}
                    </span>
                    <StatusBadge
                      label={isCompleted ? 'Concluído' : isInProgress ? 'Em andamento' : 'Próximo'}
                      tone={isCompleted ? 'success' : isInProgress ? 'warning' : 'neutral'}
                    />
                  </div>

                  <h3 className="text-sm font-semibold text-slate-900 mt-2.5 leading-snug">
                    {mod.title}
                  </h3>
                  <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">{mod.summary}</p>
                </div>

                <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-500 font-mono tabular-nums">
                    {mod.lessonsCount} aulas · {mod.durationLabel}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      showToast(`${mod.order}: ${mod.title}`, {
                        description: 'Conteúdo e planilhas de apoio prontos para acompanhamento.',
                        variant: 'info',
                      })
                    }
                    className="text-xs font-semibold text-amber-700 hover:text-amber-800 inline-flex items-center gap-1 whitespace-nowrap"
                  >
                    <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
                    Abrir
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* Playbooks & SOPs */}
      {catalog.playbooks.length > 0 && (
        <section className="space-y-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Playbooks &amp; Roteiros Práticos {BRAND_CONFIG.shortName}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Materiais de aplicação direta na rotina comercial, jurídica e operacional do seu buffet.
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {catalog.playbooks.map((pb) => (
              <article
                key={pb.id}
                className="bg-white border border-slate-200 rounded-2xl p-5 flex items-start justify-between gap-4"
              >
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-amber-700">
                    {pb.pillar} · {pb.formatLabel}
                  </p>
                  <h3 className="text-sm font-semibold text-slate-900 mt-1">{pb.title}</h3>
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed">{pb.summary}</p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    showToast(pb.title, {
                      description: `${pb.formatLabel} aberto para consulta.`,
                      variant: 'info',
                    })
                  }
                  className="h-9 px-3 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 shrink-0"
                >
                  <FileText className="w-3.5 h-3.5 text-amber-600" aria-hidden="true" />
                  Acessar
                </button>
              </article>
            ))}
          </div>
        </section>
      )}

      {/* Grid: Action Plan + Upcoming Meetings */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Interactive Action Plan */}
        <section className="xl:col-span-7 bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="px-6 py-5 border-b border-slate-200 flex items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Plano de Ação Prioritário</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Marque as etapas concluídas para atualizar seu progresso no painel.
              </p>
            </div>
            <span className="text-xs font-mono tabular-nums font-medium text-slate-600">
              {completedCount}/{actionPlan.length} concluídos
            </span>
          </div>

          <div className="divide-y divide-slate-100">
            {actionPlan.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={async () => {
                  await toggleActionItem(item.id);
                  showToast(
                    item.completed ? 'Tarefa reaberta no plano de ação' : 'Marco concluído na Mentoria',
                    { variant: item.completed ? 'info' : 'success' }
                  );
                }}
                className="w-full px-6 py-4 text-left hover:bg-slate-50/80 flex items-start gap-3.5 transition-colors"
              >
                {item.completed ? (
                  <CheckCircle2
                    className="w-5 h-5 text-emerald-600 mt-0.5 shrink-0"
                    aria-hidden="true"
                  />
                ) : (
                  <Circle className="w-5 h-5 text-slate-300 mt-0.5 shrink-0" aria-hidden="true" />
                )}

                <div className="min-w-0 flex-1">
                  <p
                    className={`text-sm font-medium leading-snug ${
                      item.completed ? 'text-slate-400 line-through' : 'text-slate-900'
                    }`}
                  >
                    {item.title}
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    {item.pillar} <span aria-hidden="true">·</span> {item.dueLabel}
                  </p>
                </div>
              </button>
            ))}
          </div>
        </section>

        {/* Upcoming Live Meetings */}
        <section className="xl:col-span-5 bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="px-6 py-5 border-b border-slate-200">
            <h2 className="text-base font-semibold text-slate-900">Próximos Encontros</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Sessões ao vivo exclusivas para membros ativos da {BRAND_CONFIG.name}.
            </p>
          </div>

          <div className="divide-y divide-slate-100">
            {SEED_MENTOR_MEETINGS.length === 0 ? (
              <div className="p-8 text-center">
                <Calendar className="w-6 h-6 text-slate-300 mx-auto" aria-hidden="true" />
                <p className="text-sm font-medium text-slate-700 mt-3">
                  Nenhum encontro ao vivo agendado
                </p>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                  Quando novas sessões ao vivo forem publicadas pela mentoria, elas aparecerão aqui.
                </p>
              </div>
            ) : (
              SEED_MENTOR_MEETINGS.map((meeting) => (
                <div key={meeting.id} className="p-6 space-y-3">
                  <div className="flex items-center justify-between gap-2 text-xs text-amber-700 font-medium">
                    <span>{meeting.format}</span>
                    <span className="text-slate-500 font-normal">{meeting.mentorName}</span>
                  </div>
                  <h3 className="text-sm font-semibold text-slate-900 leading-snug">
                    {meeting.title}
                  </h3>
                  <p className="text-xs text-slate-600 leading-relaxed">{meeting.topic}</p>
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                    <div className="flex items-center gap-3 text-xs text-slate-500">
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                        {meeting.dateLabel}
                      </span>
                      <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                        <Clock className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                        {meeting.timeLabel}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        showToast('Presença confirmada no encontro', {
                          description: `Lembrete agendado para ${meeting.dateLabel}, ${meeting.timeLabel}.`,
                          variant: 'success',
                        })
                      }
                      className="h-9 px-3.5 rounded-lg border border-slate-200 hover:border-amber-500 hover:text-amber-700 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                    >
                      <Video className="w-3.5 h-3.5" aria-hidden="true" />
                      Confirmar presença
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
