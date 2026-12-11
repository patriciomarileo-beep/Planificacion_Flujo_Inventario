import { createHash } from 'node:crypto';
import { types } from 'node:util';
import { readFile } from 'node:fs/promises';
import { tbxParameters, tbxWireRows } from '../tbx/reader';
import { TBX_QUERIES } from '../tbx/queries';
import type { InventoryValidationState } from '../../../../../lib/compartido/inventory-validation-budget';
import { HYBRID_INVENTORY_SOURCE_CONTRACT, HYBRID_INVENTORY_TABLES, hybridInventorySourceKey, validateHybridInventorySources } from '../../../../../components/menus/flujo-inventario-gtc/compartido/planning-hybrid-inventory-sources';
import type { HybridInventorySourceId, HybridInventorySources, HybridInventoryTable } from '../../../../../components/menus/flujo-inventario-gtc/compartido/planning-hybrid-inventory-sources';
import type { TbxContext } from '../../../../../components/menus/flujo-inventario-gtc/compartido/planning-tbx-model';
import type { PlanningModelIdentity } from '../../../../../components/menus/flujo-inventario-gtc/compartido/planning-data-model';

const ids=['stock','receipts'] as const;
const hash=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const sameParameters=(a:Record<string,unknown>,b:Record<string,unknown>)=>Object.keys(a).length===Object.keys(b).length&&Object.entries(a).every(([key,value])=>b[key]===value);
export class HybridInventorySourceError extends Error {
  readonly kind='hybrid-inventory-source-error-v1';
  readonly status:number;
  readonly code:string;
  constructor(message:string,status=422,code='hybrid-saved-sources-unavailable'){super(message);this.status=status;this.code=code;}
}
/** Preserve typed errors across route bundles and Fast Refresh, including retained pre-tag readers. */
export function isHybridInventorySourceError(error:unknown):error is Error&{status:number;code:string} {
  if(!types.isNativeError(error))return false;
  const value=error as Error&{kind?:unknown;status?:unknown;code?:unknown};
  return Number.isInteger(value.status)&&Number(value.status)>=400&&Number(value.status)<=599
    &&typeof value.code==='string'&&/^hybrid-[a-z0-9-]+$/.test(value.code)
    &&(value.kind==='hybrid-inventory-source-error-v1'||value.constructor?.name==='HybridInventorySourceError');
}
function proof(state:InventoryValidationState,id:HybridInventorySourceId,context:TbxContext){
  const query=TBX_QUERIES[id],params=Object.fromEntries(Object.entries(tbxParameters(id,context))
    .filter((entry):entry is [string,string|number]=>entry[1]!==undefined));
  const rule=state.rules?.find(r=>r.endpoint==='tbx:'+id&&r.scope==='tbx'&&r.sql===query&&r.hash===hash(query)
    &&r.parameters&&sameParameters(r.parameters,params));
  const audit=state.audit??[];
  const ticket=[...(state.tickets??[])].reverse().find(t=>t.endpoint==='tbx:'+id&&t.phase==='done'&&t.jobId&&audit.some(a=>a.event==='validate-sql'
    &&a.fingerprint===t.fingerprint&&a.endpoint==='tbx:'+id&&a.params&&typeof a.params==='object'&&sameParameters(a.params as Record<string,unknown>,params)));
  const matches=(a:Record<string,unknown>)=>a.id===ticket?.id&&a.jobId===ticket?.jobId;
  const capture=[...audit].reverse().find(a=>matches(a)&&a.event==='original-result-captured'&&typeof a.file==='string'&&typeof a.sha256==='string');
  const complete=[...audit].reverse().find(a=>matches(a)&&a.event==='query-complete');
  const validation=audit.find(a=>a.event==='validate-sql'&&a.fingerprint===ticket?.fingerprint&&a.endpoint==='tbx:'+id
    &&a.params&&typeof a.params==='object'&&sameParameters(a.params as Record<string,unknown>,params));
  const table=HYBRID_INVENTORY_TABLES[id];
  const metadata=[...audit].reverse().find(a=>a.event==='table-metadata'&&a.table===table&&typeof a.version==='string'
    &&Number(a.at)<=Number(complete?.at));
  const checked=[...audit].reverse().find(a=>a.event==='table-metadata'&&a.table===table&&a.version===metadata?.version);
  if(!rule||!ticket||!capture||!complete||!validation||!metadata||!checked||!state.versions?.[table]
    ||![capture.at,complete.at,metadata.at,checked.at].every(v=>Number.isFinite(Number(v)))||!state.allowedTables?.includes(table))
    throw new HybridInventorySourceError('No hay una captura original verificable de '+id+' para el contexto autorizado.',424);
  return {id,table,params,sqlHash:rule.hash,jobId:ticket.jobId!,capture,revision:String(metadata.version),
    recordedRevision:state.versions[table],sourceCheckedAt:new Date(Number(checked.at)).toISOString()};
}
/** Reuse the existing TBX wire reader and approved SQL contracts. No SDK, metadata request, dry run or SQL fallback. */
export function createHybridInventorySourceReader(readLedger:()=>Promise<InventoryValidationState>,
  readText:(file:string)=>Promise<string>=file=>readFile(file,'utf8'),now:()=>number=Date.now){
  const cache=new Map<string,{signature:string;at:number;value:HybridInventorySources}>();
  const pending=new Map<string,Promise<HybridInventorySources>>();
  const latest=new Map<string,string>();
  const signatureFor=(proofs:ReturnType<typeof proof>[])=>hash(proofs.map(p=>[p.id,p.jobId,p.sqlHash,p.params,p.capture.sha256,p.revision,p.recordedRevision]));
  return {async read(context:TbxContext,identity:PlanningModelIdentity,force=false):Promise<HybridInventorySources>{
    const key=hybridInventorySourceKey(identity,context),state=await readLedger();
    // Closed or exhausted budgets do not authorize new jobs and do not erase completed read-only originals.
    const proofs=ids.map(id=>proof(state,id,context));
    const signature=signatureFor(proofs);latest.set(key,signature);
    const held=cache.get(key);
    if(!force&&held?.signature===signature&&now()-held.at<300000){
      const value=structuredClone(held.value);
      for(const p of proofs)value.tables[p.id].capture.sourceCheckedAt=p.sourceCheckedAt;
      return value;
    }
    const running=pending.get(key+'|'+signature);if(running)return structuredClone(await running);
    const task=(async()=>{
      const pairs=await Promise.all(proofs.map(async p=>{
        const content=await readText(String(p.capture.file));
        // Same integrity scheme used by inventoryValidationLedger.capturedResult().
        if(hash(content)!==p.capture.sha256)throw new HybridInventorySourceError('La captura original cambió; no se ejecuta otra consulta.');
        const saved=JSON.parse(content) as {jobId?:string;endpoint?:string;rows?:unknown[]};
        if(saved.jobId!==p.jobId||saved.endpoint!=='tbx:'+p.id||!Array.isArray(saved.rows))throw new HybridInventorySourceError('Captura original de otro lector o ejecución.');
        const source:HybridInventoryTable={table:p.table,revision:p.revision,recordedRevision:p.recordedRevision,
          revisionState:p.revision===p.recordedRevision?'unchanged-in-record':'conflict-in-record',originalUnit:'unknown',rows:tbxWireRows(saved.rows),
          capture:{jobId:p.jobId,sqlHash:p.sqlHash,resultHash:String(p.capture.sha256),parameters:p.params,
            capturedAt:new Date(Number(p.capture.at)).toISOString(),sourceCheckedAt:p.sourceCheckedAt}};
        return [p.id,source] as const;
      }));
      const after=await readLedger();
      if(latest.get(key)!==signature||signatureFor(ids.map(id=>proof(after,id,context)))!==signature)
        throw new HybridInventorySourceError('Las revisiones o capturas cambiaron durante la preparación; no se publica una respuesta obsoleta.',409);
      const bundle:HybridInventorySources={contract:HYBRID_INVENTORY_SOURCE_CONTRACT,model:'hybrid',identity:{...identity},context:{...context},
        sourceKey:hash([key,signature]),retrievedAt:new Date(now()).toISOString(),verification:'saved-results-not-live',financialReplacement:false,
        tables:Object.fromEntries(pairs) as HybridInventorySources['tables']};
      validateHybridInventorySources(bundle,context,identity);
      cache.set(key,{signature,at:now(),value:structuredClone(bundle)});
      if(cache.size>12)cache.delete(cache.keys().next().value!);
      return bundle;
    })();
    const requestKey=key+'|'+signature;pending.set(requestKey,task);
    try{return structuredClone(await task);}finally{pending.delete(requestKey);}
  }};
}
