import { calculateBreakageLoss } from '../../../modules/acervo/acervoEngine';
import type { AssetItem, EventAssetAllocation } from '../../../modules/acervo/types';
import type { EventItem } from '../../../types';
import { formatCurrencyBRL, formatDateBR } from '../../../utils/formatters';

interface AcervoRomaneioPdfTemplateProps {
  event: EventItem;
  clientName?: string;
  assets: AssetItem[];
  allocations: EventAssetAllocation[];
}

export function AcervoRomaneioPdfTemplate({
  event,
  clientName,
  assets,
  allocations,
}: AcervoRomaneioPdfTemplateProps) {
  const assetMap = new Map(assets.map((a) => [a.id, a]));
  const rows = allocations
    .map((al) => {
      const asset = assetMap.get(al.assetId);
      if (!asset) return null;
      const broken = al.brokenQuantity || 0;
      const loss = calculateBreakageLoss(broken, asset.replacementCost);
      return { allocation: al, asset, broken, loss };
    })
    .filter((item): item is NonNullable<typeof item> => Boolean(item));

  const totalPieces = rows.reduce((sum, r) => sum + r.allocation.quantity, 0);
  const totalBreakageLoss = rows.reduce((sum, r) => sum + r.loss, 0);

  return (
    <div className="space-y-6">
      {/* Event Logistics Header */}
      <section className="border-2 border-slate-900 rounded-lg p-4 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs pdf-avoid-break">
        <div className="col-span-2">
          <span className="text-[10px] uppercase tracking-wide text-slate-500 block">
            Evento / Destino
          </span>
          <p className="font-bold text-slate-950 text-sm mt-0.5">{event.title}</p>
          <p className="text-slate-600 mt-0.5">
            {event.venue}
            {clientName ? ` · Contratante: ${clientName}` : ''}
          </p>
        </div>
        <div>
          <span className="text-[10px] uppercase tracking-wide text-slate-500 block">
            Data do Evento
          </span>
          <p className="font-mono tabular-nums font-bold text-slate-950 mt-0.5">
            {formatDateBR(event.date)}
          </p>
          <p className="font-mono text-slate-600 mt-0.5">{event.guests} convidados</p>
        </div>
        <div>
          <span className="text-[10px] uppercase tracking-wide text-slate-500 block">
            Volume Total Alocado
          </span>
          <p className="font-mono tabular-nums font-bold text-slate-950 mt-0.5">
            {totalPieces} peças
          </p>
          <p className="text-slate-600 mt-0.5">{rows.length} tipos de itens</p>
        </div>
      </section>

      {/* Instructions */}
      <p className="text-[11px] text-slate-600 leading-relaxed pdf-avoid-break">
        <strong>Instrução de Conferência:</strong> Confira fisicamente todas as peças no carregamento
        (saída da base) e no recolhimento pós-evento. Preencha manualmente as colunas{' '}
        <em>Qtd. Enviada</em>, <em>Qtd. Devolvida</em> e <em>Quebras/Faltas</em>. Peças quebradas ou
        extraviadas serão valoradas pelo custo unitário de reposição abaixo.
      </p>

      {/* Packing List & Return Table */}
      <section>
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b-2 border-slate-900 text-[10px] uppercase tracking-wide text-slate-700">
              <th className="py-2 pr-2">Item do Acervo / SKU</th>
              <th className="py-2 px-1.5 text-center w-16">Alocado</th>
              <th className="py-2 px-1.5 text-center w-20">Qtd. Enviada</th>
              <th className="py-2 px-1.5 text-center w-22">Qtd. Devolvida</th>
              <th className="py-2 px-1.5 text-center w-22">Quebras / Faltas</th>
              <th className="py-2 pl-2 text-right w-22">Reposição Un.</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-300">
            {rows.map(({ allocation, asset, broken }) => {
              const hasReturn = typeof allocation.returnedAt === 'string';
              return (
                <tr key={allocation.id}>
                  <td className="py-2.5 pr-2">
                    <p className="font-semibold text-slate-950">{asset.name}</p>
                    <p className="text-[10px] font-mono text-slate-500">
                      SKU {asset.sku} · {asset.category}
                    </p>
                    {allocation.returnNotes && (
                      <p className="text-[10px] italic text-slate-600 mt-0.5">
                        Obs.: {allocation.returnNotes}
                      </p>
                    )}
                  </td>
                  <td className="py-2.5 px-1.5 text-center font-mono tabular-nums font-bold text-slate-950">
                    {allocation.quantity}
                  </td>
                  <td className="py-2.5 px-1.5 text-center">
                    <div className="h-7 border border-slate-400 rounded-xs flex items-center justify-center font-mono text-[11px] text-slate-700">
                      &nbsp;
                    </div>
                  </td>
                  <td className="py-2.5 px-1.5 text-center">
                    <div className="h-7 border border-slate-400 rounded-xs flex items-center justify-center font-mono text-[11px] text-slate-900">
                      {hasReturn ? (allocation.returnedQuantity ?? allocation.quantity) : ''}
                    </div>
                  </td>
                  <td className="py-2.5 px-1.5 text-center">
                    <div className="h-7 border border-slate-400 rounded-xs flex items-center justify-center font-mono text-[11px] font-bold text-slate-950">
                      {hasReturn && broken > 0 ? broken : ''}
                    </div>
                  </td>
                  <td className="py-2.5 pl-2 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                    {formatCurrencyBRL(asset.replacementCost)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      {/* Notes & Breakage Summary */}
      <section className="border border-slate-300 rounded-lg p-4 space-y-2 text-xs pdf-avoid-break">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-bold text-slate-900">
            Termo de Ocorrências / Quebras &amp; Faltas Apuradas
          </p>
          {totalBreakageLoss > 0 && (
            <span className="font-mono tabular-nums font-bold text-slate-950">
              Prejuízo registrado no sistema: {formatCurrencyBRL(totalBreakageLoss)}
            </span>
          )}
        </div>
        <div className="space-y-4 pt-2">
          <div className="border-b border-dotted border-slate-400 h-5" />
          <div className="border-b border-dotted border-slate-400 h-5" />
        </div>
      </section>

      {/* Signatures */}
      <section className="pt-6 grid grid-cols-1 sm:grid-cols-2 gap-8 text-xs pdf-avoid-break">
        <div className="text-center pt-6">
          <div className="border-t border-slate-900 pt-2">
            <p className="font-bold text-slate-950">Responsável pelo Transporte / Expedição</p>
            <p className="text-[10px] text-slate-500">
              Nome Legível &amp; Assinatura · Saída: ____/____ ____:____
            </p>
          </div>
        </div>
        <div className="text-center pt-6">
          <div className="border-t border-slate-900 pt-2">
            <p className="font-bold text-slate-950">Responsável pelo Salão / Conferência de Retorno</p>
            <p className="text-[10px] text-slate-500">
              Nome Legível &amp; Assinatura · Retorno: ____/____ ____:____
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
