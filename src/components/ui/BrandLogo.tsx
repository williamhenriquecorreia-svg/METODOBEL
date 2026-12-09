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
    icon: 'h-7 w-8',
    wordmark: 'text-base leading-none',
    payBadge: 'text-[9px] px-1.5 py-0.5 tracking-[0.14em]',
    tagline: 'text-[9px]',
    gap: 'gap-2',
  },
  md: {
    icon: 'h-9 w-10',
    wordmark: 'text-xl leading-none',
    payBadge: 'text-[10px] px-1.5 py-0.5 tracking-[0.16em]',
    tagline: 'text-[10px]',
    gap: 'gap-2.5',
  },
  lg: {
    icon: 'h-11 w-12',
    wordmark: 'text-2xl sm:text-[26px] leading-none',
    payBadge: 'text-[11px] px-2 py-0.5 tracking-[0.16em]',
    tagline: 'text-[11px]',
    gap: 'gap-3',
  },
} as const;

/**
 * Ícone SVG oficial da BuffeTech:
 * Cúpula/cloche de buffet dourada integrada a uma seta ascendente de crescimento financeiro.
 */
export function BrandLogoMark({
  className = 'h-9 w-10',
  goldColor = '#D4AF37',
}: {
  className?: string;
  goldColor?: string;
}) {
  return (
    <svg
      viewBox="0 0 120 96"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`${className} shrink-0`}
      aria-hidden="true"
    >
      {/* Topo da cúpula (alça esférica) */}
      <circle cx="60" cy="17" r="6.5" fill={goldColor} />
      <rect x="56.5" y="21.5" width="7" height="8" rx="1.5" fill={goldColor} />

      {/* Arco esquerdo e superior da cúpula com base horizontal esquerda */}
      <path
        d="M41.5 72 H18.5 A41.5 41.5 0 0 1 84.4 38.4"
        stroke={goldColor}
        strokeWidth="6"
        strokeLinecap="butt"
        strokeLinejoin="miter"
      />

      {/* Arco inferior direito da cúpula + base horizontal direita (após abertura da seta) */}
      <path
        d="M97.2 53.6 A41.5 41.5 0 0 1 101.5 72 H59"
        stroke={goldColor}
        strokeWidth="6"
        strokeLinecap="butt"
        strokeLinejoin="miter"
      />

      {/* Brilho interno em meia-lua no lado esquerdo da cúpula */}
      <path
        d="M27.5 72 C29.5 55.5 38 44 51.5 38.5 C41.5 46 35.2 57 33.8 72 Z"
        fill={goldColor}
      />

      {/* Bandeja inferior sólida com cantos inferiores arredondados */}
      <path
        d="M9 80 H111 C110 86.5 105 90 99 90 H21 C15 90 10 86.5 9 80 Z"
        fill={goldColor}
      />

      {/* Seta ascendente de crescimento financeiro saindo da bandeja e cruzando a cúpula */}
      <path
        d="M42.5 83.5 L69 51.5 L78.5 60.5 L103.5 30"
        stroke={goldColor}
        strokeWidth="6.8"
        strokeLinecap="butt"
        strokeLinejoin="miter"
      />

      {/* Ponta triangular da seta ascendente */}
      <polygon points="113,18.5 94.5,23.5 109.5,36.5" fill={goldColor} />
    </svg>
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
        <BrandLogoMark className={styles.icon} goldColor={goldHex} />
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center ${styles.gap} min-w-0 shrink-0 select-none ${className}`}
      aria-label={variant === 'pay' ? BRAND_CONFIG.payName : BRAND_CONFIG.name}
    >
      <BrandLogoMark className={styles.icon} goldColor={goldHex} />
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
