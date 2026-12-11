import type { PlanningHistoricalAdapterContract, PlanningModelIdentity } from './planning-data-model';
import type { ScenarioReadonly, ScenarioScope } from './planning-scenario-model';
import type { ScenarioInventoryField } from './planning-scenario-inventory-model';
import type { GtcHistoryFilters } from './gtc-history-model';
import type { MonthlyGridRow } from './monthly-planning-grid';
import type { TbxFinancialCell } from './planning-tbx-presentation';
import type { TbxCommercialHorizon, TbxCommercialReconciliation } from './planning-tbx-commercial';
import type { TbxInventoryProjection, TbxInventoryTargetDays } from './planning-tbx-inventory';
import type { PlanningTbxBundle, TbxRead } from './planning-tbx-model';

/** A source boundary, not a fabricated legacy scenario or an applied financial session. */
export const TBX_FINANCIAL_ORIGINALS_CONTRACT = 'tbx-direct-financial-originals-v1';
export type FinancialOriginalField = ScenarioInventoryField | 'sales' | 'margin' | 'variation'
  | 'accounting-margin' | 'financial-days' | 'coverage-days' | 'gmroi' | 'stock-target' | 'gap';
export type FinancialOriginalBasis = 'observed' | 'calculated' | 'estimated' | 'projected'
  | 'mixed' | 'assumed' | 'missing' | 'incompatible';
export interface FinancialOriginalInput {
  /** Calculation input. The lossless display cell and original raw records remain separate. */
  value: number | null;
  basis: FinancialOriginalBasis;
  conditional: true;
  reason: string;
}
export interface PlanningFinancialOriginalSource {
  contract: typeof TBX_FINANCIAL_ORIGINALS_CONTRACT;
  identity: PlanningModelIdentity;
  context: PlanningTbxBundle['context'];
  sourceKey: string;
  financialIdentity: string;
  revisions: Record<TbxRead, string>;
  policies: Readonly<Record<string, string>>;
  unit: 'MMCLP';
  unitValidation: 'conditional-clp';
  historical: PlanningHistoricalAdapterContract;
  /** Original rows, nulls, duplicates, signs and raw units; never inferred movements. */
  direct: PlanningTbxBundle;
  unattributedRowIndices: Record<TbxRead, number[]>;
  capabilities: { read: true; prepareOriginals: true; edit: false; applyFinancial: false };
}
export interface PlanningFinancialOriginalValidity {
  checkedAt: string;
  expiresAt: string;
}
export interface PlanningFinancialScopeOriginals {
  contract: typeof TBX_FINANCIAL_ORIGINALS_CONTRACT;
  key: string;
  sourceIdentity: string;
  identity: PlanningModelIdentity;
  context: PlanningTbxBundle['context'];
  selection: GtcHistoryFilters;
  /** Unclassified scopes stay observable; they are not invented editable classifications. */
  planningScope: ScenarioScope | null;
  targetDays: TbxInventoryTargetDays;
  rows: MonthlyGridRow[];
  months: Array<{
    year: number;
    month: number;
    cells: Partial<Record<FinancialOriginalField, TbxFinancialCell>>;
    inputs: Partial<Record<FinancialOriginalField, FinancialOriginalInput>>;
  }>;
  commercialHorizon: TbxCommercialHorizon;
  inventoryProjection: TbxInventoryProjection;
  /** Signed balances remain independent controls; this is not an allocation ledger. */
  reconciliation: TbxCommercialReconciliation;
  conflicts: Array<{month:number;level:'general'|'gender'|'general-vs-genders';gender:string|null;metric:'sales'|'cost';difference:number}>;
  interlevelState: 'independent-unreconciled';
  accountingState: 'pending-independent-component';
  editable: false;
}
/** Plain immutable data can be transferred to the existing Worker without copying functions. */
export interface PlanningFinancialOriginalPacket {
  source: ScenarioReadonly<PlanningFinancialOriginalSource>;
  validity: Readonly<PlanningFinancialOriginalValidity>;
  scopes: readonly ScenarioReadonly<PlanningFinancialScopeOriginals>[];
}
