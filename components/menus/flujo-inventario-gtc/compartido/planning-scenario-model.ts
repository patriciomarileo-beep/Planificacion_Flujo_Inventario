import type { TbxScenarioState } from './planning-tbx-scenario-model';
import type { HybridScenarioTexts } from './planning-hybrid-text';
import type { ScenarioReceiptAction } from './planning-scenario-receipts-model';
import type { ScenarioAffected, ScenarioCommercialProtection, ScenarioMarginPolicy, ScenarioProtectionField } from './planning-scenario-commercial-operations-model';
import type { ScenarioIndicatorStateModel } from './planning-scenario-indicators-model';
import type { ScenarioInventoryState } from './planning-scenario-inventory-model';
import type { ScenarioBusinessState } from './planning-scenario-business-model';
import type { ScenarioCommercialState } from './planning-scenario-commercial-model';
import type { JointCommercialDistribution } from './intermediate-commercial-distribution';
import type { IntermediateScopePresentation, IntermediateIndicator } from './intermediate-planning-adapter';
import type { ToolboxSalesResponse } from '../../../../lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales';
import type { GtcHistoryFilters } from './gtc-history-model';

/** Shadow-only contracts. Nothing in the productive presentation imports these modules. */
export type ScenarioReadonly<T> = T extends object ? { readonly [K in keyof T]: ScenarioReadonly<T[K]> } : T;
export interface ScenarioContext { brand: string; className: string; year: 2026 }
export interface ScenarioRevisions { snapshot: string; toolbox: string; commercial: string }
export interface ScenarioIdentity extends ScenarioContext {
  datasetId: string; revisions: ScenarioRevisions; key: string;
}
export interface PlanningScenarioInput {
  context: ScenarioContext;
  datasetId: string;
  expectedDatasetId: string;
  revisions: ScenarioRevisions;
  expectedRevisions: ScenarioRevisions;
  commercial: JointCommercialDistribution;
  totals: ToolboxSalesResponse;
  /** Lossless optional original business dimension. No effective business matrix is produced. */
  businesses?: ToolboxSalesResponse;
  readScope: (scope: GtcHistoryFilters) => IntermediateScopePresentation;
  state: 'ready' | 'loading' | 'error';
  error?: string | null;
}
export interface ScenarioSalesPoint {
  id: string;
  gender: string | null;
  type: string | null;
  original: number | null;
  effective: number | null;
  /** Exact movement in the existing 9-decimal GT ledger; null is not zero. */
  delta: string | null;
  originalLedger: string | null;
  effectiveLedger: string | null;
  /** Existing source boundary conversion, including its explicit sub-quantum adjustment. */
  sourceBoundary: { original: string; value: string; difference: string } | null;
  modification: 'original' | 'direct' | 'distributed' | 'consolidated' | 'restored';
  operationId: string | null;
  protected: boolean;
  availability: 'available' | 'pending';
  partial: boolean;
  provisional: boolean;
  provenance: string;
  originalProvenance: string;
  reason: string | null;
  revision: string;
  /** Original presentation metadata, including commercial membership and financial limitations. */
  presentation: IntermediateIndicator | null;
}
export interface ScenarioMonth {
  month: number;
  editable: boolean;
  editabilityReason: string;
  general: ScenarioSalesPoint;
  genders: ScenarioSalesPoint[];
  groups: ScenarioSalesPoint[];
  unassignedSales: string | null;
  pendingIds: string[];
}
export type ScenarioPolicy = 'original-shares' | 'effective-shares' | 'protect-specific';
export type ScenarioScope = { kind: 'general' } | { kind: 'gender'; gender: string } | { kind: 'type'; gender: string; type: string };
export type ScenarioAction = ScenarioReceiptAction
  | { kind: 'set-sales'; month: number; scope: ScenarioScope; value: string; policy?: ScenarioPolicy }
  | { kind: 'set-cost'; month: number; scope: ScenarioScope; value: string; costPolicy?: ScenarioMarginPolicy }
  | { kind: 'set-business-cost'; month: number; scope: ScenarioScope; businessId: string; value: string; costPolicy?: ScenarioMarginPolicy }
  | { kind: 'set-margin'; month: number; scope: ScenarioScope; value: string; marginPolicy?: ScenarioMarginPolicy }
  | { kind: 'set-business-sales'; month: number; scope: ScenarioScope; businessId: string; value: string; policy?: ScenarioPolicy }
  | { kind: 'set-business-margin'; month: number; scope: ScenarioScope; businessId: string; value: string; marginPolicy?: ScenarioMarginPolicy }
  | { kind: 'protect-commercial'; month: number; scope: ScenarioScope; businessId?: string; field: ScenarioProtectionField; value: boolean }
  | { kind: 'protect'; month: number; gender: string; type: string; value: boolean }
  | { kind: 'restore-cell'; month: number; gender: string; type: string }
  | { kind: 'restore-cost'; month: number; scope: ScenarioScope; businessId?: string; replayDependents?: boolean }
  | { kind: 'restore-operation'; operationId: string; replayDependents?: boolean }
  | { kind: 'undo-last' }
  | { kind: 'restore-month'; month: number }
  | { kind: 'restore-all' };
