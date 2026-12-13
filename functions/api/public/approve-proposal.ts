import { bootstrapDatabase } from '../_lib/bootstrap';
import { generateSecureToken } from '../_lib/crypto';
import {
  errorJsonResponse,
  jsonResponse,
  optionsResponse,
  parseActiveModulesToAddonMap,
  requireDatabase,
  safeHandler,
  type Env,
  type PagesFunction,
} from '../_lib/types';

interface ProposalFullRow {
  id: string;
  tenant_id: string;
  owner_id: string;
  company_id: string;
  code: string | null;
  lead_name: string;
  client_whatsapp: string | null;
  client_email: string | null;
  event_type: string;
  event_date: string;
  event_venue: string | null;
  guests_count: number;
  payment_terms_json: string;
  total_amount: number;
  status: string;
  public_token: string;
  approved_event_id: string | null;
  active_modules_json: string;
}

export const onRequestOptions: PagesFunction<Env> = async ({ request, env }) =>
  optionsResponse(request, env, true);

/**
 * POST /api/public/approve-proposal
 * Public endpoint validated strictly by `public_token`.
 * Propagates `proposal.tenant_id` across all created records (clients, events, charges, contracts).
 */
export const onRequestPost: PagesFunction<Env> = safeHandler(async ({ request, env }) => {
  const dbCheck = requireDatabase(env, request, true);
  if (!dbCheck.ok) return dbCheck.response;

  await bootstrapDatabase(dbCheck.db, env);

  let body: {
    token?: unknown;
    clientName?: unknown;
    clientCpfOrCnpj?: unknown;
    clientWhatsapp?: unknown;
    clientEmail?: unknown;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return errorJsonResponse('Payload JSON inválido.', 'INVALID_JSON', 400, request, env, true);
  }

  const token = typeof body.token === 'string' ? body.token.trim() : '';
  if (token.length < 6 || token.length > 128 || !/^[A-Za-z0-9._-]+$/.test(token)) {
    return errorJsonResponse('Token de proposta inválido.', 'INVALID_TOKEN', 400, request, env, true);
  }

  const proposal = await dbCheck.db
    .prepare(
      `SELECT p.*, u.active_modules_json
       FROM proposals p
       JOIN users u ON u.id = p.owner_id
       JOIN companies c ON c.id = p.company_id
       WHERE p.public_token = ? AND c.deleted_at IS NULL LIMIT 1`
    )
    .bind(token)
    .first<ProposalFullRow>();

  if (!proposal) {
    return errorJsonResponse(
      'Proposta comercial não encontrada.',
      'PROPOSAL_NOT_FOUND',
      404,
      request,
      env,
      true
    );
  }

  if (proposal.status === 'APROVADA') {
    const existingEvent = proposal.approved_event_id
      ? await dbCheck.db
          .prepare('SELECT id, portal_token FROM events WHERE id = ? AND tenant_id = ? LIMIT 1')
          .bind(proposal.approved_event_id, proposal.tenant_id)
          .first<{ id: string; portal_token: string | null }>()
      : null;

    return jsonResponse(
      {
        ok: true,
        approved: true,
        alreadyApproved: true,
        proposalId: proposal.id,
        eventId: existingEvent?.id || proposal.approved_event_id,
        portalToken: existingEvent?.portal_token || undefined,
      },
      200,
      request,
      env,
      true
    );
  }

  if (proposal.status === 'EXPIRADA') {
    return errorJsonResponse(
      'Esta proposta expirou e não pode mais ser aprovada.',
      'PROPOSAL_EXPIRED',
      409,
      request,
      env,
      true
    );
  }

  const finalName =
    typeof body.clientName === 'string' && body.clientName.trim().length >= 2
      ? body.clientName.trim().slice(0, 120)
      : proposal.lead_name;
  const finalDocument =
    typeof body.clientCpfOrCnpj === 'string' ? body.clientCpfOrCnpj.trim().slice(0, 32) : '';
  const finalWhatsapp =
    typeof body.clientWhatsapp === 'string' && body.clientWhatsapp.trim().length >= 8
      ? body.clientWhatsapp.trim().slice(0, 32)
      : proposal.client_whatsapp || '';
  const finalEmail =
    typeof body.clientEmail === 'string' && body.clientEmail.trim()
      ? body.clientEmail.trim().slice(0, 254)
      : proposal.client_email || null;

  if (!finalDocument) {
    return errorJsonResponse(
      'Informe CPF ou CNPJ para formalizar a aprovação.',
      'MISSING_DOCUMENT',
      400,
      request,
      env,
      true
    );
  }

  const now = new Date().toISOString();
  const clientId = generateSecureToken('cli', 8);
  const eventId = generateSecureToken('ev', 8);
  const portalToken = generateSecureToken('portal', 10);
  const eventTitle = `${proposal.event_type} ${finalName}`;
  const tenantId = proposal.tenant_id;

  const activeModules = parseActiveModulesToAddonMap(proposal.active_modules_json, false);

  let depositPercent = 30;
  try {
    const terms = JSON.parse(proposal.payment_terms_json || '{}') as { depositPercent?: number };
    if (
      typeof terms.depositPercent === 'number' &&
      terms.depositPercent > 0 &&
      terms.depositPercent <= 100
    ) {
      depositPercent = terms.depositPercent;
    }
  } catch {
    depositPercent = 30;
  }

  const statements = [
    dbCheck.db
      .prepare(
        `INSERT INTO clients (
           id, tenant_id, owner_id, company_id, name, document, whatsapp, email, notes, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        clientId,
        tenantId,
        proposal.owner_id,
        proposal.company_id,
        finalName,
        finalDocument,
        finalWhatsapp,
        finalEmail,
        `Originado da proposta ${proposal.code || proposal.id}`,
        now,
        now
      ),
    dbCheck.db
      .prepare(
        `INSERT INTO events (
           id, tenant_id, owner_id, company_id, client_id, title, event_type, event_date,
           guests_count, location, estimated_value, status, portal_token, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'CONFIRMADO', ?, ?, ?)`
      )
      .bind(
        eventId,
        tenantId,
        proposal.owner_id,
        proposal.company_id,
        clientId,
        eventTitle,
        proposal.event_type,
        proposal.event_date,
        proposal.guests_count,
        proposal.event_venue || 'A confirmar',
        proposal.total_amount,
        portalToken,
        now,
        now
      ),
    dbCheck.db
      .prepare(
        `UPDATE proposals
         SET status = 'APROVADA',
             approved_at = ?,
             approved_event_id = ?,
             updated_at = ?
         WHERE id = ? AND public_token = ? AND tenant_id = ?`
      )
      .bind(now, eventId, now, proposal.id, token, tenantId),
  ];

  let generatedChargeId: string | undefined;
  if (activeModules.financeiro && proposal.total_amount > 0) {
    generatedChargeId = generateSecureToken('chg', 8);
    const depositGross = Math.round(proposal.total_amount * (depositPercent / 100) * 100) / 100;
    const splitFee = Math.min(depositGross, 2.9);
    const amountNet = Math.round(Math.max(0, depositGross - splitFee) * 100) / 100;
    const dueDate = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);

    statements.push(
      dbCheck.db
        .prepare(
          `INSERT INTO charges (
             id, tenant_id, owner_id, company_id, event_id, client_id, description,
             amount_gross, split_fee, amount_net, method, due_date, status, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PIX', ?, 'PENDENTE', ?, ?)`
        )
        .bind(
          generatedChargeId,
          tenantId,
          proposal.owner_id,
          proposal.company_id,
          eventId,
          clientId,
          `Sinal ${depositPercent}% · ${eventTitle}`,
          depositGross,
          splitFee,
          amountNet,
          dueDate,
          now,
          now
        )
    );
  }

  let generatedContractId: string | undefined;
  if (activeModules.juridico) {
    generatedContractId = generateSecureToken('ctr', 8);
    const signToken = generateSecureToken('sign', 10);
    const draftBody = `CONTRATO DE PRESTAÇÃO DE SERVIÇOS DE BUFFET\n\nContratante: ${finalName} (${finalDocument})\nEvento: ${eventTitle}\nData: ${proposal.event_date}\nConvidados: ${proposal.guests_count}\nValor Global: R$ ${proposal.total_amount.toFixed(2)}\n\nMinuta gerada automaticamente pela aprovação online da proposta.`;

    statements.push(
      dbCheck.db
        .prepare(
          `INSERT INTO contracts (
             id, tenant_id, owner_id, company_id, event_id, client_id, code, title,
             content_html, status, sign_token, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'RASCUNHO', ?, ?, ?)`
        )
        .bind(
          generatedContractId,
          tenantId,
          proposal.owner_id,
          proposal.company_id,
          eventId,
          clientId,
          `CTR-${new Date().getUTCFullYear()}-${eventId.slice(-4).toUpperCase()}`,
          `Contrato de Buffet · ${eventTitle}`,
          draftBody,
          signToken,
          now,
          now
        )
    );
  }

  await dbCheck.db.batch(statements);

  return jsonResponse(
    {
      ok: true,
      approved: true,
      proposalId: proposal.id,
      clientId,
      eventId,
      portalToken,
      generatedChargeId,
      generatedContractId,
      approvedAt: now,
    },
    200,
    request,
    env,
    true
  );
}, true);
