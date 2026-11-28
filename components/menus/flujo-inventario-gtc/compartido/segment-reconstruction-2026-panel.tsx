'use client';
import { createContext, useContext, useMemo, useState } from 'react';
import type { ReactNode, SetStateAction } from 'react';
import { gtcLabel } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import { gtcHistoryKey } from './gtc-history-model';
import type { GtcHistoryFilters } from './gtc-history-model';
import { COMPLETE_RECONSTRUCTION_OPTIONS, reconstruct2026Segment, reconstructionLocalOptions, reconstructionSourceRevision, parseSegmentLocalAmount, parseSegmentLocalAdjustment } from './segment-reconstruction-2026';
import type { ReconstructionOptions, ReconstructionScenario } from './segment-reconstruction-2026';
import type { MonthlyComparisons } from './monthly-planning-grid';
import type { SegmentEditField, SegmentPlanningInput } from './segment-planning-adapter';
import { useSegmentReconstruction2026 } from './use-segment-reconstruction-2026';
import type { SegmentReconstructionCache } from './use-segment-reconstruction-2026';
import { createSegmentPlanningExplanation } from './segment-planning-presentation';
import styles from './flujo-inventario-gtc.module.css';

interface ReconstructionPresentation extends SegmentPlanningInput {
  controls: ReactNode;
  advanced: ReactNode;
  details: ReactNode;
  onRestoreMonth: (month:number)=>void; editedMonths:number[]; comparisons:MonthlyComparisons;
}
const ReconstructionContext = createContext<ReconstructionPresentation | null>(null);
export const useSegmentPlanningPresentation = () => useContext(ReconstructionContext);
const format = (v: number | null) => v === null ? 'Pendiente' : new Intl.NumberFormat('es-CL', { maximumFractionDigits: 6 }).format(v);

