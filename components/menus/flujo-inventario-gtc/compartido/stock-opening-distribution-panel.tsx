'use client';
import { useEffect,useRef,useState } from 'react';
import { GTC_ALL,gtcLabel,gtcValue } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import { readOnlyFetch, planningModelFetcher } from './read-only-request';
import { usePlanningDataCache } from './planning-data-cache-context';
import { gtcHistoryKey } from './gtc-history-model';
import { isStockComposition,stockContextKey,stockDistributionKey,proposeStockDistribution,editStockShare,acceptedOpeningCurrent,STOCK_TOLERANCE } from './stock-opening-distribution';
import type { AggregateStockSource,StockComposition } from './stock-opening-distribution';
import type { CollectionPlanningConnection } from './use-collection-planning';
import { collectionAnnualPlanPreview } from './collection-planning-state';
import type { CollectionSourceInput, PreparedCollectionSource } from './planning-source-adapter';
import type { ScenarioMonth } from './projection-model';
import { MONTHS } from './demo-data';
import type { CollectionPlanningDraft } from './collection-planning-state';
import styles from './flujo-inventario-gtc.module.css';
const format=(n:number)=>new Intl.NumberFormat('es-CL',{maximumFractionDigits:6}).format(n);
interface AnnualPreparation {
 input: CollectionSourceInput; prepared: PreparedCollectionSource; loading: boolean; months: readonly ScenarioMonth[]; onManualOpening: () => void;
}
export function StockOpeningDistribution({connection,source,draft,annual,compact=false}:{compact?:boolean;connection:CollectionPlanningConnection;source:AggregateStockSource|null;draft:CollectionPlanningDraft;annual?:AnnualPreparation}){
 const {identity}=usePlanningDataCache();
 const scope=connection.scope,key=stockContextKey(scope),own=useRef(new Map<string,StockComposition>()),cache=connection.stockCache??own.current;
 const [read,setRead]=useState<{key:string;body?:StockComposition;error?:string}>({key:''});
 const [confirmation,setConfirmation]=useState<string|null>(null);
 const confirmButton=useRef<HTMLButtonElement>(null),generateButton=useRef<HTMLButtonElement>(null);
 useEffect(()=>{if(confirmation)confirmButton.current?.focus();},[confirmation]);
 const [attempt,setAttempt]=useState(0),[cut,setCut]=useState(scope.year-2),[percent,setPercent]=useState<string|null>(null),[replace,setReplace]=useState(false);
 useEffect(()=>{setPercent(null);setReplace(false);},[scope.collection,key]);
 useEffect(()=>{
  setCut(source ? connection.stockDistributions?.[stockDistributionKey(source)]?.referenceYear ?? scope.year-2 : scope.year-2);
 },[key,source?.token]);
 useEffect(()=>{
  const old=cache.get(key);if(old&&Date.parse(old.expiresAt)>Date.now()){setRead({key,body:old});return;}
  const controller=new AbortController(),timer=setTimeout(()=>{controller.abort();setRead({key,error:'La lectura de composición agotó el tiempo de espera; reintenta. Las decisiones locales se conservan.'});},25000);setRead({key});
  planningModelFetcher(readOnlyFetch,identity.model)('/api/flujo-inventario-gtc/stock-composition?'+new URLSearchParams({marca:scope.brand,clase:scope.className,anio:String(scope.year)}),{signal:controller.signal})
  .then(async response=>{const body:unknown=await response.json();if(!response.ok){if(response.status===401||response.status===403)cache.clear();
   throw Error(body&&typeof body==='object'&&'error'in body?String(body.error):'Lectura no disponible.');}
   if(!isStockComposition(body,scope))throw Error('Composición incompatible con este contexto.');
   if(!controller.signal.aborted){if(cache.size>=40)cache.delete(cache.keys().next().value!);cache.set(key,body);setRead({key,body});}})
  .catch(error=>{if(!controller.signal.aborted)setRead({key,error:String(error.message??error)});})
  .finally(()=>clearTimeout(timer));
  return()=>{controller.abort();clearTimeout(timer);};
 },[key,cache,attempt,identity.model]);
 const body=read.key===key?read.body:null,existing=source?connection.stockDistributions?.[stockDistributionKey(source)]:undefined;
 const previous=Object.values(connection.stockDistributions??{}).find(d=>d.id===draft.openingBase?.distributionId);
 useEffect(()=>setReplace(false),[source?.token,body?.sourceVersion,cut,draft.opening,scope.collection]);
 const proposal=source&&body?proposeStockDistribution(source,body,cut,connection.catalogRows
  .filter(r=>r.brand===scope.brand&&r.className===scope.className).map(r=>gtcValue(r.collection))):null;
 const changed=Boolean(proposal && (existing ? existing.id!==proposal.id : previous && previous.source.token!==source?.token));
 const distribution=existing&&!changed?existing:proposal;
 const row=distribution?.allocations.find(r=>r.collection===scope.collection);
 const canUse=Boolean(connection.setStockDistributions&&source&&body&&distribution?.valid&&row&&!changed);
 const currentRaw=draft.opening,manual=Boolean(draft.openingManual||!draft.openingBase)&&currentRaw!=='';
 const divergent=distribution?Object.entries(connection.drafts).filter(([identity,other])=>{
  try {
   const parts:unknown=JSON.parse(identity);
   if(!Array.isArray(parts)||parts.length!==6||parts[0]!==scope.brand||parts[1]!==scope.className
     ||parts[5]!==scope.year||parts[3]!==GTC_ALL||parts[4]!==GTC_ALL||typeof parts[2]!=='string')return false;
   const collection=parts[2],expected=distribution.allocations.find(r=>r.collection===collection);
   if(other.openingBase&&!other.openingManual)return !acceptedOpeningCurrent(other.openingBase,source,distribution,collection);
   return other.opening!==''&&(!expected||Math.abs(Number(other.opening)-expected.amount)>STOCK_TOLERANCE);
  }catch{return false;}
 }):[];
 const save=(d:NonNullable<typeof distribution>)=>connection.setStockDistributions?.(current=>({...current,[stockDistributionKey(d.source)]:d}));
 const apply=()=>{
  if(!canUse||!distribution||!row||!source)return;
  if(manual&&!replace){setReplace(true);return;}
  save(distribution);
  connection.dispatch({type:'distribution-opening',scope,distribution,source,replaceConfirmed:replace});
  setReplace(false);
 };
 const stock={source,activeDistribution:existing,proposal:canUse?distribution:null};
 const review=annual?collectionAnnualPlanPreview(annual.input,draft,stock):null;
 const contextToken=JSON.stringify([gtcHistoryKey(scope),source?.token,review?.token,annual?.loading]);
 const confirmed=confirmation===contextToken;
 const complete=Boolean(annual&&annual.months.length===12&&annual.months.every(m=>m.opening!==null&&m.closing!==null));
 const generated=Boolean(draft.generated||draft.annualPreparation);
 const finishConfirmation=()=>{setConfirmation(null);generateButton.current?.focus();};
 return <>{annual&&<section className={styles.projectionOrigin} aria-label="Planificación anual por Colección">
  {!compact && <h3>Planificación anual por Colección</h3>}
  {!compact && <p><strong>{scope.brand} · {scope.className} · {scope.year} · {gtcLabel(scope.collection)}</strong></p>}
  <p title={review?.opening.origin}>{review?.adoptsOpening?'Stock inicial propuesto':'Stock inicial existente'}:
   {' '}<strong>{review?.opening.value!==null&&review?.opening.value!==undefined?format(review.opening.value)+' MM CLP':'Pendiente'}</strong>.
   {' '}{review?.adoptsOpening?'Origen: distribución histórica experimental.':draft.openingBase&&!draft.openingManual?'Apertura experimental ya aceptada.':'Supuesto manual de apertura.'}</p>
  {compact ? <details><summary>Qué genera la planificación</summary><p>Se conservan ventas e ingresos estimados y tus decisiones. Los pendientes se modelan sin actividad comercial,
   sin recepción adicional y sin ajustes extraordinarios. Son supuestos editables, no inventario observado ni presupuesto aprobado.</p></details> : <p>Se conservan ventas e ingresos estimados y tus decisiones. Los pendientes se modelan sin actividad comercial,
   sin recepción adicional y sin ajustes extraordinarios. Son supuestos editables, no inventario observado ni presupuesto aprobado.</p>}
  {annual.loading&&<p role="status">Preparando las referencias del escenario…</p>}
  {compact&&read.key===key&&read.error&&<p role="alert">Referencia de inventario no disponible. Consulta el detalle de distribución.</p>}
  {review&&!review.valid&&<p role="status">{review.reason}
   {' '}<button type="button" className={styles.targetButton} onClick={annual.onManualOpening}>Definir apertura manual</button></p>}
  <button ref={generateButton} type="button" className={styles.targetButton} disabled={!review?.valid||annual.loading}
   onClick={()=>setConfirmation(contextToken)}><strong>Generar planificación anual</strong></button>
  {confirmation&&!confirmed&&<p role="alert">La propuesta cambió. Revisa el contexto y vuelve a solicitar la generación.</p>}
  {confirmed&&review&&<div role="group" aria-label="Confirmación de planificación anual"
   onKeyDown={e=>{if(e.key==='Escape')finishConfirmation();}}>
   <p><strong>{review.adoptsOpening?'Se utilizará una apertura estimada de ':'Se conservará el stock inicial existente de '}
    {format(review.opening.value!)} MM CLP.</strong>
    {' '}{review.adoptsOpening?'Origen: distribución histórica experimental del stock agregado. No es inventario observado.':''}</p>
   <p>Se completarán {review.generation.sales.cells.length} ventas por negocio,
    {' '}{review.generation.receipts.cells.length} ingresos y {review.generation.adjustments.length} ajustes pendientes con los supuestos indicados.
    Los valores existentes se conservan y todo podrá editarse después.</p>
   <button type="button" className={styles.targetButton} onClick={finishConfirmation}>Cancelar</button>
   <button ref={confirmButton} type="button" className={styles.targetButton} disabled={annual.loading}
    onClick={()=>{if(confirmed&&review.valid){connection.dispatch({type:'generate-plan',scope,input:annual.input,stock,reviewedToken:review.token});finishConfirmation();}}}>
    Confirmar y generar</button>
  </div>}
  {generated&&<div aria-live="polite" aria-label="Resultado de planificación anual">
   <p><strong>{complete?'Planificación anual generada':'Planificación anual incompleta'}</strong> · Escenario simulado.</p>
   {compact ? <details><summary>Detalle de planificación generada</summary>   <p>Ventas: {annual.months.filter(m=>m.sales!==null).length}/12 · Ingresos: {annual.months.filter(m=>m.receipts!==null).length}/12
    {' '}· Ajustes: {annual.prepared.months.filter(m=>m.adjustments.value!==null).length}/12
    {' '}· Stock inicial: {annual.months.filter(m=>m.opening!==null).length}/12
    {' '}· Stock final: {annual.months.filter(m=>m.closing!==null).length}/12.</p>
   <p>Stock inicial enero: {annual.months[0]?.opening===null?'Pendiente':format(annual.months[0]?.opening??0)+' MM CLP'}.
    {' '}Stock final diciembre: {annual.months[11]?.closing===null?'Pendiente':format(annual.months[11]?.closing??0)+' MM CLP'}.
    {' '}Calculado con el motor financiero existente.</p>
   {!complete&&<details><summary>Ver meses y entradas pendientes</summary><ul>
    {annual.months.filter(m=>m.closing===null).map(m=><li key={m.month}>{MONTHS[m.month-1]}: {m.missing.join(', ')}</li>)}
   </ul></details>}
</details> : <>   <p>Ventas: {annual.months.filter(m=>m.sales!==null).length}/12 · Ingresos: {annual.months.filter(m=>m.receipts!==null).length}/12
    {' '}· Ajustes: {annual.prepared.months.filter(m=>m.adjustments.value!==null).length}/12
    {' '}· Stock inicial: {annual.months.filter(m=>m.opening!==null).length}/12
    {' '}· Stock final: {annual.months.filter(m=>m.closing!==null).length}/12.</p>
   <p>Stock inicial enero: {annual.months[0]?.opening===null?'Pendiente':format(annual.months[0]?.opening??0)+' MM CLP'}.
    {' '}Stock final diciembre: {annual.months[11]?.closing===null?'Pendiente':format(annual.months[11]?.closing??0)+' MM CLP'}.
    {' '}Calculado con el motor financiero existente.</p>
   {!complete&&<details><summary>Ver meses y entradas pendientes</summary><ul>
    {annual.months.filter(m=>m.closing===null).map(m=><li key={m.month}>{MONTHS[m.month-1]}: {m.missing.join(', ')}</li>)}
   </ul></details>}
</>}
   {draft.annualPreparation&&<button type="button" className={styles.targetButton}
    onClick={()=>connection.dispatch({type:'undo-plan',scope})}>Deshacer planificación generada</button>}
  </div>}
 </section>}
 <details className={styles.projectionReferences} aria-label="Distribución estimada del stock inicial">
  <summary>Distribución estimada del stock inicial</summary>
  <p><strong>Simulación experimental — no es inventario observado.</strong></p>
  <p>Calidad: corte no certificado, posibles solapamientos y reclasificaciones. El residual no se redistribuye; revisa las advertencias del detalle.</p>
  {source?<p>Stock agregado de {scope.brand}/{scope.className}: <strong>{format(source.value)} MM CLP</strong>.
   {' '}Origen: {source.origin}. Naturaleza: {source.nature}. Referencia: {source.referenceDate}.
   {source.planId&&<> Plan {source.planId}; versión {source.planVersion}.</>}
   {' '}Se fija este total y esta procedencia al utilizar la propuesta.</p>:<p role="status">Total agregado pendiente; espera la carga del escenario original.</p>}
  {!body&&<p role="status">{read.key===key&&read.error?read.error:'Consultando composición publicada de inventario…'}</p>}
  <p>El total corresponde al recorrido de carga actual. Cargar un plan anterior puede cambiarlo; no se traslada una distribución automáticamente.</p>
  <label>Corte de referencia <select aria-label="Corte de inventario" value={cut} onChange={e=>{setCut(Number(e.target.value));setPercent(null);setReplace(false);}}>
   {[scope.year-2,scope.year-3].map(year=><option key={year} value={year}>Diciembre {year} / apertura {year+1}</option>)}
  </select></label>
  {changed&&<p role="alert">Cambió el total, su procedencia o el corte. La distribución anterior no se puede reaplicar.
   {' '}<button type="button" className={styles.targetButton} disabled={!proposal}
    onClick={()=>{if(proposal){save(proposal);setPercent(null);setReplace(false);}}}>Crear distribución con referencia actual</button></p>}
  {distribution&&row?<p aria-label="Cálculo de apertura propuesta">{gtcLabel(row.collection)}: {format(distribution.source.value)} MM × {format(row.share*100)}%
   {' '}= <strong>{format(row.amount)} MM CLP</strong>. Referencia: {row.sourceCollection}, diciembre {distribution.referenceYear}.
   {' '}Hipótesis basada en consolidada histórica — no validada.</p>:<p>No hay participación calculable para esta Colección. Su importe permanece sin asignar; no se adopta cero.</p>}
  {row&&<div className={styles.assumptionGrid}><label className={styles.assumptionField}>Participación editable (%)
   <input type="number" min="0" max="100" step="any" aria-label="Participación de apertura" value={percent===null?String(row.share*100):percent}
    onChange={e=>{setPercent(e.target.value);setReplace(false);}} />
   <button type="button" className={styles.targetButton} disabled={changed||!distribution||percent===null||percent.trim()===''||!Number.isFinite(Number(percent))||Number(percent)<0||Number(percent)>100}
    onClick={()=>{if(distribution){save(editStockShare(distribution,scope.collection,Number(percent)));setPercent(null);}}}>Actualizar participación y residual</button>
  {row.edited&&<button type="button" className={styles.targetButton} disabled={changed} onClick={()=>{
     if(distribution){save(editStockShare(distribution,scope.collection,row.originalShare*100));setPercent(null);setReplace(false);}
   }}>Restaurar participación candidata</button>}
  </label></div>}
  {distribution&&!distribution.valid&&<p role="alert">No se puede aceptar: el reparto está incompleto o excede el total. Revisa las participaciones; no se recortan automáticamente.</p>}
  <button type="button" className={styles.targetButton} disabled={!canUse} onClick={apply}>
   {replace?'Confirmar reemplazo de apertura manual':'Utilizar apertura estimada'}</button>
  {replace&&<p role="status">Esta decisión reemplazará tu apertura manual y conservará el valor anterior para deshacerla.</p>}
  {draft.openingPrevious&&<button type="button" className={styles.targetButton} onClick={()=>connection.dispatch({type:'restore-distribution-opening',scope})}>Deshacer apertura estimada</button>}
  {divergent.length>0&&<p role="alert">Hay {divergent.length} aperturas individuales editadas o de otra versión que difieren del reparto propuesto. Los escenarios editados no están conciliados automáticamente.</p>}
  <details><summary>Ver distribución completa</summary>
   <div className={styles.tableScroll}><table className={styles.planTable}><thead><tr><th>Colección</th><th>Participación candidata</th><th>Apertura MM CLP</th><th>Referencia</th><th>Calidad</th></tr></thead>
    <tbody>{distribution?.allocations.map(r=><tr key={r.collection}><th>{gtcLabel(r.collection)}</th><td>{format(r.share*100)}%</td><td>{format(r.amount)}</td>
     <td>{r.sourceCollection} · Dic {distribution.referenceYear}</td><td>{r.edited?'Supuesto editado; candidata original '+format(r.originalShare*100)+'%':'Experimental, no validada'}{r.warnings.length>0?' · Con advertencias':''}</td></tr>)}
     <tr><th>Saldo no asignado</th><td>—</td><td>{distribution?format(distribution.residual):'Pendiente'}</td><td>Sin correspondencia segura</td><td>No es Colección comercial</td></tr></tbody></table></div>
   {distribution&&<p aria-label="Conciliación de distribución">Total distribuido: {format(distribution.source.value-distribution.residual)}.
    {' '}Saldo no asignado: {format(distribution.residual)}. Total agregado: {format(distribution.source.value)}.
    {' '}Diferencia: {format(distribution.difference)} MM CLP. Tolerancia: 1 peso.
    {' '}Este es el reparto propuesto; las aperturas individuales requieren aceptación.</p>}
   <ul>{[...new Set([...(body?.warnings??[]),...(distribution?.warnings??[])])].map(w=><li key={w}>{w}</li>)}</ul>
  </details>
  <button type="button" className={styles.targetButton} onClick={()=>{cache.delete(key);setAttempt(v=>v+1);setReplace(false);}}>Actualizar referencia de inventario</button>
 </details></>;
}
