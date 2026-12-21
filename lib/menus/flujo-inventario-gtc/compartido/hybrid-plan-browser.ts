import type { AnnualInventoryPlan } from '../../flujo-inventario/compartido/inventory-annual-plan';
import { encodeFinancialArchive } from './hybrid-plan-persistence-codec';
import { decodeFinancialArchiveJson, releaseFinancialArchiveBytes } from './hybrid-plan-archive-json';
import type { HybridPreparedPlan, HybridSaveMetadata } from './hybrid-plan-persistence';
import type { HybridSaveHeads } from './hybrid-plan-save-transport';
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
 try{for(;;){const p=await reader.read();if(p.done)break;bytes+=p.value.length;if(bytes>maximum)throw Error('La planificación supera el tamaño permitido.');chunks.push(p.value);}}
 catch(error){await reader.cancel().catch(()=>{});throw error;}finally{reader.releaseLock();}
 const result=new Uint8Array(bytes);let at=0;for(const chunk of chunks){result.set(chunk,at);at+=chunk.length;}return result;
}
export const browserArchiveHash=async(value:Uint8Array)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',value as Uint8Array<ArrayBuffer>)),v=>v.toString(16).padStart(2,'0')).join('');
export function browserByteStream(bytes:Uint8Array){return new ReadableStream<Uint8Array>({start(c){c.enqueue(bytes);c.close();}});}
/** Same lossless v1 graph. Stream tokens into gzip instead of retaining a second 146 MB JSON string. */
export async function encodeHybridBrowserCheckpoint(session:PlanningScenarioSession):Promise<Uint8Array>{
 if(session.draft)throw Error('Aplica o descarta los cambios pendientes antes de guardar.');
 const graph=encodeFinancialArchive(session),encoder=new TextEncoder();let size=0;
 function* tokens(){yield '{"version":1,"root":'+JSON.stringify(graph.root)+',"nodes":[';for(let i=0;i<graph.nodes.length;i++)yield (i?',':'')+JSON.stringify(graph.nodes[i]);yield '],"strings":[';for(let i=0;i<graph.strings.length;i++)yield(i?',':'')+JSON.stringify(graph.strings[i]);yield ']}';}
 const it=tokens();const stream=new ReadableStream<Uint8Array>({pull(c){let text='';while(text.length<65536){const p=it.next();if(p.done)break;text+=p.value;}if(!text){c.close();return;}const b=encoder.encode(text);size+=b.length;if(size>MAX_ARCHIVE){c.error(Error('El escenario supera el tamaño permitido.'));return;}c.enqueue(b);}});
 try{return await boundedBrowserBytes(stream.pipeThrough(gzipPair(true)),MAX_WIRE);}finally{graph.nodes.length=0;graph.strings.length=0;}
}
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
/** Worker ingress uses the same verified bounded archive, avoiding structured clones of expanded financial graphs. */
export async function decodeHybridBrowserPacket(packet:HybridBrowserRecovery,verified?:VerifiedHybridBrowserCheckpoint):Promise<{packet:HybridBrowserRecovery;checkpoint:PlanningScenarioSession}>{
 if(packet.version!==1||!packet.plan?.tables?.general?.length||!packet.recovery||typeof packet.recovery.editable!=='boolean'||!['same','changed','unverifiable','archived'].includes(packet.recovery.sourceState)||!Array.isArray(packet.recovery.reasons))throw Error('Falta el estado verificado de la planificación.');
 const manifest=JSON.parse(packet.plan.tables.general[0].DETALLE_JSON).hybrid.manifest;
 if(Object.keys(packet.plan.tables).sort().join()!=='gender,general,type'||manifest.save.id!==packet.recovery.metadata.id||manifest.save.identity.model!=='hybrid'||manifest.save.identity.permissionScope!==packet.recovery.metadata.identity.permissionScope)throw Error('Los niveles o permisos del guardado no coinciden.');
 const groups=new Map<string,Set<number>>();
 for(const level of ['general','gender','type'] as const){
  const records=packet.plan.tables[level],head=packet.expected[level];
  if(!Array.isArray(records)||!records.length||!head||head.id!==manifest.save.id||head.count!==records.length||head.updatedAt!==manifest.save.updatedAt||!/^[a-f0-9]{64}$/.test(head.contentHash))throw Error('El guardado está incompleto.');
  for(const row of records){
   if(row.ID_GUARDADO!==manifest.save.id||row.ACTUALIZADO_EN!==manifest.save.updatedAt||row.ACTUALIZADO_POR!==manifest.save.updatedBy||row.MARCA!==manifest.context.brand||row.CLASE!==manifest.context.className||row.ANIO!==manifest.context.year||!Number.isInteger(row.MES)||row.MES<1||row.MES>12||JSON.stringify(JSON.parse(row.DETALLE_JSON).hybrid.manifest)!==JSON.stringify(manifest))throw Error('Se detectaron registros mezclados o incompatibles.');
   const key=JSON.stringify([level,row.GENERO??null,row.TIPO??null]),months=groups.get(key)??new Set<number>();if(months.has(row.MES))throw Error('Mes duplicado.');months.add(row.MES);groups.set(key,months);
  }
 }
 if(groups.size!==manifest.scopes.length||manifest.scopes.some((scope:{kind:string;gender?:string;type?:string})=>groups.get(JSON.stringify([scope.kind,scope.gender??null,scope.type??null]))?.size!==12))throw Error('Faltan hojas o meses del escenario guardado.');
 if(manifest.archive.encoding!=='gzip-base64-graph-v1'||manifest.archive.bytes>MAX_ARCHIVE||manifest.archive.compressedBytes>MAX_WIRE)throw Error('Archivo de planificación incompatible.');
 const chunks=new Map<number,Uint8Array>();
 for(const r of packet.plan.tables.general){const d=JSON.parse(r.DETALLE_JSON);if(d.hybrid.chunk){const c=d.hybrid.chunk;if(chunks.has(c.index))throw Error('Fragmentos duplicados.');chunks.set(c.index,Uint8Array.from(atob(c.data),v=>v.charCodeAt(0)));}}
 const compressed=new Uint8Array(manifest.archive.compressedBytes);let at=0;
 for(let i=0;i<manifest.archive.chunks;i++){const b=chunks.get(i);if(!b)throw Error('Archivo incompleto.');compressed.set(b,at);at+=b.length;}
 if(at!==compressed.length||await browserArchiveHash(compressed)!==manifest.archive.compressedSha256)throw Error('Archivo modificado.');
 if(verified&&verified.sha256===manifest.archive.sha256&&verified.compressedSha256===manifest.archive.compressedSha256){releaseFinancialArchiveBytes(compressed);chunks.clear();return {packet,checkpoint:verified.checkpoint};}
 const bytes=await boundedBrowserBytes(browserByteStream(compressed).pipeThrough(gzipPair(false)),MAX_ARCHIVE);
 if(bytes.length!==manifest.archive.bytes||await browserArchiveHash(bytes)!==manifest.archive.sha256)throw Error('Contenido financiero modificado.');
 try{return {packet,checkpoint:decodeFinancialArchiveJson(bytes) as PlanningScenarioSession};}finally{releaseFinancialArchiveBytes(bytes);releaseFinancialArchiveBytes(compressed);chunks.clear();}
}
