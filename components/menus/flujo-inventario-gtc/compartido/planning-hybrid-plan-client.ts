import { hybridBoundOriginal, hybridComparableOriginalContent } from './planning-hybrid-saved-identity';
import type { HybridOriginalRegistration } from './planning-hybrid-saved-identity';
import { scenarioCanonical } from './planning-scenario-model';
import { validateHybridRoyalty } from './hybrid-royalty-snapshot';
import { captureHybridRoyalty } from './hybrid-royalty-snapshot';
import { HYBRID_BROWSER_MEDIA,HYBRID_BROWSER_PROTOCOL,decodeHybridBrowserRecovery,confirmedHybridPacket,fullHybridUpload } from '../../../../lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-browser';
import type { HybridSaveDelta } from '../../../../lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-delta';
import type { HybridSaveReceipt } from '../../../../lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-save-coordinator';
import { confirmedAnnualPlan } from '../../../../lib/menus/flujo-inventario/compartido/annual-plan-confirmation';
import type { VerifiedHybridBrowserCheckpoint } from '../../../../lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-browser';
import type { AnnualPlanFilters } from '../../../../lib/menus/flujo-inventario/compartido/inventory-annual-plan';
import type { AnnualInventoryPlan } from '../../../../lib/menus/flujo-inventario/compartido/inventory-annual-plan';
import type { HybridSaveHeads } from '../../../../lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-save-transport';
import type { HybridSaveMetadata } from '../../../../lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-persistence';
import type { PlanningRuntimeRegistry,PlanningRuntimeEntry } from './planning-scenario-runtime';
type Applied = PlanningRuntimeEntry['session']['applied'];
export type HybridAppliedMarker = Pick<Applied,'version'|'publicationId'|'publicationDomain'>;
export const hybridAppliedMarker=(applied:Applied):HybridAppliedMarker=>({version:applied.version,publicationId:applied.publicationId,publicationDomain:applied.publicationDomain});
export const hybridAppliedSaved=(applied:Applied, saved:HybridAppliedMarker|null)=>!!saved&&saved.version===applied.version&&saved.publicationId===applied.publicationId&&saved.publicationDomain===applied.publicationDomain;
export function hybridCanApplyAndSave(entry:PlanningRuntimeEntry) {
 const saved=entry.saved;
 return !!(saved?.authorized&&saved.editable&&saved.ready&&!entry.sourceConflict&&saved.packet.recovery.originals?.canReplace);
}
export interface HybridPlanUiState {operation:'save'|'recover'|null;busy:boolean;refreshing?:boolean;error:string|null;notice?:string|null;lastSaved?:Pick<HybridSaveMetadata,'id'|'updatedAt'|'updatedBy'>;confirmation:AnnualInventoryPlan|null;plan:AnnualInventoryPlan|null;knownMissing:boolean;simulated:boolean;replacement:HybridSaveMetadata|null;savedApplied:HybridAppliedMarker|null;originals?:{sessionKey:string;descriptor?:HybridOriginalRegistration;busy:boolean;error:string|null;task?:Promise<void>}}
const empty:HybridPlanUiState=Object.freeze({operation:null,busy:false,error:null,confirmation:null,plan:null,knownMissing:false,simulated:false,replacement:null,savedApplied:null});
/** Status only: the existing editor remains the authority for draft and applied financial state. */
export function hybridPlanActivity(state:HybridPlanUiState,applied:Applied|undefined,hasPending:boolean):string {
 if(state.busy)return state.operation==='recover'?'Recuperando planificación…':'Guardando planificación…';
 if(state.error)return state.operation==='recover'?'Error de recuperaci\u00f3n. Se conserva el escenario anterior.':'Error de guardado. Se conserva el escenario aplicado.';
 if(hasPending)return 'Cambios pendientes de aplicar.';
 if(state.replacement)return 'Reemplazo pendiente de confirmaci\u00f3n.';
 if(applied&&!hybridAppliedSaved(applied,state.savedApplied))return 'Cambios aplicados sin guardar.';
 if(state.confirmation||state.lastSaved&&state.operation==='save')return state.refreshing?'Guardado exitoso. Actualizando vista…':'Guardado exitoso.';
 return state.plan?'Planificaci\u00f3n guardada; sin cambios por guardar.':'Planificaci\u00f3n vigente a\u00fan no consultada.';
}
const headers={'X-Hybrid-Transport':HYBRID_BROWSER_PROTOCOL};
interface Submission {delta?:HybridSaveDelta;id:string;entry:PlanningRuntimeEntry;applied:HybridAppliedMarker;bytes:Uint8Array;digest:string;expected:HybridSaveHeads;context:string;progressPlan?:AnnualInventoryPlan;tracking?:Promise<void>;view?:string;originals?:HybridOriginalRegistration}
/** One controller per Hybrid registry: retries and notifications survive level/model navigation. */
export function createHybridPlanClient(registry:PlanningRuntimeRegistry,fetcher:typeof fetch=(...args)=>fetch(...args),pause=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms))){
 let disposed=false;
 let selectedContext:string|null=null,selectionEpoch=0;
 const verified=new Map<string,VerifiedHybridBrowserCheckpoint>();
 const states=new Map<string,HybridPlanUiState>(),listeners=new Set<()=>void>(),pending=new Map<string,Submission>(),confirmations=new Map<string,{entry:PlanningRuntimeEntry;applied:Applied;expected:HybridSaveHeads;upload?:ReturnType<typeof prepareUpload>}>();
 const state=(key:string)=>states.get(key)??empty;
 const update=(key:string,patch:Partial<HybridPlanUiState>)=>{states.set(key,{...state(key),...patch});listeners.forEach(fn=>fn());};
 const context=(e:PlanningRuntimeEntry)=>registry.contextKey(e.session.original.identity);
 // Worker copies change object identity, never the existing financial session key.
 const originalState=(e:PlanningRuntimeEntry):NonNullable<HybridPlanUiState['originals']>=>{const held=state(context(e)).originals;return held?.sessionKey===e.session.key?held:{sessionKey:e.session.key,busy:false,error:null};};
 const registration=(e:PlanningRuntimeEntry)=>{const r=originalState(e);if(!r.descriptor)throw Error(r.error??'Los originales confiables de esta sesion todavia no estan registrados.');return r.descriptor;};
 const savedId=(e:PlanningRuntimeEntry)=>state(context(e)).lastSaved?.id??state(context(e)).plan?.id??e.saved?.packet.recovery.metadata.id;
 const url=(e:PlanningRuntimeEntry,intent?:string)=>{const c=e.session.original.identity;return '/api/flujo-inventario-gtc/hybrid-plan?'+new URLSearchParams({year:String(c.year),brand:c.brand,className:c.className,...(intent?{intent}:{}),...(e.saved?{id:savedId(e)!}:{})});};
 const failure=async(r:Response)=>{let text='No se pudo confirmar la operacion; se conserva la planificacion.',code='';try{const b=await r.json();if(typeof b.error==='string')text=b.error;if(typeof b.code==='string')code=b.code;}catch{}throw Object.assign(Error(text),{status:r.status,code});};
 const ensure=(entry:PlanningRuntimeEntry,registered=true)=>{if(entry.binding?.identity.model!=='hybrid')throw Error('La sesion no corresponde al Modelo hibrido.');if(registered||!entry.saved)registration(entry);
  const editor=registry.existingEditor(entry);if(entry.session.draft||editor?.snapshot().pending)throw Error('Aplica o descarta los cambios pendientes antes de guardar.');};
 async function finish(job:Submission,body:HybridSaveReceipt & {plan?:AnnualInventoryPlan;originals?:HybridOriginalRegistration;simulated?:boolean}){
  if(disposed)return;
  const key=job.context,scopes=job.entry.session.original.inventory!.originals.scopes;
  if(body.id!==job.id||body.counts?.general!==12||body.counts?.gender!==scopes.filter(p=>p.scope.kind==='gender').length*12||body.counts?.type!==scopes.filter(p=>p.scope.kind==='type').length*12)throw Error('No se confirmó el guardado completo de los tres niveles.');
  const c=job.entry.session.original.identity,summary=body.plan??job.progressPlan;
  let plan:AnnualInventoryPlan|null=null;
  try{if(summary)plan=confirmedAnnualPlan({...summary,id:body.id,updatedAt:body.updatedAt??summary.updatedAt,updatedBy:body.updatedBy??summary.updatedBy},c);}catch{ /* The confirmed receipt remains valid; refresh the archived view below. */ }
  const lastSaved={id:body.id,updatedAt:body.updatedAt??plan?.updatedAt??'',updatedBy:body.updatedBy??plan?.updatedBy??''};
  if(!Number.isFinite(Date.parse(lastSaved.updatedAt))||!lastSaved.updatedBy)throw Error('No se pudo verificar el autor y la fecha del resultado.');
  pending.delete(key);update(key,{confirmation:plan,plan,lastSaved,knownMissing:false,savedApplied:job.applied,simulated:body.simulated===true,error:null,notice:null});
  const originals=body.originals??job.originals,saved=job.entry.saved;
  if(originals){await registerOriginal(job.entry,originals);if(originalState(job.entry).error)update(key,{notice:'Guardado exitoso; la referencia de edición debe renovarse al recuperar.'});}
  let installed=false;
  if(saved?.authorized&&job.view&&body.hashes&&plan&&registry.saved(key)===job.entry&&hybridAppliedSaved(job.entry.session.applied,job.applied)){
    const previous=saved.packet;
    try{
      const packet=await confirmedHybridPacket(job.view,job.digest,body,{...previous.recovery,general:plan,originals:originals??previous.recovery.originals},job.entry.session,job.delta?.archiveHash);
      if(!disposed&&saved.authorized&&saved.packet===previous&&registry.saved(key)===job.entry&&hybridAppliedSaved(job.entry.session.applied,job.applied)){
        saved.packet=packet;verified.delete(key);installed=true;
        if(registry.savedSelected?.(key))registry.selectSaved(key,true);
      }
    }catch{ /* Older or incomplete results use the verified recovery below. */ }
  }
  update(key,{busy:false});
  if(typeof window!=='undefined')window.dispatchEvent(new CustomEvent('inventory-annual-plan-saved',{detail:{brand:c.brand,className:c.className,year:c.year,id:body.id}}));
  if(installed||disposed||saved&&(!saved.authorized||registry.saved(key)!==job.entry))return;
  // Lost POST response, initial save or legacy receipt: use the existing verified recovery.
  if(typeof registry.installSaved==='function'&&hybridAppliedSaved(job.entry.session.applied,job.applied)&&!registry.pendingEditor()){
    void recoverPlan(c,job.entry,job.id,()=>hybridAppliedSaved(job.entry.session.applied,job.applied),job);
  }else if(typeof registry.installSaved==='function')update(key,{notice:'Guardado exitoso. Se conservan los cambios posteriores; recupera el guardado cuando hayas resuelto esos cambios.'});
 }
 async function track(job:Submission){
  if(job.tracking)return job.tracking;
  const task=(async()=>{let interval=1000;
   while(!disposed){
    await pause(interval);if(disposed)return;
    try{
      const response=await fetcher(url(job.entry,'status')+'&saveId='+encodeURIComponent(job.id),{headers,cache:'no-store'}),body=await response.json();
      if(disposed)return;
      if(body.failed)throw Object.assign(Error(body.error??'BigQuery terminó el trabajo con error.'),{confirmed:true,status:response.status,code:body.code});
      if(response.ok&&response.status!==202&&!body.pending){await finish(job,body);return;}
      update(job.context,{notice:body.state==='unconfirmed'?'Esperando confirmación del mismo identificador; no se reenviará la transacción.':response.status===202?null:'Seguimos verificando el mismo trabajo; no se reenviará la transacción.'});
    }catch(error){if(error&&typeof error==='object'&&'confirmed'in error)throw error;
      update(job.context,{notice:'No se pudo comprobar el estado todavía. Se conserva el aplicado y se consulta el mismo trabajo.'});}
    interval=Math.min(10000,interval*1.5);
   }
  })();job.tracking=task;try{await task;}finally{delete job.tracking;}
 }
 async function submit(job:Submission){
  const key=job.context;pending.set(key,job);update(key,{operation:'save',busy:true,error:null,notice:null,replacement:null,confirmation:null});
  try{
   const token=registration(job.entry).token;
   let response:Response;
   const address=url(job.entry);
   const send=(delta?:HybridSaveDelta)=>fetcher(address,{method:'POST',cache:'no-store',headers:{
    ...headers,'Content-Type':HYBRID_BROWSER_MEDIA,'Idempotency-Key':job.id,'X-Hybrid-Content-SHA256':job.digest,
    'X-Hybrid-Expected':btoa(JSON.stringify(job.expected)),'X-Hybrid-Original-Session':token,
    ...(delta?{'X-Hybrid-Base-SHA256':delta.baseHash,'X-Hybrid-Archive-SHA256':delta.archiveHash}:{})
   },body:job.bytes as Uint8Array<ArrayBuffer>});
   try{response=await send(job.delta);}catch{await track(job);return;}
   // Only this explicit pre-submit refusal permits sending the full archive with the same key.
   if(job.delta&&response.status===409&&(await response.clone().json()).code==='delta-base-unavailable'&&!disposed){
    const full=await fullHybridUpload(job.entry.saved!.packet.plan.tables.general,job.bytes,job.delta);
    if(disposed)return;
    delete job.delta;job.bytes=full.bytes;job.digest=full.digest;
    try{response=await send();}catch{await track(job);return;}
   }
   let body;
   try{body=await (response.ok?response:response.clone()).json();}catch{await track(job);return;}
   job.view=body.view;job.originals=body.originals;
   if(disposed)return;
   if(response.status===202||body.pending||body.code==='save-pending'||response.status>=500&&!body.failed){
     if(body.plan)job.progressPlan=body.plan;await track(job);return;
   }
   if(!response.ok)await failure(response);
   try{await finish(job,body);}catch{await track(job);}
  }catch(e){pending.delete(key);if(e&&typeof e==='object'&&'code'in e&&e.code==='session-original-unavailable')update(key,{originals:{sessionKey:job.entry.session.key,busy:false,error:e instanceof Error?e.message:'Originales de sesi\u00f3n no disponibles.'}});update(key,{error:e instanceof Error?e.message:'El guardado fue rechazado; se conserva el aplicado.'});}
  finally{update(key,{busy:false});}
 }
 async function prepareUpload(entry:PlanningRuntimeEntry,expected:HybridSaveHeads,applied:Applied){
  const base=entry.saved?.authorized&&entry.saved.packet.recovery.metadata.id===expected.general?.id?entry.saved.packet.plan.tables.general:undefined;
  return registry.editor(entry).archive(applied.version,registration(entry).royalty??entry.session.hybridRoyalty??captureHybridRoyalty(entry.session,null),base);
 }
 async function prepare(entry:PlanningRuntimeEntry,expected:HybridSaveHeads,applied:Applied,upload?:ReturnType<typeof prepareUpload>){
  ensure(entry);if(entry.session.applied!==applied)throw Error('El aplicado cambió. Confirma nuevamente el reemplazo.');
  const marker=hybridAppliedMarker(applied),archive=await (upload??prepareUpload(entry,expected,applied));
  if(archive.version!==applied.version)throw Error('El archivo no corresponde al aplicado solicitado.');
  await submit({id:crypto.randomUUID(),entry,applied:marker,expected,bytes:archive.bytes,digest:archive.digest,delta:archive.delta,context:context(entry)});
 }
 async function recoverPlan(target:AnnualPlanFilters,entry?:PlanningRuntimeEntry,id?:string,accept:()=>boolean=()=>true,completion?:Submission){
  const key=registry.contextKey(target),epoch=selectionEpoch,applied=entry?.session.applied;
  const held=registry.saved(key),heldApplied=held?.session.applied;
  if(state(key).busy&&!completion)return null;
  update(key,completion?{refreshing:true}:{operation:'recover',busy:true,error:null,replacement:null,confirmation:null});
  try{
    if(registry.pendingEditor())throw Error('Aplica o descarta los cambios pendientes antes de recuperar otra planificación.');
    const params=new URLSearchParams({brand:target.brand,className:target.className,year:String(target.year),...(id?{id,intent:'browse'}:{})});
    const r=await fetcher('/api/flujo-inventario-gtc/hybrid-plan?'+params,{headers,cache:'no-store'});
    if(!r.ok)await failure(r);
    const {packet,checkpoint}=await decodeHybridBrowserRecovery(r,verified.get(key));
    const c=checkpoint.original.identity;
    if(c.brand!==target.brand||c.className!==target.className||c.year!==target.year||id&&packet.recovery.metadata.id!==id)throw Error('La respuesta corresponde a otro contexto o guardado. Actualiza el listado.');
    const general=confirmedAnnualPlan(packet.recovery.general,target);
    const valid=()=>epoch===selectionEpoch&&(!entry||entry.session.applied===applied)&&registry.saved(key)===held&&(!held||held.session.applied===heldApplied)&&!registry.pendingEditor()&&accept()
      &&(!completion||state(key).lastSaved?.id===completion.id&&!state(key).busy&&!state(key).replacement);
    if(!valid())throw Error('La selección o los cambios actuales variaron; se conserva el escenario anterior.');
    const archive=JSON.parse(packet.plan.tables.general[0].DETALLE_JSON).hybrid.manifest.archive;
    const restored=await registry.installSaved(checkpoint,packet,valid);
    verified.set(key,{sha256:archive.sha256,compressedSha256:archive.compressedSha256,checkpoint});
    registry.selectSaved(key,true);
    update(key,{plan:general,lastSaved:{id:general.id,updatedAt:general.updatedAt,updatedBy:general.updatedBy},knownMissing:false,savedApplied:hybridAppliedMarker(restored.session.applied),simulated:packet.recovery.simulated,originals:undefined,notice:null});
    await registerOriginal(restored);
    if(completion)update(key,{operation:'save',confirmation:general,lastSaved:{id:general.id,updatedAt:general.updatedAt,updatedBy:general.updatedBy},notice:null});
    return restored;
  }catch(e){
    if(e&&typeof e==='object'&&'status'in e&&[401,403].includes(Number(e.status)))registry.denySaved(key,'No hay autorización vigente para visualizar la planificación guardada.');
    if(!completion||state(key).lastSaved?.id===completion.id&&registry.saved(key)===held)update(key,completion?{notice:'Guardado exitoso. No se pudo actualizar la vista; se conserva el aplicado. Puedes volver a recuperar el guardado.'}:{error:e instanceof Error?e.message:'No se pudo recuperar la planificación.'});return null;
  }finally{if(!completion)update(key,{busy:false});else if(state(key).lastSaved?.id===completion.id)update(key,{refreshing:false});}
 }
 async function registerOriginal(entry:PlanningRuntimeEntry,renewed?:HybridOriginalRegistration){
   if(entry.binding?.identity.model!=='hybrid'||entry.saved&&!entry.saved.editable)return;
   const original=entry.session.original,previous=originalState(entry);if(previous?.descriptor&&!renewed)return;if(previous?.task)return previous.task;
   const record:NonNullable<HybridPlanUiState['originals']>={sessionKey:entry.session.key,busy:true,error:null};update(context(entry),{originals:record});
   const task=(async()=>{try{
    const text=scenarioCanonical(hybridComparableOriginalContent(hybridBoundOriginal(original))),digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
    const fingerprint=Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('');
    let value:HybridOriginalRegistration;
    if(entry.saved){
      const archived=renewed??entry.saved.packet.recovery.originals;
      if(!archived)throw Error('Los originales archivados no quedaron registrados en el servidor. Recupera nuevamente la planificación; no se sustituirán por fuentes actuales.');
      value=archived;
    }else{
      const r=await fetcher(url(entry,'originals'),{headers:{...headers,'X-Hybrid-Original-Fingerprint':fingerprint},cache:'no-store'});if(!r.ok)await failure(r);
      value=await r.json() as HybridOriginalRegistration;
    }
    if(value.fingerprint!==fingerprint||!/^[a-f0-9-]{36}$/i.test(value.token)||!Number.isFinite(Date.parse(value.capturedAt))||!Number.isFinite(Date.parse(value.registeredAt)))throw Error('El registro de originales no conserva la huella financiera de la sesion.');
    if(value.royalty)validateHybridRoyalty(entry.session,value.royalty);record.descriptor=value;
   }catch(e){record.error=e instanceof Error?e.message:'No se pudieron registrar los originales confiables.';}finally{record.busy=false;delete record.task;listeners.forEach(fn=>fn());}})();
   record.task=task;return task;
  }
 return {state,originalState,resumeTracking(){disposed=false;},dispose(){disposed=true;},contextKey:(target:AnnualPlanFilters)=>registry.contextKey(target),
  registerOriginal,selectContext(value:string|null){if(value!==selectedContext){selectedContext=value;selectionEpoch++;}},subscribe(fn:()=>void){listeners.add(fn);return()=>{listeners.delete(fn);};},
  // Only the explicit editor action may offer a replacement. Navigation also calls editor.apply().
  async applyAndSave(entry:PlanningRuntimeEntry){
   const key=context(entry),epoch=selectionEpoch,packet=entry.saved?.packet,editor=registry.existingEditor(entry);
   const current=()=>!disposed&&epoch===selectionEpoch&&selectedContext===key&&registry.savedSelected(key)
     &&registry.saved(key)===entry&&entry.saved?.packet===packet&&hybridCanApplyAndSave(entry)
     &&!state(key).busy&&!state(key).replacement;
   if(!current()||!editor?.snapshot().canApply)return;
   const before=hybridAppliedMarker(entry.session.applied);
   if(!await editor.apply()||!current()||hybridAppliedSaved(entry.session.applied,before)||editor.snapshot().pending)return;
   await this.save(entry);
  },
  async save(entry:PlanningRuntimeEntry){const key=context(entry);if(state(key).busy||state(key).replacement)return;update(key,{operation:'save',busy:true,error:null,confirmation:null});
   try{ensure(entry,false);const retry=pending.get(key);if(retry){await track(retry);return;}
    const expected=entry.saved&&savedId(entry)===entry.saved.packet.recovery.metadata.id?entry.saved.packet.expected:null;
    if(expected&&entry.saved?.authorized&&entry.saved.ready&&originalState(entry).descriptor){
      const {recovery}=entry.saved.packet,plan=confirmedAnnualPlan(recovery.general,entry.session.original.identity);
      if(plan.id!==recovery.metadata.id)throw Error('El identificador recuperado no coincide con su confirmacion.');
      // Prepare locally during confirmation. No request or save ID exists until the user confirms.
      const applied=entry.session.applied,upload=prepareUpload(entry,expected,applied);
      void upload.catch(()=>{}); // Cancellation can drop the promise. Confirm still awaits the original rejection.
      confirmations.set(key,{entry,applied,expected,upload});
      update(key,{plan,knownMissing:false,simulated:recovery.simulated,replacement:recovery.metadata});return;
    }
    const applied=entry.session.applied,r=await fetcher(url(entry,'inspect'),{headers:{...headers,...(expected?{'X-Hybrid-Expected':btoa(JSON.stringify(expected))}:{})},cache:'no-store'});
    if(r.status===404){if(entry.saved)throw Error('La planificación recuperada ya no está vigente; se conserva el aplicado.');update(key,{knownMissing:true});await prepare(entry,{general:null,gender:null,type:null},applied);return;}
    if(!r.ok)await failure(r);const body=await r.json();if(!body.exists||!body.metadata?.id||!body.expected)throw Error('No se pudo comprobar la planificación vigente.');
    if(entry.session.applied!==applied)throw Error('El aplicado cambió durante la inspección. Confirma nuevamente el guardado.');
    if(entry.saved){if(!body.originals)throw Error('No se pudieron renovar los originales archivados; se conserva el aplicado.');await registerOriginal(entry,body.originals);registration(entry);}
    const c=entry.session.original.identity,plan=body.plan?confirmedAnnualPlan(body.plan,{brand:c.brand,className:c.className,year:c.year}):state(key).plan;
    if(body.plan&&plan?.id!==body.metadata.id)throw Error('El identificador del plan vigente no coincide con su confirmacion.');
    update(key,{plan,knownMissing:false,simulated:body.simulated===true});confirmations.set(key,{entry,applied,expected:body.expected});update(key,{replacement:body.metadata});
   }catch(e){update(key,{error:e instanceof Error?e.message:'No se pudo preparar el guardado.'});}finally{update(key,{busy:false});}
  },
  async confirm(key:string){const c=confirmations.get(key);if(!c||state(key).busy)return;confirmations.delete(key);update(key,{operation:'save',busy:true,replacement:null});
   try{await prepare(c.entry,c.expected,c.applied,c.upload);}catch(e){update(key,{error:e instanceof Error?e.message:'No se pudo guardar.'});}finally{update(key,{busy:false});}},
  cancel(key:string){confirmations.delete(key);update(key,{replacement:null});},
  recover: (entry:PlanningRuntimeEntry)=>recoverPlan(entry.session.original.identity,entry),
  recoverContext: (target:AnnualPlanFilters,id:string,accept:()=>boolean=()=>true)=>recoverPlan(target,undefined,id,accept),
  original(entry:PlanningRuntimeEntry){const key=context(entry);if(state(key).busy)return;if(registry.pendingEditor()){update(key,{error:'Aplica o descarta los cambios pendientes antes de cambiar de modalidad.'});return;}selectionEpoch++;registry.selectSaved(key,false);update(key,{error:null,confirmation:null});}
 };
}
export type HybridPlanClient=ReturnType<typeof createHybridPlanClient>;
