import type { ScenarioScope } from './planning-scenario-model';

/** All policies are simulation contracts, never implicit productive defaults. */
export type ScenarioReceiptPolicy = 'preserve-manual' | 'redistribute-unprotected';
export interface ScenarioReceiptTarget {
  month: number; scope: ScenarioScope; value: string; operationId: string;
}
export interface ScenarioReceiptProtection { month: number; scope: ScenarioScope; target: string; operationId: string }
export interface ScenarioReceiptPlan {
  budgets: Array<{ month: number; value: string; operationId: string }>;
  targets: ScenarioReceiptTarget[];
  protections: ScenarioReceiptProtection[];
  derivations: Array<{ month: number; scope: ScenarioScope; operationId: string; value: string; targetDays: number;
    derivedReceipts: number; targetClosing: number; dailyCost: number; formula: string }>;
  released: Array<{ operationId: string; releasedBy: string }>;
}
export type ScenarioReceiptAction =
  | { kind: 'set-receipt-budget'; month: number; value: string; policy: ScenarioReceiptPolicy }
  | { kind: 'set-receipt-assignment'; month: number; scope: Exclude<ScenarioScope, { kind: 'general' }>;
      value: string; semantics: 'total'; policy: ScenarioReceiptPolicy }
  | { kind: 'protect-receipts'; month: number; scope: ScenarioScope; value: boolean }
  | { kind: 'set-receipts-from-financial-days'; month: number; scope: ScenarioScope; value: string; policy: ScenarioReceiptPolicy };
export const isScenarioReceiptAction = (action: { kind: string }) =>
  ['set-receipt-budget', 'set-receipt-assignment', 'protect-receipts', 'set-receipts-from-financial-days'].includes(action.kind);
