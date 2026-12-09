import { generateSecureToken, requireAuth } from '../_lib/crypto';
import {
  jsonResponse,
  optionsResponse,
  type Env,
  type PagesFunction,
} from '../_lib/types';

type SupportedGatewayProvider = 'asaas' | 'pagarme' | 'efi';
type BillingMethod = 'PIX' | 'BOLETO' | 'CARTAO';

const GATEWAY_ALLOWLIST: Record<SupportedGatewayProvider, string> = {
  asaas: 'https://api.asaas.com/v3',
  pagarme: 'https://api.pagar.me/core/v5',
  efi: 'https://cobrancas.api.efipay.com.br/v1',
};

const PLATFORM_SPLIT_RULES = {
  pixFixedFee: 2.9,
  boletoFixedFee: 2.9,
  cardPercentFee: 1.5,
} as const;

function computeAuthoritativeSplit(grossAmount: number, method: BillingMethod) {
  const roundedGross = Math.round(grossAmount * 100) / 100;
  const platformFee =
    method === 'CARTAO'
      ? Math.round(roundedGross * (PLATFORM_SPLIT_RULES.cardPercentFee / 100) * 100) / 100
      : Math.min(
          roundedGross,
          method === 'PIX' ? PLATFORM_SPLIT_RULES.pixFixedFee : PLATFORM_SPLIT_RULES.boletoFixedFee
        );
  const buffetNetAmount = Math.round(Math.max(0, roundedGross - platformFee) * 100) / 100;
  return { roundedGross, platformFee, buffetNetAmount };
}

export const onRequestOptions: PagesFunction<Env> = async ({ request, env }) =>
  optionsResponse(request, env);

/**
 * POST /api/payments/create-split-charge
 * Authenticated server-side BuffeTech Pay proxy.
 * - Verifies Bearer JWT and company ownership in D1.
 * - Computes BuffeTech Pay split fees strictly on the server.
 * - Reads `env.PAYMENT_GATEWAY_KEY` & `env.PLATFORM_SPLIT_WALLET_ID` strictly on the server.
 * - Calls allowlisted HTTPS provider (Asaas / Pagar.me / Efí) and persists the charge in D1.
 */
