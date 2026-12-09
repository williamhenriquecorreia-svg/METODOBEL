import type {
  IngredientCategory,
  IngredientItem,
  IngredientUnit,
  RecipeIngredientLine,
  RecipeMenu,
} from '../modules/operacional/types';

const STORAGE_KEY = 'buffetech_operacional_v2';
const LEGACY_STORAGE_KEY = 'metodo_bel_operacional_v1';

interface OperacionalDb {
  ingredients: IngredientItem[];
  recipes: RecipeMenu[];
  checkedByCompany: Record<string, string[]>;
}

function readDb(): OperacionalDb {
  try {
    if (window.localStorage.getItem(LEGACY_STORAGE_KEY)) {
      window.localStorage.removeItem(LEGACY_STORAGE_KEY);
    }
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

const delay = (ms = 25) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export const operacionalService = {
  async getCompanyOperacionalData(companyId: string): Promise<{
    ingredients: IngredientItem[];
    recipes: RecipeMenu[];
    checkedIngredientIds: string[];
  }> {
    await delay();
    const db = readDb();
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
    const db = readDb();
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
    const db = readDb();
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
