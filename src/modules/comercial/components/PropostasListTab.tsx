import { useState } from 'react';
import {
  CheckCircle2,
  Copy,
  ExternalLink,
  FileDown,
  FileText,
  MessageCircle,
  Sparkles,
} from 'lucide-react';
import { CommercialProposalPdfTemplate, PdfReportModal } from '../../../components/pdf';
import { EmptyState, StatusBadge } from '../../../components/ui';
import { useToast } from '../../../contexts/ToastContext';
import { useWorkspace } from '../../../contexts/WorkspaceContext';
import { formatCurrencyBRL, formatDateBR } from '../../../utils/formatters';
import {
  buildPortalPublicUrl,
  buildProposalPublicUrl,
  buildWhatsAppProposalUrl,
} from '../comercialEngine';
import type { CommercialProposal, ProposalStatus } from '../types';

interface PropostasListTabProps {
  companyName: string;
  proposals: CommercialProposal[];
  onStartNewProposal: () => void;
  onOpenPublicProposalRoute: (token: string) => void;
  onOpenPublicPortalRoute: (token: string) => void;
}

const PROPOSAL_STATUS_META: Record<
  ProposalStatus,
  { label: string; tone: 'neutral' | 'gold' | 'success' | 'danger' }
> = {
  RASCUNHO: { label: 'Rascunho', tone: 'neutral' },
  ENVIADA: { label: 'Aguardando Aprovação', tone: 'gold' },
  APROVADA: { label: 'Aprovada pelo Cliente', tone: 'success' },
  EXPIRADA: { label: 'Expirada', tone: 'danger' },
};

export function PropostasListTab({
  companyName,
  proposals,
  onStartNewProposal,
  onOpenPublicProposalRoute,
  onOpenPublicPortalRoute,
}: PropostasListTabProps) {
  const { showToast } = useToast();
  const { activeCompany } = useWorkspace();
  const [pdfProposal, setPdfProposal] = useState<CommercialProposal | null>(null);

  if (proposals.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-6">
        <EmptyState
          icon={<FileText className="w-6 h-6" aria-hidden="true" />}
          title="Nenhuma proposta comercial emitida nesta operação"
          description="Monte sua primeira proposta interativa com cálculo por convidado e envie pelo WhatsApp."
          actionLabel="Montar Nova Proposta"
          onAction={onStartNewProposal}
        />
      </div>
    );
  }

  return (
    <div className="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-100">
      {proposals.map((prop) => {
        const st = PROPOSAL_STATUS_META[prop.status];
        const publicUrl = buildProposalPublicUrl(prop.publicToken);
        const portalUrl = prop.portalToken ? buildPortalPublicUrl(prop.portalToken) : null;
        const waUrl = buildWhatsAppProposalUrl({
          phone: prop.clientWhatsapp,
          clientName: prop.clientName,
          companyName,
          proposalTitle: prop.title,
          eventDate: prop.eventDate,
          totalValue: prop.totalValue,
          proposalUrl: publicUrl,
        });

        return (
          <div
            key={prop.id}
            className="p-5 flex flex-col xl:flex-row xl:items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors"
          >
            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2.5 text-xs text-slate-500">
                <span className="font-mono tabular-nums font-semibold text-slate-800">
                  {prop.code}
                </span>
                <span aria-hidden="true">·</span>
                <StatusBadge label={st.label} tone={st.tone} />
                <span aria-hidden="true">·</span>
                <span>Validade até {formatDateBR(prop.validUntil)}</span>
              </div>

              <h3 className="text-sm sm:text-base font-semibold text-slate-900">
                {prop.title}
              </h3>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                <span>{prop.clientName}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  {formatDateBR(prop.eventDate)} · {prop.guests} pax
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums text-slate-500">
                  {formatCurrencyBRL(prop.perGuestValue)}/pessoa
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums font-semibold text-slate-900">
                  {formatCurrencyBRL(prop.totalValue)}
                </span>
              </div>

              {prop.status === 'APROVADA' && (
                <p className="text-[11px] text-emerald-700 font-medium inline-flex items-center gap-1 pt-0.5">
                  <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                  Evento confirmado e automações Financeiro/Jurídico executadas
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(publicUrl);
                    showToast('Link da proposta copiado', {
                      description: publicUrl,
                      variant: 'success',
                    });
                  } catch {
                    showToast('Link da proposta', { description: publicUrl, variant: 'info' });
                  }
                }}
                className="min-h-[38px] px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Copy className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                Copiar Link
              </button>

              <button
                type="button"
                onClick={() => setPdfProposal(prop)}
                className="min-h-[38px] px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <FileDown className="w-3.5 h-3.5 text-amber-600" aria-hidden="true" />
                Baixar Proposta em PDF
              </button>

              <button
                type="button"
                onClick={() => onOpenPublicProposalRoute(prop.publicToken)}
                className="min-h-[38px] px-3 rounded-lg border border-amber-200 bg-amber-50/70 hover:bg-amber-100 text-amber-800 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                Abrir Proposta
              </button>

              <a
                href={waUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[38px] px-3 rounded-lg border border-emerald-200 bg-emerald-50/70 hover:bg-emerald-100 text-emerald-800 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
                WhatsApp
              </a>

              {portalUrl && prop.portalToken && (
                <button
                  type="button"
                  onClick={() => onOpenPublicPortalRoute(prop.portalToken!)}
                  className="min-h-[38px] px-3 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Sparkles className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                  Portal do Cliente
                </button>
              )}
            </div>
          </div>
        );
      })}

      <PdfReportModal
        open={Boolean(pdfProposal)}
        onClose={() => setPdfProposal(null)}
        title={pdfProposal ? `Proposta Comercial — ${pdfProposal.title}` : 'Proposta Comercial'}
        subtitle={
          pdfProposal
            ? `${pdfProposal.clientName} · ${formatDateBR(pdfProposal.eventDate)} · ${pdfProposal.guests} convidados`
            : undefined
        }
        documentCategory="Proposta Comercial Executiva"
        referencePrefix="PROP"
        referenceCode={pdfProposal?.code}
        fileName={pdfProposal ? `Proposta-${pdfProposal.code}-${pdfProposal.clientName}` : undefined}
        company={activeCompany}
      >
        {pdfProposal && <CommercialProposalPdfTemplate proposal={pdfProposal} />}
      </PdfReportModal>
    </div>
  );
}
