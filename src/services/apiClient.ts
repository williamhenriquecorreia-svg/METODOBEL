import type {
  AddonModuleId,
  AdminConfigDiagnostics,
  Company,
  CompanyDeletionBlocker,
  CompanyDeletionPreview,
  CompanyLinkCounts,
  DeleteCompanyConfirmPayload,
  DeletedCompanyAdminRecord,
  EmailDeliveryStatusSummary,
  PendingAuthSteps,
  RobotChallengeAction,
  RobotChallengeEnvelope,
  RobotProofSubmission,
  SoberaniaSnapshot,
  TestAdminAccountSummary,
  TestAdminInventorySnapshot,
  TestAdminValidity,
  TestDataClientBundle,
  TestDataDeletionResult,
  TestDataStatusSummary,
  TotpRotationStartPayload,
  TotpSetupPayload,
  TrustedDeviceRecord,
  TrustedDeviceTrustMode,
  User,
  UserRole,
} from '../types';
import type {
  CommercialProposal,
  GuestKind,
  PortalGuest,
  PublicPortalSnapshot,
} from '../modules/comercial/types';
import type {
  PublicSignableDocument,
  SignatureCertificate,
} from '../modules/juridico/types';
import type { PaymentMethod } from '../modules/financeiro/types';

/**
 * Cloudflare Pages Functions / Workers API Adapter.
 *
 * - When `VITE_API_BASE_URL` is configured (e.g. "/api" on Cloudflare Pages),
 *   requests are sent to the Cloudflare Pages Functions backed by D1 SQLite.
 * - When `VITE_API_BASE_URL` is empty/unset (AI Studio preview or offline mode),
 *   all services automatically fall back to localStorage without breaking any screen.
 * - Bearer JWT tokens are kept strictly in JavaScript memory (never written to localStorage).
 */

