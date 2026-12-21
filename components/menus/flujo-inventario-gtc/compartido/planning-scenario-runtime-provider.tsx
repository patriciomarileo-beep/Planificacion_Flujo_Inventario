'use client';
import { createHybridPlanClient } from './planning-hybrid-plan-client';
import type { HybridPlanClient } from './planning-hybrid-plan-client';
import { PlanningHybridPlanControls } from './planning-hybrid-plan-controls';
import { createContext, useContext, useEffect, useMemo, useState, useCallback } from 'react';
import type { ReactNode } from 'react';
import { tbxLocalEnabled } from './planning-tbx-model';
import type { PlanningDataModel } from './planning-data-model';
import { planningModelIdentity } from './planning-data-model';
import { createPlanningDataCache, createPlanningOriginalResponses } from './planning-data-cache';
import { PlanningDataCacheContext } from './planning-data-cache-context';
import { createHybridInventorySourceCache } from './planning-hybrid-inventory-cache';
import type { HybridInventorySourceCache } from './planning-hybrid-inventory-cache';
import type { PlanningModelIdentity } from './planning-data-model';
import { createObservedPlanningCache } from './observed-inventory-client';
import type { ObservedPlanningCache } from './observed-inventory-client';
import { createPlanningRuntimeRegistry, planningScenarioReadEnabled, planningScenarioEditEnabled, planningRuntimeEntryCurrent } from './planning-scenario-runtime';
import styles from './flujo-inventario-gtc.module.css';
import { PlanningScenarioNavigationGuard } from './planning-scenario-navigation-guard';
import type { PlanningRuntimeEntry, PlanningRuntimeRegistry } from './planning-scenario-runtime';
interface RuntimeValue {
  activateRecovered:(entry:PlanningRuntimeEntry)=>void;
  hybridInventorySources:HybridInventorySourceCache|null;canPersist:boolean;planClient:HybridPlanClient;
  selectedModel:PlanningDataModel;tbxEnabled:boolean;tbxEditing:boolean;setModel:(model:PlanningDataModel)=>boolean;identity:PlanningModelIdentity;enabled:boolean;editing:boolean;revision:number;registry:PlanningRuntimeRegistry;observedCache:ObservedPlanningCache;
  active:{context:string;key:string|null;entry:PlanningRuntimeEntry|null;error:string|null};
  setActive:(value:RuntimeValue['active'])=>void;
}
const RuntimeContext=createContext<RuntimeValue|null>(null);
export function PlanningScenarioRuntimeProvider({children,permissionScope='browser-session',canPersist=false,localMerrell=false}:{children:ReactNode;permissionScope?:string;canPersist?:boolean;localMerrell?:boolean}) {
  const [selectedModel,setSelectedModel]=useState<PlanningDataModel>(localMerrell?'hybrid':'current');
  const tbxConfigured=tbxLocalEnabled(process.env.NODE_ENV,process.env.NEXT_PUBLIC_V2_TBX_LOCAL,process.env.NEXT_PUBLIC_V2_SCENARIO_TEST);
  const [resources]=useState(()=>{
    const originals=createPlanningOriginalResponses(undefined,permissionScope);
    const identity=planningModelIdentity({model:'current',permissionScope});
    const hybrid=planningModelIdentity({model:'hybrid',permissionScope});
    const inventorySources=createHybridInventorySourceCache(hybrid);
    const create=(identity:PlanningModelIdentity)=>({identity,registry:createPlanningRuntimeRegistry(undefined,identity,undefined,undefined,identity.model==='hybrid'?inventorySources.authorized:undefined),
      dataCache:createPlanningDataCache(undefined,identity,originals),
      observedCache:createObservedPlanningCache(undefined,undefined,identity)});
    return {current:create(identity),hybrid:{...create(hybrid),inventorySources}};
  });
  // TBX keeps its existing current-provider registry; Hybrid owns an independent instance
  // of the same manager, so default editor/read bindings can never alias Current.
  const resourceModel=selectedModel==='hybrid'?'hybrid':'current';
  const {identity,registry,observedCache,dataCache}=resources[resourceModel];
  const hybridInventorySources=selectedModel==='hybrid'?resources.hybrid.inventorySources:null;
  const [planClient]=useState(()=>createHybridPlanClient(resources.hybrid.registry));
  const [enabled,setEnabled]=useState(()=>localMerrell||planningScenarioReadEnabled(process.env.NODE_ENV,process.env.NEXT_PUBLIC_V2_SCENARIO_TEST,'',process.env.NEXT_PUBLIC_V2_SCENARIO_LOCAL));
  const tbxEnabled=tbxConfigured&&enabled;
  const [editing,setEditing]=useState(()=>localMerrell?canPersist:planningScenarioEditEnabled(process.env.NODE_ENV,process.env.NEXT_PUBLIC_V2_SCENARIO_TEST,'',process.env.NEXT_PUBLIC_V2_SCENARIO_LOCAL));
  const tbxEditing=tbxEnabled&&editing&&process.env.NEXT_PUBLIC_V2_TBX_EDITOR_LOCAL==='edicion';
  const [revision,setRevision]=useState(0);
  const [activeStates,setActiveStates]=useState<Record<'current'|'hybrid',RuntimeValue['active']>>({
    current:{context:'',key:null,entry:null,error:null},hybrid:{context:'',key:null,entry:null,error:null},
  });
  const automatic=activeStates[resourceModel],saved=selectedModel==='hybrid'&&registry.savedSelected(automatic.context)?registry.saved(automatic.context):null;
  const active=saved?{context:automatic.context,key:saved.key,entry:saved,error:saved.sourceConflict??null}:automatic;
  const setModel=useCallback((model:PlanningDataModel)=>{
    if(localMerrell&&model!=='hybrid')return false;
    if(model===selectedModel)return true;
    if(model==='tbx'&&!tbxEnabled||registry.pendingEditor())return false;
    if(active.context)registry.activate(active.context,null);
    setSelectedModel(model);return true;
  },[selectedModel,tbxEnabled,registry,active,localMerrell]);
  const setActive=useCallback((value:RuntimeValue['active'])=>{
    registry.activate(value.context,value.key);setActiveStates(states=>({...states,[resourceModel]:value}));
  },[registry,resourceModel]);
  const activateRecovered=useCallback((entry:PlanningRuntimeEntry)=>{
    const target=resources.hybrid.registry,context=target.contextKey(entry.session.original.identity);
    if(!entry.saved?.authorized||target.saved(context)!==entry||registry.pendingEditor()||target.pendingEditor())throw Error('No se puede cambiar de planificación mientras exista un borrador o falte autorización.');
    target.selectSaved(context,true);target.activate(context,entry.key);
    setActiveStates(states=>({...states,hybrid:{context,key:entry.key,entry,error:null}}));setSelectedModel('hybrid');
  },[resources,registry]);
  useEffect(()=>{if(selectedModel==='hybrid'&&canPersist&&active.entry)void planClient.registerOriginal(active.entry);},[selectedModel,canPersist,active.entry,planClient]);
  useEffect(()=>{setEnabled(localMerrell||planningScenarioReadEnabled(process.env.NODE_ENV,process.env.NEXT_PUBLIC_V2_SCENARIO_TEST,window.location.search,process.env.NEXT_PUBLIC_V2_SCENARIO_LOCAL));
    setEditing(localMerrell?canPersist:planningScenarioEditEnabled(process.env.NODE_ENV,process.env.NEXT_PUBLIC_V2_SCENARIO_TEST,window.location.search,process.env.NEXT_PUBLIC_V2_SCENARIO_LOCAL));},[localMerrell,canPersist]);
  useEffect(()=>{
    const unsubscribe=[...Object.values(resources).map(({registry})=>registry.subscribe(()=>setRevision(v=>v+1))),resources.hybrid.inventorySources.subscribe(()=>setRevision(v=>v+1))];
    return()=>unsubscribe.forEach(stop=>stop());
  },[resources]);
  useEffect(()=>{planClient.resumeTracking();return()=>{planClient.dispose();Object.values(resources).forEach(({registry})=>registry.dispose());resources.hybrid.inventorySources.clear();};},[resources,planClient]);
  const value=useMemo(()=>({activateRecovered,canPersist,planClient,hybridInventorySources,selectedModel,tbxEnabled,tbxEditing,setModel,identity,enabled,editing,revision,registry,observedCache,active,setActive}),[activateRecovered,canPersist,planClient,hybridInventorySources,selectedModel,tbxEnabled,tbxEditing,setModel,identity,enabled,editing,revision,registry,observedCache,active]);
  return <PlanningDataCacheContext.Provider value={dataCache}><RuntimeContext.Provider value={value}>{children}{editing&&<PlanningScenarioNavigationGuard registry={registry} />}</RuntimeContext.Provider></PlanningDataCacheContext.Provider>;
}
export function usePlanningScenarioRuntime(){return useContext(RuntimeContext);}

