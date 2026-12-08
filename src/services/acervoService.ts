import { calculateBreakageLoss } from '../modules/acervo/acervoEngine';
import type {
  AssetCategory,
  AssetItem,
  EventAssetAllocation,
} from '../modules/acervo/types';

const STORAGE_KEY = 'metodo_bel_acervo_v1';

interface AcervoDb {
  assets: AssetItem[];
  allocations: EventAssetAllocation[];
}

function seedCompanyAcervo(companyId: string): AcervoDb {
  const now = new Date().toISOString();
  const isMentorSeed = companyId === 'comp-mentor-1' || companyId === 'comp-mentor-2';
  const isDemoSeed = companyId.startsWith('demo-');
  const ev1 = isMentorSeed ? 'ev-1' : isDemoSeed ? 'demo-ev-1' : `${companyId}-ev-1`;
  const ev7 = isMentorSeed ? 'ev-7' : isDemoSeed ? 'demo-ev-7' : `${companyId}-ev-4`;
  const ev2 = isMentorSeed ? 'ev-2' : isDemoSeed ? 'demo-ev-2' : `${companyId}-ev-2`;

  const assets: AssetItem[] = [
    {
      id: `ast-${companyId}-prato`,
      companyId,
      sku: 'LOU-001',
      name: 'Prato Raso Porcelana Branca',
      category: 'Louças',
      totalQuantity: 300,
      replacementCost: 34,
      updatedAt: now,
    },
    {
      id: `ast-${companyId}-taca`,
      companyId,
      sku: 'TAC-014',
      name: 'Taça Cristal Espumante 220ml',
      category: 'Taças & Cristais',
      totalQuantity: 280,
      replacementCost: 26,
      updatedAt: now,
    },
    {
      id: `ast-${companyId}-talher`,
      companyId,
      sku: 'TAL-008',
      name: 'Jogo Talheres Inox Polido (Faca + Garfo)',
      category: 'Talheres',
      totalQuantity: 320,
      replacementCost: 19.5,
      updatedAt: now,
    },
    {
      id: `ast-${companyId}-rechaud`,
      companyId,
      sku: 'REC-003',
      name: 'Rechaud Inox Retangular 9L com Banho-Maria',
      category: 'Rechauds & Serviço',
      totalQuantity: 14,
      replacementCost: 680,
      updatedAt: now,
    },
    {
      id: `ast-${companyId}-toalha`,
      companyId,
      sku: 'TOA-021',
      name: 'Toalha Jacquard Champagne Redonda 3,2m',
      category: 'Toalhas & Têxteis',
      totalQuantity: 32,
      replacementCost: 190,
      updatedAt: now,
    },
    {
      id: `ast-${companyId}-aparador`,
      companyId,
      sku: 'MOB-005',
      name: 'Mesa Aparador Madeira Nobre 2m',
      category: 'Mobiliário',
      totalQuantity: 8,
      replacementCost: 1150,
      updatedAt: now,
    },
  ];

  // Intentional same-date conflict demonstration on 2026-12-14 (ev-1: 220 + ev-7: 120 = 340 > 300 -> faltam 40!)
  const allocations: EventAssetAllocation[] = [
    {
      id: `alc-${companyId}-1`,
      companyId,
      eventId: ev1,
      assetId: assets[0].id,
      quantity: 220,
      createdAt: now,
    },
    {
      id: `alc-${companyId}-2`,
      companyId,
      eventId: ev7,
      assetId: assets[0].id,
      quantity: 120,
      createdAt: now,
    },
    {
      id: `alc-${companyId}-3`,
      companyId,
      eventId: ev1,
      assetId: assets[1].id,
      quantity: 220,
      createdAt: now,
    },
    {
      id: `alc-${companyId}-4`,
      companyId,
      eventId: ev1,
      assetId: assets[3].id,
      quantity: 10,
      createdAt: now,
    },
    {
      id: `alc-${companyId}-5`,
      companyId,
      eventId: ev2,
      assetId: assets[1].id,
      quantity: 160,
      brokenQuantity: 3,
      returnedQuantity: 157,
      returnNotes: '3 taças avariadas na desmontagem do bar.',
      returnedAt: now,
      createdAt: now,
    },
  ];

  return { assets, allocations };
}

function readDb(): AcervoDb {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { assets: [], allocations: [] };
    const parsed = JSON.parse(raw) as AcervoDb;
    return {
      assets: Array.isArray(parsed.assets) ? parsed.assets : [],
      allocations: Array.isArray(parsed.allocations) ? parsed.allocations : [],
    };
  } catch {
    return { assets: [], allocations: [] };
  }
}

function writeDb(db: AcervoDb): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
  } catch {
    // Ignore storage quota errors
  }
}

function ensureCompanySeeded(companyId: string): AcervoDb {
  const db = readDb();
  const hasCompany = db.assets.some((a) => a.companyId === companyId);
  if (!hasCompany) {
    const seeded = seedCompanyAcervo(companyId);
    db.assets = [...seeded.assets, ...db.assets];
    db.allocations = [...seeded.allocations, ...db.allocations];
    writeDb(db);
  }
  return db;
}

