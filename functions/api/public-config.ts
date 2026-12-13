import {
  jsonResponse,
  optionsResponse,
  safeHandler,
  type Env,
  type PagesFunction,
} from './_lib/types';

export const onRequestOptions: PagesFunction<Env> = async ({ request, env }) =>
  optionsResponse(request, env, true);

/**
 * GET /api/public-config
 * Public, strictly read-only runtime configuration needed by the login & recovery screens.
 *
 * Security invariants:
 * - Reads `TURNSTILE_SITE_KEY` at runtime (with `VITE_TURNSTILE_SITE_KEY` fallback only).
 * - NEVER returns any secret (`TURNSTILE_SECRET_KEY`, `JWT_SECRET`, `TOTP_ENCRYPTION_KEY`,
 *   `EMAIL_API_KEY`, `WEBHOOK_API_KEY`, `PAYMENT_GATEWAY_KEY`, `INITIAL_*_PASSWORD`, etc.).
 */
export const onRequestGet: PagesFunction<Env> = safeHandler(async ({ request, env }) => {
  const runtimeKey =
    typeof env?.TURNSTILE_SITE_KEY === 'string' ? env.TURNSTILE_SITE_KEY.trim() : '';
  const legacyViteKey =
    typeof env?.VITE_TURNSTILE_SITE_KEY === 'string' ? env.VITE_TURNSTILE_SITE_KEY.trim() : '';
  const turnstileSiteKey = runtimeKey || legacyViteKey;

  if (!turnstileSiteKey) {
    console.warn(
      '[BuffeTech PublicConfig] TURNSTILE_SITE_KEY não configurada no ambiente Cloudflare Pages.'
    );
  }

  return jsonResponse(
    {
      ok: true,
      turnstileSiteKey,
      turnstileEnabled: turnstileSiteKey.length > 0,
    },
    200,
    request,
    env,
    true
  );
}, true);
