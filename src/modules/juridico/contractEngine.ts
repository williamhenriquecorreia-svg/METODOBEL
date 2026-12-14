import type { Client, Company, EventItem } from '../../types';
import {
  formatCurrencyBRL,
  formatDateBR,
  getCompanyDisplayName,
  getCompanyDocument,
  onlyDigits,
} from '../../utils/formatters';
import type { FinancialCharge } from '../financeiro/types';
import type { AddendumCategory, ContractStatus, TemplateCategory } from './types';

export interface ContractVariableDefinition {
  token: string;
  label: string;
  example: string;
}

export const CONTRACT_VARIABLES: ContractVariableDefinition[] = [
  { token: '{{empresa_razao}}', label: 'Razão Social / Nome da Operação', example: 'Casa Imperial Eventos Ltda' },
  { token: '{{empresa_cnpj_cpf}}', label: 'CNPJ ou CPF da Operação', example: '11.222.333/0001-81' },
  { token: '{{cliente_nome}}', label: 'Nome do Cliente Contratante', example: 'Marina Vasconcelos & Lucas' },
  { token: '{{cliente_documento}}', label: 'CPF / CNPJ do Cliente', example: '529.982.247-25' },
  { token: '{{evento_nome}}', label: 'Nome do Evento', example: 'Casamento Marina & Lucas' },
  { token: '{{evento_data}}', label: 'Data do Evento', example: '14/12/2026' },
  { token: '{{evento_local}}', label: 'Local do Evento', example: 'Espaço Villa Jardins · São Paulo/SP' },
  { token: '{{evento_convidados}}', label: 'Nº de Convidados', example: '220 convidados' },
  { token: '{{valor_total}}', label: 'Valor Total do Contrato', example: 'R$ 48.600,00' },
  { token: '{{resumo_parcelas}}', label: 'Resumo de Parcelas (Financeiro)', example: '3 parcelas vinculadas' },
  { token: '{{data_atual}}', label: 'Data de Emissão', example: '07/12/2026' },
];

export const TEMPLATE_CATEGORY_LABELS: Record<TemplateCategory, string> = {
  BUFFET_EVENTOS: 'Buffet & Eventos',
  LOCACAO_ESPACO: 'Locação de Espaço',
  FREELANCER: 'Freelancer / Equipe',
  DISTRATO_REAGENDAMENTO: 'Distrato & Reagendamento',
  PERSONALIZADO: 'Personalizado',
};

export const ADDENDUM_CATEGORY_LABELS: Record<AddendumCategory, string> = {
  CONVIDADOS_EXTRAS: 'Aumento de nº de convidados',
  HORAS_EXTRAS: 'Horas extras de festa',
  ILHA_OPEN_BAR: 'Inclusão de ilha gastronômica / open bar',
  OUTRO: 'Outro acréscimo operacional',
};

export function getContractStatusMeta(status: ContractStatus): {
  label: string;
  tone: 'neutral' | 'warning' | 'success' | 'danger';
} {
  switch (status) {
    case 'RASCUNHO':
      return { label: 'Rascunho', tone: 'neutral' };
    case 'AGUARDANDO_ASSINATURA':
      return { label: 'Aguardando Assinatura', tone: 'warning' };
    case 'ASSINADO':
      return { label: 'Assinado', tone: 'success' };
    case 'CANCELADO':
      return { label: 'Cancelado', tone: 'danger' };
  }
}

