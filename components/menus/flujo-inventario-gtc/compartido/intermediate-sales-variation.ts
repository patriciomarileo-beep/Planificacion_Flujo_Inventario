
import { GTC_ALL } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import { variationFromSales } from './planning-model';
import { calculateAnnual, calculateSemester } from './semester-totals';
import { inventoryMoney, inventoryUnits } from './inventory-distribution-money';
import { allocationWarnings } from './gtc-allocation-model';
import { compatibleEstimatedAggregateActual, INTERMEDIATE_COMMERCIAL_METHOD } from './intermediate-commercial-distribution';
import { validateObservedPlanningSnapshot } from './observed-inventory-planning';
import type { GtcHistoryFilters } from './gtc-history-model';
import type { JointCommercialDistribution } from './intermediate-commercial-distribution';
import type { ObservedPlanningSnapshot } from './observed-inventory-planning';
import type { SegmentCommercial } from './segment-reconstruction-2026';
import type { MonthlyGridRow, MonthlyValueCell } from './monthly-planning-grid';
import type { PlanningPeriod } from './semester-totals';

type Availability = NonNullable<MonthlyValueCell['availability']>;
export type CommercialReferenceEvaluation = 'available' | 'absent' | 'invalid' | 'not-evaluated' | 'incomplete';
export interface IntermediateVariationPoint {
  month?: number; period?: PlanningPeriod;
  currentSales: number | null; referenceSales: number | null; displayedSales: number | null;
  value: number | null; availability: Availability; partial: boolean;
  comparableTypes: string[]; totalTypes: number; reason: string; provenance: string;
  /** Evidence about the original comparison, never a replacement for its numeric values. */
  comparison: { validated: boolean; referenceState: CommercialReferenceEvaluation };
  warnings: string[];
}
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const key = (r: { gender: string | null; type: string | null }) => JSON.stringify([r.gender, r.type]);
const sum = (values: number[]) => values.reduce((n, v) => n + v, 0);
const amount = (rows: Array<{ sales: string | null }>) =>
  Number(inventoryMoney(rows.reduce((n, r) => n + inventoryUnits(r.sales!, 9), 0n), 9));
