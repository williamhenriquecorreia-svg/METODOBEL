/**
 * Self-contained Cloudflare Pages Functions + D1 + R2 runtime types and helpers.
 * Zero Node.js imports — 100% compatible with Cloudflare Workers Edge runtime.
 */

export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[]; success: boolean }>;
  run(): Promise<{ success: boolean; meta: { changes?: number; last_row_id?: number } }>;
}

export interface D1BatchResult<T = Record<string, unknown>> {
  results?: T[];
  success: boolean;
  meta?: { changes?: number; last_row_id?: number; rows_written?: number };
}

export interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch<T = D1BatchResult>(statements: D1PreparedStatement[]): Promise<T[]>;
}

export interface R2Object {
  key: string;
  size: number;
  etag: string;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export interface R2Bucket {
  get(key: string): Promise<R2Object | null>;
  put(
    key: string,
    value: ArrayBuffer | ArrayBufferView | string | ReadableStream | Blob,
    options?: { httpMetadata?: { contentType?: string } }
  ): Promise<R2Object>;
  delete(key: string): Promise<void>;
}

export interface Env {
  DB?: D1Database;
  STORAGE?: R2Bucket;
  APP_URL?: string;
  JWT_SECRET?: string;
  WEBHOOK_API_KEY?: string;
  PAYMENT_GATEWAY_PROVIDER?: string;
  PAYMENT_GATEWAY_KEY?: string;
  PLATFORM_SPLIT_WALLET_ID?: string;
  INITIAL_ADMIN_PASSWORD?: string;
  INITIAL_MASTER_ADMIN_PASSWORD?: string;
  TOTP_ENCRYPTION_KEY?: string;
  EMAIL_API_KEY?: string;
  EMAIL_PROVIDER?: string;
  EMAIL_FROM?: string;
}

export interface EventContext<E = Env> {
  request: Request;
  env: E;
  params: Record<string, string>;
  waitUntil(promise: Promise<unknown>): void;
  next(input?: Request | string, init?: RequestInit): Promise<Response>;
}

export type PagesFunction<E = Env> = (context: EventContext<E>) => Response | Promise<Response>;

export type DbUserRole =
  | 'founder'
  | 'master_admin'
  | 'client'
  | 'team_member'
  | 'staff'
  | 'operacional'
  | 'equipe'
  | 'CLIENT'
  | 'MENTOR_ADMIN'
  | 'admin';

export type AppUserRole = 'founder' | 'master_admin' | 'client' | 'team_member';

export const FOUNDER_EMAIL = 'willian.correia@buffetech.com.br';
export const DEFAULT_MASTER_ADMIN_EMAIL = 'adm.mestre@buffetech.com.br';

export function normalizeUserRole(role: unknown, email?: unknown): AppUserRole {
  if (typeof email === 'string' && email.trim().toLowerCase() === FOUNDER_EMAIL) {
    return 'founder';
  }
  if (typeof role !== 'string') return 'client';
  const normalized = role.trim().toLowerCase();
  if (normalized === 'founder') return 'founder';
  if (normalized === 'master_admin' || normalized === 'mentor_admin' || normalized === 'admin') {
    return 'master_admin';
  }
  if (
    normalized === 'team_member' ||
    normalized === 'staff' ||
    normalized === 'operacional' ||
    normalized === 'equipe'
  ) {
    return 'team_member';
  }
  return 'client';
}

export function isFounderRole(role: unknown, email?: unknown): boolean {
  return normalizeUserRole(role, email) === 'founder';
}

export function isAdminRole(role: unknown, email?: unknown): boolean {
  const resolved = normalizeUserRole(role, email);
  return resolved === 'founder' || resolved === 'master_admin';
}

export function isTeamMemberRole(role: unknown, email?: unknown): boolean {
  return normalizeUserRole(role, email) === 'team_member';
}

/**
 * Garantia do Criador: blocks any attempt to delete, suspend, demote,
 * or alter credentials of a `founder` account with HTTP 403 Forbidden.
 */
export function guardFounderImmutability(
  target: { role?: unknown; email?: unknown },
  request: Request,
  env: Env
): Response | null {
  if (isFounderRole(target.role, target.email)) {
    return errorJsonResponse(
      'Operação bloqueada pela Garantia do Criador: contas com cargo founder não podem ser excluídas, desativadas, rebaixadas ou alteradas por esta rota.',
      'FOUNDER_IMMUTABLE',
      403,
      request,
      env
    );
  }
  return null;
}

export type AddonModuleId =
  | 'financeiro'
  | 'juridico'
  | 'comercial'
  | 'operacional'
  | 'equipe'
  | 'acervo';

export const ALL_ADDON_MODULES: AddonModuleId[] = [
  'financeiro',
  'juridico',
  'comercial',
  'operacional',
  'equipe',
  'acervo',
];

const MODULE_ALIAS_MAP: Record<string, AddonModuleId> = {
  financeiro: 'financeiro',
  finance: 'financeiro',
  juridico: 'juridico',
  juridical: 'juridico',
  legal: 'juridico',
  comercial: 'comercial',
  crm: 'comercial',
  operacional: 'operacional',
  operations: 'operacional',
  equipe: 'equipe',
  team: 'equipe',
  acervo: 'acervo',
  inventory: 'acervo',
};

export function resolveModuleAlias(value: unknown): AddonModuleId | null {
  if (typeof value !== 'string') return null;
  const key = value.trim().toLowerCase();
  return MODULE_ALIAS_MAP[key] ?? null;
}

export function createEmptyAddonMap(): Record<AddonModuleId, boolean> {
  return {
    financeiro: false,
    juridico: false,
    comercial: false,
    operacional: false,
    equipe: false,
    acervo: false,
  };
}

/**
 * Normalizes `active_modules_json` (either Portuguese object map or English/Portuguese string array)
 * into the canonical AddonModuleId boolean map expected by the BuffeTech web client.
 */
export function parseActiveModulesToAddonMap(
  raw: unknown,
  grantFullAdminAddons = false
): Record<AddonModuleId, boolean> {
  const result = createEmptyAddonMap();
  let parsed: unknown = raw;

  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) {
      parsed = null;
    } else {
      try {
        parsed = JSON.parse(trimmed);
      } catch {
        parsed = null;
      }
    }
  }

  if (Array.isArray(parsed)) {
    for (const item of parsed) {
      const mapped = resolveModuleAlias(item);
      if (mapped) {
        result[mapped] = true;
      }
    }
  } else if (parsed && typeof parsed === 'object') {
    for (const [key, val] of Object.entries(parsed as Record<string, unknown>)) {
      const mapped = resolveModuleAlias(key);
      if (mapped && Boolean(val)) {
        result[mapped] = true;
      }
    }
  }

  // Admin accounts with operations/mentorship enabled receive full operational access including team management
  if (grantFullAdminAddons) {
    for (const mod of ALL_ADDON_MODULES) {
      result[mod] = true;
    }
  }

  return result;
}

