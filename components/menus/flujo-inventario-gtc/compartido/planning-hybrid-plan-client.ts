import { captureHybridRoyalty } from './hybrid-royalty-snapshot';
import { HYBRID_BROWSER_MEDIA,HYBRID_BROWSER_PROTOCOL,decodeHybridBrowserRecovery } from '../../../../lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-browser';
import { confirmedAnnualPlan } from '../../../../lib/menus/flujo-inventario/compartido/annual-plan-confirmation';
import { planningRuntimeEntryCurrent } from './planning-scenario-runtime';
import type { VerifiedHybridBrowserCheckpoint } from '../../../../lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-browser';
import type { AnnualInventoryPlan } from '../../../../lib/menus/flujo-inventario/compartido/inventory-annual-plan';
import type { HybridSaveHeads } from '../../../../lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-save-transport';
import type { HybridSaveMetadata } from '../../../../lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-persistence';
import type { PlanningRuntimeRegistry,PlanningRuntimeEntry } from './planning-scenario-runtime';
type Applied = PlanningRuntimeEntry['session']['applied'];
export type HybridAppliedMarker = Pick<Applied,'version'|'publicationId'|'publicationDomain'>;
export const hybridAppliedMarker=(applied:Applied):HybridAppliedMarker=>({version:applied.version,publicationId:applied.publicationId,publicationDomain:applied.publicationDomain});
export const hybridAppliedSaved=(applied:Applied, saved:HybridAppliedMarker|null)=>!!saved&&saved.version===applied.version&&saved.publicationId===applied.publicationId&&saved.publicationDomain===applied.publicationDomain;
export interface HybridPlanUiState {busy:boolean;error:string|null;confirmation:AnnualInventoryPlan|null;plan:AnnualInventoryPlan|null;knownMissing:boolean;simulated:boolean;replacement:HybridSaveMetadata|null;savedApplied:HybridAppliedMarker|null}
const empty:HybridPlanUiState=Object.freeze({busy:false,error:null,confirmation:null,plan:null,knownMissing:false,simulated:false,replacement:null,savedApplied:null});
const headers={'X-Hybrid-Transport':HYBRID_BROWSER_PROTOCOL};
interface Submission {id:string;entry:PlanningRuntimeEntry;applied:HybridAppliedMarker;bytes:Uint8Array;digest:string;expected:HybridSaveHeads;context:string}
/** One controller per Hybrid registry: retries and notifications survive level/model navigation. */
export function createHybridPlanClient(registry:PlanningRuntimeRegistry,fetcher:typeof fetch=(...args)=>fetch(...args)){
 let selectedContext:string|null=null,selectionEpoch=0;
 const verified=new Map<string,VerifiedHybridBrowserCheckpoint>();
 const states=new Map<string,HybridPlanUiState>(),listeners=new Set<()=>void>(),pending=new Map<string,Submission>(),confirmations=new Map<string,{entry:PlanningRuntimeEntry;applied:Applied;expected:HybridSaveHeads}>();
 const state=(key:string)=>states.get(key)??empty;
 const update=(key:string,patch:Partial<HybridPlanUiState>)=>{states.set(key,{...state(key),...patch});listeners.forEach(fn=>fn());};
 const context=(e:PlanningRuntimeEntry)=>registry.contextKey(e.session.original.identity);
 const url=(e:PlanningRuntimeEntry,intent?:string)=>{const c=e.session.original.identity;return '/api/flujo-inventario-gtc/hybrid-plan?'+new URLSearchParams({year:String(c.year),brand:c.brand,className:c.className,...(intent?{intent}:{})});};
 const failure=async(r:Response)=>{let text='No se pudo confirmar la operación; se conserva la planificación.';try{const b=await r.json();if(typeof b.error==='string')text=b.error;}catch{}throw Object.assign(Error(text),{status:r.status});};
 const ensure=(entry:PlanningRuntimeEntry)=>{if(entry.binding?.identity.model!=='hybrid'||!planningRuntimeEntryCurrent(entry))throw Error('No hay fuentes y permisos compatibles para guardar.');
  const editor=registry.existingEditor(entry);if(entry.session.draft||editor?.snapshot().pending)throw Error('Aplica o descarta los cambios pendientes antes de guardar.');};
 async function submit(job:Submission){
  const key=job.context;pending.set(key,job);update(key,{busy:true,error:null,replacement:null,confirmation:null});
  try{const r=await fetcher(url(job.entry),{method:'POST',cache:'no-store',headers:{...headers,'Content-Type':HYBRID_BROWSER_MEDIA,'Idempotency-Key':job.id,'X-Hybrid-Content-SHA256':job.digest,'X-Hybrid-Expected':btoa(JSON.stringify(job.expected))},body:job.bytes as Uint8Array<ArrayBuffer>});
   if(!r.ok)await failure(r);const body=await r.json(),scopes=job.entry.session.original.inventory!.originals.scopes;
   if(body.id!==job.id||body.counts?.general!==12||body.counts?.gender!==scopes.filter(p=>p.scope.kind==='gender').length*12||body.counts?.type!==scopes.filter(p=>p.scope.kind==='type').length*12)throw Error('No se confirmó el guardado completo de los tres niveles. Conserva el aplicado y reintenta con el mismo identificador.');
   const c=job.entry.session.original.identity,plan=confirmedAnnualPlan(body.plan,{brand:c.brand,className:c.className,year:c.year});
   pending.delete(key);update(key,{confirmation:plan,plan,knownMissing:false,savedApplied:job.applied,simulated:body.simulated===true});
  }catch(e){if(e&&typeof e==='object'&&'status'in e&&[400,401,403,409,413,423].includes(Number(e.status)))pending.delete(key);update(key,{error:e instanceof Error?e.message:'No se pudo confirmar el guardado.'});}
  finally{update(key,{busy:false});}
 }
 async function prepare(entry:PlanningRuntimeEntry,expected:HybridSaveHeads,applied:Applied){
  ensure(entry);if(entry.session.applied!==applied)throw Error('El aplicado cambió. Confirma nuevamente el reemplazo.');
  const marker=hybridAppliedMarker(applied),editor=registry.editor(entry),archive=await editor.archive(applied.version,entry.saved?entry.session.hybridRoyalty??captureHybridRoyalty(entry.session,null):entry.hybridRoyalty??captureHybridRoyalty(entry.session,null));
  if(archive.version!==applied.version)throw Error('El archivo no corresponde al aplicado solicitado.');
  await submit({id:crypto.randomUUID(),entry,applied:marker,expected,bytes:archive.bytes,digest:archive.digest,context:context(entry)});
 }
 return {state,selectContext(value:string|null){if(value!==selectedContext){selectedContext=value;selectionEpoch++;}},subscribe(fn:()=>void){listeners.add(fn);return()=>{listeners.delete(fn);};},
  async save(entry:PlanningRuntimeEntry){const key=context(entry);if(state(key).busy)return;update(key,{busy:true,error:null,confirmation:null});
   try{ensure(entry);const retry=pending.get(key);if(retry){await submit(retry);return;}
    const applied=entry.session.applied,r=await fetcher(url(entry,'inspect'),{headers,cache:'no-store'});
    if(r.status===404){update(key,{knownMissing:true});await prepare(entry,{general:null,gender:null,type:null},applied);return;}
    if(!r.ok)await failure(r);const body=await r.json();if(!body.exists||!body.metadata?.id||!body.expected)throw Error('No se pudo comprobar la planificación vigente.');
    update(key,{knownMissing:false,simulated:body.simulated===true});confirmations.set(key,{entry,applied,expected:body.expected});update(key,{replacement:body.metadata});
   }catch(e){update(key,{error:e instanceof Error?e.message:'No se pudo preparar el guardado.'});}finally{update(key,{busy:false});}
  },
  async confirm(key:string){const c=confirmations.get(key);if(!c||state(key).busy)return;confirmations.delete(key);update(key,{busy:true,replacement:null});
   try{await prepare(c.entry,c.expected,c.applied);}catch(e){update(key,{error:e instanceof Error?e.message:'No se pudo guardar.'});}finally{update(key,{busy:false});}},
  cancel(key:string){confirmations.delete(key);update(key,{replacement:null});},
  async recover(entry:PlanningRuntimeEntry){const key=context(entry),epoch=selectionEpoch,applied=entry.session.applied;if(state(key).busy)return;update(key,{busy:true,error:null,replacement:null,confirmation:null});
   try{if(registry.pendingEditor())throw Error('Aplica o descarta los cambios pendientes antes de recuperar otra planificación.');
    const r=await fetcher(url(entry),{headers,cache:'no-store'});if(!r.ok)await failure(r);const {packet,checkpoint}=await decodeHybridBrowserRecovery(r,verified.get(key));
    if(checkpoint.original.identity.brand!==entry.session.original.identity.brand||checkpoint.original.identity.className!==entry.session.original.identity.className||checkpoint.original.identity.year!==entry.session.original.identity.year)throw Error('La respuesta corresponde a otro contexto.');
    const general=confirmedAnnualPlan(packet.recovery.general,{brand:entry.session.original.identity.brand,className:entry.session.original.identity.className,year:entry.session.original.identity.year});
    if(epoch!==selectionEpoch)return;
    const archive=JSON.parse(packet.plan.tables.general[0].DETALLE_JSON).hybrid.manifest.archive;
    const restored=await registry.installSaved(checkpoint,packet,()=>epoch===selectionEpoch&&entry.session.applied===applied&&!registry.pendingEditor());verified.set(key,{sha256:archive.sha256,compressedSha256:archive.compressedSha256,checkpoint});registry.selectSaved(key,true);update(key,{plan:general,knownMissing:false,savedApplied:hybridAppliedMarker(restored.session.applied),simulated:packet.recovery.simulated});
   }catch(e){if(e&&typeof e==='object'&&'status'in e&&[401,403].includes(Number(e.status)))registry.denySaved(key,'No hay autorización vigente para visualizar la planificación guardada.');update(key,{error:e instanceof Error?e.message:'No se pudo recuperar la planificación.'});}finally{update(key,{busy:false});}
  },
  original(entry:PlanningRuntimeEntry){const key=context(entry);if(state(key).busy)return;if(registry.pendingEditor()){update(key,{error:'Aplica o descarta los cambios pendientes antes de cambiar de modalidad.'});return;}registry.selectSaved(key,false);update(key,{error:null,confirmation:null});}
 };
}
export type HybridPlanClient=ReturnType<typeof createHybridPlanClient>;
