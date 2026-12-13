import { bootstrapDatabase } from '../_lib/bootstrap';
import { sha256Hex } from '../_lib/crypto';
import {
  errorJsonResponse,
  jsonResponse,
  optionsResponse,
  requireDatabase,
  safeHandler,
  type Env,
  type PagesFunction,
} from '../_lib/types';

interface PortalEventRow {
  id: string;
  company_id: string;
  client_id: string;
  title: string;
  event_type: string;
  event_date: string;
  guests_count: number;
  location: string;
  estimated_value: number;
  status: string;
  portal_token: string;
  guests_json: string;
  updated_at: string;
  company_trade_name: string | null;
  company_legal_name: string;
  company_whatsapp: string;
  company_city_state: string;
  client_name: string;
}

interface ProposalRow {
  id: string;
  code: string | null;
  company_id: string;
  lead_name: string;
  client_whatsapp: string | null;
  client_email: string | null;
  event_type: string;
  event_date: string;
  event_venue: string | null;
  guests_count: number;
  items_json: string;
  payment_terms_json: string;
  total_amount: number;
  status: string;
  public_token: string;
  approved_at: string | null;
  approved_event_id: string | null;
  created_at: string;
  updated_at: string;
  company_trade_name: string | null;
  company_legal_name: string;
  company_whatsapp: string;
  company_city_state: string;
}

interface ContractRow {
  id: string;
  code: string | null;
  title: string;
  content_html: string;
  status: string;
  sign_token: string;
  signed_at: string | null;
  signer_name: string | null;
  signer_cpf: string | null;
  signature_hash: string | null;
  signature_image_base64: string | null;
  created_at: string;
  company_trade_name: string | null;
  company_legal_name: string;
  company_document: string;
  company_city_state: string;
  client_name: string;
  client_document: string | null;
  event_title: string | null;
  event_date: string | null;
  event_location: string | null;
  event_guests: number | null;
  event_value: number | null;
}

function isValidPublicToken(token: string): boolean {
  return token.length >= 6 && token.length <= 128 && /^[A-Za-z0-9._-]+$/.test(token);
}

export const onRequestOptions: PagesFunction<Env> = async ({ request, env }) =>
  optionsResponse(request, env, true);

/**
 * GET /api/public/portal?token=<token>&type=portal|proposal|contract
 * Public token-scoped endpoint (no login required).
 */
