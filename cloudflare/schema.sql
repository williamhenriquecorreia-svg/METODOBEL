-- =============================================================================
-- BuffeTech — Cloudflare D1 (SQLite) Multi-Tenant Production Schema
-- Strict tenant isolation via `tenant_id NOT NULL` across all business tables
-- Role hierarchy: `founder` (Creator, immutable) > `master_admin` > `client`
-- =============================================================================

PRAGMA foreign_keys = ON;

-- -----------------------------------------------------------------------------
-- 1. Users (Founder, Master Admins & Buffet Subscribers)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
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
);

CREATE INDEX IF NOT EXISTS idx_users_tenant ON users (tenant_id);
CREATE INDEX IF NOT EXISTS idx_users_role ON users (role);
CREATE INDEX IF NOT EXISTS idx_users_subscription_status ON users (subscription_status);

-- -----------------------------------------------------------------------------
-- 2. Companies (Multi-company PF / PJ isolated by tenant_id)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS companies (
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
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  FOREIGN KEY (owner_id) REFERENCES users (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_companies_tenant ON companies (tenant_id);
CREATE INDEX IF NOT EXISTS idx_companies_owner ON companies (owner_id);
CREATE INDEX IF NOT EXISTS idx_companies_owner_active ON companies (owner_id, active);
CREATE INDEX IF NOT EXISTS idx_companies_deleted_at ON companies (deleted_at);
CREATE INDEX IF NOT EXISTS idx_companies_tenant_deleted ON companies (tenant_id, deleted_at);

-- -----------------------------------------------------------------------------
-- 3. Clients (Final Buffet Customers isolated by tenant_id + company_id)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS clients (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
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

CREATE INDEX IF NOT EXISTS idx_clients_tenant ON clients (tenant_id);
CREATE INDEX IF NOT EXISTS idx_clients_owner ON clients (owner_id);
CREATE INDEX IF NOT EXISTS idx_clients_company ON clients (company_id);
CREATE INDEX IF NOT EXISTS idx_clients_tenant_company ON clients (tenant_id, company_id);

-- -----------------------------------------------------------------------------
-- 4. Events (Includes unique portal_token for public Client Portal access)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS events (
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
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  FOREIGN KEY (owner_id) REFERENCES users (id) ON DELETE CASCADE,
  FOREIGN KEY (company_id) REFERENCES companies (id) ON DELETE CASCADE,
  FOREIGN KEY (client_id) REFERENCES clients (id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_events_tenant ON events (tenant_id);
CREATE INDEX IF NOT EXISTS idx_events_owner ON events (owner_id);
CREATE INDEX IF NOT EXISTS idx_events_company ON events (company_id);
CREATE INDEX IF NOT EXISTS idx_events_tenant_company_date ON events (tenant_id, company_id, event_date);
CREATE INDEX IF NOT EXISTS idx_events_client ON events (client_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_events_portal_token ON events (portal_token) WHERE portal_token IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 5. Charges (BuffeTech Pay Split Billing isolated by tenant_id)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS charges (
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
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  FOREIGN KEY (owner_id) REFERENCES users (id) ON DELETE CASCADE,
  FOREIGN KEY (company_id) REFERENCES companies (id) ON DELETE CASCADE,
  FOREIGN KEY (event_id) REFERENCES events (id) ON DELETE SET NULL,
  FOREIGN KEY (client_id) REFERENCES clients (id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_charges_tenant ON charges (tenant_id);
CREATE INDEX IF NOT EXISTS idx_charges_owner ON charges (owner_id);
CREATE INDEX IF NOT EXISTS idx_charges_company ON charges (company_id);
CREATE INDEX IF NOT EXISTS idx_charges_tenant_company_status ON charges (tenant_id, company_id, status);
CREATE INDEX IF NOT EXISTS idx_charges_event ON charges (event_id);
CREATE INDEX IF NOT EXISTS idx_charges_due_date ON charges (company_id, due_date);

-- -----------------------------------------------------------------------------
-- 6. Contracts & Addenda (Legal Shield & Public E-Signature via sign_token)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS contracts (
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
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  FOREIGN KEY (owner_id) REFERENCES users (id) ON DELETE CASCADE,
  FOREIGN KEY (company_id) REFERENCES companies (id) ON DELETE CASCADE,
  FOREIGN KEY (event_id) REFERENCES events (id) ON DELETE SET NULL,
  FOREIGN KEY (client_id) REFERENCES clients (id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_contracts_tenant ON contracts (tenant_id);
CREATE INDEX IF NOT EXISTS idx_contracts_owner ON contracts (owner_id);
CREATE INDEX IF NOT EXISTS idx_contracts_company ON contracts (company_id);
CREATE INDEX IF NOT EXISTS idx_contracts_tenant_company ON contracts (tenant_id, company_id);
CREATE INDEX IF NOT EXISTS idx_contracts_event ON contracts (event_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_contracts_sign_token ON contracts (sign_token) WHERE sign_token IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 7. Commercial Proposals (Public Interactive Link via public_token)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS proposals (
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
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  FOREIGN KEY (owner_id) REFERENCES users (id) ON DELETE CASCADE,
  FOREIGN KEY (company_id) REFERENCES companies (id) ON DELETE CASCADE,
  FOREIGN KEY (approved_event_id) REFERENCES events (id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_proposals_tenant ON proposals (tenant_id);
CREATE INDEX IF NOT EXISTS idx_proposals_owner ON proposals (owner_id);
CREATE INDEX IF NOT EXISTS idx_proposals_company ON proposals (company_id);
CREATE INDEX IF NOT EXISTS idx_proposals_tenant_company_status ON proposals (tenant_id, company_id, status);
CREATE UNIQUE INDEX IF NOT EXISTS idx_proposals_public_token ON proposals (public_token);

-- -----------------------------------------------------------------------------
-- 8. Expenses (Fixed Company Costs & Event Direct Costs isolated by tenant_id)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS expenses (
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
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  FOREIGN KEY (owner_id) REFERENCES users (id) ON DELETE CASCADE,
  FOREIGN KEY (company_id) REFERENCES companies (id) ON DELETE CASCADE,
  FOREIGN KEY (event_id) REFERENCES events (id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_expenses_tenant ON expenses (tenant_id);
CREATE INDEX IF NOT EXISTS idx_expenses_owner ON expenses (owner_id);
CREATE INDEX IF NOT EXISTS idx_expenses_company ON expenses (company_id);
CREATE INDEX IF NOT EXISTS idx_expenses_tenant_company ON expenses (tenant_id, company_id);
CREATE INDEX IF NOT EXISTS idx_expenses_event ON expenses (event_id);

-- -----------------------------------------------------------------------------
-- 9. Inventory Items (Acervo & Estoque Patrimonial isolated by tenant_id)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS inventory_items (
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
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  FOREIGN KEY (owner_id) REFERENCES users (id) ON DELETE CASCADE,
  FOREIGN KEY (company_id) REFERENCES companies (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_inventory_tenant ON inventory_items (tenant_id);
CREATE INDEX IF NOT EXISTS idx_inventory_owner ON inventory_items (owner_id);
CREATE INDEX IF NOT EXISTS idx_inventory_company ON inventory_items (company_id);
CREATE INDEX IF NOT EXISTS idx_inventory_tenant_company ON inventory_items (tenant_id, company_id);

-- -----------------------------------------------------------------------------
-- 10. Freelancers (Equipe & Brigada de Eventos isolated by tenant_id)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS freelancers (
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
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  FOREIGN KEY (owner_id) REFERENCES users (id) ON DELETE CASCADE,
  FOREIGN KEY (company_id) REFERENCES companies (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_freelancers_tenant ON freelancers (tenant_id);
CREATE INDEX IF NOT EXISTS idx_freelancers_owner ON freelancers (owner_id);
CREATE INDEX IF NOT EXISTS idx_freelancers_company ON freelancers (company_id);
CREATE INDEX IF NOT EXISTS idx_freelancers_tenant_company ON freelancers (tenant_id, company_id);

-- -----------------------------------------------------------------------------
-- 11. Mentorship Tasks (Plano de Ação da Mentoria isolated by tenant_id)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS mentorship_tasks (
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
);

CREATE INDEX IF NOT EXISTS idx_mentorship_tasks_tenant ON mentorship_tasks (tenant_id);
CREATE INDEX IF NOT EXISTS idx_mentorship_tasks_owner ON mentorship_tasks (owner_id);
CREATE INDEX IF NOT EXISTS idx_mentorship_tasks_company ON mentorship_tasks (company_id);
CREATE INDEX IF NOT EXISTS idx_mentorship_tasks_tenant_company ON mentorship_tasks (tenant_id, company_id);

-- -----------------------------------------------------------------------------
-- 12. Admin Audit Logs (Soberania do Fundador — Immutable Action Trail)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS admin_audit_logs (
  id TEXT PRIMARY KEY,
  actor_user_id TEXT NOT NULL,
  actor_email TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  action TEXT NOT NULL,
  target_user_id TEXT,
  target_email TEXT,
  detail TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_admin_audit_created ON admin_audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_admin_audit_actor ON admin_audit_logs (actor_user_id);
CREATE INDEX IF NOT EXISTS idx_admin_audit_target ON admin_audit_logs (target_user_id);

-- -----------------------------------------------------------------------------
-- 13. 2FA Recovery Codes (Single-use, hashed only, deleted on redemption)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS recovery_codes (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_recovery_codes_user ON recovery_codes (user_id);

-- -----------------------------------------------------------------------------
-- 14. Password Reset Tokens (30-min TTL, single-use, SHA-256 hash only)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_by_admin_id TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_reset_tokens_user ON password_reset_tokens (user_id);
CREATE INDEX IF NOT EXISTS idx_reset_tokens_hash ON password_reset_tokens (token_hash);

-- -----------------------------------------------------------------------------
-- 15. TOTP Login Challenges (5-min TTL, max 5 failed attempts)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS totp_challenges (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT NOT NULL,
  consumed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_totp_challenges_user ON totp_challenges (user_id);

-- -----------------------------------------------------------------------------
-- 16. Rate Limiting & Native Anti-Bot Challenge Guard
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS auth_rate_limits (
  bucket_key TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL DEFAULT 0,
  window_started_at TEXT NOT NULL,
  locked_until TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS robot_challenges (
  challenge_hash TEXT PRIMARY KEY,
  action TEXT NOT NULL,
  difficulty INTEGER NOT NULL,
  expires_at TEXT NOT NULL,
  ip_hash TEXT NOT NULL,
  ua_hash TEXT NOT NULL,
  used_at TEXT,
  issued_at_ms INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_robot_challenges_expires ON robot_challenges (expires_at);

-- -----------------------------------------------------------------------------
-- 17. Email Delivery Status Log (Never stores raw secrets/tokens/passwords)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS email_delivery_queue (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  recipient_email TEXT NOT NULL,
  email_type TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('SENT', 'PENDING_CONFIG', 'FAILED')),
  detail TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_email_delivery_created ON email_delivery_queue (created_at DESC);

-- -----------------------------------------------------------------------------
-- 18. Trusted Devices (Per-account 2FA device trust, SHA-256 hash only)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS trusted_devices (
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
);

CREATE INDEX IF NOT EXISTS idx_trusted_devices_user ON trusted_devices (user_id, revoked_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_trusted_devices_hash ON trusted_devices (token_hash);
