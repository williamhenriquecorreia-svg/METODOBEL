import { useMemo, useState } from 'react';
import {
  Ban,
  Copy,
  ExternalLink,
  FilePlus2,
  FileText,
  MessageCircle,
  Printer,
  Search,
  Send,
} from 'lucide-react';
import { PersonTypeBadge, TestDataBadge } from '../../../components/common/TestDataControls';
import { EmptyState, Modal, StatusBadge } from '../../../components/ui';
import { BRAND_CONFIG } from '../../../config/brand';
import { useToast } from '../../../contexts/ToastContext';
import { formatCurrencyBRL, formatDateBR } from '../../../utils/formatters';
import {
  buildSignaturePublicUrl,
  buildWhatsAppSignatureUrl,
  getContractStatusMeta,
} from '../contractEngine';
import type { ContractStatus, LegalContract } from '../types';
import { ContractA4Preview } from './ContractA4Preview';

interface ContratosEmitidosTabProps {
  contracts: LegalContract[];
  onStartNewContract: () => void;
  onCreateAddendumFor: (contractId: string) => void;
  onSendForSignature: (contractId: string) => Promise<void>;
  onCancelContract: (contractId: string) => Promise<void>;
  onOpenPublicSignRoute: (token: string) => void;
}

const STATUS_FILTERS: { id: 'ALL' | ContractStatus; label: string }[] = [
  { id: 'ALL', label: 'Todos' },
  { id: 'RASCUNHO', label: 'Rascunho' },
  { id: 'AGUARDANDO_ASSINATURA', label: 'Aguardando Assinatura' },
  { id: 'ASSINADO', label: 'Assinado' },
  { id: 'CANCELADO', label: 'Cancelado' },
];

