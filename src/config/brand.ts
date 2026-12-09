/**
 * Configuração centralizada da marca da plataforma SaaS.
 * Para renomear a plataforma no futuro, edite apenas este arquivo.
 */
export const BRAND_CONFIG = {
  name: 'Método B.E.L',
  shortName: 'B.E.L',
  monogram: 'B',
  tagline: 'Gestão, Aceleração e Mentoria Executiva para Buffets e Eventos',
  supportEmail: 'suporte@metodobel.com.br',
  defaultSplitFee: {
    pixFixedFee: 2.9,
    boletoFixedFee: 2.9,
    cardPercentFee: 1.5,
  },
} as const;

export type BrandConfig = typeof BRAND_CONFIG;
