import { GTC_ALL, gtcLabel } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import { hierarchyOptions } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-navigation';
import { IntermediatePlanningAdapterError } from './intermediate-planning-adapter';
import { planningChartScale } from './planning-chart-model';
import type { IntermediateSalesComparison } from './intermediate-sales-comparison';
import type { IntermediateInventoryNeeds } from './intermediate-planning-needs';
import type { GtcCatalog } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import type { GtcHistoryFilters } from './gtc-history-model';
import type { createIntermediatePlanningAdapter, IntermediateIndicator, IntermediateIndicatorPeriod } from './intermediate-planning-adapter';

export type TypeAnalysisPeriod = number | 'year';
export type TypeAnalysisFilter = 'all' | 'zero-stock' | 'pending-stock';
export type TypeAnalysisSortKey = 'name' | 'sales' | 'variation' | 'closing' | 'coverage-days' | 'gmroi';
export interface TypeAnalysisSort { key: TypeAnalysisSortKey; direction: 'asc' | 'desc' }
export const TYPE_ANALYSIS_METRICS = ['sales', 'variation', 'margin', 'opening', 'receipts', 'adjustments', 'cost', 'closing', 'financial-days', 'coverage-days', 'gmroi'] as const;
export type TypeAnalysisMetric = typeof TYPE_ANALYSIS_METRICS[number];
export interface TypeAnalysisSourceState { loading: boolean; error: string | null }
export type TypeAnalysisPreparationState = 'ready' | 'loading' | 'error' | 'incompatible' | 'expired';
export interface TypeAnalysisSignal { id: string; label: string }
export interface TypeAnalysisRow {
  type: string;
  name: string;
  indicators: Record<TypeAnalysisMetric, IntermediateIndicator | null>;
  needs: IntermediateInventoryNeeds | null;
  comparison: IntermediateSalesComparison | null;
  signals: TypeAnalysisSignal[];
  provisional: boolean;
  partial: boolean;
}
export interface TypeAnalysisDashboard {
  state: TypeAnalysisPreparationState;
  message: string;
  rows: TypeAnalysisRow[];
  gender: Record<TypeAnalysisMetric, IntermediateIndicator | null>;
  counts: { all: number; zeroStock: number | null; pendingStock: number | null };
}
export const analysisValue = (indicator: IntermediateIndicator | null | undefined): number | null =>
  typeof indicator?.value === 'number' && Number.isFinite(indicator.value) ? indicator.value : null;
export const analysisPeriod = (year: number, period: TypeAnalysisPeriod): IntermediateIndicatorPeriod =>
  period === 'year' ? { kind: 'period', year, period: 'year' } : { kind: 'month', year, month: period };
const emptyIndicators = () => Object.fromEntries(TYPE_ANALYSIS_METRICS.map(id => [id, null])) as Record<TypeAnalysisMetric, IntermediateIndicator | null>;

