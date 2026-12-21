import { GTC_ALL, gtcLabel } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import { evaluateFutureInventory, FUTURE_INVENTORY_POLICY } from './future-inventory-target';
import { inventoryMoney, inventoryUnits } from './inventory-distribution-money';
import { INTERMEDIATE_COMMERCIAL_METHOD, compatibleEstimatedAggregateActual } from './intermediate-commercial-distribution';
import { REPLENISHMENT_METHOD, COVERAGE_REPLENISHMENT_POLICY } from './intermediate-replenishment';
import { validateObservedPlanningSnapshot } from './observed-inventory-planning';
import type { FutureInventoryAssessment, FutureInventoryCost } from './future-inventory-target';
import type { JointCommercialDistribution } from './intermediate-commercial-distribution';
import type { JointReplenishment } from './intermediate-replenishment';
import type { ObservedPlanningSnapshot } from './observed-inventory-planning';
import type { GtcHistoryFilters } from './gtc-history-model';

export interface IntermediateInventoryTargets {
  label: string; targetDays: number; total: number; eligible: number; partial: boolean; revision: string;
  state: 'provisional' | 'pending'; reason: string; excluded: string[]; provenance: string[];
  rows: FutureInventoryAssessment[];
}
const q = (v: string | number | null) => inventoryUnits(v, 9);
const months = [10, 11, 12] as const;
/** An observational, fixed-cohort adapter. Never invokes or changes the financial model. */
export function intermediateInventoryTargets(s: ObservedPlanningSnapshot | null, c: JointCommercialDistribution | null,
  d: JointReplenishment | null, scope: GtcHistoryFilters, targetDays: number = FUTURE_INVENTORY_POLICY.referenceDays, now = Date.now()): IntermediateInventoryTargets | null {
  if (scope.year !== 2026 || scope.collection !== GTC_ALL || scope.gender === GTC_ALL) return null;
  const result: IntermediateInventoryTargets = { label: [scope.gender, scope.type].filter(v => v !== GTC_ALL).map(gtcLabel).join(' / '), targetDays, total: 0,
    eligible: 0, partial: false, revision: d?.revision ?? '', state: 'pending', reason: '', excluded: [], provenance: [], rows: [] };
  try {
    if (!s || !c || !d) throw Error('Falta una simulación conjunta con fuentes compatibles.');
    validateObservedPlanningSnapshot(s, scope, now);
    const last=d.independentInventory?d.lastObservedMonth??0:9,months=d.independentInventory?d.months.map(m=>m.month):[10,11,12];
    const coveragePolicy = d.allocationPolicy === 'future-coverage';
    const expectedDays = coveragePolicy ? FUTURE_INVENTORY_POLICY.referenceDays : 0;
    const cr = JSON.parse(c.revision) as unknown[], dr = JSON.parse(d.revision) as unknown[];
    if (c.brand !== scope.brand || c.className !== scope.className || c.year !== 2026 || d.brand !== scope.brand || d.className !== scope.className || d.year !== 2026
      || cr[0] !== INTERMEDIATE_COMMERCIAL_METHOD || cr[1] !== s.brand || cr[2] !== s.className || cr[3] !== 2026 || cr[4] !== s.revision
      || dr[0] !== REPLENISHMENT_METHOD || dr[1] !== s.brand || dr[2] !== s.className || dr[3] !== s.revision || dr[4] !== s.fetchedAt || dr[5] !== c.revision
      || dr[7] !== 'base-september' || dr[8] !== expectedDays || d.scenario !== 'base-september' || d.coverageDays !== expectedDays || d.lastObservedMonth !== last
      || coveragePolicy && dr[9] !== COVERAGE_REPLENISHMENT_POLICY || !coveragePolicy && dr.length !== 9
      || c.projection?.cutoffMonth !== 9 || !c.projection.policy) throw Error('Corte, escenario o revisiones de inventario y costos incompatibles.');
    const groups = s.study.input.composition.groups;
    if (!['feasible', 'unreconciled'].includes(s.study.reconstruction.status) || groups.some(g => g.id !== JSON.stringify([g.gender, g.type]))) throw Error('Reconstrucción o identidad de grupos incompatible.');
    const selected = groups.filter(g => JSON.stringify(g.gender) === scope.gender && (scope.type === GTC_ALL || JSON.stringify(g.type) === scope.type));
    result.total = selected.length;
    if (!selected.length) throw Error('El grupo no pertenece al universo financiero compatible.');
    if (d.months.length !== months.length || new Set(d.months.map(m => m.month)).size !== months.length || new Set(c.months.map(m => m.month)).size !== c.months.length)
      throw Error('Meses ausentes o duplicados en la simulación.');
    for (const month of months) {
      const cm = c.months.find(m => m.month === month), dm = d.months.find(m => m.month === month);
      if (!cm || !dm || !d.independentInventory&&cm.mode !== 'estimated' || cm.origin === 'REAL' && !compatibleEstimatedAggregateActual(c, cm) || !['available', 'partial'].includes(cm.status)
        || cm.allocations.length !== groups.length || new Set(cm.allocations.map(g => g.id)).size !== groups.length
        || cm.allocations.some(g => g.id !== JSON.stringify([g.gender, g.type]) || !groups.some(x => x.id === g.id))
        || dm.rows.length !== groups.length || new Set(dm.rows.map(g => g.id)).size !== groups.length
        || dm.rows.some(g => g.id !== JSON.stringify([g.gender, g.type]) || !groups.some(x => x.id === g.id))) throw Error('Cobertura o identidad mensual incompatible.');
    }
    const eligible = selected.filter(g => {
      try {
        const historical = s.study.reconstruction.rows.find(r => r.month === last && r.groupId === g.id);
        if (!historical || q(historical.closing) < 0n) throw Error('septiembre: cierre no disponible');
        let previous = q(historical.closing);
        for (const month of months) {
          const cm = c.months.find(m => m.month === month)!, a = cm.allocations.find(a => a.id === g.id)!, r = d.months.find(m => m.month === month)!.rows.find(r => r.id === g.id)!;
          if (a.sales === null || a.cost === null) throw Error(month + '/2026: falta venta o costo compatible');
          if (q(a.sales) < 0n || q(a.cost) < 0n || q(a.cost) === 0n && !(a.costEvidence?.kind === 'certified-zero' && a.costEvidence.revision === c.revision && a.costEvidence.reference)) throw Error(month + '/2026: costo no positivo sin certificación explícita de cero');
          if (r.state !== 'provisional' || r.opening === null || r.closing === null || r.receipts === null || r.cost === null
            || q(r.cost) !== q(a.cost) || q(r.opening) !== previous || q(r.receipts) < 0n || q(r.closing) < 0n
            || q(r.opening) + q(r.receipts) + q(r.adjustments) - q(r.cost) !== q(r.closing)) throw Error(month + '/2026: trayectoria financiera incompleta o inviable');
          previous = q(r.closing);
        }
        return true;
      } catch (error) {
        result.excluded.push([g.gender, g.type].join('/') + ': ' + (error instanceof Error ? error.message : 'dato no verificable')); return false;
      }
    });
    result.eligible = eligible.length; result.partial = eligible.length !== selected.length;
    result.state = eligible.length ? 'provisional' : 'pending';
    result.reason = eligible.length ? (result.partial ? 'SUBTOTAL PARCIAL ' + eligible.length + '/' + selected.length + ' Tipos. ' : 'Selección compatible. ')
      + 'Stock y costos futuros del mismo conjunto fijo; estimación provisional, no inventario físico observado.' : result.excluded.join(' · ');
    result.provenance = ['Revisión histórica: ' + s.revision, 'Corte histórico '+last+'/2026; horizonte máximo diciembre 2026.', ...months.map(month => {
      const m = c.months.find(m => m.month === month)!;
      return month + '/2026: ' + m.provenance + ' ' + eligible.map(g => [m.allocations.find(a => a.id === g.id)?.evidence?.confidence === 'low' ? 'Confianza baja.' : '', m.allocations.find(a => a.id === g.id)?.evidence?.description ?? ''].join(' ')).filter(Boolean).join(' ');
    })];
    const sum = (values: (string | number | null)[]) => inventoryMoney(values.reduce<bigint>((n, v) => n + q(v), 0n), 9);
    const aggregateId = JSON.stringify(eligible.map(g => g.id).sort());
    const costs: FutureInventoryCost[] = months.map(month => ({ groupId: aggregateId, year: 2026, month,
      value: eligible.length ? sum(eligible.map(g => c.months.find(m => m.month === month)!.allocations.find(a => a.id === g.id)!.cost)) : null,
      evidence: eligible.length ? eligible.every(g => q(c.months.find(m => m.month === month)!.allocations.find(a => a.id === g.id)!.cost) === 0n) ? 'certified-zero' : 'projected' : 'unknown',
      zeroCertificate: eligible.length && eligible.every(g => q(c.months.find(m => m.month === month)!.allocations.find(a => a.id === g.id)!.cost) === 0n) ? eligible.map(g => c.months.find(m => m.month === month)!.allocations.find(a => a.id === g.id)!.costEvidence!.reference).join(' · ') : undefined,
      revision: c.revision, provenance: result.provenance[months.indexOf(month)+2] }));
    result.rows = [last, ...months].map(month => {
      const stock = eligible.length ? sum(eligible.map(g => month === last ? s.study.reconstruction.rows.find(r => r.month === 9 && r.groupId === g.id)!.closing
        : d.months.find(m => m.month === month)!.rows.find(r => r.id === g.id)!.closing)) : selected.length === 1 && month === 9
        ? s.study.reconstruction.rows.find(r => r.month === 9 && r.groupId === selected[0].id)?.closing ?? null : null;
      const row = evaluateFutureInventory({ groupId: aggregateId, close: { year: 2026, month }, stock,
        stockState: eligible.length ? 'compatible' : 'unknown', stockProvenance: result.reason, costs, costRevision: c.revision,
        horizonEnd: { year: 2026, month: 12 }, targetDays, compatible: true });
      if (!eligible.length) { row.coverage.reason = result.reason; row.target.reason = result.reason; }
      return row;
    });
  } catch (error) { result.state = 'pending'; result.eligible = 0; result.rows = []; result.reason = error instanceof Error ? error.message : 'Fuentes incompatibles.'; }
  return result;
}
