import { CURRENT_PLANNING_MODEL, planningModelIdentity, planningModelKey, assertCurrentPlanningReader } from './planning-data-model';
import type { PlanningModelIdentity } from './planning-data-model';
import { GTC_ALL } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import { readOnlyFetch } from './read-only-request';
import { observedPlanningKey, validateObservedPlanningSnapshot } from './observed-inventory-planning';
import type { ObservedPlanningSnapshot } from './observed-inventory-planning';
import type { GtcHistoryFilters } from './gtc-history-model';

export function createObservedPlanningCache(fetcher:typeof fetch=readOnlyFetch,now=Date.now,scopeIdentity:PlanningModelIdentity=CURRENT_PLANNING_MODEL) {
  const identity=planningModelIdentity(scopeIdentity);
  const entries=new Map<string,{snapshot?:ObservedPlanningSnapshot;error?:Error;checked:number;pending?:Promise<ObservedPlanningSnapshot>}>();let generation=0;const revisions=new Map<string,string|number>(),contextGenerations=new Map<string,number>();
  const clear=()=>{generation++;entries.clear();revisions.clear();contextGenerations.clear();};
  return {identity,clear,async read(scope:GtcHistoryFilters,revision:string|number=0,force=false):Promise<ObservedPlanningSnapshot>{
    assertCurrentPlanningReader(identity);
    const contextKey=planningModelKey(identity,observedPlanningKey(scope));
    if(revisions.has(contextKey)&&revisions.get(contextKey)!==revision){force=true;contextGenerations.set(contextKey,(contextGenerations.get(contextKey)??0)+1);entries.delete(planningModelKey(identity,observedPlanningKey(scope,revisions.get(contextKey)!)));}
    revisions.set(contextKey,revision);const contextEpoch=contextGenerations.get(contextKey)??0;
    const key=planningModelKey(identity,observedPlanningKey(scope,revision)),held=entries.get(key);
    if(held?.pending)return structuredClone(await held.pending);
    if(!force&&held?.error&&now()-held.checked<30_000)throw held.error;
    if(!force&&held?.snapshot&&Date.parse(held.snapshot.expiresAt)>now()&&now()-held.checked<30_000)return structuredClone(held.snapshot);
    const epoch=generation,entry:{snapshot?:ObservedPlanningSnapshot;error?:Error;checked:number;pending?:Promise<ObservedPlanningSnapshot>}={checked:0};
    const task=(async()=>{
      const params=new URLSearchParams({marca:scope.brand,clase:scope.className,anio:String(scope.year),coleccion:GTC_ALL,genero:GTC_ALL,tipo:GTC_ALL,detalle:'inventario-observado-2026'});
      if(force)params.set('actualizar','1');
      const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),45_000);
      try{
        const response=await fetcher('/api/flujo-inventario-gtc/history?'+params,{signal:controller.signal,cache:'no-store'}),body:unknown=await response.json();
        if(response.status===401||response.status===403)clear();
        if(!response.ok)throw Error(body&&typeof body==='object'&&'error' in body?String(body.error):'No se pudo consultar el inventario estimado.');
        if(epoch!==generation||contextEpoch!==(contextGenerations.get(contextKey)??0))throw Error('La sesión o la revisión cambió durante la lectura.');
        const snapshot=validateObservedPlanningSnapshot(body,scope,now());
        if(snapshot.hybridReceipts&&(identity.model!=='hybrid'||snapshot.hybridReceipts.source.identity.permissionScope!==identity.permissionScope))throw Error('Inventario derivado de otro modelo o permisos.');
        entry.snapshot=structuredClone(snapshot);entry.checked=now();return snapshot;
      }finally{clearTimeout(timer);}
    })();entry.pending=task;entries.set(key,entry);
    try{return structuredClone(await task);}catch(error){if(entries.get(key)===entry){entry.snapshot=undefined;entry.error=error instanceof Error?error:Error('Inventario no disponible.');entry.checked=now();}throw error;}finally{entry.pending=undefined;}
  }};
}
export type ObservedPlanningCache=ReturnType<typeof createObservedPlanningCache>;
