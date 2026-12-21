import { createHash } from 'node:crypto';
import { types } from 'node:util';
import type { BigQuery } from '@google-cloud/bigquery';
import { TBX_QUERIES, TBX_COLUMNS } from './queries';
import { TBX_MAXIMUM_BYTES, TBX_TABLES, TBX_TOTAL_ESTIMATED_LIMIT, TBX_COMMERCIAL_REFERENCE_CONTRACT } from '../../../../../components/menus/flujo-inventario-gtc/compartido/planning-tbx-model';
import type { TbxContext,TbxRead,TbxRawRow,PlanningTbxBundle,TbxReadStats,TbxTableData } from '../../../../../components/menus/flujo-inventario-gtc/compartido/planning-tbx-model';
const ids=['stock','receipts','commercial'] as const,inventoryIds=['stock','receipts'] as const,TTL=300000,RECHECK=30000;
const HYBRID_INVENTORY_MAXIMUM_BYTES=Object.freeze({...TBX_MAXIMUM_BYTES,stock:1_000_000_000,receipts:100_000_000});
const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
export class TbxReadError extends Error { readonly kind='tbx-read-error-v1';readonly status:number;constructor(message:string,status:number){super(message);this.status=status;} }
/** Global reader caches can outlive a module generation. Legacy cached readers have no kind tag. */
export function isTbxReadError(error:unknown):error is Error&{status:number} {
  if(!types.isNativeError(error))return false;
  const value=error as Error&{kind?:unknown;status?:unknown};
  return Number.isInteger(value.status)&&Number(value.status)>=400&&Number(value.status)<=599
    &&(value.kind==='tbx-read-error-v1'||value.constructor?.name==='TbxReadError');
}
export function tbxParameters(id:TbxRead,context:TbxContext,includeReference=false){return id==='stock'
  ?{marca:context.brand,clase:context.className,anio:context.year,anio_anterior:context.year-1}
  :{marca:context.brand,clase:context.className,primer_anio:id==='commercial'&&includeReference?context.year-1:context.year,anio:context.year};}
