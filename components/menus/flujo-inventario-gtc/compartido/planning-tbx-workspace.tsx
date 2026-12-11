'use client';
import { adaptTbxAccountingView } from './planning-tbx-accounting';
import { adaptTbxGeneralFinancialView, tbxGeneralFinancialOutput } from './planning-tbx-general-output';
import { tbxFinancialSheetRows } from './planning-tbx-scenario-presentation';
import { usePlanningTbxScenario } from './use-planning-tbx-scenario';
import { usePlanningScopeEditor } from './planning-scenario-type-editor';
import { planningRuntimeEntryCurrent } from './planning-scenario-runtime';
import { PlanningTbxReplenishmentPanel } from './planning-tbx-replenishment-panel';
import { TBX_REPLENISHMENT_NOTICE } from './planning-tbx-replenishment';
import { TBX_INVENTORY_TARGET_DAYS, TBX_INVENTORY_PROJECTION_NOTICE } from './planning-tbx-inventory';
import type { TbxInventoryTargetDays } from './planning-tbx-inventory';
import { PlanningTbxCommercialReconciliation } from './planning-tbx-commercial-reconciliation';
import { usePlanningScenarioRuntime } from './planning-scenario-runtime-provider';
import { usePlanningDisplay } from './planning-display';
import { formatPlanningMoney, formatPlanningMargin } from './planning-number-format';
import { TBX_AUXILIARY_2027_NOTICE, TBX_COMMERCIAL_ESTIMATE_NOTICE } from './planning-tbx-commercial';
import{useMemo,useState}from'react';
import type{ReactNode}from'react';
import{GTC_ALL,gtcValue}from'../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import{MonthlyPlanningGrid,periodValueCell}from'./monthly-planning-grid';
import{PlanningCharts}from'./planning-charts';
import{PlanningFinancialSummary}from'./planning-financial-summary';
import{planningFinancialSummary}from'./planning-financial-summary-model';
import{TBX_UNIT_NOTICE,TBX_STOCK_NOTICE,TBX_RESIDUE_NOTICE,TBX_FINANCIAL_DAYS_NOTICE,TBX_COMMERCIAL_GMROI_NOTICE,TBX_COVERAGE_DAYS_NOTICE}from'./planning-tbx-presentation';
import{IntermediateTypeAnalysis}from'./intermediate-type-analysis';
import {gtcHistoryKey} from './gtc-history-model';
import type{GtcHistoryFilters}from'./gtc-history-model';
import type{TbxFinancialOriginals}from'./planning-tbx-originals';
import type{PlanningTbxBundle}from'./planning-tbx-model';
import type{TbxFinancialCell}from'./planning-tbx-presentation';
import type{TypeAnalysisViewState}from'./intermediate-type-analysis-navigation';
import styles from'./flujo-inventario-gtc.module.css';
export function PlanningTbxWorkspace({scope,bundle,originals,loading,error,retry,navigation,analysis,onChooseType,onReturnToGender}:{
 scope:GtcHistoryFilters;bundle:PlanningTbxBundle|null;originals:TbxFinancialOriginals|null;loading:boolean;error:string|null;retry:()=>void;navigation:ReactNode;
 analysis:{visible:boolean;state:TypeAnalysisViewState};onChooseType:(type:string,state:TypeAnalysisViewState)=>void;onReturnToGender:()=>void}){
 const {moneyDecimals}=usePlanningDisplay();
 const adapter=useMemo(()=>!error&&originals?originals.workingPresentation():null,[originals,error]),[expanded,setExpanded]=useState({sales:false,cost:false,margin:false});
 const runtime=usePlanningScenarioRuntime();
 const targetDays=bundle&&runtime?runtime.registry.inventoryTarget(bundle.context,bundle.identity):30;
 const laterOriginals=!!bundle&&Object.values(bundle.tables).some(t=>t.rows.some(r=>Number(r.ANO)===scope.year&&Number(r.MES)>8));
 const editing=!laterOriginals&&!!runtime?.tbxEditing&&scope.year===2026&&scope.collection===GTC_ALL;
 const direct=usePlanningTbxScenario(!error?originals:null,targetDays,editing);
 const entry=direct.entry,held=entry?runtime?.registry.existingEditor(entry)?.snapshot():null;
 const scenario=held?.candidate??entry?.session.applied.financial?.scenario??entry?.session.applied.commercial;
 const read=(selection:GtcHistoryFilters)=>entry&&runtime&&originals?runtime.registry.read(entry,selection,true,originals.source.identity):adapter!.read(selection,targetDays);
 const candidateView=useMemo(()=>{try{const view=!error&&adapter?read(scope):null;const effective=view&&originals?adaptTbxGeneralFinancialView(view,originals,targetDays,scenario):view;return {view:effective&&bundle?adaptTbxAccountingView(effective,bundle):effective,commonGeneral:effective?tbxGeneralFinancialOutput(effective):null,error:null};}catch(e){return {view:null,commonGeneral:null,error:e instanceof Error?e.message:'Escenario no disponible.'};}},
  [entry,originals,adapter,bundle,targetDays,scope.brand,scope.className,scope.year,scope.collection,scope.gender,scope.type,runtime?.revision,loading,error]);
 const disclosed=(candidateView.view?tbxFinancialSheetRows(scope,candidateView.view.rows):[]).map(r=>r.breakdown?{...r,breakdown:expanded[r.id as 'sales'|'cost'|'margin']?r.breakdown:[],disclosure:{text:'Por Canal',expanded:expanded[r.id as 'sales'|'cost'|'margin'],onToggle:()=>setExpanded(x=>({...x,[r.id]:!x[r.id as 'sales'|'cost'|'margin']})),label:'Por Canal'}}:r)??[];
 const scopeEditor=usePlanningScopeEditor(entry,scope,disclosed,editing&&!!entry&&planningRuntimeEntryCurrent(entry)&&!analysis.visible,scope.gender===GTC_ALL?month=>
  (candidateView.view?.rows.find(r=>r.id==='variation')?.cells[month-1] as TbxFinancialCell|undefined)?.variationBasis?.referenceSales??null:undefined);
 const analysisAdapter=useMemo(()=>entry&&runtime&&originals?{read,types:(gender:string)=>adapter!.types(gender,targetDays).map(v=>read(v.scope))}:adapter?.forTarget(targetDays)??null,
  [entry,originals,adapter,targetDays,runtime?.revision]);

 if(error||direct.error||candidateView.error)return <div className={styles.warning} role="alert" data-tbx-state="error">Escenario no disponible · {error??direct.error??candidateView.error} <button type="button" className={styles.targetButton} onClick={retry}>Reintentar Modelo TBX</button></div>;
 if(!adapter||!bundle||!originals)return <div className={styles.emptyState} role="status" data-tbx-state="loading">Cargando Modelo TBX…</div>;
 const prepared=originals.read(scope,targetDays),funding=scenario?.tbx?.funding??originals.futurePlan(targetDays);
 const referenceOnly=candidateView.view?.rows.find(r=>r.id==='receipts')?.cells.slice(8).some(c=>(c as TbxFinancialCell).futureBudget?.basis==='independent-reference')??false;
 const inventoryNotice=(referenceOnly?'El contexto muestra necesidades e inventario de referencia independientes; no asignaciones financiadas. ':'')+(editing?'Editor TBX experimental: solo operaciones futuras compatibles, sin modificar fuentes ni históricos. '+funding.reason.replace(' ni habilita edición.','.').replace('solo lectura.','planificación en memoria.'):(funding.publishable?TBX_REPLENISHMENT_NOTICE:TBX_INVENTORY_PROJECTION_NOTICE));
 const commercialNotice=funding.publishable?'Plan comercial provisional: General C como control; Género C como referencia separada; A en Tipos estables y sus subtotales. Presupuesto de ingresos compartido. Los contextos incompletos siguen parciales.':TBX_COMMERCIAL_ESTIMATE_NOTICE;
 const view=candidateView.view!,rows=scopeEditor.rows;
 const generalGmroiAvailable=scope.gender===GTC_ALL&&!!view.rows.find(r=>r.id==='gmroi')?.cells.some(c=>c.kind==='value'&&c.value!=null);
 const generalGmroiNotice=generalGmroiAvailable?'GMROI contable general condicionado en los meses con margen contable y cierres directos completos; períodos incompletos pendientes.':'GMROI contable general pendiente.';

 const summary=planningFinancialSummary({context:scope,expectedRevision:bundle.sourceKey,state:'ready',
  source:scope.gender===GTC_ALL?{kind:'general',context:scope,revision:bundle.sourceKey,rows:view.rows,resolvePeriodCell:periodValueCell}
   :{kind:'intermediate',revision:bundle.sourceKey,view}});
 const commonGeneral=candidateView.commonGeneral;
 const computed=scenario?.tbx?.views.find(v=>gtcHistoryKey(v.scope)===gtcHistoryKey(scope));
 const commercialPlan=adapter.commercialReconciliation(),auxiliaryHorizon=commonGeneral?.horizon??computed?.horizon??adapter.auxiliaryCommercialHorizon(scope,targetDays),inventory=commonGeneral?.projection??computed?.inventory??adapter.inventoryProjection(scope,targetDays);
 const money=(value:number|null)=>value===null?'Pend.':formatPlanningMoney(value,moneyDecimals);
 // Same annual card titles as V2; TBX retains its direct-source/coverage disclosure,
 // rather than inheriting the legacy "attributed history" subtitle.
 summary.presentation='historical';
 for(const indicator of summary.indicators){const row=view.rows.find(r=>r.id===indicator.sourceRowId);
  const cell=row?.periodCells?.year as TbxFinancialCell|undefined;if(!cell)continue;
  indicator.coverage=indicator.id==='closing'?{months:cell.value==null?[]:[12],expectedMonths:[12],state:cell.value==null?'missing':'complete'}:cell.coverage;
  if((!funding.publishable||referenceOnly)&&indicator.id==='receipts')indicator.warnings.push('Las necesidades futuras son referencias independientes, no asignaciones financiadas.');
 }
 const chartValue=(id:string,month:number)=>{const c=view.rows.find(r=>r.id===id)?.cells[month-1] as TbxFinancialCell|undefined;
  return c&&(c.financialCompatible||c.commercialEstimate||c.inventoryProjection||id==='closing'&&c.value!=null&&c.availability==='provisional')?c.value??null:null;};
 const chartRows=Array.from({length:12},(_,i)=>({year:scope.year,month:i+1,closing:chartValue('closing',i+1),receipts:chartValue('receipts',i+1),cost:chartValue('cost',i+1)}));
 const compatible=adapter.catalog.combinations.some(r=>scope.gender===GTC_ALL||gtcValue(r.gender)===scope.gender&&(scope.type===GTC_ALL||gtcValue(r.type)===scope.type));
 const stock=bundle.tables.stock.rows.filter(r=>Number(r.ANO)===scope.year&&(scope.gender===GTC_ALL||gtcValue(r.GENERO_NAME===null?null:String(r.GENERO_NAME))===scope.gender)&&(scope.type===GTC_ALL||gtcValue(r.TIPO_NAME===null?null:String(r.TIPO_NAME))===scope.type)&&(scope.collection===GTC_ALL||gtcValue(r.COLECCION_NAME===null?null:String(r.COLECCION_NAME))===scope.collection));
 const hasRecords=Object.values(bundle.tables).some(t=>t.rows.length>0);
 const visibleMonths=[...new Set(Object.values(bundle.tables).flatMap(t=>t.rows.filter(r=>Number(r.ANO)===scope.year).map(r=>Number(r.MES))))].sort((a,b)=>a-b);
 return <div className={styles.panelStack} data-tbx-state={hasRecords?'partial':'no-records'} data-tbx-source-key={bundle.sourceKey} data-tbx-originals-key={prepared.key} data-tbx-originals-source={prepared.sourceIdentity} data-tbx-working-state={funding.publishable?'partial':funding.state}>
  <p className={styles.warning} role="status">{hasRecords?'Datos disponibles · Información parcial':'Sin registros del contexto'} · Validaciones pendientes · {editing?'Edición experimental en memoria':'Solo lectura'}. {TBX_UNIT_NOTICE} {commercialPlan.active&&commercialNotice}</p>
  {laterOriginals&&runtime?.tbxEditing&&<p className={styles.warning} role='status'>Históricos posteriores al corte provisional: se conserva la lectura directa y se protege la edición.</p>}
  {!compatible&&<p className={styles.warning} role="status" data-tbx-selection-missing>La selección actual no tiene registros en Modelo TBX. Se conservan los filtros; selecciona otro Género o Tipo para continuar.</p>}
  {analysis.visible?<IntermediateTypeAnalysis scope={scope} catalog={adapter.catalog} adapter={analysisAdapter} inventoryTargetDays={targetDays} navigation={navigation} state={analysis.state}
    sourceNotice={'Modelo TBX · Histórico directo en MM CLP bajo hipótesis CLP. Margen comercial condicionado; DF y GMROI comercial de Género/Tipo condicionados, compartidos con la hoja. Días Cobertura estimados y condicionados cuando existen stock y doce costos compatibles; '+generalGmroiNotice+' Stocks candidatos y objetivo seleccionado compartidos con la hoja; sin edición ni conciliación certificada. Acumulados parciales identificados.'}
    onChooseType={onChooseType} onReturnToGender={onReturnToGender}/>:<>
   {navigation}{loading&&<p role='status'>Revalidando la vigencia · Se conserva el escenario y el borrador.</p>}{editing&&direct.loading&&<p role='status'>Preparando editor y originales TBX…</p>}<PlanningFinancialSummary summary={summary}/>


   <div className={styles.targetControls} data-tbx-inventory-target={targetDays}>
    <label>Objetivo provisional de inventario TBX<select aria-label="Objetivo de inventario TBX" value={targetDays}
      onChange={event=>runtime?.registry.setInventoryTarget(bundle.context,Number(event.target.value) as TbxInventoryTargetDays,bundle.identity)}>
      {TBX_INVENTORY_TARGET_DAYS.map(days=><option key={days} value={days}>{days} días</option>)}
    </select></label>
    <p role="status">{funding.publishable&&!referenceOnly?scope.gender===GTC_ALL?'Presupuesto general Sep–Dic: ':'Ingresos financiados Sep–Dic: ':'Referencia independiente Sep–Dic: '}<output data-tbx-projected-receipts={inventory.receiptsTotal??undefined}>{money(inventory.receiptsTotal)} MM CLP</output> · {inventory.state==='available'?'Trayectoria condicionada':'Información insuficiente'}. Presupuesto compartido; conciliación parcial. {editing&&'Cada objetivo de cobertura conserva su escenario en memoria; no se trasladan modificaciones automáticamente entre objetivos.'}</p>
   </div>
   <p className={styles.planningChartNote} data-tbx-inventory-policy>{inventoryNotice} {inventory.state!=='available'&&inventory.reason}</p>
   <details className={styles.projectionReferences}><summary>Detalles de la planificación</summary>
    <PlanningTbxReplenishmentPanel editing={editing} plan={funding} scope={scope} referenceRows={prepared.rows}/>
   </details>
   <MonthlyPlanningGrid mode="class" appearance="patricio-2026" provenanceLegend="Histórico TBX y estimaciones comerciales · Est. = estimado · MM CLP condicionados · Sin conciliación certificada" compact year={scope.year} heading={'Hoja financiera · Modelo TBX · '+scope.year}
    regionLabel="Hoja mensual Modelo TBX" cellTooltipContext={'Modelo TBX · '+scope.brand+' / '+scope.className+' / '+scope.gender+' / '+scope.type} rows={rows} actions={scopeEditor.actions} localPlan readOnlyScenario={!editing||!entry} readOnlyLabel="Modelo TBX · Solo lectura · Validaciones pendientes"
    scenarioHeader={{summary:editing?'Modelo TBX · Edición experimental · Información parcial':'Modelo TBX · Solo lectura · Información parcial',information:<p>{TBX_UNIT_NOTICE} {TBX_STOCK_NOTICE} {TBX_COVERAGE_DAYS_NOTICE} {commercialPlan.active?commercialNotice:'Sin estimación comercial compatible.'} {inventoryNotice} Sin reconstrucción histórica ni mezcla con Modelo actual. Los acumulados de flujos incluyen solo meses compatibles; recepción julio/agosto queda excluida.</p>}}
    context={<p>{TBX_UNIT_NOTICE}</p>} groupDescriptions={{commercial:funding.publishable?'General C · Tipos A · Género: subtotal respaldado y referencia C separada':'Referencias independientes · Reparto no publicado',inventory:funding.publishable?'Histórico directo · Futuro: reparto financiado, mínimos antes que cobertura · Parcial':'Histórico directo y referencias C independientes'}} caption={'Histórico directo y estimación comercial TBX. MM CLP bajo hipótesis CLP. Acumulados parciales con meses incluidos; stocks y residuo condicionados; variación, DF y GMROI comercial de Género/Tipo históricos, mixtos o proyectados identificados; Días Cobertura estimados y condicionados cuando existen stock y doce costos compatibles; '+generalGmroiNotice+''}
    months={Array.from({length:12},(_,i)=>{const estimated=view.rows.some(r=>(r.cells[i] as TbxFinancialCell).commercialEstimate||(r.cells[i] as TbxFinancialCell).inventoryProjection);
      return {month:i+1,provenance:{kind:estimated?(visibleMonths.includes(i+1)?'mixed' as const:'projected' as const):visibleMonths.includes(i+1)?'historical' as const:'pending' as const,
       label:estimated?(visibleMonths.includes(i+1)?'Mixto' as const:'Proyectado' as const):visibleMonths.includes(i+1)?scope.gender===GTC_ALL?'REAL' as const:'Histórico' as const:'Pendiente' as const,
       description:estimated?(funding.publishable?'Presupuesto General C y asignaciones financiadas a Tipos A; subtotales de Género parciales. Ingresos planificados, no compras confirmadas; ajustes cero supuestos.':'Referencias independientes C/A; reparto no publicado; ingresos necesarios, no compras confirmadas; ajustes cero supuestos.'):visibleMonths.includes(i+1)?'Existen registros; no certifica cierre financiero.':'Sin registros ni estimación compatible; no equivale a cero.',historicalConcepts:view.rows.filter(r=>{const c=r.cells[i] as TbxFinancialCell;return visibleMonths.includes(i+1)&&!c.commercialEstimate&&!c.inventoryProjection&&(!c.indicatorBasis||c.indicatorBasis.kind==='historical');}).map(r=>r.id)}};})}
    comparisons={{availableYears:[],selectedYears:[],onYearsChange:()=>{},toolbox:{visible:false,enabled:false,onChange:()=>{}},toolboxMargin:{visible:false,enabled:false,onChange:()=>{}}}}
    canRestoreMonth={month=>!!scopeEditor.restoreMonth&&!!scenario?.operations.some(o=>o.active&&'month'in o.command.action&&o.command.action.month===month)} onRestoreMonth={month=>{void scopeEditor.restoreMonth?.(month);}} footnote={TBX_UNIT_NOTICE+' '+inventoryNotice+' '+TBX_RESIDUE_NOTICE+' '+TBX_FINANCIAL_DAYS_NOTICE+' '+TBX_COMMERCIAL_GMROI_NOTICE+' '+TBX_COVERAGE_DAYS_NOTICE+' No hay equivalencia aprobada Canal/Negocio. Julio/agosto de recepción: escala incompatible y excluida de cálculos. No se proyecta desde stocks incompletos.'}/>
   {editing&&<p className={styles.planningChartNote}>El bloque siguiente conserva las referencias comerciales originales C/A. Las modificaciones del candidato se muestran en la hoja, tarjetas, gráficos y presupuesto de trabajo.</p>}
   <PlanningTbxCommercialReconciliation plan={commercialPlan}/>
   <p className={styles.planningChartNote}>{funding.publishable?inventoryNotice:editing?'Reparto de inventario no aplicado. La grilla distingue las proyecciones de referencia disponibles y los insumos pendientes; no declara una conciliación completa.':'Reparto no publicado; grilla, tarjetas y gráficos conservan las referencias independientes, no asignaciones financiadas.'}</p>
   <PlanningCharts rows={chartRows} year={scope.year}/>
  </>}
  <details className={styles.projectionReferences}><summary>Stock original · Registros sin sumar ({stock.length})</summary>
   <p>La grilla muestra consolidaciones experimentales condicionadas. Este detalle conserva las filas originales sin modificarlas. Cierre, valorización y aditividad pendientes. Se muestran hasta 50 registros; el paquete conserva todos.</p>
   {stock.slice(0,50).map((r,i)=><p key={i}>{Object.entries(r).map(([k,v])=>k+': '+(v===null?'Nulo':String(v))).join(' · ')}</p>)}
  </details>
  <details className={styles.projectionReferences}><summary>Procedencia de Modelo TBX</summary>
   <p>Contexto completo: {bundle.context.brand}/{bundle.context.className}/{bundle.context.year}. Revisión {bundle.sourceKey}. Vigente hasta {bundle.expiresAt}.</p>
   {Object.entries(bundle.tables).map(([id,t])=><p key={id}>{t.table} · {t.rows.length} registros del paquete · Revisión {t.revision}</p>)}
   <p>Recepción julio/agosto 2026: escala pendiente. Costos/unidades originales de agosto: conservar nulos; el costo estimado se identifica por separado. Stocks: sumas candidatas por mes bajo hipótesis explícitas; no se suman meses. DF y GMROI comercial de Género/Tipo utilizan sus insumos observados y estimados completos, identificando la base mixta o proyectada; no dependen de ingresos ni ajustes. {generalGmroiAvailable?generalGmroiNotice:'El GMROI contable general permanece pendiente.'} Ajustes observados completos pendientes; la fila Ajuste calculado (residuo) es una diferencia matemática condicionada. Margen comercial condicionado solo con ventas y costos compatibles. Toolbox y M2 permanecen en Modelo actual; no se utilizan como relleno TBX.</p>
   <details data-tbx-auxiliary-year="2027" data-growth-factor={auxiliaryHorizon.growthFactor??undefined}>
    <summary>Horizonte auxiliar comercial 2027 · Estimado y condicionado</summary>
    <p>{TBX_AUXILIARY_2027_NOTICE}</p>
    <p>Factor de evolución: {auxiliaryHorizon.growthFactor===null?(funding.publishable&&scope.gender!==GTC_ALL&&scope.type===GTC_ALL?'Factores propios de cada Tipo':'Pendiente'):String(auxiliaryHorizon.growthFactor)}. Venta anual 2025: {money(auxiliaryHorizon.referenceSales2025)} MM CLP; cierre estimado 2026: {money(auxiliaryHorizon.closingSales2026)} MM CLP. No se suman alcances independientes.</p>
    <div style={{overflowX:'auto'}}><table className={styles.planTable} aria-label="Ventas y costos auxiliares TBX 2027">
     <caption>Solo horizonte auxiliar · MM CLP · Sin planificación editable de 2027</caption>
     <thead><tr>{['Mes 2027','Venta estimada','Costo estimado','Margen comercial'].map(label=><th key={label} scope="col" style={{color:'var(--ink)'}}>{label}</th>)}</tr></thead>
     <tbody>{auxiliaryHorizon.months.map(p=><tr key={p.month} data-auxiliary-month={p.month}>
      <th scope="row">{p.month}/2027</th><td title={p.reason}>{money(p.sales)}</td><td title={p.reason}>{money(p.cost)}</td><td title={p.reason}>{p.margin===null?'Pend.':formatPlanningMargin(p.margin)+'%'}</td>
     </tr>)}</tbody>
    </table></div>
    <p>{auxiliaryHorizon.provenance} Para Cobertura de cierres 2027 harán falta costos de 2028; no se fabrican.</p>
   </details>
   <button type="button" className={styles.targetButton} onClick={retry}>Revalidar Modelo TBX</button>
  </details>
 </div>;
}
