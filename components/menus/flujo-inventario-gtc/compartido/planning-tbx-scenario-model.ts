import type { PlanningFinancialOriginalPacket } from './planning-financial-originals';
import type { TbxFutureBudgetPlan } from './planning-tbx-replenishment';
import type { TbxInventoryTargetDays, TbxInventoryProjection } from './planning-tbx-inventory';
import type { ScenarioReceiptPlan } from './planning-scenario-receipts-model';
import type { GtcHistoryFilters } from './gtc-history-model';
import type { MonthlyGridRow } from './monthly-planning-grid';
import type { TbxCommercialHorizon } from './planning-tbx-commercial';

/** Direct-source sidecar in the existing scenario; no legacy snapshot, Toolbox or second session. */
export interface TbxScenarioState {
  contract:'tbx-planning-v1';
  packet:PlanningFinancialOriginalPacket;
  targetDays:TbxInventoryTargetDays;
  baseline:TbxFutureBudgetPlan;
  receipts:ScenarioReceiptPlan;
  funding:TbxFutureBudgetPlan;
  views:Array<{scope:GtcHistoryFilters;rows:MonthlyGridRow[];horizon:TbxCommercialHorizon;inventory:TbxInventoryProjection}>;
}
