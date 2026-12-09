import { useEffect, useState } from 'react';
import { Wifi, WifiOff } from 'lucide-react';

export function useOnlineStatus(): boolean {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const goOffline = () => setIsOnline(false);
    const goOnline = () => setIsOnline(true);

    window.addEventListener('offline', goOffline);
    window.addEventListener('online', goOnline);
    return () => {
      window.removeEventListener('offline', goOffline);
      window.removeEventListener('online', goOnline);
    };
  }, []);

  return isOnline;
}

export function ConnectionStatusBadge() {
  const isOnline = useOnlineStatus();

  return (
    <span
      role="status"
      aria-live="polite"
      title={
        isOnline
          ? 'Conectado — dados sincronizados e prontos para uso offline'
          : 'Modo Offline Ativo — Ordem de Serviço, Acervo e Convidados disponíveis no aparelho'
      }
      className={`inline-flex items-center gap-1.5 px-2.5 h-8 rounded-lg border text-[11px] font-medium whitespace-nowrap transition-colors ${
        isOnline
          ? 'border-slate-200 bg-slate-50 text-slate-600'
          : 'border-amber-300 bg-amber-50 text-amber-800'
      }`}
    >
      {isOnline ? (
        <>
          <Wifi className="w-3.5 h-3.5 text-emerald-600 shrink-0" aria-hidden="true" />
          <span className="hidden md:inline">Online</span>
        </>
      ) : (
        <>
          <WifiOff className="w-3.5 h-3.5 text-amber-700 shrink-0" aria-hidden="true" />
          <span>Modo Offline Ativo</span>
        </>
      )}
    </span>
  );
}

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      className="bg-amber-600 text-white text-xs font-medium px-4 py-2 flex items-center justify-center gap-2 no-print"
    >
      <WifiOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>
        Modo Offline Ativo — Ordem de Serviço, Checklist de Acervo e Lista de Convidados seguem
        salvos neste dispositivo.
      </span>
    </div>
  );
}
