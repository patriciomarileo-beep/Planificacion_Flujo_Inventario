import { isHybridRecoveryWorkingCopy, canShareHybridFinancialData, hybridRecoveryWorkingCopy } from './planning-scenario-recovery-working-copy';
import { createIntermediatePlanningAdapter } from './intermediate-planning-adapter';
import { intermediateCommercialGmroi, COMMERCIAL_GMROI_FORMULA } from './intermediate-commercial-gmroi';
import { intermediateCoverageDays } from './planning-coverage-adapter';
import { partialPlanningFinancialDays } from './partial-planning-financial-days';
import { hybridIndicatorSnapshot } from './planning-hybrid-indicator-inputs';
import { calculatePlanningFinancialDays, PLANNING_FINANCIAL_DAYS_FORMULA } from './planning-financial-days';
import { PLANNING_COVERAGE_DAYS_FORMULA } from '../../flujo-inventario/compartido/planning-coverage-days';
import { intermediateSalesVariation } from './intermediate-sales-variation';
import { intermediateInventoryTargets } from './intermediate-inventory-target';
import { generalScenarioIndicators } from './planning-scenario-indicators-general';
import { indicatorKey, indicatorPeriods, SCENARIO_INDICATOR_IDS } from './planning-scenario-indicators-model';
import { GTC_ALL } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import { scenarioCanonical, scenarioAssert, freezeScenario } from './planning-scenario-model';
import type { PlanningScenario, FrozenPlanningScenario, ScenarioAction } from './planning-scenario-model';
import type { ScenarioIndicatorPoint, ScenarioIndicatorSource, ScenarioIndicatorAudit } from './planning-scenario-indicators-model';
import type { JointCommercialDistribution } from './intermediate-commercial-distribution';
import type { JointReplenishment } from './intermediate-replenishment';
import type { MonthlyValueCell } from './monthly-planning-grid';

