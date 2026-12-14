import type { Company } from '../../types';
import { getCompanyDisplayName, getCompanyDocument } from '../../utils/formatters';

export interface PdfCompanyHeaderInfo {
  displayName: string;
  legalName?: string;
  document: string;
  whatsapp: string;
  cityState: string;
  type: 'PF' | 'PJ';
}

export function resolveCompanyHeaderData(
  company: Company | null | undefined,
  fallback?: Partial<PdfCompanyHeaderInfo>
): PdfCompanyHeaderInfo {
  if (!company) {
    return {
      displayName: fallback?.displayName || 'Operação Ativa',
      legalName: fallback?.legalName,
      document: fallback?.document || 'Documento não informado',
      whatsapp: fallback?.whatsapp || 'Não informado',
      cityState: fallback?.cityState || 'Brasil',
      type: fallback?.type || 'PJ',
    };
  }

  const displayName = getCompanyDisplayName(company);
  const legalName =
    company.type === 'PJ' && company.legalName && company.legalName !== displayName
      ? company.legalName
      : undefined;

  return {
    displayName,
    legalName,
    document: getCompanyDocument(company),
    whatsapp: company.whatsapp || 'Não informado',
    cityState: company.cityState || 'Brasil',
    type: company.type,
  };
}

export function generatePdfReferenceCode(prefix: string, seed?: string): string {
  const cleanPrefix = prefix
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6);
  const now = new Date();
  const ym = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}`;

  if (seed && seed.trim().length > 0) {
    let hash = 2166136261;
    for (let i = 0; i < seed.length; i++) {
      hash ^= seed.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    const code = String((Math.abs(hash) % 8999) + 1000);
    return `${cleanPrefix}-${ym}-${code}`;
  }

  const randomCode = String(Math.floor(1000 + Math.random() * 8999));
  return `${cleanPrefix}-${ym}-${randomCode}`;
}

export function formatIssuedTimestamp(date: Date = new Date()): string {
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const yyyy = date.getFullYear();
  const hh = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} às ${hh}:${min}`;
}

export function sanitizePdfFileTitle(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 80);
}

export function groupItemsByCategory<T extends { category: string }>(
  items: T[]
): { category: string; items: T[] }[] {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const key = item.category || 'Outros';
    const current = map.get(key) || [];
    current.push(item);
    map.set(key, current);
  }
  return Array.from(map.entries())
    .sort(([a], [b]) => a.localeCompare(b, 'pt-BR'))
    .map(([category, list]) => ({ category, items: list }));
}
