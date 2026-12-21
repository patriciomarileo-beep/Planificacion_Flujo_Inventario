import { hybridDirectReceiptProtected } from './planning-hybrid-financial-calendar';
import { calculatePlanningReceiptsFromFinancialDays, calculatePlanningFinancialDays } from '../../flujo-inventario/compartido/planning-financial-days';
import { inventoryUnits, inventoryMoney, quantizeInventorySource } from './inventory-distribution-money';
import { reconcileBusinessAmount, BUSINESS_QUANTUM_MMCLP } from './intermediate-business-reconciliation';
import { updateScenarioInventory } from './planning-scenario-inventory';
import { updateScenarioIndicators, ensureCurrentRecoveryIndicators } from './planning-scenario-indicators';
import { receiptScopeKey, scenarioReceiptBudget, validateScenarioReceiptPlan } from './planning-scenario-receipts-source';
import { scenarioAssert, scenarioCanonical } from './planning-scenario-model';
import { indicatorKey } from './planning-scenario-indicators-model';
import type { PlanningScenario, ScenarioScope } from './planning-scenario-model';
import type { ScenarioReceiptAction, ScenarioReceiptPlan, ScenarioReceiptPolicy } from './planning-scenario-receipts-model';
import type { ScenarioAffected } from './planning-scenario-commercial-operations-model';