/** Presentation only. Values, totals and universes are read from the shared adapter. */
export function prepareTypeAnalysis(input: {
  scope: GtcHistoryFilters; catalog: GtcCatalog | null;
  adapter: Pick<ReturnType<typeof createIntermediatePlanningAdapter>,'read'|'types'> | null;
  period: TypeAnalysisPeriod; sourceState?: TypeAnalysisSourceState;
}): TypeAnalysisDashboard {
  const { scope, catalog, adapter, period, sourceState } = input;
  const options = hierarchyOptions(catalog?.combinations.filter(r => r.brand === scope.brand && r.className === scope.className) ?? [],
    'type', { collection: GTC_ALL, gender: scope.gender, type: GTC_ALL });
  const rows: TypeAnalysisRow[] = options.map(type => ({ type, name: gtcLabel(type), indicators: emptyIndicators(), needs: null, comparison: null, signals: [], provisional: false, partial: false }));
  const result: TypeAnalysisDashboard = { state: 'ready', message: '', rows, gender: emptyIndicators(), counts: { all: rows.length, zeroStock: null, pendingStock: null } };
  const unavailable = (state: TypeAnalysisPreparationState, message: string): TypeAnalysisDashboard => ({ ...result, state, message,
    gender: emptyIndicators(), rows: rows.map(row => ({ ...row, indicators: emptyIndicators(), needs: null, comparison: null, signals: [], provisional: false, partial: false })),
    counts: { all: rows.length, zeroStock: null, pendingStock: null } });
  if (scope.year !== 2026 || scope.collection !== GTC_ALL || scope.gender === GTC_ALL
    || catalog && catalog.brand !== scope.brand || period !== 'year' && (!Number.isInteger(period) || period < 1 || period > 12))
    return unavailable('incompatible', 'El contexto o el período no corresponde al análisis de Género de 2026.');
  if (sourceState?.error) return unavailable('error', sourceState.error);
  if (sourceState?.loading || !catalog) return unavailable('loading', 'Cargando fuentes compatibles del contexto seleccionado.');
  if (!adapter) return unavailable('error', 'El adaptador financiero no está disponible. No se sustituyen sus resultados por pendientes ni ceros.');
  const request = analysisPeriod(scope.year, period), end = period === 'year' ? 12 : period;
  try {
    const types = adapter.types(scope.gender);
    const gender = adapter.read({ ...scope, type: GTC_ALL });
    for (const id of TYPE_ANALYSIS_METRICS) result.gender[id] = gender.indicator(id, request);
    for (const row of rows) {
      const view = types.find(v => v.scope.type === row.type);
      if (!view) throw new Error('El catálogo y las presentaciones por Tipo no coinciden.');
      for (const id of TYPE_ANALYSIS_METRICS) row.indicators[id] = view.indicator(id, request);
      row.needs = view.inventoryNeeds(request);
      row.comparison = view.salesComparison(request);
      const m = row.indicators, signals: TypeAnalysisSignal[] = [];
      if (analysisValue(m.closing) === 0) signals.push({ id: 'zero-stock', label: 'Stock cero' });
      if (analysisValue(m.variation) !== null && m.variation!.value! < 0) signals.push({ id: 'sales-decline', label: 'Caída de ventas' });
      if (analysisValue(m.margin) !== null && m.margin!.value! < 0) signals.push({ id: 'negative-margin', label: 'Margen negativo' });
      if (['sales', 'variation', 'margin', 'cost'].some(id => analysisValue(m[id as TypeAnalysisMetric]) === null || m[id as TypeAnalysisMetric]?.partial))
        signals.push({ id: 'commercial-incomplete', label: 'Comercial incompleta' });
      if (analysisValue(m.closing) === null) signals.push({ id: 'pending-stock', label: 'Stock pendiente' });
      const financeMonths = period === 'year' ? Array.from({ length: 12 }, (_, i) => i + 1) : [end];
      const incomplete = financeMonths.some(month => ['opening', 'receipts', 'adjustments', 'closing'].some(id => {
        const c = view.rows.find(r => r.id === id)?.cells[month - 1];
        return !c || c.kind !== 'value' || typeof c.value !== 'number' || !Number.isFinite(c.value);
      }));
      if (incomplete) signals.push({ id: 'financial-incomplete', label: 'Trayectoria incompleta' });
      if (row.needs.shortfall.state === 'available' && row.needs.shortfall.value! > 0) signals.push({ id: 'calculated-shortfall', label: 'Faltante calculado' });
      if (row.needs.signedGap.state === 'available' && row.needs.signedGap.value! > 0) signals.push({ id: 'below-target', label: 'Bajo objetivo provisional' });
      if (row.needs.signedGap.state === 'available' && row.needs.signedGap.value! < 0) signals.push({ id: 'above-target', label: 'Sobre objetivo provisional' });
      if (row.needs.targetState === 'insufficient-horizon') signals.push({ id: 'target-horizon', label: 'Objetivo pendiente por horizonte' });
      row.signals = signals;
      row.provisional = Object.values(m).some(i => i?.provisional);
      row.partial = Object.values(m).some(i => i?.partial);
    }
    result.counts.zeroStock = rows.filter(r => analysisValue(r.indicators.closing) === 0).length;
    result.counts.pendingStock = rows.filter(r => analysisValue(r.indicators.closing) === null).length;
    return result;
  } catch (error) {
    if (error instanceof IntermediatePlanningAdapterError) return unavailable(error.kind, error.message);
    return unavailable('error', error instanceof Error ? error.message : 'Error de preparación del adaptador.');
  }
}
/** Null values remain after numeric values in either direction; ties use stable full Type names. */
export function selectTypeAnalysisRows(data: TypeAnalysisDashboard, filter: TypeAnalysisFilter, sort: TypeAnalysisSort): TypeAnalysisRow[] {
  const rows = data.rows.filter(r => filter === 'all' || filter === 'zero-stock' && data.state === 'ready' && analysisValue(r.indicators.closing) === 0
    || filter === 'pending-stock' && data.state === 'ready' && analysisValue(r.indicators.closing) === null);
  return rows.slice().sort((a, b) => {
    const names = a.name.localeCompare(b.name, 'es-CL');
    if (sort.key === 'name') return sort.direction === 'asc' ? names : -names;
    const av = analysisValue(a.indicators[sort.key]), bv = analysisValue(b.indicators[sort.key]);
    if (av === null || bv === null) return av === null && bv === null ? names : av === null ? 1 : -1;
    const difference = av - bv;
    return difference ? difference * (sort.direction === 'asc' ? 1 : -1) : names;
  });
}
/** Same signed SVG geometry for both charts, with independent scales and no minimum bar width. */
export function typeAnalysisBars(rows: TypeAnalysisRow[], metric: 'closing' | 'coverage-days') {
  const scale = planningChartScale(rows.map(r => analysisValue(r.indicators[metric])));
  const x = (value: number) => (value - scale.minimum) / (scale.maximum - scale.minimum) * 100;
  return { scale, zero: x(0), rows: rows.map(row => {
    const value = analysisValue(row.indicators[metric]);
    return { type: row.type, value, start: value === null ? null : Math.min(x(0), x(value)),
      width: value === null ? null : Math.abs(x(value) - x(0)) };
  }) };
}
