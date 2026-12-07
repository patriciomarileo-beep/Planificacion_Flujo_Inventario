'use client';

import { useEffect, useState } from 'react';
import { observedPlanningKey, observedPlanningScope } from './observed-inventory-planning';
import type { ObservedPlanningSnapshot } from './observed-inventory-planning';
import type { ObservedPlanningCache } from './observed-inventory-client';
import type { GtcHistoryFilters } from './gtc-history-model';

export function useObservedInventoryPlanning(scope:GtcHistoryFilters,cache:ObservedPlanningCache,revision:string|number=0,allowParent=false) {
  const active=observedPlanningScope(scope)||(allowParent&&scope.year===2026&&!!scope.brand&&!!scope.className&&!scope.brand.startsWith('__')&&!scope.className.startsWith('__')),key=observedPlanningKey(scope,revision);
  const [result,setResult]=useState<{key:string;snapshot:ObservedPlanningSnapshot}|null>(null);
  const [failure,setFailure]=useState<{key:string;message:string}|null>(null);
  const [attempt,setAttempt]=useState(0);
  useEffect(()=>{
    if(!active)return;
    let live=true;
    const run=()=>cache.read(scope,revision,attempt>0).then(snapshot=>{if(live){setResult({key,snapshot});setFailure(null);}})
      .catch(error=>{if(live){setResult(null);setFailure({key,message:error instanceof Error?error.message:'Inventario no disponible.'});}});
    void run();const timer=setInterval(()=>{setResult(current=>current&&Date.parse(current.snapshot.expiresAt)>Date.now()?current:null);void cache.read(scope,revision).then(snapshot=>{if(live){setResult({key,snapshot});setFailure(null);}}).catch(error=>{if(live){setResult(null);setFailure({key,message:error instanceof Error?error.message:'No se pudo revalidar el inventario.'});}});},30_000);
    return()=>{live=false;clearInterval(timer);};
    // Selection below Brand/Class/year only projects the shared distribution; it never starts another optimization.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[active,key,attempt,cache,revision]);
  const error=active&&failure?.key===key?failure.message:null;
  const readable=result?.key===key&&Date.parse(result.snapshot.expiresAt)>Date.now();
  return {active,key,snapshot:active&&!error&&readable?result!.snapshot:null,error,
    loading:active&&!error&&!readable,retry:()=>{setResult(null);setFailure(null);setAttempt(n=>n+1);}};
}
