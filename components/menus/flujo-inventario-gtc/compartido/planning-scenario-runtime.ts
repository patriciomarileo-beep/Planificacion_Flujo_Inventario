import { captureHybridRoyalty } from './hybrid-royalty-snapshot';
import type { HybridRoyaltySnapshot } from './hybrid-royalty-snapshot';
import type { AccountingMarginResponse } from '../../../../lib/menus/flujo-inventario/planificacion/inventory-accounting-margin';
import { shareHybridOriginalBaselines } from './planning-scenario-recovery-working-copy';
import { hybridSavedRuntimeEntry, hybridSavedGeneralRows } from './planning-hybrid-saved-entry';
import { compactHybridScenarioTexts, initialHybridScenarioTexts } from './planning-hybrid-text';
import { financialGraphEqual } from './planning-scenario-financial-integrity';
import type { HybridBrowserRecovery } from '../../../../lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-browser';
import { createTbxPlanningScenario } from './planning-tbx-scenario';
import { tbxScenarioView } from './planning-tbx-scenario-presentation';
import type { TbxInventoryTargetDays } from './planning-tbx-inventory';
import { deeplyImmutableFinancialData } from './planning-scenario-financial-integrity';
import { captureTbxFinancialOriginals, bindTbxFinancialOriginals, assertTbxOriginalValidity } from './planning-tbx-originals';
import type { TbxFinancialOriginals } from './planning-tbx-originals';
import type { PlanningTbxBundle } from './planning-tbx-model';
import type { PlanningHistoricalPackage } from './planning-data-model';
import { CURRENT_PLANNING_MODEL, planningModelIdentity, planningModelKey, assertCurrentPlanningReader } from './planning-data-model';
import type { PlanningModelIdentity, PlanningDataModel } from './planning-data-model';
import { resolvePlanningEditorNavigation } from './planning-scenario-editor';
import { createPlanningScenario } from './planning-scenario-source';
import { createPlanningRuntimeEditor } from './planning-scenario-editor';
import { effectivePlanningRuntimeRows, effectivePlanningRuntimeView } from './planning-scenario-runtime-presentation';
import { planningFinancialSummary } from './planning-financial-summary-model';
import { periodValueCell } from './planning-period-cell';
import { hybridFinancialCalendarActive } from './planning-hybrid-financial-calendar';
import type { PlanningRuntimeEditor } from './planning-scenario-editor';
import { attachPlanningScenarioCommercial } from './planning-scenario-commercial-source';
import { attachPlanningScenarioBusinesses } from './planning-scenario-business-source';
import { attachPlanningScenarioInventory } from './planning-scenario-inventory-source';
import { hybridReceiptRows } from './planning-hybrid-receipts';
import { attachPlanningScenarioIndicators } from './planning-scenario-indicators-source';
import { createPlanningScenarioSession } from './planning-scenario-session';
import { scenarioCanonical, freezeScenario } from './planning-scenario-model';
import type { PlanningScenarioInput, PlanningScenario } from './planning-scenario-model';
import type { PlanningScenarioSession } from './planning-scenario-session-model';
import type { ScenarioInventorySourceInput } from './planning-scenario-inventory-source';
import type { ScenarioIndicatorSourceInput } from './planning-scenario-indicators-source';
import type { IntermediateAdapterInput, createIntermediatePlanningAdapter } from './intermediate-planning-adapter';
import type { MonthlyGridCell, MonthlyGridRow, MonthlyValueCell } from './monthly-planning-grid';
import type { PlanningFinancialSummary } from './planning-financial-summary-model';
import { planningRuntimeValidity, planningRuntimeValidityCurrent } from './planning-scenario-runtime-identity';
import type { PlanningRuntimeValidity } from './planning-scenario-runtime-identity';

export type PlanningInventoryTargetDays = 30 | 60 | 90 | 120;
export const PLANNING_SCENARIO_READ_NOTICE = 'Escenario compartido experimental · Solo lectura; la edición se conserva en el modo normal.';
export interface PlanningRuntimeInput {
  input: PlanningScenarioInput;
  inventory: Omit<ScenarioInventorySourceInput, 'expectedScenarioKey'|'expectedCommercialSourceIdentity'|'readScope'>;
  indicators: Omit<ScenarioIndicatorSourceInput, 'expectedScenarioKey'|'expectedInventorySourceIdentity'>;
  adapter: ReturnType<typeof createIntermediatePlanningAdapter>;
  viewInput: IntermediateAdapterInput;
  generalMonths: Array<{month:number;sales:number|null;cost:number|null}>;
}
export const planningRuntimeContextKey=(context:{brand:string;className:string;year:number},identity:PlanningModelIdentity=CURRENT_PLANNING_MODEL)=>
  planningModelKey(identity,JSON.stringify([context.brand,context.className,context.year]));
