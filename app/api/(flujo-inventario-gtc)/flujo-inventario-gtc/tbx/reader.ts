import { createHash } from 'node:crypto';
import type { BigQuery } from '@google-cloud/bigquery';
import { TBX_QUERIES, TBX_COLUMNS } from './queries';
import { TBX_MAXIMUM_BYTES, TBX_TABLES, TBX_TOTAL_ESTIMATED_LIMIT, TBX_COMMERCIAL_REFERENCE_CONTRACT } from '../../../../../components/menus/flujo-inventario-gtc/compartido/planning-tbx-model';
import type { TbxContext,TbxRead,TbxRawRow,PlanningTbxBundle,TbxReadStats } from '../../../../../components/menus/flujo-inventario-gtc/compartido/planning-tbx-model';
const ids=['stock','receipts','commercial'] as const,TTL=300000,RECHECK=30000;
const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
export class TbxReadError extends Error { readonly status:number;constructor(message:string,status:number){super(message);this.status=status;} }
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
/** One complete, permission-scoped parent read. No inventory reconstruction or financial formulas. */
export function createTbxReader(client:Pick<BigQuery,'dataset'|'createQueryJob'>,location:string,
  options:{allowDataReads:()=>boolean;allowCommercialReferenceReads?:()=>boolean;now?:()=>number}) {
  const now=options.now??Date.now,cache=new Map<string,PlanningTbxBundle>(),pending=new Map<string,Promise<PlanningTbxBundle>>();
  const counters={dataJobs:0,dryRuns:0,metadataReads:0,cacheHits:0};
  async function revisions(){return Object.fromEntries(await Promise.all(ids.map(async id=>{
    counters.metadataReads++;const [m]=await client.dataset('silver',{projectId:'forus-analitica-test-datalake'}).table(TBX_TABLES[id].split('.').at(-1)!).getMetadata();
    const fields=m.schema?.fields??[],available=new Set(fields.map((f:{name?:string})=>f.name));
    if(TBX_COLUMNS[id].some(c=>!available.has(c))||!m.lastModifiedTime)throw new TbxReadError('Esquema o revisión TBX incompatible.',422);
    return[id,hash([m.lastModifiedTime,fields,m.type??'TABLE'])];
  }))) as Record<TbxRead,string>;}
  return {counters,async read(context:TbxContext,permissionScope:string,refresh=false):Promise<PlanningTbxBundle>{
    const includeReference=options.allowCommercialReferenceReads?.()===true;
    const key=JSON.stringify(['tbx',permissionScope,context.brand,context.className,context.year,includeReference?TBX_COMMERCIAL_REFERENCE_CONTRACT:'selected-year']);
    const running=pending.get(key);if(running)return structuredClone(await running);
    const held=cache.get(key);
    if(!refresh&&held&&Date.parse(held.expiresAt)>now()&&now()-Date.parse(held.checkedAt)<RECHECK){counters.cacheHits++;return structuredClone(held);}
    // Deployment/user approval gate. Selecting the local UI alone cannot execute data SQL.
    if(!options.allowDataReads())throw new TbxReadError('Lectura real de Modelo TBX pendiente de autorización. Los dry runs no habilitan la consulta de datos.',403);
    const task=(async()=>{
      const before=await revisions();
      if(held&&ids.every(id=>held.tables[id].revision===before[id])){
        const renewed={...held,checkedAt:new Date(now()).toISOString(),expiresAt:new Date(now()+TTL).toISOString()};cache.set(key,renewed);counters.cacheHits++;return renewed;
      }
      let estimatedTotal=0;const estimates={} as Record<TbxRead,number>;
      // All preflights precede all data jobs. A single failure publishes no partial bundle.
      for(const id of ids){counters.dryRuns++;
        const [job]=await client.createQueryJob({query:TBX_QUERIES[id],params:tbxParameters(id,context,includeReference),location,useLegacySql:false,dryRun:true,maximumBytesBilled:String(TBX_MAXIMUM_BYTES[id])});
        const estimate=stat(job.metadata.statistics?.totalBytesProcessed);estimatedTotal+=estimate;estimates[id]=estimate;
        if(estimate>TBX_MAXIMUM_BYTES[id]||estimatedTotal>TBX_TOTAL_ESTIMATED_LIMIT)throw new TbxReadError('El paquete TBX supera su presupuesto; no se ejecutó la lectura de datos.',413);
      }
      const rows={} as Record<TbxRead,TbxRawRow[]>,stats:TbxReadStats[]=[];
      for(const id of ids){counters.dataJobs++;
        const [job]=await client.createQueryJob({query:TBX_QUERIES[id],params:tbxParameters(id,context,includeReference),location,useLegacySql:false,maximumBytesBilled:String(TBX_MAXIMUM_BYTES[id])});
        const [result]=await job.getQueryResults(),[metadata]=await job.getMetadata();rows[id]=tbxWireRows(result);
        stats.push({id,jobId:job.id??null,estimatedBytes:estimates[id],processedBytes:stat(metadata.statistics?.totalBytesProcessed??metadata.statistics?.query?.totalBytesProcessed??0),billedBytes:stat(metadata.statistics?.query?.totalBytesBilled??0),cacheHit:metadata.statistics?.query?.cacheHit===true});
      }
      const after=await revisions();if(ids.some(id=>before[id]!==after[id]))throw new TbxReadError('Las tablas cambiaron durante la carga. No se publica un paquete combinado de revisiones diferentes.',409);
      const at=new Date(now()).toISOString(),tables=Object.fromEntries(ids.map(id=>[id,{table:TBX_TABLES[id],revision:before[id],rows:rows[id]}])) as PlanningTbxBundle['tables'];
      const bundle:PlanningTbxBundle={...(includeReference?{commercialReference:{contract:TBX_COMMERCIAL_REFERENCE_CONTRACT,year:context.year-1,revision:before.commercial,extraction:'complete-context' as const}}:{}),schemaVersion:1,model:'tbx',identity:{model:'tbx',permissionScope},context:{...context},
        sourceKey:hash([key,before,TBX_QUERIES,rows]),checkedAt:at,fetchedAt:at,expiresAt:new Date(now()+TTL).toISOString(),tables,
        unitPolicy:'unconfirmed-original-units',stockPolicy:'unconfirmed-snapshot-no-sum',capabilities:{read:true,edit:false,project:false,applyFinancial:false},stats};
      cache.set(key,bundle);if(cache.size>12)cache.delete(cache.keys().next().value!);return bundle;
    })();pending.set(key,task);
    try{return structuredClone(await task);}finally{pending.delete(key);}
  }};
}
