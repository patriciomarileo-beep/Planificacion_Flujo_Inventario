import { GTC_ALL } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import { inventoryMoney, inventoryUnits, quantizeInventorySource } from './inventory-distribution-money';
import { validateObservedPlanningSnapshot } from './observed-inventory-planning';
import type { GtcHistoryFilters } from './gtc-history-model';
import type { ObservedPlanningSnapshot } from './observed-inventory-planning';
import type { SegmentCommercial } from './segment-reconstruction-2026';

export const PROVISIONAL_COMMERCIAL_ZERO_LABEL = 'Sin movimientos registrados en el corte; venta y costo cero provisionales';
export interface AuditedCommercialZero {
  year: number; month: number; groupId: string; gender: string; type: string;
  sales: 0; cost: 0; margin: 0; periodLoadConfirmed: false;
  kind: 'source-audited-zero'; sourceTable: string; sourceRevision: string; snapshotTime: string;
  jobs: readonly [string, string]; reference: string; provenance: string;
}
const count = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0;
const label = (v: unknown): v is string => typeof v === 'string' && !!v.trim() && v === v.trim();
const key = (r: SegmentCommercial) => JSON.stringify([r.collection, r.gender, r.type]);
/** Evidence only. Never generates observed rows, changes source data or certifies operational completeness. */
export function auditedCommercialAbsence(s: ObservedPlanningSnapshot, scope: GtcHistoryFilters,
  groupId: string, month: number, now = Date.now()): AuditedCommercialZero | null {
  try {
    validateObservedPlanningSnapshot(s, scope, now);
    if (!Number.isInteger(month) || month < 1 || month > 12 || scope.collection !== GTC_ALL) return null;
    const groups = s.study.input.composition.groups.filter(g => g.id === groupId), g = groups[0];
    if (groups.length !== 1 || !g || !label(g.gender) || !label(g.type) || g.id !== JSON.stringify([g.gender, g.type])
      || (scope.gender !== GTC_ALL && scope.gender !== JSON.stringify(g.gender))
      || (scope.type !== GTC_ALL && scope.type !== JSON.stringify(g.type))) return null;
    const a = s.sources.commercial, b = s.sources.commercialBusiness, coverage = s.study.coverage;
    if (!label(a.jobId) || !label(b.jobId) || a.jobId === b.jobId || a.table !== b.table || a.version !== b.version
      || Date.parse(a.version) > Date.parse(s.fetchedAt) || coverage.mode !== 'audited-source-snapshot-provisional'
      || coverage.sourceTable !== a.table || coverage.sourceRevision !== a.version || coverage.snapshotTime !== s.fetchedAt
      || coverage.audit.basis !== 'source-snapshot-only' || !coverage.audit.reference.trim()) return null;
    const periods = s.study.input.months.filter(p => p.month === month);
    const costs = periods.length === 1 ? periods[0].costs.filter(p => p.groupId === groupId) : [];
    const cells = coverage.cells.filter(p => p.month === month && p.groupId === groupId), cell = cells[0];
    const audits = coverage.audit.periods.filter(p => p.year === s.year && p.month === month), audit = audits[0];
    if (costs.length !== 1 || costs[0].evidence !== 'source-zero-provisional' || inventoryUnits(costs[0].value, 9) !== 0n
      || cells.length !== 1 || !cell || cell.gender !== g.gender || cell.type !== g.type || cell.records !== 0
      || cell.kind !== 'source-audited-zero' || cell.periodLoadConfirmed !== false || !cell.reference.trim()
      || inventoryUnits(cell.value, 9) !== 0n || cell.sourceRecordedValue !== '0'
      || audits.length !== 1 || !audit || audit.state !== 'passed' || audit.reasons.length !== 0) return null;
    const primary = s.commercial.filter(r => r.year === s.year && r.month === month);
    const business = s.commercialBusinesses.filter(r => r.year === s.year && r.month === month);
    if (!primary.length || !business.length || [...primary, ...business].some(r => !label(r.collection) || !label(r.gender) || !label(r.type)
      || !count(r.records) || r.invalidSales !== 0 || r.invalidCost !== 0
      || typeof r.sales !== 'number' || !Number.isFinite(r.sales) || typeof r.cost !== 'number' || !Number.isFinite(r.cost))
      || business.some(r => !label(r.business))
      || [...primary, ...business].some(r => JSON.stringify([r.gender, r.type]) === groupId)) return null;
    if (new Set(primary.map(key)).size !== primary.length
      || new Set(business.map(r => JSON.stringify([r.collection, r.gender, r.type, r.business]))).size !== business.length) return null;
    const sum = (rows: readonly SegmentCommercial[], field: 'sales' | 'cost') => rows.reduce((total, r) => {
      const q = quantizeInventorySource(r[field]!, 9);
      return { amount: total.amount + inventoryUnits(q.value, 9), envelope: total.envelope + (q.difference === '0' ? 0n : 1n) };
    }, { amount: 0n, envelope: 0n });
    const agrees = (x: ReturnType<typeof sum>, y: ReturnType<typeof sum>) => {
      const delta = x.amount - y.amount, envelope = x.envelope + y.envelope;
      return delta >= -envelope && delta <= envelope;
    };
    const recordCount = (rows: readonly SegmentCommercial[]) => rows.reduce((n, r) => n + r.records, 0);
    const records = recordCount(primary), controls = recordCount(business);
    if (!count(records) || records !== controls || audit.primaryRecords !== records || audit.businessRecords !== controls) return null;
    const costsA = sum(primary, 'cost'), costsB = sum(business, 'cost');
    if (inventoryUnits(audit.primaryCost, 9) !== costsA.amount || inventoryUnits(audit.businessCost, 9) !== costsB.amount
      || inventoryUnits(audit.difference, 9) !== costsA.amount - costsB.amount
      || inventoryUnits(audit.quantizationEnvelope, 9) !== costsA.envelope + costsB.envelope) return null;
    // Reconcile both signed monetary components at every original Collection/GT key, not just the parent sum.
    const children = new Map<string, SegmentCommercial[]>();
    for (const r of business) { const id = key(r); children.set(id, [...(children.get(id) ?? []), r]); }
    if (children.size !== primary.length) return null;
    for (const r of primary) {
      const own = children.get(key(r));
      if (!own?.length || r.records !== recordCount(own) || !agrees(sum([r], 'sales'), sum(own, 'sales'))
        || !agrees(sum([r], 'cost'), sum(own, 'cost'))) return null;
    }
    if (!agrees(sum(primary, 'sales'), sum(business, 'sales')) || !agrees(costsA, costsB)) return null;
    return { year: s.year, month, groupId, gender: g.gender, type: g.type, sales: 0, cost: 0, margin: 0,
      kind: 'source-audited-zero', periodLoadConfirmed: false, sourceTable: a.table, sourceRevision: a.version,
      snapshotTime: s.fetchedAt, jobs: [a.jobId, b.jobId], reference: cell.reference,
      provenance: PROVISIONAL_COMMERCIAL_ZERO_LABEL + '. ' + g.gender + '/' + g.type + ' · ' + month + '/' + s.year
        + '. Solo GMROI comercial; no es venta cero certificada ni confirma cierre operacional (periodLoadConfirmed=false). '
        + 'Dos agregaciones de la misma fuente, sin filas GT en ninguna Colección/Negocio; registros, ventas y costos firmados conciliados. '
        + 'Revisión ' + a.version + '; captura ' + s.fetchedAt + '; jobs ' + a.jobId + ' / ' + b.jobId
        + '; controles a 0,000000001 MM$: venta ' + inventoryMoney(sum(primary, 'sales').amount, 9)
        + ', costo ' + inventoryMoney(costsA.amount, 9) + '. ' + cell.reference };
  } catch { return null; }
}
