import type { EventItem } from '../../types';
import type {
  AssetCategory,
  AssetItem,
  EventAssetAllocation,
  OverbookingConflict,
} from './types';

export const ASSET_CATEGORIES: AssetCategory[] = [
  'Louças',
  'Taças & Cristais',
  'Talheres',
  'Rechauds & Serviço',
  'Toalhas & Têxteis',
  'Mobiliário',
];

export function checkAssetOverbooking(input: {
  asset: AssetItem;
  targetEvent: EventItem;
  requestedQuantity: number;
  allEvents: EventItem[];
  allAllocations: EventAssetAllocation[];
}): OverbookingConflict | null {
  if (input.requestedQuantity <= 0 || input.targetEvent.status === 'CANCELADO') {
    return null;
  }

  const sameDateEvents = input.allEvents.filter(
    (ev) => ev.date === input.targetEvent.date && ev.status !== 'CANCELADO'
  );
  const sameDateEventMap = new Map(sameDateEvents.map((e) => [e.id, e]));

  const competingEvents: { eventId: string; eventTitle: string; quantity: number }[] = [];
  let totalReservedOnDate = 0;

  for (const alloc of input.allAllocations) {
    if (alloc.assetId !== input.asset.id) continue;
    if (alloc.eventId === input.targetEvent.id) continue;
    const ev = sameDateEventMap.get(alloc.eventId);
    if (!ev) continue;
    totalReservedOnDate += alloc.quantity;
    competingEvents.push({
      eventId: ev.id,
      eventTitle: ev.title,
      quantity: alloc.quantity,
    });
  }

  totalReservedOnDate += input.requestedQuantity;
  competingEvents.push({
    eventId: input.targetEvent.id,
    eventTitle: input.targetEvent.title,
    quantity: input.requestedQuantity,
  });

  if (totalReservedOnDate <= input.asset.totalQuantity) {
    return null;
  }

  return {
    assetId: input.asset.id,
    assetName: input.asset.name,
    eventDate: input.targetEvent.date,
    totalAvailable: input.asset.totalQuantity,
    totalReservedOnDate,
    shortage: totalReservedOnDate - input.asset.totalQuantity,
    competingEvents,
  };
}

export function findAllOverbookingConflicts(input: {
  assets: AssetItem[];
  events: EventItem[];
  allocations: EventAssetAllocation[];
}): OverbookingConflict[] {
  const assetMap = new Map(input.assets.map((a) => [a.id, a]));
  const eventMap = new Map(
    input.events.filter((e) => e.status !== 'CANCELADO').map((e) => [e.id, e])
  );

  // Group allocations by (eventDate + assetId)
  const grouped = new Map<
    string,
    {
      asset: AssetItem;
      eventDate: string;
      totalReserved: number;
      competingEvents: { eventId: string; eventTitle: string; quantity: number }[];
    }
  >();

  for (const alloc of input.allocations) {
    const asset = assetMap.get(alloc.assetId);
    const ev = eventMap.get(alloc.eventId);
    if (!asset || !ev) continue;

    const key = `${ev.date}::${asset.id}`;
    const existing = grouped.get(key);
    if (existing) {
      existing.totalReserved += alloc.quantity;
      existing.competingEvents.push({
        eventId: ev.id,
        eventTitle: ev.title,
        quantity: alloc.quantity,
      });
    } else {
      grouped.set(key, {
        asset,
        eventDate: ev.date,
        totalReserved: alloc.quantity,
        competingEvents: [
          {
            eventId: ev.id,
            eventTitle: ev.title,
            quantity: alloc.quantity,
          },
        ],
      });
    }
  }

  const conflicts: OverbookingConflict[] = [];
  for (const entry of grouped.values()) {
    if (entry.totalReserved > entry.asset.totalQuantity) {
      conflicts.push({
        assetId: entry.asset.id,
        assetName: entry.asset.name,
        eventDate: entry.eventDate,
        totalAvailable: entry.asset.totalQuantity,
        totalReservedOnDate: entry.totalReserved,
        shortage: entry.totalReserved - entry.asset.totalQuantity,
        competingEvents: entry.competingEvents,
      });
    }
  }

  return conflicts.sort((a, b) => a.eventDate.localeCompare(b.eventDate));
}

export function calculateBreakageLoss(brokenQuantity: number, replacementCost: number): number {
  if (brokenQuantity <= 0 || replacementCost <= 0) return 0;
  return Math.round(brokenQuantity * replacementCost * 100) / 100;
}

export function summarizeInventory(
  assets: AssetItem[],
  allocations: EventAssetAllocation[]
): {
  totalSkus: number;
  totalPieces: number;
  totalPatrimonyValue: number;
  totalBreakageLoss: number;
} {
  const assetMap = new Map(assets.map((a) => [a.id, a]));
  let totalPieces = 0;
  let totalPatrimonyValue = 0;

  for (const asset of assets) {
    totalPieces += asset.totalQuantity;
    totalPatrimonyValue += asset.totalQuantity * asset.replacementCost;
  }

  let totalBreakageLoss = 0;
  for (const alloc of allocations) {
    const asset = assetMap.get(alloc.assetId);
    if (!asset || !alloc.brokenQuantity) continue;
    totalBreakageLoss += calculateBreakageLoss(alloc.brokenQuantity, asset.replacementCost);
  }

  return {
    totalSkus: assets.length,
    totalPieces,
    totalPatrimonyValue: Math.round(totalPatrimonyValue * 100) / 100,
    totalBreakageLoss: Math.round(totalBreakageLoss * 100) / 100,
  };
}
