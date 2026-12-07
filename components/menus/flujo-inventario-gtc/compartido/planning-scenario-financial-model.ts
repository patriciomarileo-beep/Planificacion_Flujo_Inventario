import type { FrozenPlanningScenario, ScenarioReadonly } from './planning-scenario-model';
import type { ScenarioPlanningPolicies } from './planning-scenario-policies';
import type { ScenarioDraftToken, ScenarioIssue } from './planning-scenario-session-model';
import type { ScenarioIndicatorPeriod } from './planning-scenario-indicators-model';

export type ScenarioFinancialAvailability = 'available'|'backed-partial'|'original-pending'|'derived-pending';
export interface ScenarioFinancialPending {
  path: string; state: Exclude<ScenarioFinancialAvailability,'available'>; reason: string;
}
export interface ScenarioAccountingEvaluation {
  period: ScenarioIndicatorPeriod;
  originalAmount: number|null; effectiveSales: number|null; percent: number|null;
  cumulativeAmount: number|null; gmroi: number|null;
  policy: ScenarioPlanningPolicies['accounting']; provisional: true; provenance: string; reason: string|null;
}
export interface ScenarioFinancialSnapshot {
  mode: 'evaluated-financial-memory'; scenarioKey: string; scenarioVersion: number; baseAppliedVersion: number;
  /** One global immutable financial view. The legacy operation checkpoint remains unmodified. */
  scenario: FrozenPlanningScenario;
  policies: ScenarioReadonly<ScenarioPlanningPolicies>;
  accounting: readonly ScenarioReadonly<ScenarioAccountingEvaluation>[];
  pending: readonly ScenarioFinancialPending[];
  checks: { replayedOperations: number; budgetMonths: number; inventoryPoints: number; periods: number; indicators: number };
}
export interface ScenarioFinancialValidation {
  canApply: boolean; issues: readonly ScenarioIssue[]; token: ScenarioDraftToken;
  snapshot: ScenarioReadonly<ScenarioFinancialSnapshot>|null;
}
