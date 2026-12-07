import { reconcileBusinessAmount, BUSINESS_QUANTUM_MMCLP } from './intermediate-business-reconciliation';
import { quantizeInventorySource } from './inventory-distribution-money';
import { scenarioAssert, scenarioCanonical } from './planning-scenario-model';
import type { PlanningScenario, FrozenPlanningScenario, ScenarioScope } from './planning-scenario-model';
import type { ScenarioCommercialProtection, ScenarioProtectionField } from './planning-scenario-commercial-operations-model';
import type { ScenarioBusinessLine } from './planning-scenario-business-model';

export const commercialScopeId = (scope: ScenarioScope) => scope.kind === 'general' ? 'general'
  : JSON.stringify([scope.gender, scope.kind === 'type' ? scope.type : null]);
export function scenarioBusinessLine(s: PlanningScenario | FrozenPlanningScenario, scope: ScenarioScope, businessId: string): ScenarioBusinessLine {
  const state = s.businessDistribution;
  scenarioAssert(state && typeof businessId === 'string', 'business-source-required', 'Preparar los originales por Negocio y su identificador.');
  const parent = state.scopes.find(p => p.id === commercialScopeId(scope));
  const line = parent?.lines.find(p => p.id === businessId);
  scenarioAssert(line?.mapped && !line.warning && parent?.lines.filter(p => p.mapped
    && p.projectionBusiness === line.projectionBusiness).length === 1,
    'business-identity', 'Identificador original ausente o correspondencia de Negocio ambigua; no se utiliza la etiqueta visible.');
  // Consumers only read this helper. Mutators operate on their private mutable scenario.
  return line as ScenarioBusinessLine;
}
export function protectionValue(s: PlanningScenario | FrozenPlanningScenario, scope: ScenarioScope, month: number,
  field: ScenarioProtectionField, businessId?: string) {
  if (businessId !== undefined) {
    const line = scenarioBusinessLine(s, scope, businessId);
    const p = line.months.find(p => p.month === month)?.value;
    return { value: p ? field === 'margin' ? p.margin : p[field] : null, sales: p?.sales ?? null,
      business: line.projectionBusiness };
  }
  const m = s.commerce?.months.find(m => m.month === month);
  const p = scope.kind === 'general' ? m?.general : scope.kind === 'gender' ? m?.genders.find(p => p.gender === scope.gender)
    : m?.groups.find(p => p.gender === scope.gender && p.type === scope.type);
  return { value: p ? field === 'margin' ? p.marginPercent : p[field] : null, sales: p?.sales ?? null, business: undefined };
}
export function changeCommercialProtection(s: PlanningScenario, action: {
  month: number; scope: ScenarioScope; businessId?: string; field: ScenarioProtectionField; value: boolean;
}, operationId: string) {
  scenarioAssert(['sales', 'cost', 'margin'].includes(action.field) && typeof action.value === 'boolean',
    'commercial-protection', 'Campo y protección explícitos requeridos.');
  const point = protectionValue(s, action.scope, action.month, action.field, action.businessId);
  scenarioAssert(point.value !== null && Number.isFinite(point.value), 'protection-pending', 'No se protege un importe o margen pendiente.');
  const matches = (p: ScenarioCommercialProtection) => p.month === action.month && p.field === action.field
    && p.businessId === action.businessId && scenarioCanonical(p.scope) === scenarioCanonical(action.scope);
  const items = (s.commercialProtections ?? []).filter(p => !matches(p));
  if (action.value) items.push({ month: action.month, scope: structuredClone(action.scope), businessId: action.businessId,
    projectionBusiness: point.business, field: action.field, target: point.value,
    ledger: action.field === 'margin' ? null : quantizeInventorySource(point.value, 9).value, operationId });
  s.commercialProtections = items;
}
export function cellHasProtection(s: PlanningScenario, month: number, gender: string, type: string,
  business: string | null, fields: readonly ScenarioProtectionField[]) {
  return (s.commercialProtections ?? []).some(p => p.month === month && fields.includes(p.field)
    && (p.scope.kind === 'general' || p.scope.gender === gender && (p.scope.kind !== 'type' || p.scope.type === type))
    && (p.businessId === undefined || p.projectionBusiness === business));
}
export function validateCommercialProtections(s: PlanningScenario) {
  for (const p of s.commercialProtections ?? []) {
    const current = protectionValue(s, p.scope, p.month, p.field, p.businessId);
    scenarioAssert(current.value !== null && Number.isFinite(current.value), 'commercial-protection-conflict',
      'La operación deja pendiente una restricción protegida.');
    const valid = p.field === 'margin'
      ? reconcileBusinessAmount(p.target, current.value, 4,
        current.sales !== null && current.sales > 0 ? BUSINESS_QUANTUM_MMCLP * 100 / current.sales : 0).state === 'reconciled'
      : quantizeInventorySource(current.value, 9).value === p.ledger;
    scenarioAssert(valid, 'commercial-protection-conflict',
      'Objetivo incompatible con una protección explícita de ' + p.field + ' en ' + commercialScopeId(p.scope)
      + (p.businessId === undefined ? '' : '/' + p.businessId) + '; no se ejecutan compensaciones no autorizadas.');
  }
}
