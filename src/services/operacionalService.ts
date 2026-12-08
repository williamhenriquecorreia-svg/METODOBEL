import type {
  IngredientCategory,
  IngredientItem,
  IngredientUnit,
  RecipeIngredientLine,
  RecipeMenu,
} from '../modules/operacional/types';

const STORAGE_KEY = 'metodo_bel_operacional_v1';

interface OperacionalDb {
  ingredients: IngredientItem[];
  recipes: RecipeMenu[];
  checkedByCompany: Record<string, string[]>;
}

function seedCompanyOperacional(companyId: string): {
  ingredients: IngredientItem[];
  recipes: RecipeMenu[];
} {
  const now = new Date().toISOString();
  const ingredients: IngredientItem[] = [
    {
      id: `ing-${companyId}-filet`,
      companyId,
      name: 'Filé Mignon Limpo (Medalhão)',
      category: 'Carnes',
      unit: 'kg',
      unitPrice: 84.9,
      supplier: 'Frigorífico Nobre',
      updatedAt: now,
    },
    {
      id: `ing-${companyId}-salmao`,
      companyId,
      name: 'Salmão Fresco em Postas',
      category: 'Carnes',
      unit: 'kg',
      unitPrice: 78.0,
      supplier: 'Pescados Atlântico',
      updatedAt: now,
    },
    {
      id: `ing-${companyId}-arroz`,
      companyId,
      name: 'Arroz Arbóreo Italiano',
      category: 'Mercearia',
      unit: 'kg',
      unitPrice: 24.5,
      supplier: 'Empório Central',
      updatedAt: now,
    },
    {
      id: `ing-${companyId}-queijo`,
      companyId,
      name: 'Queijo Parmesão Maturado 12m',
      category: 'Laticínios & Frios',
      unit: 'kg',
      unitPrice: 92.0,
      supplier: 'Laticínios Serra',
      updatedAt: now,
    },
    {
      id: `ing-${companyId}-folhas`,
      companyId,
      name: 'Mix de Folhas Nobres & Rúcula',
      category: 'Hortifrúti',
      unit: 'kg',
      unitPrice: 22.0,
      supplier: 'Horta Fresca CEASA',
      updatedAt: now,
    },
    {
      id: `ing-${companyId}-espumante`,
      companyId,
      name: 'Espumante Brut Nacional',
      category: 'Bebidas',
      unit: 'L',
      unitPrice: 54.0,
      supplier: 'Adega Prime',
      updatedAt: now,
    },
    {
      id: `ing-${companyId}-guardanapo`,
      companyId,
      name: 'Guardanapo Airlaid Premium',
      category: 'Descartáveis',
      unit: 'un',
      unitPrice: 1.45,
      supplier: 'Embalagens Festa',
      updatedAt: now,
    },
  ];

  const recipes: RecipeMenu[] = [
    {
      id: `rec-${companyId}-signature`,
      companyId,
      name: 'Cardápio Signature (Jantar + Ilha + Espumante)',
      description: 'Menu completo para casamentos e formaturas de alto ticket.',
      targetMarginPercent: 72,
      updatedAt: now,
      items: [
        { ingredientId: ingredients[0].id, quantityPerGuest: 0.22 },
        { ingredientId: ingredients[2].id, quantityPerGuest: 0.09 },
        { ingredientId: ingredients[3].id, quantityPerGuest: 0.04 },
        { ingredientId: ingredients[4].id, quantityPerGuest: 0.08 },
        { ingredientId: ingredients[5].id, quantityPerGuest: 0.35 },
        { ingredientId: ingredients[6].id, quantityPerGuest: 2 },
      ],
    },
    {
      id: `rec-${companyId}-executivo`,
      companyId,
      name: 'Coquetel & Almoço Executivo',
      description: 'Formato ágil para eventos corporativos e almoços diretivos.',
      targetMarginPercent: 68,
      updatedAt: now,
      items: [
        { ingredientId: ingredients[1].id, quantityPerGuest: 0.18 },
        { ingredientId: ingredients[2].id, quantityPerGuest: 0.08 },
        { ingredientId: ingredients[4].id, quantityPerGuest: 0.07 },
        { ingredientId: ingredients[5].id, quantityPerGuest: 0.2 },
        { ingredientId: ingredients[6].id, quantityPerGuest: 1 },
      ],
    },
  ];

  return { ingredients, recipes };
}

function readDb(): OperacionalDb {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ingredients: [], recipes: [], checkedByCompany: {} };
    const parsed = JSON.parse(raw) as OperacionalDb;
    return {
      ingredients: Array.isArray(parsed.ingredients) ? parsed.ingredients : [],
      recipes: Array.isArray(parsed.recipes) ? parsed.recipes : [],
      checkedByCompany: parsed.checkedByCompany || {},
    };
  } catch {
    return { ingredients: [], recipes: [], checkedByCompany: {} };
  }
}

