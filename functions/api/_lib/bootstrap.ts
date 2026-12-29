/**
 * Idempotent Cloudflare D1 Multi-Tenant Auto-Initialization, Schema Migration,
 * Demo Data Purge, Founder Guarantee, and Admin Audit Logger.
 *
 * Runs automatically on API requests with zero external CLI/PowerShell commands:
 *   1. Creates all BuffeTech D1 tables & indexes (`tenant_id NOT NULL` on every business table).
 *   2. Migrates legacy D1 installations cleanly to add `tenant_id`, `token_version`,
 *      `founder`/`master_admin`/`client` role support, and `admin_audit_logs`.
 *   3. Idempotently removes demo/test records (`TESTE LTDA`, mock companies/events/charges/clients)
 *      while preserving `willian.correia@buffetech.com.br` intact with `role = 'founder'`.
 *   4. Provisions the Founder account if `users` is empty.
 *
 * 100% Edge-Native — zero Node.js module imports.
 */

import { generateSecureToken, hashPassword, verifyPassword } from './crypto';
import { DEFAULT_MASTER_ADMIN_EMAIL, FOUNDER_EMAIL, type D1Database, type Env } from './types';

function isValidPbkdf2HashFormat(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const parts = value.split('$');
  return parts.length === 4 && parts[0] === 'pbkdf2_sha256' && Boolean(parts[2]) && Boolean(parts[3]);
}

export const FOUNDER_BOOTSTRAP_CONFIG = {
  id: 'usr-admin-william',
  tenantId: 'tenant-founder-william',
  name: 'William',
  email: FOUNDER_EMAIL,
  role: 'founder',
  activeModulesJson: JSON.stringify([
    'finance',
    'juridical',
    'crm',
    'operations',
    'inventory',
    'mentorship',
  ]),
  subscriptionStatus: 'ATIVA',
  planName: 'Soberania Fundador BuffeTech',
} as const;

export const MASTER_ADMIN_BOOTSTRAP_CONFIG = {
  id: 'usr-master-admin-buffetech',
  tenantId: 'tenant-master-admin-buffetech',
  name: 'Administrador Mestre',
  email: DEFAULT_MASTER_ADMIN_EMAIL,
  role: 'master_admin',
  activeModulesJson: JSON.stringify({
    financeiro: true,
    juridico: true,
    comercial: true,
    operacional: true,
    equipe: true,
    acervo: true,
  }),
  subscriptionStatus: 'ATIVA',
  planName: 'Admin Mestre BuffeTech',
} as const;

const BUSINESS_TABLES_WITH_TENANT = [
  'companies',
  'clients',
  'events',
  'charges',
  'contracts',
  'proposals',
  'expenses',
  'inventory_items',
  'freelancers',
  'mentorship_tasks',
] as const;