/** Supplies the existing planning sheet with a different data model; never renders a grid. */
export function SegmentReconstruction2026({ active, scope, cache, children, navigationAdvanced }: {
  active: boolean; scope: GtcHistoryFilters; cache: SegmentReconstructionCache; children: ReactNode; navigationAdvanced?: ReactNode;
}) {
  const scopeKey = active ? gtcHistoryKey(scope) : '';
  // Source revisions isolate drafts; changing filters never writes to another simulation.
  const [savedScopes, setSavedScopes] = useState<Record<string, boolean>>({});
  const includeSavedPlan = savedScopes[scopeKey] === true;
  const source = useSegmentReconstruction2026(active ? scope : { ...scope, year: 0 }, cache, includeSavedPlan);
  const revision = reconstructionSourceRevision(source.data);
  const selectionKey = JSON.stringify([scopeKey,revision]);
  const [scenarioSelections,setScenarioSelections] = useState<Record<string,ReconstructionScenario>>({});
  const scenarioMode = scenarioSelections[selectionKey] ?? 'base';
  const key = JSON.stringify([scopeKey,revision,scenarioMode]);
  type Session = { options:ReconstructionOptions; simulation:boolean; drafts:Record<number,Partial<Record<SegmentEditField,string>>>; referenceVisible:boolean; expandedBusinesses:Record<'sales'|'margin'|'cost',boolean> };
  const fresh = ():Session=>({options:{...COMPLETE_RECONSTRUCTION_OPTIONS,scenarioMode},simulation:true,drafts:{},referenceVisible:false,expandedBusinesses:{sales:false,margin:false,cost:false}});
  const [sessions,setSessions]=useState<Record<string,Session>>({});
  const forRevision=(all:Record<string,Session>):Session=>{
    const previous=Object.entries(all).reverse().find(([k])=>JSON.parse(k)[0]===scopeKey&&JSON.parse(k)[2]===scenarioMode)?.[1];
    return previous?{...previous,options:{...COMPLETE_RECONSTRUCTION_OPTIONS,...previous.options,scenarioMode},drafts:{}}:fresh();
  };
  const session=sessions[key]??forRevision(sessions),options=session.options,simulation=session.simulation;
  const update=(fn:(s:Session)=>Session)=>setSessions(all=>({...all,[key]:fn(all[key]??forRevision(all))}));
  const setOptions=(action:SetStateAction<ReconstructionOptions>)=>update(s=>({...s,options:typeof action==='function'?action(s.options):action,drafts:{}}));
  const setSimulation=(simulation:boolean)=>update(s=>({...s,simulation}));
  const parsed=parseSegmentLocalAmount;
  const engineOptions=useMemo(()=>reconstructionLocalOptions(options,session.drafts),[options,session.drafts]);
  const result = useMemo(() => active && source.data ? reconstruct2026Segment(source.data, scope, engineOptions) : null,
    [active, source.data, scope, engineOptions]);
  const data = source.data, months = result?.months ?? [];
  const explanation=useMemo(()=>createSegmentPlanningExplanation(data,result,simulation,scope,engineOptions),[data,result,simulation,scope,engineOptions]);
  const message = source.error ?? (source.loading ? 'Consultando fuentes de la reconstrucción 2026…' : result ? 'Datos del segmento disponibles; los estados financieros se informan por separado.' : 'Reconstrucción pendiente de datos.');
  const edit=(month:number,field:SegmentEditField,raw:string)=>update(s=>{
    const fields={...s.drafts[month],[field]:raw},m=result?.months.find(m=>m.month===month);
    if(field==='sales'&&m?.margin!==null&&m?.margin!==undefined){delete fields.margin;fields.cost=parsed(raw)!==null?String(Number(raw)*(1-m.margin/100)):'';}
    if(field==='margin'&&m?.sales!==null&&m?.sales!==undefined)fields.cost=parsed(raw)!==null&&Number(raw)<=100?String(m.sales*(1-Number(raw)/100)):'';
    if(field==='cost')delete fields.margin;
    return {...s,drafts:{...s.drafts,[month]:fields}};
  });
  const restore=(month:number,field:SegmentEditField)=>update(s=>{
    const fields={...s.drafts[month]};delete fields[field];
    if(field==='sales'||field==='margin'){delete fields.cost;delete fields.margin;}
    if(field==='cost')delete fields.margin;
    const drafts={...s.drafts};if(Object.keys(fields).length)drafts[month]=fields;else delete drafts[month];
    return {...s,drafts};
  });
  const onRestoreMonth=(month:number)=>update(s=>{const drafts={...s.drafts};delete drafts[month];return {...s,drafts};});
  const applicable=(month:number,field:SegmentEditField)=>{
    const m=months[month-1];return Boolean(m&&(field==='opening'?m.stockAnchor:field==='margin'?m.editable.cost&&m.sales!==null&&m.sales>0:m.editable[field]));
  };
  const local={draft:(month:number,field:SegmentEditField)=>applicable(month,field)?session.drafts[month]?.[field]:undefined,edit,restore};
  const isolated=Object.entries(sessions).some(([k,s])=>JSON.parse(k)[1]!==revision&&JSON.parse(k)[0]===scopeKey&&JSON.parse(k)[2]===scenarioMode&&Object.keys(s.drafts).length>0);
  const rejected=Object.entries(session.drafts).some(([month,fields])=>Object.entries(fields).some(([field,raw])=>
    !applicable(Number(month),field as SegmentEditField)||(raw!==undefined&&raw.trim()!==''&&(field==='adjustments'?parseSegmentLocalAdjustment(raw):parsed(raw))===null)));
  const businessDisclosure={expanded:(field:'sales'|'margin'|'cost')=>session.expandedBusinesses[field],toggle:(field:'sales'|'margin'|'cost')=>update(s=>({...s,expandedBusinesses:{...s.expandedBusinesses,[field]:!s.expandedBusinesses[field]}}))};
  const comparisons:MonthlyComparisons={availableYears:months.some(m=>m.referenceSales!==null)?[2025]:[],
    selectedYears:session.referenceVisible?[2025]:[],onYearsChange:years=>update(s=>({...s,referenceVisible:years.includes(2025)})),
    toolbox:{enabled:false,visible:false,onChange:()=>{}},toolboxMargin:{enabled:false,visible:false,onChange:()=>{}}};
  const configuration = <div className={styles.planFootnote}>
    <span>ESCENARIO ESTIMADO · {[gtcLabel(scope.collection), gtcLabel(scope.gender), gtcLabel(scope.type)].join(' / ')} · Stocks, ingresos y ajustes modelados; histórico comercial sin alterar. Procedencia en cada celda. Sin guardado de planes.</span>
    {scenarioMode==='retrospective-2026' && <span role="status">
      ALTERNATIVA RETROSPECTIVA · Composición observada enero–septiembre 2026. Simulación experimental con información posterior a enero; no es inventario físico observado.
    </span>}
    {simulation && months.some(m=>m.receiptDecision?.kind==='seasonal-zero'&&m.assignedReceipts===0&&m.manual.receipts===undefined) && <span role="status">
      Ingresos con cero supuesto estacional en meses {months.filter(m=>m.receiptDecision?.kind==='seasonal-zero'&&m.assignedReceipts===0&&m.manual.receipts===undefined).map(m=>m.month).join(', ')} de 2026 · Simulación local provisional; no es cero observado. Procedencia y períodos comparables en los detalles.
    </span>}
    {simulation && result?.anchor && result.initial !== null && result.anchor.month > 1 && <span role="status">
      {result.months.some(m=>m.retroactive?.status==='recovered')?'Anclaje principal en':'Simulación iniciada en'} {new Intl.DateTimeFormat('es-CL',{month:'long',timeZone:'UTC'}).format(new Date(Date.UTC(2026,result.anchor.month-1,1)))} 2026 · Apertura estimada desde stock financiero de Colección
    </span>}
    {simulation && result && result.reanchors.length>0 && <span role="status">
      Continuidad recuperada mediante anclajes financieros en meses {result.reanchors.map(t=>t.startMonth).join(', ')} de 2026. Los intervalos pendientes se conservan.
    </span>}
    {isolated && <span role="status">Ediciones de otra versión aisladas; no se aplican sobre las fuentes actuales.</span>}
    {rejected && result && <span role="alert">Hay ediciones incompatibles con el anclaje o el dato vigente. No se muestran como aplicadas; revise o restaure los supuestos.</span>}

    <label> Visualización <select aria-label="Modo de reconstrucción" value={simulation ? 'simulation' : 'identified'} onChange={e => setSimulation(e.target.value === 'simulation')}>
      <option value="identified">Datos identificados</option><option value="simulation">Simulación estimada</option>
    </select></label>{' '}
    <button type="button" className={styles.targetButton} onClick={source.retry}>Revalidar fuentes</button>
    <section aria-label="Supuestos del escenario estimado"><h4>Supuestos del escenario estimado</h4>
      <div className={styles.panelStack}>
        <label>Escenario<select aria-label="Escenario de estimación 2026" value={scenarioMode} onChange={e=>setScenarioSelections(all=>({...all,[selectionKey]:e.target.value as ReconstructionScenario}))}>
          <option value="base">Base vigente</option>
          <option value="retrospective-2026">Alternativa retrospectiva (composición 2026 + forecast histórico de respaldo)</option>
        </select></label>
        <span>Las ediciones se aíslan por escenario, selección y versión. Restaurar recupera el cálculo automático del escenario seleccionado.</span>
        <label><input type="checkbox" checked={options.allowFinancialZero} onChange={e=>setOptions(o=>({...o,allowFinancialZero:e.target.checked}))} />Aceptar cero financiero como supuesto en meses sin recepción registrada</label>
        <label><input type="checkbox" checked={options.seasonalReceiptZero===true} onChange={e=>setOptions(o=>({...o,seasonalReceiptZero:e.target.checked}))} />Usar cero estacional provisional cuando existe respaldo histórico suficiente</label>
        <label>Base futura<select aria-label="Base de movimientos futuros" value={options.futurePlanMode??'automatic'} onChange={e=>{setSavedScopes(s=>({...s,[scopeKey]:e.target.value==='saved'}));setOptions(o=>({...o,futurePlanMode:e.target.value as ReconstructionOptions['futurePlanMode']}));}}>
          <option value="automatic">Generar automáticamente desde referencias históricas</option><option value="saved">Recuperar plan guardado compatible (opcional)</option>
        </select></label>
        <label>Ajustes futuros<select aria-label="Supuesto de ajustes futuros" value={options.futureAdjustmentMethod??'zero'} onChange={e=>setOptions(o=>({...o,futureAdjustmentMethod:e.target.value as ReconstructionOptions['futureAdjustmentMethod']}))}>
          <option value="zero">Escenario base sin ajustes futuros (cero supuesto)</option><option value="pending">Mantener pendiente</option>
        </select></label>
        <span>Ingresos futuros: última recepción histórica del mismo mes y Colección equivalente, cuando existe. Se aplica la participación GT una sola vez. Sin referencia, se evalúan dos ciclos históricos cerrados y la disponibilidad del período. Si hay respaldo para un cero estacional, se usa como supuesto editable; en los demás casos permanecen pendientes; no se utiliza un plan guardado automáticamente. Cambiar métodos restablece las ediciones locales para no mezclar bases.</span>
        <label>Ajustes financieros<select aria-label="Método de ajustes" value={options.adjustmentMethod ?? 'pending'} onChange={e=>setOptions(o=>({...o,adjustmentMethod:e.target.value as ReconstructionOptions['adjustmentMethod']}))}>
          <option value="opening">Estimar con participación de apertura</option><option value="pending">Mantener sin atribuir</option>
        </select></label>
        <label>Distribución futura<select aria-label="Método de proyección futura" value={options.futureWeightMethod ?? 'net'} onChange={e=>setOptions(o=>({...o,futureWeightMethod:e.target.value as ReconstructionOptions['futureWeightMethod']}))}>
          <option value="positive">Costos netos positivos con negativos documentados</option><option value="net">Mix neto conservador</option>
        </select></label>
        <label><input type="checkbox" checked={options.signedFlows} onChange={e=>setOptions(o=>({...o,signedFlows:e.target.checked}))} />Permitir ponderaciones históricas con signo</label>
        <span>Escenario predeterminado: cero financiero como supuesto, ajustes por composición de apertura y ponderadores futuros positivos. El modo con signo es opcional y sustituye el ponderador positivo. Las estimaciones no son movimientos físicos certificados.</span>
        <span>Los ponderadores positivos separan los costos netos negativos sin borrar sus importes ni modificar las ventas o costos reales. La base neta total debe seguir siendo positiva.</span>
      </div>
    </section>
    {simulation && months.some(m=>m.diagnostics.length) && <span role="status">
      {' '}Revisar alertas del escenario en meses {months.filter(m=>m.diagnostics.length).map(m=>m.month).join(', ')}: saldos negativos, ajustes extraordinarios o partidas pendientes. Detalle en conciliación.
    </span>}
    {(source.loading || source.error) && <p role={source.error ? 'alert' : 'status'}>{message}</p>}
  </div>;
  const controls = <div className={styles.planningSummary} data-segment-reconstruction="2026">
    <p className={styles.srOnly}>{[gtcLabel(scope.collection),gtcLabel(scope.gender),gtcLabel(scope.type)].join(' · ')}</p>
    <p data-active-planning-scenario data-retrospective-scenario={scenarioMode==='retrospective-2026'?true:undefined}>
      {scenarioMode==='retrospective-2026'?'Alternativa retrospectiva · Experimental':'Escenario base'}
      {' · '}{simulation?'Datos observados y estimaciones identificadas':'Solo datos identificados'}
    </p>
    {simulation && <p className={styles.planFootnote} role="status">
      {result?.anchor && result.initial!==null && result.anchor.month>1 && <span data-inventory-anchor={result.anchor.month}>Inventario desde {new Intl.DateTimeFormat('es-CL',{month:'long',timeZone:'UTC'}).format(new Date(Date.UTC(2026,result.anchor.month-1,1)))}. </span>}
      {result && result.reanchors.length>0 && <span data-reconstruction-tranches>Reconstrucción por tramos. </span>}
      {months.some(m=>m.receiptDecision?.kind==='seasonal-zero'&&m.assignedReceipts===0&&m.manual.receipts===undefined) && <span data-seasonal-receipt-assumption>Incluye supuestos estacionales. </span>}
      {months.some(m=>m.diagnostics.length) && <span>Hay alertas del escenario; consulta conciliación y procedencia.</span>}
    <span tabIndex={0} title="Sin registros en la fuente consultada. El guion no significa cero ni No aplica." aria-label="Guion: sin registros; no equivale a cero ni No aplica"> — Sin registros · No equivale a cero</span>
    </p>}
    {isolated && <p role="status">Ediciones de otra versión aisladas.</p>}
    {rejected && <p role="alert">Hay ediciones incompatibles; revisa o restaura los supuestos.</p>}
    {data && Object.keys(data.errors).some(key=>key!=='plan'||options.futurePlanMode==='saved') && <p role="alert">Hay fuentes no disponibles. Consulta los detalles de procedencia antes de utilizar los resultados.</p>}
    {(source.loading||source.error) && <p role={source.error?'alert':'status'}>{message}</p>}
  </div>;
  const participationDetails = result && data ? (<details><summary>Supuestos y participaciones</summary>
        <p data-applied-segment-reference>{explanation.referenceNote}</p>
        {explanation.alternatives.length>0&&<details><summary>Referencias candidatas no aplicadas</summary><ul>{explanation.alternatives.map(a=><li key={a.reference}>
          {a.reference} · participación candidata {format(a.share*100)}% · versión {a.version}. {a.reason}
        </li>)}</ul></details>}
        <p>Apertura de Colección utilizada ({result.anchor?.month ?? 'sin anclaje'}/2026): {format(result.openingTotal)} MM$. Segmento: {format(result.initial)} MM$ · participación histórica de referencia {format(result.share === null ? null : result.share * 100)}%.
          {' '}Asignado conjunto: {format(result.openingAssigned)} MM$ · pendiente: {format(result.openingPending)} MM$ · diferencia de escenario local: {format(result.openingDifference)} MM$.</p>
        <p>{result.anchorOrigin}</p>
        {result.months.some(m=>m.retroactive)&&<details data-retroactive-details><summary>Reconstrucción retroactiva pre-ancla</summary>
          <p>Inversión del mismo escenario financiero. No se reaplican movimientos al anclaje ni se atraviesan interrupciones de tramos posteriores.</p>
          <ul>{result.months.filter(m=>m.retroactive).map(m=><li key={m.month}>
            {m.month}/2026 · {m.retroactive!.status==='recovered'?'ESTIMADO POR CONTINUIDAD RETROACTIVA':'NO RECUPERADO'} · anclaje {m.retroactive!.anchorMonth}/2026.
            {' '}{m.retroactive!.status==='recovered'?'Apertura '+format(m.opening)+' / cierre '+format(m.closing)+' MM$.':m.retroactive!.reason}
            {' '}{m.retroactive!.closingReference!==null&&m.retroactive!.status!=='recovered'?'Extremo referencial auxiliar '+format(m.retroactive!.closingReference)+' MM$; no constituye cierre completo.':''}
            {' '}{m.retroactive!.warnings.join(' ')}
          </li>)}</ul>
        </details>}
        {result.anchorCandidates.length > 1 && <ul>{result.anchorCandidates.map(a=><li key={a.month}>
          Anclaje {a.month}/2026 · {result.anchor?.month===a.month?'ELEGIDO':a.eligible?'VÁLIDO NO ELEGIDO':'DESCARTADO'} · saldo {format(a.opening)} MM$.
          {' '}{[...a.checks,...a.reasons].join(' ')}
        </li>)}</ul>}
        {!result.coverage.complete && <p>Referencia incompleta: {result.coverage.coveredSegments} de {result.coverage.currentSegments} segmentos actuales con participación.
          {' '}Stock sin atribución a segmentos nuevos: no determinable con la referencia vigente; el reparto matemático no acredita cobertura completa.
          {' '}{result.coverage.uncoveredSegments.map(s=>(s.gender??'Sin Género')+'/'+(s.type??'Sin Tipo')+' · costo comercial observado '+format(s.cost)+' MM$').join('; ')}.
        </p>}
        <p>{result.reference.reference || result.reference.reason}. {result.reference.retrospective ? 'Información posterior a enero: reconstrucción retrospectiva.' : 'Referencia anterior a enero de 2026.'} No describe stock físico observado.</p>
        <div className={styles.filters}>
          <label>Mes inicial de referencia<input aria-label="Mes inicial de referencia" type="number" min="1" max="12" disabled={scenarioMode==='retrospective-2026'} value={scenarioMode==='retrospective-2026'?1:options.firstMonth} onChange={e => setOptions(o => ({ ...o, firstMonth: Number(e.target.value) }))} /></label>
          <label>Mes final de referencia<input aria-label="Mes final de referencia" type="number" min="1" max="12" disabled={scenarioMode==='retrospective-2026'} value={scenarioMode==='retrospective-2026'?9:options.lastMonth} onChange={e => setOptions(o => ({ ...o, lastMonth: Number(e.target.value) }))} /></label>
          <label>Ingresos del segmento<select aria-label="Método de ingresos" value={options.receiptMethod} onChange={e => setOptions(o => ({ ...o, receiptMethod: e.target.value as ReconstructionOptions['receiptMethod'] }))}>
            <option value="reference">Estimar con mix de costo histórico</option><option value="candidate">Candidato por Género + Tipo estimado</option><option value="pending">Mantener pendiente</option>
          </select></label>
        </div>
        <div className={styles.panelStack}><label><input type="checkbox" disabled={scenarioMode==='retrospective-2026'} checked={options.retrospective} onChange={e => setOptions(o => ({ ...o, retrospective: e.target.checked }))} />Permitir referencia retrospectiva de 2026 si falta una anterior</label>
        <label><input type="checkbox" checked={options.acceptZeroAdjustment} onChange={e => setOptions(o => ({ ...o, acceptZeroAdjustment: e.target.checked }))} />Suponer ajuste cero solo donde el ajuste financiero publicado y verificado es cero</label></div>
        <p>CANDIDATO NO CERTIFICADO: los controles TC evitan convertir dos veces; la clasificación por Género requiere validación de Patricio. Tipo siempre se estima.</p>
        <p>Las participaciones siguientes describen la propuesta base. Las ediciones locales se informan por separado como diferencias de escenario; no redistribuyen otros segmentos.</p>
        <ul>{result.allocations.map(a => <li key={JSON.stringify([a.gender, a.type])}>{a.gender ?? 'Sin Género'} / {a.type ?? 'Sin Tipo'}: {format(a.share * 100)}% · {format(a.amount)} MM$</li>)}</ul>
        <button type="button" className={styles.targetButton} onClick={() => update(()=>fresh())}>Restaurar supuestos</button>
      </details>) : null;
  const advanced = <details className={styles.projectionReferences} data-planning-advanced>
    <summary>Opciones avanzadas de planificación</summary>
    {configuration}
    {participationDetails}
    {navigationAdvanced}
  </details>;
  const details = result && data ? <>
    <details className={styles.projectionReferences}><summary>Conciliación y procedencia del segmento · Solo lectura</summary>
      <p>El cierre estimado incorpora los ajustes modelados del escenario. Los subtotales parciales no son cierres. Las diferencias de costo y los importes sin atribuir se conservan por separado.</p>
      {Object.entries({...data.notices,...data.errors}).map(([k, v]) => <p role="alert" key={k}>{k}: {v}</p>)}
      <details><summary>Tramos e interrupciones de la reconstrucción</summary>
        {result.tranches.map(t=><div key={t.startMonth}>
          <p>Tramo {t.startMonth}–{t.endMonth}/2026 · {t.anchor.kind==='recovery'?'REANCLAJE FINANCIERO ESTIMADO':'ANCLAJE INICIAL'}.
            {' '}Saldo de Colección {format(t.anchor.collectionOpening)} MM$ × participación {format(result.share===null?null:result.share*100)}%.
            {' '}Apertura del segmento {format(t.anchor.opening)} MM$. Cambio frente al subtotal parcial anterior {format(t.anchor.basisChange)} MM$; no es un ingreso ni un ajuste.
          </p>
          <p>Meses con cierre: {t.completeMonths.join(', ')||'ninguno'} · pendientes: {t.missingMonths.join(', ')||'ninguno'}.
            {' '}{t.interruptions.map(i=>'Interrupción '+i.month+'/2026: '+i.reasons.join('; ')).join(' | ')}
          </p>
        </div>)}
        {months.filter(m=>m.reanchorEvaluation&&!m.reanchorEvaluation.accepted).map(m=><p key={m.month}>
          Candidato de recuperación {m.month}/2026 descartado: {m.reanchorEvaluation!.reasons.join('; ')}
        </p>)}
        <p>Un cierre de diciembre recuperado no reconstruye los meses anteriores ni acredita inventario físico observado.</p>
      </details>
      <dl className={styles.planProvenance}>{months.map(m => <div key={m.month}>
        <dt>{m.month}/2026 · {m.states?.closing.reconciliation==='arithmetic-match' ? 'COINCIDENCIA ARITMÉTICA' : 'NO CONCILIADO'}</dt>
        <dd>Saldo operativo antes de ajustes: {format(m.operational)} MM$ · parcial: {format(m.partial)} MM$.</dd>
        <dd>Colección completa: apertura / cierre histórico verificado: {format(m.publishedValid ? m.financial?.opening ?? null : null)} / {format(m.publishedValid ? m.financial?.closing ?? null : null)} MM$.</dd>
        <dd>Ajuste de Colección no atribuido: {format(m.adjustmentPending)} MM$ · diferencia costo comercial menos financiero de Colección: {format(m.financialCostDifference)} MM$.</dd>
        <dd>{m.adjustmentOrigin} Total: {format(m.adjustmentTotal)} MM$; asignado al segmento: {format(m.adjustmentsAttributed)}; asignado conjunto: {format(m.adjustmentAssignedTotal)}; pendiente: {format(m.adjustmentPending)}; diferencia de reparto / escenario local: {format(m.adjustmentDifference)} MM$.</dd>
        <dd>Cierre modelado completo de Colección (incluye residual explícito): {format(m.modelledCollectionClosing)} MM$; cierres de segmentos determinados: {format(m.knownSegmentClosings)}; residual de componentes no atribuibles: {format(m.residualClosing)}; diferencia publicada menos modelo: {format(m.modelledCollectionDifference)}. Diferencia acumulada de costos (separada del ajuste): {format(m.collectionCostGapCumulative)} MM$.</dd>
        {m.forecastTreatment && <dd>Ponderador positivo: positivos {format(m.forecastTreatment.positiveCost)}, negativos históricos excluidos solo del ponderador {format(m.forecastTreatment.negativeCost)}, neto original {format(m.forecastTreatment.netCost)} MM$; {m.forecastTreatment.negativeSegments} segmentos negativos. No se modificaron movimientos observados.</dd>}
        {m.diagnostics.map((warning,i)=><dd key={i}>{warning}</dd>)}
        <dd>Ingresos de Colección: {format(m.receiptTotal)} MM$ · candidato del Género: {format(m.candidateGender)} MM$ · asignado al segmento: {format(m.assignedReceipts)} MM$ · pendiente conjunto: {format(m.receiptPending)} MM$ · diferencia del reparto: {format(m.receiptDifference)} MM$.</dd>
        <dd>Cierres completos de segmentos: {format(m.completeSegmentsTotal)} MM$ · diferencia de conciliación: {format(m.financialDifference)} MM$. Brecha exploratoria contra parciales: {format(m.beforeAdjustmentDifference)} MM$; no es un ajuste.</dd>
        <dd><details><summary>Estados de las celdas · {m.month}/2026</summary><ul>{explanation.monthNotes(m).map(n=><li key={n.id}>{n.name}: {n.reason}</li>)}</ul></details></dd>
        <dd>Unidades comerciales del segmento: {format(m.units)}. Referencia agregada Marca/Clase (no segmento): venta {format(m.aggregateSales)} / costo {format(m.aggregateCost)} MM$.</dd>
        <dd>{m.origin}. {m.receiptsOrigin}. {m.missing.join('; ')}.</dd>
        {m.partial !== null && m.partial < 0 && <dd>Saldo parcial negativo; conservado sin truncamiento ni compensación.</dd>}
      </div>)}</dl>
      <p>Los ceros de octubre–diciembre del consolidado no son cierres físicos verificados. Octubre: REAL Toolbox agregado con reparto estimado. Noviembre–diciembre: 2026FR. Ingresos futuros: referencia histórica mensual compatible, cuando está disponible; el plan guardado solo se recupera mediante selección explícita. Ajustes futuros cero como supuesto del escenario base, sin proyectar residuales históricos. Los períodos comerciales advertidos se excluyen de las referencias automáticas.</p>
    </details>
    <details className={styles.projectionReferences}><summary>Fuentes, versiones y lecturas</summary><ul>{Object.entries(data.sources).map(([key, s]) => <li key={key}>
      {key}: {s.table} · {s.version} · detalle estimado {s.detailEstimatedBytes ?? s.estimatedBytes ?? 'pendiente'} · estimados {s.estimatedBytes ?? 'pendiente'} · procesados {s.processedBytes ?? 'pendiente'} · facturados {s.billedBytes ?? 'pendiente'} bytes
    </li>)}</ul><p>Consultado: {data.fetchedAt}. No se ejecutan escrituras ni guardados.</p></details>
  </> : null;
  return <ReconstructionContext.Provider value={active ? { result, data, simulation, explanation, scope, options:engineOptions, message, controls, details, advanced, local, businessDisclosure, referenceVisible:session.referenceVisible, onRestoreMonth, editedMonths:Object.entries(session.drafts).filter(([month,fields])=>Object.keys(fields).some(f=>applicable(Number(month),f as SegmentEditField))).map(([month])=>Number(month)), comparisons } : null}>
    {children}
  </ReconstructionContext.Provider>;
}