export const onRequestGet: PagesFunction<Env> = safeHandler(async ({ request, env }) => {
  const dbCheck = requireDatabase(env, request, true);
  if (!dbCheck.ok) return dbCheck.response;

  await bootstrapDatabase(dbCheck.db, env);

  const url = new URL(request.url);
  const token = (url.searchParams.get('token') || '').trim();
  const type = (url.searchParams.get('type') || 'portal').trim().toLowerCase();

  if (!isValidPublicToken(token)) {
    return errorJsonResponse('Token público inválido.', 'INVALID_TOKEN', 400, request, env, true);
  }

  // 1. Public Commercial Proposal (/proposta/:token)
  if (type === 'proposal') {
    const row = await dbCheck.db
      .prepare(
        `SELECT p.*, c.trade_name AS company_trade_name, c.legal_name AS company_legal_name,
                c.whatsapp AS company_whatsapp, c.city_state AS company_city_state
         FROM proposals p
         JOIN companies c ON c.id = p.company_id
         WHERE p.public_token = ? AND c.deleted_at IS NULL LIMIT 1`
      )
      .bind(token)
      .first<ProposalRow>();

    if (!row) {
      return errorJsonResponse('Proposta não encontrada.', 'PROPOSAL_NOT_FOUND', 404, request, env, true);
    }

    let items: unknown[] = [];
    let paymentTerms: Record<string, unknown> = { depositPercent: 30, installments: 3 };
    try {
      items = JSON.parse(row.items_json || '[]');
      paymentTerms = JSON.parse(row.payment_terms_json || '{}');
    } catch {
      // safe defaults
    }

    let portalToken: string | undefined;
    if (row.approved_event_id) {
      const ev = await dbCheck.db
        .prepare('SELECT portal_token FROM events WHERE id = ? LIMIT 1')
        .bind(row.approved_event_id)
        .first<{ portal_token: string | null }>();
      portalToken = ev?.portal_token || undefined;
    }

    const perGuestValue =
      row.guests_count > 0 ? Math.round((row.total_amount / row.guests_count) * 100) / 100 : 0;

    return jsonResponse(
      {
        ok: true,
        proposal: {
          id: row.id,
          code: row.code || `ORC-${row.id.slice(-6).toUpperCase()}`,
          companyId: row.company_id,
          companyDisplayName: row.company_trade_name || row.company_legal_name,
          companyCityState: row.company_city_state,
          companyWhatsapp: row.company_whatsapp,
          clientName: row.lead_name,
          clientWhatsapp: row.client_whatsapp || '',
          clientEmail: row.client_email || undefined,
          eventType: row.event_type,
          eventDate: row.event_date,
          eventVenue: row.event_venue || row.company_city_state,
          guests: row.guests_count,
          validUntil: row.event_date,
          title: `Proposta · ${row.lead_name}`,
          items,
          paymentTerms,
          perGuestValue,
          totalValue: row.total_amount,
          status: row.status,
          publicToken: row.public_token,
          approvedAt: row.approved_at || undefined,
          approvedEventId: row.approved_event_id || undefined,
          portalToken,
          createdAt: row.created_at,
          updatedAt: row.updated_at,
        },
      },
      200,
      request,
      env,
      true
    );
  }

  // 2. Public Signable Contract (/assinar/:token)
  if (type === 'contract') {
    const row = await dbCheck.db
      .prepare(
        `SELECT ct.*, c.trade_name AS company_trade_name, c.legal_name AS company_legal_name,
                c.document AS company_document, c.city_state AS company_city_state,
                cl.name AS client_name, cl.document AS client_document,
                e.title AS event_title, e.event_date AS event_date, e.location AS event_location,
                e.guests_count AS event_guests, e.estimated_value AS event_value
         FROM contracts ct
         JOIN companies c ON c.id = ct.company_id
         JOIN clients cl ON cl.id = ct.client_id
         LEFT JOIN events e ON e.id = ct.event_id
         WHERE ct.sign_token = ? AND c.deleted_at IS NULL LIMIT 1`
      )
      .bind(token)
      .first<ContractRow>();

    if (!row) {
      return errorJsonResponse(
        'Documento jurídico não encontrado.',
        'CONTRACT_NOT_FOUND',
        404,
        request,
        env,
        true
      );
    }

    return jsonResponse(
      {
        ok: true,
        document: {
          kind: 'CONTRACT',
          id: row.id,
          code: row.code || `CTR-${row.id.slice(-6).toUpperCase()}`,
          title: row.title,
          companyDisplayName: row.company_trade_name || row.company_legal_name,
          companyLegalName: row.company_legal_name,
          companyDocument: row.company_document,
          companyCityState: row.company_city_state,
          clientName: row.client_name,
          clientDocument: row.client_document || 'A informar no ato da assinatura',
          eventTitle: row.event_title || row.title,
          eventDate: row.event_date || '',
          eventVenue: row.event_location || row.company_city_state,
          eventGuests: row.event_guests ?? undefined,
          totalValue: row.event_value ?? 0,
          body: row.content_html,
          status: row.status,
          signatureToken: row.sign_token,
          createdAt: row.created_at,
          signatureCertificate:
            row.status === 'ASSINADO' && row.signature_hash && row.signed_at
              ? {
                  signerName: row.signer_name || row.client_name,
                  signerCpf: row.signer_cpf || '',
                  signedAt: row.signed_at,
                  sha256Hash: row.signature_hash,
                  signatureImageBase64: row.signature_image_base64 || '',
                  acceptedTerms: true,
                  providerName: 'CLOUDFLARE_D1',
                  providerDocumentId: row.id,
                }
              : undefined,
        },
      },
      200,
      request,
      env,
      true
    );
  }

  // 3. Default: Public Client Event Portal (/portal-cliente/:token)
  const eventRow = await dbCheck.db
    .prepare(
      `SELECT e.*, c.trade_name AS company_trade_name, c.legal_name AS company_legal_name,
              c.whatsapp AS company_whatsapp, c.city_state AS company_city_state,
              cl.name AS client_name
       FROM events e
       JOIN companies c ON c.id = e.company_id
       JOIN clients cl ON cl.id = e.client_id
       WHERE e.portal_token = ? AND c.deleted_at IS NULL LIMIT 1`
    )
    .bind(token)
    .first<PortalEventRow>();

  if (!eventRow) {
    return errorJsonResponse(
      'Portal do evento não encontrado.',
      'PORTAL_NOT_FOUND',
      404,
      request,
      env,
      true
    );
  }

  const [chargesRes, contractsRes] = await Promise.all([
    dbCheck.db
      .prepare(
        `SELECT id, description, amount_gross, split_fee, amount_net, method, due_date, paid_at, status,
                gateway_charge_id, payment_link, pix_copy_paste, boleto_barcode, created_at
         FROM charges WHERE event_id = ? AND company_id = ? ORDER BY due_date ASC`
      )
      .bind(eventRow.id, eventRow.company_id)
      .all<Record<string, unknown>>(),
    dbCheck.db
      .prepare(
        `SELECT id, code, title, content_html, status, sign_token, signed_at, signer_name, signer_cpf,
                signature_hash, created_at
         FROM contracts WHERE event_id = ? AND company_id = ? ORDER BY created_at DESC`
      )
      .bind(eventRow.id, eventRow.company_id)
      .all<Record<string, unknown>>(),
  ]);

  let guestsList: unknown[] = [];
  try {
    guestsList = JSON.parse(eventRow.guests_json || '[]');
  } catch {
    guestsList = [];
  }

  return jsonResponse(
    {
      ok: true,
      portal: {
        token: eventRow.portal_token,
        companyId: eventRow.company_id,
        companyDisplayName: eventRow.company_trade_name || eventRow.company_legal_name,
        companyWhatsapp: eventRow.company_whatsapp,
        companyCityState: eventRow.company_city_state,
        eventId: eventRow.id,
        clientId: eventRow.client_id,
        clientName: eventRow.client_name,
        guestsList,
        updatedAt: eventRow.updated_at,
      },
      event: {
        id: eventRow.id,
        title: eventRow.title,
        eventType: eventRow.event_type,
        date: eventRow.event_date,
        guests: eventRow.guests_count,
        venue: eventRow.location,
        estimatedValue: eventRow.estimated_value,
        status: eventRow.status,
      },
      charges: chargesRes.results.map((c) => ({
        id: c.id,
        companyId: eventRow.company_id,
        clientId: eventRow.client_id,
        clientName: eventRow.client_name,
        eventId: eventRow.id,
        eventTitle: eventRow.title,
        description: c.description,
        method: c.method,
        installmentNumber: 1,
        installmentTotal: 1,
        dueDate: c.due_date,
        paidAt: c.paid_at || undefined,
        grossAmount: c.amount_gross,
        platformFee: c.split_fee,
        buffetNetAmount: c.amount_net,
        status: c.status,
        gatewayChargeId: c.gateway_charge_id || '',
        paymentLink: c.payment_link || '',
        pixCopyPaste: c.pix_copy_paste || undefined,
        boletoBarcode: c.boleto_barcode || undefined,
        createdAt: c.created_at,
      })),
      contracts: contractsRes.results.map((ct) => ({
        id: ct.id,
        code: ct.code || '',
        title: ct.title,
        body: ct.content_html,
        status: ct.status,
        signatureToken: ct.sign_token,
        createdAt: ct.created_at,
      })),
      addenda: [],
    },
    200,
    request,
    env,
    true
  );
}, true);

