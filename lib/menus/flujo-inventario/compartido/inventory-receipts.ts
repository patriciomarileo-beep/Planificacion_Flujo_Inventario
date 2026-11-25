import type { SourcedSalesValues } from './flujo-inventario-sales';

export interface InventoryReceiptFilters { brand: string; className: string }
export interface InventoryReceiptMonth { year: number; month: number; value: number | null; origin: string }
export interface InventoryReceiptsResponse extends InventoryReceiptFilters {
  source: 'bigquery'; months: InventoryReceiptMonth[]; cacheVersion?: string | null;
}
export const RECEIPT_SOURCE_YEARS = [2026, 2027] as const;
export function parseInventoryReceiptFilters(params: URLSearchParams): InventoryReceiptFilters | null {
  const brand = params.get('marca')?.trim().toUpperCase() ?? '';
  const className = params.get('clase')?.trim().toUpperCase() ?? '';
  if (!brand || brand.length > 120 || brand.startsWith('__') || !className || className.length > 80
    || (className.startsWith('__') && className !== '__TOTAL_BRAND__') || /[\u0000-\u001f]/.test(brand + className)) return null;
  return { brand, className };
}
export function inventoryReceiptValues(response: InventoryReceiptsResponse | null): SourcedSalesValues {
  return Object.fromEntries(RECEIPT_SOURCE_YEARS.flatMap(year => Array.from({ length: 12 }, (_, i) => {
    const month = i + 1, matches = response?.months.filter(row => row.year === year && row.month === month) ?? [];
    const row = matches.length === 1 ? matches[0] : undefined;
    return [`${year}-${month}`, { value: row && typeof row.value === 'number' && Number.isFinite(row.value) ? row.value : null,
      origin: row?.origin ?? 'Ingresos 2026–2027 pendientes de lectura de BigQuery.' }];
  })));
}