export const D1_SCHEMA_STATEMENTS: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'client' CHECK (role IN ('founder', 'master_admin', 'client', 'team_member', 'staff', 'operacional', 'equipe', 'CLIENT', 'MENTOR_ADMIN', 'admin')),
    phone TEXT,
    company_name TEXT,
    company_type TEXT DEFAULT 'PJ',
    city_state TEXT,
    must_change_password INTEGER NOT NULL DEFAULT 1 CHECK (must_change_password IN (0, 1)),
    temp_password_expires_at TEXT,
    temp_password_used INTEGER NOT NULL DEFAULT 0 CHECK (temp_password_used IN (0, 1)),
    is_test INTEGER NOT NULL DEFAULT 0 CHECK (is_test IN (0, 1)),
    test_expires_at TEXT,
    test_created_by TEXT,
    last_login_at TEXT,
    last_totp_verified_at TEXT,
    totp_secret_enc TEXT,
    totp_pending_enc TEXT,
    totp_enabled INTEGER NOT NULL DEFAULT 0 CHECK (totp_enabled IN (0, 1)),
    totp_activated_at TEXT,
    totp_last_step INTEGER,
    failed_login_attempts INTEGER NOT NULL DEFAULT 0,
    login_locked_until TEXT,
    last_reset_email_sent_at TEXT,
    active_modules_json TEXT NOT NULL DEFAULT '{"financeiro":false,"juridico":false,"comercial":false,"operacional":false,"equipe":false,"acervo":false}',
    subscription_status TEXT NOT NULL DEFAULT 'ATIVA' CHECK (subscription_status IN ('ATIVA', 'TRIAL', 'ATRASADA', 'SUSPENSA', 'PENDENTE_PRIMEIRO_ACESSO', 'CANCELADA')),
    plan_name TEXT NOT NULL DEFAULT 'Plano Aceleração BuffeTech',
    token_version INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  )`,
  `CREATE INDEX IF NOT EXISTS idx_users_tenant ON users (tenant_id)`,
  `CREATE INDEX IF NOT EXISTS idx_users_role ON users (role)`,
  `CREATE INDEX IF NOT EXISTS idx_users_subscription_status ON users (subscription_status)`,

  `CREATE TABLE IF NOT EXISTS companies (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    owner_id TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('PF', 'PJ')),
    legal_name TEXT NOT NULL,
    trade_name TEXT,
    document TEXT NOT NULL,
    tax_regime TEXT,
    whatsapp TEXT NOT NULL,
    city_state TEXT NOT NULL,
    pix_key TEXT,
    active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
    deleted_at TEXT,
    deleted_by TEXT,
    purge_after TEXT,
    purged_at TEXT,
    is_test_data INTEGER NOT NULL DEFAULT 0 CHECK (is_test_data IN (0, 1)),
    test_batch_id TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    FOREIGN KEY (owner_id) REFERENCES users (id) ON DELETE CASCADE
  )`,
  `CREATE INDEX IF NOT EXISTS idx_companies_tenant ON companies (tenant_id)`,
  `CREATE INDEX IF NOT EXISTS idx_companies_owner ON companies (owner_id)`,
  `CREATE INDEX IF NOT EXISTS idx_companies_owner_active ON companies (owner_id, active)`,
  `CREATE INDEX IF NOT EXISTS idx_companies_deleted_at ON companies (deleted_at)`,
  `CREATE INDEX IF NOT EXISTS idx_companies_tenant_deleted ON companies (tenant_id, deleted_at)`,
  `CREATE INDEX IF NOT EXISTS idx_companies_test_data ON companies (is_test_data, test_batch_id)`,

  `CREATE TABLE IF NOT EXISTS clients (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    owner_id TEXT NOT NULL,
    company_id TEXT NOT NULL,
    person_type TEXT DEFAULT 'PF',
    name TEXT NOT NULL,
    legal_name TEXT,
    document TEXT,
    whatsapp TEXT NOT NULL,
    email TEXT,
    address TEXT,
    notes TEXT,
    is_test_data INTEGER NOT NULL DEFAULT 0 CHECK (is_test_data IN (0, 1)),
    test_batch_id TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    FOREIGN KEY (owner_id) REFERENCES users (id) ON DELETE CASCADE,
    FOREIGN KEY (company_id) REFERENCES companies (id) ON DELETE CASCADE
  )`,
  `CREATE INDEX IF NOT EXISTS idx_clients_tenant ON clients (tenant_id)`,
  `CREATE INDEX IF NOT EXISTS idx_clients_owner ON clients (owner_id)`,
  `CREATE INDEX IF NOT EXISTS idx_clients_company ON clients (company_id)`,
  `CREATE INDEX IF NOT EXISTS idx_clients_tenant_company ON clients (tenant_id, company_id)`,
  `CREATE INDEX IF NOT EXISTS idx_clients_test_data ON clients (is_test_data, test_batch_id)`,

  `CREATE TABLE IF NOT EXISTS events (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    owner_id TEXT NOT NULL,
    company_id TEXT NOT NULL,
    client_id TEXT NOT NULL,
    title TEXT NOT NULL,
    event_type TEXT NOT NULL DEFAULT 'Evento',
    event_date TEXT NOT NULL,
    guests_count INTEGER NOT NULL DEFAULT 0 CHECK (guests_count >= 0),
    location TEXT NOT NULL,
    estimated_value REAL NOT NULL DEFAULT 0 CHECK (estimated_value >= 0),
    status TEXT NOT NULL DEFAULT 'ORCAMENTO' CHECK (status IN ('ORCAMENTO', 'CONFIRMADO', 'EM_PRODUCAO', 'CONCLUIDO', 'CANCELADO')),
    portal_token TEXT UNIQUE,
    guests_json TEXT NOT NULL DEFAULT '[]',
    is_test_data INTEGER NOT NULL DEFAULT 0 CHECK (is_test_data IN (0, 1)),
    test_batch_id TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    FOREIGN KEY (owner_id) REFERENCES users (id) ON DELETE CASCADE,
    FOREIGN KEY (company_id) REFERENCES companies (id) ON DELETE CASCADE,
    FOREIGN KEY (client_id) REFERENCES clients (id) ON DELETE RESTRICT
  )`,
  `CREATE INDEX IF NOT EXISTS idx_events_tenant ON events (tenant_id)`,
  `CREATE INDEX IF NOT EXISTS idx_events_owner ON events (owner_id)`,
  `CREATE INDEX IF NOT EXISTS idx_events_company ON events (company_id)`,
  `CREATE INDEX IF NOT EXISTS idx_events_tenant_company_date ON events (tenant_id, company_id, event_date)`,
  `CREATE INDEX IF NOT EXISTS idx_events_client ON events (client_id)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_events_portal_token ON events (portal_token) WHERE portal_token IS NOT NULL`,
  `CREATE INDEX IF NOT EXISTS idx_events_test_data ON events (is_test_data, test_batch_id)`,

  `CREATE TABLE IF NOT EXISTS charges (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    owner_id TEXT NOT NULL,
    company_id TEXT NOT NULL,
    event_id TEXT,
    client_id TEXT NOT NULL,
    description TEXT NOT NULL,
    amount_gross REAL NOT NULL CHECK (amount_gross >= 0),
    split_fee REAL NOT NULL DEFAULT 0 CHECK (split_fee >= 0),
    amount_net REAL NOT NULL CHECK (amount_net >= 0),
    method TEXT NOT NULL CHECK (method IN ('PIX', 'BOLETO', 'CARTAO')),
    due_date TEXT NOT NULL,
    paid_at TEXT,
    status TEXT NOT NULL DEFAULT 'PENDENTE' CHECK (status IN ('PENDENTE', 'PAGO', 'VENCIDO', 'CANCELADO')),
    gateway_charge_id TEXT,
    payment_link TEXT,
    pix_copy_paste TEXT,
    boleto_barcode TEXT,
    is_test_data INTEGER NOT NULL DEFAULT 0 CHECK (is_test_data IN (0, 1)),
    test_batch_id TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    FOREIGN KEY (owner_id) REFERENCES users (id) ON DELETE CASCADE,
    FOREIGN KEY (company_id) REFERENCES companies (id) ON DELETE CASCADE,
    FOREIGN KEY (event_id) REFERENCES events (id) ON DELETE SET NULL,
    FOREIGN KEY (client_id) REFERENCES clients (id) ON DELETE RESTRICT
  )`,
  `CREATE INDEX IF NOT EXISTS idx_charges_tenant ON charges (tenant_id)`,
  `CREATE INDEX IF NOT EXISTS idx_charges_owner ON charges (owner_id)`,
  `CREATE INDEX IF NOT EXISTS idx_charges_company ON charges (company_id)`,
  `CREATE INDEX IF NOT EXISTS idx_charges_tenant_company_status ON charges (tenant_id, company_id, status)`,
  `CREATE INDEX IF NOT EXISTS idx_charges_event ON charges (event_id)`,
  `CREATE INDEX IF NOT EXISTS idx_charges_due_date ON charges (company_id, due_date)`,
  `CREATE INDEX IF NOT EXISTS idx_charges_test_data ON charges (is_test_data, test_batch_id)`,

  `CREATE TABLE IF NOT EXISTS contracts (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    owner_id TEXT NOT NULL,
    company_id TEXT NOT NULL,
    event_id TEXT,
    client_id TEXT NOT NULL,
    code TEXT,
    title TEXT NOT NULL,
    content_html TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'RASCUNHO' CHECK (status IN ('RASCUNHO', 'AGUARDANDO_ASSINATURA', 'ASSINADO', 'CANCELADO')),
    sign_token TEXT UNIQUE,
    signed_at TEXT,
    signer_name TEXT,
    signer_cpf TEXT,
    signature_hash TEXT,
    signature_image_base64 TEXT,
    is_test_data INTEGER NOT NULL DEFAULT 0 CHECK (is_test_data IN (0, 1)),
    test_batch_id TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    FOREIGN KEY (owner_id) REFERENCES users (id) ON DELETE CASCADE,
    FOREIGN KEY (company_id) REFERENCES companies (id) ON DELETE CASCADE,
    FOREIGN KEY (event_id) REFERENCES events (id) ON DELETE SET NULL,
    FOREIGN KEY (client_id) REFERENCES clients (id) ON DELETE RESTRICT
  )`,
  `CREATE INDEX IF NOT EXISTS idx_contracts_tenant ON contracts (tenant_id)`,
  `CREATE INDEX IF NOT EXISTS idx_contracts_owner ON contracts (owner_id)`,
  `CREATE INDEX IF NOT EXISTS idx_contracts_company ON contracts (company_id)`,
  `CREATE INDEX IF NOT EXISTS idx_contracts_tenant_company ON contracts (tenant_id, company_id)`,
  `CREATE INDEX IF NOT EXISTS idx_contracts_event ON contracts (event_id)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_contracts_sign_token ON contracts (sign_token) WHERE sign_token IS NOT NULL`,
  `CREATE INDEX IF NOT EXISTS idx_contracts_test_data ON contracts (is_test_data, test_batch_id)`,

  `CREATE TABLE IF NOT EXISTS proposals (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    owner_id TEXT NOT NULL,
    company_id TEXT NOT NULL,
    code TEXT,
    lead_name TEXT NOT NULL,
    client_whatsapp TEXT,
    client_email TEXT,
    event_type TEXT NOT NULL DEFAULT 'Evento',
    event_date TEXT NOT NULL,
    event_venue TEXT,
    guests_count INTEGER NOT NULL DEFAULT 0 CHECK (guests_count >= 0),
    items_json TEXT NOT NULL DEFAULT '[]',
    payment_terms_json TEXT NOT NULL DEFAULT '{"depositPercent":30,"installments":3}',
    total_amount REAL NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
    status TEXT NOT NULL DEFAULT 'ENVIADA' CHECK (status IN ('RASCUNHO', 'ENVIADA', 'APROVADA', 'EXPIRADA')),
    public_token TEXT NOT NULL UNIQUE,
    approved_at TEXT,
    approved_event_id TEXT,
    is_test_data INTEGER NOT NULL DEFAULT 0 CHECK (is_test_data IN (0, 1)),
    test_batch_id TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    FOREIGN KEY (owner_id) REFERENCES users (id) ON DELETE CASCADE,
    FOREIGN KEY (company_id) REFERENCES companies (id) ON DELETE CASCADE,
    FOREIGN KEY (approved_event_id) REFERENCES events (id) ON DELETE SET NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_proposals_tenant ON proposals (tenant_id)`,
  `CREATE INDEX IF NOT EXISTS idx_proposals_owner ON proposals (owner_id)`,
  `CREATE INDEX IF NOT EXISTS idx_proposals_company ON proposals (company_id)`,
  `CREATE INDEX IF NOT EXISTS idx_proposals_tenant_company_status ON proposals (tenant_id, company_id, status)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_proposals_public_token ON proposals (public_token)`,
  `CREATE INDEX IF NOT EXISTS idx_proposals_test_data ON proposals (is_test_data, test_batch_id)`,

  `CREATE TABLE IF NOT EXISTS expenses (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    owner_id TEXT NOT NULL,
    company_id TEXT NOT NULL,
    event_id TEXT,
    type TEXT NOT NULL CHECK (type IN ('FIXA_EMPRESA', 'VARIAVEL_EVENTO')),
    category TEXT NOT NULL,
    description TEXT NOT NULL,
    supplier TEXT,
    amount REAL NOT NULL CHECK (amount >= 0),
    due_date TEXT NOT NULL,
    paid_at TEXT,
    status TEXT NOT NULL DEFAULT 'PENDENTE' CHECK (status IN ('PENDENTE', 'PAGO')),
    is_test_data INTEGER NOT NULL DEFAULT 0 CHECK (is_test_data IN (0, 1)),
    test_batch_id TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    FOREIGN KEY (owner_id) REFERENCES users (id) ON DELETE CASCADE,
    FOREIGN KEY (company_id) REFERENCES companies (id) ON DELETE CASCADE,
    FOREIGN KEY (event_id) REFERENCES events (id) ON DELETE SET NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_expenses_tenant ON expenses (tenant_id)`,
  `CREATE INDEX IF NOT EXISTS idx_expenses_owner ON expenses (owner_id)`,
  `CREATE INDEX IF NOT EXISTS idx_expenses_company ON expenses (company_id)`,
  `CREATE INDEX IF NOT EXISTS idx_expenses_tenant_company ON expenses (tenant_id, company_id)`,
  `CREATE INDEX IF NOT EXISTS idx_expenses_event ON expenses (event_id)`,
  `CREATE INDEX IF NOT EXISTS idx_expenses_test_data ON expenses (is_test_data, test_batch_id)`,

  `CREATE TABLE IF NOT EXISTS inventory_items (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    owner_id TEXT NOT NULL,
    company_id TEXT NOT NULL,
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    sku TEXT,
    total_quantity INTEGER NOT NULL DEFAULT 0 CHECK (total_quantity >= 0),
    replacement_cost REAL NOT NULL DEFAULT 0 CHECK (replacement_cost >= 0),
    condition_status TEXT NOT NULL DEFAULT 'OTIMO',
    notes TEXT,
    is_test_data INTEGER NOT NULL DEFAULT 0 CHECK (is_test_data IN (0, 1)),
    test_batch_id TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    FOREIGN KEY (owner_id) REFERENCES users (id) ON DELETE CASCADE,
    FOREIGN KEY (company_id) REFERENCES companies (id) ON DELETE CASCADE
  )`,
  `CREATE INDEX IF NOT EXISTS idx_inventory_tenant ON inventory_items (tenant_id)`,
  `CREATE INDEX IF NOT EXISTS idx_inventory_owner ON inventory_items (owner_id)`,
  `CREATE INDEX IF NOT EXISTS idx_inventory_company ON inventory_items (company_id)`,
  `CREATE INDEX IF NOT EXISTS idx_inventory_tenant_company ON inventory_items (tenant_id, company_id)`,
  `CREATE INDEX IF NOT EXISTS idx_inventory_test_data ON inventory_items (is_test_data, test_batch_id)`,

  `CREATE TABLE IF NOT EXISTS freelancers (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    owner_id TEXT NOT NULL,
    company_id TEXT NOT NULL,
    name TEXT NOT NULL,
    role_title TEXT NOT NULL,
    whatsapp TEXT NOT NULL,
    pix_key TEXT,
    daily_rate REAL NOT NULL DEFAULT 0 CHECK (daily_rate >= 0),
    rating REAL NOT NULL DEFAULT 5.0 CHECK (rating >= 0 AND rating <= 5),
    active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
    notes TEXT,
    is_test_data INTEGER NOT NULL DEFAULT 0 CHECK (is_test_data IN (0, 1)),
    test_batch_id TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    FOREIGN KEY (owner_id) REFERENCES users (id) ON DELETE CASCADE,
    FOREIGN KEY (company_id) REFERENCES companies (id) ON DELETE CASCADE
  )`,
  `CREATE INDEX IF NOT EXISTS idx_freelancers_tenant ON freelancers (tenant_id)`,
  `CREATE INDEX IF NOT EXISTS idx_freelancers_owner ON freelancers (owner_id)`,
  `CREATE INDEX IF NOT EXISTS idx_freelancers_company ON freelancers (company_id)`,
  `CREATE INDEX IF NOT EXISTS idx_freelancers_tenant_company ON freelancers (tenant_id, company_id)`,
  `CREATE INDEX IF NOT EXISTS idx_freelancers_test_data ON freelancers (is_test_data, test_batch_id)`,

  `CREATE TABLE IF NOT EXISTS mentorship_tasks (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    owner_id TEXT NOT NULL,
    company_id TEXT,
    pillar TEXT NOT NULL,
    title TEXT NOT NULL,
    due_label TEXT NOT NULL DEFAULT 'Em andamento',
    completed INTEGER NOT NULL DEFAULT 0 CHECK (completed IN (0, 1)),
    completed_at TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    FOREIGN KEY (owner_id) REFERENCES users (id) ON DELETE CASCADE,
    FOREIGN KEY (company_id) REFERENCES companies (id) ON DELETE SET NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_mentorship_tasks_tenant ON mentorship_tasks (tenant_id)`,
  `CREATE INDEX IF NOT EXISTS idx_mentorship_tasks_owner ON mentorship_tasks (owner_id)`,
  `CREATE INDEX IF NOT EXISTS idx_mentorship_tasks_company ON mentorship_tasks (company_id)`,
  `CREATE INDEX IF NOT EXISTS idx_mentorship_tasks_tenant_company ON mentorship_tasks (tenant_id, company_id)`,

  `CREATE TABLE IF NOT EXISTS admin_audit_logs (
    id TEXT PRIMARY KEY,
    actor_user_id TEXT NOT NULL,
    actor_email TEXT NOT NULL,
    actor_role TEXT NOT NULL,
    action TEXT NOT NULL,
    target_user_id TEXT,
    target_email TEXT,
    detail TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  )`,
  `CREATE INDEX IF NOT EXISTS idx_admin_audit_created ON admin_audit_logs (created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_admin_audit_actor ON admin_audit_logs (actor_user_id)`,
  `CREATE INDEX IF NOT EXISTS idx_admin_audit_target ON admin_audit_logs (target_user_id)`,

  `CREATE TABLE IF NOT EXISTS recovery_codes (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    code_hash TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
  )`,
  `CREATE INDEX IF NOT EXISTS idx_recovery_codes_user ON recovery_codes (user_id)`,

  `CREATE TABLE IF NOT EXISTS password_reset_tokens (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    expires_at TEXT NOT NULL,
    used_at TEXT,
    created_by_admin_id TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
  )`,
  `CREATE INDEX IF NOT EXISTS idx_reset_tokens_user ON password_reset_tokens (user_id)`,
  `CREATE INDEX IF NOT EXISTS idx_reset_tokens_hash ON password_reset_tokens (token_hash)`,

  `CREATE TABLE IF NOT EXISTS totp_challenges (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    expires_at TEXT NOT NULL,
    consumed_at TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
  )`,
  `CREATE INDEX IF NOT EXISTS idx_totp_challenges_user ON totp_challenges (user_id)`,

  `CREATE TABLE IF NOT EXISTS auth_rate_limits (
    bucket_key TEXT PRIMARY KEY,
    attempts INTEGER NOT NULL DEFAULT 0,
    window_started_at TEXT NOT NULL,
    locked_until TEXT,
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  )`,

  `CREATE TABLE IF NOT EXISTS robot_challenges (
    challenge_hash TEXT PRIMARY KEY,
    action TEXT NOT NULL,
    difficulty INTEGER NOT NULL,
    expires_at TEXT NOT NULL,
    ip_hash TEXT NOT NULL,
    ua_hash TEXT NOT NULL,
    used_at TEXT,
    issued_at_ms INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  )`,
  `CREATE INDEX IF NOT EXISTS idx_robot_challenges_expires ON robot_challenges (expires_at)`,

  `CREATE TABLE IF NOT EXISTS email_delivery_queue (
    id TEXT PRIMARY KEY,
    user_id TEXT,
    recipient_email TEXT NOT NULL,
    email_type TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('SENT', 'PENDING_CONFIG', 'FAILED')),
    detail TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  )`,
  `CREATE INDEX IF NOT EXISTS idx_email_delivery_created ON email_delivery_queue (created_at DESC)`,

  `CREATE TABLE IF NOT EXISTS trusted_devices (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    device_label TEXT NOT NULL,
    user_agent_hash TEXT,
    ip_hash TEXT,
    trust_mode TEXT NOT NULL CHECK (trust_mode IN ('30_days', 'permanent')),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    last_used_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    expires_at TEXT,
    revoked_at TEXT,
    FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
  )`,
  `CREATE INDEX IF NOT EXISTS idx_trusted_devices_user ON trusted_devices (user_id, revoked_at)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_trusted_devices_hash ON trusted_devices (token_hash)`,
];

let cachedBootstrapPromise: Promise<void> | null = null;
let cachedDbInstance: D1Database | null = null;
let cachedInitialAdminEnvValue: string | null = null;

async function getTableColumns(db: D1Database, tableName: string): Promise<Set<string>> {
  try {
    const res = await db.prepare(`PRAGMA table_info(${tableName})`).all<{ name?: string }>();
    return new Set(
      (res.results || [])
        .map((row) => (typeof row.name === 'string' ? row.name.toLowerCase() : ''))
        .filter(Boolean)
    );
  } catch {
    return new Set();
  }
}

/**
 * Safely migrates pre-existing D1 databases that were provisioned before
 * `tenant_id`, `token_version`, or `founder`/`master_admin` roles existed.
 */
async function migrateLegacySchemaIfNeeded(db: D1Database): Promise<void> {
  // 1. Check if `users` table has legacy CHECK constraint lacking 'founder' or 'master_admin'
  try {
    const meta = await db
      .prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users' LIMIT 1`)
      .first<{ sql?: string }>();

    const existingSql = meta?.sql || '';
    const userCols = await getTableColumns(db, 'users');

    if (
      existingSql &&
      (!existingSql.includes("'founder'") ||
        !existingSql.includes("'master_admin'") ||
        !existingSql.includes("'team_member'") ||
        !userCols.has('tenant_id'))
    ) {
      const hasTenant = userCols.has('tenant_id');
      const hasCompanyName = userCols.has('company_name');
      const hasCompanyType = userCols.has('company_type');
      const hasCityState = userCols.has('city_state');
      const hasTokenVersion = userCols.has('token_version');

      const hasTempExpires = userCols.has('temp_password_expires_at');
      const hasTempUsed = userCols.has('temp_password_used');
      const hasIsTest = userCols.has('is_test');
      const hasTotpSecret = userCols.has('totp_secret_enc');
      const hasTotpPending = userCols.has('totp_pending_enc');
      const hasTotpEnabled = userCols.has('totp_enabled');
      const hasTotpActivatedAt = userCols.has('totp_activated_at');
      const hasTotpLastStep = userCols.has('totp_last_step');
      const hasFailedAttempts = userCols.has('failed_login_attempts');
      const hasLockedUntil = userCols.has('login_locked_until');
      const hasLastResetSent = userCols.has('last_reset_email_sent_at');

      await db.batch([
        db.prepare(`PRAGMA foreign_keys = OFF`),
        db.prepare(`CREATE TABLE IF NOT EXISTS users_migrated (
          id TEXT PRIMARY KEY,
          tenant_id TEXT NOT NULL,
          name TEXT NOT NULL,
          email TEXT NOT NULL UNIQUE COLLATE NOCASE,
          password_hash TEXT NOT NULL,
          role TEXT NOT NULL DEFAULT 'client' CHECK (role IN ('founder', 'master_admin', 'client', 'team_member', 'staff', 'operacional', 'equipe', 'CLIENT', 'MENTOR_ADMIN', 'admin')),
          phone TEXT,
          company_name TEXT,
          company_type TEXT DEFAULT 'PJ',
          city_state TEXT,
          must_change_password INTEGER NOT NULL DEFAULT 1 CHECK (must_change_password IN (0, 1)),
          temp_password_expires_at TEXT,
          temp_password_used INTEGER NOT NULL DEFAULT 0 CHECK (temp_password_used IN (0, 1)),
          is_test INTEGER NOT NULL DEFAULT 0 CHECK (is_test IN (0, 1)),
          totp_secret_enc TEXT,
          totp_pending_enc TEXT,
          totp_enabled INTEGER NOT NULL DEFAULT 0 CHECK (totp_enabled IN (0, 1)),
          totp_activated_at TEXT,
          totp_last_step INTEGER,
          failed_login_attempts INTEGER NOT NULL DEFAULT 0,
          login_locked_until TEXT,
          last_reset_email_sent_at TEXT,
          active_modules_json TEXT NOT NULL DEFAULT '{"financeiro":false,"juridico":false,"comercial":false,"operacional":false,"equipe":false,"acervo":false}',
          subscription_status TEXT NOT NULL DEFAULT 'ATIVA' CHECK (subscription_status IN ('ATIVA', 'TRIAL', 'ATRASADA', 'SUSPENSA', 'PENDENTE_PRIMEIRO_ACESSO', 'CANCELADA')),
          plan_name TEXT NOT NULL DEFAULT 'Plano Aceleração BuffeTech',
          token_version INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
          updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
        )`),
        db.prepare(
          `INSERT OR REPLACE INTO users_migrated (
             id, tenant_id, name, email, password_hash, role, phone,
             company_name, company_type, city_state,
             must_change_password, temp_password_expires_at, temp_password_used, is_test,
             totp_secret_enc, totp_pending_enc, totp_enabled, totp_activated_at, totp_last_step,
             failed_login_attempts, login_locked_until, last_reset_email_sent_at,
             active_modules_json, subscription_status, plan_name,
             token_version, created_at, updated_at
           )
           SELECT
             id,
             ${hasTenant ? `COALESCE(NULLIF(tenant_id, ''), 'tenant-' || id)` : `CASE WHEN LOWER(email) = '${FOUNDER_EMAIL}' THEN '${FOUNDER_BOOTSTRAP_CONFIG.tenantId}' ELSE 'tenant-' || id END`},
             name,
             email,
             password_hash,
             CASE
               WHEN LOWER(email) = '${FOUNDER_EMAIL}' THEN 'founder'
               WHEN LOWER(role) IN ('admin', 'mentor_admin', 'master_admin') THEN 'master_admin'
               WHEN LOWER(role) IN ('team_member', 'staff', 'operacional', 'equipe') THEN 'team_member'
               ELSE 'client'
             END,
             phone,
             ${hasCompanyName ? 'company_name' : 'NULL'},
             ${hasCompanyType ? `COALESCE(company_type, 'PJ')` : `'PJ'`},
             ${hasCityState ? 'city_state' : 'NULL'},
             must_change_password,
             ${hasTempExpires ? 'temp_password_expires_at' : 'NULL'},
             ${hasTempUsed ? 'COALESCE(temp_password_used, 0)' : '0'},
             ${hasIsTest ? 'COALESCE(is_test, 0)' : '0'},
             ${hasTotpSecret ? 'totp_secret_enc' : 'NULL'},
             ${hasTotpPending ? 'totp_pending_enc' : 'NULL'},
             ${hasTotpEnabled ? 'COALESCE(totp_enabled, 0)' : '0'},
             ${hasTotpActivatedAt ? 'totp_activated_at' : 'NULL'},
             ${hasTotpLastStep ? 'totp_last_step' : 'NULL'},
             ${hasFailedAttempts ? 'COALESCE(failed_login_attempts, 0)' : '0'},
             ${hasLockedUntil ? 'login_locked_until' : 'NULL'},
             ${hasLastResetSent ? 'last_reset_email_sent_at' : 'NULL'},
             active_modules_json,
             subscription_status,
             plan_name,
             ${hasTokenVersion ? 'COALESCE(token_version, 1)' : '1'},
             created_at,
             updated_at
           FROM users`
        ),
        db.prepare(`DROP TABLE users`),
        db.prepare(`ALTER TABLE users_migrated RENAME TO users`),
        db.prepare(`CREATE INDEX IF NOT EXISTS idx_users_tenant ON users (tenant_id)`),
        db.prepare(`CREATE INDEX IF NOT EXISTS idx_users_role ON users (role)`),
        db.prepare(
          `CREATE INDEX IF NOT EXISTS idx_users_subscription_status ON users (subscription_status)`
        ),
        db.prepare(`PRAGMA foreign_keys = ON`),
      ]);
    } else if (userCols.size > 0) {
      if (!userCols.has('token_version')) {
        await db.prepare(`ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 1`).run();
      }
      if (!userCols.has('company_name')) {
        await db.prepare(`ALTER TABLE users ADD COLUMN company_name TEXT`).run();
      }
      if (!userCols.has('company_type')) {
        await db.prepare(`ALTER TABLE users ADD COLUMN company_type TEXT DEFAULT 'PJ'`).run();
      }
      if (!userCols.has('city_state')) {
        await db.prepare(`ALTER TABLE users ADD COLUMN city_state TEXT`).run();
      }
    }

    // Ensure all 2FA, temp password expiration, lockout, and test-account columns exist on `users`
    const refreshedCols = await getTableColumns(db, 'users');
    const authColumnAlters: Array<[string, string]> = [
      ['temp_password_expires_at', 'TEXT'],
      ['temp_password_used', 'INTEGER NOT NULL DEFAULT 0'],
      ['is_test', 'INTEGER NOT NULL DEFAULT 0'],
      ['test_expires_at', 'TEXT'],
      ['test_created_by', 'TEXT'],
      ['last_login_at', 'TEXT'],
      ['last_totp_verified_at', 'TEXT'],
      ['totp_secret_enc', 'TEXT'],
      ['totp_pending_enc', 'TEXT'],
      ['totp_enabled', 'INTEGER NOT NULL DEFAULT 0'],
      ['totp_activated_at', 'TEXT'],
      ['totp_last_step', 'INTEGER'],
      ['failed_login_attempts', 'INTEGER NOT NULL DEFAULT 0'],
      ['login_locked_until', 'TEXT'],
      ['last_reset_email_sent_at', 'TEXT'],
    ];
    for (const [col, def] of authColumnAlters) {
      if (refreshedCols.size > 0 && !refreshedCols.has(col)) {
        await db.prepare(`ALTER TABLE users ADD COLUMN ${col} ${def}`).run();
      }
    }
  } catch (err) {
    console.error('[BuffeTech D1 Users Migration Warning]', err instanceof Error ? err.message : err);
  }

  // 2. Ensure every business table has `tenant_id NOT NULL` + index and backfills any empty tenant_id
  for (const table of BUSINESS_TABLES_WITH_TENANT) {
    try {
      const cols = await getTableColumns(db, table);
      if (cols.size > 0 && !cols.has('tenant_id')) {
        await db.prepare(`ALTER TABLE ${table} ADD COLUMN tenant_id TEXT NOT NULL DEFAULT ''`).run();
        await db
          .prepare(
            `UPDATE ${table}
             SET tenant_id = COALESCE(
               (SELECT u.tenant_id FROM users u WHERE u.id = ${table}.owner_id LIMIT 1),
               'tenant-' || owner_id
             )
             WHERE tenant_id = '' OR tenant_id IS NULL`
          )
          .run();
        await db.prepare(`CREATE INDEX IF NOT EXISTS idx_${table}_tenant ON ${table} (tenant_id)`).run();
      }
    } catch (err) {
      console.error(
        `[BuffeTech D1 Migration Warning:${table}]`,
        err instanceof Error ? err.message : err
      );
    }
  }

  // 3. Ensure `companies` soft-delete & 30-day purge lifecycle columns exist on legacy D1 databases
  try {
    const companyCols = await getTableColumns(db, 'companies');
    const companyAlters: Array<[string, string]> = [
      ['deleted_at', 'TEXT'],
      ['deleted_by', 'TEXT'],
      ['purge_after', 'TEXT'],
      ['purged_at', 'TEXT'],
    ];
    for (const [col, def] of companyAlters) {
      if (companyCols.size > 0 && !companyCols.has(col)) {
        await db.prepare(`ALTER TABLE companies ADD COLUMN ${col} ${def}`).run();
      }
    }
  } catch (err) {
    console.error(
      '[BuffeTech D1 Companies Lifecycle Migration Warning]',
      err instanceof Error ? err.message : err
    );
  }

  // 4. Idempotent test-data marking columns (`is_test_data`, `test_batch_id`) across all domain tables
  //    plus PF/PJ distinction columns (`person_type`, `legal_name`, `address`) on `clients`
  const testDataTables = [
    'companies',
    'clients',
    'events',
    'charges',
    'contracts',
    'proposals',
    'expenses',
    'inventory_items',
    'freelancers',
  ] as const;

  for (const table of testDataTables) {
    try {
      const cols = await getTableColumns(db, table);
      if (cols.size > 0 && !cols.has('is_test_data')) {
        await db
          .prepare(`ALTER TABLE ${table} ADD COLUMN is_test_data INTEGER NOT NULL DEFAULT 0`)
          .run();
      }
      if (cols.size > 0 && !cols.has('test_batch_id')) {
        await db.prepare(`ALTER TABLE ${table} ADD COLUMN test_batch_id TEXT`).run();
      }
      await db
        .prepare(
          `CREATE INDEX IF NOT EXISTS idx_${table}_test_data ON ${table} (is_test_data, test_batch_id)`
        )
        .run();
    } catch (err) {
      console.error(
        `[BuffeTech D1 TestData Migration Warning:${table}]`,
        err instanceof Error ? err.message : err
      );
    }
  }

  try {
    const clientCols = await getTableColumns(db, 'clients');
    const clientAlters: Array<[string, string]> = [
      ['person_type', `TEXT DEFAULT 'PF'`],
      ['legal_name', 'TEXT'],
      ['address', 'TEXT'],
    ];
    for (const [col, def] of clientAlters) {
      if (clientCols.size > 0 && !clientCols.has(col)) {
        await db.prepare(`ALTER TABLE clients ADD COLUMN ${col} ${def}`).run();
      }
    }
  } catch (err) {
    console.error(
      '[BuffeTech D1 Clients PF/PJ Migration Warning]',
      err instanceof Error ? err.message : err
    );
  }
}

