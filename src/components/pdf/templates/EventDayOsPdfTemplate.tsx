import type { EventCrewAssignment, FreelancerProfile } from '../../../modules/equipe/types';
import { formatQuantityWithUnit } from '../../../modules/operacional/operacionalEngine';
import type { IngredientItem, RecipeMenu } from '../../../modules/operacional/types';
import type { EventTimelineStep } from '../../../services/eventDayService';
import type { EventItem } from '../../../types';
import { formatDateBR } from '../../../utils/formatters';

interface EventDayOsPdfTemplateProps {
  event: EventItem;
  clientName: string;
  selectedRecipe?: RecipeMenu;
  ingredients: IngredientItem[];
  timeline: EventTimelineStep[];
  assignments: EventCrewAssignment[];
  freelancers: FreelancerProfile[];
  assetSummary: { name: string; quantity: number; category: string }[];
  dietaryNotesList?: { guestName: string; note: string }[];
}

export function EventDayOsPdfTemplate({
  event,
  clientName,
  selectedRecipe,
  ingredients,
  timeline,
  assignments,
  freelancers,
  assetSummary,
  dietaryNotesList = [],
}: EventDayOsPdfTemplateProps) {
  const ingredientMap = new Map(ingredients.map((i) => [i.id, i]));
  const freelancerMap = new Map(freelancers.map((f) => [f.id, f]));

  return (
    <div className="space-y-6">
      {/* Event Operational Header Box */}
      <section className="border-2 border-slate-900 rounded-lg p-4 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs pdf-avoid-break">
        <div className="col-span-2">
          <span className="text-[10px] uppercase tracking-wide text-slate-500 block">
            Evento / Contratante
          </span>
          <p className="font-bold text-slate-950 text-sm mt-0.5">{event.title}</p>
          <p className="text-slate-600 mt-0.5">
            {clientName} · {event.eventType}
          </p>
        </div>
        <div>
          <span className="text-[10px] uppercase tracking-wide text-slate-500 block">
            Data &amp; Convidados
          </span>
          <p className="font-mono tabular-nums font-bold text-slate-950 mt-0.5">
            {formatDateBR(event.date)}
          </p>
          <p className="font-mono tabular-nums font-semibold text-slate-800 mt-0.5">
            {event.guests} convidados
          </p>
        </div>
        <div>
          <span className="text-[10px] uppercase tracking-wide text-slate-500 block">
            Local do Evento
          </span>
          <p className="font-semibold text-slate-950 mt-0.5">{event.venue}</p>
        </div>
      </section>

      {/* 1. Selected Menu / Kitchen Technical Summary */}
      <section className="pdf-avoid-break">
        <h2 className="text-xs font-bold uppercase tracking-wider text-slate-900 pb-2 border-b border-slate-300 mb-3">
          1. Cardápio &amp; Produção de Cozinha ({event.guests} convidados)
        </h2>

        {!selectedRecipe ? (
          <p className="text-xs text-slate-600 border border-slate-200 rounded-lg p-3">
            Nenhum cardápio específico selecionado. Preencher observações de cozinha abaixo.
          </p>
        ) : (
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
              <p className="font-bold text-slate-950">{selectedRecipe.name}</p>
              <span className="text-slate-600">{selectedRecipe.description}</span>
            </div>

            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-400 text-[10px] uppercase tracking-wide text-slate-600">
                  <th className="py-1.5 pr-2 w-8 text-center">OK</th>
                  <th className="py-1.5 px-2">Insumo / Preparo</th>
                  <th className="py-1.5 px-2">Categoria</th>
                  <th className="py-1.5 pl-2 text-right">Qtd. Total ({event.guests} pax)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {selectedRecipe.items.map((line) => {
                  const ing = ingredientMap.get(line.ingredientId);
                  if (!ing) return null;
                  const totalQty = line.quantityPerGuest * event.guests;
                  return (
                    <tr key={line.ingredientId}>
                      <td className="py-1.5 pr-2 text-center font-mono text-slate-800">[ &nbsp; ]</td>
                      <td className="py-1.5 px-2 font-medium text-slate-900">{ing.name}</td>
                      <td className="py-1.5 px-2 text-slate-600">{ing.category}</td>
                      <td className="py-1.5 pl-2 text-right font-mono tabular-nums font-bold text-slate-950 whitespace-nowrap">
                        {formatQuantityWithUnit(totalQty, ing.unit)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {dietaryNotesList.length > 0 && (
          <div className="mt-3 border border-slate-300 rounded-lg p-3 text-xs">
            <p className="font-bold text-slate-900 mb-1">
              Restrições Alimentares / Atenção Cozinha ({dietaryNotesList.length}):
            </p>
            <ul className="list-disc pl-4 space-y-0.5 text-slate-700">
              {dietaryNotesList.map((d, idx) => (
                <li key={`${d.guestName}-${idx}`}>
                  <strong>{d.guestName}:</strong> {d.note}
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* 2. Party Timeline */}
      <section className="pdf-avoid-break">
        <h2 className="text-xs font-bold uppercase tracking-wider text-slate-900 pb-2 border-b border-slate-300 mb-3">
          2. Cronograma Operacional da Festa (Maître &amp; Cozinha)
        </h2>
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-slate-400 text-[10px] uppercase tracking-wide text-slate-600">
              <th className="py-1.5 pr-2 w-10 text-center">Feito</th>
              <th className="py-1.5 px-2 w-20">Horário</th>
              <th className="py-1.5 px-2">Etapa / Ação</th>
              <th className="py-1.5 pl-2 w-36">Hora Real / Obs.</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {timeline.map((step) => (
              <tr key={step.id}>
                <td className="py-2 pr-2 text-center font-mono text-slate-800">
                  {step.done ? '[ X ]' : '[   ]'}
                </td>
                <td className="py-2 px-2 font-mono tabular-nums font-bold text-slate-950 whitespace-nowrap">
                  {step.time}
                </td>
                <td className="py-2 px-2 font-medium text-slate-900">{step.title}</td>
                <td className="py-2 pl-2 border-b border-dotted border-slate-300 text-slate-400">
                  ____:____
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {/* 3. Crew Check-in & Assets Summary */}
      <section className="grid grid-cols-1 sm:grid-cols-2 gap-4 pdf-avoid-break">
        <div className="border border-slate-300 rounded-lg p-3.5">
          <h3 className="text-[11px] font-bold uppercase tracking-wide text-slate-900 mb-2">
            3. Check-in de Equipe ({assignments.length})
          </h3>
          {assignments.length === 0 ? (
            <p className="text-xs text-slate-500">Sem profissionais escalados no sistema.</p>
          ) : (
            <ul className="divide-y divide-slate-200 text-xs">
              {assignments.map((asg) => {
                const prof = freelancerMap.get(asg.freelancerId);
                return (
                  <li key={asg.id} className="py-1.5 flex items-center justify-between gap-2">
                    <span>
                      <span className="font-mono mr-1.5">
                        {asg.status === 'PRESENTE' ? '[X]' : '[ ]'}
                      </span>
                      <strong className="text-slate-900">{prof?.name || 'Profissional'}</strong>
                      <span className="text-slate-500"> · {asg.role}</span>
                    </span>
                    <span className="font-mono text-[11px] text-slate-700">{asg.arrivalTime}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="border border-slate-300 rounded-lg p-3.5">
          <h3 className="text-[11px] font-bold uppercase tracking-wide text-slate-900 mb-2">
            4. Resumo de Acervo / Carga ({assetSummary.length})
          </h3>
          {assetSummary.length === 0 ? (
            <p className="text-xs text-slate-500">Nenhum item de acervo alocado para esta data.</p>
          ) : (
            <ul className="divide-y divide-slate-200 text-xs">
              {assetSummary.map((item, idx) => (
                <li key={`${item.name}-${idx}`} className="py-1.5 flex items-center justify-between gap-2">
                  <span>
                    <span className="font-mono mr-1.5">[ ]</span>
                    <span className="text-slate-900">{item.name}</span>
                  </span>
                  <span className="font-mono tabular-nums font-semibold text-slate-900">
                    {item.quantity} un
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {/* Physical Signatures */}
      <section className="pt-6 grid grid-cols-1 sm:grid-cols-3 gap-6 text-xs pdf-avoid-break">
        <div className="text-center pt-6">
          <div className="border-t border-slate-900 pt-1.5">
            <p className="font-bold text-slate-950">Chef de Cozinha</p>
            <p className="text-[10px] text-slate-500">Conferência de Produção</p>
          </div>
        </div>
        <div className="text-center pt-6">
          <div className="border-t border-slate-900 pt-1.5">
            <p className="font-bold text-slate-950">Maître / Coordenação</p>
            <p className="text-[10px] text-slate-500">Execução de Salão &amp; Equipe</p>
          </div>
        </div>
        <div className="text-center pt-6">
          <div className="border-t border-slate-900 pt-1.5">
            <p className="font-bold text-slate-950">Encerramento / Pós-Festa</p>
            <p className="text-[10px] text-slate-500">Horário de término: ____:____</p>
          </div>
        </div>
      </section>
    </div>
  );
}
