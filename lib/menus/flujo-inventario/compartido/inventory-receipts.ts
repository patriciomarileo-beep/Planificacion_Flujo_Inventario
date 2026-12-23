import type { SourcedSalesValues } from './flujo-inventario-sales';

export interface InventoryReceiptFilters { brand: string; className: string }
export interface InventoryReceiptReadFilters extends InventoryReceiptFilters { years?: readonly number[] }
export interface InventoryReceiptMonth { year: number; month: number; value: number | null; origin: string }
export interface InventoryReceiptsResponse extends InventoryReceiptFilters {
  source: 'bigquery'; months: InventoryReceiptMonth[]; cacheVersion?: string | null;
  collections?: Array<{ collection: string | null; months: Array<{ year: number; month: number; value: number | null; sources?: string[] }> }>;
  classes?: Array<{ className: string; months: InventoryReceiptMonth[] }>;
  years?: number[];
}
export const RECEIPT_SOURCE_YEARS = [2026, 2027] as const;
export function parseInventoryReceiptYears(params: URLSearchParams): number[] | null {
  const raw = params.get('anios');
  if (raw === null) return [...RECEIPT_SOURCE_YEARS];
  const parts = raw.split(',');
  if (!parts.length || parts.length > 10 || parts.some(year => !/^\d{4}$/.test(year) || Number(year) < 2000 || Number(year) > 2100)) return null;
  return [...new Set(parts.map(Number))].sort((a, b) => a - b);
}
export function parseInventoryReceiptFilters(params: URLSearchParams): InventoryReceiptFilters | null {
  const brand = params.get('marca')?.trim().toUpperCase() ?? '';
  const className = params.get('clase')?.trim().toUpperCase() ?? '';
  if (!brand || brand.length > 120 || brand.startsWith('__') || !className || className.length > 80
    || (className.startsWith('__') && className !== '__TOTAL_BRAND__') || /[\u0000-\u001f]/.test(brand + className)) return null;
  return { brand, className };
}
export function inventoryReceiptValues(response: InventoryReceiptsResponse | null, years: readonly number[] = response?.years ?? RECEIPT_SOURCE_YEARS): SourcedSalesValues {
  return Object.fromEntries(years.flatMap(year => Array.from({ length: 12 }, (_, i) => {
    const month = i + 1, matches = response?.months.filter(row => row.year === year && row.month === month) ?? [];
    const row = matches.length === 1 ? matches[0] : undefined;
    return [`${year}-${month}`, { value: row && typeof row.value === 'number' && Number.isFinite(row.value) ? row.value : null,
      origin: row?.origin ?? `Ingresos ${year} pendientes de lectura de BigQuery.` }];
  })));
}
