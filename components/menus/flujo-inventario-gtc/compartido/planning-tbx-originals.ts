import { reconcileTbxFutureBudget, TBX_REPLENISHMENT_NOTICE } from './planning-tbx-replenishment';
import type { TbxFutureBudgetPlan, TbxFutureScopeOverride } from './planning-tbx-replenishment';
import type { ReceiptAllocationConstraints } from './replenishment-receipt-constraints';
import type { ScenarioReceiptProtection } from './planning-scenario-receipts-model';
import { GTC_ALL, gtcValue } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import { planningModelIdentity } from './planning-data-model';
import { freezeScenario, scenarioCanonical } from './planning-scenario-model';
import { validateTbxBundle } from './planning-tbx-model';
import { createTbxPresentation } from './planning-tbx-presentation';
import { TBX_FINANCIAL_ORIGINALS_CONTRACT } from './planning-financial-originals';
import type { PlanningTbxBundle, TbxRead } from './planning-tbx-model';
import type { TbxFinancialCell } from './planning-tbx-presentation';
import type { TbxInventoryTargetDays } from './planning-tbx-inventory';
import type { GtcHistoryFilters } from './gtc-history-model';
import type { ScenarioReadonly, ScenarioScope } from './planning-scenario-model';
import type { FinancialOriginalField, FinancialOriginalInput, PlanningFinancialOriginalPacket,
  PlanningFinancialOriginalSource, PlanningFinancialOriginalValidity, PlanningFinancialScopeOriginals } from './planning-financial-originals';

