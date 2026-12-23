import { diffHybridArchive, MAX_DELTA_BYTES } from './hybrid-plan-delta';
import type { HybridSaveDelta } from './hybrid-plan-delta';
import type { AnnualInventoryPlan } from '../../flujo-inventario/compartido/inventory-annual-plan';
import { encodeFinancialArchive } from './hybrid-plan-persistence-codec';
import { decodeFinancialArchiveJson, releaseFinancialArchiveBytes } from './hybrid-plan-archive-json';
import type { HybridPreparedPlan, HybridSaveMetadata } from './hybrid-plan-persistence';
import type { HybridSaveHeads } from './hybrid-plan-save-transport';
import type { HybridSaveReceipt } from './hybrid-plan-save-coordinator';
import type { PlanningScenarioSession } from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-scenario-session-model';
import type { PlanningRuntimeValidity } from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-scenario-runtime-identity';
import type { HybridOriginalRegistration } from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-hybrid-saved-identity';
export const HYBRID_BROWSER_MEDIA='application/vnd.forus.hybrid-plan+gzip';
export const HYBRID_BROWSER_PROTOCOL='checkpoint-gzip-v1';
export interface HybridRecoveryVerdict {general:AnnualInventoryPlan;metadata:HybridSaveMetadata;editable:boolean;sourceState:'same'|'changed'|'unverifiable'|'archived';reasons:readonly string[];validity:PlanningRuntimeValidity|null;simulated:boolean;originals?:HybridOriginalRegistration}
export interface HybridBrowserRecovery {version:1;plan:HybridPreparedPlan;expected:HybridSaveHeads;recovery:HybridRecoveryVerdict}
const gzipPair=(compress:boolean)=>(compress?new CompressionStream('gzip'):new DecompressionStream('gzip')) as unknown as ReadableWritablePair<Uint8Array,Uint8Array>;
const MAX_WIRE=8*1024*1024,MAX_ARCHIVE=192*1024*1024,MAX_PACKET=25*1024*1024;
export async function boundedBrowserBytes(stream:ReadableStream<Uint8Array>,maximum:number):Promise<Uint8Array>{
 const reader=stream.getReader(),chunks:Uint8Array[]=[];let bytes=0;
 try{for(;;){const p=await reader.read();if(p.done)break;bytes+=p.value.length;if(bytes>maximum)throw new RangeError('La planificación supera el tamaño permitido.');chunks.push(p.value);}}
 catch(error){await reader.cancel().catch(()=>{});throw error;}finally{reader.releaseLock();}
 const result=new Uint8Array(bytes);let at=0;for(const chunk of chunks){result.set(chunk,at);at+=chunk.length;}return result;
}
export const browserArchiveHash=async(value:Uint8Array)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',value as Uint8Array<ArrayBuffer>)),v=>v.toString(16).padStart(2,'0')).join('');
export function browserByteStream(bytes:Uint8Array){return new ReadableStream<Uint8Array>({start(c){c.enqueue(bytes);c.close();}});}
/** Same lossless v1 graph. Stream tokens into gzip instead of retaining a second 146 MB JSON string. */
async function checkpointBytes(session:PlanningScenarioSession,raw=false):Promise<Uint8Array>{
 if(session.draft)throw Error('Aplica o descarta los cambios pendientes antes de guardar.');
 const graph=encodeFinancialArchive(session),encoder=new TextEncoder();let size=0;
 function* tokens(){yield '{"version":1,"root":'+JSON.stringify(graph.root)+',"nodes":[';for(let i=0;i<graph.nodes.length;i++)yield (i?',':'')+JSON.stringify(graph.nodes[i]);yield '],"strings":[';for(let i=0;i<graph.strings.length;i++)yield(i?',':'')+JSON.stringify(graph.strings[i]);yield ']}';}
 const it=tokens();const stream=new ReadableStream<Uint8Array>({pull(c){let text='';while(text.length<65536){const p=it.next();if(p.done)break;text+=p.value;}if(!text){c.close();return;}const b=encoder.encode(text);size+=b.length;if(size>MAX_ARCHIVE){c.error(Error('El escenario supera el tamaño permitido.'));return;}c.enqueue(b);}});
 try{return await (raw?boundedBrowserBytes(stream,MAX_DELTA_BYTES):boundedBrowserBytes(stream.pipeThrough(gzipPair(true)),MAX_WIRE));}finally{graph.nodes.length=0;graph.strings.length=0;}
}
export const encodeHybridBrowserCheckpoint=(session:PlanningScenarioSession)=>checkpointBytes(session);
export interface VerifiedHybridBrowserCheckpoint {sha256:string;compressedSha256:string;checkpoint:PlanningScenarioSession}
export async function decodeHybridBrowserRecovery(response:Response,verified?:VerifiedHybridBrowserCheckpoint):Promise<{packet:HybridBrowserRecovery;checkpoint:PlanningScenarioSession}>{
 if(response.headers.get('content-type')!==HYBRID_BROWSER_MEDIA||!response.body)throw Error('Respuesta de planificación incompatible.');
 const wire=await boundedBrowserBytes(response.body,MAX_WIRE);
 if(await browserArchiveHash(wire)!==response.headers.get('x-hybrid-content-sha256'))throw Error('La respuesta de planificación está incompleta o modificada.');
 const raw=await boundedBrowserBytes(browserByteStream(wire).pipeThrough(gzipPair(false)),MAX_PACKET);
 const packet=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw)) as HybridBrowserRecovery;
 releaseFinancialArchiveBytes(raw);releaseFinancialArchiveBytes(wire);
 return decodeHybridBrowserPacket(packet,verified);
}
/** Reuse the applied editor only when the receipt and submitted archive describe the same save. */
export async function confirmedHybridPacket(view:string,digest:string,receipt:HybridSaveReceipt,recovery:HybridRecoveryVerdict,checkpoint:PlanningScenarioSession,localGzip:Uint8Array,archiveHash?:string){
 if(view.length>MAX_WIRE||!receipt.hashes)throw Error('Falta el comprobante de los tres niveles.');
 const encoded=atob(view),wire=new Uint8Array(encoded.length);
 for(let i=0;i<encoded.length;i++)wire[i]=encoded.charCodeAt(i);
 const raw=await boundedBrowserBytes(browserByteStream(wire).pipeThrough(gzipPair(false)),MAX_PACKET);
 const plan=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw)) as HybridPreparedPlan;
 releaseFinancialArchiveBytes(raw);
 const expected={} as HybridSaveHeads;
 for(const level of ['general','gender','type'] as const)expected[level]={id:receipt.id,updatedAt:receipt.updatedAt,count:receipt.counts[level],contentHash:receipt.hashes[level]};
 const {archive,save,context,appliedVersion}=JSON.parse(plan.tables.general[0].DETALLE_JSON).hybrid.manifest,c=checkpoint.original.identity;
 if(save.id!==receipt.id||save.updatedAt!==receipt.updatedAt||save.updatedBy!==receipt.updatedBy||context.year!==c.year||context.brand!==c.brand||context.className!==c.className
   ||save.identity.permissionScope!==recovery.metadata.identity.permissionScope||appliedVersion!==checkpoint.applied.version||(archiveHash&&archive.sha256!==archiveHash))throw Error('El comprobante no corresponde al aplicado.');
 // The browser and Node may produce different gzip bytes for the same graph.
 // Bind the local copy to the confirmed raw digest before making it the next base.
 if(localGzip.length>MAX_WIRE)throw Error('El archivo supera el límite de transferencia.');
 const packet:HybridBrowserRecovery={version:1,plan,expected,recovery:{...recovery,metadata:save}};
 return (await decodeHybridBrowserPacket(packet,{sha256:archive.sha256,compressedSha256:archiveHash?'':digest,checkpoint},localGzip)).packet;
}
export type HybridBaseRows = HybridPreparedPlan['tables']['general'];
async function browserArchiveBytes(rows:HybridBaseRows,archive:{compressedBytes:number;chunks:number;compressedSha256:string}){
 const chunks=new Map<number,string>();
 for(const r of rows){const c=JSON.parse(r.DETALLE_JSON).hybrid.chunk;if(c){
  if(chunks.has(c.index))throw Error('Fragmentos duplicados.');chunks.set(c.index,c.data);
 }}
 const compressed=new Uint8Array(archive.compressedBytes);let at=0;
 for(let i=0;i<archive.chunks;i++){
  const data=chunks.get(i);if(!data)throw Error('Archivo incompleto.');
  const part=atob(data);
  for(let j=0;j<part.length;j++)compressed[at++]=part.charCodeAt(j);
 }
 if(at!==compressed.length||await browserArchiveHash(compressed)!==archive.compressedSha256)throw Error('Archivo modificado.');
 return compressed;
}

