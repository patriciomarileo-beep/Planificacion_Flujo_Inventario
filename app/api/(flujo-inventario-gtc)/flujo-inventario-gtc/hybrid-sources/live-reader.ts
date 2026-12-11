import { createHash } from 'node:crypto';
import { types } from 'node:util';
import { TBX_QUERIES } from '../tbx/queries';
import { isTbxReadError } from '../tbx/reader';
import type { TbxSourceRead } from '../tbx/reader';
import { HybridInventorySourceError, isHybridInventorySourceError } from './reader';
import { HYBRID_INVENTORY_LIVE_CONTRACT, hybridInventorySourceKey, validateHybridInventorySources } from '../../../../../components/menus/flujo-inventario-gtc/compartido/planning-hybrid-inventory-sources';
import type { HybridInventorySources,HybridInventoryTable } from '../../../../../components/menus/flujo-inventario-gtc/compartido/planning-hybrid-inventory-sources';
import type { TbxContext,TbxRawRow } from '../../../../../components/menus/flujo-inventario-gtc/compartido/planning-tbx-model';
import type { PlanningModelIdentity } from '../../../../../components/menus/flujo-inventario-gtc/compartido/planning-data-model';
const hash=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
/** Canonical content, including duplicate rows and signs; execution IDs and row order are not financial changes. */
export const hybridRowContentHash=(rows:readonly TbxRawRow[])=>hash(rows.map(r=>JSON.stringify(Object.keys(r).sort().map(k=>[k,r[k]]))).sort());
const canonicalRows=(rows:readonly TbxRawRow[])=>rows.map(row=>Object.fromEntries(Object.keys(row).sort().map(k=>[k,row[k]])))
  .map(row=>({row,key:JSON.stringify(row)})).sort((a,b)=>a.key<b.key?-1:a.key>b.key?1:0).map(x=>x.row);
function readError(error:unknown):Error&{status:number;code:string} {
  if(isHybridInventorySourceError(error))return error;
  const budget=types.isNativeError(error)&&error.name==='InventoryValidationBudgetError'&&'reason'in error&&['budget','context','validation'].includes(String(error.reason));
  if(budget){const reason=String(error.reason);return new HybridInventorySourceError(reason==='budget'?'Presupuesto hibrido insuficiente o no autorizado.':reason==='context'?'El contexto no esta autorizado por el plan de lectura hibrido.':'No se pudo verificar el control presupuestario hibrido.',reason==='budget'?413:403,'hybrid-'+reason);}
  if(isTbxReadError(error))return new HybridInventorySourceError(error.status===403?'La lectura BigQuery del Modelo hibrido requiere autorizacion y presupuesto propios.':error.message,error.status,error.status===403?'hybrid-read-approval-required':error.status===413?'hybrid-budget':'hybrid-source-incompatible');
  const code=error&&typeof error==='object'&&'code'in error?Number(error.code):0;
  if(code===401)return new HybridInventorySourceError('No se pudo autenticar la lectura complementaria. Revisa la sesion autorizada.',401,'hybrid-authentication');
  if(code===403)return new HybridInventorySourceError('Permisos insuficientes para leer las fuentes complementarias del contexto.',403,'hybrid-permissions');
  return new HybridInventorySourceError('No se pudieron leer las fuentes complementarias. Se conserva el escenario anterior; un error de lectura no equivale a datos ausentes.',502,'hybrid-read-error');
}
export function createHybridLiveInventoryReader(read:(context:TbxContext,permissions:string,refresh:boolean)=>Promise<TbxSourceRead>,now=Date.now){
  return {async read(context:TbxContext,identity:PlanningModelIdentity,refresh=false):Promise<HybridInventorySources>{
    hybridInventorySourceKey(identity,context);
    try{
      const original=await read(context,identity.permissionScope,refresh);
      if(original.permissionScope!==identity.permissionScope||(['brand','className','year'] as const).some(k=>original.context[k]!==context[k]))throw new HybridInventorySourceError('Respuesta complementaria de otro contexto o permisos.',409,'hybrid-source-incompatible');
      const tables={} as HybridInventorySources['tables'];
      for(const id of ['stock','receipts'] as const){
        const t=original.tables[id],stats=original.stats.find(s=>s.id===id),parameters=original.parameters[id];
        if(!t||!stats?.jobId||!parameters)throw new HybridInventorySourceError('Falta la procedencia verificable de '+id+'.',422,'hybrid-source-incompatible');
        const table:HybridInventoryTable={...structuredClone(t),rows:canonicalRows(t.rows),origin:'tbx-reader-v1',originalUnit:'unknown',recordedRevision:t.revision,revisionState:'unchanged-in-record',
          validity:{checkedAt:original.checkedAt,expiresAt:original.expiresAt},execution:{estimatedBytes:stats.estimatedBytes,processedBytes:stats.processedBytes,billedBytes:stats.billedBytes,cacheHit:stats.cacheHit},
          capture:{jobId:stats.jobId,sqlHash:hash(TBX_QUERIES[id]),resultHash:hybridRowContentHash(t.rows),parameters,
            capturedAt:original.acquiredAt[id]??original.fetchedAt,sourceCheckedAt:original.checkedAt}};
        tables[id]=table;
      }
      const bundle:HybridInventorySources={contract:HYBRID_INVENTORY_LIVE_CONTRACT,model:'hybrid',identity:{...identity},context:{...context},financialReplacement:false,
        verification:'bigquery-verified',checkedAt:original.checkedAt,expiresAt:original.expiresAt,retrievedAt:new Date(now()).toISOString(),tables,
        sourceKey:hash([identity,context,...(['stock','receipts'] as const).map(id=>[id,tables[id].revision,tables[id].capture.sqlHash,tables[id].capture.parameters,tables[id].capture.resultHash])])};
      return validateHybridInventorySources(bundle,context,identity,now());
    }catch(error){throw readError(error);}
  }};
}
