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

export interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch<T = unknown>(statements: D1PreparedStatement[]): Promise<T[]>;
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
}

export interface EventContext<E = Env> {
  request: Request;
  env: E;
  params: Record<string, string>;
  waitUntil(promise: Promise<unknown>): void;
  next(input?: Request | string, init?: RequestInit): Promise<Response>;
}

export type PagesFunction<E = Env> = (context: EventContext<E>) => Response | Promise<Response>;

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
  allowPublicWildcard = false
): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: buildCorsHeaders(request, env, allowPublicWildcard),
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
    return {
      ok: false,
      response: errorJsonResponse(
        'Banco de dados Cloudflare D1 (binding env.DB) não configurado neste ambiente.',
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
        'Erro interno ao processar a solicitação. Verifique os bindings e migrações do Cloudflare D1.',
        'INTERNAL_SERVER_ERROR',
        500,
        context.request,
        context.env || {},
        allowPublicWildcard
      );
    }
  };
}
