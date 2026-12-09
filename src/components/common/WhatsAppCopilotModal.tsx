import { useEffect, useMemo, useState } from 'react';
import { Check, Copy, MessageCircle, Sparkles } from 'lucide-react';
import { Modal } from '../ui';
import { formatCurrencyBRL, formatDateBR, onlyDigits } from '../../utils/formatters';

export type CopilotTone = 'CORDIAL' | 'DIRETO' | 'FIRME';

export type CopilotContext =
  | {
      kind: 'COBRANCA';
      companyName: string;
      clientName: string;
      clientWhatsapp?: string;
      description: string;
      amount: number;
      dueDateIso: string;
      status: 'PENDENTE' | 'VENCIDO' | 'PAGO' | 'CANCELADO';
      paymentLink?: string;
      pixCopyPaste?: string;
    }
  | {
      kind: 'CRM_LEAD';
      companyName: string;
      clientName: string;
      clientWhatsapp?: string;
      eventType: string;
      desiredDateIso: string;
      guests: number;
      estimatedValue: number;
      stageLabel: string;
      proposalUrl?: string;
    };

interface WhatsAppCopilotModalProps {
  open: boolean;
  context: CopilotContext | null;
  onClose: () => void;
}

const TONE_OPTIONS: { id: CopilotTone; label: string; hint: string }[] = [
  { id: 'CORDIAL', label: 'Cordial / Elegante', hint: 'Acolhedor e consultivo' },
  { id: 'DIRETO', label: 'Direto / Profissional', hint: 'Objetivo e prático' },
  { id: 'FIRME', label: 'Firme / Cobrança Formal', hint: 'Formal com prazo claro' },
];

export function generateCopilotMessage(context: CopilotContext, tone: CopilotTone): string {
  const firstName = context.clientName.trim().split(' ')[0] || context.clientName;

  if (context.kind === 'COBRANCA') {
    const amountStr = formatCurrencyBRL(context.amount);
    const dueStr = formatDateBR(context.dueDateIso);
    const isOverdue = context.status === 'VENCIDO';
    const payDetail = context.pixCopyPaste
      ? `\n\nPix Copia e Cola:\n${context.pixCopyPaste}`
      : context.paymentLink
        ? `\n\nLink para pagamento:\n${context.paymentLink}`
        : '';

    if (tone === 'CORDIAL') {
      return isOverdue
        ? `Olá, ${firstName}! Tudo bem por aí?\n\nAqui é da equipe ${context.companyName}. Passando com carinho para lembrar da parcela "${context.description}" no valor de ${amountStr}, que venceu em ${dueStr}.\n\nSe já tiver realizado o pagamento, por favor desconsidere. Caso precise de alguma facilidade, estou à disposição!${payDetail}`
        : `Olá, ${firstName}! Espero que esteja tudo ótimo nos preparativos do seu evento.\n\nAqui é da equipe ${context.companyName}. Segue com antecedência os dados da parcela "${context.description}" (${amountStr}), com vencimento em ${dueStr}, para sua comodidade.${payDetail}\n\nQualquer dúvida, conte conosco!`;
    }

    if (tone === 'DIRETO') {
      return isOverdue
        ? `Olá, ${firstName}. Mensagem do financeiro da ${context.companyName}.\n\nIdentificamos em aberto a parcela "${context.description}" no valor de ${amountStr} (vencimento ${dueStr}).\n\nSegue abaixo o código para regularização hoje:${payDetail}\n\nPor favor, envie o comprovante assim que concluir.`
        : `Olá, ${firstName}. Financeiro ${context.companyName}.\n\nLembrete da parcela "${context.description}" no valor de ${amountStr}, com vencimento em ${dueStr}.${payDetail}\n\nObrigado!`;
    }

    return isOverdue
      ? `Prezado(a) ${context.clientName},\n\nConforme previsto em contrato com a ${context.companyName}, registramos pendência referente à parcela "${context.description}", no valor de ${amountStr}, vencida em ${dueStr}.\n\nSolicitamos a regularização em até 24 horas para manter o cronograma operacional do evento ativo sem incidência adicional de encargos.${payDetail}\n\nAtenciosamente,\nDepartamento Financeiro · ${context.companyName}`
      : `Prezado(a) ${context.clientName},\n\nEncaminhamos notificação formal de vencimento da parcela "${context.description}", no valor de ${amountStr}, prevista para ${dueStr}, conforme instrumento contratual firmado com a ${context.companyName}.${payDetail}\n\nAtenciosamente,\nDepartamento Financeiro · ${context.companyName}`;
  }

  // CRM_LEAD context
  const dateStr = formatDateBR(context.desiredDateIso);
  const valStr = formatCurrencyBRL(context.estimatedValue);
  const linkLine = context.proposalUrl ? `\n\nLink da proposta: ${context.proposalUrl}` : '';

  if (tone === 'CORDIAL') {
    return `Olá, ${firstName}! Tudo bem?\n\nAqui é da ${context.companyName}. Passando para saber o que achou da nossa conversa sobre o seu ${context.eventType.toLowerCase()} previsto para ${dateStr} (${context.guests} convidados).\n\nFicou alguma dúvida sobre o cardápio ou formato de serviço? Vai ser uma alegria cuidar desse dia especial com você!${linkLine}`;
  }

  if (tone === 'DIRETO') {
    return `Olá, ${firstName}! Equipe ${context.companyName}.\n\nEstou passando para alinhar os próximos passos do seu ${context.eventType.toLowerCase()} em ${dateStr} (${context.guests} convidados · estimativa ${valStr}).\n\nPodemos avançar com a reserva da data ou ajustar algum item da proposta?${linkLine}`;
  }

  return `Olá, ${context.clientName}. Tudo bem?\n\nAqui é o atendimento comercial da ${context.companyName}. Informamos que nossa agenda para ${dateStr} está com alta procura e mantemos a pré-reserva do seu ${context.eventType.toLowerCase()} (${context.guests} convidados) por tempo limitado.\n\nCaso deseje garantir esta data com as condições atuais, peço a gentileza de confirmar até amanhã.${linkLine}`;
}