export const TBX_ORIGINAL_POLICIES = Object.freeze({
  units: 'clp-hypothesis-1e-6-v1', stock: 'direct-candidate-monthly-additivity-v1',
  commercial: 'tbx-2026-C-controls-A-stable-types-v1', receipts: 'direct-history-C-future-needs-v1',
  inventory: 'august-close-sequential-30-commercial-days-v1',
  horizon: 'tbx-commercial-continuity-2027-v1', adjustments: 'historical-residue-future-zero-assumption-v1',
  accounting: 'pending-no-toolbox-supplement', businessMapping: 'original-canal-not-negocio',
});
const tableIds: readonly TbxRead[] = ['stock','receipts','commercial'];
const immutable = <T>(value:T):T => freezeScenario(value) as T;
export function assertTbxOriginalValidity(validity:PlanningFinancialOriginalValidity,now=Date.now()):void {
  const checked=Date.parse(validity.checkedAt),expires=Date.parse(validity.expiresAt);
  if(!Number.isFinite(checked)||checked>now+60000||!Number.isFinite(expires)||checked>=expires||expires<=now)
    throw Error('Originales TBX vencidos o con vigencia incompatible.');
}
export interface CapturedTbxOriginals {
  source: ScenarioReadonly<PlanningFinancialOriginalSource>;
  /** Private input to the unchanged presentation calculators. Frozen after capture. */
  bundle: PlanningTbxBundle;
}
/** One validation/capture per incoming source. No H4.2C, Toolbox, M2, allocation or financial replay. */
export async function captureTbxFinancialOriginals(incoming:PlanningTbxBundle,clock=()=>Date.now()):Promise<CapturedTbxOriginals> {
  // Capture before awaiting the digest, so a caller cannot mutate data during preparation.
  const bundle=structuredClone(incoming),identity=planningModelIdentity(bundle.identity);
  if(identity.model!=='tbx')throw Error('Los originales directos requieren Modelo TBX.');
  validateTbxBundle(bundle,bundle.context,identity,clock());
  const revisions=Object.fromEntries(tableIds.map(id=>[id,bundle.tables[id].revision])) as Record<TbxRead,string>;
  const tables=Object.fromEntries(tableIds.map(id=>[id,{table:bundle.tables[id].table,revision:revisions[id],
    // Record order is not a financial revision; sorting retains every duplicate.
    rows:bundle.tables[id].rows.map(row=>scenarioCanonical(row)).sort()}]));
  const signature=scenarioCanonical({contract:TBX_FINANCIAL_ORIGINALS_CONTRACT,identity,context:bundle.context,
    sourceKey:bundle.sourceKey,tables,commercialReference:bundle.commercialReference??null,
    unitPolicy:bundle.unitPolicy,stockPolicy:bundle.stockPolicy,policies:TBX_ORIGINAL_POLICIES});
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(signature));
  const financialIdentity='tbx-originals:'+Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
  const source:PlanningFinancialOriginalSource={contract:TBX_FINANCIAL_ORIGINALS_CONTRACT,identity,
    context:{...bundle.context},sourceKey:bundle.sourceKey,financialIdentity,revisions,policies:TBX_ORIGINAL_POLICIES,unit:'MMCLP',unitValidation:'conditional-clp',
    historical:{model:'tbx',context:{...bundle.context},revisions:{...revisions},
      validity:{checkedAt:bundle.checkedAt,expiresAt:bundle.expiresAt},
      provenance:tableIds.map(id=>bundle.tables[id].table+' · '+revisions[id]),
      monetaryUnit:'unconfirmed',availability:'conditional',
      capabilities:{observedHistory:true,compatibleClosing:false,completeAdjustments:false}},
    direct:bundle,unattributedRowIndices:Object.fromEntries(tableIds.map(id=>[id,bundle.tables[id].rows
      .flatMap((r,index)=>r.GENERO_NAME===null||r.GENERO_NAME===''||r.TIPO_NAME===null||r.TIPO_NAME===''?[index]:[])])) as Record<TbxRead,number[]>,
    capabilities:{read:true,prepareOriginals:true,edit:false,applyFinancial:false}};
  return {source:freezeScenario(source),bundle:immutable(bundle)};
}
function planningScope(scope:GtcHistoryFilters):ScenarioScope|null {
  if(scope.collection!==GTC_ALL)return null;
  if(scope.gender===GTC_ALL)return scope.type===GTC_ALL?{kind:'general'}:null;
  const gender:unknown=JSON.parse(scope.gender);
  if(typeof gender!=='string'||!gender.trim())return null;
  if(scope.type===GTC_ALL)return {kind:'gender',gender};
  const type:unknown=JSON.parse(scope.type);
  return typeof type==='string'&&!!type.trim()?{kind:'type',gender,type}:null;
}
function input(field:FinancialOriginalField,cell:TbxFinancialCell,month:number):FinancialOriginalInput {
  const incompatible=cell.monetary?.validation==='incompatible-scale'||cell.availability==='invalid';
  const known=typeof cell.value==='number'&&Number.isFinite(cell.value)&&!incompatible;
  const basis:FinancialOriginalInput['basis']=incompatible?'incompatible':!known?'missing'
    :cell.inventoryProjection?.kind==='adjustments'?'assumed':cell.indicatorBasis?.kind==='mixed'?'mixed'
    :cell.inventoryProjection||cell.indicatorBasis?.kind==='projected'||cell.commercialEstimate&&month>=9?'projected':cell.commercialEstimate?'estimated'
    :cell.calculation?.kind==='tbx-residue'||['margin','variation','financial-days','coverage-days','gmroi','stock-target','gap'].includes(field)?'calculated':'observed';
  return {value:known?cell.value!:null,basis,conditional:true,reason:cell.provenance};
}
/** Source adapter only. All mathematics remain in the existing TBX calculators. */
export function bindTbxFinancialOriginals(capture:CapturedTbxOriginals,clock=()=>Date.now()) {
  const {source,bundle}=capture;
  let validity:Readonly<PlanningFinancialOriginalValidity>=Object.freeze({checkedAt:bundle.checkedAt,expiresAt:bundle.expiresAt});
  let invalidReason:string|null=null;
  const guard=()=>{if(invalidReason)throw Error(invalidReason);assertTbxOriginalValidity(validity,clock());};
  const presentation=createTbxPresentation(bundle,clock,()=>{guard();return validity;});
  const scopes=new Map<string,ScenarioReadonly<PlanningFinancialScopeOriginals>>();
  function read(selection:GtcHistoryFilters,targetDays:TbxInventoryTargetDays=30):ScenarioReadonly<PlanningFinancialScopeOriginals> {
    guard();
    const view=presentation.read(selection,targetDays),key=scenarioCanonical([source.financialIdentity,selection,targetDays]);
    const held=scopes.get(key);if(held)return held;
    const rows=structuredClone(view.rows);
    const months=Array.from({length:12},(_,i)=>{
      const cells=Object.fromEntries(rows.map(row=>[row.id,row.cells[i]])) as Partial<Record<FinancialOriginalField,TbxFinancialCell>>;
      return {year:selection.year,month:i+1,cells,
        inputs:Object.fromEntries(Object.entries(cells).map(([id,cell])=>[id,input(id as FinancialOriginalField,cell!,i+1)]))};
    });
    const reconciliation=structuredClone(presentation.commercialReconciliation());
    const conflicts:PlanningFinancialScopeOriginals['conflicts']=[];
    const add=(level:'general'|'gender'|'general-vs-genders',month:number,gender:string|null,metric:'sales'|'cost',value:number|null)=>{
      if(value!==null&&value<0)conflicts.push({level,month,gender,metric,difference:value});
    };
    for(const point of reconciliation.months)for(const metric of ['sales','cost'] as const){
      add('general',point.month,null,metric,metric==='sales'?point.pendingSales:point.pendingCost);
      add('general-vs-genders',point.month,null,metric,metric==='sales'?point.classMinusGenresSales:point.classMinusGenresCost);
    }
    for(const point of reconciliation.genres)for(const metric of ['sales','cost'] as const)
      add('gender',point.month,point.gender,metric,metric==='sales'?point.pendingSales:point.pendingCost);
    const result=freezeScenario<PlanningFinancialScopeOriginals>({contract:TBX_FINANCIAL_ORIGINALS_CONTRACT,key,
      sourceIdentity:source.financialIdentity,identity:{...source.identity},context:{...source.context},selection:{...selection},
      planningScope:planningScope(selection),targetDays,rows,months,
      commercialHorizon:structuredClone(presentation.auxiliaryCommercialHorizon(selection,targetDays)),
      inventoryProjection:structuredClone(presentation.inventoryProjection(selection,targetDays)),
      reconciliation,conflicts,interlevelState:'independent-unreconciled',
      accountingState:'pending-independent-component',editable:false});
    scopes.set(key,result);return result;
  }
  const futurePlans=new Map<string,ScenarioReadonly<TbxFutureBudgetPlan>>();
  function futurePlan(targetDays:TbxInventoryTargetDays,constraints?:ReceiptAllocationConstraints['months'],protections?:readonly ScenarioReceiptProtection[]){
    guard();const key=scenarioCanonical([targetDays,constraints??[],protections??[]]);let held=futurePlans.get(key);
    if(!held){held=reconcileTbxFutureBudget({sourceIdentity:source.financialIdentity,context:source.context,targetDays,
      read:scope=>read(scope,targetDays),constraints,protections});futurePlans.set(key,held);}return held;
  }
  let working:ReturnType<typeof createTbxPresentation>|null=null;
  function workingPresentation(){
    guard();if(!working)working=createTbxPresentation(bundle,clock,()=>{guard();return validity;},(scope,targetDays)=>{
      const plan=futurePlan(targetDays);if(!plan.publishable||scope.collection!==GTC_ALL)return null;
      const entry=plan.scopes.find(p=>scenarioCanonical(p.selection)===scenarioCanonical(scope));if(entry)return mutableOverride(entry);
      const original=read(scope,targetDays),horizon=structuredClone(original.commercialHorizon) as TbxFutureScopeOverride['horizon'];
      horizon.months=horizon.months.map(m=>({...m,sales:null,cost:null,margin:null}));
      return {selection:{...scope},basis:'known-types',partial:true,cohortCompatible:false,horizon,
        historicalRows:structuredClone(original.rows) as TbxFutureScopeOverride['historicalRows'],
        months:original.inventoryProjection.months.map(m=>({...m,sales:null,cost:null,opening:null,receipts:null,adjustments:null,closing:null,stockTarget:null,gap:null})),
        reason:TBX_REPLENISHMENT_NOTICE+' No hay Tipos respaldados para publicar un subtotal futuro; la referencia C se conserva por separado.'};
    });return working;
  }
  function mutableOverride(entry:ScenarioReadonly<TbxFutureScopeOverride>):TbxFutureScopeOverride{return structuredClone(entry) as TbxFutureScopeOverride;}
  return {
    source,presentation,read,futurePlan,workingPresentation,
    validity:()=>{guard();return validity;},
    validitySnapshot:()=>validity,
    renew(next:CapturedTbxOriginals) {
      if(next.source.financialIdentity!==source.financialIdentity)throw Error('Contenido o revisión financiera TBX incompatible.');
      assertTbxOriginalValidity(next.bundle,clock());
      if(Date.parse(next.bundle.checkedAt)<Date.parse(validity.checkedAt))throw Error('Revalidación TBX obsoleta.');
      if(invalidReason)throw Error(invalidReason);
      validity=Object.freeze({checkedAt:next.bundle.checkedAt,expiresAt:next.bundle.expiresAt});
    },
    invalidate(reason:string){invalidReason=reason;},
    /** The whole context is available without eager preparation of every scope. */
    selections:()=>{guard();const all={...source.context,collection:GTC_ALL,gender:GTC_ALL,type:GTC_ALL};
      const values=new Map<string,GtcHistoryFilters>([[scenarioCanonical(all),all]]);
      for(const r of presentation.catalog.combinations)for(const selected of [
        {...all,gender:gtcValue(r.gender)},{...all,gender:gtcValue(r.gender),type:gtcValue(r.type)}])
        values.set(scenarioCanonical(selected),selected);
      return [...values.values()];},
    packet(selections:readonly GtcHistoryFilters[],targetDays:TbxInventoryTargetDays=30):PlanningFinancialOriginalPacket {
      guard();return Object.freeze({source,validity,scopes:Object.freeze(selections.map(scope=>read(scope,targetDays)))});
    },
    stats:()=>({preparedScopes:scopes.size}),
  };
}
export type TbxFinancialOriginals=ReturnType<typeof bindTbxFinancialOriginals>;