const inflateDelta=(b:Uint8Array)=>boundedBrowserBytes(browserByteStream(b).pipeThrough(gzipPair(false)),MAX_DELTA_BYTES);
const gzipUpload=(raw:Uint8Array)=>boundedBrowserBytes(browserByteStream(raw).pipeThrough(gzipPair(true)),MAX_WIRE);
async function transportBase(rows:HybridBaseRows){
 const {archive}=JSON.parse(rows[0].DETALLE_JSON).hybrid.manifest;
 if(archive.encoding!=='gzip-base64-graph-v1'||archive.bytes>MAX_DELTA_BYTES||archive.compressedBytes>MAX_WIRE)throw Error('Base no compatible.');
 const raw=await inflateDelta(await browserArchiveBytes(rows,archive));
 if(raw.length!==archive.bytes||await browserArchiveHash(raw)!==archive.sha256)throw Error('Archivo base modificado.');
 return {raw,hash:archive.sha256 as string,size:archive.compressedBytes as number};
}

/** Compress only the changes when the recovered checkpoint is available in the worker. */
export async function encodeHybridBrowserUpload(session:PlanningScenarioSession,rows?:HybridBaseRows):Promise<{bytes:Uint8Array;digest:string;delta?:HybridSaveDelta}>{
 const base=rows?.length?await transportBase(rows).catch(()=>null):null;
 if(base){
  // Fall back to the original streaming encoder for archives beyond the smaller delta limit.
  const raw=await checkpointBytes(session,true).catch(error=>{
   if(error instanceof RangeError)return null;
   throw error;
  });
  if(raw){
   const patch=diffHybridArchive(base.raw,raw);
   releaseFinancialArchiveBytes(base.raw);
   const [bytes,localGzip]=await Promise.all([patch&&gzipUpload(patch).catch(()=>null),gzipUpload(raw)]);
   try{
    if(bytes&&bytes.length<localGzip.length)return {bytes,digest:await browserArchiveHash(bytes),
     delta:{baseHash:base.hash,archiveHash:await browserArchiveHash(raw),localGzip}};
    return {bytes:localGzip,digest:await browserArchiveHash(localGzip)};
   }finally{releaseFinancialArchiveBytes(raw);}
  }
  releaseFinancialArchiveBytes(base.raw);
 }
 const bytes=await encodeHybridBrowserCheckpoint(session);
 return {bytes,digest:await browserArchiveHash(bytes)};
}

