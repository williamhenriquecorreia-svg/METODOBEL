export type OperacionalTabId = 'insumos' | 'cardapios' | 'compras';

export type IngredientCategory =
  | 'Carnes'
  | 'Hortifrúti'
  | 'Bebidas'
  | 'Laticínios & Frios'
  | 'Mercearia'
  | 'Descartáveis'
  | 'Outros';

export type IngredientUnit = 'kg' | 'L' | 'un';

export interface IngredientItem {
  id: string;
  companyId: string;
  name: string;
  category: IngredientCategory;
  unit: IngredientUnit;
  unitPrice: number;
  supplier?: string;
  isTestData?: boolean;
  testBatchId?: string;
  testKind?: 'PF' | 'PJ';
  updatedAt: string;
}

export interface RecipeIngredientLine {
  ingredientId: string;
  quantityPerGuest: number;
}

export interface RecipeMenu {
  id: string;
  companyId: string;
  name: string;
  description: string;
  targetMarginPercent: number;
  items: RecipeIngredientLine[];
  isTestData?: boolean;
  testBatchId?: string;
  testKind?: 'PF' | 'PJ';
  updatedAt: string;
}

export interface ShoppingEventSelection {
  eventId: string;
  recipeId: string;
  guestsOverride?: number;
}

export interface ConsolidatedShoppingBreakdown {
  eventId: string;
  eventTitle: string;
  quantity: number;
}

export interface ConsolidatedShoppingItem {
  ingredientId: string;
  name: string;
  category: IngredientCategory;
  unit: IngredientUnit;
  unitPrice: number;
  totalQuantity: number;
  estimatedCost: number;
  checked: boolean;
  breakdownByEvent: ConsolidatedShoppingBreakdown[];
}

export interface ConsolidatedShoppingSummary {
  totalEventsCount: number;
  totalGuestsCount: number;
  totalEstimatedCost: number;
  items: ConsolidatedShoppingItem[];
}
