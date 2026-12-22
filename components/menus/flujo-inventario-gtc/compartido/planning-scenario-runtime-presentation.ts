import { GTC_ALL } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import { expandHybridScenarioMetadata } from './planning-hybrid-text';
import { scenarioCommercialResult } from './planning-scenario-commercial-periods';
import { selectedScenarioInventory } from './planning-scenario-inventory-periods';
import { selectedScenarioBusinesses } from './planning-scenario-business-periods';
import { indicatorKey } from './planning-scenario-indicators-model';
import { calculateAnnual, calculateSemester } from './semester-totals';
import { intermediateInventoryTargets } from './intermediate-inventory-target';
import { presentIntermediateInventoryNeeds } from './intermediate-planning-needs';
import { scenarioIndicatorInputs } from './planning-scenario-indicators';
import { intermediateSalesVariation } from './intermediate-sales-variation';
import { presentIntermediateSalesComparison } from './intermediate-sales-comparison';
import { hybridFinancialCalendarActive } from './planning-hybrid-financial-calendar';
import { HYBRID_RECONCILED_RECEIPT_METHOD } from './planning-hybrid-financial-preparation';
import type { ScenarioAccountingEvaluation } from './planning-scenario-financial-model';
import type { ScenarioReadonly } from './planning-scenario-model';
import type { FrozenPlanningScenario, ScenarioScope, PlanningScenario } from './planning-scenario-model';
import type { MonthlyGridRow, MonthlyValueCell } from './monthly-planning-grid';
import type { IntermediateScopePresentation, IntermediateIndicatorPeriod } from './intermediate-planning-adapter';
import type { GtcHistoryFilters } from './gtc-history-model';
import type { ScenarioIndicatorId } from './planning-scenario-indicators-model';
import type { PlanningChartMonth } from './planning-chart-model';

/** Charts consume the grid's effective amounts, including nulls; no financial calculation occurs here. */
export function planningRuntimeChartMonths(calendar:readonly PlanningChartMonth[],rows:readonly MonthlyGridRow[]):PlanningChartMonth[]{
  return calendar.map(month=>{
    const value=(id:'closing'|'receipts'|'cost')=>{
      const cell=rows.find(row=>row.id===id)?.cells[month.month-1];
      return cell?.kind==='editable'?cell.props.exactValue??null:cell?.value??null;
    };
    return {year:month.year,month:month.month,closing:value('closing'),receipts:value('receipts'),cost:value('cost')};
  });
}

export const planningRuntimeScope=(scope:GtcHistoryFilters):ScenarioScope=>scope.gender===GTC_ALL?{kind:'general'}
  :scope.type===GTC_ALL?{kind:'gender',gender:JSON.parse(scope.gender)}:{kind:'type',gender:JSON.parse(scope.gender),type:JSON.parse(scope.type)};
