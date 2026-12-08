import type { EventItem } from '../../types';
import { formatCurrencyBRL, formatDateBR } from '../../utils/formatters';
import type {
  ConsolidatedShoppingItem,
  ConsolidatedShoppingSummary,
  IngredientCategory,
  IngredientItem,
  IngredientUnit,
  RecipeIngredientLine,
  RecipeMenu,
  ShoppingEventSelection,
} from './types';

export const INGREDIENT_CATEGORIES: IngredientCategory[] = [
  'Carnes',
  'Hortifrúti',
  'Bebidas',
  'Laticínios & Frios',
  'Mercearia',
  'Descartáveis',
  'Outros',
];

export const INGREDIENT_UNITS: { value: IngredientUnit; label: string }[] = [
  { value: 'kg', label: 'Quilograma (kg)' },
  { value: 'L', label: 'Litro (L)' },
  { value: 'un', label: 'Unidade (un)' },
];

export function formatQuantityWithUnit(quantity: number, unit: IngredientUnit): string {
  const rounded = Math.round(quantity * 1000) / 1000;
  const formatted = rounded.toLocaleString('pt-BR', {
    minimumFractionDigits: Number.isInteger(rounded) ? 0 : 1,
    maximumFractionDigits: 3,
  });
  return `${formatted} ${unit}`;
}

export function calculateRecipeCmv(
  recipe: Pick<RecipeMenu, 'items'>,
  ingredients: IngredientItem[]
): {
  cmvPerGuest: number;
  lineCosts: {
    ingredientId: string;
    ingredientName: string;
    unit: IngredientUnit;
    unitPrice: number;
    quantityPerGuest: number;
    costPerGuest: number;
  }[];
} {
  const map = new Map(ingredients.map((i) => [i.id, i]));
  let total = 0;
  const lineCosts: {
    ingredientId: string;
    ingredientName: string;
    unit: IngredientUnit;
    unitPrice: number;
    quantityPerGuest: number;
    costPerGuest: number;
  }[] = [];

  for (const line of recipe.items) {
    const ing = map.get(line.ingredientId);
    if (!ing || line.quantityPerGuest <= 0) continue;
    const costPerGuest = Math.round(line.quantityPerGuest * ing.unitPrice * 100) / 100;
    total += costPerGuest;
    lineCosts.push({
      ingredientId: ing.id,
      ingredientName: ing.name,
      unit: ing.unit,
      unitPrice: ing.unitPrice,
      quantityPerGuest: line.quantityPerGuest,
      costPerGuest,
    });
  }

  return {
    cmvPerGuest: Math.round(total * 100) / 100,
    lineCosts,
  };
}

export function calculateSuggestedSalePrice(
  cmvPerGuest: number,
  targetMarginPercent: number
): {
  suggestedPricePerGuest: number;
  cmvPercentOfSale: number;
  grossContributionPerGuest: number;
} {
  const safeMargin = Math.min(95, Math.max(5, targetMarginPercent));
  const cmvRatio = 1 - safeMargin / 100;
  const suggestedPricePerGuest =
    cmvPerGuest > 0 ? Math.round((cmvPerGuest / cmvRatio) * 100) / 100 : 0;
  const grossContributionPerGuest =
    Math.round((suggestedPricePerGuest - cmvPerGuest) * 100) / 100;
  const cmvPercentOfSale =
    suggestedPricePerGuest > 0
      ? Math.round((cmvPerGuest / suggestedPricePerGuest) * 1000) / 10
      : 0;

  return {
    suggestedPricePerGuest,
    cmvPercentOfSale,
    grossContributionPerGuest,
  };
}

