-- =============================================================================
-- BuffeTech — Cloudflare D1 (SQLite) Relational Schema
-- Multi-tenant architecture isolated by `owner_id` and `company_id`
-- Apply via: wrangler d1 execute buffetech-db --file=./cloudflare/schema.sql
-- =============================================================================

PRAGMA foreign_keys = ON;

-- -----------------------------------------------------------------------------
-- 1. Users (Subscribers & Mentor Super Admins)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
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
);

CREATE INDEX IF NOT EXISTS idx_users_role ON users (role);
CREATE INDEX IF NOT EXISTS idx_users_subscription_status ON users (subscription_status);

-- -----------------------------------------------------------------------------
-- 2. Companies (Multi-company PF / PJ per Owner)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS companies (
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
);

CREATE INDEX IF NOT EXISTS idx_companies_owner ON companies (owner_id);
CREATE INDEX IF NOT EXISTS idx_companies_owner_active ON companies (owner_id, active);

-- -----------------------------------------------------------------------------
-- 3. Clients (Final Buffet Customers scoped by owner_id + company_id)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS clients (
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
);

CREATE INDEX IF NOT EXISTS idx_clients_owner ON clients (owner_id);
CREATE INDEX IF NOT EXISTS idx_clients_company ON clients (company_id);
CREATE INDEX IF NOT EXISTS idx_clients_owner_company ON clients (owner_id, company_id);

-- -----------------------------------------------------------------------------
-- 4. Events (Includes unique portal_token for public Client Portal access)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS events (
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
);

CREATE INDEX IF NOT EXISTS idx_events_owner ON events (owner_id);
CREATE INDEX IF NOT EXISTS idx_events_company ON events (company_id);
CREATE INDEX IF NOT EXISTS idx_events_owner_company_date ON events (owner_id, company_id, event_date);
CREATE INDEX IF NOT EXISTS idx_events_client ON events (client_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_events_portal_token ON events (portal_token) WHERE portal_token IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 5. Charges (BuffeTech Pay Split Billing)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS charges (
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
);

CREATE INDEX IF NOT EXISTS idx_charges_owner ON charges (owner_id);
CREATE INDEX IF NOT EXISTS idx_charges_company ON charges (company_id);
CREATE INDEX IF NOT EXISTS idx_charges_owner_company_status ON charges (owner_id, company_id, status);
CREATE INDEX IF NOT EXISTS idx_charges_event ON charges (event_id);
CREATE INDEX IF NOT EXISTS idx_charges_due_date ON charges (company_id, due_date);

-- -----------------------------------------------------------------------------
-- 6. Contracts & Addenda (Legal Shield & Public E-Signature via sign_token)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS contracts (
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
);

CREATE INDEX IF NOT EXISTS idx_contracts_owner ON contracts (owner_id);
CREATE INDEX IF NOT EXISTS idx_contracts_company ON contracts (company_id);
CREATE INDEX IF NOT EXISTS idx_contracts_owner_company ON contracts (owner_id, company_id);
CREATE INDEX IF NOT EXISTS idx_contracts_event ON contracts (event_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_contracts_sign_token ON contracts (sign_token) WHERE sign_token IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 7. Commercial Proposals (Public Interactive Link via public_token)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS proposals (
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
);

CREATE INDEX IF NOT EXISTS idx_proposals_owner ON proposals (owner_id);
CREATE INDEX IF NOT EXISTS idx_proposals_company ON proposals (company_id);
CREATE INDEX IF NOT EXISTS idx_proposals_owner_company_status ON proposals (owner_id, company_id, status);
CREATE UNIQUE INDEX IF NOT EXISTS idx_proposals_public_token ON proposals (public_token);

-- -----------------------------------------------------------------------------
-- 8. Expenses (Fixed Company Costs & Event Direct Costs)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS expenses (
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
);

CREATE INDEX IF NOT EXISTS idx_expenses_owner ON expenses (owner_id);
CREATE INDEX IF NOT EXISTS idx_expenses_company ON expenses (company_id);
CREATE INDEX IF NOT EXISTS idx_expenses_owner_company ON expenses (owner_id, company_id);
CREATE INDEX IF NOT EXISTS idx_expenses_event ON expenses (event_id);

-- -----------------------------------------------------------------------------
-- 9. Inventory Items (Acervo & Estoque Patrimonial)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS inventory_items (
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
);

CREATE INDEX IF NOT EXISTS idx_inventory_owner ON inventory_items (owner_id);
CREATE INDEX IF NOT EXISTS idx_inventory_company ON inventory_items (company_id);
CREATE INDEX IF NOT EXISTS idx_inventory_owner_company ON inventory_items (owner_id, company_id);

-- -----------------------------------------------------------------------------
-- 10. Freelancers (Equipe & Brigada de Eventos)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS freelancers (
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
);

CREATE INDEX IF NOT EXISTS idx_freelancers_owner ON freelancers (owner_id);
CREATE INDEX IF NOT EXISTS idx_freelancers_company ON freelancers (company_id);
CREATE INDEX IF NOT EXISTS idx_freelancers_owner_company ON freelancers (owner_id, company_id);

-- -----------------------------------------------------------------------------
-- 11. Mentorship Tasks (Plano de Ação da Mentoria BuffeTech)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS mentorship_tasks (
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
);

CREATE INDEX IF NOT EXISTS idx_mentorship_tasks_owner ON mentorship_tasks (owner_id);
CREATE INDEX IF NOT EXISTS idx_mentorship_tasks_company ON mentorship_tasks (company_id);
CREATE INDEX IF NOT EXISTS idx_mentorship_tasks_owner_company ON mentorship_tasks (owner_id, company_id);
