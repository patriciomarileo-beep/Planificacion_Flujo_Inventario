import { GTC_ALL } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import { scenarioAssert, freezeScenario } from './planning-scenario-model';
import { deeplyImmutableFinancialData } from './planning-scenario-financial-integrity';
import { checkInventoryIdentity, INVENTORY_FIELDS } from './planning-scenario-inventory';
import { indicatorKey, indicatorPeriods } from './planning-scenario-indicators-model';
import type { ScenarioInventoryState, ScenarioInventoryScope } from './planning-scenario-inventory-model';
import type { ScenarioIndicatorStateModel, ScenarioIndicatorPoint, ScenarioIndicatorId } from './planning-scenario-indicators-model';
import type { FrozenPlanningScenario, ScenarioReadonly } from './planning-scenario-model';
import type { PlanningFinancialScopeOriginals } from './planning-financial-originals';
import type { IntermediateScopePresentation } from './intermediate-planning-adapter';
import type { MonthlyGridRow } from './monthly-planning-grid';
import type { TbxFinancialCell } from './planning-tbx-presentation';
import type { TbxFinancialOriginals } from './planning-tbx-originals';
import type { TbxFutureBudgetPlan } from './planning-tbx-replenishment';
import type { TbxInventoryTargetDays, TbxInventoryProjection } from './planning-tbx-inventory';
import type { TbxCommercialHorizon } from './planning-tbx-commercial';

/** Common result contracts only. No legacy snapshot, reconstruction or editable source is fabricated. */
export interface TbxGeneralFinancialOutput {
  sourceIdentity:string;
  selection:PlanningFinancialScopeOriginals['selection'];
  targetDays:TbxInventoryTargetDays;
  basis:'independent-reference'|'general-control';
  conditional:true;
  funding:{publishable:boolean;reason:string};
  inventory:Pick<ScenarioInventoryState,'sourceIdentity'|'scopes'>;
  indicators:Pick<ScenarioIndicatorStateModel,'sourceIdentity'|'points'>;
  rows:MonthlyGridRow[];
  projection:TbxInventoryProjection;
  horizon:TbxCommercialHorizon;
}
const outputs=new WeakMap<object,WeakMap<object,ScenarioReadonly<TbxGeneralFinancialOutput>>>();
const adaptedViews=new WeakMap<object,IntermediateScopePresentation>();
const viewOutputs=new WeakMap<object,ScenarioReadonly<TbxGeneralFinancialOutput>>();
const indicatorRows:ReadonlyArray<readonly [ScenarioIndicatorId,string]>=[['financial-days','financial-days'],['coverage-days','coverage-days'],
  ['gmroi','gmroi'],['variation','variation'],['stock-target','stock-target'],['stock-gap','gap']];

