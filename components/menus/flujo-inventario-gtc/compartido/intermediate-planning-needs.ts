import { GTC_ALL } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import { inventoryMoney, inventoryUnits } from './inventory-distribution-money';
import type { InventoryRational, FutureInventoryAssessment } from './future-inventory-target';
import type { IntermediateInventoryTargets } from './intermediate-inventory-target';
import type { JointReplenishment } from './intermediate-replenishment';
import type { IntermediateIndicatorPeriod } from './intermediate-planning-adapter';
import type { GtcHistoryFilters } from './gtc-history-model';

export interface InventoryNeedAmount {
  value: number | null;
  unit: 'MMCLP';
  state: 'available' | 'pending' | 'not-applicable' | 'not-calculable';
  reason: string;
  /** Retains the engine's monetary quantum or exact target rational. */
  exact: string | InventoryRational | null;
}
export interface IntermediateInventoryNeeds {
  period: IntermediateIndicatorPeriod;
  close: { year: number; month: number };
  targetDays: number | null;
  stockTarget: InventoryNeedAmount;
  signedGap: InventoryNeedAmount;
  additionalPending: InventoryNeedAmount;
  excess: InventoryNeedAmount;
  minimumNeed: InventoryNeedAmount;
  minimumAssigned: InventoryNeedAmount;
  additionalAssigned: InventoryNeedAmount;
  shortfall: InventoryNeedAmount;
  targetState: FutureInventoryAssessment['target']['state'] | 'not-evaluated';
  state: 'provisional' | 'partial' | 'pending';
  partial: boolean;
  provisional: true;
  revision: string;
  provenance: string[];
  warnings: string[];
  /** Target membership and monthly membership stay separate; neither certifies missing Types. */
  universe: { selectedIds: string[]; targetIds: string[]; monthlyIds: string[] };
}
type NeedField = 'minimumNeed' | 'minimumAssigned' | 'additionalAssigned' | 'shortfall';
const missing = (reason: string, state: InventoryNeedAmount['state'] = 'pending'): InventoryNeedAmount =>
  ({ value: null, unit: 'MMCLP', state, reason, exact: null });

/** Presentation over existing assessments and allocations; no simulation, future horizon or new financial formula. */
export function presentIntermediateInventoryNeeds(targets: IntermediateInventoryTargets | null, distribution: JointReplenishment | null,
  scope: GtcHistoryFilters, period: IntermediateIndicatorPeriod, selectedIds: string[]): IntermediateInventoryNeeds {
  const month = period.kind === 'month' ? period.month : period.period === 1 ? 6 : 12;
  const assessment = targets?.rows.find(r => r.close.year === scope.year && r.close.month === month);
  const selected = distribution?.months.find(m => m.month === month)?.rows.filter(r => JSON.stringify(r.gender) === scope.gender
    && (scope.type === GTC_ALL || JSON.stringify(r.type) === scope.type)) ?? [];
  const reason = assessment?.target.reason || targets?.reason || 'Falta una evaluación compatible del inventario objetivo.';
  const noAssessment = targets?.rows.length && !assessment
    ? 'El evaluador vigente no publica un objetivo para este cierre histórico.' : reason;
  const targetAmount = (value: InventoryRational | null | undefined): InventoryNeedAmount => value
    ? { value: value.value, unit: 'MMCLP', state: 'available', reason, exact: { ...value } }
    : missing(noAssessment, assessment?.target.state === 'invalid-stock' ? 'not-calculable' : 'pending');
  const monthlyAmount = (field: NeedField): InventoryNeedAmount => {
    if (month <= 9) return missing('No aplica: concepto de la simulación prospectiva. El histórico conserva sus movimientos y ajustes.', 'not-applicable');
    if (!targets?.rows.length || !selected.length) return missing(reason);
    // Unknown members invalidate the sum. Do not reuse monthly aggregates that omit nulls.
    if (selected.some(r => r[field] === null || r[field] === undefined)) return missing(selected.filter(r => r[field] == null).map(r => r.reason).join(' · ') || reason);
    try {
      const values = selected.map(r => inventoryUnits(r[field]!, 9));
      if (values.some(v => v < 0n)) return missing('Importe de necesidad o atribución incompatible.', 'not-calculable');
      const exact = inventoryMoney(values.reduce((n, v) => n + v, 0n), 9), value = Number(exact);
      if (!Number.isFinite(value)) return missing('Importe no finito.', 'not-calculable');
      return { value, exact, unit: 'MMCLP', state: 'available', reason: 'Resultado mensual existente del motor conjunto. ' + selected.map(r => r.reason).join(' · ') };
    } catch { return missing('Importe monetario inválido en la simulación.', 'not-calculable'); }
  };
  let targetIds: string[] = [];
  if (assessment) { try { targetIds = JSON.parse(assessment.groupId) as string[]; } catch { /* The validated evaluator owns group identity. */ } }
  const partial = targets?.partial ?? true;
  return { period, close: { year: scope.year, month }, targetDays: targets?.targetDays ?? distribution?.coverageDays ?? null,
    stockTarget: targetAmount(assessment?.target.inventory), signedGap: targetAmount(assessment?.target.otb),
    additionalPending: targetAmount(assessment?.target.additional), excess: targetAmount(assessment?.target.excess),
    minimumNeed: monthlyAmount('minimumNeed'), minimumAssigned: monthlyAmount('minimumAssigned'),
    additionalAssigned: monthlyAmount('additionalAssigned'), shortfall: monthlyAmount('shortfall'),
    targetState: assessment?.target.state ?? 'not-evaluated', state: assessment?.target.state === 'available' ? partial ? 'partial' : 'provisional' : 'pending',
    partial, provisional: true, revision: targets?.revision ?? distribution?.revision ?? '',
    provenance: [...(targets?.provenance ?? []), ...new Set(selected.map(r => r.reason))],
    warnings: [targets?.reason ?? reason, ...(targets?.excluded ?? []), ...(month === 12 ? ['Cubrir el consumo de diciembre no demuestra disponibilidad para enero. El objetivo posterior permanece pendiente; no se utiliza el horizonte auxiliar 2027.'] : [])],
    universe: { selectedIds, targetIds, monthlyIds: selected.map(r => r.id) },
  };
}