export function formatPaymentSummary(
  eventCharges: FinancialCharge[],
  fallbackTotalValue: number
): string {
  const activeCharges = eventCharges
    .filter((c) => c.status !== 'CANCELADO')
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));

  if (activeCharges.length === 0) {
    return `Valor integral de ${formatCurrencyBRL(fallbackTotalValue)} com forma de pagamento e cronograma de parcelas a confirmar junto ao setor financeiro da CONTRATADA.`;
  }

  const totalScheduled = activeCharges.reduce((acc, item) => acc + item.grossAmount, 0);
  const methodLabel = (method: FinancialCharge['method']) =>
    method === 'PIX' ? 'Pix' : method === 'BOLETO' ? 'Boleto' : 'Cartão';
  const statusLabel = (status: FinancialCharge['status']) =>
    status === 'PAGO' ? 'Quitada' : status === 'VENCIDO' ? 'Vencida' : 'A vencer';

  const lines = activeCharges.map(
    (c, index) =>
      `${index + 1}) ${c.description}: ${formatCurrencyBRL(c.grossAmount)} — vencimento em ${formatDateBR(c.dueDate)} via ${methodLabel(c.method)} (${statusLabel(c.status)})`
  );

  return `Plano financeiro composto por ${activeCharges.length} ${
    activeCharges.length === 1 ? 'lançamento' : 'parcelas'
  } totalizando ${formatCurrencyBRL(totalScheduled)}:\n${lines.join(';\n')}.`;
}

export function resolveCompanyLegalName(company: Company): string {
  if (company.type === 'PJ') {
    return company.legalName?.trim() || company.tradeName?.trim() || getCompanyDisplayName(company);
  }
  return company.fullName?.trim() || company.commercialName?.trim() || getCompanyDisplayName(company);
}

export function buildContractVariablesMap(input: {
  company: Company;
  client: Client;
  event: EventItem;
  eventCharges: FinancialCharge[];
  currentDateIso: string;
  overrideTotalValue?: number;
}): Record<string, string> {
  const activeCharges = input.eventCharges.filter((c) => c.status !== 'CANCELADO');
  const chargesSum = activeCharges.reduce((acc, c) => acc + c.grossAmount, 0);
  const resolvedTotal =
    typeof input.overrideTotalValue === 'number' && input.overrideTotalValue > 0
      ? input.overrideTotalValue
      : chargesSum > 0
      ? chargesSum
      : input.event.estimatedValue;

  return {
    '{{empresa_razao}}': resolveCompanyLegalName(input.company),
    '{{empresa_cnpj_cpf}}': getCompanyDocument(input.company),
    '{{cliente_nome}}': input.client.name,
    '{{cliente_documento}}': input.client.document?.trim() || 'A informar no ato da assinatura',
    '{{evento_nome}}': input.event.title,
    '{{evento_data}}': formatDateBR(input.event.date),
    '{{evento_local}}': input.event.venue || input.company.cityState,
    '{{evento_convidados}}': `${input.event.guests} convidados`,
    '{{valor_total}}': formatCurrencyBRL(resolvedTotal),
    '{{resumo_parcelas}}': formatPaymentSummary(activeCharges, resolvedTotal),
    '{{data_atual}}': formatDateBR(input.currentDateIso),
  };
}

export function interpolateContractTemplate(
  templateBody: string,
  variables: Record<string, string>
): string {
  let result = templateBody;
  for (const [token, value] of Object.entries(variables)) {
    result = result.split(token).join(value);
  }
  return result;
}

export function buildAddendumBody(input: {
  addendumNumber: number;
  contractCode: string;
  contractTitle: string;
  companyLegalName: string;
  companyDocument: string;
  companyCityState: string;
  clientName: string;
  clientDocument: string;
  eventTitle: string;
  eventDate: string;
  eventVenue: string;
  category: AddendumCategory;
  description: string;
  additionalValue: number;
  currentDateIso: string;
}): string {
  const categoryLabel = ADDENDUM_CATEGORY_LABELS[input.category];
  return `TERMO ADITIVO Nº ${String(input.addendumNumber).padStart(2, '0')} AO CONTRATO ${input.contractCode}

Pelo presente instrumento particular de Termo Aditivo ao ${input.contractTitle} (Código ${input.contractCode}), as partes abaixo qualificadas:

CONTRATADA: ${input.companyLegalName}, inscrita sob o documento nº ${input.companyDocument}, com sede em ${input.companyCityState}.
CONTRATANTE: ${input.clientName}, portador(a) do documento nº ${input.clientDocument}.

Considerando o evento "${input.eventTitle}", agendado para ${formatDateBR(input.eventDate)} no local ${input.eventVenue}, resolvem de comum acordo aditar o contrato original mediante as cláusulas seguintes:

CLÁUSULA 1ª — DO OBJETO DO ADITIVO
Fica formalmente incluída a alteração contratual classificada como "${categoryLabel}", conforme detalhamento operacional abaixo:
${input.description.trim()}

CLÁUSULA 2ª — DO ACRÉSCIMO FINANCEIRO
Em razão do escopo adicional descrito na Cláusula 1ª, o CONTRATANTE pagará à CONTRATADA o valor complementar de ${formatCurrencyBRL(input.additionalValue)}, cuja quitação observará as condições emitidas na cobrança vinculada ao evento, sob pena de não liberação dos itens extras na data da realização.

CLÁUSULA 3ª — DA RATIFICAÇÃO DAS DEMAIS CLÁUSULAS
Permanecem inalteradas, válidas e em pleno vigor todas as demais cláusulas, condições, multas e disposições previstas no instrumento contratual original (${input.contractCode}) que não conflitarem com o presente Termo Aditivo.

${input.companyCityState}, ${formatDateBR(input.currentDateIso)}.`;
}

