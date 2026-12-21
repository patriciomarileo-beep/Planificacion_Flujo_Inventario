import { scenarioAssert, scenarioCanonical } from './planning-scenario-model';
import { inventoryUnits } from './inventory-distribution-money';
import type { PlanningScenario, FrozenPlanningScenario, ScenarioScope } from './planning-scenario-model';
import type { ReceiptAllocationConstraints } from './replenishment-receipt-constraints';

export const receiptScopeKey = (scope: ScenarioScope) => scenarioCanonical(scope);
export function scenarioReceiptBudget(s: PlanningScenario | FrozenPlanningScenario, month: number) {
  const manual = (s.tbx?.receipts??s.inventory?.receiptPlan)?.budgets.find(p => p.month === month);
  if(s.tbx)return manual?.value??(s.tbx.baseline.months.find(p=>p.month===month)?.budget==null?null:String(s.tbx.baseline.months.find(p=>p.month===month)!.budget));
  return manual?.value ?? s.inventory?.originals.distribution.months.find(m => m.month === month)?.budget ?? null;
}
export function receiptPlanFingerprint(s: PlanningScenario) {
  const p = s.inventory?.receiptPlan;
  return p && (p.budgets.length || p.targets.length) ? scenarioCanonical([p.budgets, p.targets]) : null;
}
export function receiptPlanMonths(s: PlanningScenario) {
  return [...new Set([...(s.inventory?.receiptPlan?.budgets.map(p => p.month) ?? []),
    ...(s.inventory?.receiptPlan?.targets.map(p => p.month) ?? [])])];
}
export function scenarioReceiptEngineInput(s: PlanningScenario, commercialRevision: string) {
  const state = s.inventory!, plan = state.receiptPlan, anchor = structuredClone(state.source.anchor);
  if (!plan || !plan.budgets.length && !plan.targets.length) return { anchor, constraints: undefined };
  anchor.id = 'shadow-receipts:' + state.sourceIdentity + ':' + s.version;
  for (const budget of plan.budgets) {
    const m = anchor.months.find(p => p.month === budget.month);
    scenarioAssert(m, 'receipt-budget-source', 'No existe el ancla original del mes.');
    m.value = Number(budget.value); m.kind = 'manual';
    m.origin = 'Supuesto manual de presupuesto, no nuevo M2 oficial; operación ' + budget.operationId + '. Original: ' + m.origin;
    m.reason = 'Presupuesto efectivo de simulación. La fórmula y los originales M2 no se modifican.';
  }
  const constraints: ReceiptAllocationConstraints = { mode: 'shadow-manual-receipts-v1', brand: s.identity.brand,
    className: s.identity.className, year: 2026, snapshotRevision: state.source.snapshot.revision, commercialRevision,
    months: (state.originals.distribution.independentInventory?state.distribution.months.map(m=>m.month):[11,12]).map(month => ({ month,
      types: plan.targets.filter(p => p.month === month && p.scope.kind === 'type').map(p => ({
        id: JSON.stringify([(p.scope as Extract<ScenarioScope, { kind: 'type' }>).gender,
          (p.scope as Extract<ScenarioScope, { kind: 'type' }>).type]), value: p.value, operationId: p.operationId })),
      genders: plan.targets.filter(p => p.month === month && p.scope.kind === 'gender').map(p => ({
        gender: (p.scope as Extract<ScenarioScope, { kind: 'gender' }>).gender, value: p.value, operationId: p.operationId })),
    })) };
  return { anchor, constraints };
}
export function validateScenarioReceiptPlan(s: PlanningScenario) {
  const plan = s.tbx?.receipts??s.inventory?.receiptPlan;
  if (!plan) return;
  for (const month of s.tbx?[9,10,11,12]:s.inventory?.originals.distribution.independentInventory?s.inventory.distribution.months.map(m=>m.month):[11,12]) {
    const budget = scenarioReceiptBudget(s, month), selected = plan.targets.filter(p => p.month === month);
    scenarioAssert(budget !== null || !selected.length, 'receipt-budget-pending', 'Presupuesto mensual pendiente.');
    const genders = selected.filter(p => p.scope.kind === 'gender'), types = selected.filter(p => p.scope.kind === 'type');
    const q = (s: string) => inventoryUnits(s, 9);
    let reserved = genders.reduce((n, p) => n + q(p.value), 0n);
    for (const g of genders) {
      const children = types.filter(p => p.scope.kind !== 'general' && g.scope.kind !== 'general' && p.scope.gender === g.scope.gender);
      scenarioAssert(children.reduce((n, p) => n + q(p.value), 0n) <= q(g.value),
        'receipt-gender-conflict', 'Las asignaciones de Tipo superan el objetivo de Género; no se duplica ni amplía automáticamente.');
    }
    reserved += types.filter(p => !genders.some(g => p.scope.kind !== 'general' && g.scope.kind !== 'general'
      && p.scope.gender === g.scope.gender)).reduce((n, p) => n + q(p.value), 0n);
    scenarioAssert(budget === null || reserved <= q(budget), 'receipt-budget-conflict',
      'El presupuesto efectivo no cubre las reservas y asignaciones; no aumenta automáticamente.');
  }
  for (const p of plan.protections) {
    const value = p.scope.kind === 'general' ? scenarioReceiptBudget(s, p.month)
      : plan.targets.find(t => t.month === p.month && receiptScopeKey(t.scope) === receiptScopeKey(p.scope))?.value;
    scenarioAssert(value === p.target, 'receipt-protection-conflict', 'La operación modificaría una asignación u objetivo protegido.');
  }
}