const stat=(v:unknown)=>{const n=Number(v);if(!Number.isSafeInteger(n)||n<0)throw new TbxReadError('Procesamiento BigQuery no verificable.',502);return n;};
/** Preserve SDK NUMERIC/BIGNUMERIC precision as decimal strings. */
export function tbxWireRows(rows:unknown[]):TbxRawRow[] {return rows.map(r=>Object.fromEntries(Object.entries(r as Record<string,unknown>).map(([k,v])=>{
  if(v===undefined||v===null)return[k,null];
  if(typeof v==='number'&&Number.isFinite(v)||typeof v==='string')return[k,v];
  if(typeof v==='object'&&v.constructor?.name==='Big'&&typeof(v as {toFixed?:unknown}).toFixed==='function'&&typeof(v as {toJSON?:unknown}).toJSON==='function')return[k,(v as {toFixed:()=>string}).toFixed()];
  if(typeof v==='object'&&'value'in v)return[k,String(v.value)];throw new TbxReadError('Tipo de registro TBX incompatible.',502);
})));}
/** Immutable source responses only; model scenarios never enter this reader cache. */
export interface TbxSourceRead {
  context:TbxContext;permissionScope:string;checkedAt:string;expiresAt:string;fetchedAt:string;
  tables:Partial<Record<TbxRead,TbxTableData>>;stats:TbxReadStats[];
  parameters:Partial<Record<TbxRead,Record<string,string|number>>>;
  acquiredAt:Partial<Record<TbxRead,string>>;
}
export interface TbxReaderOptions {
  allowDataReads:()=>boolean;allowCommercialReferenceReads?:()=>boolean;now?:()=>number;
  reuseOriginals?:(context:TbxContext,permissionScope:string)=>readonly TbxSourceRead[];
}
/** One transport, SQL plan and original-response cache for full TBX or the two Hybrid inventory sources. */
export function createTbxReader(client:Pick<BigQuery,'dataset'|'createQueryJob'>,location:string,options:TbxReaderOptions) {
  const now=options.now??Date.now,cache=new Map<string,TbxSourceRead>(),pending=new Map<string,Promise<TbxSourceRead>>();
  const counters={dataJobs:0,dryRuns:0,metadataReads:0,cacheHits:0};
  async function revisions(selected:readonly TbxRead[]){return Object.fromEntries(await Promise.all(selected.map(async id=>{
    counters.metadataReads++;const [m]=await client.dataset('silver',{projectId:'forus-analitica-test-datalake'}).table(TBX_TABLES[id].split('.').at(-1)!).getMetadata();
    const fields=m.schema?.fields??[],available=new Set(fields.map((f:{name?:string})=>f.name));
    if(TBX_COLUMNS[id].some(c=>!available.has(c))||!m.lastModifiedTime)throw new TbxReadError('Esquema o revisión TBX incompatible.',422);
    return[id,hash([m.lastModifiedTime,fields,m.type??'TABLE'])];
  }))) as Partial<Record<TbxRead,string>>;}
  async function readSources(selected:readonly TbxRead[],context:TbxContext,permissionScope:string,refresh:boolean,includeReference:boolean):Promise<TbxSourceRead>{
    const maximumBytes=selected===inventoryIds?HYBRID_INVENTORY_MAXIMUM_BYTES:TBX_MAXIMUM_BYTES;
    const key=JSON.stringify([selected,permissionScope,context.brand,context.className,context.year,includeReference?TBX_COMMERCIAL_REFERENCE_CONTRACT:'selected-year']);
    const running=pending.get(key);if(running)return structuredClone(await running);
    const held=cache.get(key);
    if(!refresh&&held&&Date.parse(held.expiresAt)>now()&&now()-Date.parse(held.checkedAt)<RECHECK){counters.cacheHits++;return structuredClone(held);}
    const task=(async()=>{
      const parameters=Object.fromEntries(selected.map(id=>[id,tbxParameters(id,context,includeReference)]));
      const offers=[...(held?[held]:[]),...(options.reuseOriginals?.(context,permissionScope)??[])];
      const compatible=(o:TbxSourceRead,id:TbxRead)=>o.permissionScope===permissionScope&&o.context.brand===context.brand&&o.context.className===context.className&&o.context.year===context.year
        &&o.tables[id]?.table===TBX_TABLES[id]&&o.tables[id]?.revision&&JSON.stringify(o.parameters[id])===JSON.stringify(parameters[id]);
      const fresh=selected.map(id=>offers.find(o=>compatible(o,id)&&Date.parse(o.expiresAt)>now()&&now()-Date.parse(o.checkedAt)<RECHECK));
      if(!refresh&&fresh.every((o):o is TbxSourceRead=>!!o)){
        const reused:TbxSourceRead={context:{...context},permissionScope,parameters,acquiredAt:Object.fromEntries(selected.map((id,i)=>[id,fresh[i].acquiredAt[id]])),
          fetchedAt:new Date(Math.min(...fresh.map(o=>Date.parse(o.fetchedAt)))).toISOString(),checkedAt:new Date(Math.min(...fresh.map(o=>Date.parse(o.checkedAt)))).toISOString(),
          expiresAt:new Date(Math.min(...fresh.map(o=>Date.parse(o.expiresAt)))).toISOString(),
          tables:Object.fromEntries(selected.map((id,i)=>[id,structuredClone(fresh[i].tables[id])])),stats:selected.map((id,i)=>structuredClone(fresh[i].stats.find(s=>s.id===id)!))};
        cache.set(key,reused);counters.cacheHits++;return reused;
      }
      // This gate precedes metadata as well as dry runs and data SQL. A UI selection grants no new reads.
      if(!options.allowDataReads())throw new TbxReadError('Lectura real de Modelo TBX pendiente de autorización. Los dry runs no habilitan la consulta de datos.',403);
      const before=await revisions(selected);
      const reusable=new Map(selected.map(id=>[id,offers.find(o=>compatible(o,id)&&o.tables[id]!.revision===before[id])]));
      const missing=selected.filter(id=>!reusable.get(id));
      if(!missing.length){
        const at=new Date(now()).toISOString();const renewed:TbxSourceRead={context:{...context},permissionScope,parameters,acquiredAt:Object.fromEntries(selected.map(id=>[id,reusable.get(id)!.acquiredAt[id]])),
          fetchedAt:new Date(Math.min(...[...reusable.values()].map(o=>Date.parse(o!.fetchedAt)))).toISOString(),checkedAt:at,expiresAt:new Date(now()+TTL).toISOString(),
          tables:Object.fromEntries(selected.map(id=>[id,structuredClone(reusable.get(id)!.tables[id])])),stats:selected.map(id=>structuredClone(reusable.get(id)!.stats.find(s=>s.id===id)!))};
        cache.set(key,renewed);counters.cacheHits++;return renewed;
      }
      let estimatedTotal=0;const estimates={} as Record<TbxRead,number>;
      const totalLimit=selected.length===ids.length?TBX_TOTAL_ESTIMATED_LIMIT:selected.reduce((n,id)=>n+maximumBytes[id],0);
      // Every required preflight precedes every new data job; publish only a revision-consistent complete set.
      for(const id of missing){counters.dryRuns++;
        const [job]=await client.createQueryJob({query:TBX_QUERIES[id],params:parameters[id],location,useLegacySql:false,dryRun:true,maximumBytesBilled:String(maximumBytes[id])});
        const estimate=stat(job.metadata.statistics?.totalBytesProcessed);estimatedTotal+=estimate;estimates[id]=estimate;
        if(estimate>maximumBytes[id]||estimatedTotal>totalLimit)throw new TbxReadError('El paquete TBX supera su presupuesto; no se ejecutó la lectura de datos.',413);
      }
      const tables:TbxSourceRead['tables']={},stats:TbxReadStats[]=[],acquiredAt:TbxSourceRead['acquiredAt']={};
      for(const id of selected){
        const prior=reusable.get(id);if(prior){tables[id]=structuredClone(prior.tables[id]!);stats.push(structuredClone(prior.stats.find(s=>s.id===id)!));acquiredAt[id]=prior.acquiredAt[id];continue;}
        counters.dataJobs++;const [job]=await client.createQueryJob({query:TBX_QUERIES[id],params:parameters[id],location,useLegacySql:false,maximumBytesBilled:String(maximumBytes[id])});
        const [result]=await job.getQueryResults(),[metadata]=await job.getMetadata();tables[id]={table:TBX_TABLES[id],revision:before[id]!,rows:tbxWireRows(result)};acquiredAt[id]=new Date(now()).toISOString();
        stats.push({id,jobId:job.id??null,estimatedBytes:estimates[id],processedBytes:stat(metadata.statistics?.totalBytesProcessed??metadata.statistics?.query?.totalBytesProcessed??0),billedBytes:stat(metadata.statistics?.query?.totalBytesBilled??0),cacheHit:metadata.statistics?.query?.cacheHit===true});
      }
      const after=await revisions(selected);if(selected.some(id=>before[id]!==after[id]))throw new TbxReadError('Las tablas cambiaron durante la carga. No se publica un paquete combinado de revisiones diferentes.',409);
      const at=new Date(now()).toISOString(),result:TbxSourceRead={context:{...context},permissionScope,parameters,acquiredAt,checkedAt:at,fetchedAt:at,expiresAt:new Date(now()+TTL).toISOString(),tables,stats};
      cache.set(key,result);if(cache.size>12)cache.delete(cache.keys().next().value!);return result;
    })();pending.set(key,task);
    try{return structuredClone(await task);}finally{pending.delete(key);}
  }
  return {counters,
    peekOriginals(context:TbxContext,permissionScope:string):TbxSourceRead[]{return [...cache.values()].filter(v=>v.permissionScope===permissionScope&&v.context.brand===context.brand&&v.context.className===context.className&&v.context.year===context.year).map(v=>structuredClone(v));},
    readInventory:(context:TbxContext,permissionScope:string,refresh=false)=>readSources(inventoryIds,context,permissionScope,refresh,false),
    async read(context:TbxContext,permissionScope:string,refresh=false):Promise<PlanningTbxBundle>{
      const includeReference=options.allowCommercialReferenceReads?.()===true,result=await readSources(ids,context,permissionScope,refresh,includeReference);
      const tables=result.tables as PlanningTbxBundle['tables'];
      return {...(includeReference?{commercialReference:{contract:TBX_COMMERCIAL_REFERENCE_CONTRACT,year:context.year-1,revision:tables.commercial.revision,extraction:'complete-context' as const}}:{}),
        schemaVersion:1,model:'tbx',identity:{model:'tbx',permissionScope},context:{...context},tables,
        sourceKey:hash([JSON.stringify(['tbx',permissionScope,context.brand,context.className,context.year,includeReference?TBX_COMMERCIAL_REFERENCE_CONTRACT:'selected-year']),
          Object.fromEntries(ids.map(id=>[id,tables[id].revision])),TBX_QUERIES,Object.fromEntries(ids.map(id=>[id,tables[id].rows]))]),
        checkedAt:result.checkedAt,fetchedAt:result.fetchedAt,expiresAt:result.expiresAt,
        unitPolicy:'unconfirmed-original-units',stockPolicy:'unconfirmed-snapshot-no-sum',capabilities:{read:true,edit:false,project:false,applyFinancial:false},stats:result.stats};
    }
  };
}
