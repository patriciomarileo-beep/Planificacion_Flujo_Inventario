'use client';
import { hybridAppliedSaved, hybridCanApplyAndSave, hybridPlanActivity } from './planning-hybrid-plan-client';
import { useEffect,useRef,useState,useId } from 'react';
import type { ReactNode } from 'react';
import { Save,LoaderCircle } from 'lucide-react';
import { usePlanningScenarioRuntime } from './planning-scenario-runtime-provider';
import { planningRuntimeEntryCurrent } from './planning-scenario-runtime';
import { MonthlyPlanSaveStatus } from '../../flujo-inventario/planificacion/monthly-plan-save-status';
import styles from '../../flujo-inventario/compartido/flujo-inventario.module.css';
export function PlanningHybridPlanControls({actions,onRecovered}:{actions?:ReactNode;onRecovered?:(context:string)=>void}={}){
 const runtime=usePlanningScenarioRuntime(),[,refresh]=useState(0),dialog=useRef<HTMLDialogElement>(null),label=useId();
 const client=runtime?.planClient,entry=runtime?.active.entry,key=runtime?.active.context??'';
 const state=client?.state(key),shown=runtime?.selectedModel==='hybrid'&&runtime.enabled;
 useEffect(()=>{client?.selectContext(shown?key:null);return()=>client?.selectContext(null);},[client,shown,key]);
 useEffect(()=>client?.subscribe(()=>refresh(v=>v+1)),[client]);
 useEffect(()=>{const d=dialog.current;if(state?.replacement&&!d?.open)d?.showModal();else if(!state?.replacement&&d?.open)d.close();},[state?.replacement]);
 if(!shown||!client||!state)return null;
 const selected=runtime.registry.savedSelected(key),editor=entry?runtime.registry.existingEditor(entry)?.snapshot():null;
 const pending=!!entry?.session.draft||!!editor?.pending;
 const original=entry?client.originalState(entry):null;
 const combined=!!entry&&runtime.canPersist&&runtime.editing&&hybridCanApplyAndSave(entry);
 const dirty=!!entry&&!hybridAppliedSaved(entry.session.applied,state.savedApplied);
 const canSave=!!entry&&runtime.canPersist&&runtime.editing&&entry.saved?.packet.recovery.originals?.canReplace!==false&&!!(original?.descriptor||entry.saved?.authorized&&entry.saved.editable&&entry.saved.ready)&&!state.busy&&!pending;
 const recover=()=>{if(entry&&!client.state(key).busy)void client.recover(entry).then(()=>{const result=client.state(key);if(!result.busy&&!result.error&&result.operation==='recover'&&runtime.registry.savedSelected(key))onRecovered?.(key);});};
 const saved=entry?.saved,context=entry?.session.original.identity,lastSaved=state.lastSaved??state.plan??saved?.packet.recovery.metadata;
 return <section className={styles.planVersionBrowser} aria-label="Planificación del Modelo híbrido" data-hybrid-persistence>
  <div><h4>Planificación del Modelo híbrido</h4><p>{context?`${context.brand} · ${context.className} · ${context.year}`:'Preparando contexto financiero…'}</p></div>
  <div className={styles.planVersionSelection}>
   <label htmlFor={label}>Planificación</label>
   <select id={label} value={selected?'saved':'original'} disabled={state.busy||!entry} onChange={e=>{if(!entry)return;if(e.target.value==='saved')recover();else client.original(entry);}}>
    <option value="original">Datos originales</option><option value="saved">Planificación vigente guardada</option>
   </select>
   {actions}
   {(!combined||state.busy||dirty&&!pending)&&<button type="button" className={styles.planSaveButton} disabled={!canSave} aria-busy={state.busy} style={{cursor:state.busy?'wait':canSave?'pointer':'not-allowed'}} onClick={()=>entry&&void client.save(entry)}>
    {state.busy?<LoaderCircle size={19} className={styles.planSaveSpinner} aria-hidden="true"/>:<Save size={19} aria-hidden="true"/>}{state.busy?(state.operation==='recover'?'Recuperando…':'Guardando…'):combined?'Guardar cambios aplicados':'GUARDAR'}
   </button>}
   {selected&&<button type="button" className={styles.targetButton} disabled={state.busy} onClick={recover}>Volver a consultar el plan guardado</button>}
  </div>
  <p role="status" aria-live="polite">{hybridPlanActivity(state,entry?.session.applied,pending)}{state.simulated?' Almacenamiento simulado; sin operaciones reales en BigQuery.':''}</p>
  {state.notice&&<p role="status">{state.notice}</p>}
  {original?.busy&&<p role="status">Registrando los originales confiables de esta sesion...</p>}
  {original?.error&&<p role="status">{original.error}</p>}
  {original?.descriptor&&<p role="status">Captura de originales del {new Date(original.descriptor.capturedAt).toLocaleString('es-CL',{timeZone:'America/Santiago'})}. Al guardar se conservan las revisiones de la captura.{entry?.sourceConflict?' Las fuentes actuales cambiaron o no pudieron revalidarse; se conserva la captura registrada.':''}</p>}
  {!runtime.canPersist&&<p role="status">Tu rol permite consultar; no guardar planificaciones.</p>}
  {pending&&<p role="status">{combined?'Elige «Aplicar y guardar» para revisar y confirmar el reemplazo.':'Aplica o descarta los cambios pendientes antes de guardar o recuperar otra planificación.'}</p>}
  {lastSaved&&<p role="status">Planificación guardada · {lastSaved.updatedBy} · {new Date(lastSaved.updatedAt).toLocaleString('es-CL',{timeZone:'America/Santiago'})} · {saved?saved.editable&&planningRuntimeEntryCurrent(entry)?'Edición sobre la captura archivada; las fuentes actuales no sustituyen los datos guardados.':'Se conserva el guardado en solo lectura; permisos de edición o compatibilidad financiera pendientes de validación.':'Último guardado confirmado.'}</p>}
  {context&&<MonthlyPlanSaveStatus coordinated simulated={state.simulated} unknownPlan={!state.lastSaved&&!state.knownMissing&&!state.plan} year={context.year} plan={state.plan} confirmation={state.confirmation} saving={state.busy&&state.operation==='save'} dirty={pending||dirty} error={state.error} onReload={selected?()=>entry&&void client.recover(entry):undefined}/>}
  {state.replacement&&<dialog ref={dialog} className={styles.planSaveDialog} aria-label="Confirmar reemplazo de planificación" onCancel={e=>{e.preventDefault();client.cancel(key);}}>
   <h4>Reemplazar planificación vigente</h4>
   {context&&<p>{context.brand} · {context.className} · {context.year}</p>}
   <p>Se reemplazarán coordinadamente Marca/Clase, Género y Tipo. No se conservará un historial de versiones.</p>
   <p>{state.replacement.updatedBy} · {new Date(state.replacement.updatedAt).toLocaleString('es-CL',{timeZone:'America/Santiago'})}</p>
   {combined&&<p>Los cambios ya están aplicados. Si cancelas, se conservan en esta sesión sin guardar.</p>}
   <div className={styles.planHeadingActions}><button autoFocus type="button" className={styles.targetButton} onClick={()=>client.cancel(key)}>Cancelar</button><button type="button" className={styles.planSaveButton} onClick={()=>void client.confirm(key)}>Confirmar reemplazo</button></div>
  </dialog>}
 </section>;
}
