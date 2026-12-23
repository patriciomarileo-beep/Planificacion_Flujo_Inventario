import { releaseFinancialArchiveBytes } from './hybrid-plan-archive-json';
import { ANNUAL_PLAN_NUMBERS } from '../../flujo-inventario/compartido/inventory-annual-plan-store';
import { validateAnnualPlanMonths } from '../../flujo-inventario/compartido/inventory-annual-plan';
import type { HybridSaveReceipt } from './hybrid-plan-save-coordinator';
import type { PlanningScenarioSession } from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-scenario-session-model';
import type { HybridPreparedPlan } from './hybrid-plan-persistence';
import { gzipSync,gunzipSync,brotliDecompressSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { prepareHybridPlanFromGzip,HYBRID_PLAN_LIMITS,hybridPlanTablesBytes } from './hybrid-plan-persistence';
import { saveAssert, HybridSaveError } from './hybrid-plan-save-transport';
import { MAX_DELTA_BYTES, restoreHybridArchive } from './hybrid-plan-delta';
import { HYBRID_BROWSER_MEDIA } from './hybrid-plan-browser';
import type { HybridSaveMetadata } from './hybrid-plan-persistence';
import type { HybridSaveHeads } from './hybrid-plan-save-transport';
import { prepareHybridSaveTransaction } from './hybrid-plan-save-transaction';
import type { RecoveredHybridPlanning } from './hybrid-plan-recovery';
const sha=(b:Uint8Array)=>createHash('sha256').update(b).digest('hex');
export interface HybridTransportBase { id:string; hash:string; compressed:Buffer; brotli:boolean }
export function hybridBrowserExpectedHeads(request:Request):HybridSaveHeads{
 const text=request.headers.get('x-hybrid-expected');saveAssert(text&&text.length<=8192,400,'heads','Falta la planificación esperada.');
 const expected=JSON.parse(Buffer.from(text,'base64').toString('utf8')) as HybridSaveHeads;
 return expected;
}
export async function decodeHybridBrowserSave(request:Request,metadata:HybridSaveMetadata,jobOptions?:{projectId:string;maximumBytesBilled:string},
 expected=hybridBrowserExpectedHeads(request),validate?:(session:PlanningScenarioSession)=>void,base?:HybridTransportBase){
 saveAssert(request.headers.get('content-type')===HYBRID_BROWSER_MEDIA,415,'encoding','Transporte no compatible.');
 const reader=request.body?.getReader();saveAssert(reader,400,'body','Falta el escenario aplicado.');const parts:Uint8Array[]=[];let size=0;
 try{for(;;){const p=await reader.read();if(p.done)break;size+=p.value.length;saveAssert(size<=8*1024*1024,413,'wire-size','Escenario demasiado grande.');parts.push(p.value);}}catch(e){await reader.cancel().catch(()=>{});throw e;}finally{reader.releaseLock();}
 const zipped=Buffer.concat(parts);saveAssert(sha(zipped)===request.headers.get('x-hybrid-content-sha256'),400,'digest','El envío está incompleto o modificado.');
 const start=performance.now();
 let raw:Buffer;
 try{
  if(base){
   const options={maxOutputLength:MAX_DELTA_BYTES};
   const previous=(base.brotli?brotliDecompressSync:gunzipSync)(base.compressed,options),patch=gunzipSync(zipped,options);
   try{
    if(sha(previous)!==base.hash)throw Error('Invalid transport base');
    const restored=restoreHybridArchive(previous,patch);
    raw=Buffer.from(restored.buffer,restored.byteOffset,restored.byteLength);
   }finally{releaseFinancialArchiveBytes(previous);releaseFinancialArchiveBytes(patch);}
   if(sha(raw)!==request.headers.get('x-hybrid-archive-sha256'))throw Error('Invalid archive digest');
  }else raw=gunzipSync(zipped,{maxOutputLength:HYBRID_PLAN_LIMITS.archiveBytes});
 }
 catch(error){const code=(error as {code?:string})?.code;throw new HybridSaveError(code==='ERR_BUFFER_TOO_LARGE'?413:400,'invalid-packet','Archivo comprimido inválido o fuera de los límites.');}
 const transport={uploadBytes:size,decodeMs:Math.round(performance.now()-start)};
 try{
  // Build the storage archive once, directly from the verified bytes.
  const result=prepareHybridPlanFromGzip(raw,jobOptions||base?undefined:zipped,metadata,
   jobOptions?plan=>prepareHybridSaveTransaction(plan,expected,jobOptions):undefined,validate);
  return {transport,envelope:{version:1 as const,plan:result.plan,expected},checkpoint:result.checkpoint,prepared:result.prepared};
 }
 catch(error){
  const e=error&&typeof error==='object'?error as {name?:unknown;message?:unknown}:{};
  if(e.name==='SyntaxError'||e.name==='PlanningScenarioError'||typeof e.message==='string'&&e.message.startsWith('Archivo financiero inválido:'))
   throw new HybridSaveError(400,'invalid-packet','El escenario recibido está incompleto, es incompatible o fue modificado.');
  throw error;
 }finally{releaseFinancialArchiveBytes(raw);}
}
/** Transcode only the archive compression; every scalar, original, ledger and operation is unchanged. */
export function hybridBrowserRecoveryResponse(value:RecoveredHybridPlanning,holder?:{transportBase?:HybridTransportBase}){
 const original=value.plan;const manifest=JSON.parse(original.tables.general[0].DETALLE_JSON).hybrid.manifest;
 const chunks=new Map<number,Buffer>();for(const r of original.tables.general){const c=JSON.parse(r.DETALLE_JSON).hybrid.chunk;if(c)chunks.set(c.index,Buffer.from(c.data,'base64'));}
 const old=Buffer.concat(Array.from({length:manifest.archive.chunks},(_,i)=>chunks.get(i)!));
 let gzip=old;if(manifest.archive.encoding!=='gzip-base64-graph-v1'){const raw=brotliDecompressSync(old,{maxOutputLength:HYBRID_PLAN_LIMITS.archiveBytes});try{gzip=gzipSync(raw,{level:6});}finally{releaseFinancialArchiveBytes(raw);}}
 const descriptor={...manifest.archive,encoding:'gzip-base64-graph-v1',compressedBytes:gzip.length,compressedSha256:sha(gzip),chunks:Math.ceil(gzip.length/1048576)};
 const tables={general:[],gender:[],type:[]} as typeof original.tables;
 for(const level of ['general','gender','type'] as const)for(const row of original.tables[level]){
  const d=JSON.parse(row.DETALLE_JSON);d.hybrid.manifest={...manifest,archive:descriptor};delete d.hybrid.chunk;
  if(level==='general'&&row.MES<=descriptor.chunks)d.hybrid.chunk={index:row.MES-1,data:gzip.subarray((row.MES-1)*1048576,row.MES*1048576).toString('base64')};
  tables[level].push({...row,DETALLE_JSON:JSON.stringify(d)});
 }
 const plan={...original,tables,sizes:{...original.sizes,compressedBytes:gzip.length,jsonBytes:hybridPlanTablesBytes(tables),largestDetailBytes:Math.max(...Object.values(tables).flat().map(r=>Buffer.byteLength(r.DETALLE_JSON)))}};
 const packet={version:1,plan,expected:value.expected,recovery:{general:hybridReceiptGeneralPlan(original,{...value.archive.metadata,counts:Object.fromEntries(Object.entries(original.tables).map(([k,v])=>[k,v.length])) as HybridSaveReceipt['counts']}),metadata:value.archive.metadata,editable:value.editable,sourceState:value.sourceState,reasons:value.reasons,validity:value.validity??null,simulated:value.simulated!==false,...(value.originals?{originals:value.originals}:{})}};
 const body=gzipSync(Buffer.from(JSON.stringify(packet)));saveAssert(body.length<=8*1024*1024,413,'wire-size','Respuesta demasiado grande.');
 if(holder&&descriptor.bytes<=MAX_DELTA_BYTES)holder.transportBase={id:value.archive.metadata.id,hash:descriptor.sha256,compressed:old,brotli:manifest.archive.encoding==='brotli-base64-graph-v1'};
 return new Response(body,{headers:{'Content-Type':HYBRID_BROWSER_MEDIA,'X-Hybrid-Content-SHA256':sha(body),'Cache-Control':'private, no-store'}});
}

export function hybridReceiptGeneralPlan(plan:HybridPreparedPlan,receipt:HybridSaveReceipt){
 const row=plan.tables.general[0];return {year:row.ANIO,brand:row.MARCA,className:row.CLASE,id:receipt.id,updatedAt:receipt.updatedAt,updatedBy:receipt.updatedBy,
 months:validateAnnualPlanMonths(plan.tables.general.map(r=>({...JSON.parse(r.DETALLE_JSON),year:r.ANIO,month:r.MES,...Object.fromEntries(Object.entries(ANNUAL_PLAN_NUMBERS).map(([key,col])=>[key,r[col]]))})),row.ANIO)};
}
