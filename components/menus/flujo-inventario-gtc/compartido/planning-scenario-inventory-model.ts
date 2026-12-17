import type { ScenarioReceiptPlan } from './planning-scenario-receipts-model';
import type { InventoryMonth } from './demo-data';
import type { ReceiptScenarioAnchor } from './intermediate-receipt-anchor';
import type { JointCommercialDistribution } from './intermediate-commercial-distribution';
import type { JointReplenishment } from './intermediate-replenishment';
import type { ObservedPlanningSnapshot } from './observed-inventory-planning';
import type { HistoricalMeanReceiptProjection } from './general-receipt-forecast';
import type { ProjectionContext, SimulationInputs, ScenarioMonth } from './projection-model';
import type { ScenarioScope } from './planning-scenario-model';
import type { MonthlyValueCell } from './monthly-planning-grid';
import type { HybridFinancialPreparation } from './planning-hybrid-financial-preparation';

export type ScenarioInventoryField = 'opening' | 'receipts' | 'adjustments' | 'cost' | 'closing';
export interface ScenarioInventoryPoint {
  month: number;
  opening: number | null; receipts: number | null; adjustments: number | null; cost: number | null; closing: number | null;
  commercialCost: number | null;
  partial: boolean;
  availability: 'available' | 'partial' | 'pending' | 'infeasible';
  provenance: string;
  selectedIds: string[];
  financialIds: string[];
  excluded: Array<{ id: string; commercialCost: number | null; reason: string }>;
  /** Commercial cost outside the usable financial cohort; never added to its stock equation. */
  commercialMinusFinancialCost: number | null;
  identity: { state: 'reconciled' | 'pending'; difference: number | null; tolerance: number };
  continuity: { state: 'continuous' | 'cohort-changed' | 'pending'; difference: number | null; previousIds: string[] };
  /** Original cells remain lossless; candidate provenance is separate. */
  originalCells?: Partial<Record<ScenarioInventoryField, MonthlyValueCell>>;
}
export interface ScenarioInventoryScope { id: string; scope: ScenarioScope; months: ScenarioInventoryPoint[] }
export interface ScenarioInventorySource {
  /** Hybrid stages 1–2: independent evidence and unpublished stock-anchor candidate. */
  hybridFinancialPreparation?: HybridFinancialPreparation;
  snapshot: ObservedPlanningSnapshot;
  anchor: ReceiptScenarioAnchor;
  history: InventoryMonth[];
  forecast: HistoricalMeanReceiptProjection;
  generalContext: ProjectionContext;
  generalInputs: SimulationInputs;
  now: number;
}
export interface ScenarioInventoryState {
  policy: 'fixed-original-m2' | 'manual-effective-budget';
  /** Intentions inside the same candidate; effective amounts live in distribution/scopes. */
  receiptPlan?: ScenarioReceiptPlan;
  sourceIdentity: string;
  source: ScenarioInventorySource;
  originals: {
    distribution: JointReplenishment;
    general: ScenarioMonth[];
    scopes: ScenarioInventoryScope[];
  };
  /** Last evaluated engine input, bound by costFingerprint. Current sales remain in scenario.commerce. Never a Toolbox response. */
  engineCommercialInput: JointCommercialDistribution;
  distribution: JointReplenishment;
  general: ScenarioMonth[];
  scopes: ScenarioInventoryScope[];
  costFingerprint: string;
  recalculations: number;
  changedFinancialGT: Array<{ id: string; month: number; commercialDirect: boolean; fields: ScenarioInventoryField[] }>;
}
