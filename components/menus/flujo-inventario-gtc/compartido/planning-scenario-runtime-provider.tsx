'use client';
import { createContext, useContext, useEffect, useMemo, useState, useCallback } from 'react';
import type { ReactNode } from 'react';
import { tbxLocalEnabled } from './planning-tbx-model';
import type { PlanningDataModel } from './planning-data-model';
import { planningModelIdentity } from './planning-data-model';
import type { PlanningModelIdentity } from './planning-data-model';
import { createObservedPlanningCache } from './observed-inventory-client';
import type { ObservedPlanningCache } from './observed-inventory-client';
import { createPlanningRuntimeRegistry, planningScenarioReadEnabled, planningScenarioEditEnabled, planningRuntimeEntryCurrent } from './planning-scenario-runtime';
import styles from './flujo-inventario-gtc.module.css';
import { PlanningScenarioNavigationGuard } from './planning-scenario-navigation-guard';
import type { PlanningRuntimeEntry, PlanningRuntimeRegistry } from './planning-scenario-runtime';
interface RuntimeValue {
  selectedModel:PlanningDataModel;tbxEnabled:boolean;setModel:(model:PlanningDataModel)=>boolean;identity:PlanningModelIdentity;enabled:boolean;editing:boolean;revision:number;registry:PlanningRuntimeRegistry;observedCache:ObservedPlanningCache;
  active:{context:string;key:string|null;entry:PlanningRuntimeEntry|null;error:string|null};
  setActive:(value:RuntimeValue['active'])=>void;
}
const RuntimeContext=createContext<RuntimeValue|null>(null);
export function PlanningScenarioRuntimeProvider({children,permissionScope='browser-session'}:{children:ReactNode;permissionScope?:string}) {
  const [selectedModel,setSelectedModel]=useState<PlanningDataModel>('current');
  const tbxConfigured=tbxLocalEnabled(process.env.NODE_ENV,process.env.NEXT_PUBLIC_V2_TBX_LOCAL,process.env.NEXT_PUBLIC_V2_SCENARIO_TEST);
  const [identity]=useState(()=>planningModelIdentity({model:'current',permissionScope}));
  const [registry]=useState(()=>createPlanningRuntimeRegistry(undefined,identity));
  const [observedCache]=useState(()=>createObservedPlanningCache(undefined,undefined,identity));
  const [enabled,setEnabled]=useState(()=>planningScenarioReadEnabled(process.env.NODE_ENV,process.env.NEXT_PUBLIC_V2_SCENARIO_TEST,'',process.env.NEXT_PUBLIC_V2_SCENARIO_LOCAL));
  const tbxEnabled=tbxConfigured&&enabled;
  const [editing,setEditing]=useState(()=>planningScenarioEditEnabled(process.env.NODE_ENV,process.env.NEXT_PUBLIC_V2_SCENARIO_TEST,'',process.env.NEXT_PUBLIC_V2_SCENARIO_LOCAL));
  const [revision,setRevision]=useState(0);
  const [active,setActiveState]=useState<RuntimeValue['active']>({context:'',key:null,entry:null,error:null});
  const setModel=useCallback((model:PlanningDataModel)=>{
    if(model===selectedModel)return true;
    if(model==='tbx'&&!tbxEnabled||registry.pendingEditor())return false;
    if(active.context)registry.activate(active.context,model==='current'?active.key:null);
    setSelectedModel(model);return true;
  },[selectedModel,tbxEnabled,registry,active]);
  const setActive=useCallback((value:RuntimeValue['active'])=>{registry.activate(value.context,value.key);setActiveState(value);},[registry]);
  useEffect(()=>{setEnabled(planningScenarioReadEnabled(process.env.NODE_ENV,process.env.NEXT_PUBLIC_V2_SCENARIO_TEST,window.location.search,process.env.NEXT_PUBLIC_V2_SCENARIO_LOCAL));
    setEditing(planningScenarioEditEnabled(process.env.NODE_ENV,process.env.NEXT_PUBLIC_V2_SCENARIO_TEST,window.location.search,process.env.NEXT_PUBLIC_V2_SCENARIO_LOCAL));},[]);
  useEffect(()=>registry.subscribe(()=>setRevision(v=>v+1)),[registry]);
  useEffect(()=>()=>registry.dispose(),[registry]);
  const value=useMemo(()=>({selectedModel,tbxEnabled,setModel,identity,enabled,editing,revision,registry,observedCache,active,setActive}),[selectedModel,tbxEnabled,setModel,identity,enabled,editing,revision,registry,observedCache,active]);
  return <RuntimeContext.Provider value={value}>{children}{editing&&<PlanningScenarioNavigationGuard registry={registry} />}</RuntimeContext.Provider>;
}
export function usePlanningScenarioRuntime(){return useContext(RuntimeContext);}

/** Disclosure only: reads the same session as the grids, without triggering evaluation. */
export function PlanningScenarioStatus(){
  const runtime=usePlanningScenarioRuntime();
  if(runtime?.selectedModel==='tbx')return <p className={styles.planFootnote} role="status">Modelo TBX · Solo lectura · Validaciones pendientes</p>;
  if(!runtime?.enabled)return null;
  const entry=runtime.active.entry,editor=entry?runtime.registry.existingEditor(entry)?.snapshot():null;
  const blocked=!!runtime.active.error||!!entry&&!planningRuntimeEntryCurrent(entry);
  const state=blocked?'Datos incompatibles o vencidos':!entry?'Preparando escenario':editor?.pending?'Cambios pendientes':entry.session.applied.version?'Escenario aplicado':'Escenario disponible';
  return <p className={styles.planFootnote} role="status" aria-live="polite" data-scenario-status={state}>
    {state} · {runtime.editing?'Edición compartida experimental':'Escenario compartido de lectura'}{entry?' · Versión aplicada '+entry.session.applied.version:''}
    {blocked?' · '+(runtime.active.error??'Actualiza las fuentes compatibles antes de editar.'):''}
  </p>;
}
