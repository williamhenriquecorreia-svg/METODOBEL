import {
  Briefcase,
  Building2,
  CalendarHeart,
  ChefHat,
  Crown,
  GraduationCap,
  LayoutDashboard,
  Package,
  Scale,
  Settings,
  Store,
  TrendingUp,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { BRAND_CONFIG } from '../../config/brand';
import type { AddonModuleId, AppRouteId, CoreRouteId } from '../../types';

export interface NavItemConfig {
  id: AppRouteId;
  label: string;
  shortLabel: string;
  icon: LucideIcon;
}

export const CORE_NAV_ITEMS: NavItemConfig[] = [
  { id: 'dashboard', label: 'Visão Geral', shortLabel: 'Início', icon: LayoutDashboard },
  {
    id: 'clientes-eventos',
    label: 'Clientes & Eventos',
    shortLabel: 'Eventos',
    icon: CalendarHeart,
  },
  {
    id: 'mentoria',
    label: `Mentoria ${BRAND_CONFIG.shortName}`,
    shortLabel: 'Mentoria',
    icon: GraduationCap,
  },
  { id: 'empresas', label: 'Minhas Operações', shortLabel: 'Operações', icon: Building2 },
  { id: 'loja-modulos', label: 'Loja de Módulos', shortLabel: 'Módulos', icon: Store },
];

export const ADDON_NAV_ITEMS: (NavItemConfig & { id: AddonModuleId })[] = [
  { id: 'financeiro', label: 'Financeiro & Cobranças', shortLabel: 'Financeiro', icon: Wallet },
  { id: 'juridico', label: 'Jurídico & Contratos', shortLabel: 'Jurídico', icon: Scale },
  { id: 'comercial', label: 'Comercial & CRM', shortLabel: 'Comercial', icon: TrendingUp },
  { id: 'operacional', label: 'Operacional & Compras', shortLabel: 'Operacional', icon: ChefHat },
  { id: 'equipe', label: 'Equipe & Freelancers', shortLabel: 'Equipe', icon: Users },
  { id: 'acervo', label: 'Acervo & Estoque', shortLabel: 'Acervo', icon: Package },
];

export const ADMIN_NAV_ITEM: NavItemConfig = {
  id: 'torre-mentor',
  label: 'Torre do Mentor',
  shortLabel: 'Torre',
  icon: Crown,
};

export const SETTINGS_NAV_ITEM: NavItemConfig = {
  id: 'configuracoes',
  label: 'Configurações',
  shortLabel: 'Ajustes',
  icon: Settings,
};

export const ROUTE_TITLES: Record<AppRouteId, string> = {
  dashboard: 'Visão Geral',
  'clientes-eventos': 'Clientes & Eventos',
  mentoria: `Mentoria ${BRAND_CONFIG.shortName}`,
  empresas: 'Minhas Operações',
  'loja-modulos': 'Loja de Módulos',
  configuracoes: 'Configurações',
  financeiro: 'Financeiro & Cobranças',
  juridico: 'Jurídico & Contratos',
  comercial: 'Comercial & CRM',
  operacional: 'Operacional & Compras',
  equipe: 'Equipe & Freelancers',
  acervo: 'Acervo & Estoque',
  'torre-mentor': 'Torre do Mentor',
};

export const MODULE_ICON_MAP: Record<AddonModuleId | CoreRouteId, LucideIcon> = {
  dashboard: LayoutDashboard,
  'clientes-eventos': CalendarHeart,
  mentoria: GraduationCap,
  empresas: Building2,
  'loja-modulos': Store,
  configuracoes: Settings,
  financeiro: Wallet,
  juridico: Scale,
  comercial: TrendingUp,
  operacional: ChefHat,
  equipe: Users,
  acervo: Package,
};

export { Briefcase };
