import { hasPublishedReceiptZero } from './original-receipt-evidence';
import type { InventoryMonth } from './demo-data';
import type { ScenarioMonth } from './projection-model';

export const HISTORICAL_MEAN_RECEIPT_METHOD = 'monthly-receipts-mean-2024-2025-v1' as const;
export const HISTORICAL_MEAN_RECEIPT_SOURCE = 'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_PLAN_FLUJO_INVENTARIO';
export const HISTORICAL_MEAN_RECEIPT_NOTICE = 'Estimación provisional: promedio del mismo mes de 2024 y 2025';
const YEARS = [2024, 2025] as const;
const MONTHS = [10, 11, 12] as const;
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const count = (value: unknown): value is number => finite(value) && Number.isSafeInteger(value) && value >= 0;
const ORIGINAL_PENDING = 'Pendiente: sin fuente de ingresos autorizada; no se utilizan planes guardados';
export interface MeanReceiptScope { brand: string; className: string; year: number }
export interface MeanReceiptSource {
  /** Readiness belongs to the exact loaded Marca/Clase/revision, never retained rows from another selection. */
  ready: boolean; historyVersion?: string; sourceModifiedAt?: string;
}
export interface MeanReceiptMonth {
  month: number; value: number | null; origin: string;
  status: 'estimated' | 'pending';
  references: Array<{ year: 2024 | 2025; month: number; value: number; records: number; sourceVersion: string }>;
}
export interface HistoricalMeanReceiptProjection extends MeanReceiptScope {
  year: 2026; method: typeof HISTORICAL_MEAN_RECEIPT_METHOD; table: typeof HISTORICAL_MEAN_RECEIPT_SOURCE;
  historyVersion: string | null; sourceModifiedAt: string | null; months: MeanReceiptMonth[];
}
function originalReference(history: readonly InventoryMonth[], year: 2024 | 2025, month: number, modifiedAt: string) {
  const rows = history.filter(row => row.year === year && row.month === month), row = rows[0];
  const version = String(Date.parse(modifiedAt)), evidence = row?.receiptZeroEvidence, days = row?.daysEvidence;
  if (rows.length !== 1 || !row || row.source !== 'bigquery' || row.quality !== 'observed'
    || !finite(row.receipts) || row.receipts < 0 || row.receipts > Number.MAX_SAFE_INTEGER)
    return { reason: year + '/' + month + ': ingreso ausente, duplicado, no observado o inválido.' };
  if (!evidence || !days || evidence.table !== HISTORICAL_MEAN_RECEIPT_SOURCE || days.table !== evidence.table
    || evidence.year !== year || evidence.month !== month || evidence.version !== version || days.version !== version
    || !count(evidence.records) || evidence.records === 0 || row.collections !== evidence.records
    || days.records !== evidence.records || !evidence.collectionsUnique || !days.collectionsUnique || !days.segmentsComplete
    || evidence.nullRows !== 0 || !count(evidence.zeroRows) || !count(evidence.nonzeroRows)
    || evidence.zeroRows + evidence.nonzeroRows !== evidence.records || row.receiptsEvidence !== evidence.nonzeroRows)
    return { reason: year + '/' + month + ': falta cobertura completa de CTO_ACUM_INGRESO por Colección o la revisión no coincide.' };
  if (row.receipts === 0 ? !hasPublishedReceiptZero(row) : evidence.nonzeroRows === 0)
    return { reason: year + '/' + month + ': cero sin respaldo financiero suficiente o ingreso sin evidencia.' };
  return { value: { year, month, value: row.receipts, records: evidence.records, sourceVersion: version } };
}
/** One authorized monthly estimator; no SQL, saved plans, cost projection, stock arithmetic or mutation. */
export function historicalMeanReceiptProjection(scope: MeanReceiptScope, history: readonly InventoryMonth[], source: MeanReceiptSource): HistoricalMeanReceiptProjection | null {
  if (scope.year !== 2026 || !scope.brand || !scope.className || scope.brand.startsWith('__') || scope.className.startsWith('__')) return null;
  const verified = source.ready && !!source.historyVersion && Number.isFinite(Date.parse(source.sourceModifiedAt ?? ''))
    && Date.parse(source.sourceModifiedAt!) > 0;
  const months = MONTHS.map((month): MeanReceiptMonth => {
    const common = HISTORICAL_MEAN_RECEIPT_NOTICE + '. Confianza limitada; no es recepción confirmada ni presupuesto oficial. '
      + 'Fuente: ' + HISTORICAL_MEAN_RECEIPT_SOURCE + ' · CTO_ACUM_INGRESO mensual a costo, MM CLP. '
      + scope.brand + ' / ' + scope.className + ' / 2026 · Corte financiero septiembre. ';
    if (!verified) return { month, value: null, status: 'pending', references: [], origin: common + 'Pendiente: los históricos de la selección y revisión actuales no están listos.' };
    const candidates = YEARS.map(year => originalReference(history, year, month, source.sourceModifiedAt!));
    const references = candidates.flatMap(c => c.value ? [c.value] : []);
    if (references.length !== YEARS.length) return { month, value: null, status: 'pending', references,
      origin: common + candidates.flatMap(c => c.reason ? [c.reason] : []).join(' ') };
    const value = (references[0].value + references[1].value) / 2;
    if (!finite(value) || value < 0 || value > Number.MAX_SAFE_INTEGER) return { month, value: null, status: 'pending', references, origin: common + 'Promedio fuera del rango calculable.' };
    return { month, value, status: 'estimated', references, origin: common
      + '(' + references[0].value + ' + ' + references[1].value + ') / 2 = ' + value + ' MM CLP. '
      + 'Revisión financiera ' + source.historyVersion + '; fuente actualizada ' + source.sourceModifiedAt + '. '
      + 'Se conservan los costos y márgenes seleccionados por la hoja general; en octubre el costo comercial REAL agregado disponible no se sustituye por la proyección GT.' };
  });
  return { ...scope, year: 2026, method: HISTORICAL_MEAN_RECEIPT_METHOD, table: HISTORICAL_MEAN_RECEIPT_SOURCE,
    historyVersion: source.historyVersion ?? null, sourceModifiedAt: source.sourceModifiedAt ?? null, months };
}
/** Only the new, explicitly original-source general-sheet contract can supply this input. */
export function meanReceiptForMonth(projection: HistoricalMeanReceiptProjection | undefined, year: number, month: number): MeanReceiptMonth | undefined {
  if (!projection || projection.year !== 2026 || year !== 2026 || !MONTHS.some(m => m === month)
    || projection.method !== HISTORICAL_MEAN_RECEIPT_METHOD || projection.table !== HISTORICAL_MEAN_RECEIPT_SOURCE
    || !projection.brand || !projection.className || projection.className.startsWith('__')) return undefined;
  const frames = projection.months.filter(row => row.month === month);
  if (frames.length !== 1) return undefined;
  const frame = frames[0];
  if (frame.value !== null && (!finite(frame.value) || frame.value < 0 || frame.value > Number.MAX_SAFE_INTEGER)) return undefined;
  return frame;
}
/** Keep legacy row-based anchors isolated; authorized GT estimates travel through their explicit financial contract. */
export function withoutMeanReceiptForecast<T extends ScenarioMonth>(rows: readonly T[]): T[] {
  return rows.map(row => row.receiptEstimateMethod === HISTORICAL_MEAN_RECEIPT_METHOD
    ? { ...row, receipts: null, receiptsOrigin: ORIGINAL_PENDING, receiptEstimateMethod: undefined } : row);
}
