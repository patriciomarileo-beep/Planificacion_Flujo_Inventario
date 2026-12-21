import { GTC_ALL, gtcValue } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import type { GtcCatalog } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import { hierarchyOptions } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-navigation';
import { intermediatePlanningRows } from './intermediate-planning-rows';
import { connectIntermediateReceiptRows } from './intermediate-receipt-presentation';
import { connectReplenishmentRows, selectedReplenishment } from './intermediate-replenishment-presentation';
import { connectIntermediateVariationRows, intermediateSalesVariation } from './intermediate-sales-variation';
import { connectIntermediateCommercialGmroi, intermediateCommercialGmroi } from './intermediate-commercial-gmroi';
import { connectIntermediateCoverageRows, intermediateCoverageDays } from './planning-coverage-adapter';
import { observedBusinessRows } from './observed-inventory-presentation';
import { presentPlanningBusinessRows } from './planning-business-presentation';
import { intermediateBusinessRows } from './intermediate-business-presentation';
import type { IntermediateBusinessPresentation } from './intermediate-business-session';
import { observedPlanningHistory, validateObservedPlanningSnapshot, validateImmutableObservedPlanningSnapshot } from './observed-inventory-planning';
import { hybridReceiptRows } from './planning-hybrid-receipts';
import { selectedIntermediateCommercial } from './intermediate-commercial-distribution';
import { intermediateInventoryTargets } from './intermediate-inventory-target';
import { presentIntermediateInventoryNeeds } from './intermediate-planning-needs';
import { presentIntermediateSalesComparison } from './intermediate-sales-comparison';
import type { IntermediateSalesComparison } from './intermediate-sales-comparison';
import type { IntermediateInventoryNeeds } from './intermediate-planning-needs';
import { partialPlanningFinancialDays } from './partial-planning-financial-days';
import { hybridIndicatorSnapshot } from './planning-hybrid-indicator-inputs';
import { calculateAnnual, calculateSemester } from './semester-totals';
import type { IntermediateReadState } from './intermediate-planning-rows';
import type { IntermediateCommercialPresentation } from './intermediate-commercial-presentation';
import type { ObservedBusinessDisclosures, ObservedFinancePresentation } from './observed-inventory-presentation';
import type { GtcHistoryFilters, GtcHistoryResponse } from './gtc-history-model';
import type { ProjectedReceipts } from './intermediate-receipt-distribution';
import type { JointReplenishment } from './intermediate-replenishment';
import type { auxiliaryCoverageCosts } from './coverage-cost-horizon';
import type { MonthlyGridRow, MonthlyValueCell } from './monthly-planning-grid';
import type { PlanningPeriod } from './semester-totals';

export interface IntermediateAssemblyInput {
  scope: GtcHistoryFilters;
  data: GtcHistoryResponse | null;
  state: IntermediateReadState;
  error?: string | null;
  finance: ObservedFinancePresentation;
  commercial: IntermediateCommercialPresentation;
  projectedReceipts: ProjectedReceipts | null;
  replenishment: JointReplenishment | null;
  coverageHorizon: ReturnType<typeof auxiliaryCoverageCosts> | null;
  disclosures?: ObservedBusinessDisclosures;
  business?: IntermediateBusinessPresentation;
  now?: number;
}
const closedDisclosures: ObservedBusinessDisclosures = { sales: false, margin: false, cost: false, toggle: () => {} };

/** The original sheet pipeline, in its original order. No readers, hooks or allocation engines. */
export function assembleIntermediatePlanningRows(input: IntermediateAssemblyInput): MonthlyGridRow[] {
  const { scope, data, state, error, finance, commercial, projectedReceipts, replenishment, coverageHorizon } = input;
  const now = input.now ?? Date.now(), snapshot = finance.snapshot, distribution = commercial.distribution;
  const receiptBase = connectIntermediateReceiptRows(
    intermediatePlanningRows(scope, data, state, error, finance, commercial), scope, projectedReceipts);
  const base = connectReplenishmentRows(receiptBase, scope, replenishment, { snapshot, commercial: distribution, now });
  const variation = connectIntermediateVariationRows(base, scope, snapshot, distribution, now);
  const gmroi = connectIntermediateCommercialGmroi(variation, snapshot, distribution, replenishment, scope, now);
  const coverage = connectIntermediateCoverageRows(gmroi, snapshot, distribution, replenishment, scope, coverageHorizon, now);
  // Keep the prospective disclosure boundary identical to the existing sheet.
  const businessSnapshot = snapshot ? { ...snapshot, commercialBusinesses: snapshot.commercialBusinesses.filter(r => r.month <= 9) } : null;
  const businessRows = input.business
    ? intermediateBusinessRows(coverage, scope, businessSnapshot, input.disclosures ?? closedDisclosures, input.business, distribution?.revision ?? null)
    : observedBusinessRows(coverage, scope, businessSnapshot, input.disclosures ?? closedDisclosures);
  return scope.year===2026&&scope.collection===GTC_ALL&&scope.gender!==GTC_ALL ? presentPlanningBusinessRows(businessRows) : businessRows;
}