/** Worker ingress uses the same verified bounded archive, avoiding structured clones of expanded financial graphs. */
export async function decodeHybridBrowserPacket(packet:HybridBrowserRecovery,verified?:VerifiedHybridBrowserCheckpoint,localGzip?:Uint8Array):Promise<{packet:HybridBrowserRecovery;checkpoint:PlanningScenarioSession}>{
 if(packet.version!==1||!packet.plan?.tables?.general?.length||!packet.recovery||typeof packet.recovery.editable!=='boolean'||!['same','changed','unverifiable','archived'].includes(packet.recovery.sourceState)||!Array.isArray(packet.recovery.reasons))throw Error('Falta el estado verificado de la planificación.');
 const manifest=JSON.parse(packet.plan.tables.general[0].DETALLE_JSON).hybrid.manifest;
 if(Object.keys(packet.plan.tables).sort().join()!=='gender,general,type'||manifest.save.id!==packet.recovery.metadata.id||manifest.save.identity.model!=='hybrid'||manifest.save.identity.permissionScope!==packet.recovery.metadata.identity.permissionScope)throw Error('Los niveles o permisos del guardado no coinciden.');
 const chunkBytes=1024*1024;
 const local=localGzip&&{...manifest.archive,encoding:'gzip-base64-graph-v1',compressedBytes:localGzip.length,
  compressedSha256:await browserArchiveHash(localGzip),chunks:Math.ceil(localGzip.length/chunkBytes)};
 if(local&&verified?.compressedSha256&&local.compressedSha256!==verified.compressedSha256)throw Error('El archivo enviado cambió.');
 const groups=new Map<string,Set<number>>();
 for(const level of ['general','gender','type'] as const){
  const records=packet.plan.tables[level],head=packet.expected[level];
  if(!Array.isArray(records)||!records.length||!head||head.id!==manifest.save.id||head.count!==records.length||head.updatedAt!==manifest.save.updatedAt||!/^[a-f0-9]{64}$/.test(head.contentHash))throw Error('El guardado está incompleto.');
  for(const row of records){
   const detail=JSON.parse(row.DETALLE_JSON);
   if(row.ID_GUARDADO!==manifest.save.id||row.ACTUALIZADO_EN!==manifest.save.updatedAt||row.ACTUALIZADO_POR!==manifest.save.updatedBy||row.MARCA!==manifest.context.brand||row.CLASE!==manifest.context.className||row.ANIO!==manifest.context.year||!Number.isInteger(row.MES)||row.MES<1||row.MES>12||JSON.stringify(detail.hybrid.manifest)!==JSON.stringify(manifest))throw Error('Se detectaron registros mezclados o incompatibles.');
   if(local&&localGzip){
    const h=detail.hybrid;h.manifest.archive=local;delete h.chunk;
    if(level==='general'&&row.MES<=local.chunks){
     const index=row.MES-1,part=localGzip.subarray(index*chunkBytes,(index+1)*chunkBytes);
     let data='';for(let i=0;i<part.length;i+=24576)data+=btoa(String.fromCharCode(...part.subarray(i,i+24576)));
     h.chunk={index,data};
    }
    row.DETALLE_JSON=JSON.stringify(detail);
   }
   const key=JSON.stringify([level,row.GENERO??null,row.TIPO??null]),months=groups.get(key)??new Set<number>();if(months.has(row.MES))throw Error('Mes duplicado.');months.add(row.MES);groups.set(key,months);
  }
 }
 if(groups.size!==manifest.scopes.length||manifest.scopes.some((scope:{kind:string;gender?:string;type?:string})=>groups.get(JSON.stringify([scope.kind,scope.gender??null,scope.type??null]))?.size!==12))throw Error('Faltan hojas o meses del escenario guardado.');
 if(local){
  manifest.archive=local;
  const sizes=packet.plan.sizes,utf8=new TextEncoder();
  sizes.compressedBytes=local.compressedBytes;
  sizes.largestDetailBytes=Math.max(...Object.values(packet.plan.tables).flat().map(r=>utf8.encode(r.DETALLE_JSON).length));
  sizes.jsonBytes=utf8.encode(JSON.stringify(packet.plan.tables)).length;
  if(sizes.jsonBytes>24*1024*1024||sizes.largestDetailBytes>2*1024*1024)throw Error('La planificación supera el tamaño permitido.');
 }
 if(manifest.archive.encoding!=='gzip-base64-graph-v1'||manifest.archive.bytes>MAX_ARCHIVE||manifest.archive.compressedBytes>MAX_WIRE)throw Error('Archivo de planificación incompatible.');
 const compressed=localGzip??await browserArchiveBytes(packet.plan.tables.general,manifest.archive);
 if(verified&&verified.sha256===manifest.archive.sha256&&verified.compressedSha256===manifest.archive.compressedSha256){releaseFinancialArchiveBytes(compressed);return {packet,checkpoint:verified.checkpoint};}
 const bytes=await boundedBrowserBytes(browserByteStream(compressed).pipeThrough(gzipPair(false)),MAX_ARCHIVE);
 if(bytes.length!==manifest.archive.bytes||await browserArchiveHash(bytes)!==manifest.archive.sha256)throw Error('Contenido financiero modificado.');
 // Both storage and browser encodings must describe the same verified financial graph.
 try{return {packet,checkpoint:verified&&verified.sha256===manifest.archive.sha256?verified.checkpoint:decodeFinancialArchiveJson(bytes) as PlanningScenarioSession};}finally{releaseFinancialArchiveBytes(bytes);releaseFinancialArchiveBytes(compressed);}
}
