/** Runtime namespace, separate from financial revisions and freshness leases. */
export type PlanningDataModel = 'current' | 'tbx' | 'hybrid';
export interface PlanningModelIdentity { readonly model:PlanningDataModel; readonly permissionScope:string }
export const PLANNING_DATA_MODELS = Object.freeze({current:'Modelo actual',tbx:'Modelo TBX',hybrid:'Modelo híbrido'});
export const CURRENT_PLANNING_MODEL:PlanningModelIdentity = Object.freeze({model:'current',permissionScope:'browser-session'});
export const AVAILABLE_PLANNING_MODELS:readonly PlanningDataModel[] = Object.freeze(['current','hybrid']);
/** Hybrid starts with the current sources; only its mutable planning namespace differs. */
export const usesCurrentPlanningSources = (model:PlanningDataModel):boolean => model==='current'||model==='hybrid';
export function planningModelIdentity(value:PlanningModelIdentity=CURRENT_PLANNING_MODEL):PlanningModelIdentity {
  if(!['current','tbx','hybrid'].includes(value.model)||!value.permissionScope||/[@\s]/.test(value.permissionScope))
    throw Error('Identidad de modelo o ámbito opaco de permisos inválido.');
  return Object.freeze({model:value.model,permissionScope:value.permissionScope});
}
export function planningModelKey(identity:PlanningModelIdentity,financialKey:string):string {
  const value=planningModelIdentity(identity);return JSON.stringify([value.model,value.permissionScope,financialKey]);
}
export function assertCurrentPlanningReader(identity:PlanningModelIdentity):void {
  if(!usesCurrentPlanningSources(identity.model))throw Error('Modelo TBX: lectores históricos todavía no disponibles.');
}
/** A future adapter must establish its own observed history, never fabricate H4.2C responses. */
export interface PlanningHistoricalAdapterContract {
  readonly model:PlanningDataModel;
  readonly context:Readonly<{brand:string;className:string;year:number}>;
  readonly revisions:Readonly<Record<string,string>>;
  readonly validity:Readonly<{checkedAt:string;expiresAt:string}>;
  readonly provenance:readonly string[];
  readonly monetaryUnit:'unconfirmed'|'CLP'|'MM_CLP';
  readonly availability:'available'|'conditional'|'missing'|'incompatible';
  readonly capabilities:Readonly<{observedHistory:boolean;compatibleClosing:boolean;completeAdjustments:boolean}>;
}
export type PlanningHistoricalBoundary =
  | {readonly model:'current'|'hybrid';readonly contract:'h4.2c-toolbox';readonly state:'existing-reader'}
  | {readonly model:'tbx';readonly contract:'direct-history';readonly state:'adapter-required';readonly editable:false;readonly reason:string};
export function planningHistoricalBoundary(model:PlanningDataModel):PlanningHistoricalBoundary {
  return model!=='tbx'?Object.freeze({model,contract:'h4.2c-toolbox',state:'existing-reader'}):
    Object.freeze({model,contract:'direct-history',state:'adapter-required',editable:false,
      reason:'Pendientes: lectores, unidades, cierre compatible, ajustes y transición histórica. No hay trayectoria TBX.'});
}

/** Transport-neutral observations. A proposed conversion is never an observed financial value. */
export interface PlanningHistoricalValue {
  readonly rawValue:string|null;
  readonly rawUnit:string;
  readonly financialValue:number|null;
  readonly status:'available'|'validated'|'conditional'|'missing'|'incompatible'|'projected';
  readonly table:string;
  readonly revision:string;
  readonly dimensions:Readonly<Record<string,string|number|null>>;
  readonly sourceRecords:number;
  readonly knownRecords:number;
  readonly nullRecords:number;
  readonly universeId:string;
  readonly conversionPolicyId:string|null;
  readonly signPolicyId:string|null;
  readonly partial:boolean;
  readonly reason:string|null;
}
/** Future adapter boundary only. No TBX bundle is constructed or projected in F.10.2. */
export interface PlanningHistoricalBundle {
  readonly identity:PlanningModelIdentity;
  readonly contract:PlanningHistoricalAdapterContract;
  readonly sourceKey:string;
  readonly adapterVersion:string;
  readonly requestedYears:readonly number[];
  readonly policyRevisions:Readonly<{unit:string;valuation:string;businessMapping:string;periodCutoff:string}>;
  readonly commonDependencies:readonly Readonly<{component:string;sourceKey:string;revision:string;provenance:string}>[];
  readonly catalog:readonly Readonly<{gender:string|null;type:string|null;collection:string|null}>[];
  readonly points:readonly Readonly<{year:number;month:number;gender:string|null;type:string|null;collection:string|null;
    channel:string|null;metric:'sales'|'cost'|'receipts'|'opening'|'closing'|'adjustments';value:PlanningHistoricalValue}>[];
  readonly unattributedBalances:readonly PlanningHistoricalValue[];
  readonly capabilities:Readonly<{read:boolean;compare:boolean;project:boolean;edit:boolean;applyFinancial:boolean}>;
}

/** Read-only original package registration; it is not a fabricated financial session. */
export interface PlanningHistoricalPackage {
 readonly model:PlanningDataModel;readonly identity:PlanningModelIdentity;
 readonly context:Readonly<{brand:string;className:string;year:number}>;
 readonly sourceKey:string;readonly checkedAt:string;readonly expiresAt:string;
}
