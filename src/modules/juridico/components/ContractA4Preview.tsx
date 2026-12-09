import { ShieldCheck } from 'lucide-react';
import { BrandLogo } from '../../../components/ui/BrandLogo';
import { BRAND_CONFIG } from '../../../config/brand';
import { formatCurrencyBRL, formatDateBR } from '../../../utils/formatters';
import { formatTimestampBR } from '../contractEngine';
import type { SignatureCertificate } from '../types';

interface ContractA4PreviewProps {
  code: string;
  title: string;
  companyDisplayName: string;
  companyLegalName: string;
  companyDocument: string;
  companyCityState: string;
  clientName: string;
  clientDocument: string;
  eventTitle: string;
  eventDate: string;
  eventVenue: string;
  eventGuests?: number;
  totalValue: number;
  body: string;
  signatureCertificate?: SignatureCertificate;
  compactMobile?: boolean;
}

export function ContractA4Preview({
  code,
  title,
  companyDisplayName,
  companyLegalName,
  companyDocument,
  companyCityState,
  clientName,
  clientDocument,
  eventTitle,
  eventDate,
  eventVenue,
  eventGuests,
  totalValue,
  body,
  signatureCertificate,
  compactMobile = false,
}: ContractA4PreviewProps) {
  const paragraphs = body.split('\n');

  return (
    <article
      className={`bel-a4-sheet bg-white text-slate-900 border border-slate-200 shadow-sm mx-auto w-full max-w-[794px] ${
        compactMobile ? 'p-5 sm:p-10 md:p-12 rounded-xl' : 'p-6 sm:p-10 md:p-14 rounded-lg'
      }`}
    >
      {/* Institutional Letterhead */}
      <header className="pb-6 border-b-2 border-slate-900 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2 mb-1.5">
            <BrandLogo variant="full" surface="light" size="sm" />
            <span className="text-slate-300" aria-hidden="true">
              |
            </span>
            <p className="text-xs font-medium text-amber-700 tracking-wide">
              Documento Jurídico · {companyDisplayName}
            </p>
          </div>
          <h2 className="font-serif text-xl sm:text-2xl font-bold text-slate-900 mt-1 leading-snug">
            {companyLegalName}
          </h2>
          <p className="text-xs text-slate-600 mt-1 font-mono tabular-nums">
            {companyDocument} · {companyCityState}
          </p>
        </div>
        <div className="sm:text-right shrink-0">
          <p className="text-xs text-slate-500">Código do Instrumento</p>
          <p className="font-mono tabular-nums text-sm font-semibold text-slate-900 mt-0.5">
            {code}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            {signatureCertificate ? 'Assinado eletronicamente' : 'Via para conferência e assinatura'}
          </p>
        </div>
      </header>

      {/* Executive Summary Grid */}
      <section
        aria-label="Resumo das partes e evento"
        className="mt-6 pb-6 border-b border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-3 text-xs"
      >
        <div>
          <span className="text-slate-500 block">Documento</span>
          <span className="font-semibold text-slate-900 mt-0.5 block">{title}</span>
        </div>
        <div>
          <span className="text-slate-500 block">Contratante / Parte</span>
          <span className="font-semibold text-slate-900 mt-0.5 block">
            {clientName} · <span className="font-mono tabular-nums font-normal">{clientDocument}</span>
          </span>
        </div>
        <div>
          <span className="text-slate-500 block">Evento &amp; Data</span>
          <span className="font-medium text-slate-900 mt-0.5 block">
            {eventTitle} · <span className="font-mono tabular-nums">{formatDateBR(eventDate)}</span>
            {typeof eventGuests === 'number' && eventGuests > 0 ? ` · ${eventGuests} convidados` : ''}
          </span>
        </div>
        <div>
          <span className="text-slate-500 block">Local &amp; Valor</span>
          <span className="font-medium text-slate-900 mt-0.5 block">
            {eventVenue} ·{' '}
            <span className="font-mono tabular-nums font-semibold">
              {formatCurrencyBRL(totalValue)}
            </span>
          </span>
        </div>
      </section>

      {/* Clauses Body */}
      <section aria-label="Cláusulas contratuais" className="mt-7 space-y-2.5 text-[13.5px] leading-relaxed text-slate-800">
        {paragraphs.map((line, index) => {
          const trimmed = line.trim();
          if (!trimmed) {
            return <div key={index} className="h-2" aria-hidden="true" />;
          }
          const isHeading =
            /^CLÁUSULA\s+\d+/i.test(trimmed) ||
            /^CONTRATO\s+/i.test(trimmed) ||
            /^TERMO\s+/i.test(trimmed);

          if (isHeading) {
            return (
              <h3
                key={index}
                className="font-semibold text-slate-900 pt-2.5 text-[14px] tracking-normal leading-snug"
              >
                {trimmed}
              </h3>
            );
          }

          return (
            <p key={index} className="text-left leading-relaxed whitespace-pre-wrap">
              {trimmed}
            </p>
          );
        })}
      </section>

      {/* Traditional Signature Block (when unsigned) OR Electronic Signature Certificate (when signed) */}
      {signatureCertificate ? (
        <section
          aria-label="Certificado de Assinatura Eletrônica"
          className="mt-10 pt-6 border-t-2 border-slate-900 break-inside-avoid"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div className="flex items-center gap-2 text-emerald-700">
              <ShieldCheck className="w-5 h-5 shrink-0" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-slate-900">
                Certificado de Assinatura Eletrônica
              </h3>
            </div>
            <span className="text-xs font-mono tabular-nums text-emerald-700 font-semibold">
              Integridade Verificada · MP 2.200-2/2001
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-6 bg-slate-50 border border-slate-200 rounded-xl p-5">
            <div className="sm:col-span-5 flex flex-col justify-between bg-white border border-slate-200 rounded-lg p-3">
              <span className="text-[11px] text-slate-500">Assinatura manuscrita digitalizada</span>
              <div className="my-2 flex items-center justify-center min-h-[84px]">
                <img
                  src={signatureCertificate.signatureImageBase64}
                  alt={`Assinatura eletrônica de ${signatureCertificate.signerName}`}
                  className="max-h-20 w-auto object-contain"
                />
              </div>
              <div className="pt-2 border-t border-slate-200 text-center">
                <p className="text-xs font-semibold text-slate-900">
                  {signatureCertificate.signerName}
                </p>
                <p className="text-[11px] font-mono tabular-nums text-slate-500">
                  CPF {signatureCertificate.signerCpf}
                </p>
              </div>
            </div>

            <div className="sm:col-span-7 space-y-2.5 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <span className="text-slate-500 block">Signatário</span>
                  <span className="font-semibold text-slate-900">
                    {signatureCertificate.signerName}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">CPF Validado</span>
                  <span className="font-mono tabular-nums font-medium text-slate-900">
                    {signatureCertificate.signerCpf}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Data e Hora da Assinatura</span>
                  <span className="font-mono tabular-nums font-medium text-slate-900">
                    {formatTimestampBR(signatureCertificate.signedAt)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">ID do Envelope</span>
                  <span className="font-mono tabular-nums font-medium text-slate-900">
                    {signatureCertificate.providerDocumentId}
                  </span>
                </div>
              </div>

              <div className="pt-2 border-t border-slate-200">
                <span className="text-slate-500 block">Hash Criptográfico SHA-256 do Documento</span>
                <p
                  data-testid="certificate-sha256"
                  className="font-mono text-[11px] text-slate-800 break-all mt-1 bg-white border border-slate-200 rounded px-2.5 py-1.5"
                >
                  {signatureCertificate.sha256Hash}
                </p>
              </div>

              <p className="text-[11px] text-slate-500 leading-relaxed">
                Aceite jurídico confirmado expressamente pelo signatário nos termos da MP 2.200-2/2001
                e Lei nº 14.063/2020. Documento emitido via {BRAND_CONFIG.name}.
              </p>
            </div>
          </div>
        </section>
      ) : (
        <section
          aria-label="Espaço para assinaturas"
          className="mt-12 pt-8 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-10 break-inside-avoid"
        >
          <div className="text-center">
            <div className="h-12 border-b border-slate-400" />
            <p className="text-xs font-semibold text-slate-900 mt-2">{companyLegalName}</p>
            <p className="text-[11px] text-slate-500 font-mono tabular-nums">
              CONTRATADA · {companyDocument}
            </p>
          </div>
          <div className="text-center">
            <div className="h-12 border-b border-slate-400" />
            <p className="text-xs font-semibold text-slate-900 mt-2">{clientName}</p>
            <p className="text-[11px] text-slate-500 font-mono tabular-nums">
              CONTRATANTE · {clientDocument}
            </p>
          </div>
        </section>
      )}
    </article>
  );
}
