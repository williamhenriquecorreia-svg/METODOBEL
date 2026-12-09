import {
  errorJsonResponse,
  optionsResponse,
  requireDatabase,
  type Env,
  type PagesFunction,
} from './_lib/types';

/**
 * Global Cloudflare Pages Functions middleware for `/api/*`.
 * 1. Handles CORS preflight safely without requiring bindings.
 * 2. Validates the `env.DB` Cloudflare D1 binding before reaching any route handler.
 * 3. Catches any unexpected runtime error across all API endpoints and returns a
 *    structured JSON HTTP 500 response instead of Cloudflare Worker Error 1101.
 */
export const onRequest: PagesFunction<Env> = async (context) => {
  const { request, env } = context;

  try {
    if (request.method === 'OPTIONS') {
      const pathname = new URL(request.url).pathname;
      const isPublicEndpoint = pathname.startsWith('/api/public/');
      return optionsResponse(request, env || {}, isPublicEndpoint);
    }

    const dbCheck = requireDatabase(env || {}, request);
    if (!dbCheck.ok) {
      return dbCheck.response;
    }

    return await context.next();
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'Erro desconhecido';
    console.error('[BuffeTech API Middleware Error]', detail);
    return errorJsonResponse(
      'Erro interno inesperado na função serverless. Verifique os bindings e segredos no Cloudflare Pages.',
      'UNHANDLED_WORKER_ERROR',
      500,
      request,
      env || {}
    );
  }
};
