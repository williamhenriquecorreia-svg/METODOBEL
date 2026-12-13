import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Check, RefreshCw, ShieldCheck } from 'lucide-react';
import { apiClient, isCloudflareApiConfigured } from '../../services/apiClient';

declare global {
  interface Window {
    turnstile?: {
      render: (
        container: HTMLElement,
        options: {
          sitekey: string;
          action?: string;
          theme?: 'light' | 'dark' | 'auto';
          appearance?: 'always' | 'execute' | 'interaction-only';
          callback?: (token: string) => void;
          'expired-callback'?: () => void;
          'error-callback'?: () => void;
        }
      ) => string;
      reset: (widgetId?: string) => void;
      remove: (widgetId?: string) => void;
    };
  }
}

interface TurnstileWidgetProps {
  action: 'login' | 'forgot_password';
  resetKey: number;
  onTokenChange: (token: string) => void;
  onAvailabilityChange?: (available: boolean) => void;
}

const TURNSTILE_SCRIPT_ID = 'cf-turnstile-script';
let scriptLoadPromise: Promise<void> | null = null;

function ensureTurnstileScriptLoaded(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (window.turnstile) return Promise.resolve();
  if (scriptLoadPromise) return scriptLoadPromise;

  scriptLoadPromise = new Promise<void>((resolve, reject) => {
    const existing = document.getElementById(TURNSTILE_SCRIPT_ID) as HTMLScriptElement | null;
    if (existing) {
      if (window.turnstile) {
        resolve();
        return;
      }
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener(
        'error',
        () => {
          scriptLoadPromise = null;
          reject(new Error('Falha ao carregar o desafio de segurança.'));
        },
        { once: true }
      );
      return;
    }

    const script = document.createElement('script');
    script.id = TURNSTILE_SCRIPT_ID;
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      scriptLoadPromise = null;
      reject(new Error('Falha ao carregar o desafio de segurança.'));
    };
    document.head.appendChild(script);
  });

  return scriptLoadPromise;
}

function createPreviewToken(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `preview-turnstile-${hex}`;
}

