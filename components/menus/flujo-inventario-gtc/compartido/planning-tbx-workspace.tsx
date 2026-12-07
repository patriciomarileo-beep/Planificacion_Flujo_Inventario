'use client';
import{useMemo,useState}from'react';
import type{ReactNode}from'react';
import{GTC_ALL,gtcValue}from'../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import{MonthlyPlanningGrid,periodValueCell}from'./monthly-planning-grid';
import{PlanningFinancialSummary}from'./planning-financial-summary';
import{planningFinancialSummary}from'./planning-financial-summary-model';
import{createTbxPresentation,TBX_UNIT_NOTICE}from'./planning-tbx-presentation';
import{IntermediateTypeAnalysis}from'./intermediate-type-analysis';
import type{GtcHistoryFilters}from'./gtc-history-model';
import type{PlanningTbxBundle}from'./planning-tbx-model';
import type{MonthlyValueCell}from'./monthly-planning-grid';
import type{TypeAnalysisViewState}from'./intermediate-type-analysis-navigation';
import styles from'./flujo-inventario-gtc.module.css';
export function PlanningTbxWorkspace({scope,bundle,loading,error,retry,navigation,analysis,onChooseType,onReturnToGender}:{
 scope:GtcHistoryFilters;bundle:PlanningTbxBundle|null;loading:boolean;error:string|null;retry:()=>void;navigation:ReactNode;
 analysis:{visible:boolean;state:TypeAnalysisViewState};onChooseType:(type:string,state:TypeAnalysisViewState)=>void;onReturnToGender:()=>void}){
 const adapter=useMemo(()=>bundle?createTbxPresentation(bundle):null,[bundle]),[expanded,setExpanded]=useState({sales:false,cost:false});
 if(error)return <div className={styles.warning} role="alert" data-tbx-state="error">Error de carga · {error} <button type="button" className={styles.targetButton} onClick={retry}>Reintentar Modelo TBX</button></div>;
 if(loading||!adapter||!bundle)return <div className={styles.emptyState} role="status" data-tbx-state="loading">Cargando Modelo TBX…</div>;
 const view=adapter.read(scope),rows=view.rows.map(r=>r.breakdown?{...r,breakdown:expanded[r.id as'sales'|'cost']?r.breakdown:[],disclosure:{text:'Por Canal',expanded:expanded[r.id as'sales'|'cost'],onToggle:()=>setExpanded(x=>({...x,[r.id]:!x[r.id as'sales'|'cost']})),label:'Por Canal'}}:r);
 const pendingRows=rows.map(r=>({...r,cells:r.cells.map(c=>({...c,value:null} as MonthlyValueCell)),periodCells:Object.fromEntries(([1,2,'year']as const).map(p=>[p,{...r.periodCells?.[p],kind:'value',value:null,provenance:TBX_UNIT_NOTICE}]))}));
 const summary=planningFinancialSummary({context:scope,expectedRevision:bundle.sourceKey,state:'ready',source:scope.gender===GTC_ALL
  ?{kind:'general',context:scope,revision:bundle.sourceKey,rows:pendingRows,resolvePeriodCell:periodValueCell}:{kind:'intermediate',revision:bundle.sourceKey,view}});
 const compatible=adapter.catalog.combinations.some(r=>scope.gender===GTC_ALL||gtcValue(r.gender)===scope.gender&&(scope.type===GTC_ALL||gtcValue(r.type)===scope.type));
 const stock=bundle.tables.stock.rows.filter(r=>Number(r.ANO)===scope.year&&(scope.gender===GTC_ALL||gtcValue(r.GENERO_NAME===null?null:String(r.GENERO_NAME))===scope.gender)&&(scope.type===GTC_ALL||gtcValue(r.TIPO_NAME===null?null:String(r.TIPO_NAME))===scope.type));
 const hasRecords=Object.values(bundle.tables).some(t=>t.rows.length>0);
 const visibleMonths=[...new Set(Object.values(bundle.tables).flatMap(t=>t.rows.filter(r=>Number(r.ANO)===scope.year).map(r=>Number(r.MES))))].sort((a,b)=>a-b);
 return <div className={styles.panelStack} data-tbx-state={hasRecords?'partial':'no-records'} data-tbx-source-key={bundle.sourceKey}>
  <p className={styles.warning} role="status">{hasRecords?'Datos disponibles · Información parcial':'Sin registros del contexto'} · Validaciones pendientes · Solo lectura. {TBX_UNIT_NOTICE}</p>
  {!compatible&&<p className={styles.warning} role="status" data-tbx-selection-missing>La selección actual no tiene registros en Modelo TBX. Se conservan los filtros; selecciona otro Género o Tipo para continuar.</p>}
  {analysis.visible?<IntermediateTypeAnalysis scope={scope} catalog={adapter.catalog} adapter={adapter} navigation={navigation} state={analysis.state}
    sourceNotice="Modelo TBX · Histórico directo en unidad original. Tarjetas, gráficos, margen e indicadores financieros pendientes de compatibilidad; la tabla mensual conserva los importes originales."
    onChooseType={onChooseType} onReturnToGender={onReturnToGender}/>:<>
   {navigation}<PlanningFinancialSummary summary={summary}/>
   <MonthlyPlanningGrid mode="class" appearance="patricio-2026" compact year={scope.year} heading={'Histórico financiero · Modelo TBX · '+scope.year}
    regionLabel="Hoja mensual Modelo TBX" cellTooltipContext={'Modelo TBX · '+scope.brand+' / '+scope.className+' / '+scope.gender+' / '+scope.type} rows={rows} localPlan readOnlyScenario readOnlyLabel="Modelo TBX · Solo lectura · Validaciones pendientes"
    scenarioHeader={{summary:'Modelo TBX · Solo lectura · Información parcial',information:<p>{TBX_UNIT_NOTICE} No hay proyección, reconstrucción de inventario ni mezcla con Modelo actual.</p>}}
    context={<p>{TBX_UNIT_NOTICE}</p>} groupDescriptions={{commercial:'Histórico directo · Unidades originales · Sin proyección',inventory:'Saldos y ajustes pendientes · Stock original sin sumar'}} caption="Histórico directo TBX. Ventas, costos e ingresos en unidad monetaria original sin confirmar. Stock, ajustes e indicadores financieros pendientes."
    months={Array.from({length:12},(_,i)=>({month:i+1,provenance:{kind:visibleMonths.includes(i+1)?'historical' as const:'pending' as const,label:visibleMonths.includes(i+1)?'Histórico' as const:'Pendiente' as const,description:visibleMonths.includes(i+1)?'Existen registros; no certifica cierre financiero.':'Sin registros del contexto; no equivale a cero.',historicalConcepts:[]}}))}
    comparisons={{availableYears:[],selectedYears:[],onYearsChange:()=>{},toolbox:{visible:false,enabled:false,onChange:()=>{}},toolboxMargin:{visible:false,enabled:false,onChange:()=>{}}}}
    canRestoreMonth={()=>false} onRestoreMonth={()=>{}} footnote={TBX_UNIT_NOTICE+' No hay equivalencia aprobada Canal/Negocio. No se proyecta desde stocks incompletos.'}/>
  </>}
  <details className={styles.projectionReferences}><summary>Stock original · Registros sin sumar ({stock.length})</summary>
   <p>Cierre, fecha de fotografía, valorización y aditividad pendientes. Se muestran hasta 50 registros originales; el paquete conserva todos.</p>
   {stock.slice(0,50).map((r,i)=><p key={i}>{Object.entries(r).map(([k,v])=>k+': '+(v===null?'Nulo':String(v))).join(' · ')}</p>)}
  </details>
  <details className={styles.projectionReferences}><summary>Procedencia de Modelo TBX</summary>
   <p>Contexto completo: {bundle.context.brand}/{bundle.context.className}/{bundle.context.year}. Revisión {bundle.sourceKey}. Vigente hasta {bundle.expiresAt}.</p>
   {Object.entries(bundle.tables).map(([id,t])=><p key={id}>{t.table} · {t.rows.length} registros del paquete · Revisión {t.revision}</p>)}
   <p>Recepción julio/agosto 2026: escala pendiente. Costos/unidades de agosto: conservar nulos. Stocks: no sumados. Ajustes completos y margen compatibles pendientes. Toolbox y M2 permanecen en Modelo actual; no se utilizan como relleno TBX.</p>
   <button type="button" className={styles.targetButton} onClick={retry}>Revalidar Modelo TBX</button>
  </details>
 </div>;
}
