import { GTC_ALL, gtcLabel, gtcValue, reconcileGtcSelection } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import type { GtcCombination, GtcSelection } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import { TOTAL_BRAND_VALUE } from '../../../../lib/menus/flujo-inventario/compartido/inventory-brand-plan';
import type { DetailedScope } from './detailed-planning-model';
import type { GtcHistoryMonth, GtcHistoryResponse } from './gtc-history-model';

export interface HistoryReferenceChoice extends GtcSelection { year: number | null }
export type HistoricalPlanField = 'sales' | 'margin';
export interface HistoricalPlanOrigin {
  application: string;
  reference: HistoryReferenceChoice;
  sourceYear: number;
  sourceMonth: number;
  table: string;
  sourceModifiedAt: string;
  snapshotTime: string;
  observedValue: number;
  warnings: string[];
}
export interface HistoricalPlanPatch {
  month: number;
  field: HistoricalPlanField;
  before: string | undefined;
  beforeOrigin: HistoricalPlanOrigin | undefined;
  after: string;
}
export interface HistoricalApplication {
  id: string;
  patches: HistoricalPlanPatch[];
  skipped: number;
}
export function collectionSeason(encoded: string): { family: 'INVIERNO' | 'VERANO' | 'COLEGIO'; year: number } | null {
  const match = /^(INVIERNO|VERANO|COLEGIO)[\s-]+(\d{4})$/i.exec(gtcLabel(encoded).trim());
  return match ? { family: match[1].toUpperCase() as 'INVIERNO' | 'VERANO' | 'COLEGIO', year: Number(match[2]) } : null;
}
export function commercialSeasonMonths(scope: DetailedScope): number[] {
  const season = collectionSeason(scope.collection);
  if (!season) return [];
  if (season.family === 'VERANO') return scope.year === season.year ? [9, 10, 11, 12]
    : scope.year === season.year + 1 ? [1, 2] : [];
  if (scope.year !== season.year) return [];
  return season.family === 'INVIERNO' ? [3, 4, 5, 6, 7, 8] : [1, 2, 3];
}
export function matchingReferenceRows(rows: readonly GtcCombination[], selection: GtcSelection) {
  return rows.filter(row => (['collection', 'gender', 'type'] as const)
    .every(field => selection[field] === GTC_ALL || gtcValue(row[field]) === selection[field]));
}
export function suggestHistoryReference(scope: DetailedScope, rows: readonly GtcCombination[]): HistoryReferenceChoice {
  rows = rows.filter(row => row.brand === scope.brand && (scope.className === TOTAL_BRAND_VALUE || row.className === scope.className));
  const current = collectionSeason(scope.collection);
  const candidate = current && rows.find(row => {
    const season = collectionSeason(gtcValue(row.collection));
    return season?.family === current.family && season.year === current.year - 1
      && (scope.gender === GTC_ALL || gtcValue(row.gender) === scope.gender)
      && (scope.type === GTC_ALL || gtcValue(row.type) === scope.type) && row.years.length > 0;
  });
  const selection = candidate ? { collection: gtcValue(candidate.collection), gender: scope.gender, type: scope.type }
    : reconcileGtcSelection(rows, scope);
  const years = matchingReferenceRows(rows, selection).flatMap(row => row.years).filter(year => year < scope.year);
  return { ...selection, year: years.includes(scope.year - 1) ? scope.year - 1 : years.length ? Math.max(...years) : null };
}
export function historicalSuggestion(scope: DetailedScope, data: GtcHistoryResponse | null, month: number) {
  const row: GtcHistoryMonth | undefined = data?.filters.brand === scope.brand && data.filters.className === scope.className
    ? data.rows.find(row => row.month === month && row.year === data.filters.year) : undefined;
  const present = Boolean(row?.present && row.records > 0);
  const sales = present && row?.sales !== null && Number.isFinite(row?.sales) && row!.sales! >= 0 ? row!.sales : null;
  const margin = present && row?.marginStatus === 'available' && row.margin !== null && Number.isFinite(row.margin)
    && row.margin >= 0 && row.margin <= 100 ? row.margin : null;
  // Quality incidences are never silently adopted, even if a response omits its warning text.
  const warnings = [...(row?.warnings ?? [])];
  if (present && row?.year === 2026 && month === 9 && !warnings.some(w => /repet|duplic/i.test(w)))
    warnings.push('Septiembre 2026: incidencias conocidas de registros repetidos; requiere decisión explícita.');
  return { month, row, present, sales, margin, valid: sales !== null && margin !== null, warnings,
    inSeason: commercialSeasonMonths(scope).includes(month) };
}
export function defaultHistoricalMonths(scope: DetailedScope, data: GtcHistoryResponse | null): number[] {
  return commercialSeasonMonths(scope).filter(month => {
    const suggestion = historicalSuggestion(scope, data, month);
    return suggestion.valid && suggestion.warnings.length === 0;
  });
}
export function historicalOriginText(origin: HistoricalPlanOrigin): string {
  const ref = origin.reference;
  return `Planificado · Base histórica adoptada sin crecimiento. Movimiento ${origin.sourceMonth}/${origin.sourceYear}; `
    + `${gtcLabel(ref.collection)} / ${gtcLabel(ref.gender)} / ${gtcLabel(ref.type)}. Valor observado: ${origin.observedValue}. `
    + `Fuente: ${origin.table}. Versión: ${origin.sourceModifiedAt}. Consulta: ${origin.snapshotTime}. `
    + `No es presupuesto aprobado. ${origin.warnings.join(' ')}`;
}
