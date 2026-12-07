import { scenarioAssert } from './planning-scenario-model';
import type { ScenarioPolicy, ScenarioAction } from './planning-scenario-model';
import type { ScenarioMarginPolicy } from './planning-scenario-commercial-operations-model';
import type { ScenarioReceiptPolicy } from './planning-scenario-receipts-model';

/** An evaluation profile, never a productive default or a query-source override. */
export interface ScenarioPlanningPolicies {
  id: string; version: 1; provisional: true;
  commercial: { distribution: readonly ScenarioPolicy[]; protection: 'respect-explicit' };
  margins: { distribution: readonly ScenarioMarginPolicy[] };
  receipts: { commercialBudget: 'fixed-unless-explicit-budget-operation'; assignment: 'monthly-total';
    gender: 'needs-with-reserved-pending'; protection: 'respect-explicit'; policies: readonly ScenarioReceiptPolicy[] };
  accounting: 'hold-original-external-amount' | 'block-effective-change';
  incompatibility: 'reject-atomically';
  pending: 'preserve-backed-independent';
}
const exact=(a: readonly string[], allowed: readonly string[])=>Array.isArray(a)&&a.length>0&&new Set(a).size===a.length&&a.every(v=>allowed.includes(v));
export function validateScenarioPlanningPolicies(p: ScenarioPlanningPolicies) {
  scenarioAssert(p && typeof p.id==='string' && p.id.trim() && p.version===1 && p.provisional===true,
    'financial-policy','Perfil explícito provisional requerido.');
  scenarioAssert(p.commercial?.protection==='respect-explicit' && exact(p.commercial.distribution,['original-shares','effective-shares','protect-specific'])
    && exact(p.margins?.distribution,['sales-weighted-cost-change','protect-specific-margins'])
    && p.receipts?.commercialBudget==='fixed-unless-explicit-budget-operation' && p.receipts.assignment==='monthly-total'
    && p.receipts.gender==='needs-with-reserved-pending' && p.receipts.protection==='respect-explicit'
    && exact(p.receipts.policies,['preserve-manual','redistribute-unprotected'])
    && ['hold-original-external-amount','block-effective-change'].includes(p.accounting)
    && p.incompatibility==='reject-atomically' && p.pending==='preserve-backed-independent',
    'financial-policy','Políticas incompletas, desconocidas o incompatibles.');
}
export function validateScenarioOperationPolicy(action: ScenarioAction,p: ScenarioPlanningPolicies) {
  if ('policy' in action && action.policy) {
    const allowed=action.kind==='set-sales'||action.kind==='set-business-sales'?p.commercial.distribution:p.receipts.policies;
    scenarioAssert((allowed as readonly string[]).includes(action.policy),'operation-policy','La operación utiliza una política fuera del perfil explícito.');
  }
  if ('costPolicy' in action && action.costPolicy)
    scenarioAssert(p.margins.distribution.includes(action.costPolicy),'operation-policy','Política monetaria de costo no incluida en el perfil.');
  if ('marginPolicy' in action && action.marginPolicy)
    scenarioAssert(p.margins.distribution.includes(action.marginPolicy),'operation-policy','Política de margen no incluida en el perfil.');
}