export function planningScenarioReadEnabled(mode:string|undefined,allowTest:string|undefined,search:string,localMode?:string) {
  const requested=new URLSearchParams(search).get('escenarioV2');
  return (mode==='development'||allowTest==='true')&&['lectura','edicion'].includes(requested??(mode==='development'?localMode??'':''));
}
export function planningScenarioEditEnabled(mode:string|undefined,allowTest:string|undefined,search:string,localMode?:string) {
  const requested=new URLSearchParams(search).get('escenarioV2');
  return planningScenarioReadEnabled(mode,allowTest,search,localMode)&&(requested??(mode==='development'?localMode:''))==='edicion';
}
export const EXPERIMENTAL_PLANNING_POLICIES = {
  id:'v2-read-integration-provisional-v1',version:1,provisional:true,
  commercial:{distribution:['protect-specific'],protection:'respect-explicit'},
  margins:{distribution:['sales-weighted-cost-change','protect-specific-margins']},
  receipts:{commercialBudget:'fixed-unless-explicit-budget-operation',assignment:'monthly-total',
    gender:'needs-with-reserved-pending',protection:'respect-explicit',policies:['preserve-manual','redistribute-unprotected']},
  accounting:'hold-original-external-amount',incompatibility:'reject-atomically',pending:'preserve-backed-independent',
} as const;

