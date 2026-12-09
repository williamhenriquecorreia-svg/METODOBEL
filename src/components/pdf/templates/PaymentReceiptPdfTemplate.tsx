import { PAYMENT_METHOD_LABELS } from '../../../modules/financeiro/financeCalculations';
import type { FinancialCharge } from '../../../modules/financeiro/types';
import type { Company } from '../../../types';
import { formatCurrencyBRL, formatDateBR } from '../../../utils/formatters';
import { resolveCompanyHeaderData } from '../pdfUtils';

interface PaymentReceiptPdfTemplateProps {
  charge: FinancialCharge;
  clientDocument?: string;
  company: Company | null;
}

export function PaymentReceiptPdfTemplate({
  charge,
  clientDocument,
  company,
}: PaymentReceiptPdfTemplateProps) {
  const issuer = resolveCompanyHeaderData(company);
  const paidDateLabel = charge.paidAt ? formatDateBR(charge.paidAt.slice(0, 10)) : formatDateBR(charge.dueDate);

  return (
    <div className="space-y-6">
      {/* Receipt Value Highlight Box */}
      <section className="border-2 border-slate-900 rounded-lg p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 pdf-avoid-break">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
            Recibo Formal de Quitação
          </p>
          <p className="text-xs text-slate-600 mt-1">
            Confirmamos o recebimento integral da importância especificada abaixo.
          </p>
        </div>
        <div className="sm:text-right border-t sm:border-t-0 pt-3 sm:pt-0 border-slate-200">
          <span className="text-[10px] uppercase tracking-wide text-slate-500 block">
            Valor Recebido
          </span>
          <p className="font-mono tabular-nums text-2xl font-bold text-slate-950">
            {formatCurrencyBRL(charge.grossAmount)}
          </p>
        </div>
      </section>

      {/* Formal Declaration */}
      <section className="border border-slate-300 rounded-lg p-5 space-y-4 text-sm leading-relaxed text-slate-800 pdf-avoid-break">
        <p>
          Recebemos de <strong className="text-slate-950">{charge.clientName}</strong>
          {clientDocument ? (
            <>
              , inscrito(a) sob CPF/CNPJ{' '}
              <strong className="font-mono text-slate-950">{clientDocument}</strong>
            </>
          ) : null}
          , a importância de{' '}
          <strong className="font-mono text-slate-950">{formatCurrencyBRL(charge.grossAmount)}</strong>,
          referente a <strong className="text-slate-950">{charge.description}</strong>
          {charge.eventTitle ? (
            <>
              {' '}
              (Evento: <strong className="text-slate-950">{charge.eventTitle}</strong>)
            </>
          ) : null}
          , dando plena e geral quitação para a parcela/cobrança identificada neste comprovante.
        </p>

        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-4 border-t border-slate-200 text-xs">
          <div>
            <dt className="text-slate-500">Data da Quitação</dt>
            <dd className="font-mono tabular-nums font-semibold text-slate-950 mt-0.5">
              {paidDateLabel}
            </dd>
          </div>
          <div>
            <dt className="text-slate-500">Forma de Pagamento</dt>
            <dd className="font-semibold text-slate-950 mt-0.5">
              {PAYMENT_METHOD_LABELS[charge.method]}
              {charge.installmentTotal > 1
                ? ` · Parcela ${charge.installmentNumber}/${charge.installmentTotal}`
                : ' · Pagamento Único'}
            </dd>
          </div>
          <div>
            <dt className="text-slate-500">Data de Vencimento Original</dt>
            <dd className="font-mono tabular-nums font-semibold text-slate-950 mt-0.5">
              {formatDateBR(charge.dueDate)}
            </dd>
          </div>
          <div>
            <dt className="text-slate-500">Autenticação / Referência</dt>
            <dd className="font-mono font-semibold text-slate-950 mt-0.5">
              {charge.gatewayChargeId}
            </dd>
          </div>
        </dl>
      </section>

      {/* Issuer Signature Area */}
      <section className="pt-8 grid grid-cols-1 sm:grid-cols-2 gap-8 text-xs pdf-avoid-break">
        <div>
          <p className="text-slate-600">
            {issuer.cityState}, {paidDateLabel}.
          </p>
        </div>
        <div className="text-center pt-6">
          <div className="border-t border-slate-900 pt-2">
            <p className="font-bold text-slate-950">{issuer.displayName}</p>
            <p className="text-[11px] font-mono text-slate-600">
              {issuer.type === 'PJ' ? 'CNPJ' : 'CPF'} {issuer.document}
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
