import { freezeScenario, scenarioAssert } from './planning-scenario-model';
import type { ScenarioReadonly } from './planning-scenario-model';
import type { PlanningScenarioSession } from './planning-scenario-session-model';
import type { AccountingMarginResponse } from '../../../../lib/menus/flujo-inventario/planificacion/inventory-accounting-margin';
import type { ToolboxSalesResponse } from '../../../../lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales';

export type HybridRoyaltyCommercial = Pick<ToolboxSalesResponse, 'brand'|'className'|'year'|'table'|'cacheVersion'>;
/** Read-only source, independent of financial originals and their execution/lease metadata. */
export type HybridRoyaltySnapshot = ScenarioReadonly<{
  format: 'hybrid-royalty'; version: 1;
  context: {brand:string;className:string;year:number}; permissionScope:string;
  amountUnit: 'MMCLP'; columnUnit: 'signed-percent';
  expectedToolboxVersion: string; commercial: HybridRoyaltyCommercial;
  source: AccountingMarginResponse|null; issue:string|null;
}>;
function revision(value?:string|null):string|null {
  try {const key=value?JSON.parse(value).toolbox:null;return typeof key==='string'&&key?key:null;}catch{return null;}
}
export function compatibleHybridRoyalty(context:HybridRoyaltySnapshot['context'], commercial:HybridRoyaltyCommercial|null,
  source:ScenarioReadonly<AccountingMarginResponse>|null, expected?:string):boolean {
  const matches=(v:HybridRoyaltySnapshot['context']|null)=>v?.brand===context.brand&&v?.className===context.className&&v?.year===context.year;
  const key=revision(expected??commercial?.cacheVersion);
  return !!source&&source.source==='bigquery'&&matches(source)&&matches(commercial)&&source.table===commercial?.table
    &&source.scenario===`${context.year}E`&&key!==null&&revision(source.cacheVersion)===key;
}
function owner(session:PlanningScenarioSession){
  const original=session.original,identity=original.inventory?.source.hybridFinancialPreparation?.identity;
  scenarioAssert(identity?.model==='hybrid','royalty-model','Royalty archivado corresponde únicamente al Híbrido.');
  const {brand,className,year}=original.identity, totals=original.originals.totals;
  scenarioAssert(totals,'royalty-commercial','Falta el control comercial de Royalty.');
  return {context:{brand,className,year},permissionScope:identity.permissionScope,
    expectedToolboxVersion:original.identity.revisions.toolbox,
    commercial:{brand:totals.brand,className:totals.className,year:totals.year,table:totals.table,cacheVersion:totals.cacheVersion}};
}
export function captureHybridRoyalty(session:PlanningScenarioSession, source:AccountingMarginResponse|null, issue:string|null=null):HybridRoyaltySnapshot {
  const basis=owner(session),compatible=compatibleHybridRoyalty(basis.context,basis.commercial,source,basis.expectedToolboxVersion);
  const captured=freezeScenario({format:'hybrid-royalty' as const,version:1 as const,...basis,amountUnit:'MMCLP' as const,columnUnit:'signed-percent' as const,
    source:compatible?structuredClone(source):null,issue:issue??(compatible?null:'Royalty pendiente: falta una respuesta del mismo contexto y revisión Toolbox de la hoja.')}) as HybridRoyaltySnapshot;
  validateHybridRoyalty(session,captured);return captured;
}
/** Bounded extension of the existing archive. Old checkpoints legitimately omit it. */
export function validateHybridRoyalty(session:PlanningScenarioSession, snapshot=session.hybridRoyalty):void {
  if(snapshot===undefined)return;
  const basis=owner(session),same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
  scenarioAssert(snapshot&&snapshot.format==='hybrid-royalty'&&snapshot.version===1&&snapshot.amountUnit==='MMCLP'&&snapshot.columnUnit==='signed-percent'
    &&same(snapshot.context,basis.context)&&snapshot.permissionScope===basis.permissionScope&&snapshot.expectedToolboxVersion===basis.expectedToolboxVersion
    &&same(snapshot.commercial,basis.commercial),'royalty-context','Royalty de otro contexto, revisión, unidad o permiso.');
  scenarioAssert(snapshot.issue===null||typeof snapshot.issue==='string'&&snapshot.issue.length<=4096,'royalty-format','Estado de Royalty inválido.');
  const source=snapshot.source;
  scenarioAssert(source===null||compatibleHybridRoyalty(basis.context,basis.commercial,source,basis.expectedToolboxVersion),'royalty-source','Royalty incompatible con la fuente comercial.');
  if(source){
    scenarioAssert(Array.isArray(source.months)&&source.months.length<=12&&new Set(source.months.map(p=>p.month)).size===source.months.length
      &&source.months.every(p=>Number.isInteger(p.month)&&p.month>=1&&p.month<=12&&(p.value===null||typeof p.value==='number'&&Number.isFinite(p.value))
        &&Number.isSafeInteger(p.records)&&p.records>=0&&(p.scenario==null||typeof p.scenario==='string')
        &&(p.executionDate==null||typeof p.executionDate==='string')&&(p.manual===undefined||typeof p.manual==='boolean')&&(p.derived===undefined||typeof p.derived==='boolean')),
      'royalty-months','Meses o importes de Royalty inválidos; NULL no equivale a cero.');
  }
  scenarioAssert(new TextEncoder().encode(JSON.stringify(snapshot)).length<=64*1024,'royalty-size','Fuente Royalty demasiado grande.');
}
/** Shallow extension: share the already deeply immutable financial graph, never copy it. */
export function withHybridRoyaltyCheckpoint(session:PlanningScenarioSession,snapshot?:HybridRoyaltySnapshot):PlanningScenarioSession {
  const own=session.hybridRoyalty??snapshot??captureHybridRoyalty(session,null);
  validateHybridRoyalty(session,own);
  return session.hybridRoyalty===own?session:freezeScenario({...session,hybridRoyalty:own}) as PlanningScenarioSession;
}