/**
 * Idempotently purges initial demo / placeholder records (`TESTE LTDA`, mock companies,
 * mock events, charges, contracts, leads) from D1 while strictly preserving
 * `willian.correia@buffetech.com.br`, real production accounts, and explicitly marked
 * PF/PJ admin validation batches (`is_test_data = 1`).
 */
async function cleanupLegacyDemoRecords(db: D1Database): Promise<void> {
  try {
    const demoCompanies = await db
      .prepare(
        `SELECT id FROM companies
         WHERE COALESCE(is_test_data, 0) = 0
           AND (
             UPPER(TRIM(COALESCE(legal_name, ''))) LIKE '%TESTE LTDA%'
             OR UPPER(TRIM(COALESCE(trade_name, ''))) LIKE '%TESTE LTDA%'
             OR id LIKE 'comp-mentor-%'
             OR id LIKE 'comp-demo-%'
             OR trade_name IN ('Casa Imperial Buffet (Modelo)', 'Linhares Private Dining (PF)')
           )`
      )
      .all<{ id: string }>();

    const companyIds = (demoCompanies.results || []).map((r) => r.id).filter(Boolean);
    for (const cid of companyIds) {
      await db.batch([
        db.prepare(`DELETE FROM charges WHERE company_id = ?`).bind(cid),
        db.prepare(`DELETE FROM expenses WHERE company_id = ?`).bind(cid),
        db.prepare(`DELETE FROM contracts WHERE company_id = ?`).bind(cid),
        db.prepare(`DELETE FROM proposals WHERE company_id = ?`).bind(cid),
        db.prepare(`DELETE FROM inventory_items WHERE company_id = ?`).bind(cid),
        db.prepare(`DELETE FROM freelancers WHERE company_id = ?`).bind(cid),
        db.prepare(`DELETE FROM mentorship_tasks WHERE company_id = ?`).bind(cid),
        db.prepare(`DELETE FROM events WHERE company_id = ?`).bind(cid),
        db.prepare(`DELETE FROM clients WHERE company_id = ?`).bind(cid),
        db.prepare(`DELETE FROM companies WHERE id = ?`).bind(cid),
      ]);
    }

    // Remove legacy demo accounts while strictly preserving Founder and Master Admin accounts
    await db
      .prepare(
        `DELETE FROM users
         WHERE (
           LOWER(email) IN (
             'carolina@casaimperialbuffet.com.br',
             'mentor@buffetech.com.br',
             'mentor@metodobel.com.br',
             'contato@buffetexemplo.com.br'
           )
           OR id LIKE 'usr-demo-%'
         )
         AND LOWER(email) NOT IN (?, ?)`
      )
      .bind(FOUNDER_EMAIL, DEFAULT_MASTER_ADMIN_EMAIL)
      .run();
  } catch (err) {
    console.error('[BuffeTech D1 Demo Cleanup Warning]', err instanceof Error ? err.message : err);
  }
}

