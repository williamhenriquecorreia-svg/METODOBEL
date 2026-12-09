import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  DollarSign,
  FileText,
  MessageCircle,
  Plus,
  Trash2,
  UserCheck,
  Users,
} from 'lucide-react';
import { EquipeEscalaPdfTemplate, PdfReportModal } from '../../../components/pdf';
import { EmptyState, MaskedInput, Modal, StatusBadge } from '../../../components/ui';
import { useWorkspace } from '../../../contexts/WorkspaceContext';
import type { EventItem } from '../../../types';
import {
  formatCurrencyBRL,
  formatDateBR,
  parseCurrencyBRL,
} from '../../../utils/formatters';
import {
  buildWhatsAppCrewInviteUrl,
  CREW_ROLES,
  SHIFT_STATUS_META,
  summarizeEventCrew,
} from '../equipeEngine';
import type { CrewRole, EventCrewAssignment, FreelancerProfile, ShiftStatus } from '../types';

interface EscalaEventoTabProps {
  companyName: string;
  events: EventItem[];
  freelancers: FreelancerProfile[];
  assignments: EventCrewAssignment[];
  onAssignFreelancer: (input: {
    eventId: string;
    freelancerId: string;
    role: CrewRole;
    arrivalTime: string;
    dailyRate: number;
  }) => Promise<void>;
  onUpdateStatus: (assignmentId: string, status: ShiftStatus) => Promise<void>;
  onRemoveAssignment: (assignmentId: string) => Promise<void>;
  onPostToFinanceiro: (event: EventItem) => Promise<void>;
}

