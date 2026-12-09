import { SHIFT_STATUS_META } from '../../../modules/equipe/equipeEngine';
import type { EventCrewAssignment, FreelancerProfile } from '../../../modules/equipe/types';
import type { EventItem } from '../../../types';
import { formatCurrencyBRL, formatDateBR } from '../../../utils/formatters';

interface EquipeEscalaPdfTemplateProps {
  event: EventItem;
  assignments: EventCrewAssignment[];
  freelancers: FreelancerProfile[];
}

export function EquipeEscalaPdfTemplate({
  event,
  assignments,
  freelancers,
}: EquipeEscalaPdfTemplateProps) {
  const freelancerMap = new Map(freelancers.map((f) => [f.id, f]));
  const rows = assignments
    .map((asg) => ({
      assignment: asg,
      freelancer: freelancerMap.get(asg.freelancerId),
    }))
    .filter((r) => Boolean(r.freelancer));

  const totalPayroll = rows
    .filter((r) => r.assignment.status !== 'FALTOU')
    .reduce((sum, r) => sum + r.assignment.dailyRate, 0);

  return (
    <div className="space-y-6">
      {/* Event Crew Summary Header */}
      <section className="border-2 border-slate-900 rounded-lg p-4 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs pdf-avoid-break">
        <div className="col-span-2">
          <span className="text-[10px] uppercase tracking-wide text-slate-500 block">
            Evento &amp; Local
          </span>
          <p className="font-bold text-slate-950 text-sm mt-0.5">{event.title}</p>
          <p className="text-slate-600 mt-0.5">{event.venue}</p>
        </div>
        <div>
          <span className="text-[10px] uppercase tracking-wide text-slate-500 block">
            Data &amp; Equipe
          </span>
          <p className="font-mono tabular-nums font-bold text-slate-950 mt-0.5">
            {formatDateBR(event.date)}
          </p>
          <p className="font-mono text-slate-600 mt-0.5">{rows.length} profissional(is)</p>
        </div>
        <div className="sm:text-right">
          <span className="text-[10px] uppercase tracking-wide text-slate-500 block">
            Folha Prevista do Evento
          </span>
          <p className="font-mono tabular-nums text-base font-bold text-slate-950 mt-0.5">
            {formatCurrencyBRL(totalPayroll)}
          </p>
        </div>
      </section>

      {/* Legal Receipt Statement */}
      <p className="text-[11px] text-slate-700 leading-relaxed border border-slate-200 rounded-lg p-3 pdf-avoid-break">
        <strong>Declaração de Prestação de Serviços Eventuais &amp; Recibo de Diária:</strong> Os
        profissionais autônomos abaixo assinados confirmam o comparecimento no evento especificado,
        a conferência da chave Pix indicada e o recebimento / aceite do valor acordado pela diária
        prestada, dando quitação plena quanto aos serviços executados nesta data.
      </p>

      {/* Roster & Signature Table */}
      <section>
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b-2 border-slate-900 text-[10px] uppercase tracking-wide text-slate-700">
              <th className="py-2 pr-2">Profissional &amp; Função</th>
              <th className="py-2 px-1.5 text-center w-16">Chegada</th>
              <th className="py-2 px-1.5 text-right w-22">Diária (R$)</th>
              <th className="py-2 px-2 w-36">Chave Pix</th>
              <th className="py-2 pl-2 w-44">Assinatura (Presença / Recibo)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-300">
            {rows.map(({ assignment, freelancer }) => {
              if (!freelancer) return null;
              const statusLabel = SHIFT_STATUS_META[assignment.status].label;
              return (
                <tr key={assignment.id}>
                  <td className="py-3 pr-2">
                    <p className="font-bold text-slate-950">{freelancer.name}</p>
                    <p className="text-[10px] text-slate-600">
                      {assignment.role} · {freelancer.whatsapp} · {statusLabel}
                    </p>
                  </td>
                  <td className="py-3 px-1.5 text-center font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                    {assignment.arrivalTime}
                  </td>
                  <td className="py-3 px-1.5 text-right font-mono tabular-nums font-bold text-slate-950 whitespace-nowrap">
                    {formatCurrencyBRL(assignment.dailyRate)}
                  </td>
                  <td className="py-3 px-2 font-mono text-[10px] text-slate-800 break-all">
                    {freelancer.pixKey}
                  </td>
                  <td className="py-3 pl-2 align-bottom">
                    <div className="border-b border-slate-700 h-7 w-full" />
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-slate-900 bg-slate-50">
              <td colSpan={2} className="py-2.5 pr-2 font-bold text-slate-950">
                Total Consolidado de Diárias ({rows.length} escalados)
              </td>
              <td className="py-2.5 px-1.5 text-right font-mono tabular-nums font-bold text-slate-950 whitespace-nowrap">
                {formatCurrencyBRL(totalPayroll)}
              </td>
              <td colSpan={2} className="py-2.5 pl-2 text-[10px] text-slate-500">
                Conferir assinaturas antes do repasse via Pix.
              </td>
            </tr>
          </tfoot>
        </table>
      </section>

      {/* Coordinator Approval */}
      <section className="pt-8 grid grid-cols-1 sm:grid-cols-2 gap-8 text-xs pdf-avoid-break">
        <div>
          <p className="text-slate-600">
            Data de fechamento da folha: ____ / ____ / ________
          </p>
        </div>
        <div className="text-center pt-6">
          <div className="border-t border-slate-900 pt-2">
            <p className="font-bold text-slate-950">Coordenação de Equipe / Maître Responsável</p>
            <p className="text-[10px] text-slate-500">Validação de Presença e Liberação de Pagamento</p>
          </div>
        </div>
      </section>
    </div>
  );
}
