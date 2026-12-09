/**
 * Idempotent Cloudflare D1 Auto-Initialization & Initial Admin Bootstrapper.
 *
 * Runs automatically on API startup/auth requests with zero external CLI/PowerShell setup:
 *   1. Creates all BuffeTech D1 tables and indexes (`CREATE TABLE/INDEX IF NOT EXISTS`).
 *   2. Checks if the `users` table is empty. If so, provisions the initial administrator
 *      account (`willian.correia@buffetech.com.br`) using a Web Crypto PBKDF2-SHA-256 hash.
 *
 * 100% Edge-Native — zero Node.js module imports.
 */

import { hashPassword } from './crypto';
import type { D1Database, Env } from './types';

// Precomputed PBKDF2-SHA-256 (100,000 iterations) hash for initial admin bootstrap.
// Can be overridden via Cloudflare Pages Secret `INITIAL_ADMIN_PASSWORD`.
const DEFAULT_INITIAL_ADMIN_PASSWORD_HASH =
  'pbkdf2_sha256$100000$s7tXJU2Q2AtWBrXgktDLEg$YO76OS5NJEdV85W8uCgRA_q36EiwNDciuD-tZThzFQA';

const INITIAL_ADMIN_CONFIG = {
  id: 'usr-admin-william',
  name: 'William',
  email: 'willian.correia@buffetech.com.br',
  role: 'admin',
  activeModulesJson: JSON.stringify([
    'finance',
    'juridical',
    'crm',
    'operations',
    'inventory',
    'mentorship',
  ]),
  subscriptionStatus: 'ATIVA',
  planName: 'Torre Super Admin BuffeTech',
} as const;

