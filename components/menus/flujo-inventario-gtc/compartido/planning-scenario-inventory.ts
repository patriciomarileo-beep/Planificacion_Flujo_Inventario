import { receiptPlanFingerprint, receiptPlanMonths, scenarioReceiptEngineInput, scenarioReceiptBudget } from './planning-scenario-receipts-source';
import { simulateInventory } from './projection-model';
import { simulateJointReplenishment } from './intermediate-replenishment';
import { selectedReplenishment } from './intermediate-replenishment-presentation';
import { inventoryUnits } from './inventory-distribution-money';
import { scenarioAssert, scenarioCanonical } from './planning-scenario-model';
import type { PlanningScenario } from './planning-scenario-model';
import type { JointReplenishment } from './intermediate-replenishment';
import type { ScenarioInventoryPoint, ScenarioInventoryScope, ScenarioInventoryField } from './planning-scenario-inventory-model';
import type { ScenarioMonth } from './projection-model';
import type { HybridFinancialPreparation } from './planning-hybrid-financial-preparation';
import { hybridFinancialCalendarActive } from './planning-hybrid-financial-calendar';
import { GTC_ALL } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';

export const INVENTORY_FIELDS: readonly ScenarioInventoryField[] = ['opening','receipts','adjustments','cost','closing'];
export const inventoryCostFingerprint = (s: PlanningScenario) => {
  const costs=scenarioCanonical(s.commerce!.months.map(m=>[m.month,m.general.costLedger,m.groups.map(g=>[g.id,g.costLedger])]));
  const receipts=receiptPlanFingerprint(s);return receipts===null?costs:scenarioCanonical([costs,receipts]);
};
export function checkInventoryIdentity(p: Pick<ScenarioInventoryPoint, ScenarioInventoryField>): ScenarioInventoryPoint['identity'] {
  const values=INVENTORY_FIELDS.map(k=>p[k]);
  if(values.some(v=>v===null))return {state:'pending',difference:null,tolerance:0};
  const [opening,receipts,adjustments,cost,closing]=values as number[];
  const difference=closing-(opening+receipts+adjustments-cost);
  // Existing source adjustment boundary uses EPSILON * 8 and the largest component.
  const tolerance=Number.EPSILON*8*Math.max(1,...(values as number[]).map(Math.abs));
  scenarioAssert(Math.abs(difference)<=tolerance,'inventory-identity','La identidad financiera no concilia en un único universo.');
  return {state:'reconciled',difference,tolerance};
}
export function checkInventoryContinuity(scope: ScenarioInventoryScope,projectedAfter=10) {
  for(let i=1;i<scope.months.length;i++){
    const p=scope.months[i],previous=scope.months[i-1];
    const same=scenarioCanonical(p.financialIds)===scenarioCanonical(previous.financialIds);
    const difference=p.opening===null||previous.closing===null?null:p.opening-previous.closing;
    const tolerance=Number.EPSILON*8*Math.max(1,Math.abs(p.opening??0),Math.abs(previous.closing??0));
    // Historical published/reconstructed cohorts can differ. Preserve and explain them; never rewrite their balances.
    if(same&&p.month>projectedAfter&&difference!==null)scenarioAssert(Math.abs(difference)<=tolerance,'inventory-continuity','El cierre previo no coincide con la apertura del mismo universo.');
    p.continuity={state:!same?'cohort-changed':difference===null||Math.abs(difference)>tolerance?'pending':'continuous',difference,previousIds:[...previous.financialIds]};
  }
}
/** Only reads the joint engine; no per-scope allocation or financial indicator evaluation. */
export function inventoryScopes(s: PlanningScenario,d: JointReplenishment,general: ScenarioMonth[],templates: ScenarioInventoryScope[],
  calendar:HybridFinancialPreparation|undefined=s.inventory?.source.hybridFinancialPreparation): ScenarioInventoryScope[]{
  const dynamic=hybridFinancialCalendarActive(calendar);
  return templates.map(template=>{
    const result:ScenarioInventoryScope={...structuredClone(template),months:template.months.map(base=>{
      const historicalCut=(dynamic||d.independentInventory)&&template.scope.kind!=='general'?d.lastObservedMonth??0:9;
      if(base.month<=historicalCut)return structuredClone(base);
      const month=s.commerce!.months.find(m=>m.month===base.month)!;
      let values: Pick<ScenarioInventoryPoint,ScenarioInventoryField>,financialIds:string[],selectedIds:string[],partial:boolean,provenance:string;
      let excluded:ScenarioInventoryPoint['excluded']=[],availability:ScenarioInventoryPoint['availability'];
      if(template.scope.kind==='general'){
        const row=general.find(r=>r.month===base.month)!;
        values={opening:row.opening,receipts:row.receipts,adjustments:row.adjustments,cost:row.cost,closing:row.closing};
        financialIds=['general-original-universe'];selectedIds=[...financialIds];partial=month.general.partial;
        availability=INVENTORY_FIELDS.some(k=>values[k]===null)?'pending':row.closing!==null&&row.closing<0?'infeasible':partial?'partial':'available';
        provenance=dynamic&&row.readOnly?(row.sourceLabel??'Cierre publicado condicionado.')+' '+row.costOrigin+' '+row.receiptsOrigin
          :(dynamic?(row.sourceLabel??'')+' ':'')+'Escenario sombra efectivo; '+(s.inventory?.receiptPlan?.budgets.length?'presupuesto efectivo manual, M2 original conservado. ':'presupuesto M2 original fijo. ')+row.costOrigin+' '+row.receiptsOrigin;
      }else{
        const scope={brand:s.identity.brand,className:s.identity.className,year:2026,collection:GTC_ALL,
          gender:JSON.stringify(template.scope.gender),type:template.scope.kind==='type'?JSON.stringify(template.scope.type):GTC_ALL};
        const choice=selectedReplenishment(d,scope,base.month);
        scenarioAssert(choice,'inventory-scope','Selección fuera de la trayectoria financiera.');
        values={opening:choice.opening,receipts:choice.receipts,adjustments:choice.adjustments,cost:choice.cost,closing:choice.closing};
        financialIds=choice.cohort.map(r=>r.id).sort();selectedIds=choice.selected.map(r=>r.id).sort();
        partial=choice.partial;provenance=choice.description;
        if(dynamic&&general.find(r=>r.month===base.month)?.readOnly)provenance+=' Referencia prospectiva independiente del detalle; el presupuesto estimado no demuestra los ingresos ni distribuye el cierre publicado de Marca/Clase.';
        excluded=choice.selected.filter(r=>!choice.cohort.some(c=>c.id===r.id)||r.state!=='provisional')
          .map(r=>({id:r.id,commercialCost:month.groups.find(g=>g.id===r.id)?.cost??null,reason:r.reason}));
        availability=choice.infeasible?'infeasible':INVENTORY_FIELDS.some(k=>values[k]===null)?'pending':partial?'partial':'available';
      }
      const commercial=template.scope.kind==='general'?month.general:template.scope.kind==='gender'
        ?month.genders.find(g=>g.gender===(template.scope.kind==='gender'?template.scope.gender:null))!
        :month.groups.find(g=>g.id===template.id)!;
      return {month:base.month,...values,commercialCost:commercial.cost,partial,availability,provenance,selectedIds,financialIds,excluded,
        commercialMinusFinancialCost:commercial.cost===null||values.cost===null?null:commercial.cost-values.cost,
        identity:checkInventoryIdentity(values),continuity:{state:'pending' as const,difference:null,previousIds:[]},
        ...(base.originalCells?{originalCells:structuredClone(base.originalCells)}:{})};
    })};
    checkInventoryContinuity(result,d.independentInventory&&template.scope.kind!=='general'?d.lastObservedMonth??0:dynamic?(template.scope.kind==='general'?calendar.effectiveGeneralAnchorMonth??0:d.lastObservedMonth??0):10);return result;
  });
}
/** Runs once after the accepted commercial command/replay, in the same atomic scenario transaction. */
export function updateScenarioInventory(s:PlanningScenario){
  const state=s.inventory;
  if(!state||!s.commerce)return;
  const fingerprint=inventoryCostFingerprint(s);
  if(fingerprint===state.costFingerprint)return;
  const originals=s.commerce.originals.months;
  const dirty=s.commerce.months.filter(m=>m.general.costLedger!==originals.find(o=>o.month===m.month)!.general.costLedger
    ||m.groups.some(g=>g.costLedger!==originals.find(o=>o.month===m.month)!.groups.find(o=>o.id===g.id)!.costLedger)).map(m=>m.month);
  const receiptMonths=receiptPlanMonths(s);
  const calendar=state.source.hybridFinancialPreparation;
  if(hybridFinancialCalendarActive(calendar))scenarioAssert(
    [...dirty,...(state.originals.distribution.independentInventory?state.receiptPlan?.budgets.map(p=>p.month)??[]:receiptMonths)].every(month=>month>(calendar.effectiveGeneralAnchorMonth??0)),
    'inventory-published-protected','El cierre publicado y sus movimientos históricos pendientes no se modifican mediante una operación futura.');
  state.policy=state.receiptPlan?.budgets.length?'manual-effective-budget':'fixed-original-m2';
  if(!dirty.length&&!receiptMonths.length){
    state.distribution=structuredClone(state.originals.distribution);state.general=structuredClone(state.originals.general);
    state.scopes=structuredClone(state.originals.scopes);state.engineCommercialInput=structuredClone(s.originals.commercial!);
    state.costFingerprint=fingerprint;state.changedFinancialGT=[];return;
  }
  const effective=structuredClone(s.originals.commercial!);
  const revision=JSON.parse(effective.revision) as unknown[];
  // Keep the original October certificate's positions and final policy intact; bind shadow identity separately.
  revision.splice(revision.length-1,0,{mode:'shadow-effective-costs',scenario:s.identity.key,version:s.version});
  effective.revision=JSON.stringify(revision);
  for(const m of effective.months){
    if(state.originals.distribution.independentInventory?!s.months.find(p=>p.month===m.month)?.editable:m.month<=10)continue;
    const current=s.commerce.months.find(c=>c.month===m.month)!;
    const initial=originals.find(c=>c.month===m.month)!;
    m.sales=current.general.salesLedger;m.cost=current.general.costLedger;
    m.provenance='Escenario sombra; importes efectivos, no Toolbox oficial. '+m.provenance;
    for(const g of m.allocations){
      const p=current.groups.find(p=>p.id===g.id)!,old=initial.groups.find(p=>p.id===g.id)!;
      g.sales=p.salesLedger;g.cost=p.costLedger;
      if(p.costLedger==='0'&&old.costLedger!==p.costLedger&&p.operationId){
        g.costEvidence={kind:'certified-zero',revision:effective.revision,
          reference:'Cero derivado comercial sombra; operación '+p.operationId+'; escenario '+s.identity.key+'; no observación BigQuery.'};
      }else if(g.costEvidence&&g.cost!==null&&inventoryUnits(g.cost,9)>0n)delete g.costEvidence;
      else if(g.costEvidence)g.costEvidence={...g.costEvidence,revision:effective.revision};
    }
    // General original unassigned balances remain untouched. The engine rejects incompatible frames.
  }
  const receiptInput=scenarioReceiptEngineInput(s,effective.revision);
  const distribution=simulateJointReplenishment(state.source.snapshot,effective,receiptInput.anchor,
    {scenario:'base-september',allocationPolicy:'future-coverage',now:state.source.now,receiptConstraints:receiptInput.constraints});
  if(state.originals.distribution.independentInventory)for(const m of state.originals.distribution.months)for(const r of m.rows){
    const candidate=distribution.months.find(p=>p.month===m.month)?.rows.find(p=>p.id===r.id);
    for(const [field,origin]of [['closing','stockOrigin'],['receipts','receiptOrigin']] as const)
      if(r[origin]==='direct-conditioned')scenarioAssert(candidate?.[origin]==='direct-conditioned'&&candidate[field]===r[field],
        'inventory-direct-protected','La operación alteraría un directo TBX compatible; se conserva el escenario aplicado.');
  }
  scenarioAssert(distribution.months.length===(state.originals.distribution.independentInventory?state.originals.distribution.months.length:3),'inventory-distribution',distribution.reason);
  for(const m of distribution.months){
    const original=state.originals.distribution.months.find(o=>o.month===m.month)!;
    scenarioAssert(m.budget===(state.receiptPlan?.budgets.some(p=>p.month===m.month)?scenarioReceiptBudget(s,m.month):original.budget),
      'inventory-budget','El presupuesto efectivo no corresponde al original o a su supuesto manual explícito.');
    if(m.budget!==null)scenarioAssert(m.assigned!==null&&m.residual!==null
      &&inventoryUnits(m.assigned,9)+inventoryUnits(m.residual,9)===inventoryUnits(m.budget,9),'inventory-budget','El presupuesto no concilia.');
  }
  const budgetMonths=state.receiptPlan?.budgets.map(p=>p.month)??[];
  const generalDirty=[...dirty,...budgetMonths];
  const start=generalDirty.length?Math.min(...generalDirty):12;
  const previous=state.originals.general.find(r=>r.month===start-1)!;
  const inputs=structuredClone(state.source.generalInputs);
  inputs.startAfter={year:2026,month:start-1};
  inputs.sourcedCosts={...inputs.sourcedCosts};
  inputs.sourcedSales={...inputs.sourcedSales};
  for(const m of s.commerce.months.filter(m=>m.month>=start)){
    const old=originals.find(o=>o.month===m.month)!;
    if(m.general.costLedger===old.general.costLedger)continue;
    const key='2026-'+m.month;
    inputs.sourcedCosts[key]={value:m.general.cost,origin:'Costo efectivo del escenario sombra; no dato oficial. '+m.general.provenance};
    inputs.sourcedSales[key]={value:m.general.sales,origin:'Venta efectiva del escenario sombra.'};
  }
  inputs.receipts={...inputs.receipts};
  for(const p of state.receiptPlan?.budgets??[])inputs.receipts['2026-'+p.month]=Number(p.value);
  const simulation=generalDirty.length?simulateInventory({...structuredClone(state.source.generalContext),base:null}, {...inputs,manualOpening:previous.closing}):null;
  const general=state.originals.general.map(row=>!simulation||row.month<start?structuredClone(row):simulation.months.find(r=>r.month===row.month)!);
  scenarioAssert(general.every(Boolean),'inventory-general','El simulador no cubre el horizonte financiero.');
  const scopes=inventoryScopes(s,distribution,general,state.originals.scopes);
  const direct=new Set(s.commerce.months.flatMap(m=>m.groups.filter(g=>g.costLedger!==originals.find(o=>o.month===m.month)!.groups.find(o=>o.id===g.id)!.costLedger)
    .map(g=>JSON.stringify([g.id,m.month]))));
  state.changedFinancialGT=scopes.filter(t=>t.scope.kind==='type').flatMap(t=>t.months.flatMap(p=>{
    const old=state.originals.scopes.find(o=>o.id===t.id)!.months.find(o=>o.month===p.month)!;
    const fields=INVENTORY_FIELDS.filter(k=>p[k]!==old[k]);return fields.length?[{id:t.id,month:p.month,commercialDirect:direct.has(JSON.stringify([t.id,p.month])),fields}]:[];
  }));
  state.engineCommercialInput=effective;state.distribution=distribution;state.general=general;state.scopes=scopes;
  state.costFingerprint=fingerprint;state.recalculations++;
}
