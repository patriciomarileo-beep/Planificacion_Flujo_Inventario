/** Product classifications only. This contract carries no financial measures. */
export const GTC_ALL = '__GTC_ALL__';
export interface GtcCombination {
  brand: string; className: string; collection: string | null; gender: string | null; type: string | null; years: number[];
}
export interface GtcCatalog {
  source: 'bigquery'; table: string; brand: string; combinations: GtcCombination[]; years: number[];
  sourceModifiedAt: string; snapshotTime: string; fetchedAt: string; expiresAt: string;
  estimatedBytes: number; processedBytes: number; billedBytes: number;
}
export interface GtcSelection { collection: string; gender: string; type: string }
export const emptyGtcSelection = (): GtcSelection => ({ collection: GTC_ALL, gender: GTC_ALL, type: GTC_ALL });
export type GtcField = keyof GtcSelection;
export const gtcValue = (value: string | null): string => JSON.stringify(value);
export function gtcLabel(value: string): string {
  if (value === GTC_ALL) return 'Todos';
  try { const raw: unknown = JSON.parse(value); return raw === null ? 'Sin clasificación (nulo o vacío)' : typeof raw === 'string' ? raw : 'Sin clasificación'; }
  catch { return 'Selección no válida'; }
}
export const isGtcDetailed = (selection: GtcSelection) => Object.values(selection).some(value => value !== GTC_ALL);
const matches = (row: GtcCombination, field: GtcField, value: string) => value === GTC_ALL || gtcValue(row[field]) === value;
export function gtcOptions(rows: readonly GtcCombination[], field: GtcField, selection: GtcSelection): string[] {
  const scoped = rows.filter(row => (field === 'collection' || matches(row, 'collection', selection.collection))
    && (field !== 'type' || matches(row, 'gender', selection.gender)));
  return [...new Set(scoped.map(row => gtcValue(row[field])))].sort((a, b) => gtcLabel(a).localeCompare(gtcLabel(b), 'es-CL'));
}
export function reconcileGtcSelection(rows: readonly GtcCombination[], previous: GtcSelection): GtcSelection {
  const next = { ...previous };
  for (const field of ['collection', 'gender', 'type'] as const) {
    if (next[field] !== GTC_ALL && !gtcOptions(rows, field, next).includes(next[field])) next[field] = GTC_ALL;
  }
  return next;
}
export function parseGtcBrand(params: URLSearchParams): string | null {
  const brand = params.get('marca')?.trim().toUpperCase() ?? '';
  return brand && brand.length <= 120 && !brand.startsWith('__') && !/[\u0000-\u001f]/.test(brand) ? brand : null;
}
export function isGtcCatalog(value: unknown, brand: string): value is GtcCatalog {
  if (!value || typeof value !== 'object') return false;
  const body = value as Partial<GtcCatalog>;
  return body.source === 'bigquery' && body.brand === brand && Array.isArray(body.combinations)
    && Array.isArray(body.years) && body.years.every(year => Number.isInteger(year) && year >= 1900 && year <= 2100)
    && typeof body.expiresAt === 'string' && Number.isFinite(Date.parse(body.expiresAt))
    && body.combinations.every(row => row && row.brand === brand && typeof row.className === 'string'
      && row.className.trim() !== '' && ['collection', 'gender', 'type'].every(field =>
        row[field as GtcField] === null || typeof row[field as GtcField] === 'string')
      && Array.isArray(row.years) && row.years.every(year => Number.isInteger(year)));
}
