import { GTC_ALL } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import type { GtcHistoryFilters } from './gtc-history-model';
import type { IntermediateIndicator, IntermediateIndicatorUniverse, IntermediateScopePresentation } from './intermediate-planning-adapter';
import type { MonthlyGridRow, MonthlyValueCell, periodValueCell } from './monthly-planning-grid';

export const PLANNING_FINANCIAL_SUMMARY_IDS = ['sales', 'margin', 'receipts', 'closing'] as const;
export type PlanningFinancialSummaryId = typeof PLANNING_FINANCIAL_SUMMARY_IDS[number];
export type PlanningFinancialSummaryState = 'ready' | 'loading' | 'error' | 'pending' | 'incompatible' | 'expired';
export type PlanningFinancialSummaryLevel = 'general' | 'gender' | 'type';
export interface PlanningAnnualSummaryPeriod { kind: 'period'; year: number; period: 'year' }
export interface PlanningFinancialSummaryIndicator {
  id: PlanningFinancialSummaryId;
  sourceRowId: string;
  title: string;
  value: number | null;
  unit: 'MMCLP' | '%';
  period: PlanningAnnualSummaryPeriod;
  context: GtcHistoryFilters;
  state: 'available' | 'pending' | 'not-calculable' | Exclude<PlanningFinancialSummaryState, 'ready' | 'pending'>;
  /** Original metadata; null means unpublished, never an observed/complete certification. */
  availability: MonthlyValueCell['availability'] | null;
  partial: boolean | null;
  provisional: boolean | null;
  provenance: string[];
  universe: IntermediateIndicatorUniverse | null;
  revision: string | null;
  warnings: string[];
  pendingReason: string | null;
  originalCell: Readonly<MonthlyValueCell> | null;
  coverage?: MonthlyValueCell['coverage'];
}
export type PlanningFinancialSummarySource = {
  kind: 'general'; context: GtcHistoryFilters; revision: string | null; rows: readonly MonthlyGridRow[];
  /** Pass the grid's existing periodValueCell export. No replacement financial formula lives here. */
  resolvePeriodCell: typeof periodValueCell;
} | {
  kind: 'historical'; context: GtcHistoryFilters; revision: string; rows: readonly MonthlyGridRow[];
  resolvePeriodCell: typeof periodValueCell;
} | {
  kind: 'intermediate'; revision: string | null; view: IntermediateScopePresentation;
};
export interface PlanningFinancialSummaryInput {
  context: GtcHistoryFilters;
  /** Current selection's revision token, compared with the source-bound token before publishing values. */
  expectedRevision: string | null;
  source: PlanningFinancialSummarySource | null;
  state: 'ready' | 'loading' | 'error';
  error?: string | null;
}
export interface PlanningFinancialSummary {
  presentation?: 'historical';
  context: GtcHistoryFilters;
  level: PlanningFinancialSummaryLevel;
  period: PlanningAnnualSummaryPeriod;
  revision: string | null;
  /** Preparation status only; ready does not certify that all four indicators are available. */
  state: PlanningFinancialSummaryState;
  reason: string | null;
  indicators: PlanningFinancialSummaryIndicator[];
}
const contextKeys = ['brand', 'className', 'year', 'collection', 'gender', 'type'] as const;
const sameContext = (a: GtcHistoryFilters, b: GtcHistoryFilters) => contextKeys.every(key => a[key] === b[key]);
const validRevision = (value: string | null) => value === null || typeof value === 'string' && value.trim().length > 0;
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const unique = (texts: Array<string | null | undefined>) => [...new Set(texts.filter((s): s is string => !!s))];
const cloneUniverse = (u: IntermediateIndicatorUniverse | null): IntermediateIndicatorUniverse | null => u ? {
  ...u, selectedIds: [...u.selectedIds], includedIds: [...u.includedIds], membersByMonth: u.membersByMonth.map(m => ({ ...m, ids: [...m.ids] })),
} : null;
function variableCommercialUniverse(u: IntermediateIndicatorUniverse | null): boolean {
  if (u?.basis !== 'commercial' || u.membersByMonth.length < 2) return false;
  const first = u.membersByMonth[0].ids;
  return u.membersByMonth.some(m => m.ids.length !== first.length || m.ids.some(id => !first.includes(id)));
}
/** Pure presentation over annual grid cells or a pre-existing GT view; no readers, caches or simulation. */
export function planningFinancialSummary(input: PlanningFinancialSummaryInput): PlanningFinancialSummary {
  const context = { ...input.context }, period: PlanningAnnualSummaryPeriod = { kind: 'period', year: context.year, period: 'year' };
  const level = context.gender === GTC_ALL ? 'general' : context.type === GTC_ALL ? 'gender' : 'type';
  const historical = input.source?.kind === 'historical';
  const definition = (id: PlanningFinancialSummaryId) => ({
    id, sourceRowId: id === 'margin' && level === 'general' && !historical ? 'accounting-margin' : id,
    title: historical ? id === 'sales' ? 'Venta histórica acumulada' : id === 'margin' ? 'Margen comercial acumulado' : id === 'receipts' ? 'Ingresos históricos acumulados' : 'Stock final compatible' : id === 'sales' ? 'Venta del año' : id === 'margin' ? level === 'general' ? 'Margen contable anual' : 'Margen comercial anual'
      : id === 'receipts' ? 'Ingresos del año' : 'Stock final de diciembre',
    unit: id === 'margin' ? '%' as const : 'MMCLP' as const, period: { ...period }, context: { ...context },
  });
  const empty = (id: PlanningFinancialSummaryId, state: PlanningFinancialSummaryIndicator['state'], reason: string): PlanningFinancialSummaryIndicator => ({
    ...definition(id), value: null, state, availability: null, partial: null, provisional: null,
    provenance: [], universe: null, revision: null, warnings: [], pendingReason: reason, originalCell: null,
  });
  const blocked = (state: Exclude<PlanningFinancialSummaryState, 'ready'>, reason: string): PlanningFinancialSummary => ({
    context: { ...context }, level, period: { ...period }, revision: null, state, reason,
    indicators: PLANNING_FINANCIAL_SUMMARY_IDS.map(id => empty(id, state, reason)),
  });
  if (input.state === 'loading') return blocked('loading', 'Consultando los resultados del contexto seleccionado; no se publican valores retenidos.');
  if (input.state === 'error') return blocked('error', input.error || 'Los resultados financieros del contexto seleccionado no están disponibles.');
  if (context.year !== 2026 || context.collection !== GTC_ALL || !context.brand || !context.className
    || context.gender === GTC_ALL && context.type !== GTC_ALL)
    return blocked('incompatible', 'El contrato corresponde exclusivamente a Marca/Clase, Género o Tipo de V2/2026.');
  const source = input.source;
  if (!source) return blocked('pending', 'Faltan las celdas originales del contexto seleccionado.');
  const sourceContext = source.kind !== 'intermediate' ? source.context : source.view.scope;
  if (!sameContext(context, sourceContext) || !historical && (level === 'general') !== (source.kind === 'general'))
    return blocked('incompatible', 'La fuente pertenece a otro contexto o nivel financiero.');
  if (!validRevision(input.expectedRevision) || !validRevision(source.revision) || source.revision !== input.expectedRevision)
    return blocked('incompatible', 'La revisión de las celdas no corresponde a la revisión seleccionada.');

  function indicator(id: PlanningFinancialSummaryId): PlanningFinancialSummaryIndicator {
    const rowId = definition(id).sourceRowId;
    let cell: MonthlyValueCell, original: IntermediateIndicator | null = null;
    let provenance: string[];
    if (source!.kind !== 'intermediate') {
      const rows = source!.rows.filter(row => row.id === rowId);
      if (rows.length !== 1) return empty(id, rows.length ? 'incompatible' : 'pending', rows.length
        ? 'La fila anual original está duplicada.' : 'La hoja no publica la fila anual ' + rowId + '. No se sustituye por otro indicador.');
      const row = rows[0];
      cell = row.periodCells?.year ?? source!.resolvePeriodCell(row.semester, 'year');
      provenance = unique([cell.provenance, ...row.cells.map(c => c.kind === 'value' ? c.provenance : c.props.origin)]);
    } else {
      original = source!.view.indicator(rowId, period);
      if (!original) return empty(id, 'pending', 'El adaptador no publica el indicador anual ' + rowId + '.');
      if (original.id !== rowId || original.period.year !== period.year || original.period.kind !== 'period' || original.period.period !== 'year'
        || (original.cell.value ?? null) !== original.value)
        return empty(id, 'incompatible', 'El indicador no corresponde a la celda y período anual solicitados.');
      cell = original.cell;
      provenance = unique([original.provenance, cell.provenance]);
    }
    if (cell.kind !== 'value' || cell.unit && (id === 'margin' ? !['margin', 'percent'].includes(cell.unit) : cell.unit !== 'money'))
      return empty(id, 'incompatible', 'La unidad o el tipo de la celda anual original no es compatible.');
    const raw = original ? original.value : cell.value;
    if (raw !== null && raw !== undefined && !finite(raw)) return empty(id, 'error', 'La celda anual contiene un importe no finito.');
    if (cell.availability === 'loading' || cell.availability === 'source-error')
      return { ...empty(id, cell.availability === 'loading' ? 'loading' : 'error', cell.provenance),
        availability: original?.availability ?? cell.availability, partial: original?.partial ?? null, provisional: original?.provisional ?? null,
        provenance, revision: source!.revision, warnings: unique([original?.warning, cell.warning]) };
    if (finite(raw) && ['invalid', 'not-connected', 'no-records', 'not-calculable'].includes(cell.availability ?? ''))
      return empty(id, 'incompatible', 'La celda retiene un valor con un estado de disponibilidad incompatible.');
    const value = finite(raw) ? raw : null, universe = cloneUniverse(original?.universe ?? null);
    const partial = original ? original.partial : cell.availability === 'partial' ? true : null;
    const provisional = original ? original.provisional : cell.availability === 'provisional' ? true : null;
    const warnings = unique([original?.warning, cell.warning,
      ...(variableCommercialUniverse(universe) ? ['El universo comercial varía entre meses; la ausencia de una marca de parcialidad no certifica cobertura uniforme.'] : []),
      ...(partial === null || provisional === null ? ['Metadatos de calidad no publicados: no certifican observación, completitud ni aprobación.'] : []),
      ...(source!.revision === null ? ['Revisión no publicada; no certifica vigencia de las fuentes.'] : []),
    ]);
    return { ...definition(id), value, state: value !== null ? 'available' : cell.availability === 'not-calculable' ? 'not-calculable' : 'pending',
      availability: original?.availability ?? cell.availability ?? null, partial, provisional, provenance, universe,
      revision: source!.revision, warnings, pendingReason: value === null ? original?.pendingReason?.provenance || cell.provenance || 'La celda anual original está pendiente.' : null,
      originalCell: { ...cell }, coverage: cell.coverage };
  }
  try {
    const indicators = PLANNING_FINANCIAL_SUMMARY_IDS.map(indicator);
    return { context: { ...context }, level, period: { ...period }, revision: source.revision, state: 'ready', reason: null, indicators,
      ...(historical ? { presentation: 'historical' as const } : {}) };
  } catch (error) {
    const kind = error instanceof Error && 'kind' in error ? error.kind : null;
    return blocked(kind === 'expired' ? 'expired' : kind === 'incompatible' ? 'incompatible' : 'error',
      error instanceof Error ? error.message : 'No fue posible preparar las celdas anuales originales.');
  }
}
