import { periodValueCell } from './planning-period-cell';
import { scenarioCanonical } from './planning-scenario-model';
import { planningRuntimeScope } from './planning-scenario-runtime-presentation';
import { commercialScopeId } from './planning-scenario-commercial-constraints';
import type { FrozenPlanningScenario } from './planning-scenario-model';
import type { IntermediateScopePresentation } from './intermediate-planning-adapter';
import type { TbxFinancialCell } from './planning-tbx-presentation';
import type { IntermediateInventoryNeeds } from './intermediate-planning-needs';
import type { GtcHistoryFilters } from './gtc-history-model';
import type { MonthlyGridRow } from './monthly-planning-grid';
import { presentIntermediateSalesComparison } from './intermediate-sales-comparison';

/** Hydrates computed Worker rows; no formula, allocator, source read or local financial evaluation. */
export function tbxScenarioView(s:FrozenPlanningScenario,original:IntermediateScopePresentation):IntermediateScopePresentation{
 const data=s.tbx!.views.find(v=>scenarioCanonical(v.scope)===scenarioCanonical(original.scope));
 if(!data)return original;
 const rows=structuredClone(data.rows) as MonthlyGridRow[],scope=planningRuntimeScope(original.scope);
 const cell=(id:string,period:Parameters<IntermediateScopePresentation['indicator']>[1])=>{
  const row=rows.find(r=>r.id===id);return !row?null:(period.kind==='month'?row.cells[period.month-1]:row.periodCells?.[period.period]??periodValueCell(row.semester,period.period)) as TbxFinancialCell;
 };
 const indicator:IntermediateScopePresentation['indicator']=(id,period)=>{
  const base=original.indicator(id,period),c=cell(id,period);if(!base||!c)return base;
  return {...base,value:c.value??null,cell:c,availability:c.availability,provenance:c.provenance,warning:c.tooltipExplanation??c.warning,
   status:c.status,partial:c.availability==='partial'||c.value==null,provisional:true,
   pendingReason:c.value==null?{state:c.availability,provenance:c.provenance,warning:c.warning}:null};
 };
 return {...original,rows,indicator,inventoryNeeds(period){
  const old=original.inventoryNeeds(period),target=indicator('stock-target',period),gap=indicator('gap',period);
  const month=period.kind==='month'?period.month:period.period===1?6:12;
  const alloc=s.tbx!.funding.scopes.find(p=>commercialScopeId(planningRuntimeScope(p.selection))===commercialScopeId(scope))?.months.find(p=>p.month===month)?.allocation;
  const amount=(value:number|null):IntermediateInventoryNeeds['stockTarget']=>({value,unit:'MMCLP',state:value===null?'pending':'available',exact:null,reason:target?.provenance??s.tbx!.funding.reason});
  return {...old,targetDays:s.tbx!.targetDays,stockTarget:amount(target?.value??null),signedGap:amount(gap?.value??null),
   excess:amount(gap?.value==null?null:Math.max(0,-gap.value)),additionalPending:amount(alloc?.unfundedCoverage??null),
   minimumNeed:amount(alloc?.minimumNeed??null),minimumAssigned:amount(alloc?.minimumAssigned??null),
   additionalAssigned:amount(alloc?.coverageAssigned??null),shortfall:amount(alloc?.unfundedMinimum??null),
   state:target?.value==null?'pending':'provisional',targetState:target?.value==null?'not-evaluable':'available',
   partial:!!target?.partial||!!gap?.partial,provenance:[s.tbx!.funding.reason]};
 },salesComparison(period){
  const point=(c:TbxFinancialCell,month?:number,p?:1|2|'year')=>({month,period:p,currentSales:c.variationBasis?.currentSales??null,
   referenceSales:c.variationBasis?.referenceSales??null,displayedSales:c.variationBasis?.currentSales??null,value:c.value??null,
   availability:c.value==null?'not-connected' as const:'provisional' as const,partial:!c.variationBasis?.validated,
   comparableTypes:[],totalTypes:0,reason:c.variationBasis?.reason??c.provenance,provenance:c.provenance,warnings:[],
   comparison:{validated:!!c.variationBasis?.validated,referenceState:c.variationBasis?.referenceState??'incomplete' as const}});
  const comparison={referenceYear:original.scope.year-1,months:rows.find(r=>r.id==='variation')!.cells.map((c,i)=>point(c as TbxFinancialCell,i+1)),
   periods:([1,2,'year'] as const).map(p=>({...point(rows.find(r=>r.id==='variation')!.periodCells![p] as TbxFinancialCell,undefined,p),period:p}))};
  return presentIntermediateSalesComparison({scope:original.scope,period,visible:indicator('sales',period),percentage:indicator('variation',period),
   comparison,referenceSource:original.salesComparison(period).referenceSource,revision:JSON.stringify([s.identity.key,s.version])});
 }};
}