export function generateConsolidatedShoppingList(input: {
  selections: ShoppingEventSelection[];
  events: EventItem[];
  recipes: RecipeMenu[];
  ingredients: IngredientItem[];
  checkedIds?: Set<string>;
}): ConsolidatedShoppingSummary {
  const eventMap = new Map(input.events.map((e) => [e.id, e]));
  const recipeMap = new Map(input.recipes.map((r) => [r.id, r]));
  const ingredientMap = new Map(input.ingredients.map((i) => [i.id, i]));
  const checkedSet = input.checkedIds || new Set<string>();

  const aggregated = new Map<string, ConsolidatedShoppingItem>();
  let totalEventsCount = 0;
  let totalGuestsCount = 0;

  for (const sel of input.selections) {
    const ev = eventMap.get(sel.eventId);
    const rec = recipeMap.get(sel.recipeId);
    if (!ev || !rec) continue;

    const guests = sel.guestsOverride ?? ev.guests;
    if (guests <= 0) continue;

    totalEventsCount += 1;
    totalGuestsCount += guests;

    for (const line of rec.items as RecipeIngredientLine[]) {
      const ing = ingredientMap.get(line.ingredientId);
      if (!ing || line.quantityPerGuest <= 0) continue;

      const qtyForEvent = Math.round(line.quantityPerGuest * guests * 1000) / 1000;
      const existing = aggregated.get(ing.id);

      if (existing) {
        existing.totalQuantity = Math.round((existing.totalQuantity + qtyForEvent) * 1000) / 1000;
        existing.estimatedCost = Math.round(existing.totalQuantity * ing.unitPrice * 100) / 100;
        const prevEvent = existing.breakdownByEvent.find((b) => b.eventId === ev.id);
        if (prevEvent) {
          prevEvent.quantity = Math.round((prevEvent.quantity + qtyForEvent) * 1000) / 1000;
        } else {
          existing.breakdownByEvent.push({
            eventId: ev.id,
            eventTitle: ev.title,
            quantity: qtyForEvent,
          });
        }
      } else {
        aggregated.set(ing.id, {
          ingredientId: ing.id,
          name: ing.name,
          category: ing.category,
          unit: ing.unit,
          unitPrice: ing.unitPrice,
          totalQuantity: qtyForEvent,
          estimatedCost: Math.round(qtyForEvent * ing.unitPrice * 100) / 100,
          checked: checkedSet.has(ing.id),
          breakdownByEvent: [
            {
              eventId: ev.id,
              eventTitle: ev.title,
              quantity: qtyForEvent,
            },
          ],
        });
      }
    }
  }

  const items = Array.from(aggregated.values()).sort((a, b) =>
    a.category.localeCompare(b.category) || a.name.localeCompare(b.name)
  );
  const totalEstimatedCost =
    Math.round(items.reduce((sum, item) => sum + item.estimatedCost, 0) * 100) / 100;

  return {
    totalEventsCount,
    totalGuestsCount,
    totalEstimatedCost,
    items,
  };
}

export function buildShoppingListShareText(input: {
  companyName: string;
  selectedEvents: { title: string; date: string; guests: number; recipeName: string }[];
  summary: ConsolidatedShoppingSummary;
}): string {
  const lines: string[] = [
    `*LISTA DE COMPRAS CONSOLIDADA — ${input.companyName.toUpperCase()}*`,
    `Eventos (${input.summary.totalEventsCount}) · ${input.summary.totalGuestsCount} convidados:`,
    ...input.selectedEvents.map(
      (ev) => `• ${ev.title} (${formatDateBR(ev.date)} · ${ev.guests} conv. · ${ev.recipeName})`
    ),
    ``,
    `*ITENS CONSOLIDADOS:*`,
    ...input.summary.items.map(
      (item) =>
        `${item.checked ? '[x]' : '[ ]'} ${item.name}: *${formatQuantityWithUnit(item.totalQuantity, item.unit)}* (${formatCurrencyBRL(item.estimatedCost)})`
    ),
    ``,
    `*Custo Total Estimado:* ${formatCurrencyBRL(input.summary.totalEstimatedCost)}`,
  ];

  return lines.join('\n');
}

export function buildWhatsAppShoppingListUrl(shareText: string): string {
  return `https://wa.me/?text=${encodeURIComponent(shareText)}`;
}
