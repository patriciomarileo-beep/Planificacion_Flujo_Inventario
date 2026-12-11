import { readOnlyFetch } from './read-only-request';
import { planningModelIdentity } from './planning-data-model';
import type { PlanningModelIdentity } from './planning-data-model';
import type { TbxContext } from './planning-tbx-model';
import { hybridInventorySourceKey, validateHybridInventorySources } from './planning-hybrid-inventory-sources';
import type { HybridInventorySources } from './planning-hybrid-inventory-sources';

/** Model-private auxiliary cache. It never invalidates planningDataCache or a financial registry. */
export function createHybridInventorySourceCache(scope:PlanningModelIdentity,fetcher:typeof fetch=readOnlyFetch,now:()=>number=Date.now){
  const identity=planningModelIdentity(scope);
  if(identity.model!=='hybrid')throw Error('La caché complementaria pertenece exclusivamente al Modelo híbrido.');
  const entries=new Map<string,{value?:HybridInventorySources;at:number;pending?:Promise<HybridInventorySources>}>();
  let generation=0;
  return {identity,clear(){generation++;entries.clear();},peek(context:TbxContext){
    const value=entries.get(hybridInventorySourceKey(identity,context))?.value;return value?structuredClone(value):null;
  },async read(context:TbxContext,force=false):Promise<HybridInventorySources>{
    const key=hybridInventorySourceKey(identity,context),held=entries.get(key);
    if(held?.pending)return structuredClone(await held.pending);
    const maxAge=held?.value?.verification==='bigquery-verified'?60000:300000;
    if(!force&&held?.value&&now()-held.at<maxAge&&(held.value.verification!=='bigquery-verified'||Date.parse(held.value.expiresAt!)>now()))return structuredClone(held.value);
    const epoch=generation,entry={...held,at:held?.at??0};
    const task=(async()=>{
      const params=new URLSearchParams({modelo:'hybrid',marca:context.brand,clase:context.className,anio:String(context.year)});
      if(force)params.set('actualizar','1');
      const response=await fetcher('/api/flujo-inventario-gtc/hybrid-sources?'+params,{cache:'no-store'}),body:unknown=await response.json();
      if(epoch!==generation)throw Error('La identidad complementaria cambió durante la carga.');
      if(response.status===401||response.status===403){generation++;entries.clear();}
      if(!response.ok)throw Error(body&&typeof body==='object'&&'error' in body?String(body.error):'Capturas complementarias no disponibles.');
      const value=validateHybridInventorySources(body,context,identity,now());
      entry.value=structuredClone(value);entry.at=now();return value;
    })();
    entry.pending=task;entries.set(key,entry);
    try{return structuredClone(await task);}finally{entry.pending=undefined;}
  }};
}
export type HybridInventorySourceCache=ReturnType<typeof createHybridInventorySourceCache>;
