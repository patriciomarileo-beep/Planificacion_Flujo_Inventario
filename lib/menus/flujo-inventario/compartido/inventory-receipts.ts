import type { SourcedSalesValues } from './flujo-inventario-sales';

export interface InventoryReceiptFilters { brand: string; className: string }
export interface InventoryReceiptReadFilters extends InventoryReceiptFilters { years?: readonly number[] }
export interface InventoryReceiptMonth {
  year: number; month: number; value: number | null; origin: string;
  availability?: 'available' | 'absent' | 'null' | 'partial';
}
export interface InventoryReceiptsResponse extends InventoryReceiptFilters {
  source: 'bigquery'; months: InventoryReceiptMonth[]; cacheVersion?: string | null;
  classes?: Array<{ className: string; months: InventoryReceiptMonth[] }>;
  years?: number[];
}
export const RECEIPT_SOURCE_YEARS = [2026, 2027] as const;

// A source-only view must not inherit the legacy calendar's zero for missing segments.
// Copy responses so the shared source cache and the ordinary Forescast stay unchanged.
export function originalInventoryReceipts(response: InventoryReceiptsResponse | null): InventoryReceiptsResponse | null {
  if (!response) return null;
  const normalize = (point: InventoryReceiptMonth): InventoryReceiptMonth => {
    const finite = typeof point.value === 'number' && Number.isFinite(point.value);
    // Old compatible cache entries predate typed availability. Their reader explicitly
    // records missing segments in provenance; unknown zeroes cannot certify activity.
    const missingSegments = point.origin.includes('Sin CTO_ACUM_INGRESO ni COMPRA');
    const sourceIdentified = point.origin.includes('CTO_ACUM_INGRESO de Plan Flujo Inventario')
      || point.origin.includes('Respaldo COMPRA de ');
    const available = finite && (point.availability === 'available'
      || (!point.availability && !missingSegments && sourceIdentified));
    return { ...point, value: available ? point.value : null,
      origin: available ? point.origin : `${point.origin} Información insuficiente para todo el alcance; ingreso pendiente, no cero observado.` };
  };
  const classes = response.classes?.map(group => ({ ...group, months: group.months.map(normalize) }));
  return { ...response, classes, months: response.months.map(point => {
    const normalized = normalize(point);
    const incomplete = response.className === '__TOTAL_BRAND__' && classes?.some(group =>
      !group.months.some(month => month.year === point.year && month.month === point.month && month.value !== null));
    return incomplete ? { ...normalized, value: null, origin: `${normalized.origin} Hay clases con ingresos pendientes.` } : normalized;
  }) };
}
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