export const scenarioIndicatorFingerprint=(s:PlanningScenario)=>scenarioCanonical([s.commerce!.months.map(m=>[m.month,m.general.salesLedger,m.general.costLedger,m.groups.map(g=>[g.id,g.salesLedger,g.costLedger])]),s.inventory!.costFingerprint]);
/** Current commercial amounts with a shadow binding; stocks and 2027 amounts are never redistributed here. */
export function scenarioIndicatorInputs(s:PlanningScenario,source:ScenarioIndicatorSource,original:boolean){
  const inv=s.inventory!;
  const shared=canShareHybridFinancialData(s);
  const base=s.originals.commercial!,distribution=original?inv.originals.distribution:inv.distribution;
  const editableMonth=(month:number)=>distribution.independentInventory?!!s.months.find(m=>m.month===month)?.editable:month>10;
  // Indicator adapters only replace revision bindings and the future commercial cells.
  // Frozen histories and all inventory rows remain shared read-only inputs.
  const c=(shared?original?base:{...base,months:base.months.map(m=>editableMonth(m.month)?{...m,allocations:m.allocations.map(g=>({...g}))}:m)}
    :structuredClone(base)) as JointCommercialDistribution;
  const d=(shared?original?distribution:{...distribution}:structuredClone(distribution)) as JointReplenishment;
  if(!original){
    const cr=JSON.parse(c.revision) as unknown[];
    cr.splice(cr.length-1,0,{mode:'shadow-indicators',scenario:s.identity.key,version:s.version});
    c.revision=JSON.stringify(cr);
    for(const m of c.months.filter(m=>editableMonth(m.month))){
      const actual=s.commerce!.months.find(p=>p.month===m.month)!;
      m.sales=actual.general.salesLedger;m.cost=actual.general.costLedger;
      m.provenance='Importes efectivos del escenario sombra. '+m.provenance;
      for(const g of m.allocations){
        const actualGT=actual.groups.find(p=>p.id===g.id)!;
        g.sales=actualGT.salesLedger;g.cost=actualGT.costLedger;
        const proof=inv.engineCommercialInput.months.find(p=>p.month===m.month)?.allocations.find(p=>p.id===g.id)?.costEvidence;
        if(proof&&g.cost==='0')g.costEvidence={...proof,revision:c.revision};
        else if(g.cost!=='0')delete g.costEvidence;
      }
    }
    // Verify compatible costs before rebinding the unchanged stock result to current sales/version.
    for(const m of d.months)for(const r of m.rows)if(r.cost!==null){
      scenarioAssert(c.months.find(p=>p.month===m.month)!.allocations.find(p=>p.id===r.id)?.cost===r.cost,
        'indicator-inventory-cost','Los stocks no corresponden a los costos efectivos.');
    }
    const dr=JSON.parse(d.revision) as unknown[];dr[5]=c.revision;d.revision=JSON.stringify(dr);
  }
  const h=source.horizon?(shared?original?source.horizon:{...source.horizon}:structuredClone(source.horizon)):null;
  if(h&&!original){const hr=JSON.parse(h.revision) as unknown[];hr[2]=c.revision;h.revision=JSON.stringify(hr);}
  return {c,d,h};
}
export function computeScenarioIndicators(s:PlanningScenario,source:ScenarioIndicatorSource,original:boolean,affected?:Set<string>):ScenarioIndicatorPoint[]{
  scenarioAssert(s.inventory&&s.commerce,'indicator-input','Falta la cadena comercial y de inventario.');
  const {c,d,h}=scenarioIndicatorInputs(s,source,original),snapshot=s.inventory.source.snapshot;
  const context={brand:s.identity.brand,className:s.identity.className,year:2026};
  const adapter=createIntermediatePlanningAdapter({context,catalog:source.catalog,state:'ready',error:null,
    finance:{snapshot,active:true,loading:false,error:null},commercial:{distribution:c,loading:false,error:null},
    projectedReceipts:null,replenishment:d,coverageHorizon:h,now:()=>source.now,cacheRevisionReads:isHybridRecoveryWorkingCopy(s)});
  adapter.captureImmutableOriginal();
  const result=generalScenarioIndicators(s,source,original);
  for(const member of s.inventory.originals.scopes.filter(t=>t.scope.kind!=='general')){
    if(affected&&!affected.has(member.id))continue;
    const scope=member.scope;
    scenarioAssert(scope.kind!=='general','indicator-scope','Alcance inválido.');
    const filters={...context,collection:GTC_ALL,gender:JSON.stringify(scope.gender),type:scope.kind==='type'?JSON.stringify(scope.type):GTC_ALL};
    const view=adapter.read(filters);
    const gmroi=intermediateCommercialGmroi(snapshot,c,d,filters,source.now);
    const coverage=intermediateCoverageDays(snapshot,c,d,filters,h,source.now);
    const variation=intermediateSalesVariation(view.rows,filters,snapshot,c,source.now);
    const targets=intermediateInventoryTargets(snapshot,c,d,filters,undefined,source.now);
    const partial=d.independentInventory?partialPlanningFinancialDays(filters,d,{snapshot,commercial:c,now:source.now}):scope.kind==='gender'&&scope.gender==='MUJER'&&d.months.some(m=>m.rows.some(r=>r.gender==='MUJER'&&r.state!=='provisional'))
      ?partialPlanningFinancialDays(filters,d,{snapshot,commercial:c,now:source.now}):null;
    const partialCache=new Map<number,typeof partial>([[12,partial]]);
    const readCell=(id:string,month:number)=>{const p=view.rows.find(r=>r.id===id)?.cells[month-1];return p?.kind==='value'?p.value??null:null;};
    for(const period of indicatorPeriods()){
      const end=period.kind==='month'?period.month:period.period===1?6:12;
      const fullPeriod=period.kind==='month'?{...period,year:2026}:{...period,year:2026};
      for(const id of SCENARIO_INDICATOR_IDS){
        let cell:MonthlyValueCell,audit:ScenarioIndicatorAudit,ids:string[]=[];
        let partialState=false,provisionalState=true;
        if(id==='stock-target'||id==='stock-gap'){
          const needs=view.inventoryNeeds(fullPeriod);
          const amount=id==='stock-target'?needs.stockTarget:needs.signedGap;
          const rational=amount.exact&&typeof amount.exact==='object'?amount.exact:null;
          cell={kind:'value',value:amount.value,unit:'money',availability:amount.value===null?'not-connected':needs.partial?'partial':'provisional',
            provenance:amount.reason,warning:needs.warnings.join(' · ')};
          ids=needs.universe.targetIds;partialState=needs.partial;
          audit={formula:id==='stock-target'?'Objetivo provisional existente de 30 días; evaluador racional vigente':'Brecha firmada existente: objetivo − stock compatible',
            numerator:rational?.numerator??null,denominator:rational?.denominator??null,ids,detail:{exact:amount.exact,targetState:needs.targetState,close:needs.close,reason:amount.reason}};
        }else{
          const p=view.indicator(id,fullPeriod)!;
          cell=structuredClone(p.cell);partialState=p.partial;provisionalState=p.provisional;
          if(id==='financial-days'){
            let scopedPartial=partial;
            if(partial&&hybridIndicatorSnapshot(snapshot)&&(d.independentInventory||end>9)){
              if(!partialCache.has(end))partialCache.set(end,partialPlanningFinancialDays(filters,d,{snapshot,commercial:c,now:source.now},end));
              scopedPartial=partialCache.get(end)!;
            }
            const series=(d.independentInventory||end>9)&&scopedPartial?.ready?scopedPartial.series:member.months.map(m=>({year:2026,month:m.month,
              closing:readCell('closing',m.month),cost:readCell('cost',m.month)??(end<=9&&m.cost===0?0:null)}));
            const info=calculatePlanningFinancialDays(series,2026,end);
            ids=end>9&&scopedPartial?.ready?scopedPartial.groupIds:member.months[end-1].financialIds;
            audit={formula:PLANNING_FINANCIAL_DAYS_FORMULA,numerator:p.value===null?null:info.closing,denominator:p.value===null?null:info.dailyCost,ids,
              detail:{cumulativeCost:p.value===null?null:info.cumulativeCost,periodDays:info.periodDays,compatibleValue:p.value===null?null:info.value,originalCellPreserved:end<=9}};
          }else if(id==='coverage-days'){
            const info=coverage?.indicators[end-1];
            ids=coverage?.memberships?.[end-1].groupIds??coverage?.ids??[];
            audit={formula:PLANNING_COVERAGE_DAYS_FORMULA,numerator:info?.closing??null,denominator:info?.dailyCost??null,ids,
              detail:{futureCost:info?.futureCost??null,excludedClosingMonth:end,windowMonths:12,annualDays:360,issue:coverage?.issue??null}};
          }else if(id==='gmroi'){
            const info=gmroi?.indicators[end-1];ids=gmroi?.memberships?.[end-1].groupIds??gmroi?.groupIds??[];
            audit={formula:COMMERCIAL_GMROI_FORMULA,numerator:info?.annualizedMargin??null,denominator:info?.averageStock??null,ids,
              detail:{cumulativeMargin:info?.cumulativeMargin??null,cumulativeStock:info?.cumulativeStock??null,issue:gmroi?.issue??null,reason:info?.reason??null}};
          }else{
            const info=period.kind==='month'?variation?.months[end-1]:variation?.periods.find(p=>p.period===period.period);
            ids=(info?.comparableTypes??[]).map(t=>JSON.stringify([scope.gender,t]));
            audit={formula:'Variación mensual variationFromSales; acumulados calculateAnnual/calculateSemester sobre importes',
              numerator:info?.currentSales??null,denominator:info?.referenceSales??null,ids,
              detail:{visibleSales:info?.displayedSales??null,comparableSales:info?.currentSales??null,referenceSales:info?.referenceSales??null,
                referenceState:info?.comparison.referenceState??'not-evaluated',reason:info?.reason??null}};
          }
        }
        result.push({key:indicatorKey(scope,id,period),scope:structuredClone(scope),id,period,value:cell.value??null,unit:cell.unit??'money',
          availability:cell.availability,partial:partialState,provisional:provisionalState,provenance:cell.provenance,reason:cell.value==null?cell.provenance:null,
          classification:cell.value==null?'preexisting-pending':partialState?'backed-partial':'calculated-compatible',cell,audit});
      }
    }
  }
  return result;
}
const recoveryIndicatorIndependentActions=new Set<ScenarioAction['kind']>([
  'set-sales','set-cost','set-margin','set-business-sales','set-business-cost','set-business-margin',
  'protect','protect-commercial','protect-receipts','set-receipt-budget','set-receipt-assignment','set-receipts-from-financial-days',
  'restore-cell','restore-cost','restore-operation','undo-last','restore-month','restore-all',
]);
/** Known actions may batch; DF inverses synchronise at their input/result checks. Unknown actions fail closed. */
export const canDeferRecoveryIndicatorAction=(action:ScenarioAction)=>recoveryIndicatorIndependentActions.has(action.kind);
interface RecoveryIndicatorCalculation { source:object; indicators:object; key:string; pending:boolean; active:boolean; input?:PlanningScenario }
const recoveryCalculations=new WeakMap<object,RecoveryIndicatorCalculation>();
const recoveryWork=new WeakMap<object,RecoveryIndicatorCalculation>();
/** Ephemeral capability, never an archive flag or a financial authorization proof. */
export function beginRecoveryIndicatorCalculation(s:FrozenPlanningScenario):object {
  scenarioAssert(canShareHybridFinancialData(s)&&s.inventory&&s.indicators,'recovery-indicators','La recuperación requiere originales Híbridos inmutables.');
  const token=Object.freeze({});
  recoveryCalculations.set(token,{source:s.inventory.source,indicators:s.indicators.source,key:s.identity.key,pending:false,active:true});return token;
}
export function bindRecoveryIndicatorCalculation(s:PlanningScenario,token:object){
  const work=recoveryCalculations.get(token);
  scenarioAssert(work?.active&&work.source===s.inventory?.source&&work.indicators===s.indicators?.source&&work.key===s.identity.key,
    'recovery-indicators','El cálculo no pertenece al original financiero de la recuperación.');
  recoveryWork.set(s,work);
}
/** Materialise pending indicators before an inverse consumes them or validates its result.
 * Only a reducer-owned recovery capability can create pending work. A writable reducer
 * must not be frozen here: the same action still has to record its receipt intent.
 */
