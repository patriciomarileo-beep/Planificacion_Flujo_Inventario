'use client';

import { usePlanningScenarioRuntime } from './planning-scenario-runtime-provider';
import { scenarioIndicatorInputs } from './planning-scenario-indicators';
import type { PlanningScenario } from './planning-scenario-model';
import { usePlanningScopeEditor } from './planning-scenario-type-editor';
import { planningRuntimeContextKey, planningRuntimeEntryCurrent, planningRuntimeEntryReadable, planningRuntimeDisclosureRows, PLANNING_SCENARIO_READ_NOTICE } from './planning-scenario-runtime';
import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { GTC_ALL, gtcLabel } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import { TOTAL_BRAND_VALUE } from '../../../../lib/menus/flujo-inventario/compartido/inventory-brand-plan';
import { usePlanningDataCache } from './planning-data-cache-context';
import { jointProjectedReceipts } from './intermediate-receipt-presentation';
import type { ReceiptScenarioAnchor } from './intermediate-receipt-anchor';
import { selectedCommercialCoverage } from './intermediate-commercial-distribution';
import { useIntermediateCommercial } from './use-intermediate-commercial';
import { useIntermediateBusinesses } from './use-intermediate-businesses';
import { ReplenishmentIncomeSummary } from './replenishment-income-summary';
import { InventoryTargetSummary } from './inventory-target-summary';
import { intermediateInventoryTargets } from './intermediate-inventory-target';
import { createReplenishmentCache } from './intermediate-replenishment';
import { baseReceiptAnchor, BASE_PLANNING_NOTICE } from './intermediate-base-planning';
import { selectedReplenishment } from './intermediate-replenishment-presentation';
import { intermediateMonthProvenance } from './planning-month-provenance';
import { PlanningFinancialSummary } from './planning-financial-summary';
import { intermediateSummary } from './planning-financial-summary-source';
import { PlanningSheetNavigation } from './planning-sheet-header';
import { planningSheetState } from './planning-sheet-state';
import headerStyles from './planning-sheet-header.module.css';
import { MonthlyPlanningGrid } from './monthly-planning-grid';
import { assembleIntermediatePlanningRows, createIntermediatePlanningAdapter } from './intermediate-planning-adapter';
import { IntermediateTypeAnalysis } from './intermediate-type-analysis';
import type { IntermediateTypeAnalysisProps } from './intermediate-type-analysis';



import { useInventoryBudget } from './use-inventory-budget';
import { auxiliaryCoverageCosts } from './coverage-cost-horizon';

import { observedPlanningHistory } from './observed-inventory-planning';
import { createObservedPlanningCache } from './observed-inventory-client';
import { OBSERVED_INVENTORY_NOTICE } from './observed-inventory-presentation';
import { useObservedInventoryPlanning } from './use-observed-inventory-planning';
import { useGtcHistory } from './use-gtc-history';
import type { ObservedPlanningCache } from './observed-inventory-client';
import type { GtcHistoryCache } from './use-gtc-history';
import type { GtcHistoryFilters } from './gtc-history-model';
import styles from './flujo-inventario-gtc.module.css';

