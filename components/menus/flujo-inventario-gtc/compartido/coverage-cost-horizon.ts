import { selectIntermediateCommercialReference } from './intermediate-commercial-distribution';
import { recoverCommercialWeights } from './intermediate-commercial-coverage';
import { allocationWarnings } from './gtc-allocation-model';
import { inventoryApportion, inventoryMoney, inventoryUnits, quantizeInventorySource } from './inventory-distribution-money';
import { validateObservedPlanningSnapshot } from './observed-inventory-planning';
import type { InventoryBudget } from '../../../../lib/menus/flujo-inventario/compartido/inventory-budget';
import type { JointCommercialDistribution } from './intermediate-commercial-distribution';
import type { ObservedPlanningSnapshot } from './observed-inventory-planning';

export type CoverageBudget = InventoryBudget & { cacheVersion?: string | null };
interface Scope { brand: string; className: string; year: number }
export const COVERAGE_REFERENCE_POLICY = 'paired-reference-then-cost-only-most-groups-recent-tie-v1';
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const count = (v: unknown): v is number => finite(v) && Number.isSafeInteger(v) && v >= 0;
const near = (a: number, b: number) => Math.abs(a - b) <= Math.max(1, Math.abs(a), Math.abs(b)) * Number.EPSILON * 32;
const date = (v: unknown) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v));
export const toolboxRevision = (v: string | null | undefined): string | null => {
  try { const key = JSON.parse(v ?? '').toolbox; return typeof key === 'string' && key ? key : null; } catch { return null; }
};
/** Reuses the published budget contract; never chooses NY_ESTIMADO or invents missing months. */
export function coverageBudgetMonths(scope: Scope, commercialVersion: string | null | undefined, b: CoverageBudget | null) {
  const revision = toolboxRevision(commercialVersion);
  const compatible = scope.year === 2026 && !!b && b.source === 'bigquery' && b.brand === scope.brand && b.className === scope.className
    && b.year === scope.year + 1 && b.scenario === (scope.year + 1) + '_E' && b.origin === 'VENTAS_PRESUPUESTO'
    && !!revision && toolboxRevision(b.cacheVersion) === revision && date(b.executionDate) && Number.isFinite(Date.parse(b.snapshotTime ?? ''));
  const reason = compatible ? '' : 'Presupuesto auxiliar incompatible o pendiente: se requiere 2027_E / VENTAS_PRESUPUESTO de la misma revisión Toolbox.';
  const provenance = 'Costos auxiliares de TB_CONSOLIDADA_TOOLBOX_CL · 2027_E / VENTAS_PRESUPUESTO. Ejecución '
    + (b?.executionDate ?? 'pendiente') + '; instantánea ' + (b?.snapshotTime ?? 'pendiente') + '; revisión ' + (revision ?? 'pendiente') + '. No es una planificación financiera de 2027.';
  return { revision, reason, provenance, months: Array.from({ length: 12 }, (_, i) => {
    const month = i + 1, points = b?.rows.filter(r => r.year === 2027 && r.month === month) ?? [], p = points[0];
    const valid = compatible && points.length === 1 && p && ['available', 'zero'].includes(p.status) && count(p.records) && p.records > 0
      && p.nullCostRecords === 0 && p.positiveCostRecords === 0 && finite(p.costSigned) && p.costSigned <= 0
      && finite(p.costCandidate) && p.costCandidate >= 0 && near(p.costCandidate, -p.costSigned);
    return { year: 2027, month, cost: valid ? p.costCandidate : null,
      reason: valid ? '' : reason || month + '/2027: costo ausente, duplicado, nulo o con signos incompatibles.' };
  }) };
}
interface Weight { id: string; cost: bigint }
export interface CoverageCostFrame {
  year: number; month: number; cost: string | null; originalCost: number | null; assigned: string | null; residual: string | null;
  referenceYear: number | null; method: 'commercial-reference' | 'cost-only-reference' | 'pending';
  allocations: Array<{ id: string; cost: string | null }>; excluded: string[]; provenance: string; reason: string;
}
const units = (n: number) => inventoryUnits(quantizeInventorySource(n, 9).value, 9);
/** Cost-only fallback: validate the entire source frame; never remove returns or replace a bad row with zero. */
export function costOnlyCoverageReference(s: ObservedPlanningSnapshot, month: number) {
  const ref = s.commercialReference, universe = new Set(s.study.input.composition.groups.map(g => g.id));
  if (!ref || ref.scope !== 'all-collections-all-gt' || ref.table !== s.sources.commercial.table || ref.version !== s.sources.commercial.version) return null;
  const candidates = [s.year - 2, s.year - 1].flatMap(year => {
    if (allocationWarnings(year, month).length || !ref.auditedPeriods.some(p => p.year === year && p.month === month && p.state === 'passed')) return [];
    const rows = ref.rows.filter(r => r.year === year && r.month === month);
    if (!rows.length || new Set(rows.map(r => JSON.stringify([r.collection, r.gender, r.type]))).size !== rows.length
      || rows.some(r => !r.gender || !r.type || !count(r.records) || r.records === 0 || r.invalidCost !== 0 || !finite(r.cost))) return [];
    const groups = new Map<string, Weight>();
    let signedOriginalTotal = 0n;
    for (const r of rows) {
      const id = JSON.stringify([r.gender, r.type]); if (!universe.has(id)) return [];
      const signedCost = units(r.cost!);
      signedOriginalTotal += signedCost;
      const prior = groups.get(id); groups.set(id, { id, cost: (prior?.cost ?? 0n) + signedCost });
    }
    const weights = [...groups.values()].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    // Returns stay signed in their original Collection; nonnegativity applies to the final GT net.
    if (weights.some(g => g.cost < 0n)) return [];
    const total = weights.reduce((n, r) => n + r.cost, 0n);
    if (total !== signedOriginalTotal) return [];
    const audits = s.study.coverage.audit.periods.filter(p => p.year === year && p.month === month), audit = audits[0];
    if (total <= 0n || audits.length !== 1 || !audit || audit.state !== 'passed' || audit.primaryRecords !== audit.businessRecords
      || audit.primaryRecords !== rows.reduce((n, r) => n + r.records, 0) || audit.primaryCost === null || audit.quantizationEnvelope === null
      || !finite(Number(audit.quantizationEnvelope)) || Number(audit.quantizationEnvelope) < 0
      || Math.abs(Number(inventoryMoney(total, 9)) - Number(audit.primaryCost)) > Number(audit.quantizationEnvelope)) return [];
    return [{ year, weights }];
  });
  // Broader valid coverage wins; the latest year breaks ties. No brand, month or monetary constants.
  return candidates.sort((a, b) => b.weights.length - a.weights.length || b.year - a.year)[0] ?? null;
}
/** Joint cost horizon only. Does not generate sales, receipts, stocks, OTB or new financial trajectories. */
export function auxiliaryCoverageCosts(s: ObservedPlanningSnapshot, c: JointCommercialDistribution, b: CoverageBudget | null, now = Date.now()) {
  validateObservedPlanningSnapshot(s, s, now);
  const cr = JSON.parse(c.revision) as unknown[];
  if (c.brand !== s.brand || c.className !== s.className || c.year !== s.year || cr[1] !== s.brand || cr[2] !== s.className
    || cr[3] !== s.year || cr[4] !== s.revision || typeof cr[5] !== 'string') throw Error('Horizonte comercial ajeno al contexto o revisión histórica.');
  const budget = coverageBudgetMonths(s, cr[5], b), universe = s.study.input.composition.groups.map(g => g.id);
  const frames: CoverageCostFrame[] = budget.months.map(p => {
    const blank: CoverageCostFrame = { year: p.year, month: p.month, cost: null, originalCost: p.cost, assigned: null, residual: null,
      referenceYear: null, method: 'pending', allocations: universe.map(id => ({ id, cost: null })), excluded: [...universe], provenance: budget.provenance, reason: p.reason };
    if (p.cost === null) return blank;
    const converted = quantizeInventorySource(p.cost, 9), amount = inventoryUnits(converted.value, 9);
    const standard = selectIntermediateCommercialReference(s, p.month);
    const fallback = standard.rows ? null : costOnlyCoverageReference(s, p.month);
    let weights: Weight[] | undefined, referenceYear: number | null = null;
    if (standard.rows) {
      weights = recoverCommercialWeights(s, p.month, standard.rows, standard.year,
        [{ year: s.year - 2, rows: standard.b.rows }, { year: s.year - 1, rows: standard.a.rows }]).weights;
      referenceYear = standard.year;
    } else if (fallback) { weights = fallback.weights; referenceYear = fallback.year; }
    if (!weights?.length || new Set(weights.map(g => g.id)).size !== weights.length
      || weights.some(g => !universe.includes(g.id) || g.cost < 0n)) return { ...blank, cost: converted.value, residual: converted.value,
      reason: standard.reason + ' Sin ponderación de costo conjunta suficiente.' };
    const values = inventoryApportion(amount, weights);
    const assigned = values.reduce((n, v) => n + v, 0n);
    if (assigned !== amount) throw Error('El horizonte auxiliar no conserva el costo general.');
    const allocations = universe.map(id => { const i = weights.findIndex(g => g.id === id); return { id, cost: i < 0 ? null : inventoryMoney(values[i], 9) }; });
    const excluded = allocations.filter(r => r.cost === null).map(r => r.id);
    return { ...blank, cost: converted.value, assigned: inventoryMoney(assigned, 9), residual: inventoryMoney(amount - assigned, 9),
      referenceYear, method: fallback ? 'cost-only-reference' : 'commercial-reference', allocations, excluded, reason: '',
      provenance: budget.provenance + ' Distribución auxiliar ESTIMADA Y CONDICIONAL de costo; referencia ' + p.month + '/' + referenceYear
        + (fallback ? '. Selección por mayor número de grupos de costo válidos; empate: año más reciente. Las ventas negativas se conservan y no alimentan este cálculo.'
          : '. Ponderaciones comerciales históricas y recuperaciones vigentes; solo se utiliza su componente de costo, sin generar ventas futuras.')
        + ' Grupos con referencia ' + weights.length + '/' + universe.length + '; ausentes: ' + excluded.join(', ')
        + '. Normalización sobre el conjunto elegible; no acredita demanda cero en los demás. Quantum 0,000000001 MM CLP; diferencia de conversión '
        + converted.difference + ' MM CLP. No modifica costos comerciales, ingresos ni la cobertura objetivo de reposición.' };
  });
  return { frames, revision: JSON.stringify([COVERAGE_REFERENCE_POLICY, s.revision, c.revision, b?.cacheVersion, b?.executionDate, b?.snapshotTime, frames]),
    provenance: budget.provenance, reason: budget.reason };
}
