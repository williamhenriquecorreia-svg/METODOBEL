import {
  calculateDepositAmount,
  calculateProposalLineTotal,
  PROPOSAL_CATEGORY_LABELS,
} from '../../../modules/comercial/comercialEngine';
import type {
  CommercialProposal,
  ProposalItemCategory,
  ProposalLineItem,
} from '../../../modules/comercial/types';
import { formatCurrencyBRL, formatDateBR } from '../../../utils/formatters';

interface CommercialProposalPdfTemplateProps {
  proposal: CommercialProposal;
}

export function CommercialProposalPdfTemplate({
  proposal,
}: CommercialProposalPdfTemplateProps) {
  const depositPercent = proposal.paymentTerms.depositPercent;
  const installmentsCount = proposal.paymentTerms.installments;
  const depositAmount = calculateDepositAmount(proposal.totalValue, depositPercent);
  const balanceAmount = Math.max(0, proposal.totalValue - depositAmount);
  const installmentValue =
    installmentsCount > 0 ? balanceAmount / installmentsCount : balanceAmount;

  const grouped = new Map<ProposalItemCategory, ProposalLineItem[]>();
  for (const item of proposal.items) {
    const list = grouped.get(item.category) || [];
    list.push(item);
    grouped.set(item.category, list);
  }
  const sections = Array.from(grouped.entries());

  return (
    <div className="space-y-6">
      {/* Executive Cover Strip */}
      <section className="border-2 border-slate-900 rounded-lg p-5 space-y-3 pdf-avoid-break">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-widest text-amber-700">
              Proposta Comercial Exclusiva · {proposal.code}
            </p>
            <h2 className="font-serif text-xl font-bold text-slate-950 mt-1">{proposal.title}</h2>
            <p className="text-xs text-slate-600 mt-1">
              Preparada especialmente para{' '}
              <strong className="text-slate-900">{proposal.clientName}</strong>
            </p>
          </div>
          <div className="sm:text-right border-t sm:border-t-0 pt-2 sm:pt-0 border-slate-200 shrink-0">
            <span className="text-[10px] uppercase tracking-wide text-slate-500 block">
              Investimento Total
            </span>
            <p className="font-mono tabular-nums text-xl font-bold text-slate-950">
              {formatCurrencyBRL(proposal.totalValue)}
            </p>
            <p className="font-mono tabular-nums text-[11px] font-semibold text-amber-800">
              {formatCurrencyBRL(proposal.perGuestValue)} por convidado
            </p>
          </div>
        </div>

        {proposal.introNote && (
          <p className="text-xs text-slate-700 leading-relaxed pt-2 border-t border-slate-200">
            {proposal.introNote}
          </p>
        )}

        {/* Event Key Specs */}
        <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-slate-200 text-xs">
          <div>
            <dt className="text-[10px] uppercase tracking-wide text-slate-500">Tipo de Evento</dt>
            <dd className="font-semibold text-slate-950 mt-0.5">{proposal.eventType}</dd>
          </div>
          <div>
            <dt className="text-[10px] uppercase tracking-wide text-slate-500">Data Prevista</dt>
            <dd className="font-mono tabular-nums font-semibold text-slate-950 mt-0.5">
              {formatDateBR(proposal.eventDate)}
            </dd>
          </div>
          <div>
            <dt className="text-[10px] uppercase tracking-wide text-slate-500">Nº de Convidados</dt>
            <dd className="font-mono tabular-nums font-semibold text-slate-950 mt-0.5">
              {proposal.guests} pessoas
            </dd>
          </div>
          <div>
            <dt className="text-[10px] uppercase tracking-wide text-slate-500">Validade</dt>
            <dd className="font-mono tabular-nums font-semibold text-slate-950 mt-0.5">
              Até {formatDateBR(proposal.validUntil)}
            </dd>
          </div>
        </dl>
        <p className="text-xs text-slate-600 pt-1">
          <strong className="text-slate-800">Local do Evento:</strong> {proposal.eventVenue}
        </p>
      </section>

      {/* Menu & Services Breakdown */}
      <section className="space-y-4">
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900 pb-2 border-b border-slate-300">
          1. Cardápio, Pacotes &amp; Serviços Inclusos
        </h3>

        {sections.map(([category, items]) => (
          <div key={category} className="pdf-avoid-break">
            <p className="text-[11px] font-bold uppercase tracking-wide text-slate-700 mb-1.5">
              {PROPOSAL_CATEGORY_LABELS[category]}
            </p>
            <table className="w-full text-left border-collapse text-xs mb-2">
              <thead>
                <tr className="border-b border-slate-400 text-[10px] uppercase tracking-wide text-slate-500">
                  <th className="py-1.5 pr-2">Item / Detalhamento</th>
                  <th className="py-1.5 px-2 text-center w-24">Cobrança</th>
                  <th className="py-1.5 px-2 text-right w-24">Unitário</th>
                  <th className="py-1.5 pl-2 text-right w-28">Subtotal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {items.map((item) => {
                  const subtotal = calculateProposalLineTotal(item, proposal.guests);
                  return (
                    <tr key={item.id}>
                      <td className="py-2 pr-2">
                        <p className="font-semibold text-slate-950">{item.name}</p>
                        {item.description && (
                          <p className="text-[11px] text-slate-600 mt-0.5 leading-snug">
                            {item.description}
                          </p>
                        )}
                      </td>
                      <td className="py-2 px-2 text-center font-mono tabular-nums text-[11px] text-slate-700 whitespace-nowrap">
                        {item.billingMode === 'POR_CONVIDADO'
                          ? `${proposal.guests} pax`
                          : `${item.quantity ?? 1} un`}
                      </td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {formatCurrencyBRL(item.unitPrice)}
                      </td>
                      <td className="py-2 pl-2 text-right font-mono tabular-nums font-bold text-slate-950 whitespace-nowrap">
                        {formatCurrencyBRL(subtotal)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ))}
      </section>

      {/* Investment & Payment Conditions */}
      <section className="grid grid-cols-1 sm:grid-cols-2 gap-4 pdf-avoid-break">
        <div className="border border-slate-300 rounded-lg p-4 space-y-2 text-xs">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900">
            2. Condições de Pagamento
          </h3>
          <ul className="space-y-1 text-slate-700 font-mono tabular-nums">
            <li>
              Sinal de reserva ({depositPercent}%):{' '}
              <strong className="text-slate-950">{formatCurrencyBRL(depositAmount)}</strong>
            </li>
            <li>
              Saldo remanescente:{' '}
              <strong className="text-slate-950">
                {installmentsCount}x de {formatCurrencyBRL(installmentValue)}
              </strong>
            </li>
          </ul>
          {proposal.paymentTerms.notes && (
            <p className="text-[11px] text-slate-600 pt-2 border-t border-slate-200 leading-relaxed">
              <strong>Observações:</strong> {proposal.paymentTerms.notes}
            </p>
          )}
        </div>

        <div className="border-2 border-slate-900 rounded-lg p-4 flex flex-col justify-between text-xs">
          <div className="space-y-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900">
              Resumo Financeiro do Orçamento
            </h3>
            <div className="flex justify-between py-1 border-b border-slate-200">
              <span className="text-slate-600">Valor por Convidado ({proposal.guests} pax)</span>
              <span className="font-mono tabular-nums font-semibold text-slate-900">
                {formatCurrencyBRL(proposal.perGuestValue)}
              </span>
            </div>
            <div className="flex justify-between py-1 border-b border-slate-200">
              <span className="text-slate-600">Validade da Proposta</span>
              <span className="font-mono tabular-nums font-semibold text-slate-900">
                {formatDateBR(proposal.validUntil)}
              </span>
            </div>
          </div>

          <div className="flex justify-between items-baseline pt-3 mt-2">
            <span className="text-xs font-bold uppercase text-slate-900">Valor Total</span>
            <span className="font-mono tabular-nums text-lg font-bold text-slate-950">
              {formatCurrencyBRL(proposal.totalValue)}
            </span>
          </div>
        </div>
      </section>

      {/* Formal Acceptance Signatures */}
      <section className="pt-6 grid grid-cols-1 sm:grid-cols-2 gap-8 text-xs pdf-avoid-break">
        <div className="text-center pt-6">
          <div className="border-t border-slate-900 pt-2">
            <p className="font-bold text-slate-950">{proposal.companyDisplayName}</p>
            <p className="text-[10px] text-slate-500">Consultor(a) / Diretoria Comercial</p>
          </div>
        </div>
        <div className="text-center pt-6">
          <div className="border-t border-slate-900 pt-2">
            <p className="font-bold text-slate-950">{proposal.clientName}</p>
            <p className="text-[10px] text-slate-500">
              De acordo — Contratante (Data: ____/____/______)
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