function readViteApiBaseUrl(): string {
  try {
    const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
    const raw = env?.VITE_API_BASE_URL;
    if (typeof raw !== 'string') return '';
    return raw.trim().replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export function isLocalPreviewHostname(hostname: string): boolean {
  const host = hostname.trim().toLowerCase();
  if (!host) return true;
  return (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '[::1]' ||
    host.endsWith('.local') ||
    host.endsWith('.run.app') ||
    host.endsWith('.webcontainer.io') ||
    host.endsWith('.googleusercontent.com')
  );
}

/**
 * Resolves the API base URL automatically:
 * 1. Explicit `VITE_API_BASE_URL` at build time always wins.
 * 2. On any hosted production / Cloudflare Pages domain (`*.pages.dev`, `app.buffetech.com.br`, etc.),
 *    automatically defaults to `"/api"` so auth & 2FA state ALWAYS come from Cloudflare D1,
 *    never silently falling back to browser localStorage when `VITE_API_BASE_URL` is omitted from build vars.
 * 3. On local preview hosts (`localhost`, `127.0.0.1`, AI Studio `*.run.app`) or Node tests without override,
 *    returns `""` (local preview fallback).
 */
function normalizeConfiguredApiBaseUrl(rawBaseUrl: string, currentHost: string): string {
  const trimmed = rawBaseUrl.trim().replace(/\/+$/, '');
  if (!trimmed) return '';

  // Relative paths like "api" or "/api" -> always root-anchored "/api"
  if (!/^https?:\/\//i.test(trimmed)) {
    const withLeadingSlash = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
    const collapsed = withLeadingSlash.replace(/\/{2,}/g, '/').replace(/\/+$/, '');
    if (!collapsed || collapsed === '/') {
      return currentHost && !isLocalPreviewHostname(currentHost) ? '/api' : '';
    }
    return collapsed;
  }

  try {
    const parsed = new URL(trimmed);
    const parsedHost = parsed.hostname.toLowerCase();
    const cleanHost = currentHost.trim().toLowerCase();
    const cleanPath = parsed.pathname.replace(/\/{2,}/g, '/').replace(/\/+$/, '');

    // If VITE_API_BASE_URL points at the SAME published host (even via http:// or missing /api),
    // collapse to same-origin "/api" to prevent 301 POST->GET redirects and static-asset 405s.
    if (cleanHost && !isLocalPreviewHostname(cleanHost) && parsedHost === cleanHost) {
      if (!cleanPath || cleanPath === '/' || cleanPath === '/api') {
        return '/api';
      }
      return cleanPath.startsWith('/api') ? cleanPath : `/api${cleanPath}`;
    }

    // External API origin: preserve origin + normalized path (defaulting root origin to /api on pages.dev)
    if (!cleanPath && parsedHost.endsWith('.pages.dev')) {
      return `${parsed.origin}/api`;
    }
    return `${parsed.origin}${cleanPath}`;
  } catch {
    return currentHost && !isLocalPreviewHostname(currentHost) ? '/api' : '';
  }
}

export function resolveRuntimeApiBaseUrl(options?: {
  viteEnvBaseUrl?: string;
  hostname?: string;
}): string {
  const host =
    options?.hostname !== undefined
      ? options.hostname
      : typeof window !== 'undefined' && window.location
        ? window.location.hostname
        : '';

  const configuredRaw =
    options?.viteEnvBaseUrl !== undefined ? options.viteEnvBaseUrl : readViteApiBaseUrl();
  const normalized = normalizeConfiguredApiBaseUrl(configuredRaw, host);
  if (normalized.length > 0) {
    return normalized;
  }

  if (host && !isLocalPreviewHostname(host)) {
    return '/api';
  }

  return '';
}

export const API_BASE_URL = resolveRuntimeApiBaseUrl();

export function isCloudflareApiConfigured(overrideBaseUrl?: string): boolean {
  const value =
    overrideBaseUrl !== undefined ? overrideBaseUrl.trim() : resolveRuntimeApiBaseUrl();
  return value.length > 0;
}

export function getBackendMode(overrideBaseUrl?: string): 'cloudflare' | 'local' {
  return isCloudflareApiConfigured(overrideBaseUrl) ? 'cloudflare' : 'local';
}

export function getBackendModeLabel(overrideBaseUrl?: string): string {
  return isCloudflareApiConfigured(overrideBaseUrl)
    ? 'Cloudflare D1 Conectado'
    : 'Modo Preview (Local)';
}

// In-memory Bearer JWT storage (never persisted in localStorage/sessionStorage)
let inMemoryAuthToken: string | null = null;

export function setAuthToken(token: string | null): void {
  inMemoryAuthToken = token && token.trim().length > 0 ? token.trim() : null;
}

export function getAuthToken(): string | null {
  return inMemoryAuthToken;
}

export function clearAuthToken(): void {
  inMemoryAuthToken = null;
}

export function buildApiEndpointUrl(
  path: string,
  baseUrl: string = resolveRuntimeApiBaseUrl()
): string {
  const rawBase = baseUrl.trim().replace(/\/+$/, '');
  const normalizedBase =
    rawBase && !/^https?:\/\//i.test(rawBase) && !rawBase.startsWith('/')
      ? `/${rawBase}`
      : rawBase;

  const [rawPathname, ...queryParts] = path.trim().split('?');
  const queryString = queryParts.length > 0 ? `?${queryParts.join('?')}` : '';
  let normalizedPath = rawPathname.startsWith('/') ? rawPathname : `/${rawPathname}`;
  normalizedPath = normalizedPath.replace(/\/{2,}/g, '/');
  if (normalizedPath.length > 1) {
    normalizedPath = normalizedPath.replace(/\/+$/, '');
  }

  // Prevent accidental "/api/api/..." duplication
  if (normalizedBase.endsWith('/api') && (normalizedPath === '/api' || normalizedPath.startsWith('/api/'))) {
    normalizedPath = normalizedPath.slice('/api'.length) || '/';
  }

  return `${normalizedBase}${normalizedPath}${queryString}`;
}

export class ApiClientError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly blockers?: CompanyDeletionBlocker[];
  readonly counts?: CompanyLinkCounts;
  readonly existingIsTestAdmin?: boolean;
  readonly existingUserId?: string;

  constructor(
    message: string,
    status: number,
    code?: string,
    details?: {
      blockers?: CompanyDeletionBlocker[];
      counts?: CompanyLinkCounts;
      existingIsTestAdmin?: boolean;
      existingUserId?: string;
    }
  ) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.blockers = details?.blockers;
    this.counts = details?.counts;
    this.existingIsTestAdmin = details?.existingIsTestAdmin;
    this.existingUserId = details?.existingUserId;
  }
}

export interface ApiRequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  headers?: Record<string, string>;
  skipAuth?: boolean;
  signal?: AbortSignal;
}

