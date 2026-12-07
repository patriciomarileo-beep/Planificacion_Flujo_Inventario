import { editBusinessDetail, businessPlanTotals } from '../../../../lib/menus/flujo-inventario/planificacion/inventory-business-plan';
import { inventoryUnits, inventoryMoney, quantizeInventorySource } from './inventory-distribution-money';
import { scenarioAssert } from './planning-scenario-model';
import type { PlanningScenario, ScenarioAction, ScenarioScope } from './planning-scenario-model';
import type { ScenarioCommercialMonth, ScenarioCommercialPoint } from './planning-scenario-commercial-model';

const units = (value: string) => inventoryUnits(value, 9);
const money = (value: bigint) => inventoryMoney(value, 9);
export function scenarioCommercialPoint(m: ScenarioCommercialMonth, scope: ScenarioScope): ScenarioCommercialPoint | undefined {
  return scope.kind === 'general' ? m.general : scope.kind === 'gender' ? m.genders.find(p => p.gender === scope.gender)
    : m.groups.find(p => p.gender === scope.gender && p.type === scope.type);
}
function ratio(p: ScenarioCommercialPoint, original: ScenarioCommercialPoint) {
  if (p.sales === original.sales && p.cost === original.cost && !p.manualMargin) {
    p.marginPercent = original.marginPercent; p.marginAmount = original.marginAmount; p.reason = original.reason; return;
  }
  if ([...p.salesIds].sort().join('|') !== [...p.costIds].sort().join('|')) {
    p.marginPercent = null; p.marginAmount = null; p.reason = 'Universos de venta y costo incompatibles.'; return;
  }
  p.marginPercent = businessPlanTotals([{ name: p.id, sales: p.sales, cost: p.cost, margin: null }]).margin;
  p.reason = p.sales === 0 ? 'Margen no calculable con venta cero; se conserva la base comercial.' : original.reason;
  p.marginAmount = p.salesLedger === null || p.costLedger === null ? null : Number(money(units(p.salesLedger) - units(p.costLedger)));
}
function deriveCost(p: ScenarioCommercialPoint, sales: number, margin: number) {
  scenarioAssert(Number.isFinite(margin) && margin <= 100, 'margin-basis', 'No hay margen compatible para derivar costo no negativo.');
  const row = editBusinessDetail([{ name: p.id, sales: p.sales, cost: p.cost, margin }], p.id, 'sales', String(sales))[0];
  scenarioAssert(row.cost !== null && Number.isFinite(row.cost) && row.cost >= 0, 'commercial-cost', 'El helper comercial no devuelve un costo válido.');
  return quantizeInventorySource(row.cost, 9);
}
/** Called only inside the existing private atomic reducer and its existing replay loop. */
export function updateScenarioCommercial(next: PlanningScenario, action: ScenarioAction, operationId: string) {
  if (!next.commerce) {
    scenarioAssert(action.kind !== 'set-margin', 'commercial-source-required', 'Preparar primero las fuentes comerciales compatibles.');
    return;
  }
  if (!('month' in action)) return;
  const state = next.commerce, m = state.months.find(m => m.month === action.month)!;
  const base = state.originals.months.find(m => m.month === action.month)!;
  const salesMonth = next.months.find(m => m.month === action.month)!;
  const marginAction = action.kind === 'set-margin' ? action : null;
  if (marginAction) {
    scenarioAssert(marginAction.scope.kind === 'type', 'aggregate-margin-policy', 'Margen de Género/Marca bloqueado: falta aprobar una política agregada.');
    scenarioAssert(typeof marginAction.value === 'string' && marginAction.value.length <= 80 && /^\d+(?:\.\d+)?$/.test(marginAction.value),
      'manual-margin-policy', 'El margen manual requiere un número entre 0 y 100; no hay política aprobada para negativos manuales.');
    scenarioAssert(Number.isFinite(Number(marginAction.value)) && Number(marginAction.value) <= 100,
      'manual-margin-policy', 'Margen manual fuera de la regla comercial vigente.');
  }
  const changed: Array<{ p: ScenarioCommercialPoint; delta: bigint }> = [];
  for (let index = 0; index < m.groups.length; index++) {
    let p = m.groups[index]; const original = base.groups[index];
    const sale = salesMonth.groups.find(g => g.id === p.id)!;
    const directMargin = marginAction?.scope.kind === 'type' && p.gender === marginAction.scope.gender && p.type === marginAction.scope.type;
    const restored = action.kind === 'restore-cell' && p.gender === action.gender && p.type === action.type;
    if (!directMargin && !restored && sale.effectiveLedger === p.salesLedger) continue;
    scenarioAssert(p.sales !== null && p.costLedger !== null && sale.effective !== null,
      'commercial-input-pending', 'Venta o costo original pendiente; no se inventa margen ni se convierte un desconocido en cero.');
    scenarioAssert(p.salesIds.includes(p.id) && p.costIds.includes(p.id), 'commercial-universe', 'Venta y costo no pertenecen al mismo GT compatible.');
    const oldCost = units(p.costLedger);
    if (restored) {
      p = structuredClone(original); m.groups[index] = p;
    } else {
      const basis = directMargin ? Number(marginAction!.value) : p.marginBasis;
      scenarioAssert(basis !== null && Number.isFinite(basis), 'margin-basis-pending', 'Margen no calculable: confirmar un supuesto explícito compatible antes de cambiar la venta.');
      const boundary = deriveCost(p, sale.effective, basis);
      p.sales = sale.effective; p.salesLedger = sale.effectiveLedger; p.costLedger = boundary.value;
      p.cost = Number(boundary.value); p.costBoundary = boundary; p.marginBasis = basis;
      if (directMargin) p.manualMargin = true;
    }
    p.operationId = operationId;
    p.provenance = 'Escenario comercial sombra · operación ' + operationId + '. Base: ' + original.provenance;
    ratio(p, original);
    changed.push({ p, delta: units(p.costLedger!) - oldCost });
  }
  scenarioAssert(!marginAction || changed.length === 1, 'pending-margin-group', 'Tipo no disponible para editar margen.');
  for (const parent of [...m.genders, m.general]) {
    const children = changed.filter(({ p }) => parent.id === 'general' || p.gender === parent.gender);
    if (!children.length) continue;
    const original = parent.id === 'general' ? base.general : base.genders.find(p => p.id === parent.id)!;
    scenarioAssert(parent.costLedger !== null && children.every(({ p }) => parent.salesIds.includes(p.id) && parent.costIds.includes(p.id)),
      'parent-commercial-universe', 'El costo superior o su universo no respalda consolidar estos deltas.');
    const delta = children.reduce((total, c) => total + c.delta, 0n);
    if (delta !== 0n) {
      parent.costLedger = money(units(parent.costLedger!) + delta);
      scenarioAssert(units(parent.costLedger) >= 0n, 'parent-cost-negative', 'Los deltas producirían un costo superior negativo incompatible.');
      parent.cost = parent.costLedger === original.costLedger ? original.cost : Number(parent.costLedger);
    }
    const sale = parent.id === 'general' ? salesMonth.general : salesMonth.genders.find(p => p.id === parent.id)!;
    parent.sales = sale.effective; parent.salesLedger = sale.effectiveLedger;
    parent.operationId = operationId; parent.provenance = 'Consolidación comercial por deltas · ' + operationId + '. Base: ' + original.provenance;
    ratio(parent, original);
  }
  state.dirtyMonths = state.months.filter((m, index) => m.groups.some((p, j) => {
    const old = state.originals.months[index].groups[j];
    return p.costLedger !== old.costLedger || p.marginBasis !== old.marginBasis;
  })).map(m => m.month);
}
export function resetScenarioCommercial(next: PlanningScenario) {
  if (next.commerce) { next.commerce.months = structuredClone(next.commerce.originals.months); next.commerce.dirtyMonths = []; }
}