async function runBootstrap(db: D1Database, env?: Env): Promise<void> {
  // 1. Ensure all tables exist first (without indexes yet, so legacy tables lacking `tenant_id` don't fail)
  const tableStatements = D1_SCHEMA_STATEMENTS.filter((sql) =>
    sql.trimStart().toUpperCase().startsWith('CREATE TABLE')
  );
  const indexStatements = D1_SCHEMA_STATEMENTS.filter((sql) =>
    !sql.trimStart().toUpperCase().startsWith('CREATE TABLE')
  );

  await db.batch(tableStatements.map((sql) => db.prepare(sql)));

  // 2. Migrate any legacy D1 tables to add `tenant_id`, `token_version`, and `founder`/`master_admin` roles
  await migrateLegacySchemaIfNeeded(db);

  // 3. Create all indexes now that `tenant_id` exists on every table
  await db.batch(indexStatements.map((sql) => db.prepare(sql)));

  // 4. Idempotently clean demo/placeholder records (`TESTE LTDA` and mock records)
  await cleanupLegacyDemoRecords(db);

  // 5. Guarantee Founder account (`willian.correia@buffetech.com.br`) idempotently.
  //    - Completed first access (`must_change_password = 0` AND `totp_enabled = 1` AND `totp_secret_enc` present):
  //      INITIAL_ADMIN_PASSWORD is 100% IGNORED — never read, compared, or written.
  //    - Incomplete first access awaiting initial password (`must_change_password = 1` AND `totp_enabled = 0`,
  //      or legacy non-PBKDF2 hash with `totp_enabled = 0`): if INITIAL_ADMIN_PASSWORD is present and does not
  //      match the stored hash (or temp flag is spent), align idempotently with audit log.
  //    - Missing account + INITIAL_ADMIN_PASSWORD set: one-time provision with mandatory password change & 2FA.
  //    - Missing account + INITIAL_ADMIN_PASSWORD absent: do NOT invent/seed known passwords; report pending in diagnostics.
  const founderCandidates = await db
    .prepare(
      `SELECT id, email, role, tenant_id, password_hash, must_change_password,
              temp_password_used, temp_password_expires_at, totp_enabled, totp_secret_enc
       FROM users
       WHERE LOWER(TRIM(email)) = ?
       ORDER BY totp_enabled DESC, CASE WHEN id = ? THEN 0 ELSE 1 END, created_at ASC`
    )
    .bind(FOUNDER_EMAIL, FOUNDER_BOOTSTRAP_CONFIG.id)
    .all<{
      id: string;
      email: string;
      role: string;
      tenant_id: string;
      password_hash: string;
      must_change_password: number;
      temp_password_used: number;
      temp_password_expires_at: string | null;
      totp_enabled: number;
      totp_secret_enc: string | null;
    }>();

  const existingFounder = (founderCandidates.results || [])[0] ?? null;

  if (existingFounder) {
    const founderNeedsMetadataFix =
      existingFounder.role !== 'founder' ||
      !existingFounder.tenant_id ||
      existingFounder.email !== FOUNDER_EMAIL;

    if (founderNeedsMetadataFix) {
      await db
        .prepare(
          `UPDATE users
           SET email = ?,
               role = 'founder',
               tenant_id = COALESCE(NULLIF(tenant_id, ''), ?),
               subscription_status = 'ATIVA',
               active_modules_json = ?,
               updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
           WHERE id = ?`
        )
        .bind(
          FOUNDER_EMAIL,
          FOUNDER_BOOTSTRAP_CONFIG.tenantId,
          FOUNDER_BOOTSTRAP_CONFIG.activeModulesJson,
          existingFounder.id
        )
        .run();
    }

    const founderFirstAccessCompleted =
      Number(existingFounder.must_change_password) === 0 &&
      Number(existingFounder.totp_enabled) === 1 &&
      Boolean(existingFounder.totp_secret_enc && existingFounder.totp_secret_enc.trim().length > 0);

    if (!founderFirstAccessCompleted) {
      const hasValidHash = isValidPbkdf2HashFormat(existingFounder.password_hash);
      const awaitingInitialPassword =
        (Number(existingFounder.must_change_password) === 1 &&
          Number(existingFounder.totp_enabled) === 0) ||
        (Number(existingFounder.totp_enabled) === 0 && !hasValidHash);

      if (awaitingInitialPassword) {
        const customInitialPassword =
          typeof env?.INITIAL_ADMIN_PASSWORD === 'string'
            ? env.INITIAL_ADMIN_PASSWORD.trim()
            : '';

        if (customInitialPassword) {
          const passwordAlreadyAligned =
            hasValidHash &&
            (await verifyPassword(customInitialPassword, existingFounder.password_hash));
          const needsInitialSync =
            !passwordAlreadyAligned ||
            Number(existingFounder.must_change_password) !== 1 ||
            Number(existingFounder.temp_password_used) !== 0 ||
            Boolean(existingFounder.temp_password_expires_at);

          if (needsInitialSync) {
            const alignedHash = await hashPassword(customInitialPassword);
            const updateResult = await db
              .prepare(
                `UPDATE users
                 SET password_hash = ?,
                     must_change_password = 1,
                     temp_password_used = 0,
                     temp_password_expires_at = NULL,
                     failed_login_attempts = 0,
                     login_locked_until = NULL,
                     updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                 WHERE id = ?
                   AND totp_enabled = 0`
              )
              .bind(alignedHash, existingFounder.id)
              .run();

            if (Number(updateResult.meta?.changes ?? 1) > 0) {
              await recordAdminAuditLog(db, {
                actorUserId: 'system-bootstrap',
                actorEmail: 'system@buffetech.com.br',
                actorRole: 'founder',
                action: 'FOUNDER_INITIAL_PASSWORD_ALIGNED',
                targetUserId: existingFounder.id,
                targetEmail: FOUNDER_EMAIL,
                detail:
                  'Senha inicial da conta fundadora alinhada de forma idempotente com INITIAL_ADMIN_PASSWORD enquanto o primeiro acesso permanece incompleto.',
              });
            }
          }
        } else if (!hasValidHash) {
          console.warn(
            '[BuffeTech Bootstrap] Conta fundadora incompleta sem senha inicial válida e INITIAL_ADMIN_PASSWORD ausente.'
          );
        }
      }
    }
  } else {
    const customInitialPassword =
      typeof env?.INITIAL_ADMIN_PASSWORD === 'string' ? env.INITIAL_ADMIN_PASSWORD.trim() : '';

    if (customInitialPassword) {
      const passwordHash = await hashPassword(customInitialPassword);
      await db
        .prepare(
          `INSERT OR IGNORE INTO users (
             id, tenant_id, name, email, password_hash, role,
             must_change_password, temp_password_used, totp_enabled,
             active_modules_json, subscription_status, plan_name, token_version
           ) VALUES (?, ?, ?, ?, ?, 'founder', 1, 0, 0, ?, ?, ?, 1)`
        )
        .bind(
          FOUNDER_BOOTSTRAP_CONFIG.id,
          FOUNDER_BOOTSTRAP_CONFIG.tenantId,
          FOUNDER_BOOTSTRAP_CONFIG.name,
          FOUNDER_BOOTSTRAP_CONFIG.email,
          passwordHash,
          FOUNDER_BOOTSTRAP_CONFIG.activeModulesJson,
          FOUNDER_BOOTSTRAP_CONFIG.subscriptionStatus,
          FOUNDER_BOOTSTRAP_CONFIG.planName
        )
        .run();
    } else {
      console.warn(
        '[BuffeTech Bootstrap] Conta fundadora ainda não provisionada: defina INITIAL_ADMIN_PASSWORD manualmente caso seja uma instalação nova.'
      );
    }
  }

  // 6. Provision default Master Admin (`adm.mestre@buffetech.com.br`) idempotently if absent and not deleted by Founder.
  //    - Existing account: NEVER touches password, must_change_password, 2FA or recovery codes via INITIAL_MASTER_ADMIN_PASSWORD.
  //    - Missing account + INITIAL_MASTER_ADMIN_PASSWORD set: one-time creation with must_change_password = 1 & totp_enabled = 0.
  //    - Missing account + INITIAL_MASTER_ADMIN_PASSWORD absent: do NOT create with generic/known password.
  const existingMasterAdmin = await db
    .prepare(
      `SELECT id, must_change_password, totp_enabled
       FROM users WHERE LOWER(TRIM(email)) = ? LIMIT 1`
    )
    .bind(MASTER_ADMIN_BOOTSTRAP_CONFIG.email)
    .first<{ id: string; must_change_password: number; totp_enabled: number }>();

  if (!existingMasterAdmin) {
    const deletedByFounder = await db
      .prepare(
        `SELECT id FROM admin_audit_logs
         WHERE action IN ('DELETE_MASTER_ADMIN', 'DELETE_USER')
           AND LOWER(COALESCE(target_email, '')) = ?
         LIMIT 1`
      )
      .bind(MASTER_ADMIN_BOOTSTRAP_CONFIG.email)
      .first<{ id: string }>();

    if (!deletedByFounder) {
      const customMasterPassword =
        typeof env?.INITIAL_MASTER_ADMIN_PASSWORD === 'string'
          ? env.INITIAL_MASTER_ADMIN_PASSWORD.trim()
          : '';

      if (customMasterPassword) {
        const masterPasswordHash = await hashPassword(customMasterPassword);
        await db
          .prepare(
            `INSERT OR IGNORE INTO users (
               id, tenant_id, name, email, password_hash, role,
               must_change_password, temp_password_used, totp_enabled,
               active_modules_json, subscription_status, plan_name, token_version
             ) VALUES (?, ?, ?, ?, ?, 'master_admin', 1, 0, 0, ?, ?, ?, 1)`
          )
          .bind(
            MASTER_ADMIN_BOOTSTRAP_CONFIG.id,
            MASTER_ADMIN_BOOTSTRAP_CONFIG.tenantId,
            MASTER_ADMIN_BOOTSTRAP_CONFIG.name,
            MASTER_ADMIN_BOOTSTRAP_CONFIG.email,
            masterPasswordHash,
            MASTER_ADMIN_BOOTSTRAP_CONFIG.activeModulesJson,
            MASTER_ADMIN_BOOTSTRAP_CONFIG.subscriptionStatus,
            MASTER_ADMIN_BOOTSTRAP_CONFIG.planName
          )
          .run();
      } else {
        console.warn(
          '[BuffeTech Bootstrap] Conta adm.mestre ainda não provisionada: defina INITIAL_MASTER_ADMIN_PASSWORD manualmente se desejar criá-la na inicialização.'
        );
      }
    }
  }
}

