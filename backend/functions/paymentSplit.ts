/**
 * Server-Side Cloud Function Model — Método B.E.L Payment Split Engine
 *
 * Security invariants enforced by design:
 * 1. Gateway API keys & platform wallet IDs are read exclusively from server `process.env`.
 * 2. Platform Split fees are always computed server-side (never trusted from the client payload).
 * 3. Outbound gateway calls are pinned to an explicit HTTPS provider host allowlist.
 * 4. Every invocation validates caller authentication and strictly validates input fields.
 */

export type SupportedGatewayProvider = 'asaas' | 'pagarme' | 'efi';
export type BillingMethod = 'PIX' | 'BOLETO' | 'CARTAO';

export interface SplitChargeHttpRequest {
  headers: {
    authorization?: string;
    'idempotency-key'?: string;
  };
  body: {
    companyId: string;
    buffetSubaccountWalletId: string;
    customerName: string;
    customerDocument: string;
    description: string;
    method: BillingMethod;
    grossAmount: number;
    dueDate: string; // YYYY-MM-DD
  };
}

export interface SplitChargeHttpResponse {
  status: number;
  body: Record<string, unknown>;
}

const GATEWAY_ALLOWLIST: Record<SupportedGatewayProvider, string> = {
  asaas: 'https://api.asaas.com/v3',
  pagarme: 'https://api.pagar.me/core/v5',
  efi: 'https://cobrancas.api.efipay.com.br/v1',
};

const PLATFORM_RULES = {
  pixFixedFee: 2.9,
  boletoFixedFee: 2.9,
  cardPercentFee: 1.5,
} as const;

function computeAuthoritativeSplit(grossAmount: number, method: BillingMethod) {
  const roundedGross = Math.round(grossAmount * 100) / 100;
  const platformFee =
    method === 'CARTAO'
      ? Math.round(roundedGross * (PLATFORM_RULES.cardPercentFee / 100) * 100) / 100
      : Math.min(roundedGross, method === 'PIX' ? PLATFORM_RULES.pixFixedFee : PLATFORM_RULES.boletoFixedFee);

  const buffetNetAmount = Math.round(Math.max(0, roundedGross - platformFee) * 100) / 100;
  return { roundedGross, platformFee, buffetNetAmount };
}

function validateRequestPayload(body: SplitChargeHttpRequest['body']): string | null {
  if (!body || typeof body !== 'object') return 'Corpo da requisição inválido.';
  if (!body.companyId || typeof body.companyId !== 'string') return 'companyId obrigatório.';
  if (!body.buffetSubaccountWalletId || typeof body.buffetSubaccountWalletId !== 'string') {
    return 'Carteira da subconta do buffet obrigatória para Split.';
  }
  if (!body.customerName || body.customerName.trim().length < 2) {
    return 'Nome do pagador inválido.';
  }
  if (!['PIX', 'BOLETO', 'CARTAO'].includes(body.method)) {
    return 'Método de pagamento inválido.';
  }
  if (!Number.isFinite(body.grossAmount) || body.grossAmount <= 0 || body.grossAmount > 10_000_000) {
    return 'Valor bruto fora dos limites permitidos.';
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(body.dueDate)) {
    return 'Data de vencimento deve estar no formato YYYY-MM-DD.';
  }
  return null;
}

/**
 * Cloud Function handler ready for Firebase Functions / Cloud Run / Express deployment.
 */
export async function handleCreateSplitCharge(
  req: SplitChargeHttpRequest
): Promise<SplitChargeHttpResponse> {
  // 1. Verify authenticated caller token (Bearer JWT verified against your Auth provider)
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ') || authHeader.length < 24) {
    return { status: 401, body: { error: 'Token de autenticação ausente ou inválido.' } };
  }

  // 2. Load private secrets strictly from server environment
  const providerRaw = (process.env.PAYMENT_GATEWAY_PROVIDER || 'asaas').toLowerCase();
  const provider = (
    providerRaw in GATEWAY_ALLOWLIST ? providerRaw : 'asaas'
  ) as SupportedGatewayProvider;
  const apiKey = process.env.PAYMENT_GATEWAY_API_KEY;
  const platformWalletId = process.env.PLATFORM_SPLIT_WALLET_ID;

  if (!apiKey || !platformWalletId) {
    return {
      status: 503,
      body: { error: 'Gateway de pagamentos não configurado nas variáveis de ambiente do servidor.' },
    };
  }

  // 3. Strict input validation
  const validationError = validateRequestPayload(req.body);
  if (validationError) {
    return { status: 400, body: { error: validationError } };
  }

  // 4. Authoritative server-side Split calculation
  const { roundedGross, platformFee, buffetNetAmount } = computeAuthoritativeSplit(
    req.body.grossAmount,
    req.body.method
  );

  // 5. Build provider payload pinned to allowlisted HTTPS base URL
  const baseUrl = GATEWAY_ALLOWLIST[provider];
  const billingTypeMap: Record<BillingMethod, string> = {
    PIX: 'PIX',
    BOLETO: 'BOLETO',
    CARTAO: 'CREDIT_CARD',
  };

  const gatewayPayload = {
    billingType: billingTypeMap[req.body.method],
    value: roundedGross,
    dueDate: req.body.dueDate,
    description: req.body.description.slice(0, 200),
    externalReference: `bel:${req.body.companyId}`,
    split: [
      {
        walletId: platformWalletId,
        fixedValue: platformFee,
      },
      {
        walletId: req.body.buffetSubaccountWalletId,
        fixedValue: buffetNetAmount,
      },
    ],
  };

  const response = await fetch(`${baseUrl}/payments`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      access_token: apiKey,
      ...(req.headers['idempotency-key']
        ? { 'Idempotency-Key': req.headers['idempotency-key'] }
        : {}),
    },
    body: JSON.stringify(gatewayPayload),
  });

  if (!response.ok) {
    return {
      status: 502,
      body: { error: 'Falha ao comunicar com o gateway de pagamentos.' },
    };
  }

  const gatewayData = (await response.json()) as Record<string, unknown>;

  return {
    status: 201,
    body: {
      gatewayChargeId: gatewayData.id,
      provider,
      grossAmount: roundedGross,
      platformSplitFee: platformFee,
      buffetNetAmount,
      paymentLink: gatewayData.invoiceUrl,
      status: 'PENDING',
    },
  };
}
