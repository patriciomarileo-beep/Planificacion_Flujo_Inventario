import type { ScenarioScope } from './planning-scenario-model';

/** Explicit simulation policies, never productive defaults. */
export type ScenarioMarginPolicy = 'sales-weighted-cost-change' | 'protect-specific-margins';
export type ScenarioProtectionField = 'sales' | 'cost' | 'margin';
export interface ScenarioCommercialProtection {
  month: number;
  scope: ScenarioScope;
  /** Original line ID in this scope; never its visual label. */
  businessId?: string;
  projectionBusiness?: string | null;
  field: ScenarioProtectionField;
  target: number;
  ledger: string | null;
  operationId: string;
}
export interface ScenarioAffected {
  month: number;
  id: string;
  /** Validated original projection identity. Undefined means the entire GT. */
  businessId?: string | null;
}
