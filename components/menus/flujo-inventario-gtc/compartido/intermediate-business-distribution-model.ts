import type { ToolboxSalesResponse, ToolboxSalesFilters } from '../../../../lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales';
import type { JointCommercialDistribution } from './intermediate-commercial-distribution';

export const INTERMEDIATE_BUSINESS_METHOD = 'proportional-monthly-general-business-composition-v1';
export type BusinessAvailability = 'available' | 'pending' | 'not-calculable';
export interface BusinessDistributionRevisions {
  toolbox: string;
  commercial: string;
  snapshot: string;
}
export interface IntermediateBusinessInput {
  context: ToolboxSalesFilters;
  totals: ToolboxSalesResponse | null;
  detail: ToolboxSalesResponse | null;
  commercial: JointCommercialDistribution | null;
  /** Expected revisions from the parent's active sources, never from visible selection labels. */
  revisions: BusinessDistributionRevisions;
  state?: 'ready' | 'loading' | 'error';
  error?: string | null;
}
export interface BusinessReconciliation {
  expected: number | null;
  actual: number | null;
  difference: number | null;
  floatingTolerance: number;
  quantizationEnvelope: number;
  state: 'reconciled' | 'partial' | 'pending';
  reason: string | null;
}
export interface BusinessUniverse {
  allGT: string[];
  includedSalesGT: string[];
  includedCostGT: string[];
  pendingSalesGT: string[];
  pendingCostGT: string[];
}
export interface IntermediateBusinessRow {
  id: string;
  gender: string | null;
  type: string | null;
  business: string | null;
  month: number;
  sales: number | null;
  cost: number | null;
  margin: number | null;
  salesShare: number | null;
  costShare: number | null;
  availability: { sales: BusinessAvailability; cost: BusinessAvailability; margin: BusinessAvailability };
  reasons: { sales: string | null; cost: string | null; margin: string | null };
  partial: boolean;
  provisional: true;
  provenance: string;
  revision: string;
  universe: BusinessUniverse;
}
export interface IntermediateBusinessMonth {
  month: number;
  state: 'available' | 'partial' | 'pending';
  reason: string | null;
  origin: string | null;
  scenario: string | null;
  executionDate: string | null;
  rows: IntermediateBusinessRow[];
  universe: BusinessUniverse;
  provenance: string;
  /** Source amounts and declared unassigned amounts are preserved, not redistributed. */
  source: { sales: number | null; cost: number | null; unassignedSales: string | null; unassignedCost: string | null };
  rowsReconciliation: Array<{ id: string; sales: BusinessReconciliation; cost: BusinessReconciliation }>;
  columnsReconciliation: Array<{ business: string | null; sales: BusinessReconciliation; cost: BusinessReconciliation }>;
  reconciliation: { sales: BusinessReconciliation; cost: BusinessReconciliation };
}
export interface IntermediateBusinessDistribution {
  method: typeof INTERMEDIATE_BUSINESS_METHOD;
  context: ToolboxSalesFilters;
  revisions: BusinessDistributionRevisions;
  revision: string;
  state: 'ready' | 'partial' | 'pending' | 'loading' | 'error' | 'incompatible';
  reason: string | null;
  provisional: true;
  units: { sales: 'MMCLP'; cost: 'MMCLP'; margin: 'percent' };
  months: IntermediateBusinessMonth[];
}
