import React, { useState } from 'react';
import { BookOpen, CheckSquare, FileText, Pencil, Plus, Trash2 } from 'lucide-react';
import { Modal } from '../../../components/ui';
import { BRAND_CONFIG } from '../../../config/brand';
import type {
  ActionPlanItem,
  MentorshipCatalog,
  MentorshipPlaybook,
  MentorshipTrackModule,
} from '../../../types';

interface GestorMentoriaTabProps {
  catalog: MentorshipCatalog;
  onSaveModule: (mod: MentorshipTrackModule) => Promise<void>;
  onDeleteModule: (moduleId: string) => Promise<void>;
  onSavePlaybook: (pb: MentorshipPlaybook) => Promise<void>;
  onDeletePlaybook: (playbookId: string) => Promise<void>;
  onSaveDefaultTask: (task: Omit<ActionPlanItem, 'completed'>) => Promise<void>;
  onDeleteDefaultTask: (taskId: string) => Promise<void>;
}

const PILLARS: ActionPlanItem['pillar'][] = [
  'Gestão & Margem',
  'Comercial & Ticket',
  'Operação & Escala',
  'Jurídico & Blindagem',
];

export function GestorMentoriaTab({
  catalog,
  onSaveModule,
  onDeleteModule,
  onSavePlaybook,
  onDeletePlaybook,
  onSaveDefaultTask,
  onDeleteDefaultTask,
}: GestorMentoriaTabProps) {
  // Module modal state
  const [modModalOpen, setModModalOpen] = useState(false);
  const [modDraft, setModDraft] = useState<MentorshipTrackModule>({
    id: '',
    order: 'Módulo 05',
    title: '',
    summary: '',
    lessonsCount: 6,
    durationLabel: '2h 30min',
    thresholdPercent: 80,
  });

  // Playbook modal state
  const [pbModalOpen, setPbModalOpen] = useState(false);
  const [pbDraft, setPbDraft] = useState<MentorshipPlaybook>({
    id: '',
    pillar: 'Gestão & Margem',
    title: '',
    summary: '',
    formatLabel: 'Guia Prático',
  });

  // Default task modal state
  const [taskModalOpen, setTaskModalOpen] = useState(false);
  const [taskDraft, setTaskDraft] = useState<Omit<ActionPlanItem, 'completed'>>({
    id: '',
    pillar: 'Operação & Escala',
    title: '',
    dueLabel: 'Até 30/12',
  });

  const openNewModule = () => {
    setModDraft({
      id: `track-${Date.now()}`,
      order: `Módulo ${String(catalog.modules.length + 1).padStart(2, '0')}`,
      title: '',
      summary: '',
      lessonsCount: 5,
      durationLabel: '2h 15min',
      thresholdPercent: 75,
    });
    setModModalOpen(true);
  };

  const handleSaveModule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!modDraft.title.trim()) return;
    await onSaveModule(modDraft);
    setModModalOpen(false);
  };

  const openNewPlaybook = () => {
    setPbDraft({
      id: `pb-${Date.now()}`,
      pillar: 'Gestão & Margem',
      title: '',
      summary: '',
      formatLabel: 'Checklist Operacional',
    });
    setPbModalOpen(true);
  };

  const handleSavePlaybook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pbDraft.title.trim()) return;
    await onSavePlaybook(pbDraft);
    setPbModalOpen(false);
  };

  const openNewTask = () => {
    setTaskDraft({
      id: `ap-${Date.now()}`,
      pillar: 'Gestão & Margem',
      title: '',
      dueLabel: 'Semanal',
    });
    setTaskModalOpen(true);
  };

  const handleSaveTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskDraft.title.trim()) return;
    await onSaveDefaultTask(taskDraft);
    setTaskModalOpen(false);
  };

  return (
    <div className="space-y-8">
      {/* 1. Modules / Lessons */}
      <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-5 sm:px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <BookOpen className="w-5 h-5 text-amber-600 shrink-0" aria-hidden="true" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Módulos &amp; Aulas da Trilha {BRAND_CONFIG.name}
              </h2>
              <p className="text-xs text-slate-500">
                Alterações publicadas aqui refletem imediatamente na tela Mentoria {BRAND_CONFIG.name} dos alunos.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={openNewModule}
            className="h-10 px-4 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap self-start sm:self-auto"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            Novo Módulo / Aula
          </button>
        </div>

        <div className="divide-y divide-slate-100">
          {catalog.modules.map((mod) => (
            <div
              key={mod.id}
              className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <p className="text-xs font-mono font-semibold text-amber-700">
                  {mod.order} · {mod.lessonsCount} aulas · {mod.durationLabel}
                </p>
                <p className="text-sm font-semibold text-slate-900 mt-0.5">{mod.title}</p>
                <p className="text-xs text-slate-500 mt-0.5">{mod.summary}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setModDraft({ ...mod });
                    setModModalOpen(true);
                  }}
                  className="h-9 px-3 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 inline-flex items-center gap-1"
                >
                  <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                  Editar
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteModule(mod.id)}
                  aria-label={`Remover ${mod.title}`}
                  className="h-9 w-9 rounded-lg border border-slate-200 hover:bg-red-50 text-red-600 inline-flex items-center justify-center"
                >
                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 2. Playbooks */}
      <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-5 sm:px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <FileText className="w-5 h-5 text-amber-600 shrink-0" aria-hidden="true" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Playbooks &amp; Materiais Práticos
              </h2>
              <p className="text-xs text-slate-500">
                Roteiros comerciais, guias de CMV e SOPs operacionais disponíveis para os buffets.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={openNewPlaybook}
            className="h-10 px-4 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap self-start sm:self-auto"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            Novo Playbook
          </button>
        </div>

        <div className="divide-y divide-slate-100">
          {catalog.playbooks.map((pb) => (
            <div
              key={pb.id}
              className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <p className="text-xs font-medium text-amber-700">
                  {pb.pillar} · {pb.formatLabel}
                </p>
                <p className="text-sm font-semibold text-slate-900 mt-0.5">{pb.title}</p>
                <p className="text-xs text-slate-500 mt-0.5">{pb.summary}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setPbDraft({ ...pb });
                    setPbModalOpen(true);
                  }}
                  className="h-9 px-3 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 inline-flex items-center gap-1"
                >
                  <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                  Editar
                </button>
                <button
                  type="button"
                  onClick={() => onDeletePlaybook(pb.id)}
                  aria-label={`Remover ${pb.title}`}
                  className="h-9 w-9 rounded-lg border border-slate-200 hover:bg-red-50 text-red-600 inline-flex items-center justify-center"
                >
                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 3. Default Action Plan Tasks */}
      <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-5 sm:px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <CheckSquare className="w-5 h-5 text-emerald-600 shrink-0" aria-hidden="true" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Tarefas Padrão do Plano de Ação
              </h2>
              <p className="text-xs text-slate-500">
                Marcos sincronizados diretamente no checklist Plano de Ação dos alunos.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={openNewTask}
            className="h-10 px-4 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap self-start sm:self-auto"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            Nova Tarefa Padrão
          </button>
        </div>

        <div className="divide-y divide-slate-100">
          {catalog.defaultActionTasks.map((task) => (
            <div
              key={task.id}
              className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <p className="text-sm font-medium text-slate-900">{task.title}</p>
                <p className="text-xs text-slate-500 mt-0.5">
                  {task.pillar} · Prazo sugerido: {task.dueLabel}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setTaskDraft({
                      id: task.id,
                      pillar: task.pillar,
                      title: task.title,
                      dueLabel: task.dueLabel,
                    });
                    setTaskModalOpen(true);
                  }}
                  className="h-9 px-3 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 inline-flex items-center gap-1"
                >
                  <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                  Editar
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteDefaultTask(task.id)}
                  aria-label={`Remover tarefa ${task.title}`}
                  className="h-9 w-9 rounded-lg border border-slate-200 hover:bg-red-50 text-red-600 inline-flex items-center justify-center"
                >
                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Module Modal */}
      <Modal
        open={modModalOpen}
        title="Módulo da Trilha de Mentoria"
        onClose={() => setModModalOpen(false)}
      >
        <form onSubmit={handleSaveModule} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">Ordem</label>
              <input
                type="text"
                value={modDraft.order}
                onChange={(e) => setModDraft((p) => ({ ...p, order: e.target.value }))}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">Duração</label>
              <input
                type="text"
                value={modDraft.durationLabel}
                onChange={(e) => setModDraft((p) => ({ ...p, durationLabel: e.target.value }))}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Título do Módulo / Aula
            </label>
            <input
              type="text"
              required
              value={modDraft.title}
              onChange={(e) => setModDraft((p) => ({ ...p, title: e.target.value }))}
              className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">Resumo</label>
            <textarea
              rows={2}
              value={modDraft.summary}
              onChange={(e) => setModDraft((p) => ({ ...p, summary: e.target.value }))}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">Qtd. Aulas</label>
              <input
                type="number"
                min={1}
                value={modDraft.lessonsCount}
                onChange={(e) =>
                  setModDraft((p) => ({ ...p, lessonsCount: Number(e.target.value) || 1 }))
                }
                className="w-full h-10 px-3 rounded-lg border border-slate-300 font-mono text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Marco da Trilha (%)
              </label>
              <input
                type="number"
                min={0}
                max={100}
                value={modDraft.thresholdPercent}
                onChange={(e) =>
                  setModDraft((p) => ({ ...p, thresholdPercent: Number(e.target.value) || 0 }))
                }
                className="w-full h-10 px-3 rounded-lg border border-slate-300 font-mono text-sm"
              />
            </div>
          </div>
          <div className="pt-3 border-t border-slate-200 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setModModalOpen(false)}
              className="h-10 px-4 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="h-10 px-5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold"
            >
              Publicar na Mentoria
            </button>
          </div>
        </form>
      </Modal>

      {/* Playbook Modal */}
      <Modal
        open={pbModalOpen}
        title={`Playbook da Mentoria ${BRAND_CONFIG.name}`}
        onClose={() => setPbModalOpen(false)}
      >
        <form onSubmit={handleSavePlaybook} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">Pilar</label>
              <select
                value={pbDraft.pillar}
                onChange={(e) =>
                  setPbDraft((p) => ({ ...p, pillar: e.target.value as ActionPlanItem['pillar'] }))
                }
                className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm"
              >
                {PILLARS.map((pl) => (
                  <option key={pl} value={pl}>
                    {pl}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">Formato</label>
              <input
                type="text"
                value={pbDraft.formatLabel}
                onChange={(e) => setPbDraft((p) => ({ ...p, formatLabel: e.target.value }))}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Título do Playbook
            </label>
            <input
              type="text"
              required
              value={pbDraft.title}
              onChange={(e) => setPbDraft((p) => ({ ...p, title: e.target.value }))}
              className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Descrição Prática
            </label>
            <textarea
              rows={2}
              value={pbDraft.summary}
              onChange={(e) => setPbDraft((p) => ({ ...p, summary: e.target.value }))}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </div>
          <div className="pt-3 border-t border-slate-200 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setPbModalOpen(false)}
              className="h-10 px-4 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="h-10 px-5 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-semibold"
            >
              Salvar Playbook
            </button>
          </div>
        </form>
      </Modal>

      {/* Action Plan Task Modal */}
      <Modal
        open={taskModalOpen}
        title="Tarefa Padrão do Plano de Ação"
        onClose={() => setTaskModalOpen(false)}
      >
        <form onSubmit={handleSaveTask} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">Pilar</label>
              <select
                value={taskDraft.pillar}
                onChange={(e) =>
                  setTaskDraft((p) => ({ ...p, pillar: e.target.value as ActionPlanItem['pillar'] }))
                }
                className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm"
              >
                {PILLARS.map((pl) => (
                  <option key={pl} value={pl}>
                    {pl}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">Prazo</label>
              <input
                type="text"
                value={taskDraft.dueLabel}
                onChange={(e) => setTaskDraft((p) => ({ ...p, dueLabel: e.target.value }))}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Descrição da Tarefa
            </label>
            <input
              type="text"
              required
              value={taskDraft.title}
              onChange={(e) => setTaskDraft((p) => ({ ...p, title: e.target.value }))}
              placeholder="Ex: Revisar ficha técnica dos 5 pacotes mais vendidos"
              className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
            />
          </div>
          <div className="pt-3 border-t border-slate-200 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setTaskModalOpen(false)}
              className="h-10 px-4 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="h-10 px-5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold"
            >
              Sincronizar Tarefa
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
