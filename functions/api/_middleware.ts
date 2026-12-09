import { errorJsonResponse, type Env, type PagesFunction } from './_lib/types';

/**
 * Global Cloudflare Pages Functions middleware for `/api/*`.
 * Catches any unexpected runtime error across all API endpoints and returns
 * a structured JSON HTTP 500 response instead of Cloudflare Worker Error 1101.
 */
export const onRequest: PagesFunction<Env> = async (context) => {
  try {
    return await context.next();
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'Erro desconhecido';
    console.error('[BuffeTech API Middleware Error]', detail);
    return errorJsonResponse(
      'Erro interno inesperado na função serverless. Verifique os bindings e segredos no Cloudflare Pages.',
      'UNHANDLED_WORKER_ERROR',
      500,
      context.request,
      context.env || {}
    );
  }
};