/** Copies the existing calculated General result into V2 inventory/indicator points; no recalculation. */
export function prepareTbxGeneralFinancialOutput(source:ScenarioReadonly<PlanningFinancialScopeOriginals>,plan:ScenarioReadonly<TbxFutureBudgetPlan>) {
  const selection=source.selection;
  scenarioAssert(source.identity.model==='tbx'&&selection.year===2026&&selection.gender===GTC_ALL&&selection.type===GTC_ALL&&selection.collection===GTC_ALL,
    'tbx-general-output','La salida común de esta etapa admite solamente Marca/Clase TBX de 2026.');
  scenarioAssert(source.sourceIdentity===plan.sourceIdentity&&source.targetDays===plan.targetDays,'tbx-general-output','Revisión u objetivo de inventario incompatible.');
  const cached=outputs.get(source)?.get(plan);if(cached)return cached;
  const basis=plan.publishable&&plan.scopes.some(p=>p.selection.gender===GTC_ALL)?'general-control':'independent-reference';
  const reason=basis==='general-control'?'Control general provisional; no es una recepción observada ni una asignación manual aplicada. '
    :'Referencia independiente de Marca/Clase; ingresos necesarios e inventario condicionado, no asignaciones financiadas. ';
  const rows=structuredClone(source.rows) as MonthlyGridRow[];
  for(const row of rows){
    const mark=(c:TbxFinancialCell):TbxFinancialCell=>({...c,futureBudget:{basis,partial:false,reason:reason+plan.reason},
      provenance:reason+plan.reason+' '+c.provenance,tooltipExplanation:reason+plan.reason+' '+(c.tooltipExplanation??c.provenance),
      ...(row.id==='receipts'&&c.inventoryProjection&&c.value!=null?{status:basis==='general-control'?'Presup.':'Neces.'}: {})});
    for(let i=8;i<12;i++)row.cells[i]=mark(row.cells[i] as TbxFinancialCell);
    for(const p of [2,'year'] as const)if(row.periodCells?.[p])row.periodCells[p]=mark(row.periodCells[p] as TbxFinancialCell);
  }
  const scope:ScenarioInventoryScope={id:'general',scope:{kind:'general'},months:source.months.map(m=>{
    const projected=source.inventoryProjection.months.find(p=>p.month===m.month);
    const originalCells=Object.fromEntries(INVENTORY_FIELDS.map(id=>[id,rows.find(r=>r.id===id)?.cells[m.month-1]])) as NonNullable<ScenarioInventoryScope['months'][number]['originalCells']>;
    const value=(id:typeof INVENTORY_FIELDS[number])=>projected?projected[id]:m.inputs[id]?.value??null;
    const fields={opening:value('opening'),receipts:value('receipts'),adjustments:value('adjustments'),cost:value('cost'),closing:value('closing')};
    let identity:ScenarioInventoryScope['months'][number]['identity']={state:'pending',difference:null,tolerance:0};
    let identityReason='';
    try{identity=checkInventoryIdentity(fields);}catch(error){identityReason=' Identidad aritmética no validada: '+(error instanceof Error?error.message:'Insumos incompatibles.');}
    return {month:m.month,...fields,commercialCost:m.inputs.cost?.value??null,
      partial:INVENTORY_FIELDS.some(id=>originalCells[id]?.availability==='partial'),
      availability:INVENTORY_FIELDS.some(id=>fields[id]===null)?'pending' as const:'available' as const,
      provenance:(m.month>=9?reason+plan.reason:'Histórico directo condicionado de Marca/Clase TBX.')+identityReason,
      selectedIds:['general-tbx-candidate-universe'],financialIds:['general-tbx-candidate-universe'],excluded:[],
      commercialMinusFinancialCost:fields.cost===m.inputs.cost?.value?0:null,identity,
      continuity:{state:'pending' as const,difference:null,previousIds:[]},originalCells};
  })};
  const points:ScenarioIndicatorPoint[]=[];
  for(const [id,rowId] of indicatorRows)for(const period of indicatorPeriods()){
    const row=rows.find(r=>r.id===rowId),cell=(period.kind==='month'?row?.cells[period.month-1]:row?.periodCells?.[period.period]) as TbxFinancialCell|undefined;
    if(!cell)continue;
    points.push({key:indicatorKey({kind:'general'},id,period),scope:{kind:'general'},id,period,value:cell.value??null,
      unit:row!.unit,availability:cell.availability,partial:cell.availability==='partial',provisional:true,
      provenance:cell.provenance,reason:cell.value==null?cell.tooltipExplanation??cell.provenance:null,
      classification:cell.value==null?'preexisting-pending':cell.availability==='partial'?'backed-partial':'calculated-compatible',cell,
      audit:{formula:cell.provenance,numerator:cell.coverageDaysBasis?.stock??cell.commercialGmroiBasis?.annualizedMargin??cell.variationBasis?.currentSales??null,
        denominator:cell.coverageDaysBasis?.dailyCost??cell.commercialGmroiBasis?.averageStock??cell.variationBasis?.referenceSales??null,
        ids:['general-tbx-candidate-universe'],detail:{sourceIdentity:source.sourceIdentity,targetDays:source.targetDays,basis,
          financialDays:cell.financialDaysBasis,coverageDays:cell.coverageDaysBasis,commercialGmroi:cell.commercialGmroiBasis,variation:cell.variationBasis}}});
  }
  const output=freezeScenario<TbxGeneralFinancialOutput>({sourceIdentity:source.sourceIdentity,selection:{...selection},targetDays:source.targetDays,basis,
    conditional:true,funding:{publishable:plan.publishable,reason:plan.reason},inventory:{sourceIdentity:source.sourceIdentity,scopes:[scope]},
    indicators:{sourceIdentity:source.sourceIdentity,points},rows,projection:structuredClone(source.inventoryProjection) as TbxInventoryProjection,
    horizon:structuredClone(source.commercialHorizon) as TbxCommercialHorizon});
  if(deeplyImmutableFinancialData(source)&&deeplyImmutableFinancialData(plan)){
    let cache=outputs.get(source);if(!cache){cache=new WeakMap();outputs.set(source,cache);}cache.set(plan,output);
  }
  return output;
}
export const tbxGeneralFinancialOutput=(view:IntermediateScopePresentation)=>viewOutputs.get(view)??null;

