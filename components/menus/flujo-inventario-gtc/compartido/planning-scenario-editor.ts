import type { HybridBaseRows } from '../../../../lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-browser';
import type { HybridSaveDelta } from '../../../../lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-delta';
import type { HybridRoyaltySnapshot } from './hybrid-royalty-snapshot';
import { unpackPlanningEditorReply } from './planning-scenario-editor-wire';
import type { PlanningEditorWire } from './planning-scenario-editor-wire';
import { parsePlanningScenarioInput } from './planning-scenario-edit';
import { freezeScenario } from './planning-scenario-model';
import { planningEditorText } from './planning-scenario-editor-input';
import type { PlanningRuntimeEntry } from './planning-scenario-runtime';
import type { PlanningEditorCell, PlanningEditorMessage, PlanningEditorReply } from './planning-scenario-editor-engine';
import type { ScenarioPlanningPolicies } from './planning-scenario-policies';

interface EditorArchive { bytes:Uint8Array; digest:string; version:number; delta?:HybridSaveDelta }
export interface PlanningEditorWorker {
  postMessage:(message:unknown)=>void;
  onmessage:((event:MessageEvent<{id:number;result?:PlanningEditorReply;packed?:PlanningEditorWire;error?:string;binding?:string;ready?:boolean;archive?:Uint8Array;delta?:HybridSaveDelta;digest?:string;appliedVersion?:number}>)=>void)|null;
  onerror:((event:ErrorEvent)=>void)|null;
  terminate:()=>void;
}
/** Transport and text buffer only; financial state stays in the existing session inside the worker. */
export function createPlanningRuntimeEditor(entry:PlanningRuntimeEntry,policies:ScenarioPlanningPolicies,notify:()=>void,
  makeWorker:()=>PlanningEditorWorker=()=>new Worker(new URL('./planning-scenario-editor.worker.ts',import.meta.url),{type:'module'}),isCurrent:()=>boolean=()=>true,retainReply:()=>boolean=()=>false) {
  const binding=entry.binding?JSON.stringify(entry.binding):undefined;
  const worker=makeWorker();let sequence=0,latest=0,timer:ReturnType<typeof setTimeout>|null=null;
  let buffer:{cell:PlanningEditorCell;text:string;initial:string}|null=null;
  let candidate=entry.session.applied.financial?.scenario??entry.session.applied.commercial;
  let accounting=entry.session.applied.financial?.accounting??[];
  let busy=false,canApply=false,error:string|null=null,phase='Sin cambios pendientes',disposed=false,quarantined=false;
  const sourceError='Los originales vencieron o cambiaron. Se conservan el aplicado y el borrador; actualiza las fuentes compatibles antes de continuar.';
  const waiting=new Map<number,(ok:boolean)=>void>();
  const metrics:Array<{kind:string;workerMs:number;elapsedMs:number;accepted:boolean}>=[];
  const sent=new Map<number,{start:number;kind:string}>();
  let heldReply:Parameters<NonNullable<PlanningEditorWorker['onmessage']>>[0]|null=null;
  const cancelTimer=()=>{if(timer)clearTimeout(timer);timer=null;};
  const pending=()=>busy||!!entry.session.draft?.operations.length||!!entry.session.draft?.edit||!!buffer&&buffer.text!==buffer.initial;
  let readyResolve:()=>void=()=>{},readyReject:(e:Error)=>void=()=>{};
  const ready=entry.saved?new Promise<void>((resolve,reject)=>{readyResolve=resolve;readyReject=reject;}):Promise.resolve();
  const exports=new Map<number,{resolve:(value:EditorArchive)=>void;reject:(e:Error)=>void}>();
  worker.postMessage({id:0,binding,now:Date.now(),init:entry.saved?{savedPacket:entry.saved.packet,policies}:{original:entry.session.original,sources:entry.session.sources,policies}});
  worker.onmessage=e=>{
    const {id}=e.data;
    if(id===0&&entry.saved){if(e.data.binding!==binding||e.data.error){readyReject(Error(e.data.error??'Recuperación de otro contexto.'));return;}if(e.data.ready)readyResolve();return;}
    const exporting=exports.get(id);if(exporting){exports.delete(id);if(e.data.binding!==binding||e.data.error||!e.data.archive||!e.data.digest||e.data.appliedVersion===undefined)exporting.reject(Error(e.data.error??'No se pudo preparar el aplicado.'));else exporting.resolve({bytes:e.data.archive,digest:e.data.digest,delta:e.data.delta,version:e.data.appliedVersion});return;}
    let result=e.data.result;const current=id===latest&&!disposed,accepted=current&&isCurrent()&&e.data.binding===binding,request=sent.get(id);
    let transportError:string|null=null;
    if(accepted&&e.data.packed)try{result=unpackPlanningEditorReply(e.data.packed,entry.session.original);}
      catch(cause){transportError=cause instanceof Error?cause.message:'Respuesta financiera incompatible.';}
    if(request)metrics.push({kind:request.kind,workerMs:result?.evaluationMs??0,elapsedMs:performance.now()-request.start,accepted});
    sent.delete(id);
    if(current&&!accepted&&e.data.binding===binding&&retainReply()){
      // A transient lease failure cannot publish a Worker result or replace either checkpoint.
      // Resume only when the registry proves these same immutable sources current again.
      heldReply=e;canApply=false;phase='Evaluación suspendida; esperando revalidación compatible';notify();return;
    }
    if(current&&!accepted){
      // An untrusted late result must never replace the retained applied/draft checkpoint.
      busy=false;canApply=false;error=sourceError+' Una evaluación quedó obsoleta; recarga explícitamente la sesión.';
      phase='Candidato obsoleto';quarantined=true;worker.terminate();notify();
      waiting.forEach(resolve=>resolve(false));waiting.clear();return;
    }
    if(accepted){
      busy=false;error=transportError??e.data.error??result?.error??null;if(transportError)canApply=false;
      if(result){entry.session=e.data.packed?result.session:freezeScenario(result.session);candidate=e.data.packed?result.candidate:freezeScenario(result.candidate);accounting=result.accounting;canApply=result.canApply;
        if(!result.session.draft?.edit)buffer=null;}
      phase=error?'Operación incompatible':entry.session.draft?.edit?'Previsualización; confirma al salir de la celda':entry.session.draft?.operations.length?'Candidato preparado':'Sin cambios pendientes';notify();
    }
    waiting.get(id)?.(accepted&&!error);waiting.delete(id);
  };
  worker.onerror=e=>{readyReject(Error('No se pudo iniciar el editor recuperado.'));exports.forEach(x=>x.reject(Error('No se pudo preparar el aplicado.')));exports.clear();busy=false;error='No se pudo evaluar el escenario: '+e.message;canApply=false;phase='Evaluación no disponible';notify();
    waiting.forEach(resolve=>resolve(false));waiting.clear();};
  const send=(message:PlanningEditorMessage)=>{
    if(disposed||quarantined)return Promise.resolve(false);
    if(!isCurrent()&&!['discard','cancel'].includes(message.kind)){
      error=sourceError;canApply=false;phase='Candidato obsoleto';notify();return Promise.resolve(false);
    }
    if(heldReply){waiting.get(heldReply.data.id)?.(false);waiting.delete(heldReply.data.id);heldReply=null;}
    cancelTimer();const id=++sequence;latest=id;busy=true;canApply=false;error=null;
    phase=message.kind==='apply'?'Aplicando escenario…':'Evaluando escenario…';sent.set(id,{start:performance.now(),kind:message.kind});notify();
    const promise=new Promise<boolean>(resolve=>waiting.set(id,resolve));worker.postMessage({id,binding,message,...(entry.direct?{validity:entry.direct.originals.validitySnapshot()}: {})});return promise;
  };
  let committing:{key:string;text:string;promise:Promise<boolean>}|null=null;
  const commit=(cell:PlanningEditorCell)=>{
    if(!buffer||buffer.cell.key!==cell.key)return Promise.resolve(!error);
    if(committing?.key===cell.key&&committing.text===buffer.text)return committing.promise;
    const request={key:cell.key,text:buffer.text,promise:send({kind:'commit',cell,text:buffer.text})};
    committing=request;void request.promise.finally(()=>{if(committing===request)committing=null;});return request.promise;
  };
  return {
    metrics,ready,
    async archive(version:number,royalty?:HybridRoyaltySnapshot,base?:HybridBaseRows){if(entry.binding?.identity.model!=='hybrid')throw Error('El guardado coordinado corresponde únicamente al Modelo híbrido.');await ready;if(!isCurrent()||pending())throw Error('Aplica o descarta los cambios pendientes antes de guardar.');
      const id=++sequence;return new Promise<EditorArchive>((resolve,reject)=>{exports.set(id,{resolve,reject});worker.postMessage({id,binding,archive:{version,royalty,base}});});},
    resume(){if(!heldReply||!isCurrent()||disposed||quarantined)return;const reply=heldReply;heldReply=null;worker.onmessage?.(reply);},
    snapshot:()=>({buffer,candidate,accounting,busy,canApply:canApply&&!busy&&!buffer&&!quarantined&&isCurrent(),pending:pending(),error,phase,
      operations:entry.session.draft?.operations.length??0}),
    text(cell:PlanningEditorCell,text:string,initial:string){
      if(phase==='Aplicando escenario…'||quarantined)return;
      if(!isCurrent()){error=sourceError;canApply=false;phase='Candidato obsoleto';notify();return;}
      buffer=buffer?.cell.key===cell.key?{...buffer,text}:{cell,text,initial};canApply=false;error=null;cancelTimer();
      const parsed=parsePlanningScenarioInput(planningEditorText(cell,text),cell.field,!!cell.businessId);
      if(parsed.value===null)candidate=entry.session.draft?.candidate??entry.session.applied.financial?.scenario??entry.session.applied.commercial;
      phase=parsed.kind==='empty'?'Campo temporalmente vacío':parsed.kind==='incomplete'?'Entrada incompleta':parsed.kind==='invalid'?'Entrada inválida':'Cambio pendiente de evaluación';
      // Invalidate even an evaluation already running: an older prefix never replaces the newest text.
      latest=++sequence;busy=false;notify();
      if(parsed.value!==null)timer=setTimeout(()=>{void send({kind:'text',cell,text});},250);
    },
    commit,
    async apply(){
      if(!isCurrent()){error='Las fuentes o revisiones cambiaron. Conserva o descarta el borrador antes de actualizar el escenario.';canApply=false;phase='Candidato obsoleto';notify();return false;}
      if(buffer&&!await commit(buffer.cell))return false;
      if(!canApply||busy)return false;
      return send({kind:'apply',sources:entry.session.sources});
    },
    discard:()=>send({kind:'discard'}),cancel:()=>send({kind:'cancel'}),restore:(cell:PlanningEditorCell)=>send({kind:'restore',cell}),
    protect:(cell:PlanningEditorCell,target:PlanningEditorCell['scope'],field:'sales'|'cost'|'margin',value:boolean)=>send({kind:'protect',cell,target,field,value}),
    restoreMonth:(cell:PlanningEditorCell)=>send({kind:'restore-month',cell}),
    dispose(){readyReject(Error('Sesión cerrada.'));exports.forEach(x=>x.reject(Error('Sesión cerrada.')));exports.clear();heldReply=null;disposed=true;cancelTimer();worker.terminate();waiting.forEach(r=>r(false));waiting.clear();},
  };
}
export type PlanningRuntimeEditor=ReturnType<typeof createPlanningRuntimeEditor>;

/** Shared decision gate for navigation and a future source selector. */
export async function resolvePlanningEditorNavigation(editor:Pick<PlanningRuntimeEditor,'apply'|'discard'>,decision:'apply'|'discard'|'stay'):Promise<boolean> {
  return decision==='apply'?editor.apply():decision==='discard'?editor.discard():false;
}
