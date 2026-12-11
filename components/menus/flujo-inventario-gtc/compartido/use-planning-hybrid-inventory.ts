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
    if(!enabled||!cache)return;let live=true;
    void cache.read(context).then(value=>{if(live)setState({key,value,error:null});})
      .catch(error=>{if(live)setState({key,value:null,error:error instanceof Error?error.message:'Fuentes complementarias no disponibles.'});});
    return()=>{live=false;};
  },[enabled,key,cache]);
  return {value:enabled&&state.key===key?state.value:null,error:enabled&&state.key===key?state.error:null,
    loading:enabled&&state.key!==key};
}
