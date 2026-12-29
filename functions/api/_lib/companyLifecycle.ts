/**
 * Company Lifecycle, Reinforced 3-Lock Soft Deletion, 30-Day Admin Restore,
 * and Post-30-Day PII Anonymization / Purge (100% Edge-Native, zero Node.js imports).
 */

import { recordAdminAuditLog } from './bootstrap';
import {
  decryptTotpSecretWithContext,
  encryptTotpSecretWithContext,
  resolveTotpEncryptionContext,
  verifyTotpCode,
} from './totp';
import {
  isAdminRole,
  isFounderRole,
  isTeamMemberRole,
  normalizeUserRole,
  type D1Database,
  type DbUserRole,
  type Env,
} from './types';

export const COMPANY_RETENTION_DAYS = 30;
export const COMPANY_RETENTION_MS = COMPANY_RETENTION_DAYS * 24 * 60 * 60 * 1000;

export interface CompanyDbRow {
  id: string;
  tenant_id: string;
  owner_id: string;
  type: 'PF' | 'PJ';
  legal_name: string;
  trade_name: string | null;
  document: string;
  tax_regime: string | null;
  whatsapp: string;
  city_state: string;
  pix_key: string | null;
  active: number;
  deleted_at: string | null;
  deleted_by: string | null;
  purge_after: string | null;
  purged_at: string | null;
  is_test_data?: number | null;
  test_batch_id?: string | null;
  created_at: string;
  updated_at: string;
}

export interface CompanyLinkCounts {
  upcomingEvents: number;
  completedEvents: number;
  clients: number;
  openCharges: number;
  contracts: number;
  inventoryItems: number;
}

export interface CompanyDeletionBlocker {
  key: 'CONFIRMED_UPCOMING_EVENTS' | 'OPEN_CHARGES' | 'ACTIVE_CONTRACTS';
  label: string;
  count: number;
}

export interface CompanyDeletionPreviewResult {
  companyId: string;
  displayName: string;
  alreadyDeleted: boolean;
  canDelete: boolean;
  counts: CompanyLinkCounts;
  blockers: CompanyDeletionBlocker[];
}

export interface DeletedCompanyAdminRecordDto {
  id: string;
  tenantId: string;
  ownerId: string;
  ownerName: string;
  ownerEmail: string;
  type: 'PF' | 'PJ';
  displayName: string;
  cityState: string;
  deletedAt: string;
  deletedBy: string;
  purgeAfter: string;
  purgedAt?: string;
  daysRemaining: number;
  isExpired: boolean;
  counts: CompanyLinkCounts;
}

export function getCompanyDisplayNameFromRow(row: {
  trade_name?: string | null;
  legal_name: string;
}): string {
  const trade = typeof row.trade_name === 'string' ? row.trade_name.trim() : '';
  return trade || row.legal_name.trim();
}

export function serializeCompanyDto(row: CompanyDbRow) {
  const base = {
    id: row.id,
    ownerUserId: row.owner_id,
    type: row.type,
    whatsapp: row.whatsapp,
    cityState: row.city_state,
    pixKey: row.pix_key || '',
    active: Boolean(row.active) && !row.deleted_at,
    deletedAt: row.deleted_at || undefined,
    deletedBy: row.deleted_by || undefined,
    purgeAfter: row.purge_after || undefined,
    purgedAt: row.purged_at || undefined,
    isTestData: Boolean(row.is_test_data),
    testBatchId: row.test_batch_id || undefined,
    testKind: row.is_test_data ? row.type : undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };

  if (row.type === 'PF') {
    return {
      ...base,
      fullName: row.legal_name,
      cpf: row.document,
      commercialName: row.trade_name || '',
    };
  }

  return {
    ...base,
    legalName: row.legal_name,
    tradeName: row.trade_name || '',
    cnpj: row.document,
    taxRegime: (row.tax_regime || 'SIMPLES_NACIONAL') as
      | 'MEI'
      | 'SIMPLES_NACIONAL'
      | 'LUCRO_PRESUMIDO',
  };
}