/**
 * Builds strict CORS headers anchored to same-origin or configured APP_URL.
 * Never emits wildcard '*' on authenticated endpoints.
 */
export function buildCorsHeaders(
  request: Request,
  env: Env,
  allowPublicWildcard = false
): HeadersInit {
  const origin = request.headers.get('Origin');
  const headers: Record<string, string> = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    Vary: 'Origin',
  };

  if (!origin) return headers;

  const allowedOrigins = new Set<string>();
  try {
    allowedOrigins.add(new URL(request.url).origin);
  } catch {
    // ignore malformed url
  }
  if (env?.APP_URL) {
    try {
      allowedOrigins.add(new URL(env.APP_URL).origin);
    } catch {
      // ignore malformed APP_URL
    }
  }

  if (allowedOrigins.has(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Access-Control-Allow-Credentials'] = 'true';
    headers['Access-Control-Allow-Methods'] = 'GET, POST, PUT, PATCH, DELETE, OPTIONS';
    headers['Access-Control-Allow-Headers'] =
      'Content-Type, Authorization, X-Webhook-Key, x-api-key, Idempotency-Key';
  } else if (allowPublicWildcard) {
    headers['Access-Control-Allow-Origin'] = '*';
    headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS';
    headers['Access-Control-Allow-Headers'] = 'Content-Type';
  }

  return headers;
}

export function jsonResponse(
  data: unknown,
  status: number,
  request: Request,
  env: Env,
  allowPublicWildcard = false,
  setCookies?: string[]
): Response {
  const headers = new Headers(buildCorsHeaders(request, env, allowPublicWildcard));
  if (Array.isArray(setCookies)) {
    for (const cookie of setCookies) {
      if (cookie && cookie.trim()) {
        headers.append('Set-Cookie', cookie);
      }
    }
  }
  return new Response(JSON.stringify(data), {
    status,
    headers,
  });
}

export function errorJsonResponse(
  error: string,
  code: string,
  status: number,
  request: Request,
  env: Env,
  allowPublicWildcard = false
): Response {
  return jsonResponse({ ok: false, error, code }, status, request, env, allowPublicWildcard);
}

export function optionsResponse(
  request: Request,
  env: Env,
  allowPublicWildcard = false
): Response {
  return new Response(null, {
    status: 204,
    headers: buildCorsHeaders(request, env, allowPublicWildcard),
  });
}

/**
 * Verifies the Cloudflare D1 `env.DB` binding exists before running any SQL query,
 * preventing unhandled TypeError exceptions (Cloudflare Error 1101).
 */
export function requireDatabase(
  env: Env,
  request: Request,
  allowPublicWildcard = false
): { ok: true; db: D1Database } | { ok: false; response: Response } {
  if (!env || !env.DB || typeof env.DB.prepare !== 'function') {
    console.error('[BuffeTech API] Binding D1 env.DB ausente neste ambiente.');
    return {
      ok: false,
      response: errorJsonResponse(
        'Serviço temporariamente indisponível. Tente novamente em instantes.',
        'MISSING_DB_BINDING',
        500,
        request,
        env || {},
        allowPublicWildcard
      ),
    };
  }
  return { ok: true, db: env.DB };
}

/**
 * Wraps a Pages Function handler with a guaranteed JSON error boundary
 * so no unhandled exception can trigger Cloudflare Worker Error 1101.
 */
export function safeHandler(
  handler: PagesFunction<Env>,
  allowPublicWildcard = false
): PagesFunction<Env> {
  return async (context) => {
    try {
      return await handler(context);
    } catch (err) {
      const detail = err instanceof Error ? err.message : 'Erro desconhecido';
      console.error('[BuffeTech API Error]', detail);
      return errorJsonResponse(
        'Erro interno ao processar a solicitação. Tente novamente em instantes.',
        'INTERNAL_SERVER_ERROR',
        500,
        context.request,
        context.env || {},
        allowPublicWildcard
      );
    }
  };
}
