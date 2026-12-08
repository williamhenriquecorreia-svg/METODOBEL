import assert from 'node:assert/strict';
import test from 'node:test';
import type { EventItem } from '../../types';
import {
  calculateBreakageLoss,
  checkAssetOverbooking,
  findAllOverbookingConflicts,
  summarizeInventory,
} from './acervoEngine';
import type { AssetItem, EventAssetAllocation } from './types';

const ASSETS: AssetItem[] = [
  {
    id: 'ast-prato',
    companyId: 'comp-1',
    sku: 'LOU-001',
    name: 'Prato Raso Porcelana',
    category: 'Louças',
    totalQuantity: 300,
    replacementCost: 34,
    updatedAt: '',
  },
  {
    id: 'ast-taca',
    companyId: 'comp-1',
    sku: 'TAC-002',
    name: 'Taça Cristal',
    category: 'Taças & Cristais',
    totalQuantity: 200,
    replacementCost: 25,
    updatedAt: '',
  },
];

const EVENTS: EventItem[] = [
  {
    id: 'ev-1',
    companyId: 'comp-1',
    clientId: 'c1',
    title: 'Casamento Manhã',
    eventType: 'Casamento',
    date: '2026-12-14',
    guests: 220,
    venue: 'Villa',
    estimatedValue: 40000,
    status: 'CONFIRMADO',
    createdAt: '',
    updatedAt: '',
  },
  {
    id: 'ev-2',
    companyId: 'comp-1',
    clientId: 'c2',
    title: 'Almoço Corporativo',
    eventType: 'Corporativo',
    date: '2026-12-14', // MESMA DATA!
    guests: 120,
    venue: 'Paulista',
    estimatedValue: 25000,
    status: 'CONFIRMADO',
    createdAt: '',
    updatedAt: '',
  },
  {
    id: 'ev-3',
    companyId: 'comp-1',
    clientId: 'c3',
    title: 'Jantar Outra Data',
    eventType: 'Aniversário',
    date: '2026-12-20', // Outra data
    guests: 150,
    venue: 'Jardins',
    estimatedValue: 22000,
    status: 'CONFIRMADO',
    createdAt: '',
    updatedAt: '',
  },
];

const ALLOCATIONS: EventAssetAllocation[] = [
  {
    id: 'al-1',
    companyId: 'comp-1',
    eventId: 'ev-1',
    assetId: 'ast-prato',
    quantity: 220,
    createdAt: '',
  },
  {
    id: 'al-2',
    companyId: 'comp-1',
    eventId: 'ev-3',
    assetId: 'ast-prato',
    quantity: 150,
    createdAt: '',
  },
  {
    id: 'al-3',
    companyId: 'comp-1',
    eventId: 'ev-1',
    assetId: 'ast-taca',
    quantity: 180,
    brokenQuantity: 4,
    returnedQuantity: 176,
    createdAt: '',
  },
];

test('checkAssetOverbooking detects conflict and exact shortage on same-date events', () => {
  // ev-2 (2026-12-14) solicita 120 pratos, enquanto ev-1 (2026-12-14) já reservou 220.
  // Total na data = 340 > estoque 300 -> faltam 40!
  const conflict = checkAssetOverbooking({
    asset: ASSETS[0],
    targetEvent: EVENTS[1],
    requestedQuantity: 120,
    allEvents: EVENTS,
    allAllocations: ALLOCATIONS,
  });

  assert.ok(conflict);
  assert.equal(conflict.shortage, 40);
  assert.equal(conflict.totalReservedOnDate, 340);
  assert.equal(conflict.competingEvents.length, 2);

  // Se solicitar apenas 80, 220 + 80 = 300 -> sem conflito (mesmo com ev-3 tendo 150 em outra data!)
  const noConflict = checkAssetOverbooking({
    asset: ASSETS[0],
    targetEvent: EVENTS[1],
    requestedQuantity: 80,
    allEvents: EVENTS,
    allAllocations: ALLOCATIONS,
  });
  assert.equal(noConflict, null);
});

test('findAllOverbookingConflicts scans company allocations accurately', () => {
  const conflicts = findAllOverbookingConflicts({
    assets: ASSETS,
    events: EVENTS,
    allocations: [
      ...ALLOCATIONS,
      {
        id: 'al-conflict',
        companyId: 'comp-1',
        eventId: 'ev-2',
        assetId: 'ast-prato',
        quantity: 125,
        createdAt: '',
      },
    ],
  });

  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0].shortage, 45);
});

test('calculateBreakageLoss and summarizeInventory compute accurate totals', () => {
  assert.equal(calculateBreakageLoss(5, 28), 140);
  const summary = summarizeInventory(ASSETS, ALLOCATIONS);
  assert.equal(summary.totalSkus, 2);
  assert.equal(summary.totalPieces, 500);
  assert.equal(summary.totalPatrimonyValue, 300 * 34 + 200 * 25);
  assert.equal(summary.totalBreakageLoss, 4 * 25);
});
