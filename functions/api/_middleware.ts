import {
  errorJsonResponse,
  optionsResponse,
  requireDatabase,
  type Env,
  type EventContext,
} from './_lib/types';

/**
 * Global Cloudflare Pages Functions middleware for `/api/*`.
 * 1. Handles CORS preflight safely without requiring bindings.
 * 2. Validates the `env.DB` Cloudflare D1 binding before reaching any route handler.
 * 3. Ensures any unmatched `/api/*` route or method fallthrough returns clean JSON
 *    instead of raw static asset HTML/405 responses.
 * 4. Catches any unexpected runtime error across all API endpoints and returns a
 *    structured JSON HTTP 500 response instead of Cloudflare Worker Error 1101.
 */
export async function onRequest(context: EventContext<Env>): Promise<Response> {
  const { request, env } = context;

  try {
    const pathname = new URL(request.url).pathname;
    const isPublicEndpoint = pathname.startsWith('/api/public/');

    if (request.method === 'OPTIONS') {
      return optionsResponse(request, env || {}, isPublicEndpoint);
    }

    const dbCheck = requireDatabase(env || {}, request, isPublicEndpoint);
    if (!dbCheck.ok) {
      return dbCheck.response;
    }

    const response = await context.next();
    const contentType = response.headers.get('Content-Type') || '';
    if ((response.status === 404 || response.status === 405) && !contentType.includes('application/json')) {
      return errorJsonResponse(
        'Serviço temporariamente indisponível. Tente novamente em instantes.',
        response.status === 405 ? 'METHOD_NOT_ALLOWED' : 'API_ROUTE_NOT_FOUND',
        response.status,
        request,
        env || {},
        isPublicEndpoint
      );
    }

    return response;
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'Erro desconhecido';
    console.error('[BuffeTech API Middleware Error]', detail);
    return errorJsonResponse(
      'Erro interno ao processar a solicitação. Tente novamente em instantes.',
      'UNHANDLED_WORKER_ERROR',
      500,
      request,
      env || {}
    );
  }
}
