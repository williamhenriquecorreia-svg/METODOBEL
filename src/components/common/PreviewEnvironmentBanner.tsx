import { FlaskConical } from 'lucide-react';
import { isCloudflareApiConfigured } from '../../services/apiClient';

export const PREVIEW_ENVIRONMENT_WARNING =
  'Ambiente de teste/preview — dados e login não são os de produção';

export const PREVIEW_ENVIRONMENT_SUBTEXT =
  'Contas, senhas e registros usados aqui ficam apenas no navegador local (localStorage) e não correspondem ao banco D1 publicado.';

export function shouldShowPreviewBanner(explicitBaseUrl?: string): boolean {
  return !isCloudflareApiConfigured(explicitBaseUrl);
}

/**
 * Permanent, non-dismissible top banner shown ONLY when running outside a published
 * domain connected to the real Cloudflare Pages API (e.g. AI Studio preview / localhost).
 * Never renders on published production or Cloudflare Pages domains.
 */
export function PreviewEnvironmentBanner() {
  if (!shouldShowPreviewBanner()) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="preview-environment-banner"
      className="sticky top-0 z-50 w-full bg-amber-400 text-zinc-950 border-b border-amber-500 px-4 py-2 shadow-xs"
    >
      <div className="max-w-[1440px] mx-auto flex flex-col sm:flex-row sm:items-center sm:justify-center gap-1 sm:gap-2.5 text-center sm:text-left">
        <span className="inline-flex items-center justify-center gap-1.5 text-xs font-bold tracking-tight">
          <FlaskConical className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{PREVIEW_ENVIRONMENT_WARNING}</span>
        </span>
        <span className="text-[11px] font-medium text-zinc-900/90 leading-snug">
          {PREVIEW_ENVIRONMENT_SUBTEXT}
        </span>
      </div>
    </div>
  );
}