/**
 * Computes a deterministic 64-char hex digest (synchronous fallback when Web Crypto
 * is unavailable, plus real SHA-256 via crypto.subtle whenever available).
 */
export function computeDeterministicHashHex(payload: string): string {
  // 8 independent 32-bit FNV-1a/avalanche lanes => 64 lowercase hex characters
  const seeds = [
    0x811c9dc5, 0x9e3779b9, 0x85ebca6b, 0xc2b2ae35,
    0x27d4eb2f, 0x165667b1, 0xd3a2646c, 0xfd7046c5,
  ];
  const hexParts = seeds.map((seed, laneIdx) => {
    let h = (seed ^ (laneIdx * 0x45d9f3b)) >>> 0;
    for (let i = 0; i < payload.length; i++) {
      h ^= payload.charCodeAt(i) + ((i + laneIdx) & 0xff);
      h = Math.imul(h, 0x01000193) >>> 0;
      h = ((h << 13) | (h >>> 19)) >>> 0;
    }
    h ^= h >>> 16;
    h = Math.imul(h, 0x85ebca6b) >>> 0;
    h ^= h >>> 13;
    return h.toString(16).padStart(8, '0');
  });
  return hexParts.join('');
}

export async function generateSha256Hex(payload: string): Promise<string> {
  try {
    const subtle = globalThis.crypto?.subtle;
    if (subtle && typeof TextEncoder !== 'undefined') {
      const encoded = new TextEncoder().encode(payload);
      const digest = await subtle.digest('SHA-256', encoded);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    // Fallback to deterministic 64-hex hash
  }
  return computeDeterministicHashHex(payload);
}

export function buildSignaturePublicUrl(token: string, origin?: string): string {
  const safeOrigin =
    origin ||
    (typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://app.buffetech.com.br');
  return `${safeOrigin.replace(/\/$/, '')}/assinar/${encodeURIComponent(token)}`;
}

export function buildWhatsAppSignatureUrl(input: {
  phone?: string;
  clientName: string;
  companyName: string;
  documentTitle: string;
  eventTitle: string;
  signatureUrl: string;
}): string {
  const digits = onlyDigits(input.phone || '');
  const normalizedPhone = digits
    ? digits.startsWith('55')
      ? digits
      : `55${digits}`
    : '';

  const message = [
    `Olá, ${input.clientName}!`,
    `Aqui é da equipe *${input.companyName}*.`,
    ``,
    `Seu documento *${input.documentTitle}* referente ao evento *${input.eventTitle}* está pronto para revisão e assinatura eletrônica com validade jurídica.`,
    ``,
    `Acesse o link seguro para assinar pelo celular ou computador:`,
    input.signatureUrl,
    ``,
    `Qualquer dúvida sobre alguma cláusula, estamos à disposição!`,
  ].join('\n');

  const base = normalizedPhone ? `https://wa.me/${normalizedPhone}` : 'https://wa.me/';
  return `${base}?text=${encodeURIComponent(message)}`;
}

export function formatTimestampBR(isoString: string): string {
  if (!isoString) return '—';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return isoString;
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(date);
}