/** Same financial sheet vocabulary/order; needs remain available to internal consumers. */
export function tbxFinancialSheetRows(scope:GtcHistoryFilters,rows:MonthlyGridRow[]):MonthlyGridRow[]{
 const general=scope.gender==='__GTC_ALL__';
 const labels:Record<string,string>={
  sales:general?'Venta neta proyectada':'Venta neta · observada y estimada',
  variation:'Variación vs. referencia',margin:general?'Margen estimado (%)':'Margen comercial (%)',
  'accounting-margin':'Margen Contable (%)',opening:'Stock inicial',receipts:'Ingresos previstos',
  adjustments:'Ajustes previstos',cost:general?'Salidas a costo':'Salidas a costo · observadas y estimadas',
  closing:'Stock final proyectado','financial-days':'Días Financieros','coverage-days':'Días Cobertura',
  gmroi:general?'GMROI':'GMROI comercial',
 };
 const units:Record<string,string>={sales:general?'Total · MM CLP':'Observado / Estimado · MM CLP',variation:general?'% · Año anterior '+(scope.year-1):'%',
  margin:general?'Provisional':'Observado / Estimado · %','accounting-margin':'%',opening:'MM CLP · Apertura'+(general?'':' · Provisional'),
  receipts:'MM CLP · Recepciones'+(general?'':' · Provisional'),adjustments:'MM CLP · '+(general?'Calculado':'Provisional'),
  cost:general?'Total · MM CLP':'Observado / Estimado · MM CLP',closing:'MM CLP · Cierre'+(general?'':' · Provisional'),
  'financial-days':general?'Días · Acumulado enero–mes':'Días · Provisional','coverage-days':general?'Días · 12 meses siguientes · Provisional':'Días · Provisional',
  gmroi:general?'Veces · Anualizado enero–mes':'Veces · Provisional'};
 return rows.filter(r=>r.id!=='stock-target'&&r.id!=='gap').map(row=>{
  const format=(cell:MonthlyGridRow['cells'][number])=>cell.kind!=='value'?cell:row.id==='coverage-days'?{...cell,dayDecimals:0 as const}:row.id==='gmroi'?{...cell,ratioDecimals:undefined}:cell;
  const reformatted=['coverage-days','gmroi'].includes(row.id);
  return {...row,label:labels[row.id]??row.label,unit:units[row.id]??row.unit,
   cells:reformatted?row.cells.map(format):row.cells,
   periodCells:reformatted?Object.fromEntries(Object.entries(row.periodCells??{}).map(([p,c])=>[p,format(c)])):row.periodCells,
   displayLabel:undefined,description:row.id==='adjustments'?'Residuo matemático histórico condicionado; ajustes futuros cero supuestos, no movimientos observados.':row.description,
   emphasis:row.id==='sales'?'sales':row.id==='closing'?'closing':row.id==='financial-days'?'days':row.emphasis};
 });
}