export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await requireAuth(request, env);
  if (!auth.ok) {
    return jsonResponse({ error: auth.error }, auth.status, request, env);
  }

  let body: {
    companyId?: unknown;
    clientId?: unknown;
    eventId?: unknown;
    buffetSubaccountWalletId?: unknown;
    customerName?: unknown;
    description?: unknown;
    method?: unknown;
    grossAmount?: unknown;
    dueDate?: unknown;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return jsonResponse({ error: 'Corpo JSON inválido.' }, 400, request, env);
  }

  const companyId = typeof body.companyId === 'string' ? body.companyId.trim() : '';
  const clientId = typeof body.clientId === 'string' ? body.clientId.trim() : '';
  const eventId = typeof body.eventId === 'string' && body.eventId.trim() ? body.eventId.trim() : null;
  const buffetWalletId =
    typeof body.buffetSubaccountWalletId === 'string' ? body.buffetSubaccountWalletId.trim() : '';
  const customerName = typeof body.customerName === 'string' ? body.customerName.trim() : '';
  const description = typeof body.description === 'string' ? body.description.trim().slice(0, 200) : '';
  const method = body.method as BillingMethod;
  const grossAmount = typeof body.grossAmount === 'number' ? body.grossAmount : Number(body.grossAmount);
  const dueDate = typeof body.dueDate === 'string' ? body.dueDate.trim() : '';

  if (!companyId) {
    return jsonResponse({ error: 'companyId obrigatório.' }, 400, request, env);
  }
  if (customerName.length < 2) {
    return jsonResponse({ error: 'Nome do pagador inválido.' }, 400, request, env);
  }
  if (!['PIX', 'BOLETO', 'CARTAO'].includes(method)) {
    return jsonResponse({ error: 'Método de pagamento inválido (use PIX, BOLETO ou CARTAO).' }, 400, request, env);
  }
  if (!Number.isFinite(grossAmount) || grossAmount <= 0 || grossAmount > 10_000_000) {
    return jsonResponse({ error: 'Valor bruto fora dos limites permitidos.' }, 400, request, env);
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) {
    return jsonResponse({ error: 'Data de vencimento deve estar no formato YYYY-MM-DD.' }, 400, request, env);
  }

  // Enforce tenant ownership in D1 before touching external gateway
  const ownedCompany = await env.DB.prepare(
    `SELECT id FROM companies WHERE id = ? AND owner_id = ? LIMIT 1`
  )
    .bind(companyId, auth.claims.sub)
    .first<{ id: string }>();

  if (!ownedCompany && auth.claims.role !== 'MENTOR_ADMIN') {
    return jsonResponse(
      { error: 'Empresa não encontrada ou sem permissão para emitir cobranças.' },
      403,
      request,
      env
    );
  }

  const providerRaw = (env.PAYMENT_GATEWAY_PROVIDER || 'asaas').toLowerCase();
  const provider = (
    providerRaw in GATEWAY_ALLOWLIST ? providerRaw : 'asaas'
  ) as SupportedGatewayProvider;

  const gatewayApiKey = env.PAYMENT_GATEWAY_KEY;
  const platformWalletId = env.PLATFORM_SPLIT_WALLET_ID;

  if (!gatewayApiKey || !platformWalletId) {
    return jsonResponse(
      {
        error:
          'Gateway BuffeTech Pay não configurado. Defina PAYMENT_GATEWAY_KEY e PLATFORM_SPLIT_WALLET_ID via wrangler secret put.',
      },
      503,
      request,
      env
    );
  }

  const { roundedGross, platformFee, buffetNetAmount } = computeAuthoritativeSplit(
    grossAmount,
    method
  );

  const baseUrl = GATEWAY_ALLOWLIST[provider];
  const billingTypeMap: Record<BillingMethod, string> = {
    PIX: 'PIX',
    BOLETO: 'BOLETO',
    CARTAO: 'CREDIT_CARD',
  };

  const splitRecipients: Array<{ walletId: string; fixedValue: number }> = [
    { walletId: platformWalletId, fixedValue: platformFee },
  ];
  if (buffetWalletId) {
    splitRecipients.push({ walletId: buffetWalletId, fixedValue: buffetNetAmount });
  }

  const gatewayPayload = {
    billingType: billingTypeMap[method],
    value: roundedGross,
    dueDate,
    description: description || `Cobrança BuffeTech Pay · ${customerName}`,
    externalReference: `buffetech:${companyId}`,
    split: splitRecipients,
  };

  const idempotencyKey = request.headers.get('Idempotency-Key');
  const upstreamResponse = await fetch(`${baseUrl}/payments`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      access_token: gatewayApiKey,
      ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
    },
    body: JSON.stringify(gatewayPayload),
  });

  if (!upstreamResponse.ok) {
    return jsonResponse(
      { error: 'Falha ao emitir cobrança no gateway de pagamentos.' },
      502,
      request,
      env
    );
  }

  const gatewayData = (await upstreamResponse.json()) as Record<string, unknown>;
  const gatewayChargeId =
    typeof gatewayData.id === 'string' ? gatewayData.id : generateSecureToken('bt_chg', 6);
  const paymentLink =
    typeof gatewayData.invoiceUrl === 'string'
      ? gatewayData.invoiceUrl
      : `https://faturas.buffetech.com.br/c/${gatewayChargeId}`;
  const pixCopyPaste =
    typeof gatewayData.pixQrCodePayload === 'string' ? gatewayData.pixQrCodePayload : undefined;
  const boletoBarcode =
    typeof gatewayData.identificationField === 'string'
      ? gatewayData.identificationField
      : undefined;

  // Persist authoritative charge record in D1 if clientId is provided
  const chargeId = generateSecureToken('chg', 8);
  if (clientId) {
    await env.DB.prepare(
      `INSERT INTO charges (
         id, owner_id, company_id, event_id, client_id, description,
         amount_gross, split_fee, amount_net, method, due_date, status,
         gateway_charge_id, payment_link, pix_copy_paste, boleto_barcode
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDENTE', ?, ?, ?, ?)`
    )
      .bind(
        chargeId,
        auth.claims.sub,
        companyId,
        eventId,
        clientId,
        description || `Cobrança · ${customerName}`,
        roundedGross,
        platformFee,
        buffetNetAmount,
        method,
        dueDate,
        gatewayChargeId,
        paymentLink,
        pixCopyPaste ?? null,
        boletoBarcode ?? null
      )
      .run();
  }

  return jsonResponse(
    {
      id: chargeId,
      gatewayChargeId,
      provider: provider.toUpperCase(),
      status: 'PENDING',
      grossAmount: roundedGross,
      platformSplitFee: platformFee,
      buffetNetAmount,
      paymentLink,
      pixCopyPaste,
      boletoBarcode,
    },
    201,
    request,
    env
  );
};