export function WhatsAppCopilotModal({ open, context, onClose }: WhatsAppCopilotModalProps) {
  const [tone, setTone] = useState<CopilotTone>('CORDIAL');
  const [message, setMessage] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!context || !open) return;
    const defaultTone: CopilotTone =
      context.kind === 'COBRANCA' && context.status === 'VENCIDO' ? 'DIRETO' : 'CORDIAL';
    setTone(defaultTone);
    setMessage(generateCopilotMessage(context, defaultTone));
    setCopied(false);
  }, [context, open]);

  const handleSelectTone = (nextTone: CopilotTone) => {
    setTone(nextTone);
    if (context) {
      setMessage(generateCopilotMessage(context, nextTone));
    }
  };

  const whatsappHref = useMemo(() => {
    if (!context) return '#';
    const raw = onlyDigits(context.clientWhatsapp || '');
    const phone = raw.length >= 10 ? (raw.startsWith('55') ? raw : `55${raw}`) : '';
    const encoded = encodeURIComponent(message.trim());
    return phone ? `https://wa.me/${phone}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
  }, [context, message]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(message);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  if (!context) return null;

  return (
    <Modal
      open={open}
      title="Copiloto de Mensagens WhatsApp"
      description={
        context.kind === 'COBRANCA'
          ? `Cobrança para ${context.clientName} · ${formatCurrencyBRL(context.amount)}`
          : `Atendimento CRM para ${context.clientName} · ${context.stageLabel}`
      }
      onClose={onClose}
      maxWidthClass="max-w-xl"
    >
      <div className="space-y-4">
        {/* Tone Selector */}
        <div>
          <p className="text-xs font-medium text-slate-600 mb-2 flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-amber-600" aria-hidden="true" />
            Escolha o tom da abordagem
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {TONE_OPTIONS.map((opt) => {
              const selected = tone === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleSelectTone(opt.id)}
                  className={`min-h-[48px] px-3 py-2.5 rounded-xl border text-left transition-colors ${
                    selected
                      ? 'bg-zinc-950 border-zinc-950 text-white'
                      : 'bg-white border-slate-200 hover:border-slate-300 text-slate-800'
                  }`}
                >
                  <span className="block text-xs font-semibold">{opt.label}</span>
                  <span
                    className={`block text-[11px] mt-0.5 ${
                      selected ? 'text-zinc-300' : 'text-slate-500'
                    }`}
                  >
                    {opt.hint}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Editable Message */}
        <div>
          <label
            htmlFor="whatsapp-copilot-textarea"
            className="block text-xs font-medium text-slate-700 mb-1.5"
          >
            Mensagem pronta (edite livremente antes de enviar)
          </label>
          <textarea
            id="whatsapp-copilot-textarea"
            rows={7}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            className="w-full p-3.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 leading-relaxed focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-600"
          />
        </div>

        {/* Actions */}
        <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
          <button
            type="button"
            onClick={handleCopy}
            className="min-h-[44px] px-4 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors"
          >
            {copied ? (
              <>
                <Check className="w-4 h-4 text-emerald-600" aria-hidden="true" />
                Texto Copiado
              </>
            ) : (
              <>
                <Copy className="w-4 h-4 text-slate-500" aria-hidden="true" />
                Copiar Mensagem
              </>
            )}
          </button>

          <a
            href={whatsappHref}
            target="_blank"
            rel="noopener noreferrer"
            onClick={onClose}
            className="min-h-[44px] px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
          >
            <MessageCircle className="w-4 h-4" aria-hidden="true" />
            Abrir no WhatsApp
          </a>
        </div>
      </div>
    </Modal>
  );
}