export interface ScenarioCommand {
  id: string;
  scenarioKey: string;
  expectedVersion: number;
  action: ScenarioAction;
}
export interface ScenarioOperation {
  command: ScenarioCommand;
  active: boolean;
  affected: ScenarioAffected[];
}
export interface PlanningScenario {
  /** Optional Hybrid-only representation. Absent in legacy checkpoints and other models. */
  hybridTexts?: HybridScenarioTexts;
  mode: 'shadow';
  unit: 'MMCLP';
  identity: ScenarioIdentity;
  version: number;
  /** Full content binding, separate from the caller's dataset label. */
  sourceIdentity: string;
  originals: { commercial: JointCommercialDistribution | null; totals: ToolboxSalesResponse | null; businesses: ToolboxSalesResponse | null; months: ScenarioMonth[] };
  months: ScenarioMonth[];
  operations: ScenarioOperation[];
  /** Direct TBX originals and evaluated views; legacy inventory sources remain absent. */
  tbx?:TbxScenarioState;
  /** Explicit shadow constraints; never a separate scenario or a productive default. */
  commercialProtections?: ScenarioCommercialProtection[];
  /** Opt-in commercial sidecar. Inventory, Businesses and financial indicators remain unevaluated. */
  commerce?: ScenarioCommercialState;
  /** Effective commercial Businesses; not a completed financial/inventory evaluation. */
  businessDistribution?: ScenarioBusinessState;
  /** Shadow flow only; publication and financial indicators remain blocked. */
  inventory?: ScenarioInventoryState;
  /** Shadow financial indicators; accounting decisions/publication remain blocked. */
  indicators?: ScenarioIndicatorStateModel;
  derived: {
    state: 'original-only' | 'pending-recalculation';
    dirtyMonths: number[];
    costs: null; margins: null; inventory: null; businesses: null;
    reason: string;
  };
}
export type FrozenPlanningScenario = ScenarioReadonly<PlanningScenario>;
export type ScenarioResult = { ok: true; scenario: FrozenPlanningScenario }
  | { ok: false; scenario: FrozenPlanningScenario; code: string; reason: string };
export class PlanningScenarioError extends Error {
  readonly code: string;
  constructor(code: string, message: string) { super(message); this.code = code; this.name = 'PlanningScenarioError'; }
}
export function scenarioAssert(condition: unknown, code: string, reason: string): asserts condition {
  if (!condition) throw new PlanningScenarioError(code, reason);
}
const frozenPlainGraphs=new WeakSet<object>();
export const isFrozenScenarioData=(value:object)=>frozenPlainGraphs.has(value);
/** Reused source aliases are traversed once. Only fully frozen plain data earns reusable proof. */
export function freezeScenario<T>(value: T): ScenarioReadonly<T> {
  const active=new WeakSet<object>(),visited=new WeakMap<object,boolean>();
  const freeze=(item:unknown):boolean=>{
    if(item===null||typeof item!=='object')return typeof item!=='function';
    if(frozenPlainGraphs.has(item))return true;
    if(active.has(item))return false;
    const held=visited.get(item);if(held!==undefined)return held;
    active.add(item);
    let plain=[Object.prototype,Array.prototype,null].includes(Object.getPrototypeOf(item));
    for(const key of Reflect.ownKeys(item)){
      const d=Object.getOwnPropertyDescriptor(item,key)!;
      if(Array.isArray(item)&&key==='length')continue;
      if(typeof key!=='string'||!d.enumerable||!('value'in d)){plain=false;continue;}
      plain=freeze(d.value)&&plain;
    }
    Object.freeze(item);active.delete(item);visited.set(item,plain);
    if(plain)frozenPlainGraphs.add(item);
    return plain;
  };
  freeze(value);return value as ScenarioReadonly<T>;
}
export function scenarioCanonical(value: unknown): string {
  if (value === undefined) return 'null';
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(scenarioCanonical).join(',') + ']';
  return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + scenarioCanonical((value as Record<string, unknown>)[k])).join(',') + '}';
}