/** Initial General output only. Existing manual candidates, Gender and Type retain their current path. */
export function adaptTbxGeneralFinancialView(current:IntermediateScopePresentation,originals:TbxFinancialOriginals,target:TbxInventoryTargetDays,scenario?:FrozenPlanningScenario):IntermediateScopePresentation {
  const scope=current.scope;
  if(scope.year!==2026||scope.collection!==GTC_ALL||scope.gender!==GTC_ALL||scope.type!==GTC_ALL||scenario&&(scenario.version!==0||scenario.operations.length>0))return current;
  if(scenario)scenarioAssert(scenario.tbx&&scenario.sourceIdentity===originals.source.financialIdentity&&scenario.tbx.targetDays===target,
    'tbx-general-output','El escenario TBX corresponde a otros originales u objetivo.');
  const source=originals.read(scope,target),output=prepareTbxGeneralFinancialOutput(source,originals.futurePlan(target));
  const held=adaptedViews.get(output);if(held)return held;
  const base=originals.presentation.read(scope,target),rows=structuredClone(output.rows) as MonthlyGridRow[];
  // The sheet consumes exactly the same common points, including their nulls and original cells.
  for(const row of rows){
    for(let i=0;i<12;i++){
      const flow=output.inventory.scopes[0].months[i].originalCells?.[row.id as typeof INVENTORY_FIELDS[number]];
      const point=output.indicators.points.find(p=>p.period.kind==='month'&&p.period.month===i+1&&p.id===(row.id==='gap'?'stock-gap':row.id));
      if(flow)row.cells[i]=structuredClone(flow);else if(point)row.cells[i]=structuredClone(point.cell);
    }
    for(const p of [1,2,'year'] as const){
      const point=output.indicators.points.find(v=>v.period.kind==='period'&&v.period.period===p&&v.id===(row.id==='gap'?'stock-gap':row.id));
      if(point&&row.periodCells)row.periodCells[p]=structuredClone(point.cell);
    }
  }
  const view:IntermediateScopePresentation={...base,rows,indicator(id,period){
    const original=base.indicator(id,period),row=rows.find(r=>r.id===id),cell=(period.kind==='month'?row?.cells[period.month-1]:row?.periodCells?.[period.period]) as TbxFinancialCell|undefined;
    if(!original||!cell)return original;
    return {...original,value:cell.value??null,cell,availability:cell.availability,provenance:cell.provenance,warning:cell.tooltipExplanation??cell.warning,
      status:cell.status,partial:cell.availability==='partial'||cell.value==null,provisional:true,
      pendingReason:cell.value==null?{state:cell.availability,provenance:cell.provenance,warning:cell.warning}:null};
  }};
  adaptedViews.set(output,view);viewOutputs.set(view,output);return view;
}