export const GENERIC_API_UNAVAILABLE_MESSAGE =
  'Serviço temporariamente indisponível. Tente novamente em instantes.';

export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {}
): Promise<T> {
  if (!isCloudflareApiConfigured()) {
    throw new ApiClientError(GENERIC_API_UNAVAILABLE_MESSAGE, 0, 'API_NOT_CONFIGURED');
  }

  const url = buildApiEndpointUrl(path);
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...(options.headers || {}),
  };

  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  if (!options.skipAuth && inMemoryAuthToken) {
    headers.Authorization = `Bearer ${inMemoryAuthToken}`;
  }

  let response: Response;
  try {
    response = await fetch(url, {
      method: options.method || 'GET',
      headers,
      credentials: 'include',
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: options.signal,
    });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw err;
    }
    throw new ApiClientError(GENERIC_API_UNAVAILABLE_MESSAGE, 0, 'API_UNAVAILABLE');
  }

  let parsed: unknown = null;
  const contentType = response.headers.get('Content-Type') || '';
  const isJsonResponse = contentType.toLowerCase().includes('application/json');
  if (isJsonResponse) {
    try {
      parsed = await response.json();
    } catch {
      parsed = null;
    }
  }

  if (!response.ok) {
    if (response.status === 401 && !options.skipAuth) {
      clearAuthToken();
    }
    const rawServerMessage =
      parsed &&
      typeof parsed === 'object' &&
      'error' in parsed &&
      typeof (parsed as { error?: unknown }).error === 'string'
        ? (parsed as { error: string }).error.trim()
        : '';
    const isInfraStatus =
      response.status === 404 || response.status === 405 || response.status >= 500;
    const serverMessage =
      rawServerMessage && !isInfraStatus
        ? rawServerMessage
        : GENERIC_API_UNAVAILABLE_MESSAGE;
    const serverCode =
      parsed &&
      typeof parsed === 'object' &&
      'code' in parsed &&
      typeof (parsed as { code?: unknown }).code === 'string'
        ? (parsed as { code: string }).code
        : isInfraStatus
          ? 'API_UNAVAILABLE'
          : undefined;
    const blockers =
      parsed &&
      typeof parsed === 'object' &&
      'blockers' in parsed &&
      Array.isArray((parsed as { blockers?: unknown }).blockers)
        ? ((parsed as { blockers: CompanyDeletionBlocker[] }).blockers)
        : undefined;
    const counts =
      parsed &&
      typeof parsed === 'object' &&
      'counts' in parsed &&
      typeof (parsed as { counts?: unknown }).counts === 'object' &&
      (parsed as { counts?: unknown }).counts !== null
        ? ((parsed as { counts: CompanyLinkCounts }).counts)
        : undefined;
    const existingIsTestAdmin =
      parsed &&
      typeof parsed === 'object' &&
      'existingIsTestAdmin' in parsed &&
      typeof (parsed as { existingIsTestAdmin?: unknown }).existingIsTestAdmin === 'boolean'
        ? (parsed as { existingIsTestAdmin: boolean }).existingIsTestAdmin
        : undefined;
    const existingUserId =
      parsed &&
      typeof parsed === 'object' &&
      'existingUserId' in parsed &&
      typeof (parsed as { existingUserId?: unknown }).existingUserId === 'string'
        ? (parsed as { existingUserId: string }).existingUserId
        : undefined;
    throw new ApiClientError(serverMessage, response.status, serverCode, {
      blockers,
      counts,
      existingIsTestAdmin,
      existingUserId,
    });
  }

  if (!isJsonResponse || parsed === null) {
    throw new ApiClientError(GENERIC_API_UNAVAILABLE_MESSAGE, 503, 'API_NON_JSON_RESPONSE');
  }

  return parsed as T;
}

export interface CloudflareSubscriptionDto {
  planName: string;
  status: string;
  enabledAddons: Record<AddonModuleId, boolean>;
}

export interface CloudflareLoginResponse {
  ok: boolean;
  authStage: 'AUTHENTICATED' | 'ONBOARDING' | 'TOTP_CHALLENGE';
  token: string;
  expiresInSeconds?: number;
  pendingSteps?: PendingAuthSteps;
  user?: User;
  subscription?: CloudflareSubscriptionDto;
  trustedDeviceUsed?: boolean;
}

