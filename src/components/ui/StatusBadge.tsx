type BadgeTone = 'success' | 'warning' | 'danger' | 'neutral' | 'gold';

interface StatusBadgeProps {
  label: string;
  tone?: BadgeTone;
}

const TONE_CLASSES: Record<BadgeTone, { dot: string; text: string }> = {
  success: { dot: 'bg-emerald-600', text: 'text-emerald-700' },
  warning: { dot: 'bg-amber-500', text: 'text-amber-700' },
  danger: { dot: 'bg-red-600', text: 'text-red-600' },
  gold: { dot: 'bg-amber-600', text: 'text-amber-700' },
  neutral: { dot: 'bg-slate-400', text: 'text-slate-600' },
};

export function StatusBadge({ label, tone = 'neutral' }: StatusBadgeProps) {
  const styles = TONE_CLASSES[tone];
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap ${styles.text}`}>
      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${styles.dot}`} aria-hidden="true" />
      {label}
    </span>
  );
}