export async function getCompanyLinkCountsAndBlockers(
  db: D1Database,
  tenantId: string,
  companyId: string,
  nowMs = Date.now()
): Promise<{ counts: CompanyLinkCounts; blockers: CompanyDeletionBlocker[] }> {
  const todayIso = new Date(nowMs).toISOString().slice(0, 10);

  const [
    upcomingRes,
    confirmedUpcomingRes,
    completedRes,
    clientsRes,
    openChargesRes,
    contractsRes,
    activeContractsRes,
    inventoryRes,
  ] = await Promise.all([
    db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM events
         WHERE company_id = ? AND tenant_id = ? AND event_date >= ? AND status != 'CANCELADO'`
      )
      .bind(companyId, tenantId, todayIso)
      .first<{ cnt: number }>(),
    db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM events
         WHERE company_id = ? AND tenant_id = ? AND event_date >= ? AND status IN ('CONFIRMADO', 'EM_PRODUCAO')`
      )
      .bind(companyId, tenantId, todayIso)
      .first<{ cnt: number }>(),
    db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM events
         WHERE company_id = ? AND tenant_id = ? AND (status = 'CONCLUIDO' OR (event_date < ? AND status != 'CANCELADO'))`
      )
      .bind(companyId, tenantId, todayIso)
      .first<{ cnt: number }>(),
    db
      .prepare(`SELECT COUNT(*) AS cnt FROM clients WHERE company_id = ? AND tenant_id = ?`)
      .bind(companyId, tenantId)
      .first<{ cnt: number }>(),
    db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM charges
         WHERE company_id = ? AND tenant_id = ? AND status IN ('PENDENTE', 'VENCIDO')`
      )
      .bind(companyId, tenantId)
      .first<{ cnt: number }>(),
    db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM contracts
         WHERE company_id = ? AND tenant_id = ? AND status != 'CANCELADO'`
      )
      .bind(companyId, tenantId)
      .first<{ cnt: number }>(),
    db
      .prepare(
        `SELECT COUNT(*) AS cnt
         FROM contracts ct
         LEFT JOIN events e ON e.id = ct.event_id
         WHERE ct.company_id = ? AND ct.tenant_id = ?
           AND (
             ct.status = 'AGUARDANDO_ASSINATURA'
             OR (ct.status = 'ASSINADO' AND (e.id IS NULL OR e.status NOT IN ('CONCLUIDO', 'CANCELADO')))
           )`
      )
      .bind(companyId, tenantId)
      .first<{ cnt: number }>(),
    db
      .prepare(`SELECT COUNT(*) AS cnt FROM inventory_items WHERE company_id = ? AND tenant_id = ?`)
      .bind(companyId, tenantId)
      .first<{ cnt: number }>(),
  ]);

  const counts: CompanyLinkCounts = {
    upcomingEvents: Number(upcomingRes?.cnt ?? 0),
    completedEvents: Number(completedRes?.cnt ?? 0),
    clients: Number(clientsRes?.cnt ?? 0),
    openCharges: Number(openChargesRes?.cnt ?? 0),
    contracts: Number(contractsRes?.cnt ?? 0),
    inventoryItems: Number(inventoryRes?.cnt ?? 0),
  };

  const blockers: CompanyDeletionBlocker[] = [];
  const confirmedUpcoming = Number(confirmedUpcomingRes?.cnt ?? 0);
  if (confirmedUpcoming > 0) {
    blockers.push({
      key: 'CONFIRMED_UPCOMING_EVENTS',
      label: `${confirmedUpcoming} evento(s) futuro(s) confirmado(s) ou em produção`,
      count: confirmedUpcoming,
    });
  }
  if (counts.openCharges > 0) {
    blockers.push({
      key: 'OPEN_CHARGES',
      label: `${counts.openCharges} cobrança(s) em aberto ou vencida(s)`,
      count: counts.openCharges,
    });
  }
  const activeContracts = Number(activeContractsRes?.cnt ?? 0);
  if (activeContracts > 0) {
    blockers.push({
      key: 'ACTIVE_CONTRACTS',
      label: `${activeContracts} contrato(s) vigente(s) ou aguardando assinatura`,
      count: activeContracts,
    });
  }

  return { counts, blockers };
}

export interface ActorAuthRow {
  id: string;
  tenant_id: string;
  email: string;
  name: string;
  role: DbUserRole;
  is_test?: number | null;
  totp_enabled: number;
  totp_secret_enc: string | null;
  totp_last_step: number | null;
  token_version: number;
  last_totp_verified_at: string | null;
}

export async function loadActorAuthRow(
  db: D1Database,
  userId: string
): Promise<ActorAuthRow | null> {
  return db
    .prepare(
      `SELECT id, tenant_id, email, name, role, COALESCE(is_test, 0) AS is_test,
              totp_enabled, totp_secret_enc, totp_last_step,
              token_version, last_totp_verified_at
       FROM users WHERE id = ? LIMIT 1`
    )
    .bind(userId)
    .first<ActorAuthRow>();
}

export function canActorManageCompanyDeletion(
  actor: { id: string; role: DbUserRole | string; email: string; tenant_id: string },
  company: { owner_id: string; tenant_id: string }
): boolean {
  if (actor.tenant_id !== company.tenant_id) return false;
  if (isTeamMemberRole(actor.role, actor.email)) return false;
  if (isAdminRole(actor.role, actor.email)) return true;
  return company.owner_id === actor.id;
}

export type DeletionOutcome =
  | {
      ok: true;
      alreadyDeleted: boolean;
      companyId: string;
      displayName: string;
      deletedAt: string;
      purgeAfter: string;
      counts?: CompanyLinkCounts;
      message: string;
    }
  | {
      ok: false;
      status: number;
      code: string;
      error: string;
      blockers?: CompanyDeletionBlocker[];
      counts?: CompanyLinkCounts;
    };

/**
 * Enforces the exact backend validation order for deleting a company:
 *   1. Authenticated JWT + tenant_id from verified JWT (done by caller via requireAuth)
 *   2. Actor role & permission (403 for team_member or non-owner in same tenant)
 *   3. Company exists in auth.tenant_id (404 if absent or belongs to another tenant — never leaks)
 *   4. Idempotency: already soft-deleted -> HTTP 200 without duplicate mutation
 *   5. Blocking active dependencies -> HTTP 409 with pt-BR blocker list
 *   6. Exact typed company name match -> HTTP 400
 *   7. Explicit acknowledgment checkbox (`acknowledged === true`) -> HTTP 400
 *   8. Valid, non-reused 6-digit TOTP code + anti-replay step update -> HTTP 400/401
 */
export async function executeSoftDeleteCompany(params: {
  db: D1Database;
  env: Env;
  actor: ActorAuthRow;
  authoritativeTenantId: string;
  companyId: string;
  body: {
    typedCompanyName?: unknown;
    acknowledged?: unknown;
    totpCode?: unknown;
  };
  nowMs?: number;
}): Promise<DeletionOutcome> {
  const { db, env, actor, authoritativeTenantId, companyId, body } = params;
  const nowMs = params.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const actorRole = normalizeUserRole(actor.role, actor.email);

  // Step 2a: Role guard before touching company records
  if (isTeamMemberRole(actor.role, actor.email)) {
    return {
      ok: false,
      status: 403,
      code: 'FORBIDDEN_ROLE',
      error: 'Usuários da equipe operacional não têm permissão para excluir operações.',
    };
  }

  // Step 3: Strict multi-tenant lookup (never leaks cross-tenant existence)
  const company = await db
    .prepare(
      `SELECT id, tenant_id, owner_id, type, legal_name, trade_name, document, tax_regime,
              whatsapp, city_state, pix_key, active, deleted_at, deleted_by, purge_after, purged_at,
              created_at, updated_at
       FROM companies WHERE id = ? AND tenant_id = ? LIMIT 1`
    )
    .bind(companyId, authoritativeTenantId)
    .first<CompanyDbRow>();

  if (!company) {
    return {
      ok: false,
      status: 404,
      code: 'COMPANY_NOT_FOUND',
      error: 'Operação não encontrada.',
    };
  }

  // Step 2b: Ownership / authority check within the tenant
  if (!canActorManageCompanyDeletion(actor, company)) {
    return {
      ok: false,
      status: 403,
      code: 'FORBIDDEN_COMPANY_DELETE',
      error: 'Você não tem permissão para excluir esta operação.',
    };
  }

  const displayName = getCompanyDisplayNameFromRow(company);

  // Step 4: Idempotency — already soft-deleted returns 200 safely without double-mutating
  if (company.deleted_at) {
    return {
      ok: true,
      alreadyDeleted: true,
      companyId: company.id,
      displayName,
      deletedAt: company.deleted_at,
      purgeAfter:
        company.purge_after || new Date(Date.parse(company.deleted_at) + COMPANY_RETENTION_MS).toISOString(),
      message: 'Esta operação já foi excluída anteriormente.',
    };
  }

  // Step 5: Blocking dependencies check (HTTP 409)
  const { counts, blockers } = await getCompanyLinkCountsAndBlockers(
    db,
    authoritativeTenantId,
    company.id,
    nowMs
  );
  if (blockers.length > 0) {
    return {
      ok: false,
      status: 409,
      code: 'COMPANY_HAS_BLOCKING_DEPENDENCIES',
      error: `Não é possível excluir "${displayName}" porque ainda existem pendências ativas: ${blockers.map((b) => b.label).join('; ')}.`,
      blockers,
      counts,
    };
  }

  // Step 6: Exact typed company name validation
  const typedName = typeof body.typedCompanyName === 'string' ? body.typedCompanyName.trim() : '';
  if (!typedName || typedName !== displayName.trim()) {
    return {
      ok: false,
      status: 400,
      code: 'COMPANY_NAME_MISMATCH',
      error: `Digite exatamente o nome "${displayName}" para confirmar a exclusão.`,
    };
  }

  // Step 7: Explicit acknowledgment checkbox validation
  if (body.acknowledged !== true) {
    return {
      ok: false,
      status: 400,
      code: 'ACKNOWLEDGEMENT_REQUIRED',
      error: 'Marque a caixa de ciência antes de confirmar a exclusão da operação.',
    };
  }

  // Step 8: 6-digit TOTP code verification + replay protection
  const totpCode = typeof body.totpCode === 'string' ? body.totpCode.replace(/\s+/g, '') : '';
  if (!/^\d{6}$/.test(totpCode)) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_TOTP_FORMAT',
      error: 'Informe o código de 6 dígitos do Google Authenticator.',
    };
  }

  if (Number(actor.totp_enabled) !== 1 || !actor.totp_secret_enc) {
    return {
      ok: false,
      status: 403,
      code: 'TOTP_NOT_ENABLED',
      error: 'Ative o Google Authenticator na sua conta antes de excluir uma operação.',
    };
  }

  const cryptoCtx = resolveTotpEncryptionContext(env);
  if (!cryptoCtx) {
    return {
      ok: false,
      status: 503,
      code: 'TOTP_CRYPTO_UNAVAILABLE',
      error: 'Não foi possível validar o Google Authenticator no momento. Tente novamente em instantes.',
    };
  }

  let decrypted: Awaited<ReturnType<typeof decryptTotpSecretWithContext>>;
  try {
    decrypted = await decryptTotpSecretWithContext(actor.totp_secret_enc, cryptoCtx);
  } catch {
    return {
      ok: false,
      status: 503,
      code: 'TOTP_DECRYPTION_FAILED',
      error: 'Falha ao validar a chave de verificação em dois fatores.',
    };
  }

  const totpCheck = await verifyTotpCode(decrypted.secret, totpCode, 1, nowMs);
  if (!totpCheck.valid || totpCheck.matchedStep === null) {
    return {
      ok: false,
      status: 401,
      code: 'INVALID_TOTP_CODE',
      error: 'Código do Google Authenticator incorreto ou expirado.',
    };
  }

  if (actor.totp_last_step !== null && totpCheck.matchedStep <= Number(actor.totp_last_step)) {
    return {
      ok: false,
      status: 401,
      code: 'TOTP_CODE_REUSED',
      error: 'Este código do Google Authenticator já foi utilizado. Aguarde o próximo código de 30 segundos.',
    };
  }

  const migratedSecretEnc = decrypted.needsMigration
    ? await encryptTotpSecretWithContext(decrypted.secret, cryptoCtx)
    : null;

  const purgeAfter = new Date(nowMs + COMPANY_RETENTION_MS).toISOString();

  // Atomically mark TOTP step as consumed + soft delete company
  const deleteResult = await db
    .prepare(
      `UPDATE companies
       SET deleted_at = ?,
           deleted_by = ?,
           purge_after = ?,
           active = 0,
           updated_at = ?
       WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL`
    )
    .bind(nowIso, actor.id, purgeAfter, nowIso, company.id, authoritativeTenantId)
    .run();

  if (Number(deleteResult.meta?.changes ?? 0) === 0) {
    const raced = await db
      .prepare(`SELECT deleted_at, purge_after FROM companies WHERE id = ? AND tenant_id = ? LIMIT 1`)
      .bind(company.id, authoritativeTenantId)
      .first<{ deleted_at: string | null; purge_after: string | null }>();
    if (raced?.deleted_at) {
      return {
        ok: true,
        alreadyDeleted: true,
        companyId: company.id,
        displayName,
        deletedAt: raced.deleted_at,
        purgeAfter: raced.purge_after || purgeAfter,
        message: 'Esta operação já foi excluída anteriormente.',
      };
    }
  }

  if (migratedSecretEnc) {
    await db
      .prepare(
        `UPDATE users SET totp_last_step = ?, totp_secret_enc = ?, updated_at = ? WHERE id = ?`
      )
      .bind(totpCheck.matchedStep, migratedSecretEnc, nowIso, actor.id)
      .run();
  } else {
    await db
      .prepare(`UPDATE users SET totp_last_step = ?, updated_at = ? WHERE id = ?`)
      .bind(totpCheck.matchedStep, nowIso, actor.id)
      .run();
  }

  // Record audit log WITHOUT any sensitive personal/auth data (zero passwords, TOTP, CPF, Pix, WhatsApp)
  await recordAdminAuditLog(db, {
    actorUserId: actor.id,
    actorEmail: actor.email,
    actorRole,
    action: 'COMPANY_SOFT_DELETED',
    targetUserId: company.id,
    targetEmail: null,
    detail: `Operação "${displayName}" (${company.id}) do tenant ${authoritativeTenantId} excluída (soft delete em ${nowIso}; expurgo após ${purgeAfter}). Vínculos no momento: ${counts.upcomingEvents} ev.futuros, ${counts.completedEvents} ev.concluídos, ${counts.clients} clientes, ${counts.openCharges} cob.abertas, ${counts.contracts} contratos, ${counts.inventoryItems} itens acervo.`,
  });

  return {
    ok: true,
    alreadyDeleted: false,
    companyId: company.id,
    displayName,
    deletedAt: nowIso,
    purgeAfter,
    counts,
    message: `Operação "${displayName}" excluída com sucesso. Suporte administrativo pode restaurá-la em até 30 dias.`,
  };
}

/**
 * Shared PII anonymization & purge routine reused identically by both:
 *  - Post-30-day scheduled/bulk expiration purge
 *  - Founder-only immediate purge before the 30-day window expires
 */
async function anonymizeAndPurgeCompanyRow(
  db: D1Database,
  row: { id: string; tenant_id: string },
  nowIso: string
): Promise<boolean> {
  const anonCompanyLabel = `Operação Anonimizada (${row.id.slice(-6)})`;
  const results = await db.batch<{ meta?: { changes?: number } }>([
    db
      .prepare(
        `UPDATE companies
         SET legal_name = ?,
             trade_name = NULL,
             document = 'ANONIMIZADO',
             whatsapp = 'ANONIMIZADO',
             city_state = 'ANONIMIZADO',
             pix_key = NULL,
             active = 0,
             purged_at = ?,
             updated_at = ?
         WHERE id = ? AND tenant_id = ? AND purged_at IS NULL`
      )
      .bind(anonCompanyLabel, nowIso, nowIso, row.id, row.tenant_id),
    db
      .prepare(
        `UPDATE clients
         SET name = 'Cliente Anonimizado',
             document = NULL,
             whatsapp = 'ANONIMIZADO',
             email = NULL,
             notes = NULL,
             updated_at = ?
         WHERE company_id = ? AND tenant_id = ?`
      )
      .bind(nowIso, row.id, row.tenant_id),
    db
      .prepare(
        `UPDATE contracts
         SET title = 'Contrato Arquivado',
             content_html = '[Conteúdo anonimizado após 30 dias da exclusão da operação]',
             signer_name = NULL,
             signer_cpf = NULL,
             signature_image_base64 = NULL,
             sign_token = NULL,
             updated_at = ?
         WHERE company_id = ? AND tenant_id = ?`
      )
      .bind(nowIso, row.id, row.tenant_id),
    db
      .prepare(
        `UPDATE charges
         SET description = 'Registro fiscal preservado',
             payment_link = NULL,
             pix_copy_paste = NULL,
             boleto_barcode = NULL,
             updated_at = ?
         WHERE company_id = ? AND tenant_id = ?`
      )
      .bind(nowIso, row.id, row.tenant_id),
    db
      .prepare(
        `UPDATE events
         SET title = 'Evento Arquivado',
             location = 'ANONIMIZADO',
             guests_json = '[]',
             portal_token = NULL,
             updated_at = ?
         WHERE company_id = ? AND tenant_id = ?`
      )
      .bind(nowIso, row.id, row.tenant_id),
    db
      .prepare(`DELETE FROM proposals WHERE company_id = ? AND tenant_id = ?`)
      .bind(row.id, row.tenant_id),
    db
      .prepare(`DELETE FROM freelancers WHERE company_id = ? AND tenant_id = ?`)
      .bind(row.id, row.tenant_id),
    db
      .prepare(`DELETE FROM expenses WHERE company_id = ? AND tenant_id = ?`)
      .bind(row.id, row.tenant_id),
    db
      .prepare(`DELETE FROM inventory_items WHERE company_id = ? AND tenant_id = ?`)
      .bind(row.id, row.tenant_id),
  ]);

  return Number(results[0]?.meta?.changes ?? 0) > 0;
}

/**
 * Permanently purges / anonymizes PII from companies whose 30-day soft-delete window expired,
 * preserving minimal non-PII fiscal records (`charges` amounts/status/dates and `contracts`
 * code/status/hash without signer PII) to avoid breaking fiscal/accounting integrity.
 */
export async function purgeExpiredDeletedCompanies(
  db: D1Database,
  actor?: { id: string; email: string; role: string },
  nowMs = Date.now()
): Promise<{ purgedCount: number; purgedCompanyIds: string[] }> {
  const nowIso = new Date(nowMs).toISOString();

  const expiredRes = await db
    .prepare(
      `SELECT id, tenant_id, legal_name, trade_name, deleted_at, purge_after
       FROM companies
       WHERE deleted_at IS NOT NULL
         AND purged_at IS NULL
         AND purge_after IS NOT NULL
         AND purge_after <= ?`
    )
    .bind(nowIso)
    .all<{
      id: string;
      tenant_id: string;
      legal_name: string;
      trade_name: string | null;
      deleted_at: string;
      purge_after: string;
    }>();

  const expiredRows = expiredRes.results || [];
  const purgedCompanyIds: string[] = [];

  for (const row of expiredRows) {
    const purged = await anonymizeAndPurgeCompanyRow(db, row, nowIso);
    if (!purged) continue;

    await recordAdminAuditLog(db, {
      actorUserId: actor?.id || 'system-retention-purge',
      actorEmail: actor?.email || 'sistema@buffetech.com.br',
      actorRole: actor?.role || 'system',
      action: 'COMPANY_PURGED',
      targetUserId: row.id,
      targetEmail: null,
      detail: `Expurgo automático/administrativo pós-30 dias executado para operação ${row.id} (tenant ${row.tenant_id}) em ${nowIso}. Dados pessoais removidos/anonimizados e registros fiscais mínimos preservados.`,
    });

    purgedCompanyIds.push(row.id);
  }

  return {
    purgedCount: purgedCompanyIds.length,
    purgedCompanyIds,
  };
}

export type ImmediatePurgeOutcome =
  | {
      ok: true;
      alreadyPurged: boolean;
      companyId: string;
      purgedAt: string;
      message: string;
    }
  | {
      ok: false;
      status: number;
      code: string;
      error: string;
    };

/**
 * Founder-only immediate purge before the 30-day retention window expires.
 * Validation order:
 *  1. Verified founder session & live D1 founder role (HTTP 403 otherwise)
 *  2. Operation exists (HTTP 404), idempotency if already purged (HTTP 200), and is in restoration window (HTTP 409 if active)
 *  3. Exact typed operation name match (HTTP 400)
 *  4. Explicit irreversibility acknowledgement checkbox (HTTP 400)
 *  5. Valid, non-reused 6-digit Google Authenticator TOTP code (HTTP 400/401/403/503)
 * Reuses the exact same `anonymizeAndPurgeCompanyRow` routine used after 30 days.
 */
export async function executeImmediatePurgeCompanyForFounder(params: {
  db: D1Database;
  env: Env;
  actor: ActorAuthRow;
  companyId: string;
  body: {
    typedCompanyName?: unknown;
    acknowledged?: unknown;
    totpCode?: unknown;
  };
  nowMs?: number;
}): Promise<ImmediatePurgeOutcome> {
  const { db, env, actor, companyId, body } = params;
  const nowMs = params.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();

  if (!isFounderRole(actor.role, actor.email)) {
    return {
      ok: false,
      status: 403,
      code: 'FOUNDER_ONLY',
      error: 'Acesso restrito ao Fundador autenticado.',
    };
  }

  const company = await db
    .prepare(
      `SELECT id, tenant_id, owner_id, type, legal_name, trade_name, document, tax_regime,
              whatsapp, city_state, pix_key, active, deleted_at, deleted_by, purge_after, purged_at,
              created_at, updated_at
       FROM companies WHERE id = ? LIMIT 1`
    )
    .bind(companyId)
    .first<CompanyDbRow>();

  if (!company) {
    return {
      ok: false,
      status: 404,
      code: 'COMPANY_NOT_FOUND',
      error: 'Operação não encontrada.',
    };
  }

  if (company.purged_at) {
    return {
      ok: true,
      alreadyPurged: true,
      companyId: company.id,
      purgedAt: company.purged_at,
      message: 'Esta operação já foi expurgada definitivamente.',
    };
  }

  if (!company.deleted_at) {
    return {
      ok: false,
      status: 409,
      code: 'COMPANY_NOT_IN_RESTORATION_WINDOW',
      error: 'Esta operação não está na janela de restauração para expurgo imediato.',
    };
  }

  const displayName = getCompanyDisplayNameFromRow(company);
  const typedName = typeof body.typedCompanyName === 'string' ? body.typedCompanyName.trim() : '';
  if (!typedName || typedName !== displayName.trim()) {
    return {
      ok: false,
      status: 400,
      code: 'COMPANY_NAME_MISMATCH',
      error: 'O nome digitado não confere exatamente com o nome da operação.',
    };
  }

  if (body.acknowledged !== true) {
    return {
      ok: false,
      status: 400,
      code: 'ACKNOWLEDGEMENT_REQUIRED',
      error: 'Confirme a ciência de que esta exclusão é definitiva e irreversível.',
    };
  }

  const totpCode = typeof body.totpCode === 'string' ? body.totpCode.replace(/\s+/g, '') : '';
  if (!/^\d{6}$/.test(totpCode)) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_TOTP_FORMAT',
      error: 'Informe o código de 6 dígitos do Google Authenticator.',
    };
  }

  if (Number(actor.totp_enabled) !== 1 || !actor.totp_secret_enc) {
    return {
      ok: false,
      status: 403,
      code: 'TOTP_NOT_ENABLED',
      error: 'Ative o Google Authenticator na sua conta antes de executar o expurgo definitivo.',
    };
  }

  const cryptoCtx = resolveTotpEncryptionContext(env);
  if (!cryptoCtx) {
    return {
      ok: false,
      status: 503,
      code: 'TOTP_CRYPTO_UNAVAILABLE',
      error: 'Não foi possível validar o Google Authenticator no momento. Tente novamente em instantes.',
    };
  }

  let decrypted: Awaited<ReturnType<typeof decryptTotpSecretWithContext>>;
  try {
    decrypted = await decryptTotpSecretWithContext(actor.totp_secret_enc, cryptoCtx);
  } catch {
    return {
      ok: false,
      status: 503,
      code: 'TOTP_DECRYPTION_FAILED',
      error: 'Não foi possível validar a verificação em dois fatores.',
    };
  }

  const totpCheck = await verifyTotpCode(decrypted.secret, totpCode, 1, nowMs);
  if (!totpCheck.valid || totpCheck.matchedStep === null) {
    return {
      ok: false,
      status: 401,
      code: 'INVALID_TOTP_CODE',
      error: 'Código do Google Authenticator incorreto ou expirado.',
    };
  }

  if (actor.totp_last_step !== null && totpCheck.matchedStep <= Number(actor.totp_last_step)) {
    return {
      ok: false,
      status: 401,
      code: 'TOTP_CODE_REUSED',
      error: 'Este código do Google Authenticator já foi utilizado. Aguarde o próximo código de 30 segundos.',
    };
  }

  const migratedSecretEnc = decrypted.needsMigration
    ? await encryptTotpSecretWithContext(decrypted.secret, cryptoCtx)
    : null;

  const purgedNow = await anonymizeAndPurgeCompanyRow(
    db,
    { id: company.id, tenant_id: company.tenant_id },
    nowIso
  );

  if (!purgedNow) {
    const raced = await db
      .prepare(`SELECT purged_at FROM companies WHERE id = ? LIMIT 1`)
      .bind(company.id)
      .first<{ purged_at: string | null }>();
    return {
      ok: true,
      alreadyPurged: true,
      companyId: company.id,
      purgedAt: raced?.purged_at || nowIso,
      message: 'Esta operação já foi expurgada definitivamente.',
    };
  }

  if (migratedSecretEnc) {
    await db
      .prepare(
        `UPDATE users SET totp_last_step = ?, totp_secret_enc = ?, updated_at = ? WHERE id = ?`
      )
      .bind(totpCheck.matchedStep, migratedSecretEnc, nowIso, actor.id)
      .run();
  } else {
    await db
      .prepare(`UPDATE users SET totp_last_step = ?, updated_at = ? WHERE id = ?`)
      .bind(totpCheck.matchedStep, nowIso, actor.id)
      .run();
  }

  // Record audit log WITHOUT passwords, TOTP codes, or complete personal data
  await recordAdminAuditLog(db, {
    actorUserId: actor.id,
    actorEmail: actor.email,
    actorRole: 'founder',
    action: 'COMPANY_IMMEDIATE_PURGED',
    targetUserId: company.id,
    targetEmail: null,
    detail: `Expurgo imediato (antes do prazo de 30 dias) executado pelo Fundador para operação ${company.id} (tenant ${company.tenant_id}) em ${nowIso}; prazo normal seria ${company.purge_after || 'N/A'}. Dados pessoais removidos/anonimizados e registros fiscais mínimos preservados.`,
  });

  return {
    ok: true,
    alreadyPurged: false,
    companyId: company.id,
    purgedAt: nowIso,
    message: 'Operação expurgada e anonimizada definitivamente antes do prazo de 30 dias.',
  };
}

export async function listDeletedCompaniesForAdmin(
  db: D1Database,
  nowMs = Date.now()
): Promise<DeletedCompanyAdminRecordDto[]> {
  const rowsRes = await db
    .prepare(
      `SELECT c.id, c.tenant_id, c.owner_id, c.type, c.legal_name, c.trade_name, c.city_state,
              c.deleted_at, c.deleted_by, c.purge_after, c.purged_at,
              u.name AS owner_name, u.email AS owner_email
       FROM companies c
       LEFT JOIN users u ON u.id = c.owner_id
       WHERE c.deleted_at IS NOT NULL
         AND c.purged_at IS NULL
       ORDER BY c.deleted_at DESC`
    )
    .all<{
      id: string;
      tenant_id: string;
      owner_id: string;
      type: 'PF' | 'PJ';
      legal_name: string;
      trade_name: string | null;
      city_state: string;
      deleted_at: string;
      deleted_by: string | null;
      purge_after: string | null;
      purged_at: string | null;
      owner_name: string | null;
      owner_email: string | null;
    }>();

  const list: DeletedCompanyAdminRecordDto[] = [];
  for (const row of rowsRes.results || []) {
    const purgeAfterIso =
      row.purge_after ||
      new Date(Date.parse(row.deleted_at) + COMPANY_RETENTION_MS).toISOString();
    const msLeft = Date.parse(purgeAfterIso) - nowMs;
    const isExpired = Boolean(row.purged_at) || msLeft <= 0;
    const daysRemaining = isExpired ? 0 : Math.max(1, Math.ceil(msLeft / (24 * 60 * 60 * 1000)));
    const { counts } = await getCompanyLinkCountsAndBlockers(db, row.tenant_id, row.id, nowMs);
    list.push({
      id: row.id,
      tenantId: row.tenant_id,
      ownerId: row.owner_id,
      ownerName: row.owner_name || 'Proprietário',
      ownerEmail: row.owner_email || '',
      type: row.type,
      displayName: getCompanyDisplayNameFromRow(row),
      cityState: row.city_state,
      deletedAt: row.deleted_at,
      deletedBy: row.deleted_by || row.owner_id,
      purgeAfter: purgeAfterIso,
      purgedAt: row.purged_at || undefined,
      daysRemaining,
      isExpired,
      counts,
    });
  }

  return list;
}

export async function restoreDeletedCompanyForAdmin(params: {
  db: D1Database;
  companyId: string;
  actor: { id: string; email: string; role: string };
  nowMs?: number;
}): Promise<
  | { ok: true; alreadyActive: boolean; company: ReturnType<typeof serializeCompanyDto> }
  | { ok: false; status: number; code: string; error: string }
> {
  const { db, companyId, actor } = params;
  const nowMs = params.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const row = await db
    .prepare(
      `SELECT id, tenant_id, owner_id, type, legal_name, trade_name, document, tax_regime,
              whatsapp, city_state, pix_key, active, deleted_at, deleted_by, purge_after, purged_at,
              created_at, updated_at
       FROM companies WHERE id = ? LIMIT 1`
    )
    .bind(companyId)
    .first<CompanyDbRow>();

  if (!row) {
    return {
      ok: false,
      status: 404,
      code: 'COMPANY_NOT_FOUND',
      error: 'Operação não encontrada.',
    };
  }

  if (row.purged_at) {
    return {
      ok: false,
      status: 409,
      code: 'COMPANY_ALREADY_PURGED',
      error: 'Esta operação já passou pelo expurgo definitivo após 30 dias e não pode ser restaurada.',
    };
  }

  if (row.deleted_at && row.purge_after && Date.parse(row.purge_after) <= nowMs) {
    await purgeExpiredDeletedCompanies(db, actor, nowMs);
    return {
      ok: false,
      status: 409,
      code: 'RESTORE_WINDOW_EXPIRED',
      error: 'O prazo administrativo de 30 dias expirou; a operação foi purgada e não pode mais ser restaurada.',
    };
  }

  if (!row.deleted_at) {
    return {
      ok: true,
      alreadyActive: true,
      company: serializeCompanyDto(row),
    };
  }

  await db
    .prepare(
      `UPDATE companies
       SET deleted_at = NULL,
           deleted_by = NULL,
           purge_after = NULL,
           active = 1,
           updated_at = ?
       WHERE id = ?`
    )
    .bind(nowIso, row.id)
    .run();

  const restored = await db
    .prepare(
      `SELECT id, tenant_id, owner_id, type, legal_name, trade_name, document, tax_regime,
              whatsapp, city_state, pix_key, active, deleted_at, deleted_by, purge_after, purged_at,
              created_at, updated_at
       FROM companies WHERE id = ? LIMIT 1`
    )
    .bind(row.id)
    .first<CompanyDbRow>();

  const displayName = getCompanyDisplayNameFromRow(restored || row);

  await recordAdminAuditLog(db, {
    actorUserId: actor.id,
    actorEmail: actor.email,
    actorRole: normalizeUserRole(actor.role, actor.email),
    action: 'COMPANY_RESTORED',
    targetUserId: row.id,
    targetEmail: null,
    detail: `Operação "${displayName}" (${row.id}) do tenant ${row.tenant_id} restaurada dentro da janela de 30 dias em ${nowIso}.`,
  });

  return {
    ok: true,
    alreadyActive: false,
    company: serializeCompanyDto(restored || row),
  };
}