function writeDb(db: OperacionalDb): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
  } catch {
    // Ignore storage quota errors
  }
}

function ensureCompanySeeded(companyId: string): OperacionalDb {
  const db = readDb();
  const hasCompany = db.ingredients.some((i) => i.companyId === companyId);
  if (!hasCompany) {
    const seeded = seedCompanyOperacional(companyId);
    db.ingredients = [...seeded.ingredients, ...db.ingredients];
    db.recipes = [...seeded.recipes, ...db.recipes];
    writeDb(db);
  }
  return db;
}

const delay = (ms = 35) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export const operacionalService = {
  async getCompanyOperacionalData(companyId: string): Promise<{
    ingredients: IngredientItem[];
    recipes: RecipeMenu[];
    checkedIngredientIds: string[];
  }> {
    await delay();
    const db = ensureCompanySeeded(companyId);
    return {
      ingredients: db.ingredients.filter((i) => i.companyId === companyId).map((i) => ({ ...i })),
      recipes: db.recipes
        .filter((r) => r.companyId === companyId)
        .map((r) => ({ ...r, items: r.items.map((it) => ({ ...it })) })),
      checkedIngredientIds: [...(db.checkedByCompany[companyId] || [])],
    };
  },

  async saveIngredient(
    companyId: string,
    input: {
      id?: string;
      name: string;
      category: IngredientCategory;
      unit: IngredientUnit;
      unitPrice: number;
      supplier?: string;
    }
  ): Promise<IngredientItem> {
    await delay();
    const db = ensureCompanySeeded(companyId);
    const now = new Date().toISOString();

    if (input.id) {
      const idx = db.ingredients.findIndex((i) => i.id === input.id);
      if (idx === -1) throw new Error('Insumo não encontrado.');
      const updated: IngredientItem = {
        ...db.ingredients[idx],
        name: input.name.trim(),
        category: input.category,
        unit: input.unit,
        unitPrice: Math.round(input.unitPrice * 100) / 100,
        supplier: input.supplier?.trim(),
        updatedAt: now,
      };
      db.ingredients[idx] = updated;
      writeDb(db);
      return updated;
    }

    const created: IngredientItem = {
      id: `ing-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      companyId,
      name: input.name.trim(),
      category: input.category,
      unit: input.unit,
      unitPrice: Math.round(input.unitPrice * 100) / 100,
      supplier: input.supplier?.trim(),
      updatedAt: now,
    };
    db.ingredients = [created, ...db.ingredients];
    writeDb(db);
    return created;
  },

  async deleteIngredient(ingredientId: string): Promise<void> {
    await delay();
    const db = readDb();
    db.ingredients = db.ingredients.filter((i) => i.id !== ingredientId);
    db.recipes = db.recipes.map((r) => ({
      ...r,
      items: r.items.filter((line) => line.ingredientId !== ingredientId),
    }));
    writeDb(db);
  },

  async saveRecipe(
    companyId: string,
    input: {
      id?: string;
      name: string;
      description: string;
      targetMarginPercent: number;
      items: RecipeIngredientLine[];
    }
  ): Promise<RecipeMenu> {
    await delay();
    const db = ensureCompanySeeded(companyId);
    const now = new Date().toISOString();

    if (input.id) {
      const idx = db.recipes.findIndex((r) => r.id === input.id);
      if (idx === -1) throw new Error('Ficha técnica não encontrada.');
      const updated: RecipeMenu = {
        ...db.recipes[idx],
        name: input.name.trim(),
        description: input.description.trim(),
        targetMarginPercent: input.targetMarginPercent,
        items: input.items.map((l) => ({ ...l })),
        updatedAt: now,
      };
      db.recipes[idx] = updated;
      writeDb(db);
      return updated;
    }

    const created: RecipeMenu = {
      id: `rec-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      companyId,
      name: input.name.trim(),
      description: input.description.trim(),
      targetMarginPercent: input.targetMarginPercent,
      items: input.items.map((l) => ({ ...l })),
      updatedAt: now,
    };
    db.recipes = [created, ...db.recipes];
    writeDb(db);
    return created;
  },

  async deleteRecipe(recipeId: string): Promise<void> {
    await delay();
    const db = readDb();
    db.recipes = db.recipes.filter((r) => r.id !== recipeId);
    writeDb(db);
  },

  async toggleShoppingChecked(companyId: string, ingredientId: string): Promise<string[]> {
    await delay(15);
    const db = readDb();
    const current = new Set(db.checkedByCompany[companyId] || []);
    if (current.has(ingredientId)) {
      current.delete(ingredientId);
    } else {
      current.add(ingredientId);
    }
    const next = Array.from(current);
    db.checkedByCompany[companyId] = next;
    writeDb(db);
    return next;
  },

  async clearShoppingChecked(companyId: string): Promise<void> {
    await delay(15);
    const db = readDb();
    db.checkedByCompany[companyId] = [];
    writeDb(db);
  },
};
