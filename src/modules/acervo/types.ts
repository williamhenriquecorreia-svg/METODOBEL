export type AcervoTabId = 'reservas' | 'inventario' | 'devolucoes';

export type AssetCategory =
  | 'Louças'
  | 'Taças & Cristais'
  | 'Talheres'
  | 'Rechauds & Serviço'
  | 'Toalhas & Têxteis'
  | 'Mobiliário';

export interface AssetItem {
  id: string;
  companyId: string;
  sku: string;
  name: string;
  category: AssetCategory;
  totalQuantity: number;
  replacementCost: number;
  isTestData?: boolean;
  testBatchId?: string;
  testKind?: 'PF' | 'PJ';
  updatedAt: string;
}

export interface EventAssetAllocation {
  id: string;
  companyId: string;
  eventId: string;
  assetId: string;
  quantity: number;
  brokenQuantity?: number;
  returnedQuantity?: number;
  returnNotes?: string;
  returnedAt?: string;
  createdAt: string;
}

export interface OverbookingConflict {
  assetId: string;
  assetName: string;
  eventDate: string;
  totalAvailable: number;
  totalReservedOnDate: number;
  shortage: number;
  competingEvents: {
    eventId: string;
    eventTitle: string;
    quantity: number;
  }[];
}
