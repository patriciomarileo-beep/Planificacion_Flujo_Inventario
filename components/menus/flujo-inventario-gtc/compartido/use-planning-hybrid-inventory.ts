'use client';
import { useEffect, useState } from 'react';
import { hybridInventoryContextSupported, hybridInventorySourceKey } from './planning-hybrid-inventory-sources';
import type { HybridInventorySources } from './planning-hybrid-inventory-sources';
import type { HybridInventorySourceCache } from './planning-hybrid-inventory-cache';
import type { TbxContext } from './planning-tbx-model';
/** Loads model-private complementary evidence; receipt integration is validated separately by the Hybrid financial adapter. */
export function usePlanningHybridInventory(active:boolean,context:TbxContext,cache:HybridInventorySourceCache|null){
  const enabled=active&&!!cache&&hybridInventoryContextSupported(context);
  const key=enabled?hybridInventorySourceKey(cache!.identity,context):'';
  const [state,setState]=useState<{key:string;value:HybridInventorySources|null;error:string|null}>({key:'',value:null,error:null});
  useEffect(()=>{
    if(!enabled||!cache)return;let live=true,failed=false;
    const run=()=>{if(failed)return;void cache.read(context).then(value=>{if(live)setState(current=>
      current.key===key&&!current.error&&current.value?.sourceKey===value.sourceKey&&current.value?.checkedAt===value.checkedAt&&current.value?.expiresAt===value.expiresAt
        ?current:{key,value,error:null});})
      .catch(error=>{failed=true;if(live)setState({key,value:null,error:error instanceof Error?error.message:'Fuentes complementarias no disponibles.'});});};
    run();
    // Cached polls are free of SQL. Renew the live source lease before expiry; failed reads require a new explicit visit.
    const check=()=>{if(document.visibilityState==='visible')run();};
    const timer=setInterval(check,30000);window.addEventListener('focus',check);
    return()=>{live=false;clearInterval(timer);window.removeEventListener('focus',check);};
  },[enabled,key,cache]);
  return {value:enabled&&state.key===key?state.value:null,error:enabled&&state.key===key?state.error:null,
    loading:enabled&&state.key!==key};
}