export interface CloudflareAuthenticatedResponse {
  ok: boolean;
  authStage: 'AUTHENTICATED';
  token: string;
  user: User;
  subscription?: CloudflareSubscriptionDto;
  recoveryCodes?: string[];
  usedRecoveryCode?: boolean;
  remainingRecoveryCodes?: number;
  recoveryWarning?: string;
  trustedDeviceCreated?: boolean;
  trustedDeviceMode?: TrustedDeviceTrustMode;
  trustedDeviceNotice?: string;
}

export interface CloudflareSplitChargeResponse {
  id: string;
  gatewayChargeId: string;
  provider: 'ASAAS' | 'PAGARME' | 'EFI' | 'SANDBOX_DEMO';
  status: 'PENDING' | 'CONFIRMED' | 'CANCELLED';
  grossAmount: number;
  platformSplitFee: number;
  buffetNetAmount: number;
  paymentLink: string;
  pixCopyPaste?: string;
  boletoBarcode?: string;
}

export interface RemoteAdminUser {
  id: string;
  tenantId: string;
  name: string;
  email: string;
  role: UserRole;
  phone: string;
  companyName: string;
  companyType: 'PF' | 'PJ';
  cityState: string;
  mustChangePassword: boolean;
  tempPasswordExpiresAt?: string;
  totpEnabled?: boolean;
  isTest?: boolean;
  subscriptionStatus: string;
  planName: string;
  enabledAddons: Record<AddonModuleId, boolean>;
  createdAt: string;
  updatedAt: string;
}