export type IntermediateIndicatorPeriod = { kind: 'month'; year: number; month: number }
  | { kind: 'period'; year: number; period: PlanningPeriod };
export interface IntermediateIndicatorUniverse {
  basis: 'commercial' | 'comparable-sales' | 'financial' | 'fixed-financial';
  selectedIds: string[];
  /** Calculation membership for the requested period; it is not a certification of input completeness. */
  includedIds: string[];
  membersByMonth: Array<{ year: number; month: number; ids: string[] }>;
}
export interface IntermediateIndicator {
  id: string;
  value: number | null;
  unit: NonNullable<MonthlyValueCell['unit']>;
  period: IntermediateIndicatorPeriod;
  availability: MonthlyValueCell['availability'];
  provenance: string;
  warning: string | undefined;
  status: string | undefined;
  partial: boolean;
  provisional: boolean;
  universe: IntermediateIndicatorUniverse;
  pendingReason: { state: MonthlyValueCell['availability']; provenance: string; warning?: string } | null;
  /** Lossless original cell for formatting, tooltips and any additional presentation metadata. */
  cell: MonthlyValueCell;
}
export interface IntermediateScopePresentation {
  scope: GtcHistoryFilters;
  rows: MonthlyGridRow[];
  indicator: (id: string, period: IntermediateIndicatorPeriod) => IntermediateIndicator | null;
  inventoryNeeds: (period: IntermediateIndicatorPeriod) => IntermediateInventoryNeeds;
  salesComparison: (period: IntermediateIndicatorPeriod) => IntermediateSalesComparison;
}
export interface IntermediateAdapterInput extends Omit<IntermediateAssemblyInput, 'scope' | 'data' | 'now' | 'disclosures'> {
  /** Recovery-only parse reuse; every context, revision and lease check still runs. */
  cacheRevisionReads?:boolean;
  context: Pick<GtcHistoryFilters, 'brand' | 'className' | 'year'>;
  catalog: GtcCatalog;
  now?: () => number;
  /** Keep lossless child cells in the shared read contract, independent of visual disclosure state. */
  includeBusinessDetails?: boolean;
}

/** Typed presentation failures; never change financial values or source validation rules. */
export class IntermediatePlanningAdapterError extends Error {
  readonly kind: 'expired' | 'incompatible';
  constructor(kind: 'expired' | 'incompatible', message: string) {
    super(message);
    this.name = 'IntermediatePlanningAdapterError';
    this.kind = kind;
  }
}