export function receiptAmount(raw: string) {
  scenarioAssert(typeof raw === 'string' && raw.length <= 80 && /^\d+(?:\.\d{1,9})?$/.test(raw)
    && Number.isFinite(Number(raw)) && Number(raw) <= Number.MAX_SAFE_INTEGER,
    'receipt-amount', 'Importe no negativo, finito y con hasta nueve decimales MM CLP requerido.');
  return inventoryMoney(inventoryUnits(raw, 9), 9);
}
function currentPlan(s: PlanningScenario): ScenarioReceiptPlan {
  scenarioAssert(s.inventory, 'inventory-source', 'Preparar el candidato de inventario antes de editar ingresos.');
  return s.inventory.receiptPlan ??= { budgets: [], targets: [], protections: [], released: [], derivations: [] };
}
function assertScope(s: PlanningScenario, scope: ScenarioScope) {
  scenarioAssert(scope && ['general', 'gender', 'type'].includes(scope.kind), 'receipt-scope', 'Alcance de ingresos no reconocido.');
  if (scope.kind !== 'general') scenarioAssert(s.commerce?.months[0].groups.some(g => g.gender === scope.gender
    && (scope.kind !== 'type' || g.type === scope.type)), 'receipt-scope', 'El alcance no pertenece a los originales.');
}
function release(plan: ScenarioReceiptPlan, month: number, policy: ScenarioReceiptPolicy, operationId: string) {
  scenarioAssert(['preserve-manual', 'redistribute-unprotected'].includes(policy),
    'receipt-policy', 'Elegir explícitamente la política de asignaciones manuales.');
  if (policy === 'redistribute-unprotected') plan.targets = plan.targets.filter(t => {
    const keep = t.month !== month || plan.protections.some(p => p.month === month && receiptScopeKey(p.scope) === receiptScopeKey(t.scope));
    if (!keep) plan.released.push({ operationId: t.operationId, releasedBy: operationId });
    return keep;
  });
}
function put(s: PlanningScenario, scope: ScenarioScope, month: number, value: string, policy: ScenarioReceiptPolicy, operationId: string) {
  const plan = currentPlan(s);
  if (scope.kind !== 'general') {
    const rows = s.inventory!.distribution.months.find(m => m.month === month)?.rows.filter(r => r.gender === scope.gender
      && (scope.kind !== 'type' || r.type === scope.type));
    scenarioAssert(rows?.some(r => r.opening !== null && r.cost !== null), 'receipt-trajectory',
      'No hay una trayectoria financiera compatible; la disponibilidad comercial no basta.');
    if (scope.kind === 'type') scenarioAssert(rows !== undefined && rows.length === 1 && rows[0].opening !== null && rows[0].cost !== null,
      'receipt-trajectory', 'Tipo con apertura/costo financiero pendiente.');
  }
  if(scope.kind==='general')scenarioAssert(scenarioReceiptBudget(s,month)!==null,'receipt-budget-pending','Presupuesto original no disponible.');
  putScenarioReceiptIntent(plan,scope,month,value,policy,operationId);
  validateScenarioReceiptPlan(s);
}
export function putScenarioReceiptIntent(plan:ScenarioReceiptPlan,scope:ScenarioScope,month:number,value:string,policy:ScenarioReceiptPolicy,operationId:string){
  release(plan,month,policy,operationId);
  if(scope.kind==='general')plan.budgets=plan.budgets.filter(p=>p.month!==month).concat({month,value,operationId});
  else plan.targets=plan.targets.filter(p=>p.month!==month||receiptScopeKey(p.scope)!==receiptScopeKey(scope))
    .concat({month,scope:structuredClone(scope),value,operationId});
}
function inverse(s: PlanningScenario, scope: ScenarioScope, month: number, raw: string) {
  scenarioAssert(s.indicators, 'financial-days-source', 'La operación indirecta requiere los indicadores compatibles del candidato.');
  updateScenarioIndicators(s);
  ensureCurrentRecoveryIndicators(s);
  const id = scope.kind === 'general' ? 'general' : JSON.stringify([scope.gender, scope.kind === 'type' ? scope.type : null]);
  const flow = s.inventory!.scopes.find(p => p.id === id), row = flow?.months.find(p => p.month === month);
  const indicator = s.indicators.points.find(p => p.key === indicatorKey(scope, 'financial-days', { kind: 'month', month }));
  const cohort = row?.financialIds ?? [];
  scenarioAssert(flow && row && cohort.length && flow.months.filter(m => m.month <= month)
    .every(m => scenarioCanonical(m.financialIds) === scenarioCanonical(cohort)),
    'financial-days-universe', 'DF indirecto bloqueado: los meses no comparten un universo financiero único; no se inventa una inversa parcial.');
  const rows = flow.months.map(p => ({ year: 2026, month: p.month, opening: p.opening, adjustments: p.adjustments,
    closing: p.closing,
    // DF uses its original published historical costs, not a re-quantized stock reconstruction.
    // The denominator/cohort proof below must still match the current indicator exactly.
    cost: scope.kind!=='general'&&(s.inventory!.originals.distribution.independentInventory?s.inventory!.source.snapshot.study.input.months.some(m=>m.month===p.month):p.month<=9)?p.originalCells?.cost?.value??null:p.cost, readOnly: s.inventory!.originals.distribution.independentInventory?!s.months.find(m=>m.month===p.month)?.editable:p.month <= 10 }));
  scenarioAssert(typeof raw==='string'&&/^\d+(?:\.\d{1,17})?$/.test(raw)&&Number.isFinite(Number(raw))&&Number(raw)<=Number.MAX_SAFE_INTEGER,
    'financial-days-target','Objetivo DF finito no negativo requerido.');
  const target = Number(raw), result = calculatePlanningReceiptsFromFinancialDays(rows, 2026, month, target);
  scenarioAssert(result.canEdit && result.error === null && result.receipts !== null, 'financial-days-target',
    result.error ?? 'Objetivo de Días Financieros no evaluable.');
  const cost = calculatePlanningFinancialDays(rows, 2026, month).dailyCost;
  scenarioAssert(cost !== null && cost > 0, 'financial-days-target', 'Denominador DF no positivo o pendiente.');
  scenarioAssert(indicator?.value !== null && typeof indicator?.audit.denominator === 'number'
    && reconcileBusinessAmount(indicator.audit.denominator, cost, month).state === 'reconciled'
    && scenarioCanonical(indicator.audit.ids) === scenarioCanonical(cohort)
    && typeof indicator.audit.numerator==='number' && row.closing!==null
    && reconcileBusinessAmount(indicator.audit.numerator,row.closing,month).state==='reconciled',
    'financial-days-universe', 'La función inversa no usa el denominador/universo del indicador vigente.');
  return { value: quantizeInventorySource(result.receipts, 9).value, targetDays: target,
    derivedReceipts: result.receipts, targetClosing: result.targetClosing!, dailyCost: cost };
}
/** Uses the same transaction and financial chain. No effective inventories are stored independently. */
export function applyScenarioReceiptOperation(s: PlanningScenario, action: ScenarioReceiptAction, operationId: string): ScenarioAffected[] {
  scenarioAssert(Number.isInteger(action.month) && (s.inventory?.originals.distribution.independentInventory||[11,12].includes(action.month))
    && s.months.find(m => m.month === action.month)?.editable, 'historical', 'Octubre e históricos protegidos.');
  scenarioAssert(s.inventory && s.commerce, 'inventory-source', 'Preparar los originales y su inventario compatible.');
  // Replay may have previous commercial changes. A stable fingerprint makes this a no-op in normal calls.
  updateScenarioInventory(s);
  const plan = currentPlan(s), month = action.month;
  const scope: ScenarioScope = action.kind === 'set-receipt-budget' ? { kind: 'general' } : action.scope;
  assertScope(s, scope);
  scenarioAssert(action.kind==='protect-receipts'||!hybridDirectReceiptProtected(s,scope,month),'inventory-direct-protected','Recepción directa protegida; no se sustituye por una asignación manual.');
  if (action.kind === 'protect-receipts') {
    scenarioAssert(typeof action.value === 'boolean', 'receipt-protection', 'Protección explícita requerida.');
    const held = scope.kind === 'general' ? scenarioReceiptBudget(s, month)
      : plan.targets.find(p => p.month === month && receiptScopeKey(p.scope) === receiptScopeKey(scope))?.value;
    scenarioAssert(held !== null && held !== undefined, 'receipt-protection', 'Primero registrar una asignación/objetivo manual disponible.');
    plan.protections = plan.protections.filter(p => p.month !== month || receiptScopeKey(p.scope) !== receiptScopeKey(scope));
    if (action.value) plan.protections.push({ month, scope: structuredClone(scope), target: held, operationId });
  } else if (action.kind === 'set-receipts-from-financial-days') {
    const result = inverse(s, scope, month, action.value);
    put(s, scope, month, result.value, action.policy, operationId);
    plan.derivations.push({ month, scope: structuredClone(scope), operationId, ...result,
      formula: 'calculatePlanningReceiptsFromFinancialDays; validación contra DF efectivo y cohorte única.' });
  } else {
    scenarioAssert(action.kind === 'set-receipt-budget' || action.kind === 'set-receipt-assignment' && action.semantics === 'total',
      'receipt-semantics', 'Sólo asignaciones totales mensuales; no se interpreta el importe como adicional.');
    scenarioAssert(action.kind !== 'set-receipt-assignment' || scope.kind !== 'general',
      'receipt-scope', 'Modificar presupuesto y asignar ingresos son operaciones diferentes.');
    put(s, scope, month, receiptAmount(action.value), action.policy, operationId);
  }
  validateScenarioReceiptPlan(s);
  return s.commerce.months.find(m => m.month === month)!.groups.map(g => ({ month, id: g.id }));
}
export function validateReceiptDayObjective(s: PlanningScenario, action: ScenarioReceiptAction) {
  if (action.kind !== 'set-receipts-from-financial-days') return;
  ensureCurrentRecoveryIndicators(s);
  const p = s.indicators?.points.find(p => p.key === indicatorKey(action.scope, 'financial-days', { kind: 'month', month: action.month }));
  scenarioAssert(p?.value !== null && p?.value !== undefined && typeof p.audit.denominator === 'number' && p.audit.denominator > 0
    && reconcileBusinessAmount(Number(action.value), p.value, action.month, BUSINESS_QUANTUM_MMCLP / p.audit.denominator).state === 'reconciled',
    'financial-days-result', 'El candidato no alcanza el objetivo DF con el mismo universo y precisión monetaria.');
}
