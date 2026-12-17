import { readOnlyFetch, planningModelFetcher } from './read-only-request';
import { planningModelIdentity } from './planning-data-model';
import type { PlanningModelIdentity } from './planning-data-model';
import type { TbxContext } from './planning-tbx-model';
import { hybridInventorySourceKey, validateHybridInventorySources } from './planning-hybrid-inventory-sources';
import type { HybridInventorySources } from './planning-hybrid-inventory-sources';

export class HybridInventoryRequestError extends Error {
  readonly kind='hybrid-inventory-request-error';
  readonly status:number;readonly code:string;
  constructor(message:string,status:number,code:string){super(message);this.name='HybridInventoryRequestError';this.status=status;this.code=code;}
  get accessDenied(){return this.status===401||this.status===403&&!['hybrid-read-approval-required','hybrid-context','hybrid-validation'].includes(this.code);}
  get retryable(){return this.status===0||this.status===408||this.status===429||this.status>=500;}
}
const requestError=(error:unknown):HybridInventoryRequestError=>{
  // Cache closures may survive Fast Refresh; do not classify permission errors by module instanceof.
  const e=error as Partial<HybridInventoryRequestError>|null;
  if(e&&typeof e==='object'&&e.kind==='hybrid-inventory-request-error'&&Number.isInteger(e.status)
    &&Number(e.status)>=0&&Number(e.status)<=599&&typeof e.code==='string'&&typeof e.message==='string')
    return new HybridInventoryRequestError(e.message,e.status!,e.code);
  return new HybridInventoryRequestError('No se pudo revalidar la conexión complementaria. Se conserva el último escenario válido.',0,'hybrid-network');
};
/** Model-private originals, authorization and backoff. A failed refresh never certifies an expired lease. */
export function createHybridInventorySourceCache(scope:PlanningModelIdentity,fetcher:typeof fetch=readOnlyFetch,now:()=>number=Date.now){
  const identity=planningModelIdentity(scope);
  fetcher=planningModelFetcher(fetcher,identity.model);
  if(identity.model!=='hybrid')throw Error('La caché complementaria pertenece exclusivamente al Modelo híbrido.');
  type Entry={value?:HybridInventorySources;at:number;pending?:Promise<HybridInventorySources>;failure?:HybridInventoryRequestError;failures:number;retryAt:number};
  const entries=new Map<string,Entry>(),listeners=new Set<()=>void>();
  let generation=0,authorization:'unknown'|'authorized'|'denied'='unknown';
  const notify=()=>listeners.forEach(fn=>fn());
  return {identity,subscribe(fn:()=>void){listeners.add(fn);return()=>{listeners.delete(fn);};},
    authorized:()=>authorization==='authorized',
    clear(){generation++;authorization='unknown';entries.clear();notify();},
    peek(context:TbxContext){const value=entries.get(hybridInventorySourceKey(identity,context))?.value;return value?structuredClone(value):null;},
    retryAt(context:TbxContext){return entries.get(hybridInventorySourceKey(identity,context))?.retryAt??0;},
    async read(context:TbxContext,force=false):Promise<HybridInventorySources>{
      const key=hybridInventorySourceKey(identity,context),held=entries.get(key);
      if(held?.pending)return structuredClone(await held.pending);
      if(held?.failure&&held.retryAt>now())throw held.failure;
      if(authorization==='denied')throw new HybridInventoryRequestError('La autorización de las fuentes complementarias ya no está vigente.',403,'hybrid-permissions');
      const maxAge=held?.value?.verification==='bigquery-verified'?60000:300000;
      if(!force&&!held?.failure&&held?.value&&now()-held.at<maxAge&&(held.value.verification!=='bigquery-verified'||Date.parse(held.value.expiresAt!)>now()))return structuredClone(held.value);
      const epoch=generation,entry:Entry={...held,at:held?.at??0,failures:held?.failures??0,retryAt:held?.retryAt??0};
      const task=(async()=>{
        const params=new URLSearchParams({modelo:'hybrid',marca:context.brand,clase:context.className,anio:String(context.year)});
        if(force)params.set('actualizar','1');
        const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),45000);
        try{
          const response=await fetcher('/api/flujo-inventario-gtc/hybrid-sources?'+params,{cache:'no-store',signal:controller.signal});
          let body:unknown;
          try{body=await response.json();}catch{
            throw new HybridInventoryRequestError('Respuesta complementaria no verificable; se conserva el escenario anterior.',response.ok?422:response.status,'hybrid-invalid-response');
          }
          if(epoch!==generation)throw new HybridInventoryRequestError('La identidad complementaria cambió durante la carga.',409,'hybrid-obsolete-response');
          if(!response.ok){
            const record=body&&typeof body==='object'?body as {error?:unknown;code?:unknown}:null;
            throw new HybridInventoryRequestError(typeof record?.error==='string'?record.error:'No se pudieron revalidar las fuentes complementarias.',response.status,typeof record?.code==='string'?record.code:'hybrid-http-error');
          }
          let value:HybridInventorySources;
          try{value=validateHybridInventorySources(body,context,identity,now());}
          catch{throw new HybridInventoryRequestError('Contenido, contexto, permisos o vigencia complementaria incompatibles.',422,'hybrid-source-incompatible');}
          entry.value=structuredClone(value);entry.at=now();entry.failure=undefined;entry.failures=0;entry.retryAt=0;
          authorization='authorized';notify();return value;
        }finally{clearTimeout(timeout);}
      })();entry.pending=task;entries.set(key,entry);
      try{return structuredClone(await task);}
      catch(cause){
        const error=requestError(cause);
        if(epoch===generation){
          if(error.accessDenied){generation++;authorization='denied';entries.clear();}
          else{entry.failure=error;entry.failures++;entry.retryAt=error.retryable?now()+Math.min(60000,5000*2**Math.min(entry.failures-1,4)):Infinity;}
          notify();
        }
        throw error;
      }finally{entry.pending=undefined;}
    }};
}
export type HybridInventorySourceCache=ReturnType<typeof createHybridInventorySourceCache>;