interface Props {
  scope:GtcHistoryFilters;navigation:ReactNode;navigationAdvanced:ReactNode;cache:GtcHistoryCache;
  receiptScenario?:ReceiptScenarioAnchor|null;observedCache?:ObservedPlanningCache;sourceRevision?:string|number;
  typeAnalysis?: Omit<IntermediateTypeAnalysisProps, 'scope' | 'navigation' | 'adapter'> & { visible: boolean };
}
const jointReplenishment = createReplenishmentCache();
const comparisons={availableYears:[],selectedYears:[],onYearsChange:()=>{},toolbox:{enabled:false,visible:false,onChange:()=>{}},toolboxMargin:{enabled:false,visible:false,onChange:()=>{}}};
export function IntermediatePlanningSheet({scope,navigation,navigationAdvanced,cache,observedCache,receiptScenario,sourceRevision=0,typeAnalysis}:Props) {
  const planningDataCache=usePlanningDataCache();
  const runtime=usePlanningScenarioRuntime(),experimental=!!runtime?.enabled&&scope.year===2026;
  const heldEntry=experimental&&runtime?.active.context===planningRuntimeContextKey(scope,runtime?.identity)?runtime.active.entry:null;
  const currentEntry=runtime&&planningRuntimeEntryReadable(heldEntry,runtime.identity,runtime.hybridInventorySources?.authorized()??false)?heldEntry:null;
  const canEdit=!!runtime?.editing&&planningRuntimeEntryCurrent(currentEntry);
  const shared=currentEntry?.viewInput;
  const effectiveScenario=currentEntry?(runtime?.editing&&!typeAnalysis?.visible?runtime.registry.existingEditor(currentEntry)?.snapshot().candidate:null)??currentEntry.session.applied.financial?.scenario:null;
  const effectiveInputs=useMemo(()=>{if(!effectiveScenario?.version)return null;const s=effectiveScenario as PlanningScenario;return scenarioIndicatorInputs(s,s.indicators!.source,false);},[effectiveScenario]);
  const disabledScope=useMemo(()=>({...scope,year:0}),[scope.brand,scope.className,scope.year,scope.gender,scope.type,scope.collection]);
  const ownCache=useMemo(()=>createObservedPlanningCache(),[]);
  const [disclosures,setDisclosures]=useState({sales:false,margin:false,cost:false});
  const localFinance=useObservedInventoryPlanning(experimental?disabledScope:scope,observedCache??ownCache,sourceRevision);
  const finance=shared?.finance??localFinance;
  const projected=useMemo(()=>finance.snapshot?observedPlanningHistory(finance.snapshot,scope):null,[finance.snapshot,scope]);
  const read=useGtcHistory(scope,!experimental&&(!finance.active||(!finance.loading&&!projected)),cache);
  const data=projected??(!read.error&&!read.loading?read.data:null);
  const commercialLoading=finance.active&&finance.loading||!projected&&read.loading;
  const commercialError=projected?null:read.error;
  const state=commercialError?'error':commercialLoading?'loading':'ready';
  const localCommercial=useIntermediateCommercial(experimental?disabledScope:scope,experimental?null:finance.snapshot,true);
  const commercial=useMemo(()=>effectiveInputs?{...(shared?.commercial??localCommercial),distribution:effectiveInputs.c}:shared?.commercial??localCommercial,[effectiveInputs,shared,localCommercial]);
  const localBusiness=useIntermediateBusinesses(experimental?disabledScope:scope,experimental?null:finance.snapshot,localCommercial,!experimental&&(disclosures.sales||disclosures.margin||disclosures.cost),finance.loading,finance.error);
  const business=shared?.business??localBusiness;
    const anchorCurrent=receiptScenario&&planningDataCache.isCurrent(JSON.stringify({history:receiptScenario.historyVersion}),'history')?receiptScenario:null;
  const automaticAnchor=useMemo(()=>finance.snapshot?baseReceiptAnchor(finance.snapshot,anchorCurrent):null,[finance.snapshot,anchorCurrent]);
  const projectedReceipts=useMemo(()=>finance.snapshot&&scope.year===2026?jointProjectedReceipts(finance.snapshot,automaticAnchor):null,[finance.snapshot,automaticAnchor,scope.year]);
  const baseAnchor=automaticAnchor;
  const replenishment=useMemo(()=>effectiveInputs?.d??shared?.replenishment??(experimental?null:finance.snapshot&&commercial.distribution&&!finance.loading&&!finance.error&&!commercial.loading&&!commercial.error
    ?jointReplenishment.read(finance.snapshot,commercial.distribution,baseAnchor,{scenario:'base-september',allocationPolicy:'future-coverage'}):null),
    [finance.snapshot,finance.loading,finance.error,commercial.distribution,commercial.loading,commercial.error,baseAnchor,shared,experimental,effectiveInputs]);
  const coverageBudget=useInventoryBudget(!experimental&&finance.active,scope.brand,scope.className);
  const coverageHorizon=useMemo(()=>{
    if(shared)return shared.coverageHorizon;
    if(experimental||!finance.snapshot||!commercial.distribution||!coverageBudget.budget||coverageBudget.error)return null;
    try{return auxiliaryCoverageCosts(finance.snapshot,commercial.distribution,coverageBudget.budget);}catch{return null;}
  },[finance.snapshot,commercial.distribution,coverageBudget.budget,coverageBudget.loading,coverageBudget.error,shared,experimental]);
  const analysisCatalog = typeAnalysis?.catalog;
  const analysisAdapter = useMemo(() => {
    if(experimental)return currentEntry?{...currentEntry.adapter,read:(s:typeof scope)=>runtime!.registry.read(currentEntry,s,!!runtime?.editing&&!typeAnalysis?.visible),
      types:(gender:string)=>currentEntry.adapter.types(gender).map(v=>runtime!.registry.read(currentEntry,v.scope))}:null;
    if (!analysisCatalog || scope.year !== 2026 || !finance.snapshot || finance.loading || finance.error
      || commercial.loading || commercial.error) return null;
    return createIntermediatePlanningAdapter({
      context: {brand:scope.brand,className:scope.className,year:scope.year},
      catalog: analysisCatalog, finance, commercial, business, state: 'ready', projectedReceipts, replenishment, coverageHorizon,
    });
  }, [analysisCatalog,scope.brand,scope.className,scope.year,finance.snapshot,finance.loading,finance.error,
    commercial.distribution,commercial.loading,commercial.error,business,projectedReceipts,replenishment,coverageHorizon,currentEntry,experimental,runtime?.revision,typeAnalysis?.visible]);
  const inventoryTargets=useMemo(()=>intermediateInventoryTargets(finance.snapshot,commercial.distribution,replenishment,scope),
    [finance.snapshot,commercial.distribution,replenishment,scope]);
  const simulated=!!replenishment?.months.length;
  const commercialCoverage=selectedCommercialCoverage(commercial.distribution,scope);
  const financialComplete=commercialCoverage?.groups.filter(g=>g.state==='complete'&&replenishment?.months.length===3
    &&replenishment.months.every(m=>m.rows.some(r=>r.id===g.id&&r.state==='provisional'))).length??0;
  const hasProjected=!!commercial.distribution?.months.some(m=>m.mode==='estimated');
  const legacyRows=experimental?[]:assembleIntermediatePlanningRows({scope,data,state,error:commercialError,finance,commercial,
    projectedReceipts,replenishment,coverageHorizon,business,
    disclosures:{...disclosures,toggle:id=>setDisclosures(s=>({...s,[id]:!s[id]}))}});
  const rows=experimental&&currentEntry?planningRuntimeDisclosureRows(runtime!.registry.read(currentEntry,scope,!!runtime?.editing&&!typeAnalysis?.visible).rows,
    {...disclosures,toggle:id=>setDisclosures(s=>({...s,[id]:!s[id]}))}):experimental?[]:legacyRows;
  const typeEditor=usePlanningScopeEditor(currentEntry,scope,rows,canEdit&&experimental&&!typeAnalysis?.visible);
  const annualSummary=useMemo(()=>scope.year===2026&&scope.collection===GTC_ALL&&scope.gender!==GTC_ALL&&!typeAnalysis?.visible
    ?intermediateSummary({scope,adapter:analysisAdapter,loading:finance.loading||commercial.loading||(!finance.snapshot&&!finance.error)||(!commercial.distribution&&!commercial.error),error:finance.error||commercial.error}):null,
    [scope.brand,scope.className,scope.year,scope.collection,scope.gender,scope.type,analysisAdapter,typeAnalysis?.visible,finance.loading,finance.error,finance.snapshot,commercial.loading,commercial.error,commercial.distribution]);
  const monthProvenance=intermediateMonthProvenance(scope,finance.snapshot,commercial.distribution,rows);
  const connected=!!finance.snapshot&&['feasible','unreconciled'].includes(finance.snapshot.study.reconstruction.status);
  const label=[scope.gender,scope.type,scope.collection].filter(v=>v!==GTC_ALL).map(gtcLabel).join(' / ');
  const level=scope.type===GTC_ALL&&scope.collection===GTC_ALL?'Género':scope.collection===GTC_ALL?'Género / Tipo':'selección detallada';
  const warningCount=(data?.warnings.length??0)+(data?.rows.reduce((n,r)=>n+r.warnings.length,0)??0);
  const retry=()=>{if(localFinance.active)localFinance.retry();else read.retry();};
  const compactHeader=scope.year===2026&&scope.collection===GTC_ALL&&scope.gender!==GTC_ALL;
  const methodology=<>
        {compactHeader&&<p>Por negocio: enero–septiembre conserva registros comerciales observados. Octubre–diciembre utiliza una única matriz GT/Negocio proporcional a la composición mensual general de Toolbox, con participaciones independientes de venta y costo. Atribución estimada y provisional; Género agrega los Tipos compatibles. Los pendientes, revisiones y universos se conservan en la procedencia de cada celda.</p>}
        <p>{scope.brand} · {scope.className===TOTAL_BRAND_VALUE?'Total marca':scope.className} · {label}</p>
        {scope.year===2026&&<p className={styles.planFootnote}><strong>{BASE_PLANNING_NOTICE}</strong>. Histórico hasta septiembre; propuesta de ingresos mínimos y adicionales por cobertura futura de referencia, con ajustes futuros cero supuestos. Revisiones identificadas; sin instantánea inmutable entre recargas.</p>}
        <p>Vista por {level} · {hasProjected?"Datos observados y estimaciones identificadas":"Datos comerciales observados"} · {typeEditor.actions?'Edición compartida experimental':'Solo lectura'}</p>
        {connected?<p className={styles.planFootnote}>{OBSERVED_INVENTORY_NOTICE}</p>:<p className={styles.planFootnote}>— indica un dato no conectado o no disponible; consulta el motivo en la celda. No equivale a cero.</p>}
        {hasProjected&&<p className={styles.planFootnote}>Proyección comercial provisional · Octubre {commercial.distribution?.months.find(m=>m.month===10)?.origin==='REAL'?'distribuido desde REAL agregado, con desglose GT estimado':'estimado desde históricos'}; noviembre y diciembre FORECAST · Inventario futuro parcial, no planificación aprobada. Los subtotales parciales se identifican en cada celda.</p>}
</>;
  const scenarioAlerts=<>        {replenishment&&!simulated&&<p role="status">{replenishment.reason}</p>}
        {commercial.loading&&<p role="status">Consultando la planificación comercial agregada compatible…</p>}
        {!simulated&&projectedReceipts?.months.some(m=>m.total!==null&&m.status==='pending')&&<p className={styles.planFootnote}>Ingresos futuros: ancla general disponible; falta evidencia independiente por Género/Tipo. Los importes sin atribuir se conservan explícitos.</p>}
        {commercial.error&&<p role="status">Estimación comercial no disponible: {commercial.error}</p>}
        {commercialLoading&&<p role="status">Consultando los datos compatibles de esta selección…</p>}
        {(finance.error||commercialError)&&<p role="status">{finance.error??commercialError}{' '}<button type="button" className={styles.targetButton} onClick={retry}>Reintentar datos</button></p>}
        {finance.snapshot&&!connected&&<p role="status">La distribución conjunta está incompleta o es inviable para este corte. Los movimientos comerciales disponibles se conservan; consulta la procedencia.</p>}
      </>;
  const coverageExplanation=<>
        {commercialCoverage&&<p className={styles.planFootnote} data-commercial-coverage role="status">
          Proyección {commercialCoverage.complete===commercialCoverage.total&&financialComplete===commercialCoverage.total?'completa':'parcial'} de {commercialCoverage.complete}/{commercialCoverage.total} Tipos con venta y costo en los tres meses
          {' · '}{commercialCoverage.partial} con meses parciales · {commercialCoverage.pending} pendientes · {financialComplete}/{commercialCoverage.total} trayectorias financieras compatibles. Estimaciones provisionales.
        </p>}
      </>;
  const scenarioState=annualSummary?planningSheetState({summary:annualSummary,readOnly:!typeEditor.actions,provisional:connected||simulated||hasProjected,
    partial:!!commercialCoverage&&(commercialCoverage.complete!==commercialCoverage.total||financialComplete!==commercialCoverage.total)}):null;

  if(experimental&&!currentEntry)return <div className={styles.emptyState} role="status">{runtime?.active.context===planningRuntimeContextKey(scope,runtime?.identity)&&runtime.active.error
    ?'Escenario experimental no disponible: '+runtime.active.error:'Preparando el escenario financiero compartido compatible…'}</div>;
  return <div data-scenario-version={currentEntry?(effectiveScenario?.version??currentEntry.session.original.version):undefined} data-scenario-applied-version={currentEntry?.session.applied.version} data-scenario-key={currentEntry?.key} className={styles.panelStack} data-planning-intermediate data-planning-unconnected={!connected||undefined}
    data-inventory-provisional={connected||undefined} data-inventory-revision={finance.snapshot?.revision} data-commercial-scope={JSON.stringify(scope)} data-replenishment-scenario={simulated?replenishment.scenario:undefined}>
    {typeAnalysis?.visible && <IntermediateTypeAnalysis scope={scope} catalog={typeAnalysis.catalog}
      adapter={analysisAdapter} navigation={navigation} state={typeAnalysis.state}
      sourceState={{loading:finance.loading||commercial.loading||(!finance.snapshot&&!finance.error)||(!commercial.distribution&&!commercial.error),
        error:finance.error||commercial.error}}
      onChooseType={typeAnalysis.onChooseType} onReturnToGender={typeAnalysis.onReturnToGender} />}
    <div className={styles.panelStack + (compactHeader ? ' ' + headerStyles.stack : '')} hidden={typeAnalysis?.visible || undefined}
      style={typeAnalysis?.visible ? {display:'none'} : undefined}>
    {compactHeader && !typeAnalysis?.visible && <PlanningSheetNavigation>{navigation}</PlanningSheetNavigation>}
    {annualSummary && <PlanningFinancialSummary summary={annualSummary} />}
    <MonthlyPlanningGrid mode="class" compact readOnlyScenario={!typeEditor.actions} actions={typeEditor.actions}
      scenarioHeader={compactHeader && scenarioState ? {reconstructed:true,summary:scenarioState.text,
        information:<>{replenishment && <p>Objetivo provisional de reposición: {replenishment.coverageDays} días; no es el indicador Días Cobertura de los próximos doce meses. El horizonte de reposición termina en diciembre; el objetivo posterior queda pendiente.</p>}
          {finance.snapshot && <p>Fuentes: {[...new Set(Object.values(finance.snapshot.sources).map(source=>source.table))].join(' · ')}. Revisión: {finance.snapshot.revision}.</p>}
          {baseAnchor && <p>Ingresos generales: {baseAnchor.months.map(m=>m.origin).filter((v,i,a)=>a.indexOf(v)===i).join(' · ')}</p>}</>,
        alerts:<>{scenarioAlerts}{commercialCoverage && financialComplete<commercialCoverage.total && <p role="status" data-financial-coverage>{financialComplete}/{commercialCoverage.total} trayectorias financieras compatibles. Los grupos incompletos permanecen pendientes.</p>}
          {scenarioState.warning && <p role="status">{scenarioState.warning}</p>}</>} : undefined}
      appearance={scope.year === 2026 && scope.collection === GTC_ALL && scope.gender !== GTC_ALL ? 'patricio-2026' : undefined}
      cellTooltipContext={scope.year===2026?[scope.brand,scope.className,label].join(' / '):undefined}
      cellTooltipTotalTypes={scope.type===GTC_ALL?commercialCoverage?.total:undefined}
      readOnlyLabel={experimental?PLANNING_SCENARIO_READ_NOTICE:connected?'Simulación provisional · Solo lectura':'Histórico comercial · Solo lectura'}
      caption={typeEditor.actions?"Edición compartida experimental en memoria. Noviembre y diciembre de 2026; históricos protegidos. Confirma la celda con Enter o Tab antes de aplicar el escenario.":hasProjected?"Planificación comercial observada y estimada; reconstrucción provisional del inventario observado y simulación futura cuando existe una trayectoria compatible. Importes en MM CLP, porcentajes y días. Solo lectura.":"Planificación comercial observada e inventario estimado cuando existe una simulación conjunta compatible. Importes en MM CLP, porcentajes y días. Solo lectura."}
      groupDescriptions={{commercial:hasProjected?'Datos observados y distribución comercial estimada · Inventario futuro simulado con supuestos explícitos':'Ventas, margen y costos registrados · Sin forecast nuevo',inventory:connected?'Distribución provisional · Cierre = apertura + ingresos + ajustes − costo':'Conceptos financieros no disponibles para este nivel o corte'}}
      beforeTable={coverageExplanation}
      year={scope.year} rows={typeEditor.rows} navigation={compactHeader ? undefined : navigation} heading={'Planificación financiera estimada — '+scope.year}
      context={compactHeader ? <div className={styles.planningSummary}>{methodology}</div> : <div className={styles.planningSummary}>{methodology}{scenarioAlerts}</div>}
      months={Array.from({length:12},(_,i)=>({month:i+1,provenance:monthProvenance.get(i+1)}))} comparisons={comparisons} canRestoreMonth={()=>false} onRestoreMonth={()=>{}} regionLabel={'Hoja mensual de '+label+' '+scope.year}
      footnote={(typeEditor.actions?"Edición compartida de noviembre y diciembre de 2026. ":"Solo lectura. ")+"Originales de ventas y costos conservados; source-zero-provisional no equivale a cero operacional certificado. Los saldos estimados no son inventario físico observado. H1, H2 y anual respetan la cobertura disponible; "+(hasProjected?"el inventario futuro y sus DF son simulaciones provisionales solo donde existe continuidad compatible; los grupos incompletos y el residual permanecen explícitos.":"no se genera forecast para meses sin integrar.")}
    />
    {scope.year===2026&&<details className={styles.projectionReferences} data-planning-details>
      <summary>Detalles de la planificación</summary>
      {simulated&&<ReplenishmentIncomeSummary distribution={replenishment} scope={scope} anchor={baseAnchor} />}
      <InventoryTargetSummary summary={inventoryTargets} />
    </details>}
    {(data||finance.snapshot)&&<details className={styles.projectionReferences}>
      <summary>Procedencia y conciliación · Solo lectura</summary>
      {data&&<><p>{data.table} · Versión {data.sourceModifiedAt} · Consultado {data.fetchedAt}.</p>
        <p>Meses con registros: {data.monthsWithRecords.join(', ')||'ninguno'}. Meses sin registros: {data.monthsWithoutRecords.join(', ')||'ninguno'}. No se completan ventas ausentes con cero.</p></>}
      {finance.snapshot&&<>
        <p>Simulación conjunta de {finance.snapshot.study.input.composition.groups.length} grupos · Corte {finance.snapshot.fetchedAt} · Revisión {finance.snapshot.checkedAt}. Referencia retrospectiva de los mismos meses de 2024, 2025 y 2026; utiliza información posterior a enero.</p>
        <p>{finance.snapshot.study.coverage.sourceAuditedZeros} ceros de fuente provisionales; no certifican carga operacional completa. Ingresos y ajustes son atribuciones financieras estimadas, no recepciones físicas por Tipo.</p>
        <ul>{finance.snapshot.study.reconstruction.controls.filter(c=>c.difference!==null&&Math.abs(Number(c.difference))>Number(finance.snapshot!.study.technical.months.find(m=>m.month===c.month)?.quantizationEnvelope??0)).map(c=><li key={c.month}>{c.month}/{scope.year}: cierre modelado de Marca/Clase {c.closing} MM CLP; publicado {c.publishedClosing}; diferencia publicado − modelo {c.difference}. No se creó un ajuste de conciliación.</li>)}</ul>
        <ul>{Object.entries(finance.snapshot.sources).map(([name,s])=><li key={name}>{s.table} · Versión {s.version}</li>)}</ul>
      </>}
      {!simulated&&projectedReceipts&&<ul>{projectedReceipts.months.filter(m=>m.status!=='observed').map(m=><li key={'receipt-'+m.month}>{m.month}/2026: ingresos Marca/Clase {m.total??'sin ancla'} MM CLP · Asignado {m.assigned??'—'} · No asignado {m.unassigned??'—'}. {m.origin} {m.reason}</li>)}</ul>}
      {simulated&&<ul>{replenishment!.months.map(m=><li key={'replenishment-'+m.month} data-replenishment-control={m.month}>{m.month}/2026: {m.origin} Ingresos del escenario {m.budget??'sin ancla'} MM$ · Asignado {m.assigned??'—'} · Residual sin atribuir {m.residual??'—'} · Faltante conocido {m.shortfall} · Estado {m.state}. {m.rows.filter(r=>r.state!=='provisional').map(r=>r.gender+'/'+r.type+': '+r.state).join('; ')}. {m.budgetQuantization}</li>)}</ul>}
      {warningCount>0&&<ul>{[...(data?.warnings??[]),...(data?.rows.flatMap(r=>r.warnings.map(w=>r.month+'/'+scope.year+': '+w))??[])].map((w,i)=><li key={i}>{w}</li>)}</ul>}
    </details>}
    <details className={styles.advancedConfig}><summary>Opciones avanzadas de planificación</summary>{navigationAdvanced}</details>
    </div>
  </div>;
}
