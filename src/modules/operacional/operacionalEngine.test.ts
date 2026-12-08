import assert from 'node:assert/strict';
import test from 'node:test';
import type { EventItem } from '../../types';
import {
  buildShoppingListShareText,
  calculateRecipeCmv,
  calculateSuggestedSalePrice,
  generateConsolidatedShoppingList,
} from './operacionalEngine';
import type { IngredientItem, RecipeMenu } from './types';

const SAMPLE_INGREDIENTS: IngredientItem[] = [
  {
    id: 'ing-filet',
    companyId: 'comp-1',
    name: 'Filé Mignon',
    category: 'Carnes',
    unit: 'kg',
    unitPrice: 80,
    updatedAt: '2026-12-01T00:00:00Z',
  },
  {
    id: 'ing-arroz',
    companyId: 'comp-1',
    name: 'Arroz Arbóreo',
    category: 'Mercearia',
    unit: 'kg',
    unitPrice: 25,
    updatedAt: '2026-12-01T00:00:00Z',
  },
  {
    id: 'ing-espumante',
    companyId: 'comp-1',
    name: 'Espumante Brut',
    category: 'Bebidas',
    unit: 'L',
    unitPrice: 60,
    updatedAt: '2026-12-01T00:00:00Z',
  },
];

const SAMPLE_RECIPES: RecipeMenu[] = [
  {
    id: 'rec-a',
    companyId: 'comp-1',
    name: 'Menu Jantar Nobre',
    description: 'Jantar completo',
    targetMarginPercent: 70,
    updatedAt: '2026-12-01T00:00:00Z',
    items: [
      { ingredientId: 'ing-filet', quantityPerGuest: 0.25 }, // R$ 20,00
      { ingredientId: 'ing-arroz', quantityPerGuest: 0.1 }, // R$ 2,50
      { ingredientId: 'ing-espumante', quantityPerGuest: 0.3 }, // R$ 18,00
    ],
  },
  {
    id: 'rec-b',
    companyId: 'comp-1',
    name: 'Coquetel Executivo',
    description: 'Coquetel volante',
    targetMarginPercent: 65,
    updatedAt: '2026-12-01T00:00:00Z',
    items: [
      { ingredientId: 'ing-filet', quantityPerGuest: 0.15 },
      { ingredientId: 'ing-arroz', quantityPerGuest: 0.08 },
    ],
  },
];

const SAMPLE_EVENTS: EventItem[] = [
  {
    id: 'ev-1',
    companyId: 'comp-1',
    clientId: 'cli-1',
    title: 'Casamento Silva',
    eventType: 'Casamento',
    date: '2026-12-14',
    guests: 200,
    venue: 'Villa',
    estimatedValue: 40000,
    status: 'CONFIRMADO',
    createdAt: '',
    updatedAt: '',
  },
  {
    id: 'ev-2',
    companyId: 'comp-1',
    clientId: 'cli-2',
    title: 'Summit Tech',
    eventType: 'Corporativo',
    date: '2026-12-16',
    guests: 100,
    venue: 'Centro',
    estimatedValue: 18000,
    status: 'CONFIRMADO',
    createdAt: '',
    updatedAt: '',
  },
];

test('calculateRecipeCmv calculates per-guest CMV accurately', () => {
  const result = calculateRecipeCmv(SAMPLE_RECIPES[0], SAMPLE_INGREDIENTS);
  assert.equal(result.cmvPerGuest, 40.5);
  assert.equal(result.lineCosts.length, 3);
  assert.equal(result.lineCosts[0].costPerGuest, 20);
});

test('calculateSuggestedSalePrice returns sale price based on target margin', () => {
  const pricing = calculateSuggestedSalePrice(45, 70); // 45 / 0.3 = 150
  assert.equal(pricing.suggestedPricePerGuest, 150);
  assert.equal(pricing.cmvPercentOfSale, 30);
  assert.equal(pricing.grossContributionPerGuest, 105);
});

test('generateConsolidatedShoppingList merges duplicate ingredients across multiple events', () => {
  const summary = generateConsolidatedShoppingList({
    selections: [
      { eventId: 'ev-1', recipeId: 'rec-a' }, // 200 guests
      { eventId: 'ev-2', recipeId: 'rec-b' }, // 100 guests
    ],
    events: SAMPLE_EVENTS,
    recipes: SAMPLE_RECIPES,
    ingredients: SAMPLE_INGREDIENTS,
    checkedIds: new Set(['ing-arroz']),
  });

  assert.equal(summary.totalEventsCount, 2);
  assert.equal(summary.totalGuestsCount, 300);

  // Filé Mignon: (0.25 * 200) + (0.15 * 100) = 50 + 15 = 65 kg -> R$ 5.200,00
  const filet = summary.items.find((i) => i.ingredientId === 'ing-filet');
  assert.ok(filet);
  assert.equal(filet.totalQuantity, 65);
  assert.equal(filet.estimatedCost, 5200);
  assert.equal(filet.breakdownByEvent.length, 2);

  // Arroz: (0.1 * 200) + (0.08 * 100) = 20 + 8 = 28 kg -> R$ 700,00 (checked = true)
  const arroz = summary.items.find((i) => i.ingredientId === 'ing-arroz');
  assert.ok(arroz);
  assert.equal(arroz.totalQuantity, 28);
  assert.equal(arroz.checked, true);

  // Espumante: 0.3 * 200 = 60 L -> R$ 3.600,00
  assert.equal(summary.totalEstimatedCost, 5200 + 700 + 3600);

  const shareText = buildShoppingListShareText({
    companyName: 'Casa Imperial Buffet',
    selectedEvents: [
      { title: 'Casamento Silva', date: '2026-12-14', guests: 200, recipeName: 'Menu Jantar Nobre' },
    ],
    summary,
  });
  assert.match(shareText, /LISTA DE COMPRAS/);
  assert.match(shareText, /Filé Mignon/);
});
