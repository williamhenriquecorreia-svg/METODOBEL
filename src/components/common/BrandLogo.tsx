import { BRAND_CONFIG } from '../../config/brand';

interface BrandLogoProps {
  variant?: 'dark' | 'light';
  collapsed?: boolean;
  size?: 'sm' | 'md' | 'lg';
}

export function BrandLogo({
  variant = 'dark',
  collapsed = false,
  size = 'md',
}: BrandLogoProps) {
  const isLightText = variant === 'dark';
  const markSize =
    size === 'sm' ? 'h-8 w-8 text-sm' : size === 'lg' ? 'h-11 w-11 text-lg' : 'h-9 w-9 text-base';
  const titleSize =
    size === 'sm' ? 'text-base' : size === 'lg' ? 'text-2xl' : 'text-lg';

  const fullName: string = BRAND_CONFIG.name;
  const shortName: string = BRAND_CONFIG.shortName;
  const hasShortSuffix =
    Boolean(shortName) && fullName.endsWith(shortName) && fullName !== shortName;
  const prefix = hasShortSuffix
    ? fullName.slice(0, fullName.length - shortName.length)
    : fullName;

  return (
    <div className="flex items-center gap-3 min-w-0 shrink-0">
      <div
        className={`${markSize} rounded-lg bg-gradient-to-br from-amber-500 to-amber-600 text-zinc-950 font-serif font-bold flex items-center justify-center shrink-0 shadow-xs`}
        aria-hidden="true"
      >
        {BRAND_CONFIG.monogram}
      </div>
      {!collapsed && (
        <span
          className={`${titleSize} font-serif font-semibold tracking-tight whitespace-nowrap ${
            isLightText ? 'text-white' : 'text-slate-900'
          }`}
        >
          {hasShortSuffix ? (
            <>
              {prefix}
              <span className="text-amber-500">{BRAND_CONFIG.shortName}</span>
            </>
          ) : (
            BRAND_CONFIG.name
          )}
        </span>
      )}
    </div>
  );
}