/**
 * POST /api/public/portal
 * Handles public token-authenticated actions (guest list updates and electronic signatures).
 */
export const onRequestPost: PagesFunction<Env> = safeHandler(async ({ request, env }) => {
  const dbCheck = requireDatabase(env, request, true);
  if (!dbCheck.ok) return dbCheck.response;

  await bootstrapDatabase(dbCheck.db, env);

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return errorJsonResponse('Payload JSON inválido.', 'INVALID_JSON', 400, request, env, true);
  }

  const token = typeof body.token === 'string' ? body.token.trim() : '';
  const action = typeof body.action === 'string' ? body.action.trim().toUpperCase() : '';

  if (!isValidPublicToken(token)) {
    return errorJsonResponse('Token público inválido.', 'INVALID_TOKEN', 400, request, env, true);
  }

  // Action A: Sign Contract via public sign_token
  if (action === 'SIGN_CONTRACT') {
    const signerName = typeof body.signerName === 'string' ? body.signerName.trim() : '';
    const signerCpf = typeof body.signerCpf === 'string' ? body.signerCpf.trim() : '';
    const signatureImageBase64 =
      typeof body.signatureImageBase64 === 'string' ? body.signatureImageBase64 : '';
    const acceptedTerms = body.acceptedTerms === true;

    if (signerName.length < 3 || signerCpf.length < 11 || !acceptedTerms || !signatureImageBase64) {
      return errorJsonResponse(
        'Dados obrigatórios da assinatura incompletos.',
        'INVALID_SIGNATURE_PAYLOAD',
        400,
        request,
        env,
        true
      );
    }

    if (!signatureImageBase64.startsWith('data:image/')) {
      return errorJsonResponse(
        'Formato de imagem da assinatura inválido.',
        'INVALID_SIGNATURE_IMAGE',
        400,
        request,
        env,
        true
      );
    }

    const contract = await dbCheck.db
      .prepare(`SELECT id, code, content_html, status FROM contracts WHERE sign_token = ? LIMIT 1`)
      .bind(token)
      .first<{ id: string; code: string | null; content_html: string; status: string }>();

    if (!contract) {
      return errorJsonResponse('Contrato não encontrado.', 'CONTRACT_NOT_FOUND', 404, request, env, true);
    }
    if (contract.status === 'CANCELADO') {
      return errorJsonResponse('Contrato cancelado.', 'CONTRACT_CANCELLED', 409, request, env, true);
    }

    const signedAt = new Date().toISOString();
    const signatureHash = await sha256Hex(
      `${contract.id}|${contract.code || ''}|${signerName}|${signerCpf}|${signedAt}|${contract.content_html}`
    );

    await dbCheck.db
      .prepare(
        `UPDATE contracts
         SET status = 'ASSINADO',
             signed_at = ?,
             signer_name = ?,
             signer_cpf = ?,
             signature_hash = ?,
             signature_image_base64 = ?,
             updated_at = ?
         WHERE id = ? AND sign_token = ?`
      )
      .bind(
        signedAt,
        signerName,
        signerCpf,
        signatureHash,
        signatureImageBase64,
        signedAt,
        contract.id,
        token
      )
      .run();

    return jsonResponse(
      {
        ok: true,
        signed: true,
        certificate: {
          signerName,
          signerCpf,
          signedAt,
          sha256Hash: signatureHash,
          signatureImageBase64,
          acceptedTerms: true,
          providerName: 'CLOUDFLARE_D1',
          providerDocumentId: contract.id,
        },
      },
      200,
      request,
      env,
      true
    );
  }

  // Action B: Guest list update via public portal_token
  if (action === 'UPSERT_GUEST' || action === 'REMOVE_GUEST') {
    const eventRow = await dbCheck.db
      .prepare(`SELECT id, guests_json FROM events WHERE portal_token = ? LIMIT 1`)
      .bind(token)
      .first<{ id: string; guests_json: string }>();

    if (!eventRow) {
      return errorJsonResponse(
        'Portal do evento não encontrado.',
        'PORTAL_NOT_FOUND',
        404,
        request,
        env,
        true
      );
    }

    interface GuestRecord {
      id: string;
      name: string;
      kind: 'ADULTO' | 'CRIANCA';
      dietaryNotes?: string;
      confirmed: boolean;
    }

    let currentList: GuestRecord[] = [];
    try {
      currentList = JSON.parse(eventRow.guests_json || '[]') as GuestRecord[];
    } catch {
      currentList = [];
    }

    if (action === 'REMOVE_GUEST') {
      const guestId = typeof body.guestId === 'string' ? body.guestId : '';
      currentList = currentList.filter((g) => g.id !== guestId);
    } else {
      const guest = body.guest as Record<string, unknown> | undefined;
      const name = typeof guest?.name === 'string' ? guest.name.trim().slice(0, 120) : '';
      const kind = guest?.kind === 'CRIANCA' ? 'CRIANCA' : 'ADULTO';
      const dietaryNotes =
        typeof guest?.dietaryNotes === 'string' && guest.dietaryNotes.trim()
          ? guest.dietaryNotes.trim().slice(0, 140)
          : undefined;
      const confirmed = guest?.confirmed !== false;
      const guestId = typeof guest?.id === 'string' && guest.id ? guest.id : null;

      if (name.length < 2) {
        return errorJsonResponse(
          'Nome do convidado inválido.',
          'INVALID_GUEST_NAME',
          400,
          request,
          env,
          true
        );
      }

      if (guestId) {
        currentList = currentList.map((g) =>
          g.id === guestId ? { ...g, name, kind, dietaryNotes, confirmed } : g
        );
      } else {
        currentList = [
          {
            id: `pg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name,
            kind,
            dietaryNotes,
            confirmed,
          },
          ...currentList,
        ];
      }
    }

    await dbCheck.db
      .prepare(
        `UPDATE events
         SET guests_json = ?,
             guests_count = ?,
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ? AND portal_token = ?`
      )
      .bind(JSON.stringify(currentList), currentList.length, eventRow.id, token)
      .run();

    return jsonResponse(
      {
        ok: true,
        guestsList: currentList,
        updatedEventGuestsCount: currentList.length,
      },
      200,
      request,
      env,
      true
    );
  }

  return errorJsonResponse('Ação pública não suportada.', 'UNSUPPORTED_ACTION', 400, request, env, true);
}, true);
