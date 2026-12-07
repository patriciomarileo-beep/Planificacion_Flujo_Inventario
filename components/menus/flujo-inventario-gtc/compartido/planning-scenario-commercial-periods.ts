import { businessPlanTotals } from '../../../../lib/menus/flujo-inventario/planificacion/inventory-business-plan';
import { inventoryUnits, inventoryMoney, quantizeInventorySource } from './inventory-distribution-money';
import { freezeScenario, scenarioAssert } from './planning-scenario-model';
import type { FrozenPlanningScenario, ScenarioScope } from './planning-scenario-model';
import type { PlanningPeriod } from './semester-totals';
import type { FrozenScenarioCommercialPoint } from './planning-scenario-commercial-model';

function availability(p: { sales: number | null; cost: number | null; marginPercent: number | null; partial: boolean } | null) {
  const state = (value: number | null | undefined) => value == null ? 'pending' as const : p?.partial ? 'partial' as const : 'available' as const;
  return { sales: state(p?.sales), cost: state(p?.cost),
    margin: p?.marginPercent == null ? p?.sales === 0 ? 'not-calculable' as const : 'pending' as const : state(p.marginPercent),
    financial: 'not-evaluated' as const };
}
export function readScenarioCommercialPoint(s: FrozenPlanningScenario, scope: ScenarioScope, month: number): FrozenScenarioCommercialPoint | null {
  const m = s.commerce?.months.find(m => m.month === month);
  return !m ? null : scope.kind === 'general' ? m.general : scope.kind === 'gender'
    ? m.genders.find(p => p.gender === scope.gender) ?? null : m.groups.find(p => p.gender === scope.gender && p.type === scope.type) ?? null;
}
export function scenarioCommercialResult(s: FrozenPlanningScenario, scope: ScenarioScope,
  period: { kind: 'month'; month: number } | { kind: 'period'; period: PlanningPeriod }) {
  scenarioAssert(s.commerce, 'commercial-source-required', 'Fuentes comerciales no preparadas.');
  const id = scope.kind === 'general' ? 'general' : JSON.stringify([scope.gender, scope.kind === 'type' ? scope.type : null]);
  const revision = JSON.stringify([s.commerce.sourceIdentity, s.version]);
  if (period.kind === 'month') {
    const effective = readScenarioCommercialPoint(s, scope, period.month);
    const m = s.commerce.originals.months.find(m => m.month === period.month);
    const original = !m ? null : id === 'general' ? m.general : [...m.groups, ...m.genders].find(p => p.id === id) ?? null;
    return freezeScenario({ original, effective, availability: availability(effective), revision, financialComplete: false as const,
      accountingReference: scope.kind === 'general' ? s.commerce.originals.accountingReference : null, effectiveAccountingMargin: null });
  }
  const original = s.commerce.originals.periods.find(p => p.id === id && p.period === period.period);
  scenarioAssert(original, 'commercial-period', 'Acumulado comercial original no disponible.');
  const relevant = (m: number) => period.period === 'year' || (period.period === 1 ? m <= 6 : m > 6);
  const months = s.commerce.months.filter(m => relevant(m.month));
  const deltas = months.map(m => {
    const current = id === 'general' ? m.general : [...m.groups, ...m.genders].find(p => p.id === id)!;
    const baseMonth = s.commerce!.originals.months.find(b => b.month === m.month)!;
    const base = id === 'general' ? baseMonth.general : [...baseMonth.groups, ...baseMonth.genders].find(p => p.id === id)!;
    const delta = (field: 'salesLedger' | 'costLedger') => current[field] === null || base[field] === null ? null
      : inventoryUnits(current[field]!, 9) - inventoryUnits(base[field]!, 9);
    return { sales: delta('salesLedger'), cost: delta('costLedger') };
  });
  if (deltas.every(d => (d.sales === null || d.sales === 0n) && (d.cost === null || d.cost === 0n)))
    return freezeScenario({ original, effective: original, availability: availability(original), revision, financialComplete: false as const,
      accountingReference: scope.kind === 'general' ? s.commerce.originals.accountingReference : null, effectiveAccountingMargin: null });
  const apply = (value: number | null, field: 'sales' | 'cost') => {
    if (value === null) return null;
    const delta = deltas.reduce((sum, d) => sum + (d[field] ?? 0n), 0n);
    return delta === 0n ? value : Number(inventoryMoney(inventoryUnits(quantizeInventorySource(value, 9).value, 9) + delta, 9));
  };
  const sales = apply(original.sales, 'sales'), cost = apply(original.cost, 'cost');
  const marginPercent = original.compatible && (original.marginPercent !== null || original.sales === 0)
    ? businessPlanTotals([{ name: id, sales, cost, margin: null }]).margin : null;
  const effective = { ...original, sales, cost, marginPercent,
    marginAmount: original.compatible && sales !== null && cost !== null ? sales - cost : null,
    provisional: true, provenance: 'Escenario comercial efectivo; deltas sobre el acumulado original compatible. ' + original.provenance };
  return freezeScenario({ original, effective, availability: availability(effective), revision, financialComplete: false as const,
    accountingReference: scope.kind === 'general' ? s.commerce.originals.accountingReference : null, effectiveAccountingMargin: null });
}
