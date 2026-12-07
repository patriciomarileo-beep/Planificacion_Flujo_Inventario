import type { ScenarioReadonly } from './planning-scenario-model';
import type { IntermediateIndicatorUniverse } from './intermediate-planning-adapter';
import type { PlanningPeriod } from './semester-totals';

export interface ScenarioCommercialPoint {
  id: string; gender: string | null; type: string | null;
  sales: number | null; cost: number | null; marginAmount: number | null; marginPercent: number | null;
  salesLedger: string | null; costLedger: string | null;
  /** Calculation assumption; may remain defined when sales are zero and the displayed ratio is not calculable. */
  marginBasis: number | null;
  salesIds: string[]; costIds: string[];
  partial: boolean; provisional: boolean; provenance: string; reason: string | null;
  manualMargin: boolean; operationId: string | null;
  costBoundary: { original: string; value: string; difference: string } | null;
}
export interface ScenarioCommercialMonth {
  month: number; groups: ScenarioCommercialPoint[]; genders: ScenarioCommercialPoint[]; general: ScenarioCommercialPoint;
  unassignedSales: string | null; unassignedCost: string | null;
}
export interface ScenarioCommercialPeriod {
  id: string; period: PlanningPeriod; sales: number | null; cost: number | null; marginAmount: number | null; marginPercent: number | null;
  partial: boolean; provisional: boolean; provenance: string; reason: string | null;
  universe: IntermediateIndicatorUniverse | null; compatible: boolean;
}
export interface ScenarioAccountingReference {
  context: { brand: string; className: string; year: 2026 };
  toolboxRevision: string; provenance: string; original: unknown;
}
export interface ScenarioGeneralCommercialReference {
  context: { brand: string; className: string; year: 2026 };
  sourceIdentity: string; toolboxRevision: string; snapshotRevision: string; revision: string;
  months: Array<{ month: number; sales: number | null; cost: number | null; provenance: string; partial: boolean }>;
}
export interface ScenarioCommercialState {
  sourceIdentity: string;
  originals: { months: ScenarioCommercialMonth[]; periods: ScenarioCommercialPeriod[];
    accountingReference: ScenarioAccountingReference | null; generalReference: ScenarioGeneralCommercialReference | null };
  months: ScenarioCommercialMonth[];
  dirtyMonths: number[];
}
export type FrozenScenarioCommercialPoint = ScenarioReadonly<ScenarioCommercialPoint>;
