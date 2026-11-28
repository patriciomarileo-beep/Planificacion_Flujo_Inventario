import { GTC_ALL } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import { TOTAL_BRAND_VALUE } from '../../../../lib/menus/flujo-inventario/compartido/inventory-brand-plan';

export interface GtcHistoryFilters {
  brand: string; className: string; collection: string; gender: string; type: string; year: number;
}
export interface GtcHistoryMonth {
  year: number; month: number; records: number; present: boolean;
  sales: number | null; cost: number | null; units: number | null; margin: number | null;
  marginStatus: 'available' | 'missing' | 'pending' | 'not-calculable';
  warnings: string[];
}
export interface GtcHistoryResponse {
  source: 'bigquery'; table: string; filters: GtcHistoryFilters; rows: GtcHistoryMonth[];
  monthsWithRecords: number[]; monthsWithoutRecords: number[]; warnings: string[];
  totals: { records: number; sales: number | null; cost: number | null; units: number | null; margin: number | null };
  sourceModifiedAt: string; snapshotTime: string; fetchedAt: string; expiresAt: string;
  estimatedBytes: number; billedBytes: number;
}
export interface GtcHistoryQueryRow {
  year: number; month: number; records: number | string;
  sales: number | string | null; cost: number | string | null; units: number | string | null;
  invalidSales: number | string; invalidCost: number | string; invalidUnits: number | string;
}
const validText = (value: string, limit: number) => value.length > 0 && value.length <= limit && !/[\u0000-\u001f]/.test(value);
export function parseHistoryDimension(raw: string | null): string | null {
  if (raw === GTC_ALL) return raw;
  if (raw === null) return null;
  try {
    const value: unknown = JSON.parse(raw);
    return value === null || typeof value === 'string' && validText(value.trim(), 160)
      ? JSON.stringify(value === null ? null : value.trim()) : null;
  } catch { return null; }
}
export function parseGtcHistoryFilters(params: URLSearchParams): GtcHistoryFilters | null {
  const brand = params.get('marca')?.trim().toUpperCase() ?? '';
  const className = params.get('clase')?.trim().toUpperCase() ?? '';
  const year = Number(params.get('anio'));
  const collection = parseHistoryDimension(params.get('coleccion'));
  const gender = parseHistoryDimension(params.get('genero'));
  const type = parseHistoryDimension(params.get('tipo'));
  return validText(brand, 120) && !brand.startsWith('__') && validText(className, 80)
    && (!className.startsWith('__') || className === TOTAL_BRAND_VALUE)
    && Number.isInteger(year) && year >= 1900 && year <= 2100 && collection !== null && gender !== null && type !== null
    ? { brand, className, year, collection, gender, type } : null;
}
export const gtcHistoryKey = (filters: GtcHistoryFilters) => JSON.stringify([
  filters.brand, filters.className, filters.collection, filters.gender, filters.type, filters.year,
]);
export function gtcHistoryParams(filters: GtcHistoryFilters): URLSearchParams {
  return new URLSearchParams({ marca: filters.brand, clase: filters.className, anio: String(filters.year),
    coleccion: filters.collection, genero: filters.gender, tipo: filters.type });
}
export function gtcHistoryQueryParams(filters: GtcHistoryFilters) {
  const dimension = (raw: string): string | null => raw === GTC_ALL ? null : JSON.parse(raw) as string | null;
  return { brand: filters.brand, className: filters.className, year: filters.year,
    allClasses: filters.className === TOTAL_BRAND_VALUE,
    allCollections: filters.collection === GTC_ALL, collection: dimension(filters.collection),
    allGenders: filters.gender === GTC_ALL, gender: dimension(filters.gender),
    allTypes: filters.type === GTC_ALL, type: dimension(filters.type) };
}
export function historyMargin(sales: number | null, cost: number | null): number | null {
  if (sales === null || cost === null || sales === 0) return null;
  const value = (sales - cost) / sales * 100;
  return Number.isFinite(value) ? value : null;
}
export function buildGtcHistoryMonths(filters: GtcHistoryFilters, raw: GtcHistoryQueryRow[]): GtcHistoryMonth[] {
  if (raw.some(row => Number(row.year) !== filters.year || !Number.isInteger(Number(row.month))
    || Number(row.month) < 1 || Number(row.month) > 12 || !Number.isInteger(Number(row.records)) || Number(row.records) <= 0)) {
    throw new Error('Invalid historical period or record count');
  }
  return Array.from({ length: 12 }, (_, index): GtcHistoryMonth => {
    const month = index + 1, matches = raw.filter(row => Number(row.year) === filters.year && Number(row.month) === month);
    const point = matches.length === 1 ? matches[0] : undefined;
    if (matches.length > 1) throw new Error('Duplicate monthly aggregate');
    const records = Number(point?.records ?? 0);
    const present = records > 0;
    const amount = (field: 'sales' | 'cost' | 'units', invalid: 'invalidSales' | 'invalidCost' | 'invalidUnits', scale: number) => {
      const value = point?.[field];
      return present && value !== null && value !== undefined && Number(point?.[invalid]) === 0 && Number.isFinite(Number(value))
        ? Number(value) / scale : null;
    };
    const sales = amount('sales', 'invalidSales', 1_000_000), cost = amount('cost', 'invalidCost', 1_000_000), units = amount('units', 'invalidUnits', 1);
    const warnings: string[] = [];
    if (present && [sales, cost, units].some(value => value === null)) warnings.push('Importes nulos o inválidos: las medidas afectadas permanecen pendientes.');
    if (present && (sales !== null && sales < 0 || cost !== null && cost < 0 || units !== null && units < 0)) warnings.push('Importes negativos conservados; pueden incluir devoluciones o ajustes.');
    if (present && (filters.year === 2026 && month === 9 || filters.year === 2025 && month === 12 || filters.year === 2022 && month === 5)) {
      warnings.push('Período con registros repetidos detectados en diagnósticos previos. No se deduplican ni corrigen importes; requiere revisión de la versión consultada.');
    }
    const margin = historyMargin(sales, cost);
    if (margin !== null && (margin < 0 || margin > 100)) warnings.push('Margen fuera de 0–100%; se conservan los signos y el resultado agregado.');
    return { year: filters.year, month, records, present, sales, cost, units, margin,
      marginStatus: !present ? 'missing' : sales === null || cost === null ? 'pending' : margin === null ? 'not-calculable' : 'available', warnings };
  });
}
export function gtcHistoryTotals(rows: GtcHistoryMonth[]) {
  const recorded = rows.filter(row => row.present);
  const sum = (field: 'sales' | 'cost' | 'units') => {
    const value = recorded.length > 0 && recorded.every(row => row[field] !== null)
      ? recorded.reduce((total, row) => total + row[field]!, 0) : null;
    return value !== null && Number.isFinite(value) ? value : null;
  };
  const sales = sum('sales'), cost = sum('cost');
  return { records: recorded.reduce((total, row) => total + row.records, 0), sales, cost, units: sum('units'), margin: historyMargin(sales, cost) };
}
export function isGtcHistoryResponse(value: unknown, filters: GtcHistoryFilters): value is GtcHistoryResponse {
  if (!value || typeof value !== 'object') return false;
  const body = value as Partial<GtcHistoryResponse>;
  return body.source === 'bigquery' && Boolean(body.filters) && gtcHistoryKey(body.filters!) === gtcHistoryKey(filters)
    && Array.isArray(body.rows) && body.rows.length === 12 && body.rows.every((row, index) => row.month === index + 1
      && row.year === filters.year && Number.isInteger(row.records) && row.records >= 0 && row.present === (row.records > 0)
      && ['sales', 'cost', 'units', 'margin'].every(field => {
        const amount = row[field as 'sales']; return amount === null || typeof amount === 'number' && Number.isFinite(amount);
      }) && Array.isArray(row.warnings)) && Array.isArray(body.warnings)
    && Array.isArray(body.monthsWithRecords) && Array.isArray(body.monthsWithoutRecords)
    && Boolean(body.totals) && ['sales', 'cost', 'units', 'margin'].every(field => {
      const amount = body.totals![field as 'sales']; return amount === null || typeof amount === 'number' && Number.isFinite(amount);
    }) && typeof body.expiresAt === 'string' && Number.isFinite(Date.parse(body.expiresAt));
}
