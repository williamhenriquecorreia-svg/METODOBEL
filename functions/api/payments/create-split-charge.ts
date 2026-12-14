import { bootstrapDatabase } from '../_lib/bootstrap';
import { generateSecureToken, requireAuth } from '../_lib/crypto';
import {
  errorJsonResponse,
  jsonResponse,
  optionsResponse,
  requireDatabase,
  safeHandler,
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
 * Enforces strict multi-tenant isolation: `tenant_id` is extracted EXCLUSIVELY from the
 * verified JWT payload (`auth.claims.tenant_id`), never from request body or query params.
 */
export const onRequestPost: PagesFunction<Env> = safeHandler(async ({ request, env }) => {
  const dbCheck = requireDatabase(env, request);
  if (!dbCheck.ok) return dbCheck.response;

  await bootstrapDatabase(dbCheck.db, env);

  const auth = await requireAuth(request, env);
  if (!auth.ok) {
    return errorJsonResponse(auth.error, auth.code, auth.status, request, env);
  }

  // Authoritative tenant_id comes strictly from verified JWT claims
  const authoritativeTenantId = auth.claims.tenant_id;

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
    return errorJsonResponse('Corpo JSON inválido.', 'INVALID_JSON', 400, request, env);
  }

  const companyId = typeof body.companyId === 'string' ? body.companyId.trim() : '';
  const clientId = typeof body.clientId === 'string' ? body.clientId.trim() : '';
  const eventId =
    typeof body.eventId === 'string' && body.eventId.trim() ? body.eventId.trim() : null;
  const buffetWalletId =
    typeof body.buffetSubaccountWalletId === 'string' ? body.buffetSubaccountWalletId.trim() : '';
  const customerName = typeof body.customerName === 'string' ? body.customerName.trim() : '';
  const description =
    typeof body.description === 'string' ? body.description.trim().slice(0, 200) : '';
  const method = body.method as BillingMethod;
  const grossAmount =
    typeof body.grossAmount === 'number' ? body.grossAmount : Number(body.grossAmount);
  const dueDate = typeof body.dueDate === 'string' ? body.dueDate.trim() : '';

  if (!companyId) {
    return errorJsonResponse('companyId obrigatório.', 'MISSING_COMPANY_ID', 400, request, env);
  }
  if (customerName.length < 2) {
    return errorJsonResponse('Nome do pagador inválido.', 'INVALID_CUSTOMER_NAME', 400, request, env);
  }
  if (!['PIX', 'BOLETO', 'CARTAO'].includes(method)) {
    return errorJsonResponse(
      'Método de pagamento inválido (use PIX, BOLETO ou CARTAO).',
      'INVALID_PAYMENT_METHOD',
      400,
      request,
      env
    );
  }
  if (!Number.isFinite(grossAmount) || grossAmount <= 0 || grossAmount > 10_000_000) {
    return errorJsonResponse(
      'Valor bruto fora dos limites permitidos.',
      'INVALID_GROSS_AMOUNT',
      400,
      request,
      env
    );
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) {
    return errorJsonResponse(
      'Data de vencimento deve estar no formato YYYY-MM-DD.',
      'INVALID_DUE_DATE',
      400,
      request,
      env
    );
  }

  // Strict tenant isolation: company MUST belong to the authenticated JWT's tenant_id and not be deleted
  const ownedCompany = await dbCheck.db
    .prepare(
      `SELECT id, tenant_id FROM companies WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL LIMIT 1`
    )
    .bind(companyId, authoritativeTenantId)
    .first<{ id: string; tenant_id: string }>();

  if (!ownedCompany) {
    return errorJsonResponse(
      'Operação não encontrada neste tenant ou sem permissão para emitir cobranças.',
      'FORBIDDEN_COMPANY',
      403,
      request,
      env
    );
  }

  // If clientId is provided, verify it also belongs to the same tenant
  if (clientId) {
    const ownedClient = await dbCheck.db
      .prepare(`SELECT id FROM clients WHERE id = ? AND tenant_id = ? LIMIT 1`)
      .bind(clientId, authoritativeTenantId)
      .first<{ id: string }>();
    if (!ownedClient) {
      return errorJsonResponse(
        'Cliente não encontrado neste tenant.',
        'FORBIDDEN_CLIENT',
        403,
        request,
        env
      );
    }
  }

  const providerRaw = (env.PAYMENT_GATEWAY_PROVIDER || 'asaas').toLowerCase();
  const provider = (
    providerRaw in GATEWAY_ALLOWLIST ? providerRaw : 'asaas'
  ) as SupportedGatewayProvider;

  const gatewayApiKey =
    typeof env.PAYMENT_GATEWAY_KEY === 'string' ? env.PAYMENT_GATEWAY_KEY.trim() : '';
  const platformWalletId =
    typeof env.PLATFORM_SPLIT_WALLET_ID === 'string' ? env.PLATFORM_SPLIT_WALLET_ID.trim() : '';

  if (!gatewayApiKey || !platformWalletId) {
    return errorJsonResponse(
      'Gateway BuffeTech Pay não configurado. Defina PAYMENT_GATEWAY_KEY e PLATFORM_SPLIT_WALLET_ID nas variáveis secretas do Cloudflare Pages.',
      'MISSING_PAYMENT_GATEWAY_CONFIG',
      500,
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
    externalReference: `buffetech:${authoritativeTenantId}:${companyId}`,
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
    return errorJsonResponse(
      'Falha ao emitir cobrança no gateway de pagamentos.',
      'GATEWAY_UPSTREAM_ERROR',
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

  const chargeId = generateSecureToken('chg', 8);
  if (clientId) {
    await dbCheck.db
      .prepare(
        `INSERT INTO charges (
           id, tenant_id, owner_id, company_id, event_id, client_id, description,
           amount_gross, split_fee, amount_net, method, due_date, status,
           gateway_charge_id, payment_link, pix_copy_paste, boleto_barcode
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDENTE', ?, ?, ?, ?)`
      )
      .bind(
        chargeId,
        authoritativeTenantId,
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
      ok: true,
      id: chargeId,
      tenantId: authoritativeTenantId,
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
});
