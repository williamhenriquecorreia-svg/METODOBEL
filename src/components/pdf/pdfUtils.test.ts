import assert from 'node:assert/strict';
import test from 'node:test';
import type { Company } from '../../types';
import {
  formatIssuedTimestamp,
  generatePdfReferenceCode,
  groupItemsByCategory,
  resolveCompanyHeaderData,
  sanitizePdfFileTitle,
} from './pdfUtils';

test('resolveCompanyHeaderData formats active PJ company accurately', () => {
  const company: Company = {
    id: 'comp-1',
    ownerUserId: 'u-1',
    type: 'PJ',
    tradeName: 'Casa Imperial Eventos',
    legalName: 'Casa Imperial Buffet & Gastronomia Ltda',
    cnpj: '12.345.678/0001-90',
    whatsapp: '(11) 99999-1111',
    cityState: 'São Paulo/SP',
    pixKey: '12.345.678/0001-90',
    active: true,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  };

  const info = resolveCompanyHeaderData(company);
  assert.equal(info.displayName, 'Casa Imperial Eventos');
  assert.equal(info.legalName, 'Casa Imperial Buffet & Gastronomia Ltda');
  assert.equal(info.document, '12.345.678/0001-90');
  assert.equal(info.whatsapp, '(11) 99999-1111');
  assert.equal(info.cityState, 'São Paulo/SP');
  assert.equal(info.type, 'PJ');
});

test('resolveCompanyHeaderData falls back cleanly when company is null', () => {
  const info = resolveCompanyHeaderData(null, {
    displayName: 'Buffet Externo',
    cityState: 'Curitiba/PR',
  });
  assert.equal(info.displayName, 'Buffet Externo');
  assert.equal(info.cityState, 'Curitiba/PR');
});

test('generatePdfReferenceCode produces deterministic reference code with seed', () => {
  const codeA = generatePdfReferenceCode('DRE', 'Dezembro-2026');
  const codeB = generatePdfReferenceCode('DRE', 'Dezembro-2026');
  assert.equal(codeA, codeB);
  assert.match(codeA, /^DRE-\d{6}-\d{4}$/);
});

test('formatIssuedTimestamp returns Brazilian DD/MM/YYYY às HH:mm format', () => {
  const date = new Date(2026, 11, 9, 14, 35);
  assert.equal(formatIssuedTimestamp(date), '09/12/2026 às 14:35');
});

test('sanitizePdfFileTitle strips accents and unsafe characters', () => {
  assert.equal(
    sanitizePdfFileTitle('Relatório de Diagnóstico — Casa Imperial / SP!'),
    'Relatorio-de-Diagnostico-Casa-Imperial-SP'
  );
});

test('groupItemsByCategory sorts and groups shopping list items by category', () => {
  const grouped = groupItemsByCategory([
    { name: 'Água Mineral', category: 'Bebidas' },
    { name: 'Filé Mignon', category: 'Carnes' },
    { name: 'Espumante Brut', category: 'Bebidas' },
    { name: 'Alface Crespa', category: 'Hortifrúti' },
  ]);
  assert.equal(grouped.length, 3);
  assert.equal(grouped[0].category, 'Bebidas');
  assert.equal(grouped[0].items.length, 2);
  assert.equal(grouped[1].category, 'Carnes');
  assert.equal(grouped[2].category, 'Hortifrúti');
});
