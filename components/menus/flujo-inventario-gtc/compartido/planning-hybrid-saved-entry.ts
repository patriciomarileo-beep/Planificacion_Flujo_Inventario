import type { IntermediateAdapterInput } from './intermediate-planning-adapter';
import { createIntermediatePlanningAdapter } from './intermediate-planning-adapter';
import { createPlanningScenarioSession } from './planning-scenario-session';
import { freezeScenario, scenarioAssert } from './planning-scenario-model';
import type { PlanningRuntimeEntry } from './planning-scenario-runtime';
import type { PlanningScenarioSession } from './planning-scenario-session-model';
import type { HybridBrowserRecovery } from '../../../../lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-browser';
import type { MonthlyGridRow } from './monthly-planning-grid';
import type { PlanningModelIdentity } from './planning-data-model';
import { selectedScenarioBusinesses } from './planning-scenario-business-periods';
import { GTC_ALL } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import type { ComponentProps } from 'react';
import type { PlanificacionFlujoInventario } from '../planificacion/flujo-inventario-gtc-planificacion';

/** Bind the usual General sheet to the verified archive; no readers or new financial methodology. */
export function hybridSavedGeneralSheetProps(entry:PlanningRuntimeEntry):ComponentProps<typeof PlanificacionFlujoInventario>{
 const {session,saved}=entry,s=session.original;
 scenarioAssert(saved?.authorized&&saved.ready,'saved-access','La planificación guardada no está autorizada.');
 const context=s.identity,source=s.inventory!.source,state=session.applied.financial?.scenario??session.applied.commercial;
 const scope={...context,collection:GTC_ALL,gender:GTC_ALL,type:GTC_ALL};
 const revision=JSON.stringify([entry.key,session.applied.version,state.version]);
 const businessMonths=Object.fromEntries(saved.packet.recovery.general.months.map(row=>[`${row.year}-${row.month}`,
   selectedScenarioBusinesses(state,{kind:'general'},{kind:'month',month:row.month}).businesses.map(line=>({name:line.originalName,
     sales:line.effective.sales,cost:line.effective.cost,margin:line.effective.margin}))]));
 const unchanged=()=>{};
 return {year:context.year,historicalRatioScope:context,rows:saved.packet.recovery.general.months,
   scenarioMonths:state.inventory!.general as ComponentProps<typeof PlanificacionFlujoInventario>['scenarioMonths'],
   history:source.history as ComponentProps<typeof PlanificacionFlujoInventario>['history'],
   context:source.generalContext as ComponentProps<typeof PlanificacionFlujoInventario>['context'],
   financialSummaryBinding:{context:scope,sourceContext:scope,revision,expectedRevision:revision,state:'ready',error:null},
   historicalAccountingMargin:s.indicators!.source.accounting as ComponentProps<typeof PlanificacionFlujoInventario>['historicalAccountingMargin'],
   hybridRoyalty:session.hybridRoyalty?.source as ComponentProps<typeof PlanificacionFlujoInventario>['hybridRoyalty']??null,salesSourceResponse:s.originals.totals as ComponentProps<typeof PlanificacionFlujoInventario>['salesSourceResponse'],
   salesScenario:'Captura guardada',salesSource:'toolbox',budget:null,businessMonths,editedBusinessMonths:[],
   monthlySales:{},monthlyMargins:{},monthlyCosts:{},salesMarginBases:{},receipts:{},comparisonYears:[],
   showToolboxReference:false,showToolboxMarginReference:false,onComparisonYearsChange:unchanged,
   onToolboxReferenceChange:unchanged,onToolboxMarginReferenceChange:unchanged,onSalesChange:unchanged,onMarginChange:unchanged,
   onResetMargin:unchanged,onCostChange:unchanged,onResetCost:unchanged,onReceiptChange:unchanged,onResetMonth:unchanged,onBusinessChange:unchanged};
}
export function hybridSavedRuntimeEntry(raw:PlanningScenarioSession,packet:HybridBrowserRecovery,identity:PlanningModelIdentity):PlanningRuntimeEntry{
 const session=freezeScenario(raw) as PlanningScenarioSession,s=session.original,meta=packet.recovery.metadata;
 scenarioAssert(identity.model==='hybrid'&&meta.identity.model==='hybrid'&&meta.identity.permissionScope===identity.permissionScope
  &&s.inventory?.source.hybridFinancialPreparation?.identity.permissionScope===identity.permissionScope&&session.draft===null,'saved-identity','Planificación de otro contexto o permisos.');
 const header=JSON.parse(packet.plan.tables.general[0].DETALLE_JSON).hybrid.manifest;
 scenarioAssert(header.save.id===meta.id&&header.context.brand===s.identity.brand&&header.context.className===s.identity.className&&header.context.year===s.identity.year,'saved-context','Contexto guardado incompatible.');
 createPlanningScenarioSession(s,session.sources,'shadow',true);
 const inv=s.inventory!,ind=s.indicators!,context={brand:s.identity.brand,className:s.identity.className,year:s.identity.year};
 const viewInput={context,catalog:ind.source.catalog,state:'ready' as const,error:null,includeBusinessDetails:true,cacheRevisionReads:true,
  finance:{snapshot:inv.source.snapshot,active:true,loading:false,error:null},commercial:{distribution:s.originals.commercial,source:s.originals.totals,loading:false,error:null},
  business:{matrix:s.businessDistribution?.originalMatrix??null,loading:false,error:null,requested:true},
  projectedReceipts:null,replenishment:inv.originals.distribution,coverageHorizon:ind.source.horizon,now:()=>ind.source.now} as unknown as IntermediateAdapterInput;
 const adapter=createIntermediatePlanningAdapter(viewInput);adapter.captureImmutableOriginal();
 const key='saved:'+meta.id+':'+meta.updatedAt;
 return {key,session,adapter,viewInput,initializationMs:0,general:null,
  saved:{packet,editable:packet.recovery.editable,ready:false,authorized:true},validity:packet.recovery.validity??undefined};
}
/** Reuse General's existing row templates, labels and total rules; hydrate only stored scalar cells. */
export function hybridSavedGeneralRows(entry:PlanningRuntimeEntry,rows:MonthlyGridRow[]):MonthlyGridRow[]{
 const packet=entry.saved?.packet;if(!packet)return rows;
 const columns:Record<string,string>={sales:'VENTA_NETA',margin:'MARGEN_PCT',opening:'STOCK_INICIAL',receipts:'INGRESOS_PREVISTOS',adjustments:'AJUSTES_PREVISTOS',cost:'SALIDAS_COSTO',closing:'STOCK_FINAL',variation:'VARIACION_PCT','financial-days':'DIAS_INVENTARIO','coverage-days':'DIAS_COBERTURA',gmroi:'GMROI'};
 return rows.map(row=>{const column=columns[row.id];if(!column)return row;
  const cells=row.cells.map((old,i)=>{const record=packet.plan.tables.general.find(r=>r.MES===i+1)!;return {kind:'value' as const,...(old.kind==='value'?old:{}),value:(record as unknown as Record<string,number|null>)[column],provenance:'Planificación Híbrida guardada · '+record.ID_GUARDADO};});
  return {...row,cells,semester:row.semester?{...row.semester,values:cells.map((c,i)=>({month:i+1,value:c.value??null}))}:row.semester};
 });
}
