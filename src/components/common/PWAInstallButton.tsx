import { Download, Smartphone } from 'lucide-react';
import { BRAND_CONFIG } from '../../config/brand';
import { usePWAInstall } from '../../hooks/usePWAInstall';

export function PWAInstallButton({ compact = false }: { compact?: boolean }) {
  const { canInstall, isInstalled, isIOS, promptInstall } = usePWAInstall();

  if (isInstalled) return null;

  if (canInstall) {
    return (
      <button
        type="button"
        onClick={() => promptInstall()}
        title={`Instalar aplicativo ${BRAND_CONFIG.name} no celular ou computador`}
        className={
          compact
            ? 'min-h-[40px] px-2.5 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-800 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap'
            : 'h-10 px-4 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap'
        }
      >
        <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>{compact ? 'Instalar App' : 'Instalar Aplicativo (PWA)'}</span>
      </button>
    );
  }

  if (!compact && isIOS) {
    return (
      <p className="text-xs text-slate-600 inline-flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5">
        <Smartphone className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />
        No iPhone/iPad (Safari), toque em <strong>Compartilhar</strong> e selecione{' '}
        <strong>Adicionar à Tela de Início</strong>.
      </p>
    );
  }

  return null;
}