function materializeRecoveryIndicators(s:PlanningScenario,completed:boolean){
  const work=recoveryWork.get(s);
  if(!work?.active||!work.pending)return;
  scenarioAssert(work.input,'recovery-indicators','Falta el último insumo que cambió los indicadores.');
  // Preserve the exact version/provenance of the most recent fingerprint change,
  // including a preceding protection/no-op which did not change the indicators.
  // Completed replay inputs have no remaining writes. Preserve the deeply frozen
  // inputs used by the existing revision/financial validation caches. An inverse
  // barrier runs inside an active reducer and must keep that workspace writable.
  const input=hybridRecoveryWorkingCopy(completed?freezeScenario(work.input):work.input);
  calculateEffectiveIndicatorPoints(input);s.indicators!.points=input.indicators!.points;
  work.pending=false;delete work.input;
}
export function ensureCurrentRecoveryIndicators(s:PlanningScenario){materializeRecoveryIndicators(s,false);}
export function finishRecoveryIndicatorCalculation(s:PlanningScenario,token:object){
  bindRecoveryIndicatorCalculation(s,token);materializeRecoveryIndicators(s,true);
}
export function endRecoveryIndicatorCalculation(token:object){
  const work=recoveryCalculations.get(token);if(work){work.active=false;work.pending=false;delete work.input;}recoveryCalculations.delete(token);
}
/** Existing financial calculation, separated only from the per-operation accounting clock. */
function calculateEffectiveIndicatorPoints(s:PlanningScenario){
  const state=s.indicators!;
  const affected=new Set<string>();
  for(const m of s.commerce!.months)for(const g of m.groups){
    const base=s.commerce!.originals.months.find(b=>b.month===m.month)!.groups.find(b=>b.id===g.id)!;
    if(g.salesLedger!==base.salesLedger||g.costLedger!==base.costLedger){affected.add(g.id);affected.add(JSON.stringify([g.gender,null]));}
  }
  for(const g of s.inventory!.changedFinancialGT){affected.add(g.id);affected.add(JSON.stringify([JSON.parse(g.id)[0],null]));}
  const computed=computeScenarioIndicators(s,state.source,false,affected);
  const points=state.originals.map(base=>computed.find(p=>p.key===base.key)??base);
  state.points=points.map(p=>{
    const base=state.originals.find(b=>b.key===p.key)!;
    if(p.classification!=='pending-policy'&&p.value===base.value&&p.partial===base.partial&&p.availability===base.availability
      &&scenarioCanonical(p.audit)===scenarioCanonical(base.audit))return structuredClone(base);
    if(p.value===null&&p.classification!=='pending-policy')p.classification=base.value===null?'preexisting-pending':'new-dependency-pending';
    return p;
  });
}
/** Same atomic candidate/version; queries never recalculate indicators. */
export function updateScenarioIndicators(s:PlanningScenario){
  const state=s.indicators;if(!state)return;
  const signature=scenarioIndicatorFingerprint(s);
  if(signature===state.fingerprint)return;
  const work=recoveryWork.get(s),deferred=work?.active===true;
  if(signature===state.originalFingerprint){
    state.points=structuredClone(state.originals);state.fingerprint=signature;
    if(deferred){work.pending=false;delete work.input;}return;
  }
  if(deferred){work.pending=true;work.input=s;}else calculateEffectiveIndicatorPoints(s);
  state.fingerprint=signature;state.recalculations++;
}
