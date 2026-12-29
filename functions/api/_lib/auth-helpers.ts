import {
  isAdminRole,
  normalizeUserRole,
  parseActiveModulesToAddonMap,
  type DbUserRole,
} from './types';

export interface AuthUserRow {
  id: string;
  tenant_id: string;
  name: string;
  email: string;
  password_hash: string;
  role: DbUserRole;
  must_change_password: number;
  temp_password_expires_at: string | null;
  temp_password_used: number;
  is_test: number;
  test_expires_at: string | null;
  test_created_by: string | null;
  last_login_at: string | null;
  last_totp_verified_at: string | null;
  totp_secret_enc: string | null;
  totp_pending_enc: string | null;
  totp_enabled: number;
  totp_activated_at: string | null;
  totp_last_step: number | null;
  failed_login_attempts: number;
  login_locked_until: string | null;
  last_reset_email_sent_at: string | null;
  active_modules_json: string;
  subscription_status: string;
  plan_name: string;
  token_version: number;
  created_at: string;
}

export const DUMMY_PBKDF2_HASH =
  'pbkdf2_sha256$100000$s7tXJU2Q2AtWBrXgktDLEg$YO76OS5NJEdV85W8uCgRA_q36EiwNDciuD-tZThzFQA';

export const USER_AUTH_SELECT_COLUMNS = `
  id, tenant_id, name, email, password_hash, role, must_change_password,
  temp_password_expires_at, temp_password_used, is_test,
  test_expires_at, test_created_by, last_login_at, last_totp_verified_at,
  totp_secret_enc, totp_pending_enc, totp_enabled, totp_activated_at, totp_last_step,
  failed_login_attempts, login_locked_until, last_reset_email_sent_at,
  active_modules_json, subscription_status, plan_name, token_version, created_at
`;

/**
 * Authoritative server-side check for active Google Authenticator (2FA):
 * requires BOTH `totp_enabled === 1` AND a non-empty encrypted secret stored in D1.
 */
export function hasActiveTotp(
  user: Pick<AuthUserRow, 'totp_enabled' | 'totp_secret_enc'> | null | undefined
): boolean {
  if (!user) return false;
  return (
    Number(user.totp_enabled) === 1 &&
    typeof user.totp_secret_enc === 'string' &&
    user.totp_secret_enc.trim().length > 0
  );
}

/**
 * Detects whether the account already holds any active or configured TOTP state in D1,
 * preventing initial onboarding activation endpoints from overwriting an existing Authenticator.
 */
export function hasAnyConfiguredTotp(
  user: Pick<AuthUserRow, 'totp_enabled' | 'totp_secret_enc'> | null | undefined
): boolean {
  if (!user) return false;
  return (
    Number(user.totp_enabled) === 1 ||
    (typeof user.totp_secret_enc === 'string' && user.totp_secret_enc.trim().length > 0)
  );
}

export function validateNewPasswordPolicy(
  newPassword: string,
  email: string
): { ok: true } | { ok: false; code: string; error: string } {
  if (typeof newPassword !== 'string' || newPassword.length < 12 || newPassword.length > 128) {
    return {
      ok: false,
      code: 'WEAK_PASSWORD_LENGTH',
      error: 'A nova senha deve ter no mínimo 12 caracteres (máximo 128).',
    };
  }

  if (!/[A-Z]/.test(newPassword) || !/[a-z]/.test(newPassword) || !/\d/.test(newPassword)) {
    return {
      ok: false,
      code: 'WEAK_PASSWORD_COMPLEXITY',
      error: 'A nova senha deve incluir letras maiúsculas, minúsculas e números.',
    };
  }

  const normalizedPass = newPassword.trim().toLowerCase();
  const normalizedEmail = email.trim().toLowerCase();
  if (normalizedPass === normalizedEmail) {
    return {
      ok: false,
      code: 'PASSWORD_MATCHES_EMAIL',
      error: 'A nova senha não pode ser igual ao seu e-mail de acesso.',
    };
  }

  const emailLocal = normalizedEmail.split('@')[0] || '';
  if (emailLocal.length >= 4 && normalizedPass.includes(emailLocal)) {
    return {
      ok: false,
      code: 'PASSWORD_CONTAINS_EMAIL',
      error: 'A nova senha não pode conter seu identificador de e-mail.',
    };
  }

  return { ok: true };
}

export function buildPublicUserDto(user: AuthUserRow, maskTenantId = false) {
  const appRole = normalizeUserRole(user.role, user.email);
  return {
    id: user.id,
    tenantId: maskTenantId ? '' : user.tenant_id,
    name: user.name,
    email: user.email,
    role: appRole,
    mustChangePassword: Boolean(user.must_change_password),
    totpEnabled: hasActiveTotp(user),
    ...(user.totp_activated_at ? { totpActivatedAt: user.totp_activated_at } : {}),
    isTest: Boolean(user.is_test),
    ...(user.test_expires_at ? { testExpiresAt: user.test_expires_at } : {}),
    createdAt: user.created_at,
  };
}

export function buildSubscriptionDto(user: AuthUserRow) {
  const enabledAddons = parseActiveModulesToAddonMap(
    user.active_modules_json,
    isAdminRole(user.role, user.email)
  );
  return {
    planName: user.plan_name,
    status: user.subscription_status,
    enabledAddons,
  };
}