export function EscalaEventoTab({
  companyName,
  events,
  freelancers,
  assignments,
  onAssignFreelancer,
  onUpdateStatus,
  onRemoveAssignment,
  onPostToFinanceiro,
}: EscalaEventoTabProps) {
  const { activeCompany } = useWorkspace();
  const [escalaPdfOpen, setEscalaPdfOpen] = useState(false);

  const activeEvents = useMemo(
    () =>
      events
        .filter((e) => e.status !== 'CANCELADO')
        .sort((a, b) => a.date.localeCompare(b.date)),
    [events]
  );

  const [selectedEventId, setSelectedEventId] = useState<string>(activeEvents[0]?.id || '');
  const currentEvent = useMemo(
    () => activeEvents.find((e) => e.id === selectedEventId) || activeEvents[0] || null,
    [activeEvents, selectedEventId]
  );

  const [modalOpen, setModalOpen] = useState(false);
  const [freelancerId, setFreelancerId] = useState('');
  const [role, setRole] = useState<CrewRole>('Garçom');
  const [arrivalTime, setArrivalTime] = useState('16:30');
  const [rateInput, setRateInput] = useState('R$ 220,00');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [postingFinance, setPostingFinance] = useState(false);

  const freelancerMap = useMemo(
    () => new Map(freelancers.map((f) => [f.id, f])),
    [freelancers]
  );

  const eventAssignments = useMemo(() => {
    if (!currentEvent) return [];
    return assignments.filter((a) => a.eventId === currentEvent.id);
  }, [assignments, currentEvent]);

  const summary = useMemo(() => summarizeEventCrew(eventAssignments), [eventAssignments]);

  const openAssignModal = () => {
    const assignedIds = new Set(eventAssignments.map((a) => a.freelancerId));
    const available = freelancers.find((f) => !assignedIds.has(f.id)) || freelancers[0];
    setFreelancerId(available?.id || '');
    setRole(available?.role || 'Garçom');
    setArrivalTime('16:30');
    setRateInput(formatCurrencyBRL(available?.dailyRate || 220));
    setFormError(null);
    setModalOpen(true);
  };

  const handleSelectFreelancerChange = (nextId: string) => {
    setFreelancerId(nextId);
    const prof = freelancerMap.get(nextId);
    if (prof) {
      setRole(prof.role);
      setRateInput(formatCurrencyBRL(prof.dailyRate));
    }
  };

  const handleAssignSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentEvent || !freelancerId) return;
    const rate = parseCurrencyBRL(rateInput);
    if (rate <= 0) {
      setFormError('Informe o valor da diária.');
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      await onAssignFreelancer({
        eventId: currentEvent.id,
        freelancerId,
        role,
        arrivalTime: arrivalTime || '16:00',
        dailyRate: rate,
      });
      setModalOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Erro ao escalar profissional.');
    } finally {
      setSaving(false);
    }
  };

  const handlePostFinance = async () => {
    if (!currentEvent) return;
    setPostingFinance(true);
    try {
      await onPostToFinanceiro(currentEvent);
    } finally {
      setPostingFinance(false);
    }
  };

  if (!currentEvent) {
    return (
      <EmptyState
        icon={<Users className="w-6 h-6" aria-hidden="true" />}
        title="Nenhum evento ativo para escalar"
        description="Cadastre eventos na aba Clientes & Eventos para montar a escala de garçons, cozinha e maitres."
      />
    );
  }

  return (
    <div className="space-y-6">
      {/* Event Selector & Finance Action */}
      <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="flex-1 max-w-xl">
            <label
              htmlFor="crew-event-select"
              className="block text-xs font-medium text-slate-600 mb-1.5"
            >
              Evento Selecionado para Escala
            </label>
            <select
              id="crew-event-select"
              value={currentEvent.id}
              onChange={(e) => setSelectedEventId(e.target.value)}
              className="w-full h-11 px-3.5 rounded-lg border border-slate-300 bg-white text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
            >
              {activeEvents.map((ev) => (
                <option key={ev.id} value={ev.id}>
                  {ev.title} · {formatDateBR(ev.date)} ({ev.guests} conv.)
                </option>
              ))}
            </select>
            <p className="text-xs text-slate-500 mt-1.5">
              Local: <strong className="text-slate-700">{currentEvent.venue}</strong>
            </p>
          </div>

          <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2.5">
            {eventAssignments.length > 0 && (
              <button
                type="button"
                onClick={() => setEscalaPdfOpen(true)}
                className="h-11 px-4 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap"
              >
                <FileText className="w-4 h-4 text-amber-400" aria-hidden="true" />
                Folha de Escala PDF
              </button>
            )}

            <button
              type="button"
              onClick={openAssignModal}
              disabled={freelancers.length === 0}
              className="h-11 px-4 rounded-lg border border-slate-300 hover:bg-slate-50 disabled:opacity-50 text-slate-800 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              Escalar Profissional
            </button>

            <button
              type="button"
              onClick={handlePostFinance}
              disabled={postingFinance || summary.eligibleForPayrollCount === 0}
              className="h-11 px-4 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
            >
              <DollarSign className="w-4 h-4" aria-hidden="true" />
              {postingFinance
                ? 'Lançando...'
                : summary.eligibleForPayrollCount > 0
                  ? `Lançar Diárias no Financeiro (${formatCurrencyBRL(summary.eligiblePayrollAmount)})`
                  : 'Diárias Confirmadas Lançadas'}
            </button>
          </div>
        </div>

        {/* Summary Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-4 border-t border-slate-100">
          <div>
            <p className="text-[11px] text-slate-500">Profissionais Escalados</p>
            <p className="font-mono tabular-nums text-lg font-semibold text-slate-900 mt-0.5">
              {summary.totalAssigned}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-slate-500">Confirmados / Check-in</p>
            <p className="font-mono tabular-nums text-lg font-semibold text-emerald-700 mt-0.5">
              {summary.confirmedOrPresentCount}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-slate-500">Pendente de Lançar</p>
            <p className="font-mono tabular-nums text-lg font-semibold text-amber-700 mt-0.5">
              {formatCurrencyBRL(summary.eligiblePayrollAmount)}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-slate-500">Já Lançado no Financeiro</p>
            <p className="font-mono tabular-nums text-lg font-semibold text-slate-700 mt-0.5">
              {formatCurrencyBRL(summary.alreadyPostedAmount)}
            </p>
          </div>
        </div>
      </section>

      {/* Crew Roster */}
      {eventAssignments.length === 0 ? (
        <EmptyState
          icon={<UserCheck className="w-6 h-6" aria-hidden="true" />}
          title="Nenhum profissional escalado neste evento"
          description="Vincule garçons, cozinheiros, maitres e bartenders do seu banco de freelancers e envie a convocação no WhatsApp."
          actionLabel="Escalar Primeiro Profissional"
          onAction={openAssignModal}
        />
      ) : (
        <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          {/* Mobile Cards */}
          <div className="md:hidden divide-y divide-slate-100">
            {eventAssignments.map((asg) => {
              const prof = freelancerMap.get(asg.freelancerId);
              if (!prof) return null;
              const statusMeta = SHIFT_STATUS_META[asg.status];
              const whatsappUrl = buildWhatsAppCrewInviteUrl({
                companyName,
                freelancer: prof,
                event: currentEvent,
                assignment: asg,
              });

              return (
                <div key={asg.id} className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900">{prof.name}</p>
                      <p className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
                        {asg.role} · Chegada {asg.arrivalTime} · {formatCurrencyBRL(asg.dailyRate)}
                      </p>
                    </div>
                    <StatusBadge label={statusMeta.label} tone={statusMeta.tone} />
                  </div>

                  {asg.postedToFinance && (
                    <p className="text-[11px] font-medium text-emerald-700 inline-flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                      Lançado no Centro de Custos do Financeiro
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={asg.status}
                      onChange={(e) => onUpdateStatus(asg.id, e.target.value as ShiftStatus)}
                      aria-label={`Status de ${prof.name}`}
                      className="flex-1 min-w-[140px] h-10 px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-800"
                    >
                      <option value="CONVIDADO">Convidado</option>
                      <option value="CONFIRMADO">Confirmado</option>
                      <option value="PRESENTE">Presente / Check-in</option>
                      <option value="FALTOU">Faltou</option>
                    </select>

                    <a
                      href={whatsappUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="h-10 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
                      Convocar
                    </a>

                    <button
                      type="button"
                      onClick={() => onRemoveAssignment(asg.id)}
                      aria-label={`Remover ${prof.name} da escala`}
                      className="h-10 w-10 rounded-lg border border-slate-200 text-red-600 hover:bg-red-50 inline-flex items-center justify-center"
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Desktop Table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <th className="py-3.5 px-6">Profissional</th>
                  <th className="py-3.5 px-4">Função</th>
                  <th className="py-3.5 px-4">Chegada</th>
                  <th className="py-3.5 px-4 text-right">Diária</th>
                  <th className="py-3.5 px-4">Status na Escala</th>
                  <th className="py-3.5 px-4">Financeiro</th>
                  <th className="py-3.5 px-6 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {eventAssignments.map((asg) => {
                  const prof = freelancerMap.get(asg.freelancerId);
                  if (!prof) return null;
                  const whatsappUrl = buildWhatsAppCrewInviteUrl({
                    companyName,
                    freelancer: prof,
                    event: currentEvent,
                    assignment: asg,
                  });

                  return (
                    <tr key={asg.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3.5 px-6">
                        <p className="font-medium text-slate-900">{prof.name}</p>
                        <p className="text-[11px] text-slate-400 font-mono">
                          Pix: {prof.pixKey || 'Não informado'}
                        </p>
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-700">{asg.role}</td>
                      <td className="py-3.5 px-4 font-mono tabular-nums text-xs text-slate-700">
                        {asg.arrivalTime}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                        {formatCurrencyBRL(asg.dailyRate)}
                      </td>
                      <td className="py-3.5 px-4">
                        <select
                          value={asg.status}
                          onChange={(e) => onUpdateStatus(asg.id, e.target.value as ShiftStatus)}
                          aria-label={`Alterar status de ${prof.name}`}
                          className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-800"
                        >
                          <option value="CONVIDADO">Convidado</option>
                          <option value="CONFIRMADO">Confirmado</option>
                          <option value="PRESENTE">Presente / Check-in</option>
                          <option value="FALTOU">Faltou</option>
                        </select>
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        {asg.postedToFinance ? (
                          <StatusBadge label="Lançado" tone="success" />
                        ) : (
                          <StatusBadge label="Não lançado" tone="neutral" />
                        )}
                      </td>
                      <td className="py-3.5 px-6 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <a
                            href={whatsappUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="h-8 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1"
                          >
                            <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
                            Convocar no WhatsApp
                          </a>
                          <button
                            type="button"
                            onClick={() => onRemoveAssignment(asg.id)}
                            aria-label={`Remover ${prof.name}`}
                            className="h-8 w-8 rounded-lg border border-slate-200 hover:bg-red-50 text-red-600 inline-flex items-center justify-center"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Assign Freelancer Modal */}
      <Modal
        open={modalOpen}
        title="Escalar Profissional para o Evento"
        description={`${currentEvent.title} · ${formatDateBR(currentEvent.date)}`}
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleAssignSubmit} className="space-y-4" noValidate>
          <div>
            <label htmlFor="asg-prof" className="block text-xs font-medium text-slate-700 mb-1.5">
              Profissional do Banco de Talentos
            </label>
            <select
              id="asg-prof"
              value={freelancerId}
              onChange={(e) => handleSelectFreelancerChange(e.target.value)}
              className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
            >
              {freelancers.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name} ({f.role} · {formatCurrencyBRL(f.dailyRate)})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="asg-role" className="block text-xs font-medium text-slate-700 mb-1.5">
                Função no Evento
              </label>
              <select
                id="asg-role"
                value={role}
                onChange={(e) => setRole(e.target.value as CrewRole)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
              >
                {CREW_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="asg-time" className="block text-xs font-medium text-slate-700 mb-1.5">
                Horário de Chegada
              </label>
              <input
                id="asg-time"
                type="time"
                value={arrivalTime}
                onChange={(e) => setArrivalTime(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 font-mono text-sm text-slate-900"
              />
            </div>

            <MaskedInput
              id="asg-rate"
              label="Diária Acordada"
              mask="currency"
              value={rateInput}
              onValueChange={setRateInput}
            />
          </div>

          {formError && (
            <p className="text-xs text-red-600" role="alert">
              {formError}
            </p>
          )}

          <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="h-10 px-4 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="h-10 px-5 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white text-xs font-semibold"
            >
              {saving ? 'Escalando...' : 'Adicionar à Escala'}
            </button>
          </div>
        </form>
      </Modal>

      <PdfReportModal
        open={escalaPdfOpen}
        onClose={() => setEscalaPdfOpen(false)}
        title={`Folha de Escala & Recibo de Diárias — ${currentEvent.title}`}
        subtitle={`Evento em ${formatDateBR(currentEvent.date)} · ${eventAssignments.length} profissional(is) escalado(s)`}
        documentCategory="Escala Operacional & Recibo de Diárias"
        referencePrefix="ESC"
        fileName={`Escala-Equipe-${currentEvent.title}-${currentEvent.date}`}
        company={activeCompany}
      >
        <EquipeEscalaPdfTemplate
          event={currentEvent}
          assignments={eventAssignments}
          freelancers={freelancers}
        />
      </PdfReportModal>
    </div>
  );
}
