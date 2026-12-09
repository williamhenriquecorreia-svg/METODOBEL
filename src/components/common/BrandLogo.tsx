import { BrandLogo as OfficialBrandLogo } from '../ui/BrandLogo';

interface LegacyBrandLogoProps {
  /**
   * Compatibilidade com assinatura anterior ('dark' | 'light') e nova ('full' | 'icon' | 'pay').
   */
  variant?: 'dark' | 'light' | 'full' | 'icon' | 'pay';
  surface?: 'dark' | 'light';
  collapsed?: boolean;
  size?: 'sm' | 'md' | 'lg';
  showTagline?: boolean;
  className?: string;
}

export function BrandLogo({
  variant = 'dark',
  surface,
  collapsed = false,
  size = 'md',
  showTagline = false,
  className,
}: LegacyBrandLogoProps) {
  const resolvedSurface: 'dark' | 'light' =
    surface ?? (variant === 'light' ? 'light' : 'dark');
  const resolvedVariant: 'full' | 'icon' | 'pay' = collapsed
    ? 'icon'
    : variant === 'icon' || variant === 'pay' || variant === 'full'
      ? variant
      : 'full';

  return (
    <OfficialBrandLogo
      variant={resolvedVariant}
      surface={resolvedSurface}
      size={size}
      showTagline={showTagline}
      className={className}
    />
  );
}