export const D1_SCHEMA_STATEMENTS: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'CLIENT' CHECK (role IN ('CLIENT', 'MENTOR_ADMIN', 'admin')),
    phone TEXT,
    must_change_password INTEGER NOT NULL DEFAULT 1 CHECK (must_change_password IN (0, 1)),
    active_modules_json TEXT NOT NULL DEFAULT '{"financeiro":false,"juridico":false,"comercial":false,"operacional":false,"equipe":false,"acervo":false}',
    subscription_status TEXT NOT NULL DEFAULT 'ATIVA' CHECK (subscription_status IN ('ATIVA', 'TRIAL', 'ATRASADA', 'SUSPENSA', 'PENDENTE_PRIMEIRO_ACESSO', 'CANCELADA')),
    plan_name TEXT NOT NULL DEFAULT 'Plano Aceleração BuffeTech',
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  )`,
  `CREATE INDEX IF NOT EXISTS idx_users_role ON users (role)`,
  `CREATE INDEX IF NOT EXISTS idx_users_subscription_status ON users (subscription_status)`,

  `CREATE TABLE IF NOT EXISTS companies (
    id TEXT PRIMARY KEY,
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
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    FOREIGN KEY (owner_id) REFERENCES users (id) ON DELETE CASCADE
  )`,
  `CREATE INDEX IF NOT EXISTS idx_companies_owner ON companies (owner_id)`,
  `CREATE INDEX IF NOT EXISTS idx_companies_owner_active ON companies (owner_id, active)`,

  `CREATE TABLE IF NOT EXISTS clients (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL,
    company_id TEXT NOT NULL,
    name TEXT NOT NULL,
    document TEXT,
    whatsapp TEXT NOT NULL,
    email TEXT,
    notes TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    FOREIGN KEY (owner_id) REFERENCES users (id) ON DELETE CASCADE,
    FOREIGN KEY (company_id) REFERENCES companies (id) ON DELETE CASCADE
  )`,
  `CREATE INDEX IF NOT EXISTS idx_clients_owner ON clients (owner_id)`,
  `CREATE INDEX IF NOT EXISTS idx_clients_company ON clients (company_id)`,
  `CREATE INDEX IF NOT EXISTS idx_clients_owner_company ON clients (owner_id, company_id)`,

  `CREATE TABLE IF NOT EXISTS events (
    id TEXT PRIMARY KEY,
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
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    FOREIGN KEY (owner_id) REFERENCES users (id) ON DELETE CASCADE,
    FOREIGN KEY (company_id) REFERENCES companies (id) ON DELETE CASCADE,
    FOREIGN KEY (client_id) REFERENCES clients (id) ON DELETE RESTRICT
  )`,
  `CREATE INDEX IF NOT EXISTS idx_events_owner ON events (owner_id)`,
  `CREATE INDEX IF NOT EXISTS idx_events_company ON events (company_id)`,
  `CREATE INDEX IF NOT EXISTS idx_events_owner_company_date ON events (owner_id, company_id, event_date)`,
  `CREATE INDEX IF NOT EXISTS idx_events_client ON events (client_id)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_events_portal_token ON events (portal_token) WHERE portal_token IS NOT NULL`,

  `CREATE TABLE IF NOT EXISTS charges (
    id TEXT PRIMARY KEY,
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
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    FOREIGN KEY (owner_id) REFERENCES users (id) ON DELETE CASCADE,
    FOREIGN KEY (company_id) REFERENCES companies (id) ON DELETE CASCADE,
    FOREIGN KEY (event_id) REFERENCES events (id) ON DELETE SET NULL,
    FOREIGN KEY (client_id) REFERENCES clients (id) ON DELETE RESTRICT
  )`,
  `CREATE INDEX IF NOT EXISTS idx_charges_owner ON charges (owner_id)`,
  `CREATE INDEX IF NOT EXISTS idx_charges_company ON charges (company_id)`,
  `CREATE INDEX IF NOT EXISTS idx_charges_owner_company_status ON charges (owner_id, company_id, status)`,
  `CREATE INDEX IF NOT EXISTS idx_charges_event ON charges (event_id)`,
  `CREATE INDEX IF NOT EXISTS idx_charges_due_date ON charges (company_id, due_date)`,

  `CREATE TABLE IF NOT EXISTS contracts (
    id TEXT PRIMARY KEY,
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
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    FOREIGN KEY (owner_id) REFERENCES users (id) ON DELETE CASCADE,
    FOREIGN KEY (company_id) REFERENCES companies (id) ON DELETE CASCADE,
    FOREIGN KEY (event_id) REFERENCES events (id) ON DELETE SET NULL,
    FOREIGN KEY (client_id) REFERENCES clients (id) ON DELETE RESTRICT
  )`,
  `CREATE INDEX IF NOT EXISTS idx_contracts_owner ON contracts (owner_id)`,
  `CREATE INDEX IF NOT EXISTS idx_contracts_company ON contracts (company_id)`,
  `CREATE INDEX IF NOT EXISTS idx_contracts_owner_company ON contracts (owner_id, company_id)`,
  `CREATE INDEX IF NOT EXISTS idx_contracts_event ON contracts (event_id)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_contracts_sign_token ON contracts (sign_token) WHERE sign_token IS NOT NULL`,

  `CREATE TABLE IF NOT EXISTS proposals (
    id TEXT PRIMARY KEY,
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
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    FOREIGN KEY (owner_id) REFERENCES users (id) ON DELETE CASCADE,
    FOREIGN KEY (company_id) REFERENCES companies (id) ON DELETE CASCADE,
    FOREIGN KEY (approved_event_id) REFERENCES events (id) ON DELETE SET NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_proposals_owner ON proposals (owner_id)`,
  `CREATE INDEX IF NOT EXISTS idx_proposals_company ON proposals (company_id)`,
  `CREATE INDEX IF NOT EXISTS idx_proposals_owner_company_status ON proposals (owner_id, company_id, status)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_proposals_public_token ON proposals (public_token)`,

  `CREATE TABLE IF NOT EXISTS expenses (
    id TEXT PRIMARY KEY,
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
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    FOREIGN KEY (owner_id) REFERENCES users (id) ON DELETE CASCADE,
    FOREIGN KEY (company_id) REFERENCES companies (id) ON DELETE CASCADE,
    FOREIGN KEY (event_id) REFERENCES events (id) ON DELETE SET NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_expenses_owner ON expenses (owner_id)`,
  `CREATE INDEX IF NOT EXISTS idx_expenses_company ON expenses (company_id)`,
  `CREATE INDEX IF NOT EXISTS idx_expenses_owner_company ON expenses (owner_id, company_id)`,
  `CREATE INDEX IF NOT EXISTS idx_expenses_event ON expenses (event_id)`,

  `CREATE TABLE IF NOT EXISTS inventory_items (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL,
    company_id TEXT NOT NULL,
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    sku TEXT,
    total_quantity INTEGER NOT NULL DEFAULT 0 CHECK (total_quantity >= 0),
    replacement_cost REAL NOT NULL DEFAULT 0 CHECK (replacement_cost >= 0),
    condition_status TEXT NOT NULL DEFAULT 'OTIMO',
    notes TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    FOREIGN KEY (owner_id) REFERENCES users (id) ON DELETE CASCADE,
    FOREIGN KEY (company_id) REFERENCES companies (id) ON DELETE CASCADE
  )`,
  `CREATE INDEX IF NOT EXISTS idx_inventory_owner ON inventory_items (owner_id)`,
  `CREATE INDEX IF NOT EXISTS idx_inventory_company ON inventory_items (company_id)`,
  `CREATE INDEX IF NOT EXISTS idx_inventory_owner_company ON inventory_items (owner_id, company_id)`,

  `CREATE TABLE IF NOT EXISTS freelancers (
    id TEXT PRIMARY KEY,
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
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    FOREIGN KEY (owner_id) REFERENCES users (id) ON DELETE CASCADE,
    FOREIGN KEY (company_id) REFERENCES companies (id) ON DELETE CASCADE
  )`,
  `CREATE INDEX IF NOT EXISTS idx_freelancers_owner ON freelancers (owner_id)`,
  `CREATE INDEX IF NOT EXISTS idx_freelancers_company ON freelancers (company_id)`,
  `CREATE INDEX IF NOT EXISTS idx_freelancers_owner_company ON freelancers (owner_id, company_id)`,

  `CREATE TABLE IF NOT EXISTS mentorship_tasks (
    id TEXT PRIMARY KEY,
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
  `CREATE INDEX IF NOT EXISTS idx_mentorship_tasks_owner ON mentorship_tasks (owner_id)`,
  `CREATE INDEX IF NOT EXISTS idx_mentorship_tasks_company ON mentorship_tasks (company_id)`,
  `CREATE INDEX IF NOT EXISTS idx_mentorship_tasks_owner_company ON mentorship_tasks (owner_id, company_id)`,
];

let cachedBootstrapPromise: Promise<void> | null = null;
let cachedDbInstance: D1Database | null = null;

async function runBootstrap(db: D1Database, env?: Env): Promise<void> {
  // 1. Ensure all tables and indexes exist in D1 (idempotent)
  const preparedStatements = D1_SCHEMA_STATEMENTS.map((sql) => db.prepare(sql));
  await db.batch(preparedStatements);

  // 2. Seed initial administrator only if `users` table is completely empty
  const countRow = await db
    .prepare('SELECT COUNT(*) AS total FROM users')
    .first<{ total?: number | string }>();

  const totalUsers = Number(countRow?.total ?? 0);
  if (totalUsers === 0) {
    const customInitialPassword =
      typeof env?.INITIAL_ADMIN_PASSWORD === 'string' ? env.INITIAL_ADMIN_PASSWORD.trim() : '';
    const passwordHash = customInitialPassword
      ? await hashPassword(customInitialPassword)
      : DEFAULT_INITIAL_ADMIN_PASSWORD_HASH;

    await db
      .prepare(
        `INSERT OR IGNORE INTO users (
           id, name, email, password_hash, role, must_change_password,
           active_modules_json, subscription_status, plan_name
         ) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?)`
      )
      .bind(
        INITIAL_ADMIN_CONFIG.id,
        INITIAL_ADMIN_CONFIG.name,
        INITIAL_ADMIN_CONFIG.email,
        passwordHash,
        INITIAL_ADMIN_CONFIG.role,
        INITIAL_ADMIN_CONFIG.activeModulesJson,
        INITIAL_ADMIN_CONFIG.subscriptionStatus,
        INITIAL_ADMIN_CONFIG.planName
      )
      .run();
  }
}

/**
 * Idempotently initializes the Cloudflare D1 schema and seeds the initial admin user
 * if the database is empty. Uses single-flight caching per Worker isolate and clears
 * the cache on error so transient D1 hiccups recover automatically.
 */
export async function bootstrapDatabase(db: D1Database, env?: Env): Promise<void> {
  if (cachedBootstrapPromise && cachedDbInstance === db) {
    return cachedBootstrapPromise;
  }

  cachedDbInstance = db;
  cachedBootstrapPromise = runBootstrap(db, env).catch((err) => {
    cachedBootstrapPromise = null;
    cachedDbInstance = null;
    throw err;
  });

  return cachedBootstrapPromise;
}

/**
 * Clears the isolate-level bootstrap cache (intended for automated tests).
 */
export function resetBootstrapCacheForTests(): void {
  cachedBootstrapPromise = null;
  cachedDbInstance = null;
}
