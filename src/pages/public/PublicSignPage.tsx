import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CalendarDays,
  CheckCircle2,
  MapPin,
  Printer,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { BrandLogo, StatusBadge } from '../../components/ui';
import { BRAND_CONFIG } from '../../config/brand';
import { juridicoService } from '../../services/juridicoService';
import {
  formatCurrencyBRL,
  formatDateBR,
  isValidCPF,
  maskCPF,
} from '../../utils/formatters';
import { getContractStatusMeta } from '../../modules/juridico/contractEngine';
import { ContractA4Preview } from '../../modules/juridico/components/ContractA4Preview';
import { SignaturePadCanvas } from '../../modules/juridico/components/SignaturePadCanvas';
import type { PublicSignableDocument } from '../../modules/juridico/types';

interface PublicSignPageProps {
  token: string;
}

export function PublicSignPage({ token }: PublicSignPageProps) {
  const [doc, setDoc] = useState<PublicSignableDocument | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  const [signerName, setSignerName] = useState('');
  const [signerCpf, setSignerCpf] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [signatureBase64, setSignatureBase64] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    async function loadDocument() {
      setIsLoading(true);
      setNotFound(false);
      try {
        const found = await juridicoService.getPublicDocumentByToken(token);
        if (!active) return;
        if (!found) {
          setNotFound(true);
          setDoc(null);
        } else {
          setDoc(found);
          setSignerName((prev) => prev || found.clientName);
        }
      } finally {
        if (active) setIsLoading(false);
      }
    }
    loadDocument();
    return () => {
      active = false;
    };
  }, [token]);

  const handleReturnToPanel = () => {
    window.history.pushState({}, '', '/modulos/juridico');
    window.dispatchEvent(new PopStateEvent('popstate'));
  };

  const handleConfirmSignature = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (signerName.trim().length < 3) {
      setFormError('Informe seu nome completo para emissão do certificado.');
      return;
    }
    if (!isValidCPF(signerCpf)) {
      setFormError('Informe um CPF válido (11 dígitos) para autenticar a assinatura.');
      return;
    }
    if (!acceptedTerms) {
      setFormError('Marque a caixa de aceite jurídico para confirmar a leitura integral.');
      return;
    }
    if (!signatureBase64) {
      setFormError('Desenhe sua assinatura no quadro acima antes de finalizar.');
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await juridicoService.signPublicDocumentByToken(token, {
        signerName: signerName.trim(),
        signerCpf,
        signatureImageBase64: signatureBase64,
        acceptedTerms: true,
      });
      setDoc(result.document);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Não foi possível concluir a assinatura.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="text-center space-y-3">
          <div className="w-12 h-12 mx-auto rounded-xl bg-zinc-950 flex items-center justify-center">
            <BrandLogo variant="icon" surface="dark" size="sm" />
          </div>
          <p className="text-sm font-medium text-slate-600">
            Carregando documento seguro para assinatura...
          </p>
        </div>
      </div>
    );
  }

  if (notFound || !doc) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-4">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-red-50 text-red-600 flex items-center justify-center">
            <AlertCircle className="w-6 h-6" aria-hidden="true" />
          </div>
          <h1 className="text-lg font-semibold text-slate-900">
            Link de assinatura não encontrado
          </h1>
          <p className="text-sm text-slate-500 leading-relaxed">
            O código informado não corresponde a um contrato ou termo aditivo ativo neste
            navegador. Solicite um novo link diretamente ao buffet contratado.
          </p>
          <button
            type="button"
            onClick={handleReturnToPanel}
            className="min-h-[44px] px-5 rounded-xl bg-zinc-950 hover:bg-zinc-800 text-white text-sm font-semibold inline-flex items-center gap-2"
          >
            <ArrowLeft className="w-4 h-4 text-amber-400" aria-hidden="true" />
            Ir para {BRAND_CONFIG.name}
          </button>
        </div>
      </div>
    );
  }

  const statusMeta = getContractStatusMeta(doc.status);
  const isSigned = doc.status === 'ASSINADO' && Boolean(doc.signatureCertificate);
  const isCancelled = doc.status === 'CANCELADO';

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Compact Clean Public Top Bar (Mobile-First, <=15% height) */}
      <header className="no-print sticky top-0 z-30 bg-zinc-950 text-white border-b border-zinc-800">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-zinc-900 border border-zinc-800 flex items-center justify-center shrink-0">
              <BrandLogo variant="icon" surface="dark" size="sm" />
            </div>
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-semibold text-white truncate">
                {doc.companyDisplayName}
              </p>
              <p className="text-[11px] text-zinc-400 font-mono truncate">
                {doc.code} · Assinatura Eletrônica Segura
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => window.print()}
              className="min-h-[36px] px-3 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-medium text-zinc-100 inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
              <span className="hidden sm:inline">Salvar PDF</span>
              <span className="sm:hidden">PDF</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
        {/* Status & Event Metadata Summary */}
        <section className="no-print bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h1 className="text-lg sm:text-2xl font-semibold text-slate-900 leading-snug">
                {doc.title}
              </h1>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mt-1.5">
                <span>{doc.kind === 'ADDENDUM' ? 'Termo Aditivo' : 'Contrato Oficial'}</span>
                <span aria-hidden="true">·</span>
                <StatusBadge label={statusMeta.label} tone={statusMeta.tone} />
              </div>
            </div>

            <div className="sm:text-right shrink-0">
              <p className="text-xs text-slate-500">Valor do Documento</p>
              <p className="font-mono tabular-nums text-lg sm:text-xl font-semibold text-slate-900">
                {formatCurrencyBRL(doc.totalValue)}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-3 border-t border-slate-100 text-xs text-slate-600">
            <div className="flex items-center gap-2">
              <CalendarDays className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />
              <span className="font-mono tabular-nums">{formatDateBR(doc.eventDate)}</span>
              <span className="truncate">· {doc.eventTitle}</span>
            </div>
            <div className="flex items-center gap-2">
              <MapPin className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />
              <span className="truncate">{doc.eventVenue}</span>
            </div>
            {typeof doc.eventGuests === 'number' && doc.eventGuests > 0 && (
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />
                <span className="font-mono tabular-nums">{doc.eventGuests} convidados</span>
              </div>
            )}
          </div>

          {isSigned && (
            <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <p className="text-sm font-semibold text-emerald-900">
                    Documento assinado com sucesso!
                  </p>
                  <p className="text-xs text-emerald-800 mt-0.5">
                    O Certificado de Assinatura Eletrônica (hash SHA-256) está anexado ao final
                    da folha A4 abaixo.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => window.print()}
                className="min-h-[40px] px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 shrink-0"
              >
                <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                Imprimir / Salvar PDF
              </button>
            </div>
          )}

          {isCancelled && (
            <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">
              Este documento foi cancelado pelo emissor e não está mais disponível para assinatura.
            </div>
          )}
        </section>

        {/* Full A4 Formatted Document (Printable) */}
        <section className="bel-print-root">
          <ContractA4Preview
            code={doc.code}
            title={doc.title}
            companyDisplayName={doc.companyDisplayName}
            companyLegalName={doc.companyLegalName}
            companyDocument={doc.companyDocument}
            companyCityState={doc.companyCityState}
            clientName={doc.clientName}
            clientDocument={doc.clientDocument}
            eventTitle={doc.eventTitle}
            eventDate={doc.eventDate}
            eventVenue={doc.eventVenue}
            eventGuests={doc.eventGuests}
            totalValue={doc.totalValue}
            body={doc.body}
            signatureCertificate={doc.signatureCertificate}
            compactMobile
          />
        </section>

        {/* Interactive Electronic Signing Form (Only when awaiting signature) */}
        {!isSigned && !isCancelled && (
          <section
            aria-label="Formulário de Assinatura Eletrônica"
            className="no-print bg-white border border-slate-200 rounded-2xl p-5 sm:p-7 space-y-5"
          >
            <div className="flex items-start gap-3 pb-4 border-b border-slate-100">
              <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5 h-5" aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-base sm:text-lg font-semibold text-slate-900">
                  Assinar Eletronicamente
                </h2>
                <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                  Preencha seus dados de identificação, confirme o aceite jurídico e desenhe sua
                  assinatura abaixo para gerar o Certificado SHA-256.
                </p>
              </div>
            </div>

            <form onSubmit={handleConfirmSignature} className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="sign-full-name"
                    className="text-xs font-semibold text-slate-700 block mb-1.5"
                  >
                    Nome Completo do Signatário
                  </label>
                  <input
                    id="sign-full-name"
                    type="text"
                    required
                    value={signerName}
                    onChange={(e) => setSignerName(e.target.value)}
                    placeholder="Digite seu nome completo"
                    className="w-full h-11 px-3.5 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 focus:border-amber-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="sign-cpf"
                    className="text-xs font-semibold text-slate-700 block mb-1.5"
                  >
                    CPF do Signatário
                  </label>
                  <input
                    id="sign-cpf"
                    type="text"
                    inputMode="numeric"
                    required
                    value={signerCpf}
                    onChange={(e) => setSignerCpf(maskCPF(e.target.value))}
                    placeholder="000.000.000-00"
                    className="w-full h-11 px-3.5 rounded-xl border border-slate-200 bg-white text-sm font-mono tabular-nums text-slate-900 focus:border-amber-500 focus:outline-none"
                  />
                </div>
              </div>

              <SignaturePadCanvas onChange={setSignatureBase64} disabled={isSubmitting} />

              <label className="flex items-start gap-3 p-4 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer">
                <input
                  id="sign-legal-accept"
                  type="checkbox"
                  checked={acceptedTerms}
                  onChange={(e) => setAcceptedTerms(e.target.checked)}
                  className="mt-0.5 h-5 w-5 rounded border-slate-300 accent-amber-600 shrink-0"
                />
                <span className="text-xs text-slate-700 leading-relaxed">
                  Declaro que li integralmente o documento acima, concordo com todas as cláusulas,
                  valores e condições descritas, e autorizo a formalização por assinatura
                  eletrônica com plena validade jurídica (MP nº 2.200-2/2001 e Lei nº 14.063/2020).
                </span>
              </label>

              {formError && (
                <div
                  role="alert"
                  className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs font-medium text-red-700 flex items-center gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{formError}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full min-h-[48px] px-6 rounded-xl bg-zinc-950 hover:bg-zinc-800 text-white text-sm font-semibold transition-colors disabled:opacity-50"
              >
                {isSubmitting
                  ? 'Gerando Certificado SHA-256...'
                  : 'Assinar Documento Eletronicamente'}
              </button>
            </form>
          </section>
        )}

        {/* Quiet Public Footer */}
        <footer className="no-print py-5 text-center space-y-2.5">
          <div className="flex items-center justify-center gap-2 text-xs text-slate-500 flex-wrap">
            <span>Ambiente público de assinatura eletrônica ·</span>
            <BrandLogo variant="full" surface="light" size="sm" />
          </div>
          <button
            type="button"
            onClick={handleReturnToPanel}
            className="text-xs font-medium text-slate-500 hover:text-slate-800 underline underline-offset-4"
          >
            Voltar ao painel do buffet
          </button>
        </footer>
      </main>
    </div>
  );
}
