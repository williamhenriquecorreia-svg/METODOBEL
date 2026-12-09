/**
 * Configuração centralizada da marca da plataforma SaaS.
 * Para renomear a plataforma no futuro, edite apenas este arquivo.
 */
export const BRAND_CONFIG = {
  name: 'BuffeTech',
  shortName: 'BuffeTech',
  payName: 'BuffeTech Pay',
  monogram: 'BT',
  tagline: 'Gestão & Fintech para Buffets e Eventos',
  supportEmail: 'suporte@buffetech.com.br',
  defaultSplitFee: {
    pixFixedFee: 2.9,
    boletoFixedFee: 2.9,
    cardPercentFee: 1.5,
  },
} as const;

export type BrandConfig = typeof BRAND_CONFIG;
