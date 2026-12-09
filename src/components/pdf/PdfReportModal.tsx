import React, { useEffect, useMemo } from 'react';
import { FileText, Printer, X } from 'lucide-react';
import { BRAND_CONFIG } from '../../config/brand';
import { BrandLogo } from '../ui/BrandLogo';
import type { Company } from '../../types';
import {
  formatIssuedTimestamp,
  generatePdfReferenceCode,
  type PdfCompanyHeaderInfo,
  resolveCompanyHeaderData,
  sanitizePdfFileTitle,
} from './pdfUtils';

export interface PdfReportModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  documentCategory?: string;
  referencePrefix?: string;
  referenceCode?: string;
  fileName?: string;
  company?: Company | null;
  companyOverride?: Partial<PdfCompanyHeaderInfo>;
  footerNote?: string;
  children: React.ReactNode;
}

export function PdfReportModal({
  open,
  onClose,
  title,
  subtitle,
  documentCategory = 'Documento Oficial',
  referencePrefix = 'DOC',
  referenceCode,
  fileName,
  company,
  companyOverride,
  footerNote,
  children,
}: PdfReportModalProps) {
  const companyInfo = useMemo(
    () => resolveCompanyHeaderData(company, companyOverride),
    [company, companyOverride]
  );

  const resolvedRefCode = useMemo(
    () => referenceCode || generatePdfReferenceCode(referencePrefix, `${title}-${companyInfo.displayName}`),
    [referenceCode, referencePrefix, title, companyInfo.displayName]
  );

  const issuedAt = useMemo(() => (open ? formatIssuedTimestamp(new Date()) : ''), [open]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [open, onClose]);

  if (!open) return null;

  const handlePrint = () => {
    const previousTitle = document.title;
    const cleanFileTitle = sanitizePdfFileTitle(
      fileName || `${title}-${companyInfo.displayName}-${resolvedRefCode}`
    );
    if (cleanFileTitle) {
      document.title = cleanFileTitle;
    }

    const restoreTitle = () => {
      document.title = previousTitle;
      window.removeEventListener('afterprint', restoreTitle);
    };

    window.addEventListener('afterprint', restoreTitle);
    window.print();
    // Safety fallback for mobile browsers that may not fire afterprint consistently
    setTimeout(() => {
      document.title = previousTitle;
    }, 1500);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Pré-visualização PDF — ${title}`}
      className="bel-pdf-modal-backdrop fixed inset-0 z-50 bg-zinc-950/75 backdrop-blur-xs flex flex-col"
    >
      {/* Top Preview Action Bar (Hidden on Print) */}
      <div className="no-print print:hidden bg-zinc-950 text-white border-b border-zinc-800 px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="h-9 w-9 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-400 flex items-center justify-center shrink-0">
            <FileText className="w-4 h-4" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] text-amber-400 font-medium">
              Folha A4 · Pronto para Salvar em PDF ou Imprimir
            </p>
            <h2 className="text-sm sm:text-base font-semibold text-white truncate">{title}</h2>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto justify-end">
          <button
            type="button"
            onClick={handlePrint}
            className="flex-1 sm:flex-initial min-h-[44px] px-4 sm:px-5 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
          >
            <Printer className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Baixar / Imprimir PDF</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar pré-visualização PDF"
            className="min-h-[44px] px-3.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <X className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Fechar</span>
          </button>
        </div>
      </div>

      {/* Scrollable A4 Preview Canvas */}
      <div
        className="bel-pdf-modal-scroll flex-1 overflow-y-auto bg-slate-200/90 p-3 sm:p-6 md:p-8"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <article className="bel-pdf-report-sheet max-w-[210mm] min-h-[270mm] mx-auto bg-white text-slate-900 border border-slate-300/80 shadow-xl rounded-sm p-5 sm:p-10 flex flex-col justify-between">
          <div>
            {/* Automatic Corporate Header */}
            <header className="pb-5 mb-6 border-b-2 border-slate-900 flex flex-col sm:flex-row sm:items-start justify-between gap-4 pdf-avoid-break">
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2.5 mb-1.5">
                  <BrandLogo variant="full" surface="light" size="sm" />
                  <span className="text-slate-300" aria-hidden="true">
                    |
                  </span>
                  <p className="text-[11px] font-semibold tracking-wider text-amber-700 uppercase">
                    {documentCategory}
                  </p>
                </div>
                <h1 className="font-serif text-xl sm:text-2xl font-bold text-slate-950 leading-tight">
                  {companyInfo.displayName}
                </h1>
                {companyInfo.legalName && (
                  <p className="text-xs text-slate-600">{companyInfo.legalName}</p>
                )}
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-slate-600 pt-1">
                  <span className="font-mono tabular-nums font-medium text-slate-800">
                    {companyInfo.type === 'PJ' ? 'CNPJ:' : 'CPF:'} {companyInfo.document}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>WhatsApp: {companyInfo.whatsapp}</span>
                  <span aria-hidden="true">·</span>
                  <span>{companyInfo.cityState}</span>
                </div>
              </div>

              <div className="sm:text-right shrink-0 space-y-1 border-t sm:border-t-0 pt-3 sm:pt-0 border-slate-200">
                <p className="text-sm font-bold text-slate-950">{title}</p>
                {subtitle && <p className="text-xs text-slate-600">{subtitle}</p>}
                <p className="text-[11px] font-mono tabular-nums text-slate-700 pt-1">
                  Ref.: <strong>{resolvedRefCode}</strong>
                </p>
                <p className="text-[11px] font-mono tabular-nums text-slate-500">
                  Emitido em {issuedAt}
                </p>
              </div>
            </header>

            {/* Report Body */}
            <div className="space-y-6">{children}</div>
          </div>

          {/* Clean Corporate Footer */}
          <footer className="bel-pdf-footer mt-10 pt-3.5 border-t border-slate-300 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[10px] text-slate-500 pdf-avoid-break">
            <span>
              {footerNote ||
                `Documento emitido eletronicamente por ${companyInfo.displayName} via ${BRAND_CONFIG.name}.`}
            </span>
            <span className="font-mono tabular-nums shrink-0">
              {resolvedRefCode} · {issuedAt}
            </span>
          </footer>
        </article>
      </div>
    </div>
  );
}