export const apiClient = {
  isConfigured: isCloudflareApiConfigured,
  getMode: getBackendMode,
  getModeLabel: getBackendModeLabel,
  setToken: setAuthToken,
  getToken: getAuthToken,
  clearToken: clearAuthToken,
  request: apiRequest,

  async requestRobotChallenge(
    action: RobotChallengeAction,
    email?: string
  ): Promise<RobotChallengeEnvelope> {
    return apiRequest<RobotChallengeEnvelope>('/auth/robot-challenge', {
      method: 'POST',
      body: { action, email: email?.trim() || undefined },
      skipAuth: true,
    });
  },

  async login(
    email: string,
    password: string,
    robotProof: RobotProofSubmission
  ): Promise<CloudflareLoginResponse> {
    const res = await apiRequest<CloudflareLoginResponse>('/auth/login', {
      method: 'POST',
      body: { email, password, robotProof },
      skipAuth: true,
    });
    if (res.token) {
      setAuthToken(res.token);
    }
    return res;
  },

  async getCurrentSessionDetails(): Promise<{
    authStage: 'ONBOARDING' | 'AUTHENTICATED';
    pendingSteps?: PendingAuthSteps;
    user: User;
    subscription?: CloudflareSubscriptionDto;
  } | null> {
    if (!inMemoryAuthToken) return null;
    try {
      const res = await apiRequest<{
        authStage?: 'ONBOARDING' | 'AUTHENTICATED';
        pendingSteps?: PendingAuthSteps;
        user: User;
        subscription?: CloudflareSubscriptionDto;
      }>('/auth/login', { method: 'GET' });
      if (!res.user) return null;
      return {
        authStage: res.authStage || 'AUTHENTICATED',
        pendingSteps: res.pendingSteps,
        user: res.user,
        subscription: res.subscription,
      };
    } catch {
      return null;
    }
  },

  async getCurrentSession(): Promise<User | null> {
    const details = await this.getCurrentSessionDetails();
    return details?.user || null;
  },

  async changePassword(
    newPassword: string,
    currentPassword?: string,
    totpCode?: string
  ): Promise<{
    authStage: 'ONBOARDING' | 'TOTP_CHALLENGE' | 'AUTHENTICATED';
    pendingSteps?: PendingAuthSteps;
    user?: User;
  }> {
    const res = await apiRequest<{
      token?: string;
      authStage?: 'ONBOARDING' | 'TOTP_CHALLENGE' | 'AUTHENTICATED';
      pendingSteps?: PendingAuthSteps;
      user?: User;
    }>('/auth/change-password', {
      method: 'POST',
      body: {
        newPassword,
        currentPassword,
        ...(totpCode ? { totpCode } : {}),
      },
    });
    if (res.token) {
      setAuthToken(res.token);
    }
    return {
      authStage:
        res.authStage || (res.user?.totpEnabled ? 'AUTHENTICATED' : 'ONBOARDING'),
      pendingSteps: res.pendingSteps,
      user: res.user,
    };
  },

  async setupTotp(): Promise<TotpSetupPayload> {
    return apiRequest<TotpSetupPayload>('/auth/totp-setup', {
      method: 'POST',
      body: {},
    });
  },

  async activateTotp(code: string): Promise<CloudflareAuthenticatedResponse> {
    const res = await apiRequest<CloudflareAuthenticatedResponse>('/auth/totp-activate', {
      method: 'POST',
      body: { code },
    });
    if (res.token) {
      setAuthToken(res.token);
    }
    return res;
  },

  async startTotpRotation(payload: {
    currentPassword: string;
    currentTotpCode?: string;
    currentRecoveryCode?: string;
    confirmed: boolean;
  }): Promise<TotpRotationStartPayload> {
    return apiRequest<TotpRotationStartPayload>('/auth/totp-rotate-start', {
      method: 'POST',
      body: payload,
    });
  },

  async confirmTotpRotation(
    rotationToken: string,
    code: string
  ): Promise<CloudflareAuthenticatedResponse> {
    const res = await apiRequest<CloudflareAuthenticatedResponse>('/auth/totp-rotate-confirm', {
      method: 'POST',
      body: { rotationToken, code },
    });
    if (res.token) {
      setAuthToken(res.token);
    }
    return res;
  },

  async verifyTotp(payload: {
    code?: string;
    recoveryCode?: string;
    trustMode?: TrustedDeviceTrustMode;
  }): Promise<CloudflareAuthenticatedResponse> {
    const res = await apiRequest<CloudflareAuthenticatedResponse>('/auth/totp-verify', {
      method: 'POST',
      body: payload,
    });
    if (res.token) {
      setAuthToken(res.token);
    }
    return res;
  },

  async listTrustedDevices(): Promise<TrustedDeviceRecord[]> {
    const res = await apiRequest<{ ok: boolean; devices: TrustedDeviceRecord[] }>(
      '/auth/trusted-devices',
      { method: 'GET' }
    );
    return res.devices || [];
  },

  async revokeTrustedDevice(deviceId: string): Promise<{ ok: boolean; revokedCount: number }> {
    return apiRequest<{ ok: boolean; revokedCount: number }>('/auth/trusted-devices', {
      method: 'DELETE',
      body: { deviceId },
    });
  },

  async revokeAllTrustedDevices(): Promise<{ ok: boolean; revokedCount: number }> {
    return apiRequest<{ ok: boolean; revokedCount: number }>('/auth/trusted-devices', {
      method: 'DELETE',
      body: { revokeAll: true },
    });
  },

  async regenerateRecoveryCodes(
    currentPassword: string,
    totpCode: string
  ): Promise<{ recoveryCodes: string[] }> {
    return apiRequest<{ recoveryCodes: string[] }>('/auth/totp-regenerate-recovery', {
      method: 'POST',
      body: { currentPassword, totpCode },
    });
  },

  async forgotPassword(email: string, robotProof: RobotProofSubmission): Promise<{ message: string }> {
    return apiRequest<{ message: string }>('/auth/forgot-password', {
      method: 'POST',
      body: { email, robotProof },
      skipAuth: true,
    });
  },

  async resetPassword(token: string, newPassword: string): Promise<{ message: string }> {
    return apiRequest<{ message: string }>('/auth/reset-password', {
      method: 'POST',
      body: { token, newPassword },
      skipAuth: true,
    });
  },

  async listAdminUsersWithStatus(): Promise<{
    users: RemoteAdminUser[];
    emailDeliveryStatus?: EmailDeliveryStatusSummary;
  }> {
    const res = await apiRequest<{
      ok: boolean;
      users: RemoteAdminUser[];
      emailDeliveryStatus?: EmailDeliveryStatusSummary;
    }>('/admin/users', {
      method: 'GET',
    });
    return {
      users: res.users || [],
      emailDeliveryStatus: res.emailDeliveryStatus,
    };
  },

  async getConfigDiagnostics(): Promise<AdminConfigDiagnostics> {
    const res = await apiRequest<{ ok: boolean; configDiagnostics: AdminConfigDiagnostics }>(
      '/admin/config-diagnostics',
      { method: 'GET' }
    );
    return res.configDiagnostics;
  },

  async listAdminUsers(): Promise<RemoteAdminUser[]> {
    const res = await this.listAdminUsersWithStatus();
    return res.users;
  },

  async createAdminUser(payload: {
    name: string;
    email: string;
    phone?: string;
    companyName?: string;
    companyType?: 'PF' | 'PJ';
    cityState?: string;
    planName?: string;
    planModules?: AddonModuleId[];
    role?: 'client' | 'master_admin';
    isTest?: boolean;
    totpCode?: string;
  }): Promise<{
    user: RemoteAdminUser;
    provisionalPassword: string;
    tempPasswordExpiresAt?: string;
  }> {
    return apiRequest('/admin/users', {
      method: 'POST',
      body: payload,
    });
  },

  async updateAdminUser(payload: {
    userId: string;
    subscriptionStatus?: string;
    enabledAddons?: Record<AddonModuleId, boolean>;
    role?: 'client' | 'master_admin';
    name?: string;
  }): Promise<{ user: RemoteAdminUser }> {
    return apiRequest<{ user: RemoteAdminUser }>('/admin/users', {
      method: 'PATCH',
      body: payload,
    });
  },

  async adminSecurityAction(
    userId: string,
    securityAction: 'RESET_2FA' | 'REGENERATE_TEMP_PASSWORD' | 'GENERATE_RESET_LINK',
    totpCode?: string
  ): Promise<{
    ok: boolean;
    provisionalPassword?: string;
    tempPasswordExpiresAt?: string;
    resetUrl?: string;
    expiresAt?: string;
    user?: RemoteAdminUser;
  }> {
    return apiRequest('/admin/users', {
      method: 'PATCH',
      body: { userId, securityAction, ...(totpCode ? { totpCode } : {}) },
    });
  },

  async deleteAdminUser(
    userId: string,
    totpCode?: string
  ): Promise<{ deleted: boolean; userId: string }> {
    const query = totpCode
      ? `?userId=${encodeURIComponent(userId)}&totpCode=${encodeURIComponent(totpCode)}`
      : `?userId=${encodeURIComponent(userId)}`;
    return apiRequest<{ deleted: boolean; userId: string }>(`/admin/users${query}`, {
      method: 'DELETE',
    });
  },

  async getFounderSovereignty(): Promise<SoberaniaSnapshot> {
    return apiRequest<SoberaniaSnapshot>('/admin/sovereignty', { method: 'GET' });
  },

  async postFounderSovereigntyAction(payload: {
    action:
      | 'CREATE_MASTER_ADMIN'
      | 'TOGGLE_MASTER_STATUS'
      | 'DELETE_MASTER_ADMIN'
      | 'EMERGENCY_LOCK'
      | 'EMERGENCY_RECOVER'
      | 'RESET_2FA'
      | 'REGENERATE_TEMP_PASSWORD'
      | 'GENERATE_RESET_LINK';
    name?: string;
    email?: string;
    phone?: string;
    targetUserId?: string;
    isTest?: boolean;
    confirmed?: boolean;
    totpCode?: string;
  }): Promise<{
    ok: boolean;
    action: string;
    userId?: string;
    targetUserId?: string;
    provisionalPassword?: string;
    recoveryPassword?: string;
    tempPasswordExpiresAt?: string;
    resetUrl?: string;
    expiresAt?: string;
    subscriptionStatus?: string;
    deleted?: boolean;
  }> {
    return apiRequest('/admin/sovereignty', {
      method: 'POST',
      body: payload,
    });
  },

  async listTestAdmins(): Promise<TestAdminInventorySnapshot> {
    const res = await apiRequest<{
      ok: boolean;
      testAdmins: TestAdminAccountSummary[];
      adminInventory: TestAdminAccountSummary[];
    }>('/admin/test-admins', { method: 'GET' });
    return {
      testAdmins: res.testAdmins || [],
      adminInventory: res.adminInventory || [],
    };
  },

  async createTestAdmin(payload: {
    name: string;
    email: string;
    validity: TestAdminValidity;
    totpCode?: string;
  }): Promise<{
    ok: boolean;
    user: TestAdminAccountSummary;
    provisionalPassword: string;
    tempPasswordExpiresAt: string;
  }> {
    return apiRequest('/admin/test-admins', {
      method: 'POST',
      body: payload,
    });
  },

  async manageTestAdmin(payload: {
    userId: string;
    action: 'RENEW' | 'DEACTIVATE' | 'REACTIVATE' | 'REGENERATE_TEMP_PASSWORD';
    validity?: TestAdminValidity;
    confirmed?: boolean;
    totpCode?: string;
  }): Promise<{
    ok: boolean;
    action: string;
    user: TestAdminAccountSummary;
    provisionalPassword?: string;
    tempPasswordExpiresAt?: string;
  }> {
    return apiRequest('/admin/test-admins', {
      method: 'PATCH',
      body: payload,
    });
  },

  async deleteTestAdmin(payload: {
    userId: string;
    confirmed: boolean;
    totpCode: string;
  }): Promise<{ ok: boolean; deleted: boolean; userId: string }> {
    return apiRequest('/admin/test-admins', {
      method: 'DELETE',
      body: payload,
    });
  },

  async getPublicProposal(token: string): Promise<CommercialProposal | null> {
    try {
      const res = await apiRequest<{ proposal: CommercialProposal }>(
        `/public/portal?token=${encodeURIComponent(token)}&type=proposal`,
        { method: 'GET', skipAuth: true }
      );
      return res.proposal || null;
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 404) return null;
      throw err;
    }
  },

  async approvePublicProposal(payload: {
    token: string;
    clientName: string;
    clientCpfOrCnpj: string;
    clientWhatsapp: string;
    clientEmail?: string;
  }): Promise<{
    approved: boolean;
    proposalId: string;
    eventId?: string;
    portalToken?: string;
    generatedChargeId?: string;
    generatedContractId?: string;
    approvedAt?: string;
  }> {
    return apiRequest('/public/approve-proposal', {
      method: 'POST',
      body: payload,
      skipAuth: true,
    });
  },

  async getPublicPortal(token: string): Promise<PublicPortalSnapshot | null> {
    try {
      return await apiRequest<PublicPortalSnapshot>(
        `/public/portal?token=${encodeURIComponent(token)}&type=portal`,
        { method: 'GET', skipAuth: true }
      );
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 404) return null;
      throw err;
    }
  },

  async upsertPublicPortalGuest(
    token: string,
    guest: {
      id?: string;
      name: string;
      kind: GuestKind;
      dietaryNotes?: string;
      confirmed: boolean;
    }
  ): Promise<{ guestsList: PortalGuest[]; updatedEventGuestsCount: number }> {
    return apiRequest('/public/portal', {
      method: 'POST',
      body: { token, action: 'UPSERT_GUEST', guest },
      skipAuth: true,
    });
  },

  async removePublicPortalGuest(
    token: string,
    guestId: string
  ): Promise<{ guestsList: PortalGuest[]; updatedEventGuestsCount: number }> {
    return apiRequest('/public/portal', {
      method: 'POST',
      body: { token, action: 'REMOVE_GUEST', guestId },
      skipAuth: true,
    });
  },

  async getPublicContract(token: string): Promise<PublicSignableDocument | null> {
    try {
      const res = await apiRequest<{ document: PublicSignableDocument }>(
        `/public/portal?token=${encodeURIComponent(token)}&type=contract`,
        { method: 'GET', skipAuth: true }
      );
      return res.document || null;
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 404) return null;
      throw err;
    }
  },

  async signPublicContract(
    token: string,
    payload: {
      signerName: string;
      signerCpf: string;
      signatureImageBase64: string;
      acceptedTerms: boolean;
    }
  ): Promise<{ signed: boolean; certificate: SignatureCertificate }> {
    return apiRequest('/public/portal', {
      method: 'POST',
      body: {
        token,
        action: 'SIGN_CONTRACT',
        ...payload,
      },
      skipAuth: true,
    });
  },

  async createSplitCharge(
    payload: {
      companyId: string;
      clientId?: string;
      eventId?: string;
      buffetSubaccountWalletId?: string;
      customerName: string;
      description: string;
      method: PaymentMethod;
      grossAmount: number;
      dueDate: string;
    },
    idempotencyKey?: string
  ): Promise<CloudflareSplitChargeResponse> {
    return apiRequest<CloudflareSplitChargeResponse>('/payments/create-split-charge', {
      method: 'POST',
      body: payload,
      headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
    });
  },

  async listCompanies(): Promise<Company[]> {
    const res = await apiRequest<{ ok: boolean; companies: Company[] }>('/companies', {
      method: 'GET',
    });
    return res.companies || [];
  },

  async createCompany(
    payload: Omit<Company, 'id' | 'ownerUserId' | 'createdAt' | 'updatedAt' | 'active'>
  ): Promise<Company> {
    const res = await apiRequest<{ ok: boolean; company: Company }>('/companies', {
      method: 'POST',
      body: payload,
    });
    return res.company;
  },

  async updateCompany(
    companyId: string,
    updates: Partial<Omit<Company, 'id' | 'ownerUserId' | 'createdAt'>>
  ): Promise<Company> {
    const res = await apiRequest<{ ok: boolean; company: Company }>(
      `/companies/${encodeURIComponent(companyId)}`,
      {
        method: 'PATCH',
        body: updates,
      }
    );
    return res.company;
  },

  async getCompanyDeletionPreview(companyId: string): Promise<CompanyDeletionPreview> {
    const res = await apiRequest<{ ok: boolean; preview: CompanyDeletionPreview }>(
      `/companies/${encodeURIComponent(companyId)}/deletion-preview`,
      { method: 'GET' }
    );
    return res.preview;
  },

  async deleteCompanyWithConfirmation(
    companyId: string,
    payload: DeleteCompanyConfirmPayload
  ): Promise<{
    ok: boolean;
    alreadyDeleted: boolean;
    companyId: string;
    displayName?: string;
    deletedAt?: string;
    purgeAfter?: string;
    message: string;
  }> {
    return apiRequest(`/companies/${encodeURIComponent(companyId)}`, {
      method: 'DELETE',
      body: payload,
    });
  },

  async listAdminDeletedCompanies(): Promise<{
    deletedCompanies: DeletedCompanyAdminRecord[];
    autoPurgedCount: number;
  }> {
    const res = await apiRequest<{
      ok: boolean;
      deletedCompanies: DeletedCompanyAdminRecord[];
      autoPurgedCount?: number;
    }>('/admin/deleted-companies', { method: 'GET' });
    return {
      deletedCompanies: res.deletedCompanies || [],
      autoPurgedCount: Number(res.autoPurgedCount ?? 0),
    };
  },

  async restoreAdminDeletedCompany(companyId: string): Promise<{
    alreadyActive: boolean;
    company: Company;
    message: string;
  }> {
    return apiRequest(`/admin/deleted-companies/${encodeURIComponent(companyId)}/restore`, {
      method: 'POST',
      body: {},
    });
  },

  async purgeExpiredDeletedCompanies(): Promise<{
    purgedCount: number;
    purgedCompanyIds: string[];
  }> {
    return apiRequest('/admin/deleted-companies/purge', {
      method: 'POST',
      body: {},
    });
  },

  async purgeCompanyImmediately(
    companyId: string,
    payload: DeleteCompanyConfirmPayload
  ): Promise<{
    ok: boolean;
    alreadyPurged: boolean;
    companyId: string;
    purgedAt?: string;
    message: string;
  }> {
    return apiRequest(`/admin/deleted-companies/${encodeURIComponent(companyId)}/purge-now`, {
      method: 'POST',
      body: payload,
    });
  },

  async getAdminTestData(options?: {
    includeData?: boolean;
  }): Promise<{ ok: boolean; status: TestDataStatusSummary; bundle?: TestDataClientBundle | null }> {
    const query = options?.includeData ? '?includeData=1' : '';
    return apiRequest(`/admin/test-data${query}`, { method: 'GET' });
  },

  async generateAdminTestData(
    mode: 'generate' | 'recreate' = 'generate'
  ): Promise<{
    ok: boolean;
    alreadyExists: boolean;
    created: boolean;
    recreated: boolean;
    batchId?: string;
    previousRemoved?: number;
    message?: string;
    status: TestDataStatusSummary;
    bundle: TestDataClientBundle | null;
  }> {
    return apiRequest('/admin/test-data', {
      method: 'POST',
      body: { mode },
    });
  },

  async deleteAdminTestData(payload: {
    confirmationText: string;
    totpCode: string;
  }): Promise<TestDataDeletionResult> {
    return apiRequest('/admin/test-data', {
      method: 'DELETE',
      body: payload,
    });
  },
};