const delay = (ms = 35) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export const acervoService = {
  async getCompanyAcervoData(companyId: string): Promise<{
    assets: AssetItem[];
    allocations: EventAssetAllocation[];
  }> {
    await delay();
    const db = ensureCompanySeeded(companyId);
    return {
      assets: db.assets.filter((a) => a.companyId === companyId).map((a) => ({ ...a })),
      allocations: db.allocations.filter((al) => al.companyId === companyId).map((al) => ({ ...al })),
    };
  },

  async saveAsset(
    companyId: string,
    input: {
      id?: string;
      sku: string;
      name: string;
      category: AssetCategory;
      totalQuantity: number;
      replacementCost: number;
    }
  ): Promise<AssetItem> {
    await delay();
    const db = ensureCompanySeeded(companyId);
    const now = new Date().toISOString();

    if (input.id) {
      const idx = db.assets.findIndex((a) => a.id === input.id);
      if (idx === -1) throw new Error('Item de acervo não encontrado.');
      const updated: AssetItem = {
        ...db.assets[idx],
        sku: input.sku.trim(),
        name: input.name.trim(),
        category: input.category,
        totalQuantity: Math.max(0, Math.round(input.totalQuantity)),
        replacementCost: Math.round(input.replacementCost * 100) / 100,
        updatedAt: now,
      };
      db.assets[idx] = updated;
      writeDb(db);
      return updated;
    }

    const created: AssetItem = {
      id: `ast-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      companyId,
      sku: input.sku.trim(),
      name: input.name.trim(),
      category: input.category,
      totalQuantity: Math.max(0, Math.round(input.totalQuantity)),
      replacementCost: Math.round(input.replacementCost * 100) / 100,
      updatedAt: now,
    };
    db.assets = [created, ...db.assets];
    writeDb(db);
    return created;
  },

  async deleteAsset(assetId: string): Promise<void> {
    await delay();
    const db = readDb();
    db.assets = db.assets.filter((a) => a.id !== assetId);
    db.allocations = db.allocations.filter((al) => al.assetId !== assetId);
    writeDb(db);
  },

  async upsertAllocation(input: {
    companyId: string;
    eventId: string;
    assetId: string;
    quantity: number;
  }): Promise<EventAssetAllocation> {
    await delay();
    const db = ensureCompanySeeded(input.companyId);
    const existingIdx = db.allocations.findIndex(
      (al) => al.companyId === input.companyId && al.eventId === input.eventId && al.assetId === input.assetId
    );
    const qty = Math.max(1, Math.round(input.quantity));

    if (existingIdx !== -1) {
      const updated: EventAssetAllocation = {
        ...db.allocations[existingIdx],
        quantity: qty,
      };
      db.allocations[existingIdx] = updated;
      writeDb(db);
      return updated;
    }

    const created: EventAssetAllocation = {
      id: `alc-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      companyId: input.companyId,
      eventId: input.eventId,
      assetId: input.assetId,
      quantity: qty,
      createdAt: new Date().toISOString(),
    };
    db.allocations = [created, ...db.allocations];
    writeDb(db);
    return created;
  },

  async removeAllocation(allocationId: string): Promise<void> {
    await delay();
    const db = readDb();
    db.allocations = db.allocations.filter((al) => al.id !== allocationId);
    writeDb(db);
  },

  async recordReturnAndBreakage(input: {
    allocationId: string;
    brokenQuantity: number;
    notes?: string;
    deductFromStock?: boolean;
  }): Promise<{
    allocation: EventAssetAllocation;
    updatedAsset?: AssetItem;
    lossAmount: number;
  }> {
    await delay();
    const db = readDb();
    const idx = db.allocations.findIndex((al) => al.id === input.allocationId);
    if (idx === -1) throw new Error('Reserva não encontrada.');

    const current = db.allocations[idx];
    const prevBroken = current.brokenQuantity || 0;
    const nextBroken = Math.min(current.quantity, Math.max(0, Math.round(input.brokenQuantity)));

    const updatedAlloc: EventAssetAllocation = {
      ...current,
      brokenQuantity: nextBroken,
      returnedQuantity: Math.max(0, current.quantity - nextBroken),
      returnNotes: input.notes?.trim() || undefined,
      returnedAt: new Date().toISOString(),
    };
    db.allocations[idx] = updatedAlloc;

    const assetIdx = db.assets.findIndex((a) => a.id === current.assetId);
    let updatedAsset: AssetItem | undefined;
    let lossAmount = 0;

    if (assetIdx !== -1) {
      const asset = db.assets[assetIdx];
      lossAmount = calculateBreakageLoss(nextBroken, asset.replacementCost);
      const deltaBroken = nextBroken - prevBroken;
      if (input.deductFromStock && deltaBroken > 0) {
        updatedAsset = {
          ...asset,
          totalQuantity: Math.max(0, asset.totalQuantity - deltaBroken),
          updatedAt: new Date().toISOString(),
        };
        db.assets[assetIdx] = updatedAsset;
      }
    }

    writeDb(db);
    return { allocation: updatedAlloc, updatedAsset, lossAmount };
  },
};
