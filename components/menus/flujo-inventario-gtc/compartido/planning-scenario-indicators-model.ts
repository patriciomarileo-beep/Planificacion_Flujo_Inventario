import type { MonthlyValueCell } from './monthly-planning-grid';
import type { ScenarioScope } from './planning-scenario-model';
import type { PlanningPeriod } from './semester-totals';
import type { GtcCatalog } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import type { ToolboxSalesResponse } from '../../../../lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales';
import type { AccountingMarginResponse } from '../../../../lib/menus/flujo-inventario/planificacion/inventory-accounting-margin';
import type { CoverageBudget, auxiliaryCoverageCosts } from './coverage-cost-horizon';

export const SCENARIO_INDICATOR_IDS = ['financial-days','coverage-days','gmroi','variation','stock-target','stock-gap'] as const;
export type ScenarioIndicatorId = typeof SCENARIO_INDICATOR_IDS[number];
export type ScenarioIndicatorPeriod = { kind:'month'; month:number } | { kind:'period'; period:PlanningPeriod };
export type ScenarioIndicatorState = 'calculated-compatible'|'backed-partial'|'preexisting-pending'|'new-dependency-pending'|'pending-policy'|'incompatible';
export interface ScenarioIndicatorAudit {
  formula:string;
  numerator:number|string|null; denominator:number|string|null;
  ids:string[];
  detail:unknown;
}
export interface ScenarioIndicatorPoint {
  key:string; scope:ScenarioScope; id:ScenarioIndicatorId; period:ScenarioIndicatorPeriod;
  value:number|null; unit:string;
  availability:MonthlyValueCell['availability']; partial:boolean; provisional:boolean;
  provenance:string; reason:string|null;
  classification:ScenarioIndicatorState;
  cell:MonthlyValueCell;
  audit:ScenarioIndicatorAudit;
  sensitivity?: { kind:'hold-original-accounting-amount'; approval:'pending'; value:number|null; audit:ScenarioIndicatorAudit; reason:string };
}
export interface ScenarioIndicatorSource {
  catalog:GtcCatalog;
  budget:CoverageBudget|null;
  accounting:AccountingMarginResponse|null;
  reference:ToolboxSalesResponse|null;
  horizon:ReturnType<typeof auxiliaryCoverageCosts>|null;
  now:number;
}
export interface ScenarioIndicatorStateModel {
  sourceIdentity:string;
  source:ScenarioIndicatorSource;
  originals:ScenarioIndicatorPoint[];
  points:ScenarioIndicatorPoint[];
  originalFingerprint:string;
  fingerprint:string;
  recalculations:number;
}
export const indicatorScopeId=(s:ScenarioScope)=>s.kind==='general'?'general':JSON.stringify([s.gender,s.kind==='type'?s.type:null]);
export const indicatorKey=(scope:ScenarioScope,id:ScenarioIndicatorId,period:ScenarioIndicatorPeriod)=>JSON.stringify([indicatorScopeId(scope),id,period.kind,period.kind==='month'?period.month:period.period]);
export const indicatorPeriods=():ScenarioIndicatorPeriod[]=>[
  ...Array.from({length:12},(_,i)=>({kind:'month' as const,month:i+1})),
  ...([1,2,'year'] as const).map(period=>({kind:'period' as const,period}))
];