export function TurnstileWidget({
  action,
  resetKey,
  onTokenChange,
  onAvailabilityChange,
}: TurnstileWidgetProps) {
  const apiConfigured = isCloudflareApiConfigured();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);
  const checkboxId = useId();

  const [siteKey, setSiteKey] = useState<string>('');
  const [configLoading, setConfigLoading] = useState<boolean>(apiConfigured);
  const [configAttempt, setConfigAttempt] = useState<number>(0);

  const [previewChecked, setPreviewChecked] = useState(false);
  const [widgetNotice, setWidgetNotice] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Fetch public runtime config from GET /api/public-config (never depends on build-time VITE_TURNSTILE_SITE_KEY)
  useEffect(() => {
    if (!apiConfigured) {
      setConfigLoading(false);
      onAvailabilityChange?.(true);
      return;
    }

    let cancelled = false;
    setConfigLoading(true);

    apiClient
      .getPublicConfig(configAttempt > 0)
      .then((cfg) => {
        if (cancelled) return;
        const resolvedKey = cfg.turnstileSiteKey.trim();
        setSiteKey(resolvedKey);
        setConfigLoading(false);
        onAvailabilityChange?.(resolvedKey.length > 0);
      })
      .catch(() => {
        if (cancelled) return;
        setSiteKey('');
        setConfigLoading(false);
        onAvailabilityChange?.(false);
      });

    return () => {
      cancelled = true;
    };
  }, [apiConfigured, configAttempt, onAvailabilityChange]);

  const resetRenderedWidget = useCallback(() => {
    onTokenChange('');
    setLoadError(null);
    setWidgetNotice(null);
    if (widgetIdRef.current && window.turnstile) {
      try {
        window.turnstile.reset(widgetIdRef.current);
      } catch {
        // ignore reset error
      }
    }
  }, [onTokenChange]);

  // Render managed Cloudflare Turnstile widget once runtime siteKey is available
  useEffect(() => {
    if (!apiConfigured || !siteKey) return;
    let cancelled = false;

    ensureTurnstileScriptLoaded()
      .then(() => {
        if (cancelled || !containerRef.current || !window.turnstile) return;
        setLoadError(null);
        setWidgetNotice(null);
        containerRef.current.innerHTML = '';
        widgetIdRef.current = window.turnstile.render(containerRef.current, {
          sitekey: siteKey,
          action,
          theme: 'light',
          appearance: 'always',
          callback: (token: string) => {
            setLoadError(null);
            setWidgetNotice(null);
            onTokenChange(token);
          },
          'expired-callback': () => {
            onTokenChange('');
            setWidgetNotice('Verificação expirada. Conclua o desafio novamente.');
            if (widgetIdRef.current && window.turnstile) {
              try {
                window.turnstile.reset(widgetIdRef.current);
              } catch {
                // ignore reset error
              }
            }
          },
          'error-callback': () => {
            onTokenChange('');
            setLoadError('Não foi possível validar o desafio de segurança. Tente novamente.');
          },
        });
      })
      .catch(() => {
        if (!cancelled) {
          onTokenChange('');
          setLoadError('Não foi possível carregar a verificação de segurança. Tente novamente.');
        }
      });

    return () => {
      cancelled = true;
      if (widgetIdRef.current && window.turnstile) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch {
          // ignore cleanup failure
        }
        widgetIdRef.current = null;
      }
    };
  }, [apiConfigured, siteKey, action, onTokenChange]);

  // Reset widget token whenever parent requests a reset (e.g. failed login or tab switch)
  useEffect(() => {
    if (resetKey === 0) return;
    onTokenChange('');
    setPreviewChecked(false);
    setWidgetNotice(null);
    if (apiConfigured && siteKey && widgetIdRef.current && window.turnstile) {
      try {
        window.turnstile.reset(widgetIdRef.current);
      } catch {
        // ignore reset failure
      }
    }
  }, [resetKey, apiConfigured, siteKey, onTokenChange]);

  if (apiConfigured) {
    if (configLoading) {
      return (
        <div
          aria-live="polite"
          className="min-h-[66px] rounded-lg border border-slate-200 bg-slate-50/70 px-3.5 py-3 flex items-center gap-2.5 text-xs text-slate-500"
        >
          <RefreshCw className="w-4 h-4 animate-spin text-slate-400 shrink-0" aria-hidden="true" />
          <span>Carregando verificação de segurança...</span>
        </div>
      );
    }

    if (siteKey) {
      return (
        <div className="space-y-1.5">
          <div
            ref={containerRef}
            className="min-h-[66px] rounded-lg border border-slate-200 bg-slate-50/60 flex items-center justify-center p-1"
          />
          {widgetNotice && (
            <p className="text-xs text-amber-700" role="status">
              {widgetNotice}
            </p>
          )}
          {loadError && (
            <div className="flex items-center justify-between gap-2 text-xs text-red-600" role="alert">
              <span>{loadError}</span>
              <button
                type="button"
                onClick={resetRenderedWidget}
                className="font-semibold underline hover:text-red-700 shrink-0"
              >
                Tentar novamente
              </button>
            </div>
          )}
        </div>
      );
    }

    // Generic, professional message without exposing internal variable names or provider details
    return (
      <div
        role="alert"
        className="rounded-lg border border-amber-200 bg-amber-50/80 p-3 text-xs text-amber-950 leading-relaxed flex items-start justify-between gap-3"
      >
        <span>
          Verificação de segurança temporariamente indisponível. Tente novamente em alguns minutos ou
          fale com o suporte.
        </span>
        <button
          type="button"
          onClick={() => setConfigAttempt((prev) => prev + 1)}
          className="font-semibold text-amber-900 underline hover:text-amber-700 shrink-0"
        >
          Atualizar
        </button>
      </div>
    );
  }

  // Offline local-preview checkbox (only when VITE_API_BASE_URL is empty)
  return (
    <div className="rounded-lg border border-slate-300 bg-slate-50/70 px-3.5 py-3 flex items-center justify-between gap-3">
      <label htmlFor={checkboxId} className="flex items-center gap-3 cursor-pointer select-none">
        <span className="relative flex items-center justify-center w-5 h-5">
          <input
            id={checkboxId}
            type="checkbox"
            checked={previewChecked}
            onChange={(e) => {
              const next = e.target.checked;
              setPreviewChecked(next);
              onTokenChange(next ? createPreviewToken() : '');
            }}
            className="peer sr-only"
          />
          <span
            className={`w-5 h-5 rounded border flex items-center justify-center transition-colors ${
              previewChecked
                ? 'bg-emerald-600 border-emerald-600 text-white'
                : 'bg-white border-slate-400'
            }`}
          >
            {previewChecked && <Check className="w-3.5 h-3.5" aria-hidden="true" />}
          </span>
        </span>
        <span className="text-sm font-medium text-slate-800">Não sou um robô</span>
      </label>
      <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
        <ShieldCheck className="w-4 h-4 text-amber-600" aria-hidden="true" />
        <span>Verificação local</span>
      </div>
    </div>
  );
}
