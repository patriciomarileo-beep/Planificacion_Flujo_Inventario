import { GTC_ALL } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import { parseGtcHistoryFilters } from './gtc-history-model';

export const RECEIPTS_TABLE = 'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_PLAN_FLUJO_INVENTARIO';
export interface ReceiptFilters {
  brand: string; className: string; collection: string; firstYear: number; lastYear: number;
}
export interface ReceiptMonth {
  year: number; month: number; collection: string; records: number;
  value: number | null; sourceValue: number | null;
  status: 'available' | 'missing' | 'unverified-zero' | 'pending';
  warnings: string[];
}
export interface ReceiptResponse {
  source: 'bigquery'; table: typeof RECEIPTS_TABLE; filters: ReceiptFilters;
  rows: ReceiptMonth[]; sourceModifiedAt: string; fetchedAt: string; expiresAt: string;
  estimatedBytes: number; billedBytes: number; warnings: string[];
}
export interface ReceiptQueryRow {
  year: number; month: number; collection: string; records: number | string;
  value: number | string | null; invalid: number | string; negative: number | string;
}
export const receiptKey = (filters: ReceiptFilters) => JSON.stringify([
  filters.brand, filters.className, filters.collection, filters.firstYear, filters.lastYear,
]);
export const receiptParams = (filters: ReceiptFilters) => new URLSearchParams({
  marca: filters.brand, clase: filters.className, coleccion: filters.collection,
  desde: String(filters.firstYear), hasta: String(filters.lastYear),
});
export function financialCollection(encoded: string): string | null {
  try {
    const raw: unknown = JSON.parse(encoded);
    return typeof raw === 'string' && raw.trim() ? raw.trim().toUpperCase().replace(/[-\s]/g, '') : null;
  } catch { return null; }
}
export function parseReceiptFilters(params: URLSearchParams): ReceiptFilters | null {
  const firstYear = Number(params.get('desde')), lastYear = Number(params.get('hasta'));
  const parsed = parseGtcHistoryFilters(new URLSearchParams({
    marca: params.get('marca') ?? '', clase: params.get('clase') ?? '',
    coleccion: params.get('coleccion') ?? '', anio: String(firstYear), genero: GTC_ALL, tipo: GTC_ALL,
  }));
  if (!parsed || parsed.className.startsWith('__') || !financialCollection(parsed.collection)
    || params.has('genero') || params.has('tipo') || firstYear < 2000
    || !Number.isInteger(lastYear) || lastYear > 2100 || lastYear < firstYear || lastYear - firstYear > 2) return null;
  return { brand: parsed.brand, className: parsed.className, collection: parsed.collection, firstYear, lastYear };
}
/** Preserve ambiguous rows; neither deduplication nor summation can validate their financial meaning. */
export function buildReceiptMonths(filters: ReceiptFilters, raw: ReceiptQueryRow[]): ReceiptMonth[] {
  if (raw.some(row => !Number.isInteger(Number(row.year)) || Number(row.year) < filters.firstYear
    || Number(row.year) > filters.lastYear || !Number.isInteger(Number(row.month)) || Number(row.month) < 1
    || Number(row.month) > 12 || financialCollection(JSON.stringify(row.collection)) !== financialCollection(filters.collection)
    || !Number.isInteger(Number(row.records)) || Number(row.records) < 1)) throw new Error('PerÃ­odo o ColecciÃ³n financiera incompatible.');
  return Array.from({ length: (filters.lastYear - filters.firstYear + 1) * 12 }, (_, index) => {
    const year = filters.firstYear + Math.floor(index / 12), month = index % 12 + 1;
    const matches = raw.filter(row => Number(row.year) === year && Number(row.month) === month);
    const row = matches.length === 1 ? matches[0] : undefined;
    const records = matches.reduce((sum, item) => sum + Number(item.records), 0);
    const sourceValue = row?.value != null && Number.isFinite(Number(row.value)) ? Number(row.value) / 1_000_000 : null;
    const warnings: string[] = [];
    let status: ReceiptMonth['status'] = 'available';
    if (!records) { status = 'missing'; warnings.push('Sin registros; no equivale a ingreso cero.'); }
    else if (!row || records !== 1) { status = 'pending'; warnings.push('MÃ¡s de una fila o denominaciÃ³n por perÃ­odo; requiere revisiÃ³n, no se suman ni deduplican.'); }
    else if (sourceValue === null || Number(row.invalid) !== 0 || Number(row.negative) !== 0) {
      status = 'pending'; warnings.push('Importe invÃ¡lido o negativo; requiere revisiÃ³n, sin corregir signos.');
    } else if (sourceValue === 0) {
      status = 'unverified-zero';
      warnings.push('Cero en la tabla financiera sin evidencia de recepciÃ³n: puede ser una fila sintÃ©tica. No se propone automÃ¡ticamente.');
    }
    return { year, month, collection: row?.collection ?? financialCollection(filters.collection)!, records,
      value: status === 'available' ? sourceValue : null, sourceValue, status, warnings };
  });
}
export function isReceiptResponse(value: unknown, filters: ReceiptFilters): value is ReceiptResponse {
  if (!value || typeof value !== 'object') return false;
  const body = value as ReceiptResponse;
  if (body.source !== 'bigquery' || body.table !== RECEIPTS_TABLE || !body.filters
    || receiptKey(body.filters) !== receiptKey(filters) || !Number.isFinite(Date.parse(body.expiresAt))
    || !Number.isFinite(Date.parse(body.sourceModifiedAt)) || !Array.isArray(body.warnings)
    || !Array.isArray(body.rows) || body.rows.length !== (filters.lastYear - filters.firstYear + 1) * 12) return false;
  return body.rows.every((row, index) => row.year === filters.firstYear + Math.floor(index / 12)
    && row.month === index % 12 + 1 && Number.isInteger(row.records) && row.records >= 0
    && financialCollection(JSON.stringify(row.collection)) === financialCollection(filters.collection)
    && Array.isArray(row.warnings)
    && ['available', 'missing', 'unverified-zero', 'pending'].includes(row.status)
    && (row.status === 'available' ? typeof row.value === 'number' && Number.isFinite(row.value) && row.value > 0 : row.value === null));
}
