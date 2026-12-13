import React, { useEffect, useId, useRef, useState } from 'react';
import { Check, ShieldCheck } from 'lucide-react';
import { isCloudflareApiConfigured, readTurnstileSiteKey } from '../../services/apiClient';

declare global {
  interface Window {
    turnstile?: {
      render: (
        container: HTMLElement,
        options: {
          sitekey: string;
          action?: string;
          theme?: 'light' | 'dark' | 'auto';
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
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('Turnstile script failed')), {
        once: true,
      });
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
      reject(new Error('Não foi possível carregar o desafio anti-robô da Cloudflare.'));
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

export function TurnstileWidget({ action, resetKey, onTokenChange }: TurnstileWidgetProps) {
  const siteKey = readTurnstileSiteKey();
  const apiConfigured = isCloudflareApiConfigured();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);
  const checkboxId = useId();

  const [previewChecked, setPreviewChecked] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Managed Cloudflare Turnstile widget when VITE_TURNSTILE_SITE_KEY is configured
  useEffect(() => {
    if (!siteKey) return;
    let cancelled = false;

    ensureTurnstileScriptLoaded()
      .then(() => {
        if (cancelled || !containerRef.current || !window.turnstile) return;
        setLoadError(null);
        containerRef.current.innerHTML = '';
        widgetIdRef.current = window.turnstile.render(containerRef.current, {
          sitekey: siteKey,
          action,
          theme: 'light',
          callback: (token: string) => onTokenChange(token),
          'expired-callback': () => onTokenChange(''),
          'error-callback': () => onTokenChange(''),
        });
      })
      .catch((err) => {
        if (!cancelled) {
          setLoadError(
            err instanceof Error ? err.message : 'Falha ao iniciar verificação anti-robô.'
          );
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
  }, [siteKey, action, onTokenChange]);

  // Reset widget token whenever parent requests a reset (e.g. failed login or tab switch)
  useEffect(() => {
    if (resetKey === 0) return;
    onTokenChange('');
    setPreviewChecked(false);
    if (siteKey && widgetIdRef.current && window.turnstile) {
      try {
        window.turnstile.reset(widgetIdRef.current);
      } catch {
        // ignore reset failure
      }
    }
  }, [resetKey, siteKey, onTokenChange]);

  if (siteKey) {
    return (
      <div className="space-y-1.5">
        <div
          ref={containerRef}
          className="min-h-[66px] rounded-lg border border-slate-200 bg-slate-50/60 flex items-center justify-center p-1"
        />
        {loadError && (
          <p className="text-xs text-red-600" role="alert">
            {loadError}
          </p>
        )}
      </div>
    );
  }

  if (apiConfigured) {
    return (
      <div
        role="alert"
        className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 leading-relaxed"
      >
        Verificação anti-robô aguardando configuração da variável{' '}
        <span className="font-mono font-semibold">VITE_TURNSTILE_SITE_KEY</span> no Cloudflare
        Pages.
      </div>
    );
  }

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
        <span>Cloudflare Turnstile</span>
      </div>
    </div>
  );
}