/** Map calculated contracts into the existing rows, without calculating any financial ratio or allocation. */
export function effectivePlanningRuntimeRows(s:FrozenPlanningScenario,scope:ScenarioScope,rows:MonthlyGridRow[],accounting?:readonly ScenarioReadonly<ScenarioAccountingEvaluation>[],indicatorPoints?:ReadonlyMap<string,NonNullable<FrozenPlanningScenario['indicators']>['points'][number]>,resolveMetadata=true):MonthlyGridRow[]{
  const dynamicGeneral=scope.kind==='general'&&hybridFinancialCalendarActive(s.inventory?.source.hybridFinancialPreparation);
  if(!s.version&&!dynamicGeneral)return resolveMetadata?expandHybridScenarioMetadata(s,rows):rows;
  const present=(value:MonthlyGridRow[])=>resolveMetadata?expandHybridScenarioMetadata(s,value):value;
  const scopeId=scope.kind==='general'?'general':JSON.stringify([scope.gender,scope.kind==='type'?scope.type:null]);
  const currentFlow=s.inventory!.scopes.find(p=>p.id===scopeId)!;
  const originalFlow=s.inventory!.originals.scopes.find(p=>p.id===scopeId)!;
  const flows=new Map<string|number,ReturnType<typeof selectedScenarioInventory>>();
  const unchangedFlow=(month:number,field:'opening'|'receipts'|'adjustments'|'closing')=>{
    const a=currentFlow.months.find(p=>p.month===month),b=originalFlow.months.find(p=>p.month===month);
    return !!a&&!!b&&a[field]===b[field]&&a.partial===b.partial&&a.availability===b.availability&&JSON.stringify(a.financialIds)===JSON.stringify(b.financialIds);
  };
  const cell=(id:string,period:{kind:'month';month:number}|{kind:'period';period:1|2|'year'},old:MonthlyValueCell,businessName?:string|null):MonthlyValueCell=>{
    if(businessName!==undefined){
      const b=selectedScenarioBusinesses(s,scope,period).businesses.find(b=>b.originalName===businessName||b.label===businessName);
      if(!b||!['sales','margin','cost'].includes(id))return old;
      const v=b.effective,value=id==='margin'?v.margin:id==='cost'?v.cost:v.sales;
      const originalValue=id==='margin'?b.original.margin:id==='cost'?b.original.cost:b.original.sales;
      if(value===originalValue&&v.partial===b.original.partial)return old;
      return {...old,value,provenance:v.provenance,availability:value===null?'not-connected':v.partial?'partial':'provisional',warning:v.reason??b.warning??undefined};
    }
    const indicator=indicatorPoints?indicatorPoints.get(indicatorKey(scope,id as ScenarioIndicatorId,period)):s.indicators?.points.find(p=>p.key===indicatorKey(scope,id as ScenarioIndicatorId,period));
    if(indicator)return {...old,...indicator.cell};
    if(id==='accounting-margin'&&scope.kind==='general'){
      if(!s.version)return old;
      const p=accounting?.find(p=>JSON.stringify(p.period)===JSON.stringify(period));
      return {...old,value:p?.percent??null,provenance:p?.provenance??'Referencia contable efectiva pendiente.',availability:p?.percent==null?'not-connected':'provisional',warning:p?.reason??undefined};
    }
    if(['sales','margin','cost'].includes(id)){
      const result=scenarioCommercialResult(s,scope,period),v=result.effective;
      const base=result.original;
      const value=!v?null:id==='sales'?v.sales:id==='cost'?v.cost:v.marginPercent;
      const originalValue=!base?null:id==='sales'?base.sales:id==='cost'?base.cost:base.marginPercent;
      if(value===originalValue&&v?.partial===base?.partial)return old;
      return {...old,value,provenance:v?.provenance??old.provenance,availability:value===null?'not-connected':v?.partial?'partial':'provisional'};
    }
    if(['opening','receipts','adjustments','closing'].includes(id)){
      const key=period.kind==='month'?period.month:String(period.period);
      let flow=flows.get(key);
      if(!flow){flow=selectedScenarioInventory(s,scope,period);flows.set(key,flow);}
      const field=id as 'opening'|'receipts'|'adjustments'|'closing';
      const months=period.kind==='month'?[period.month]:Array.from({length:period.period==='year'?12:6},(_,i)=>i+1+(period.period===2?6:0));
      const dependencies=field==='opening'?[months[0]]:field==='closing'?[months.at(-1)!]:months;
      const estimated=dynamicGeneral&&(field==='receipts'||field==='adjustments')&&s.inventory!.source.hybridFinancialPreparation!
        .scopes.find(p=>p.scope.kind==='general')!.months.some(p=>months.includes(p.month)
          &&p.effectiveReceipts.estimationMethod===HYBRID_RECONCILED_RECEIPT_METHOD);
      const value='effective'in flow?flow.effective![field]:flow.fields[field].value;
      if(!estimated&&dependencies.every(month=>unchangedFlow(month,field))&&(!dynamicGeneral||old.value===value))return old;
      if('effective'in flow){const v=flow.effective!;return {...old,value:v[field],provenance:v.provenance,
        ...(dynamicGeneral?{tooltipExplanation:v.provenance}:{}),availability:v[field]===null?'not-connected':v.availability==='infeasible'?'invalid':v.partial||estimated?'partial':'provisional',negative:field==='closing'&&v[field]!==null&&v[field]!<0};}
      const v=flow.fields[field];return {...old,value:v.value,provenance:v.description,
        ...(estimated?{tooltipExplanation:v.description}:{}),availability:v.value===null?'not-connected':v.partial?'partial':'provisional'};
    }
    return old;
  };
  return present(rows.map(r=>{
    const convert=(cells:typeof r.cells,business?:string|null)=>cells.map((c,i)=>cell(r.id,{kind:'month',month:i+1},c.kind==='value'?c:{kind:'value',value:c.props.exactValue??null,provenance:c.props.origin},business));
    const periods=(row:Pick<MonthlyGridRow,'periodCells'|'semester'>,business?:string|null)=>Object.fromEntries(([1,2,'year'] as const).map(p=>{
      const existing=row.periodCells?.[p];const fallback=p==='year'?calculateAnnual(row.semester):calculateSemester(row.semester,p);
      return [p,cell(r.id,{kind:'period',period:p},existing??{kind:'value',value:fallback.value,provenance:fallback.description},business)];
    }));
    return {...r,cells:convert(r.cells),periodCells:periods(r),breakdown:r.breakdown?.map(b=>({...b,cells:convert(b.cells,b.business?.originalName??b.label),periodCells:periods(b,b.business?.originalName??b.label)}))};
  }));
}
export function effectivePlanningRuntimeView(s:FrozenPlanningScenario,original:IntermediateScopePresentation):IntermediateScopePresentation {
  if(!s.version)return original;
  const scope=planningRuntimeScope(original.scope),rows=effectivePlanningRuntimeRows(s,scope,original.rows);
  const indicator:IntermediateScopePresentation['indicator']=(id,period)=>{
    if(period.year!==s.identity.year)throw Error('Período de otro escenario.');
    const base=original.indicator(id,period),row=rows.find(r=>r.id===id);
    if(!row)return base;
    const c=period.kind==='month'?row.cells[period.month-1]:row.periodCells?.[period.period];
    if(!c||c.kind!=='value')return base;
    if(!base)return null;
    const point=s.indicators?.points.find(p=>p.key===indicatorKey(scope,id as ScenarioIndicatorId,period));
    return {...base,value:c.value??null,cell:c,availability:c.availability,provenance:c.provenance,warning:c.warning,status:c.status,
      partial:point?.partial??c.availability==='partial',provisional:true,pendingReason:c.value==null?{state:c.availability,provenance:c.provenance,warning:c.warning}:null};
  };
  let inputs:ReturnType<typeof scenarioIndicatorInputs>|undefined;
  return {...original,rows,indicator,inventoryNeeds(period:IntermediateIndicatorPeriod){
    const mutable=s as PlanningScenario;
    inputs??=scenarioIndicatorInputs(mutable,mutable.indicators!.source,false);
    const targets=intermediateInventoryTargets(mutable.inventory!.source.snapshot,inputs.c,inputs.d,original.scope,undefined,s.indicators!.source.now);
    return expandHybridScenarioMetadata(s,presentIntermediateInventoryNeeds(targets,inputs.d,original.scope,period,original.inventoryNeeds(period).universe.selectedIds));
  },salesComparison(period){
    const mutable=s as PlanningScenario;
    inputs??=scenarioIndicatorInputs(mutable,mutable.indicators!.source,false);
    const comparison=intermediateSalesVariation(rows,original.scope,mutable.inventory!.source.snapshot,inputs.c,s.indicators!.source.now);
    const reference=original.salesComparison(period).referenceSource;
    return expandHybridScenarioMetadata(s,presentIntermediateSalesComparison({scope:original.scope,period,visible:indicator('sales',period),percentage:indicator('variation',period),
      comparison,referenceSource:reference,revision:JSON.stringify([s.identity.key,s.version])}));
  }};
}
