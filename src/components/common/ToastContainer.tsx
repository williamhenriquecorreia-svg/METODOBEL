import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { useToast } from '../../contexts/ToastContext';

export function ToastContainer() {
  const { toasts, dismissToast } = useToast();

  if (toasts.length === 0) return null;

  return (
    <div
      className="fixed bottom-20 lg:bottom-6 right-4 lg:right-6 z-[60] flex flex-col gap-2.5 w-[calc(100vw-2rem)] max-w-sm pointer-events-none"
      role="region"
      aria-label="Notificações do sistema"
      aria-live="polite"
    >
      {toasts.map((toast) => {
        const iconClass =
          toast.variant === 'error'
            ? 'text-red-600'
            : toast.variant === 'warning'
              ? 'text-amber-600'
              : toast.variant === 'info'
                ? 'text-slate-700'
                : 'text-emerald-600';

        const Icon =
          toast.variant === 'error' || toast.variant === 'warning'
            ? AlertCircle
            : toast.variant === 'info'
              ? Info
              : CheckCircle2;

        return (
          <div
            key={toast.id}
            className="pointer-events-auto bg-white border border-slate-200 rounded-xl shadow-lg shadow-slate-900/10 p-3.5 flex items-start gap-3 transition-all"
          >
            <Icon className={`w-5 h-5 mt-0.5 shrink-0 ${iconClass}`} aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-slate-900 leading-snug">{toast.title}</p>
              {toast.description && (
                <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">{toast.description}</p>
              )}
            </div>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              aria-label="Fechar notificação"
              className="text-slate-400 hover:text-slate-700 p-1 rounded-md transition-colors shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