/**
 * Idempotently initializes the Cloudflare D1 schema, enforces multi-tenant `tenant_id`,
 * purges legacy demo records (`TESTE LTDA`), and guarantees the `founder` account.
 */
export async function bootstrapDatabase(db: D1Database, env?: Env): Promise<void> {
  const currentInitialAdminEnvValue =
    typeof env?.INITIAL_ADMIN_PASSWORD === 'string' ? env.INITIAL_ADMIN_PASSWORD.trim() : '';

  if (
    cachedBootstrapPromise &&
    cachedDbInstance === db &&
    cachedInitialAdminEnvValue === currentInitialAdminEnvValue
  ) {
    return cachedBootstrapPromise;
  }

  cachedDbInstance = db;
  cachedInitialAdminEnvValue = currentInitialAdminEnvValue;
  cachedBootstrapPromise = runBootstrap(db, env).catch((err) => {
    cachedBootstrapPromise = null;
    cachedDbInstance = null;
    cachedInitialAdminEnvValue = null;
    throw err;
  });

  return cachedBootstrapPromise;
}

export async function recordAdminAuditLog(
  db: D1Database,
  entry: {
    actorUserId: string;
    actorEmail: string;
    actorRole: string;
    action: string;
    targetUserId?: string | null;
    targetEmail?: string | null;
    detail: string;
  }
): Promise<void> {
  try {
    const id = generateSecureToken('aud', 9);
    await db
      .prepare(
        `INSERT INTO admin_audit_logs (
           id, actor_user_id, actor_email, actor_role, action,
           target_user_id, target_email, detail
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        entry.actorUserId,
        entry.actorEmail,
        entry.actorRole,
        entry.action,
        entry.targetUserId ?? null,
        entry.targetEmail ?? null,
        entry.detail.slice(0, 500)
      )
      .run();
  } catch (err) {
    console.error('[BuffeTech Audit Log Error]', err instanceof Error ? err.message : err);
  }
}

export async function recordEmailDeliveryStatus(
  db: D1Database,
  entry: {
    userId?: string | null;
    recipientEmail: string;
    emailType: string;
    status: 'SENT' | 'PENDING_CONFIG' | 'FAILED';
    detail: string;
  }
): Promise<void> {
  try {
    const id = generateSecureToken('eml', 9);
    await db
      .prepare(
        `INSERT INTO email_delivery_queue (
           id, user_id, recipient_email, email_type, status, detail
         ) VALUES (?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        entry.userId ?? null,
        entry.recipientEmail,
        entry.emailType,
        entry.status,
        entry.detail.slice(0, 500)
      )
      .run();
  } catch (err) {
    console.error('[BuffeTech Email Log Error]', err instanceof Error ? err.message : err);
  }
}

/**
 * Clears the isolate-level bootstrap cache (intended for automated tests).
 */
export function resetBootstrapCacheForTests(): void {
  cachedBootstrapPromise = null;
  cachedDbInstance = null;
  cachedInitialAdminEnvValue = null;
}