function observed(rows: SegmentCommercial[], year: number, month: number, id: string) {
  const selected = rows.filter(r => r.year === year && r.month === month && key(r) === id);
  if (!selected.length) return { value: null, reason: 'sin registros', records: 0, state: 'absent' as const };
  if (new Set(selected.map(r => JSON.stringify([r.collection, r.gender, r.type]))).size !== selected.length)
    return { value: null, reason: 'claves de Colección repetidas; no se deduplican', records: 0, state: 'invalid' as const };
  if (selected.some(r => !Number.isSafeInteger(r.records) || r.records <= 0 || r.invalidSales !== 0 || !finite(r.sales)))
    return { value: null, reason: 'venta nula, inválida o sin controles suficientes', records: 0, state: 'invalid' as const };
  return { value: sum(selected.map(r => r.sales!)), reason: '', records: sum(selected.map(r => r.records)), state: 'available' as const };
}
/** Read-only commercial comparison. No financial cohort, allocations, queries or fallback year. */
export function intermediateSalesVariation(rows: MonthlyGridRow[], scope: GtcHistoryFilters,
  snapshot: ObservedPlanningSnapshot | null, commercial: JointCommercialDistribution | null, now = Date.now()) {
  if (scope.year !== 2026 || scope.collection !== GTC_ALL || scope.gender === GTC_ALL) return null;
  const referenceYear = scope.year - 1, salesRow = rows.find(r => r.id === 'sales');
  let sourceError = '';
  try {
    if (!snapshot) throw Error('Falta la historia GT del contexto actual.');
    validateObservedPlanningSnapshot(snapshot, scope, now);
    const ref = snapshot.commercialReference;
    if (!ref || ref.table !== snapshot.sources.commercial.table || ref.version !== snapshot.sources.commercial.version
      || ref.scope !== 'all-collections-all-gt' || !Array.isArray(ref.rows) || !Array.isArray(ref.auditedPeriods))
      throw Error('Referencia GT ausente o de otra fuente/revisión.');
  } catch (error) { sourceError = error instanceof Error ? error.message : 'Referencia incompatible.'; }
  const s = snapshot, ref = s?.commercialReference;
  const groups = sourceError ? [] : s!.study.input.composition.groups.filter(g => JSON.stringify(g.gender) === scope.gender
    && (scope.type === GTC_ALL || JSON.stringify(g.type) === scope.type));
  const months: IntermediateVariationPoint[] = Array.from({ length: 12 }, (_, i) => {
    const month = i + 1, displayedCell = salesRow?.cells[i];
    const displayedSales = displayedCell?.kind === 'value' && finite(displayedCell.value) ? displayedCell.value : null;
    const origin = displayedCell?.kind === 'value' ? displayedCell.provenance : '';
    const prefix = 'Variación vs. referencia ' + referenceYear + '. ((Venta actual / venta referencia) - 1) × 100. '
      + scope.brand + ' / ' + scope.className + ' / ' + scope.gender + ' / ' + scope.type + ' · ' + month + '/2026. ';
    const pending = (reason: string, referenceState: CommercialReferenceEvaluation = 'not-evaluated'): IntermediateVariationPoint => ({ month, currentSales: displayedSales, referenceSales: null, displayedSales,
      value: null, availability: 'not-connected', partial: true, comparableTypes: [], totalTypes: groups.length,
      comparison: { validated: false, referenceState }, warnings: [],
      reason, provenance: prefix + reason + ' No se sustituye por cero ni por la variación de Marca/Clase.' });
    if (sourceError || !groups.length) return pending(sourceError || 'No hay Tipos del contexto seleccionado.');
    if (displayedSales === null) return pending('Venta actual pendiente; no se calcula una variación sin numerador.');
    const audit = ref!.auditedPeriods.filter(p => p.year === referenceYear && p.month === month);
    if (audit.length !== 1 || audit[0].state !== 'passed') return pending('Falta un control de extracción válido de ' + month + '/' + referenceYear + '.');
    let future: JointCommercialDistribution['months'][number] | undefined;
    if (month > 9) {
      try {
        const cr = JSON.parse(commercial?.revision ?? '') as unknown[];
        if (!commercial || commercial.brand !== scope.brand || commercial.className !== scope.className || commercial.year !== scope.year
          || cr[0] !== INTERMEDIATE_COMMERCIAL_METHOD || cr[4] !== s!.revision || commercial.projection?.cutoffMonth !== 9)
          throw Error('Revisión comercial futura incompatible.');
        const frames = commercial.months.filter(m => m.month === month); future = frames[0];
        if (frames.length !== 1 || future.mode !== 'estimated' || !['available', 'partial'].includes(future.status)
          || new Set(future.allocations.map(r => r.id)).size !== future.allocations.length
          || future.origin === 'REAL' && !compatibleEstimatedAggregateActual(commercial, future))
          throw Error('Desglose comercial futuro ausente, duplicado o incompatible.');
      } catch (error) { return pending(error instanceof Error ? error.message : 'Referencia futura incompatible.'); }
    }
    const pairs = groups.map(g => {
      const r = observed(ref!.rows, referenceYear, month, g.id);
      const a = future?.allocations.find(r => r.id === g.id);
      const current = month <= 9 ? observed(s!.commercial, scope.year, month, g.id)
        : a && a.sales !== null && a.cost !== null ? { value: amount([a]), reason: '', records: 0 }
          : { value: null, reason: 'venta/costo del desglose comercial pendientes', records: 0 };
      return { g, current, reference: r };
    });
    const knownCurrent = pairs.filter(p => p.current.value !== null);
    // The displayed amount must still belong to these exact commercial inputs.
    const originalSum = sum(knownCurrent.map(p => p.current.value!));
    if (Math.abs(originalSum - displayedSales) > Math.max(1e-8, Math.abs(displayedSales) * Number.EPSILON * 64))
      return pending('La venta mostrada no concilia con el universo comercial del mismo corte.');
    const comparable = pairs.filter(p => p.current.value !== null && p.reference.value !== null);
    const excluded = pairs.filter(p => !comparable.includes(p)).map(p => p.g.type + ': '
      + (p.current.value === null ? '2026 ' + p.current.reason : '') + (p.reference.value === null ? '; ' + referenceYear + ' ' + p.reference.reason : ''));
    if (!comparable.length) return pending('Sin Tipos con ventas comparables en ambos años. ' + excluded.join(' · '),
      pairs.every(p => p.reference.state === 'absent') ? 'absent' : pairs.some(p => p.reference.state === 'invalid') ? 'invalid'
        : pairs.every(p => p.reference.state === 'available') ? 'available' : 'incomplete');
    const currentSales = sum(comparable.map(p => p.current.value!)), referenceSales = sum(comparable.map(p => p.reference.value!));
    const value = variationFromSales(referenceSales, currentSales);
    const partial = comparable.length !== groups.length;
    const warning = allocationWarnings(referenceYear, month).length || month <= 9 && allocationWarnings(scope.year, month).length
      ? 'Advertencia de calidad del lector histórico: período con incidencias de registros repetidos. Se conservan los importes; no se deduplican. Comparación descriptiva, no validación operacional. ' : '';
    const reason = referenceSales <= 0 ? 'Referencia cero o negativa: variación mensual no calculable según la hoja general.'
      : currentSales < 0 ? 'Venta actual negativa: variación mensual no calculable según la hoja general.'
        : partial ? 'Subtotal comercial comparable ' + comparable.length + '/' + groups.length + ' Tipos; no es la variación completa del Género.' : 'Ventas comparables del mismo Género/Tipo.';
    return { month, currentSales, referenceSales, displayedSales, value,
      comparison: { validated: true, referenceState: 'available' as const }, warnings: warning ? [warning] : [],
      availability: value === null ? 'not-calculable' : partial ? 'partial' : month > 9 || warning ? 'provisional' : 'calculated',
      partial, comparableTypes: comparable.map(p => p.g.type), totalTypes: groups.length, reason,
      provenance: prefix + reason + ' Tipos comparables: ' + comparable.map(p => p.g.type).join(', ') + '. '
        + 'Venta actual comparable: ' + currentSales + ' MM CLP; referencia: ' + referenceSales + ' MM CLP; venta visible sin modificar: ' + displayedSales + ' MM CLP. '
        + 'Referencia histórica GT observada, todas las Colecciones; no copia el agregado Toolbox. Fuente ' + ref!.table + ' · revisión ' + ref!.version + '. '
        + warning + (excluded.length ? 'Exclusiones: ' + excluded.join(' · ') + '. ' : '') + 'Procedencia de la venta actual: ' + origin };
  });
  const periods = ([1, 2, 'year'] as const).map(period => {
    const selected = months.slice(period === 2 ? 6 : 0, period === 1 ? 6 : 12);
    const spec = { rule: 'variation' as const, sales: selected.map(p => ({ month: p.month!, value: p.currentSales })),
      reference: selected.map(p => ({ month: p.month!, value: p.referenceSales })) };
    const result = period === 'year' ? calculateAnnual(spec) : calculateSemester(spec, period);
    const total = (field: 'currentSales' | 'referenceSales' | 'displayedSales') => selected.every(p => p[field] !== null) ? sum(selected.map(p => p[field]!)) : null;
    const partial = selected.some(p => p.partial) || result.status === 'partial';
    const referenceStates = new Set(selected.map(p => p.comparison.referenceState));
    return { period, comparison: { validated: selected.every(p => p.comparison.validated),
      referenceState: referenceStates.size === 1 ? selected[0].comparison.referenceState : 'incomplete' as const },
      warnings: [...new Set(selected.flatMap(p => p.warnings))],
      currentSales: total('currentSales'), referenceSales: total('referenceSales'), displayedSales: total('displayedSales'),
      value: result.value, availability: result.status === 'not-calculable' ? 'not-calculable' : partial ? 'partial' : result.status === 'available' ? selected.some(p => p.availability === 'provisional') ? 'provisional' : 'calculated' : 'not-connected',
      partial, comparableTypes: [...new Set(selected.flatMap(p => p.comparableTypes))], totalTypes: groups.length, reason: result.description,
      provenance: 'Referencia ' + referenceYear + '. ' + result.description + ' Suma de ventas comparables actuales y de referencia, sin promediar porcentajes. '
        + (partial ? 'Subtotal comercial parcial; se conserva en cada mes el mismo conjunto de Tipos en ambos años. El conjunto puede variar entre meses. ' : '')
        + selected.map(p => p.provenance).join(' ') } satisfies IntermediateVariationPoint;
  });
  return { referenceYear, months, periods };
}
/** Changes exactly one existing row; all financial and commercial source cells retain their identity. */
export function connectIntermediateVariationRows(rows: MonthlyGridRow[], scope: GtcHistoryFilters,
  snapshot: ObservedPlanningSnapshot | null, commercial: JointCommercialDistribution | null, now = Date.now()): MonthlyGridRow[] {
  const result = intermediateSalesVariation(rows, scope, snapshot, commercial, now);
  if (!result) return rows;
  const cell = (p: IntermediateVariationPoint): MonthlyValueCell => ({ kind: 'value', context: 'segment', value: p.value,
    unit: 'percent', availability: p.availability, emptyLabel: p.availability === 'not-calculable' ? 'No calculable' : '—',
    provenance: p.provenance, focusable: true, negative: p.value !== null && p.value < 0,
    warning: 'Comparación comercial con ' + (scope.year - 1) + '. ' + p.reason + ' ' + (p.month ? p.month <= 9 ? 'Venta actual GT registrada.' : commercial?.months.find(m => m.month === p.month)?.origin === 'REAL' ? 'REAL agregado, desglose GT estimado.' : 'Venta GT proyectada.' : 'Acumulado de ventas comparables; no promedio de porcentajes.') });
  return rows.map(row => row.id !== 'variation' ? row : { ...row, description: 'Comparación comercial con ' + result.referenceYear + '; independiente de la cobertura financiera.',
    cells: result.months.map(cell), periodCells: Object.fromEntries(result.periods.map(p => [p.period!, cell(p)])) });
}
