import type { IntermediateBusinessDistribution, BusinessReconciliation } from './intermediate-business-distribution-model';
import type { PlanningPeriod } from './semester-totals';

export interface ScenarioBusinessValue {
  /** Effective operation metadata; originals remain lossless. */
  operationId?: string;
  salesOperationId?: string;
  marginOperationId?: string;
  /** Active direct cost assumption; values remain in the same effective cell. */
  costOperationId?: string;
  marginBasis?: number | null;
  sales: number | null; cost: number | null; margin: number | null; marginAmount: number | null;
  partial: boolean; provenance: string; reason: string | null;
  includedSalesGT: string[]; includedCostGT: string[];
  source: 'observed' | 'official' | 'attributed' | 'mixed' | 'effective';
}
export interface ScenarioBusinessLine {
  id: string; originalName: string | null; label: string; warning: string | null;
  mapped: boolean; projectionBusiness: string | null;
  months: Array<{ month: number; value: ScenarioBusinessValue }>;
  periods: Array<{ period: PlanningPeriod; value: ScenarioBusinessValue }>;
}
export interface ScenarioBusinessScope {
  id: string; gender: string | null; type: string | null; lines: ScenarioBusinessLine[];
}
export interface ScenarioBusinessGT {
  id: string; month: number; salesLedger: string | null; costLedger: string | null;
}
export interface ScenarioBusinessCheck {
  month: number; scope: string; business: string | null; field: 'sales' | 'cost';
  check: BusinessReconciliation;
}
export interface ScenarioBusinessState {
  /** Months with first-class cell operations. Later GT edits must use their effective matrix. */
  manualMonths?: number[];
  sourceIdentity: string;
  originalMatrix: IntermediateBusinessDistribution;
  originals: { scopes: ScenarioBusinessScope[]; gt: ScenarioBusinessGT[]; historyRevision: string };
  scopes: ScenarioBusinessScope[];
  gt: ScenarioBusinessGT[];
  checks: ScenarioBusinessCheck[];
  /** Diagnostics of the last accepted commercial action, never an independent computation clock. */
  lastUpdatedGT: string[];
}
