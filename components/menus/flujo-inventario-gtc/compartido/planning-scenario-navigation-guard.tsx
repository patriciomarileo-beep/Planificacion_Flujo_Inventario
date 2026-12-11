'use client';
import { resolvePlanningEditorNavigation } from './planning-scenario-editor';
import { useEffect, useRef, useState } from 'react';
import type { PlanningRuntimeRegistry } from './planning-scenario-runtime';
import styles from './flujo-inventario-gtc.module.css';
import type { PlanningRuntimeEditor } from './planning-scenario-editor';

/** Capture navigation before the existing handlers run; visual preferences never reach this gate. */
export function PlanningScenarioNavigationGuard({registry}:{registry:PlanningRuntimeRegistry}){
  const [intent,setIntent]=useState<{continue:()=>void;editor:PlanningRuntimeEditor;modelSwitch:boolean}|null>(null);
  const [busy,setBusy]=useState(false),[error,setError]=useState<string|null>(null);
  const dialog=useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    let replay=false;const selectValues=new WeakMap<HTMLSelectElement,string>();
    const focus=(e:FocusEvent)=>{if(e.target instanceof HTMLSelectElement)selectValues.set(e.target,e.target.value);};
    const capture=(e:Event)=>{
      if(replay||!(e.target instanceof Element)||e.target.closest('[data-scenario-navigation-dialog]'))return;
      const editor=registry.pendingEditor();if(!editor)return;
      const target=e.target.closest('button,a,select') as HTMLElement|null;if(!target)return;
      const text=target.textContent?.trim()??'';
      const navigation=target.closest('[data-planning-model-switch],[data-tbx-inventory-target],nav,[role="tablist"],[aria-label="Filtros de BigQuery y simulación"]')
        ||target.matches('button[aria-haspopup="listbox"]')||/^(Analizar tipos|Volver al análisis de tipos|Volver a Género|Abrir hoja de )/.test(text);
      if(!navigation)return;
      if(e.type==='click'&&target instanceof HTMLSelectElement)return;
      if(e.type==='change'&&!(target instanceof HTMLSelectElement))return;
      e.preventDefault();e.stopImmediatePropagation();
      const desired=target instanceof HTMLSelectElement?target.value:null;
      if(target instanceof HTMLSelectElement)target.value=selectValues.get(target)??target.value;
      setError(null);setIntent({editor,modelSwitch:!!target.closest('[data-planning-model-switch]'),continue:()=>{
        if(!target.isConnected)return;
        replay=true;
        try{if(target instanceof HTMLSelectElement){target.value=desired!;target.dispatchEvent(new Event('change',{bubbles:true}));}else target.click();}
        finally{replay=false;}
      }});
    };
    const unload=(event:BeforeUnloadEvent)=>{if(registry.pendingEditor()){event.preventDefault();event.returnValue='';}};
    document.addEventListener('click',capture,true);document.addEventListener('change',capture,true);document.addEventListener('focusin',focus,true);
    window.addEventListener('beforeunload',unload);
    return()=>{document.removeEventListener('click',capture,true);document.removeEventListener('change',capture,true);document.removeEventListener('focusin',focus,true);window.removeEventListener('beforeunload',unload);};
  },[registry]);
  useEffect(()=>{if(intent)dialog.current?.showModal();else dialog.current?.close();},[intent]);
  const resolve=async(apply:boolean)=>{
    if(!intent)return;setBusy(true);setError(null);
    const ok=await resolvePlanningEditorNavigation(intent.editor,apply?'apply':'discard');setBusy(false);
    if(!ok){setError(intent.editor.snapshot().error??'El candidato aún no puede aplicarse. Continúa editando o descarta los cambios.');return;}
    const next=intent.continue;setIntent(null);setTimeout(next,0);
  };
  return <dialog ref={dialog} data-scenario-navigation-dialog aria-labelledby="scenario-navigation-title" onCancel={e=>{e.preventDefault();if(!busy)setIntent(null);}}>
    <h3 id="scenario-navigation-title">Cambios pendientes</h3><p>Aplica o descarta el borrador antes de continuar.</p>
    <button type="button" className={styles.targetButton} disabled={busy} onClick={()=>{void resolve(true);}}>{intent?.modelSwitch?'Aplicar cambios y cambiar de modelo':'Aplicar cambios y continuar'}</button>{' '}
    <button type="button" className={styles.targetButton} disabled={busy} onClick={()=>{void resolve(false);}}>{intent?.modelSwitch?'Descartar cambios y cambiar de modelo':'Descartar cambios y continuar'}</button>{' '}
    <button type="button" className={styles.targetButton} disabled={busy} onClick={()=>setIntent(null)}>Seguir editando</button>
    {error&&<p role="alert">{error}</p>}
  </dialog>;
}
