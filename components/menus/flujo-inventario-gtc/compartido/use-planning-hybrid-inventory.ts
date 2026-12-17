'use client';
import { useEffect, useState } from 'react';
import { hybridInventoryContextSupported, hybridInventorySourceKey } from './planning-hybrid-inventory-sources';
import type { HybridInventorySources } from './planning-hybrid-inventory-sources';
import type { HybridInventorySourceCache } from './planning-hybrid-inventory-cache';
import type { TbxContext } from './planning-tbx-model';
/** Revalidate without discarding the last original; editing still requires a verified financial lease. */
export function usePlanningHybridInventory(active:boolean,context:TbxContext,cache:HybridInventorySourceCache|null){
  const enabled=active&&!!cache&&hybridInventoryContextSupported(context);
  const key=enabled?hybridInventorySourceKey(cache!.identity,context):'';
  const [state,setState]=useState<{key:string;value:HybridInventorySources|null;error:string|null}>({key:'',value:null,error:null});
  useEffect(()=>{
    if(!enabled||!cache)return;let live=true,running=false,timer:ReturnType<typeof setTimeout>|undefined;
    const schedule=()=>{
      if(!live)return;clearTimeout(timer);
      const retryAt=cache.retryAt(context);
      if(retryAt===Infinity)return;
      timer=setTimeout(check,retryAt>Date.now()?Math.max(1,retryAt-Date.now()):30000);
    };
    const run=()=>{
      if(!live||running)return;running=true;clearTimeout(timer);
      setState(current=>current.key===key&&!current.error&&current.value?.verification==='bigquery-verified'&&Date.parse(current.value.expiresAt!)<=Date.now()
        ?{...current,error:'Las fuentes vencieron; revalidando. Se conserva el escenario en solo lectura.'}:current);
      void cache.read(context).then(value=>{if(live)setState(current=>
        current.key===key&&!current.error&&current.value?.sourceKey===value.sourceKey&&current.value?.checkedAt===value.checkedAt&&current.value?.expiresAt===value.expiresAt
          ?current:{key,value,error:null});})
        .catch(error=>{if(live)setState(current=>({key,value:cache.authorized()?(current.key===key?current.value:null)??cache.peek(context):null,
          error:error instanceof Error?error.message:'Fuentes complementarias no disponibles.'}));})
        .finally(()=>{running=false;schedule();});
    };
    const check=()=>{if(document.visibilityState==='visible')run();else schedule();};
    run();window.addEventListener('focus',check);
    return()=>{live=false;clearTimeout(timer);window.removeEventListener('focus',check);};
  },[enabled,key,cache]);
  return {value:enabled&&state.key===key?state.value:null,error:enabled&&state.key===key?state.error:null,
    loading:enabled&&state.key!==key,authorized:enabled&&cache.authorized()};
}