/** A revision-bound presentation session over already computed, full-parent results. */
export function createIntermediatePlanningAdapter(input: IntermediateAdapterInput) {
  const cache = new Map<string, IntermediateScopePresentation>();
  const { context, catalog, finance, commercial, replenishment: d, coverageHorizon: h } = input;
  const s = finance.snapshot, c = commercial.distribution, receipts = input.projectedReceipts;
  const clock = input.now ?? Date.now;
  const comparisonReference = s?.commercialReference, comparisonReferenceRows = comparisonReference?.rows;
  const comparisonReferenceRevision = JSON.stringify([comparisonReference?.table, comparisonReference?.version, comparisonReference?.scope, comparisonReference?.auditedPeriods]);
  const initialRevisionValues=[s?.revision,s?.fetchedAt,c?.revision,d?.revision,h?.revision,receipts?.revision,catalog.sourceModifiedAt];
  let revisions=input.cacheRevisionReads?undefined:JSON.stringify(initialRevisionValues);
  const revisionIdentity=()=>revisions??=JSON.stringify(initialRevisionValues);
  const parsedRevisions=new Map<string,unknown[]>();
  const revision=(text:string):unknown[]=>{
    if(!input.cacheRevisionReads)return JSON.parse(text) as unknown[];
    let held=parsedRevisions.get(text);if(!held){held=JSON.parse(text) as unknown[];parsedRevisions.set(text,held);}return held;
  };
  const assertCurrent = (captureImmutable = false) => {
    if (context.year !== 2026 || catalog.source !== 'bigquery' || catalog.brand !== context.brand || !Number.isFinite(Date.parse(catalog.expiresAt)))
      throw new IntermediatePlanningAdapterError('incompatible', 'Catálogo o contexto incompatible para el adaptador GT.');
    if (Date.parse(catalog.expiresAt) <= clock() || s && Date.parse(s.expiresAt) <= clock())
      throw new IntermediatePlanningAdapterError('expired', 'La revisión disponible venció; se requieren fuentes actualizadas compatibles.');
    if (s) {
      try { (captureImmutable ? validateImmutableObservedPlanningSnapshot : validateObservedPlanningSnapshot)(s, context, clock()); }
      catch (error) { throw new IntermediatePlanningAdapterError('incompatible', error instanceof Error ? error.message : 'Reconstrucción incompatible.'); }
    }
    if (c && (!s || c.brand !== context.brand || c.className !== context.className || c.year !== context.year
      || revision(c.revision)[4] !== s.revision)) throw new IntermediatePlanningAdapterError('incompatible', 'La distribución comercial pertenece a otra revisión.');
    if (d && (!s || !c || d.brand !== context.brand || d.className !== context.className || d.year !== context.year
      || revision(d.revision)[3] !== s.revision || revision(d.revision)[5] !== c.revision))
      throw new IntermediatePlanningAdapterError('incompatible', 'La simulación financiera pertenece a otra revisión.');
    if (receipts && (!s || receipts.brand !== context.brand || receipts.className !== context.className || receipts.year !== context.year
      || revision(receipts.revision)[0] !== s.revision)) throw new IntermediatePlanningAdapterError('incompatible', 'Los ingresos presentados pertenecen a otra revisión.');
    if (h && (!s || !c || revision(h.revision)[1] !== s.revision || revision(h.revision)[2] !== c.revision))
      throw new IntermediatePlanningAdapterError('incompatible', 'El horizonte auxiliar pertenece a otra revisión.');
    if (input.cacheRevisionReads?[s?.revision,s?.fetchedAt,c?.revision,d?.revision,h?.revision,receipts?.revision,catalog.sourceModifiedAt].some((v,i)=>v!==initialRevisionValues[i])
      :revisionIdentity() !== JSON.stringify([s?.revision, s?.fetchedAt, c?.revision, d?.revision, h?.revision, receipts?.revision, catalog.sourceModifiedAt]))
      throw new IntermediatePlanningAdapterError('incompatible', 'Las revisiones cambiaron; reconstruye el adaptador con el contexto actualizado.');
  };
  const catalogRows = catalog.combinations.filter(r => r.brand === context.brand && r.className === context.className);
  const selectedIds = (scope: GtcHistoryFilters) => [...new Set(catalogRows.filter(r => gtcValue(r.gender) === scope.gender
    && (scope.type === GTC_ALL || gtcValue(r.type) === scope.type)).map(r => JSON.stringify([r.gender, r.type])))];
  const read = (scope: GtcHistoryFilters): IntermediateScopePresentation => {
    assertCurrent();
    if (scope.brand !== context.brand || scope.className !== context.className || scope.year !== context.year
      || scope.collection !== GTC_ALL || scope.gender === GTC_ALL || !selectedIds(scope).length)
      throw new IntermediatePlanningAdapterError('incompatible', 'Selección fuera del catálogo o del contexto del adaptador GT.');
    const key = JSON.stringify(scope), held = cache.get(key);
    if (held) return held;
    const data = s ? observedPlanningHistory(s, scope) : null;
    const rows = hybridReceiptRows(s,assembleIntermediatePlanningRows({ ...input, scope, data, now: clock(),
      ...(input.includeBusinessDetails?{disclosures:{sales:true,margin:true,cost:true,toggle:()=>{}}}: {}) }),scope);
    // Metadata is lazy: the sheet pipeline above remains the only source of cell values.
    let detail: ReturnType<typeof describe> | undefined;
    const partialDaysCache=new Map<number,ReturnType<typeof partialPlanningFinancialDays>>();
    let targets: ReturnType<typeof intermediateInventoryTargets> | undefined;
    const needsCache = new Map<string, IntermediateInventoryNeeds>();
    const comparisonsCache = new Map<string, IntermediateSalesComparison>();
    function describe() {
      return {
        variation: intermediateSalesVariation(rows, scope, s, c, clock()),
        gmroi: intermediateCommercialGmroi(s, c, d, scope, clock()),
        coverage: intermediateCoverageDays(s, c, d, scope, h, clock()),
        partialDays: d && (d.independentInventory||scope.type === GTC_ALL && scope.gender === gtcValue('MUJER'))
          ? partialPlanningFinancialDays(scope, d, { snapshot: s, commercial: c, now: clock() }) : null,
      };
    }
    const universe = (id: string, months: number[], end: number): IntermediateIndicatorUniverse => {
      detail ??= describe();
      let partialDays=detail.partialDays;
      if(id==='financial-days'&&hybridIndicatorSnapshot(s)&&d&&(d.independentInventory||end>9&&scope.type===GTC_ALL&&scope.gender===gtcValue('MUJER'))){
        if(!partialDaysCache.has(end))partialDaysCache.set(end,partialPlanningFinancialDays(scope,d,{snapshot:s,commercial:c,now:clock()},end));
        partialDays=partialDaysCache.get(end)!;
      }
      let basis: IntermediateIndicatorUniverse['basis'] = 'financial';
      const selected = selectedIds(scope);
      const membersByMonth = months.map(month => {
        let ids: string[] = [];
        if (id === 'variation') {
          basis = 'comparable-sales';
          ids = (detail!.variation?.months.find(p => p.month === month)?.comparableTypes ?? [])
            .map(type => JSON.stringify([JSON.parse(scope.gender), type]));
        } else if (id === 'gmroi' || id === 'coverage-days' || id === 'financial-days' && (d?.independentInventory||end > 9) && (partialDays?.ready||hybridIndicatorSnapshot(s)&&partialDays)) {
          basis = 'fixed-financial';
          ids = id === 'gmroi' ? detail!.gmroi?.memberships?.[end-1].groupIds??detail!.gmroi?.groupIds??[] : id === 'coverage-days'
            ? detail!.coverage?.memberships?.[end-1].groupIds??detail!.coverage?.ids??[] : partialDays?.groupIds??[];
        } else if (['sales', 'margin', 'cost'].includes(id)) {
          basis = 'commercial';
          if (month > 9 && c) {
            ids = (selectedIntermediateCommercial(c, scope, month)?.selected ?? [])
              .filter(g => g.sales !== null && g.cost !== null).map(g => g.id);
          } else if (s) {
            ids = selected.filter(groupId => {
              const [, type] = JSON.parse(groupId) as [string, string | null];
              const point = observedPlanningHistory(s, { ...scope, type: gtcValue(type) }).rows[month - 1];
              return point?.present && (id === 'margin' ? point.sales !== null && point.cost !== null : point[id as 'sales' | 'cost'] !== null);
            });
          }
        } else if (d?.independentInventory&&d.months.some(m=>m.month===month)||month > 9 && d) {
          ids = (selectedReplenishment(d, scope, month)?.cohort ?? []).map(g => g.id);
        } else if (s) {
          ids = s.study.reconstruction.rows.filter(r => r.month === month && selected.includes(r.groupId)).map(r => r.groupId);
        }
        return { year: scope.year + Math.floor((month - 1) / 12), month: (month - 1) % 12 + 1, ids: [...new Set(ids)] };
      });
      return { basis, selectedIds: selected, includedIds: [...new Set(membersByMonth.flatMap(m => m.ids))], membersByMonth };
    };
    const result: IntermediateScopePresentation = { scope: { ...scope }, rows, salesComparison(period) {
      assertCurrent();
      const reference = s?.commercialReference;
      if (reference !== comparisonReference || reference?.rows !== comparisonReferenceRows
        || comparisonReferenceRevision !== JSON.stringify([reference?.table, reference?.version, reference?.scope, reference?.auditedPeriods])
        || reference && (reference.table !== s!.sources.commercial.table || reference.version !== s!.sources.commercial.version || reference.scope !== 'all-collections-all-gt'))
        throw new IntermediatePlanningAdapterError('incompatible', 'La referencia comercial cambió o pertenece a otra revisión; reconstruye el adaptador.');
      const key = JSON.stringify(period), held = comparisonsCache.get(key);
      if (held) return held;
      // Existing indicator access validates the period and reuses the lazy comparison and universes.
      const visible = result.indicator('sales', period), percentage = result.indicator('variation', period);
      detail ??= describe();
      const value = presentIntermediateSalesComparison({ scope, period, visible, percentage, comparison: detail.variation,
        referenceSource: s?.commercialReference ? { table: s.commercialReference.table, revision: s.commercialReference.version } : null,
        revision: revisionIdentity() });
      comparisonsCache.set(key, value);
      return value;
    }, inventoryNeeds(period) {
      assertCurrent();
      if (period.year !== scope.year || period.kind === 'month' && (!Number.isInteger(period.month) || period.month < 1 || period.month > 12)
        || period.kind === 'period' && ![1, 2, 'year'].includes(period.period))
        throw new IntermediatePlanningAdapterError('incompatible', 'Período incompatible con la evaluación de inventario.');
      const key = JSON.stringify(period), held = needsCache.get(key);
      if (held) return held;
      targets ??= intermediateInventoryTargets(s, c, d, scope, undefined, clock());
      const needs = presentIntermediateInventoryNeeds(targets, d, scope, period, selectedIds(scope));
      needsCache.set(key, needs);
      return needs;
    }, indicator(id, period) {
      assertCurrent();
      if (period.kind === 'period' && ![1, 2, 'year'].includes(period.period)) throw new IntermediatePlanningAdapterError('incompatible', 'Período de agregación inválido.');
      if (period.year !== scope.year || period.kind === 'month' && (!Number.isInteger(period.month) || period.month < 1 || period.month > 12))
        throw new IntermediatePlanningAdapterError('incompatible', 'Período incompatible con el contexto del adaptador.');
      const row = rows.find(r => r.id === id);
      if (!row) return null;
      let cell: MonthlyValueCell;
      if (period.kind === 'month') {
        const point = row.cells[period.month - 1];
        if (!point || point.kind !== 'value') return null;
        cell = point;
      } else if (row.periodCells?.[period.period]) cell = row.periodCells[period.period]!;
      else {
        const total = period.period === 'year' ? calculateAnnual(row.semester) : calculateSemester(row.semester, period.period);
        cell = { kind: 'value', value: total.value, provenance: total.description,
          availability: total.status === 'available' ? 'calculated' : total.status === 'partial' ? 'partial' : total.status === 'not-calculable' ? 'not-calculable' : 'not-connected' };
      }
      const end = period.kind === 'month' ? period.month : period.period === 1 ? 6 : 12;
      const accumulated = ['gmroi', 'financial-days'].includes(id);
      const start = accumulated ? 1 : period.kind === 'month' ? end : period.period === 2 ? 7 : 1;
      const closing = ['opening', 'closing', 'coverage-days'].includes(id);
      const months = id === 'coverage-days' ? Array.from({ length: 13 }, (_, i) => end + i) : closing ? [id === 'opening' ? start : end] : Array.from({ length: end - start + 1 }, (_, i) => start + i);
      const members = universe(id, months, end);
      const value = cell.value ?? null;
      return { id, value, period, unit: cell.unit ?? (id === 'variation' ? 'percent' : id === 'margin' ? 'margin' : id === 'gmroi' ? 'ratio' : id.endsWith('-days') ? 'days' : 'money'),
        availability: cell.availability, provenance: cell.provenance, warning: cell.warning, status: cell.status,
        partial: cell.availability === 'partial', provisional: cell.availability === 'provisional'
          || ['gmroi', 'coverage-days', 'financial-days', 'opening', 'closing', 'receipts', 'adjustments'].includes(id)
          || months.some(m => m > 9), universe: members,
        pendingReason: value === null ? { state: cell.availability, provenance: cell.provenance, warning: cell.warning } : null, cell };
    } };
    cache.set(key, result);
    return result;
  };
  return { get revisions(){return revisionIdentity();}, read,
    // Explicit session boundary only. Ordinary adapters preserve their mutable-source checks.
    captureImmutableOriginal: () => assertCurrent(true),
    types(gender: string) {
    assertCurrent();
    return hierarchyOptions(catalogRows, 'type', { collection: GTC_ALL, gender, type: GTC_ALL })
      .map(type => read({ ...context, collection: GTC_ALL, gender, type }));
  } };
}