export function ContratosEmitidosTab({
  contracts,
  onStartNewContract,
  onCreateAddendumFor,
  onSendForSignature,
  onCancelContract,
  onOpenPublicSignRoute,
}: ContratosEmitidosTabProps) {
  const { showToast } = useToast();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | ContractStatus>('ALL');
  const [previewContract, setPreviewContract] = useState<LegalContract | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const counters = useMemo(() => {
    return {
      total: contracts.length,
      waiting: contracts.filter((c) => c.status === 'AGUARDANDO_ASSINATURA').length,
      signed: contracts.filter((c) => c.status === 'ASSINADO').length,
      draft: contracts.filter((c) => c.status === 'RASCUNHO').length,
    };
  }, [contracts]);

  const filteredContracts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return contracts.filter((c) => {
      if (statusFilter !== 'ALL' && c.status !== statusFilter) return false;
      if (!q) return true;
      return (
        c.code.toLowerCase().includes(q) ||
        c.title.toLowerCase().includes(q) ||
        c.clientName.toLowerCase().includes(q) ||
        c.eventTitle.toLowerCase().includes(q)
      );
    });
  }, [contracts, search, statusFilter]);

  const handleCopyLink = async (contract: LegalContract) => {
    const url = buildSignaturePublicUrl(contract.signatureToken);
    try {
      await navigator.clipboard.writeText(url);
      showToast('Link de assinatura copiado', {
        description: url,
        variant: 'success',
      });
    } catch {
      showToast('Link pronto para envio', {
        description: url,
        variant: 'info',
      });
    }
  };

  const handleSend = async (contractId: string) => {
    setBusyId(contractId);
    try {
      await onSendForSignature(contractId);
    } finally {
      setBusyId(null);
    }
  };

  const handleCancel = async (contractId: string) => {
    setBusyId(contractId);
    try {
      await onCancelContract(contractId);
    } finally {
      setBusyId(null);
    }
  };

  const handlePrintPdf = () => {
    window.print();
  };

  return (
    <div className="space-y-6">
      {/* Compact Executive KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Total de Contratos</p>
          <p className="font-mono tabular-nums text-2xl font-semibold text-slate-900 mt-1">
            {counters.total}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Aguardando Assinatura</p>
          <p className="font-mono tabular-nums text-2xl font-semibold text-amber-600 mt-1">
            {counters.waiting}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Assinados &amp; Blindados</p>
          <p className="font-mono tabular-nums text-2xl font-semibold text-emerald-600 mt-1">
            {counters.signed}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Em Rascunho</p>
          <p className="font-mono tabular-nums text-2xl font-semibold text-slate-700 mt-1">
            {counters.draft}
          </p>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="relative flex-1 max-w-md">
          <Search
            className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por código, cliente ou evento..."
            aria-label="Buscar contratos emitidos"
            className="w-full h-10 pl-10 pr-4 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white focus:border-amber-500 focus:outline-none text-sm text-slate-900"
          />
        </div>

        <div
          className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-xl"
          role="group"
          aria-label="Filtrar contratos por status"
        >
          {STATUS_FILTERS.map((item) => {
            const active = statusFilter === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setStatusFilter(item.id)}
                className={`min-h-[36px] px-3 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Contracts List */}
      {filteredContracts.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-6">
          <EmptyState
            icon={<FileText className="w-6 h-6" aria-hidden="true" />}
            title="Nenhum contrato encontrado neste filtro"
            description={`Emita um novo contrato usando um modelo blindado do ${BRAND_CONFIG.name} ou limpe os filtros de busca.`}
            actionLabel="Gerar Novo Contrato"
            onAction={onStartNewContract}
          />
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="divide-y divide-slate-100">
            {filteredContracts.map((contract) => {
              const statusMeta = getContractStatusMeta(contract.status);
              const publicUrl = buildSignaturePublicUrl(contract.signatureToken);
              const waUrl = buildWhatsAppSignatureUrl({
                phone: contract.clientWhatsapp,
                clientName: contract.clientName,
                companyName: contract.companyDisplayName,
                documentTitle: contract.title,
                eventTitle: contract.eventTitle,
                signatureUrl: publicUrl,
              });

              return (
                <div
                  key={contract.id}
                  className="p-5 flex flex-col xl:flex-row xl:items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors"
                >
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span className="font-mono tabular-nums font-semibold text-slate-800">
                        {contract.code}
                      </span>
                      <span aria-hidden="true">·</span>
                      <StatusBadge label={statusMeta.label} tone={statusMeta.tone} />
                      {contract.isTestData && (
                        <TestDataBadge isTestData testKind={contract.testKind} compact />
                      )}
                      {contract.clientPersonType && (
                        <PersonTypeBadge personType={contract.clientPersonType} />
                      )}
                      <span aria-hidden="true">·</span>
                      <span>Evento em {formatDateBR(contract.eventDate)}</span>
                    </div>

                    <h3 className="text-sm sm:text-base font-semibold text-slate-900 leading-snug">
                      {contract.title}
                    </h3>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                      <span>{contract.clientName}</span>
                      {contract.clientLegalName && (
                        <>
                          <span aria-hidden="true" className="text-slate-300">·</span>
                          <span className="text-slate-500">Razão: {contract.clientLegalName}</span>
                        </>
                      )}
                      {contract.clientDocument && (
                        <>
                          <span aria-hidden="true" className="text-slate-300">·</span>
                          <span className="font-mono tabular-nums text-slate-500">
                            {contract.clientPersonType === 'PJ' ? 'CNPJ:' : 'CPF:'}{' '}
                            {contract.clientDocument}
                          </span>
                        </>
                      )}
                      <span aria-hidden="true" className="text-slate-300">·</span>
                      <span>{contract.eventTitle}</span>
                      <span aria-hidden="true" className="text-slate-300">·</span>
                      <span className="font-mono tabular-nums font-semibold text-slate-900">
                        {formatCurrencyBRL(contract.totalValue)}
                      </span>
                    </div>
                  </div>

                  {/* Quick Actions */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setPreviewContract(contract)}
                      className="min-h-[38px] px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                    >
                      <Printer className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                      Visualizar / PDF
                    </button>

                    {contract.status === 'RASCUNHO' && (
                      <button
                        type="button"
                        disabled={busyId === contract.id}
                        onClick={() => handleSend(contract.id)}
                        className="min-h-[38px] px-3 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap disabled:opacity-50"
                      >
                        <Send className="w-3.5 h-3.5" aria-hidden="true" />
                        Enviar p/ Assinatura
                      </button>
                    )}

                    {contract.status !== 'CANCELADO' && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleCopyLink(contract)}
                          className="min-h-[38px] px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                        >
                          <Copy className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                          Copiar Link
                        </button>

                        <button
                          type="button"
                          onClick={() => onOpenPublicSignRoute(contract.signatureToken)}
                          aria-label={`Abrir página de assinatura de ${contract.code}`}
                          className="min-h-[38px] px-3 rounded-lg border border-amber-200 bg-amber-50/60 hover:bg-amber-100/70 text-amber-800 text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                        >
                          <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                          Assinar
                        </button>

                        <a
                          href={waUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="min-h-[38px] px-3 rounded-lg border border-emerald-200 bg-emerald-50/70 hover:bg-emerald-100/80 text-emerald-800 text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                        >
                          <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
                          WhatsApp
                        </a>

                        <button
                          type="button"
                          onClick={() => onCreateAddendumFor(contract.id)}
                          className="min-h-[38px] px-3 rounded-lg border border-slate-200 bg-white hover:border-amber-400 text-slate-800 text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                        >
                          <FilePlus2 className="w-3.5 h-3.5 text-amber-600" aria-hidden="true" />
                          Criar Aditivo
                        </button>
                      </>
                    )}

                    {contract.status !== 'CANCELADO' && contract.status !== 'ASSINADO' && (
                      <button
                        type="button"
                        disabled={busyId === contract.id}
                        onClick={() => handleCancel(contract.id)}
                        aria-label={`Cancelar contrato ${contract.code}`}
                        className="min-h-[38px] min-w-[38px] rounded-lg border border-slate-200 bg-white hover:border-red-300 hover:text-red-600 text-slate-400 inline-flex items-center justify-center transition-colors disabled:opacity-50"
                      >
                        <Ban className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* A4 Document Viewer & Print Modal */}
      <Modal
        open={Boolean(previewContract)}
        onClose={() => setPreviewContract(null)}
        title={previewContract ? `${previewContract.code} · ${previewContract.title}` : ''}
        description={
          previewContract
            ? `Visualização em Folha A4 pronta para impressão ou exportação em PDF.`
            : undefined
        }
        maxWidthClass="max-w-4xl"
      >
        {previewContract && (
          <div className="space-y-5">
            {/* Modal Action Bar (hidden during print) */}
            <div className="no-print flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                <StatusBadge
                  label={getContractStatusMeta(previewContract.status).label}
                  tone={getContractStatusMeta(previewContract.status).tone}
                />
                <span aria-hidden="true">·</span>
                <span className="font-mono text-slate-500">
                  /assinar/{previewContract.signatureToken}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleCopyLink(previewContract)}
                  className="min-h-[38px] px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium inline-flex items-center gap-1.5"
                >
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  Copiar Link
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const token = previewContract.signatureToken;
                    setPreviewContract(null);
                    onOpenPublicSignRoute(token);
                  }}
                  className="min-h-[38px] px-3 rounded-lg border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-800 text-xs font-medium inline-flex items-center gap-1.5"
                >
                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                  Abrir Assinatura Pública
                </button>
                <button
                  type="button"
                  onClick={handlePrintPdf}
                  className="min-h-[38px] px-4 rounded-lg bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Printer className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                  Exportar / Imprimir PDF
                </button>
              </div>
            </div>

            {/* Dedicated Printable Area */}
            <div className="bel-print-root bg-slate-100/80 p-3 sm:p-6 rounded-xl">
              <ContractA4Preview
                code={previewContract.code}
                title={previewContract.title}
                companyDisplayName={previewContract.companyDisplayName}
                companyLegalName={previewContract.companyLegalName}
                companyDocument={previewContract.companyDocument}
                companyCityState={previewContract.companyCityState}
                clientName={previewContract.clientName}
                clientDocument={previewContract.clientDocument}
                eventTitle={previewContract.eventTitle}
                eventDate={previewContract.eventDate}
                eventVenue={previewContract.eventVenue}
                eventGuests={previewContract.eventGuests}
                totalValue={previewContract.totalValue}
                body={previewContract.body}
                signatureCertificate={previewContract.signatureCertificate}
              />
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