/** Original source binding only. No policy is applied and no draft is published on initialization. */
export async function preparePlanningRuntime(source:PlanningRuntimeInput) {
  const start=performance.now(),{input,inventory,indicators}=source;
  source.adapter.captureImmutableOriginal();
  const r=await createPlanningScenario(input);if(!r.ok)throw Error(r.reason);
  const core=r.scenario;
  let original=await attachPlanningScenarioCommercial(core,input,indicators.accounting?{
    context:{...input.context,year:2026},toolboxRevision:input.revisions.toolbox,
    provenance:'Referencia contable original externa; sin política efectiva aplicada.',original:indicators.accounting,
  }:null,{
    context:{...input.context,year:2026},sourceIdentity:core.sourceIdentity,toolboxRevision:input.revisions.toolbox,
    snapshotRevision:input.revisions.snapshot,revision:scenarioCanonical([input.revisions,inventory.historyVersion]),
    months:source.generalMonths.map(p=>({...p,provenance:'Importes originales de la trayectoria general V2, sin sumar GT.',partial:p.sales===null||p.cost===null})),
  });
  original=await attachPlanningScenarioBusinesses(original,{snapshot:inventory.snapshot,now:inventory.now,
    expectedScenarioKey:original.identity.key,expectedCommercialSourceIdentity:original.commerce!.sourceIdentity});
  original=await attachPlanningScenarioInventory(original,{...inventory,readScope:input.readScope,
    expectedScenarioKey:original.identity.key,expectedCommercialSourceIdentity:original.commerce!.sourceIdentity});
  original=await attachPlanningScenarioIndicators(original,{...indicators,
    expectedScenarioKey:original.identity.key,expectedInventorySourceIdentity:original.inventory!.sourceIdentity});
  if(original.inventory?.source.hybridFinancialPreparation?.identity.model==='hybrid')
    original=shareHybridOriginalBaselines(freezeScenario(compactHybridScenarioTexts({...original,hybridTexts:initialHybridScenarioTexts(original.sourceIdentity)} as PlanningScenario)));
  const session=createPlanningScenarioSession(original,{
    scenarioKey:original.identity.key,sourceIdentity:original.sourceIdentity,revisions:original.identity.revisions,
    catalogRevision:scenarioCanonical([indicators.catalog.sourceModifiedAt,indicators.catalog.combinations]),
    financialSourceIdentity:original.commerce!.sourceIdentity,
  });
  return {session,adapter:source.adapter,viewInput:source.viewInput,initializationMs:performance.now()-start};
}
export type PlanningRuntimePrepared=Awaited<ReturnType<typeof preparePlanningRuntime>>;
export interface PlanningRuntimeEntry {
  hybridRoyalty?:HybridRoyaltySnapshot;
  session:PlanningRuntimePrepared['session'];adapter:PlanningRuntimePrepared['adapter'];
  viewInput:PlanningRuntimePrepared['viewInput']|null;initializationMs:number;
  direct?:{originals:TbxFinancialOriginals;targetDays:TbxInventoryTargetDays};
  binding?:Readonly<{identity:PlanningModelIdentity;context:string;source:string}>;
  key:string; general: {rows:MonthlyGridRow[];summary:PlanningFinancialSummary|null}|null;
  validity?:PlanningRuntimeValidity; sourceConflict?:string|null;
  saved?:{packet:HybridBrowserRecovery;editable:boolean;ready:boolean;authorized:boolean};
}
/** Cached originals are readable only while their original catalog and financial source remain fresh. */
export function planningRuntimeEntryCurrent(entry:PlanningRuntimeEntry|null|undefined,now=Date.now()):entry is PlanningRuntimeEntry {
  if(!entry)return false;
  if(entry.saved)return entry.saved.authorized&&entry.saved.editable&&entry.saved.ready&&!entry.sourceConflict&&!!entry.session.original.inventory&&!!entry.session.original.indicators;
  if(entry.direct){try{entry.direct.originals.validity();return !entry.sourceConflict;}catch{return false;}}
  const s=entry.session.original;
  return !entry.sourceConflict&&!!s.inventory&&!!s.indicators&&planningRuntimeValidityCurrent(entry.validity??
    planningRuntimeValidity(s.inventory.source.snapshot,s.indicators.source.catalog),now);
}
/** Last verified Hybrid results remain readable under the same authorization; this never grants editing. */
export function planningRuntimeEntryReadable(entry:PlanningRuntimeEntry|null|undefined,identity:PlanningModelIdentity,authorized:boolean,now=Date.now()):entry is PlanningRuntimeEntry {
  if(!entry||entry.binding?.identity.model!==identity.model||entry.binding.identity.permissionScope!==identity.permissionScope)return false;
  if(entry.saved)return identity.model==='hybrid'&&entry.saved.authorized&&entry.saved.ready&&!!entry.session.original.inventory&&!!entry.session.original.indicators;
  if(identity.model!=='hybrid')return planningRuntimeEntryCurrent(entry,now);
  return authorized&&!!entry&&entry.binding?.identity.model==='hybrid'&&entry.binding.identity.permissionScope===identity.permissionScope
    &&!!entry.session.original.inventory&&!!entry.session.original.indicators;
}
export function readOnlyPlanningCell(cell:MonthlyGridCell):MonthlyValueCell {
  if(cell.kind==='value')return cell;
  const p=cell.props,raw=String(p.value??'').trim();
  return {kind:'value',value:p.exactValue!==undefined?p.exactValue:raw===''?null:Number(raw),
    unit:p.unit,provenance:p.origin,status:p.status,availability:'provisional',focusable:true};
}
export function readOnlyPlanningRows(rows:MonthlyGridRow[]):MonthlyGridRow[] {
  return rows.map(r=>({...r,cells:r.cells.map(readOnlyPlanningCell),breakdown:r.breakdown?.map(b=>({...b,cells:b.cells.map(readOnlyPlanningCell)}))}));
}
/** Rebind only disclosure state. Financial values/provenance come from the registered source revision. */
export function planningRuntimeDisclosureRows(rows:MonthlyGridRow[],disclosures:{sales:boolean;margin:boolean;cost:boolean;toggle:(id:'sales'|'margin'|'cost')=>void}) {
  return rows.map(r=>['sales','margin','cost'].includes(r.id)&&r.breakdown?{...r,disclosure:{
    expanded:disclosures[r.id as 'sales'|'margin'|'cost'],onToggle:()=>disclosures.toggle(r.id as 'sales'|'margin'|'cost'),label:r.disclosure?.label??'Por negocio',
  }}:r);
}
export function createPlanningRuntimeRegistry(build=preparePlanningRuntime,identity:PlanningModelIdentity=CURRENT_PLANNING_MODEL,
  makeEditor:typeof createPlanningRuntimeEditor=createPlanningRuntimeEditor,originalClock=()=>Date.now(),authorized=()=>true) {
  const namespace=planningModelIdentity(identity);
  const contextOf=(entry:PlanningRuntimeEntry)=>entry.binding?.context??planningRuntimeContextKey(entry.session.original.identity,namespace);
  const storageKey=(key:string,scope=namespace)=>planningModelKey(scope,key);
  const entries=new Map<string,PlanningRuntimeEntry>(),pending=new Map<string,Promise<PlanningRuntimeEntry>>();
  const historical=new Map<string,PlanningHistoricalPackage>(),historicalPending=new Map<string,Promise<PlanningHistoricalPackage>>();
  const directOriginals=new Map<string,TbxFinancialOriginals>(),originalContexts=new Map<string,TbxFinancialOriginals>();
  const originalRequests=new Map<string,number>();
  let originalAliases=new WeakMap<object,Promise<TbxFinancialOriginals>>(),originalCaptures=0;
  const invalidateDirectOriginals=(reason:string)=>{directOriginals.forEach(entry=>entry.invalidate(reason));directOriginals.clear();originalContexts.clear();originalRequests.clear();originalAliases=new WeakMap();};
  let historicalEpoch=0,historicalLoads=0,historicalHits=0;
  const historicalKey=(context:{brand:string;className:string;year:number},scope:PlanningModelIdentity)=>{
    if(scope.permissionScope!==namespace.permissionScope)throw Error('Histórico de otro ámbito de permisos.');
    return planningRuntimeContextKey(context,scope);
  };
  const listeners=new Set<()=>void>(),editors=new Map<string,PlanningRuntimeEditor>();
  const activeSources=new Map<string,string|null>();
  const boundContexts=new Map<string,PlanningRuntimeEntry>();
  const savedEntries=new Map<string,PlanningRuntimeEntry>(),savedModes=new Set<string>(),initializingSaved=new Set<PlanningRuntimeEditor>();let savedEpoch=0;
  const syncSaved=(context:string)=>{const e=savedEntries.get(context);if(!e?.saved)return;
    e.saved.editable=e.saved.authorized&&e.saved.packet.recovery.editable;
    if(e.saved.authorized)e.sourceConflict=e.saved.editable?null:'La planificación archivada se conserva en solo lectura; revisa los permisos de edición o la compatibilidad financiera.';
    if(e.saved.editable&&e.saved.ready)editors.get(e.binding?.source??storageKey(e.key))?.resume();};
  // In-memory presentation intent only: never an applied financial result or a source revision.
  const inventoryTargets=new Map<string,PlanningInventoryTargetDays>();
  const targetKey=(context:{brand:string;className:string;year:number},scope:PlanningModelIdentity)=>{
    if(scope.permissionScope!==namespace.permissionScope)throw Error('Objetivo de otro ámbito de permisos.');
    if(!context.brand||!context.className||!Number.isInteger(context.year))throw Error('Contexto de objetivo inválido.');
    return planningRuntimeContextKey(context,scope);
  };
  const views=new WeakMap<object,Map<string,ReturnType<PlanningRuntimeEntry['adapter']['read']>>>();
  const notify=()=>listeners.forEach(fn=>fn());
  let attempts=0,completed=0,reads=0,readMs=0,maxReadMs=0;
  return {
    inventoryTarget(context:{brand:string;className:string;year:number},scope:PlanningModelIdentity=namespace):PlanningInventoryTargetDays {
      return inventoryTargets.get(targetKey(context,scope))??30;
    },
    setInventoryTarget(context:{brand:string;className:string;year:number},days:PlanningInventoryTargetDays,scope:PlanningModelIdentity=namespace) {
      const key=targetKey(context,scope);
      if(![30,60,90,120].includes(days))throw Error('Objetivo de inventario no admitido.');
      if((inventoryTargets.get(key)??30)===days)return;
      inventoryTargets.set(key,days);notify();
    },
    async prepareTbxOriginals(bundle:PlanningTbxBundle):Promise<TbxFinancialOriginals> {
      const identity=planningModelIdentity(bundle.identity);
      if(identity.model!=='tbx'||identity.permissionScope!==namespace.permissionScope)throw Error('Originales de otro modelo o ámbito de permisos.');
      assertTbxOriginalValidity(bundle,originalClock());
      const known=originalAliases.get(bundle);if(known){const entry=await known;entry.validity();return entry;}
      const context=historicalKey(bundle.context,identity),request=(originalRequests.get(context)??0)+1,epoch=historicalEpoch;
      originalRequests.set(context,request);
      const reusable=deeplyImmutableFinancialData(bundle);originalCaptures++;
      const task=captureTbxFinancialOriginals(bundle,originalClock).then(capture=>{
        if(epoch!==historicalEpoch||originalRequests.get(context)!==request)throw Error('Preparación de originales TBX obsoleta.');
        assertTbxOriginalValidity(capture.bundle,originalClock());
        const previous=originalContexts.get(context),key=capture.source.financialIdentity;
        if(previous&&Date.parse(capture.bundle.checkedAt)<Date.parse(previous.validitySnapshot().checkedAt))throw Error('Respuesta de originales TBX obsoleta.');
        let entry=directOriginals.get(key);
        if(entry)entry.renew(capture);else{entry=bindTbxFinancialOriginals(capture,originalClock);directOriginals.set(key,entry);}
        if(previous&&previous!==entry)previous.invalidate('Los originales o revisiones TBX cambiaron. El original anterior se conserva; no se trasladan escenarios ni borradores.');
        originalContexts.set(context,entry);
        return entry;
      });
      if(reusable)originalAliases.set(bundle,task);
      try{return await task;}catch(error){if(reusable)originalAliases.delete(bundle);throw error;}
    },
    financialOriginalStats:()=>({entries:directOriginals.size,captures:originalCaptures,contexts:originalContexts.size}),
    async readHistorical<T extends PlanningHistoricalPackage>(context:T['context'],scope:PlanningModelIdentity,load:()=>Promise<T>,force=false,cacheContract=''):Promise<T>{
      const cacheKey=(ctx:T['context'],identity:PlanningModelIdentity)=>cacheContract?JSON.stringify([historicalKey(ctx,identity),cacheContract]):historicalKey(ctx,identity);
      const index=cacheKey(context,scope),held=historical.get(index),running=historicalPending.get(index);
      if(running)return await running as T;
      if(!force&&held&&Date.parse(held.expiresAt)>Date.now()&&Date.now()-Date.parse(held.checkedAt)<30000){historicalHits++;return held as T;}
      const epoch=historicalEpoch;historicalLoads++;
      const task=load().then(result=>{
        if(epoch!==historicalEpoch)throw Error('Lectura histórica obsoleta por cambio de sesión o permisos.');
        if(result.model!==scope.model||result.identity.model!==scope.model||result.identity.permissionScope!==scope.permissionScope
          ||cacheKey(result.context,result.identity)!==index||!result.sourceKey||!Number.isFinite(Date.parse(result.checkedAt))
          ||Date.parse(result.checkedAt)>Date.now()+60000||Date.parse(result.checkedAt)>=Date.parse(result.expiresAt)||Date.parse(result.expiresAt)<=Date.now())throw Error('Paquete histórico de otro modelo, contexto, permisos o vigencia.');
        const original=freezeScenario(result) as T;historical.set(index,original);
        if(historical.size>12)historical.delete(historical.keys().next().value!);notify();return original;
      }).finally(()=>{if(historicalPending.get(index)===task)historicalPending.delete(index);});
      historicalPending.set(index,task);return await task;
    },
    invalidateHistorical(scope:PlanningModelIdentity){if(scope.permissionScope!==namespace.permissionScope)throw Error('Otro ámbito de permisos.');historicalEpoch++;historical.clear();historicalPending.clear();invalidateDirectOriginals('Originales TBX invalidados por sesión o permisos.');},
    historicalStats:()=>({entries:historical.size,pending:historicalPending.size,loads:historicalLoads,hits:historicalHits}),
    subscribe(fn:()=>void){listeners.add(fn);return()=>{listeners.delete(fn);};},
    activate:(context:string,key:string|null)=>activeSources.set(context,key===null?null:savedModes.has(context)?savedEntries.get(context)?.key??null:key),
    saved:(context:string)=>savedEntries.get(context)??null,
    denySaved(context:string,reason:string){const e=savedEntries.get(context);if(e?.saved){e.saved.authorized=false;e.saved.editable=false;e.sourceConflict=reason;activeSources.set(context,null);notify();}},
    savedSelected:(context:string)=>savedModes.has(context),
    selectSaved(context:string,value:boolean){if(namespace.model!=='hybrid')throw Error('Otro modelo.');if(value&&!savedEntries.has(context))throw Error('Planificación no recuperada.');
      if(value)savedModes.add(context);else savedModes.delete(context);activeSources.set(context,value?savedEntries.get(context)!.key:boundContexts.get(context)?.key??null);notify();},
    async installSaved(checkpoint:PlanningScenarioSession,packet:HybridBrowserRecovery,accept:()=>boolean=()=>true){
      const savedGeneration=savedEpoch;
      const context=planningRuntimeContextKey(checkpoint.original.identity,namespace),held=savedEntries.get(context);
      // An identical verified archive needs renewed authorization, not a second Worker and graph.
      if(namespace.model==='hybrid'&&packet.recovery.metadata.identity.model==='hybrid'&&packet.recovery.metadata.identity.permissionScope===namespace.permissionScope
        &&held?.saved&&held.session===checkpoint&&held.saved.packet.recovery.metadata.id===packet.recovery.metadata.id
        &&held.saved.packet.recovery.metadata.updatedAt===packet.recovery.metadata.updatedAt){
        if(!accept())throw Error('La recuperación quedó obsoleta; se conservan los cambios actuales.');
        held.saved.packet=packet;held.saved.authorized=true;held.saved.editable=packet.recovery.editable;syncSaved(context);notify();return held;
      }
      const entry=hybridSavedRuntimeEntry(checkpoint,packet,namespace);
      entry.binding=Object.freeze({identity:namespace,context,source:storageKey(entry.key)});
      const previous=savedEntries.get(context),previousEditor=previous?editors.get(storageKey(previous.key)):null;
      const editor=makeEditor(entry,EXPERIMENTAL_PLANNING_POLICIES,notify,undefined,()=>activeSources.get(context)===entry.key&&savedModes.has(context)&&planningRuntimeEntryCurrent(entry),()=>planningRuntimeEntryReadable(entry,namespace,authorized()));
      initializingSaved.add(editor);
      try{await editor.ready;}catch(error){editor.dispose();throw error;}finally{initializingSaved.delete(editor);}
      // A GET-validated read-only archive has its own current corporate authorization.
      // It does not require loading live complementary sources or grant editing access.
      if(savedGeneration!==savedEpoch||!accept()){editor.dispose();throw Error('La recuperación quedó obsoleta; se conservan los cambios actuales.');}
      entry.saved!.ready=true;savedEntries.set(context,entry);entries.set(storageKey(entry.key),entry);editors.set(storageKey(entry.key),editor);syncSaved(context);
      if(previous&&previous!==entry){previousEditor?.dispose();if(previous.key!==entry.key){entries.delete(storageKey(previous.key));editors.delete(storageKey(previous.key));}}
      notify();return entry;
    },
    bindRoyalty(context:string,source:AccountingMarginResponse|null,error:string|null=null){
      if(namespace.model!=='hybrid')return;
      const entry=boundContexts.get(context);if(!entry||entry.saved)return;
      let captured:HybridRoyaltySnapshot;
      try{captured=captureHybridRoyalty(entry.session,source,error);}
      catch{captured=captureHybridRoyalty(entry.session,null,'Royalty pendiente: la respuesta no supera las validaciones de compatibilidad; no equivale a cero.');}
      if(financialGraphEqual(entry.hybridRoyalty,captured))return;
      entry.hybridRoyalty=captured;notify();
    },
    retained:(context:string)=>boundContexts.get(context)??null,
    suspend(context:string,reason:string){
      const entry=boundContexts.get(context);activeSources.set(context,null);
      if(entry)entry.sourceConflict=reason;syncSaved(context);
      return entry??null;
    },
    observe(context:string,key:string,validity:PlanningRuntimeValidity,scope:PlanningModelIdentity=namespace){
      if(scope.permissionScope!==namespace.permissionScope)throw Error('Vigencia de otro ámbito de permisos.');
      const retained=boundContexts.get(context);
      if(retained&&retained.binding?.identity.model!==scope.model)throw Error('Vigencia de otro contexto financiero.');
      if(retained&&retained.key!==key){
        retained.sourceConflict='Los datos originales o sus revisiones cambiaron. Se conservan el aplicado y el borrador anteriores; no se trasladan a las nuevas fuentes. Recarga explícitamente para iniciar otra sesión.';
        activeSources.set(context,null);
        syncSaved(context);return {entry:retained,error:retained.sourceConflict};
      }
      const entry=retained??entries.get(storageKey(key,scope));
      if(!entry)return null;
      if(entry.binding?.source!==storageKey(key,scope)||contextOf(entry)!==context)throw Error('Vigencia de otro contexto financiero.');
      entry.validity=Object.freeze({...validity});entry.sourceConflict=null;
      boundContexts.set(context,entry);activeSources.set(context,savedModes.has(context)?savedEntries.get(context)?.key??null:key);syncSaved(context);
      if(namespace.model==='hybrid')editors.get(entry.binding?.source??storageKey(entry.key))?.resume?.();
      return {entry,error:null};
    },
    prepareTbxEditor(originals:TbxFinancialOriginals,targetDays:TbxInventoryTargetDays):PlanningRuntimeEntry{
      originals.validity();const scope=originals.source.identity;
      if(scope.permissionScope!==namespace.permissionScope)throw Error('Editor TBX de otro ámbito de permisos.');
      const context=planningRuntimeContextKey(originals.source.context,scope)+':target:'+targetDays;
      const key=scenarioCanonical(['tbx-planning-v1',originals.source.financialIdentity,targetDays]),index=storageKey(key,scope);
      const retained=boundContexts.get(context);
      if(retained&&retained.key!==key){retained.sourceConflict='Los originales TBX cambiaron. Se conservan el escenario y el borrador anteriores; no se trasladan automáticamente.';return retained;}
      let entry=entries.get(index);
      if(!entry){
        const start=performance.now(),packet=originals.packet(originals.selections(),targetDays);
        const original=createTbxPlanningScenario(packet,structuredClone(originals.futurePlan(targetDays)) as import('./planning-tbx-replenishment').TbxFutureBudgetPlan);
        const session=createPlanningScenarioSession(original,{scenarioKey:original.identity.key,sourceIdentity:original.sourceIdentity,revisions:original.identity.revisions,
          catalogRevision:originals.source.sourceKey,financialSourceIdentity:original.commerce!.sourceIdentity});
        entry={session,adapter:{...originals.presentation,revisions:originals.source.financialIdentity,captureImmutableOriginal:()=>{originals.validity();},types:gender=>originals.presentation.types(gender,targetDays)},viewInput:null,initializationMs:performance.now()-start,key,
          direct:{originals,targetDays},binding:Object.freeze({identity:scope,context,source:index}),general:null};
        entries.set(index,entry);
      }
      boundContexts.set(context,entry);activeSources.set(context,savedModes.has(context)?savedEntries.get(context)?.key??null:key);syncSaved(context);return entry;
    },
    editor(entry:PlanningRuntimeEntry){if(entry.binding?.identity.permissionScope!==namespace.permissionScope)throw Error('Editor de otro ámbito de permisos.');let editor=editors.get(entry.binding?.source??storageKey(entry.key));if(!editor){if(!entry.direct)assertCurrentPlanningReader(entry.binding?.identity??namespace);editor=makeEditor(entry,EXPERIMENTAL_PLANNING_POLICIES,notify,undefined,
      ()=>authorized()&&planningRuntimeEntryCurrent(entry)&&activeSources.get(contextOf(entry))===entry.key,()=>namespace.model==='hybrid'&&authorized());editors.set(entry.binding?.source??storageKey(entry.key),editor);}return editor;},
    existingEditor:(entry:PlanningRuntimeEntry)=>editors.get(entry.binding?.source??storageKey(entry.key))??null,
    pendingEditor:()=>[...editors.values()].find(e=>e.snapshot().pending)??null,
    dispose:()=>{savedEpoch++;initializingSaved.forEach(e=>e.dispose());initializingSaved.clear();savedEntries.clear();savedModes.clear();invalidateDirectOriginals('Registro de originales TBX cerrado.');inventoryTargets.clear();historicalEpoch++;historical.clear();historicalPending.clear();editors.forEach(e=>e.dispose());editors.clear();},
    identity:namespace,
    contextKey:(context:{brand:string;className:string;year:number})=>planningRuntimeContextKey(context,namespace),
    get:(key:string,scope=namespace)=>entries.get(storageKey(key,scope))??null,
    async prepare(key:string,source:PlanningRuntimeInput,scope:PlanningModelIdentity=namespace) {
      const selected=planningModelIdentity(scope);
      if(selected.permissionScope!==namespace.permissionScope)throw Error('Preparación de otro ámbito de permisos.');
      if(build===preparePlanningRuntime)assertCurrentPlanningReader(selected);
      if(source.inventory?.snapshot?.hybridReceipts&&(selected.model!=='hybrid'||source.inventory.snapshot.hybridReceipts.source.identity.permissionScope!==selected.permissionScope))throw Error('Originales híbridos de otro modelo o permisos.');
      const index=storageKey(key,selected);
      const held=entries.get(index);if(held)return held;
      const task=pending.get(index);if(task)return task;
      attempts++;
      const promise=build(source).then(result=>{const binding=Object.freeze({identity:selected,
        context:planningRuntimeContextKey(result.session.original.identity,selected),source:index});
        const entry:PlanningRuntimeEntry={...result,key,binding,general:null};entries.set(index,entry);completed++;return entry;})
        .finally(()=>pending.delete(index));
      pending.set(index,promise);return promise;
    },
    async changeModel(fromContext:string,model:PlanningDataModel,decision?:'apply'|'discard'|'stay') {
      const from=boundContexts.get(fromContext);
      if(!from)return {continue:false,reason:'No hay sesión de origen compatible.'};
      const target=planningRuntimeContextKey(from.session.original.identity,{...namespace,model});
      if(target===fromContext)return {continue:true,context:target,entry:from};
      const editor=editors.get(from.binding?.source??storageKey(from.key));
      if(editor?.snapshot().pending||from.session.draft){
        if(!decision)return {continue:false,requiresDecision:true};
        if(!editor)return {continue:false,reason:'Confirma el borrador con su editor antes de cambiar de modelo.'};
        if(!await resolvePlanningEditorNavigation(editor,decision))return {continue:false,reason:editor.snapshot().error??'Se conserva el borrador.'};
      }else if(decision==='stay')return {continue:false};
      activeSources.set(fromContext,null);
      const retained=boundContexts.get(target);activeSources.set(target,retained?.key??null);
      return {continue:true,context:target,entry:retained??null};
    },
    read(entry:PlanningRuntimeEntry,scope:Parameters<PlanningRuntimeEntry['adapter']['read']>[0],candidate=false,identity:PlanningModelIdentity=namespace) {
      if(identity.permissionScope!==namespace.permissionScope||entry.binding&&planningModelKey(identity,entry.key)!==entry.binding.source)throw Error('Lectura de otro modelo o ámbito de permisos.');
      if(entry.saved?!entry.saved.authorized:!authorized())throw Error('La autorización del escenario ya no está vigente.');
      reads++;const started=performance.now();
      if(planningRuntimeContextKey(scope)!==planningRuntimeContextKey(entry.session.original.identity))throw Error('Lectura de otro contexto.');
      const state=candidate?editors.get(entry.binding?.source??storageKey(entry.key))?.snapshot().candidate??entry.session.applied.financial?.scenario??entry.session.applied.commercial
        :entry.session.applied.financial?.scenario??entry.session.applied.commercial;
      let cache=views.get(state);if(!cache){cache=new Map();views.set(state,cache);}
      const key=JSON.stringify([entry.binding?.source,scope]);let view=cache.get(key);
      if(!view){view=state.tbx?tbxScenarioView(state,entry.adapter.read(scope)):effectivePlanningRuntimeView(state,entry.adapter.read(scope));cache.set(key,view);}
      const elapsed=performance.now()-started;readMs+=elapsed;maxReadMs=Math.max(maxReadMs,elapsed);return view;
    },
    rememberGeneral(entry:PlanningRuntimeEntry,rows:MonthlyGridRow[],summary:PlanningFinancialSummary|null,candidate=false,identity:PlanningModelIdentity=namespace){
      if(identity.permissionScope!==namespace.permissionScope||entry.binding&&planningModelKey(identity,entry.key)!==entry.binding.source)throw Error('Resumen de otro modelo o ámbito de permisos.');
      if(entry.saved?!entry.saved.authorized:!authorized())throw Error('La autorización del escenario ya no está vigente.');
      if(summary&&planningRuntimeContextKey(summary.context)!==planningRuntimeContextKey(entry.session.original.identity))throw Error('Resumen general de otro contexto.');
      rows=hybridSavedGeneralRows(entry,rows);
      entry.general={rows:hybridReceiptRows(entry.session.original.inventory?.source.snapshot as import('./observed-inventory-planning').ObservedPlanningSnapshot,readOnlyPlanningRows(rows)),summary};
      const preview=candidate?editors.get(entry.binding?.source??storageKey(entry.key))?.snapshot():null;
      const state=preview?.candidate??entry.session.applied.financial?.scenario??entry.session.applied.commercial;
      if(state.version||hybridFinancialCalendarActive(state.inventory?.source.hybridFinancialPreparation)){
        const effective=effectivePlanningRuntimeRows(state,{kind:'general'},entry.general.rows,preview?.accounting??entry.session.applied.financial?.accounting);
        const context={...entry.session.original.identity,collection:'__GTC_ALL__',gender:'__GTC_ALL__',type:'__GTC_ALL__'};
        const revision=JSON.stringify([entry.key,entry.session.applied.version,state.version]);
        return {rows:effective,summary:planningFinancialSummary({context,expectedRevision:revision,state:'ready',
          source:{kind:'general',context,revision,rows:effective,resolvePeriodCell:periodValueCell}})};
      }
      return entry.general;
    },
    stats:()=>({attempts,completed,reads,readMs,maxReadMs,entries:entries.size}),
    inspect:()=>[...entries.values()].map(e=>({key:e.key,context:contextOf(e),model:e.binding?.identity.model??namespace.model,
      appliedVersion:e.session.applied.version,draftVersion:e.session.draft?.version??null,initializationMs:e.initializationMs})),
  };
}
export type PlanningRuntimeRegistry=ReturnType<typeof createPlanningRuntimeRegistry>;
