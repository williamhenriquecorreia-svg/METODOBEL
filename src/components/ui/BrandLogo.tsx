import { BRAND_CONFIG } from '../../config/brand';

export interface BrandLogoProps {
  /**
   * full: ícone + tipografia "BuffeTech"
   * icon: apenas o símbolo minimalista da cúpula + seta de crescimento
   * pay: ícone + tipografia "BuffeTech" + selo dourado "PAY"
   */
  variant?: 'full' | 'icon' | 'pay';
  /**
   * Superfície onde a marca é aplicada:
   * - 'dark': fundo escuro ("Buffe" em branco)
   * - 'light': fundo claro ("Buffe" em zinc-900)
   */
  surface?: 'dark' | 'light';
  size?: 'sm' | 'md' | 'lg';
  showTagline?: boolean;
  className?: string;
}

const SIZE_STYLES = {
  sm: {
    icon: 'h-8 w-8',
    wordmark: 'text-base leading-none',
    payBadge: 'text-[9px] px-1.5 py-0.5 tracking-[0.14em]',
    tagline: 'text-[9px]',
    gap: 'gap-2',
  },
  md: {
    icon: 'h-10 w-10',
    wordmark: 'text-xl leading-none',
    payBadge: 'text-[10px] px-1.5 py-0.5 tracking-[0.16em]',
    tagline: 'text-[10px]',
    gap: 'gap-2.5',
  },
  lg: {
    icon: 'h-12 w-12',
    wordmark: 'text-2xl sm:text-[26px] leading-none',
    payBadge: 'text-[11px] px-2 py-0.5 tracking-[0.16em]',
    tagline: 'text-[11px]',
    gap: 'gap-3',
  },
} as const;

/**
 * Ícone oficial da BuffeTech (/public/buffetech-icon.png):
 * Cúpula/cloche de buffet dourada integrada a uma seta ascendente de crescimento financeiro.
 */
export function BrandLogoMark({
  className = 'h-10 w-10',
}: {
  className?: string;
  goldColor?: string;
}) {
  return (
    <img
      src="/buffetech-icon.png"
      alt=""
      aria-hidden="true"
      decoding="async"
      className={`${className} object-contain shrink-0 select-none`}
    />
  );
}

export function BrandLogo({
  variant = 'full',
  surface = 'dark',
  size = 'md',
  showTagline = false,
  className = '',
}: BrandLogoProps) {
  const styles = SIZE_STYLES[size];
  const isDark = surface === 'dark';
  const goldHex = isDark ? '#D4AF37' : '#C59B27';

  // Divide "BuffeTech" em "Buffe" + "Tech" respeitando BRAND_CONFIG.name
  const rawName: string = BRAND_CONFIG.name;
  const techIndex = rawName.toLowerCase().indexOf('tech');
  const firstPart = techIndex > 0 ? rawName.slice(0, techIndex) : rawName;
  const secondPart = techIndex > 0 ? rawName.slice(techIndex) : '';

  if (variant === 'icon') {
    return (
      <span
        className={`inline-flex items-center justify-center shrink-0 ${className}`}
        aria-label={BRAND_CONFIG.name}
      >
        <BrandLogoMark className={styles.icon} />
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center ${styles.gap} min-w-0 shrink-0 select-none ${className}`}
      aria-label={variant === 'pay' ? BRAND_CONFIG.payName : BRAND_CONFIG.name}
    >
      <BrandLogoMark className={styles.icon} />
      <span className="inline-flex flex-col min-w-0">
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <span className={`${styles.wordmark} font-sans font-bold tracking-tight`}>
            <span className={isDark ? 'text-white' : 'text-zinc-900'}>{firstPart}</span>
            {secondPart && (
              <span style={{ color: goldHex }} className="font-bold">
                {secondPart}
              </span>
            )}
          </span>
          {variant === 'pay' && (
            <span
              className={`${styles.payBadge} font-mono font-bold uppercase rounded border leading-none whitespace-nowrap ${
                isDark
                  ? 'bg-[#D4AF37]/15 border-[#D4AF37]/50 text-[#E5C158]'
                  : 'bg-amber-50 border-amber-500/50 text-amber-800'
              }`}
            >
              PAY
            </span>
          )}
        </span>
        {showTagline && (
          <span
            className={`${styles.tagline} font-medium tracking-[0.12em] uppercase mt-1 truncate ${
              isDark ? 'text-zinc-400' : 'text-zinc-500'
            }`}
          >
            {BRAND_CONFIG.tagline}
          </span>
        )}
      </span>
    </span>
  );
}