/** Disclosure only: reads the same session as the grids, without triggering evaluation. */
export function PlanningScenarioStatus({hybridActions,onHybridRecovered}:{hybridActions?:ReactNode;onHybridRecovered?:(context:string)=>void}={}){
  const runtime=usePlanningScenarioRuntime();
  if(runtime?.selectedModel==='tbx'&&!runtime.tbxEditing)return <p className={styles.planFootnote} role="status">Modelo TBX · Solo lectura · Validaciones pendientes</p>;
  if(runtime?.selectedModel==='tbx'&&runtime.tbxEditing&&runtime.active.entry?.binding?.identity.model!=='tbx')return <p role='status' className={styles.planFootnote}>Preparando escenario TBX · Edición experimental en memoria</p>;
  if(!runtime?.enabled)return null;
  const entry=runtime.active.entry,editor=entry?runtime.registry.existingEditor(entry)?.snapshot():null;
  const blocked=!!runtime.active.error||!!entry&&!planningRuntimeEntryCurrent(entry);
  const retained=runtime.selectedModel==='hybrid'&&!!entry&&runtime.hybridInventorySources?.authorized()&&entry.saved?.authorized!==false&&blocked;
  const state=entry?.saved?.authorized===false?'Acceso no autorizado':entry?.saved?.authorized&&!entry.saved.editable?'Planificación guardada · Solo lectura':retained?'Escenario conservado · Solo lectura':blocked?'Datos incompatibles o vencidos':!entry?'Preparando escenario':editor?.pending?'Cambios pendientes':entry.session.applied.version?'Escenario aplicado':'Escenario disponible';
  return <><p className={styles.planFootnote} role="status" aria-live="polite" data-scenario-status={state}>
    {state} · {runtime.editing?'Edición compartida experimental':'Escenario compartido de lectura'}{entry?' · Versión aplicada '+entry.session.applied.version:''}
    {blocked?' · '+(runtime.active.error??'Actualiza las fuentes compatibles antes de editar.')+(retained?' · Edición y guardado bloqueados hasta revalidar.':''):''}
  </p><PlanningHybridPlanControls actions={hybridActions} onRecovered={onHybridRecovered}/></>;
}
