import { inventoryMoney, inventoryUnits } from './inventory-distribution-money';
import { selectedScenarioInventory } from './planning-scenario-inventory-periods';
import { receiptScopeKey, scenarioReceiptBudget } from './planning-scenario-receipts-source';
import { freezeScenario, scenarioAssert } from './planning-scenario-model';
import type { FrozenPlanningScenario, ScenarioScope } from './planning-scenario-model';
import type { PlanningPeriod } from './semester-totals';

export function selectedScenarioReceipts(s: FrozenPlanningScenario, scope: ScenarioScope,
  period: { kind: 'month'; month: number } | { kind: 'period'; period: PlanningPeriod }) {
  scenarioAssert(s.inventory, 'inventory-source', 'Inventario no preparado.');
  if (period.kind === 'period') {
    const months = Array.from({ length: period.period === 'year' ? 12 : 6 },
      (_, i) => i + 1 + (period.period === 2 ? 6 : 0));
    return freezeScenario({ scope, period, scenarioKey: s.identity.key, scenarioVersion: s.version, financialComplete: false as const,
      flow: selectedScenarioInventory(s, scope, period), months: months.map(month => receiptMonth(s, scope, month)) });
  }
  return freezeScenario({ scope, period, scenarioKey: s.identity.key, scenarioVersion: s.version, financialComplete: false as const,
    flow: selectedScenarioInventory(s, scope, period), ...receiptMonth(s, scope, period.month) });
}
function receiptMonth(s: FrozenPlanningScenario, scope: ScenarioScope, month: number) {
  const state = s.inventory!, current = state.distribution.months.find(m => m.month === month);
  const original = state.originals.distribution.months.find(m => m.month === month);
  const plan = state.receiptPlan;
  const rows = current?.rows.filter(r => scope.kind === 'general' || r.gender === scope.gender && (scope.kind !== 'type' || r.type === scope.type)) ?? [];
  const sum = (field: 'receipts' | 'manualReceipts' | 'automaticReceipts') => {
    const known = rows.filter(r => r.receipts !== null);
    if (!known.length) return null;
    return inventoryMoney(known.reduce((n, r) => n + inventoryUnits(
      field === 'receipts' ? r.receipts! : r[field] ?? (field === 'manualReceipts' ? '0' : r.receipts!), 9), 0n), 9);
  };
  const target = scope.kind === 'general' ? undefined : plan?.targets.find(p => p.month === month && receiptScopeKey(p.scope) === receiptScopeKey(scope));
  const budget = plan?.budgets.find(p => p.month === month);
  const protection = plan?.protections.find(p => p.month === month && receiptScopeKey(p.scope) === receiptScopeKey(scope));
  return { month,
    budget: { originalM2: original?.budget ?? null, originalM2Source: state.source.anchor.months.find(p => p.month === month)?.value ?? null,
      effective: scenarioReceiptBudget(s, month), manual: budget ?? null },
    assignment: { semantics: 'monthly-total' as const, target: target ?? null, protection: protection ?? null,
      knownAssigned: sum('receipts'), knownManual: sum('manualReceipts'), knownAutomatic: sum('automaticReceipts'),
      partial: rows.some(r => r.receipts === null), pendingIds: rows.filter(r => r.receipts === null).map(r => r.id) },
    global: { assigned: current?.assigned ?? null, unassigned: current?.residual ?? null,
      reservedWithinUnassigned: current?.reservedResidual ?? (current?.residual === null || !current ? null : '0'),
      unreserved: current?.unreservedResidual ?? current?.residual ?? null, shortfall: current?.shortfall ?? null,
      genderReservations: current?.genderReservations ?? [] },
    derivation: plan?.derivations.find(p => p.operationId === (target?.operationId ?? budget?.operationId)) ?? null,
    warning: 'Asignación y presupuesto son operaciones diferentes. Reservas pendientes son parte del saldo no distribuido, no ingresos de un Tipo.' };
}
