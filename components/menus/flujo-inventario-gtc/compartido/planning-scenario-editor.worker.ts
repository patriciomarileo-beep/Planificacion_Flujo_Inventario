import { withHybridRoyaltyCheckpoint } from './hybrid-royalty-snapshot';
import type { HybridRoyaltySnapshot } from './hybrid-royalty-snapshot';
import type { HybridBrowserRecovery, HybridBaseRows } from '../../../../lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-browser';
import { encodeHybridBrowserUpload, decodeHybridBrowserPacket } from '../../../../lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-browser';
import { recoverPlanningScenarioSession } from './planning-scenario-recovery';
import { freezeScenario } from './planning-scenario-model';
import type { PlanningScenarioSession } from './planning-scenario-session-model';
import { packPlanningEditorReply } from './planning-scenario-editor-wire';
import { createPlanningEditorEngine } from './planning-scenario-editor-engine';
import type { PlanningFinancialOriginalValidity } from './planning-financial-originals';
import type { PlanningEditorMessage } from './planning-scenario-editor-engine';
import type { FrozenPlanningScenario } from './planning-scenario-model';
import type { ScenarioSessionSources } from './planning-scenario-session-model';
import type { ScenarioPlanningPolicies } from './planning-scenario-policies';
let binding:string|undefined;
let epoch=0,started=0,recoveredHybrid=false;
let engine:ReturnType<typeof createPlanningEditorEngine>;
/** A worker keeps the original registry and financial validation proofs in the same execution realm. */
self.onmessage=async(e:MessageEvent<{id:number;binding?:string;now?:number;validity?:PlanningFinancialOriginalValidity;init?:{original?:FrozenPlanningScenario;sources?:ScenarioSessionSources;policies:ScenarioPlanningPolicies;checkpoint?:PlanningScenarioSession;savedPacket?:HybridBrowserRecovery};archive?:{version:number;base?:HybridBaseRows;royalty?:HybridRoyaltySnapshot};message?:PlanningEditorMessage}>)=>{
  try{
    if(e.data.init){binding=e.data.binding;const {original,sources,policies}=e.data.init;const checkpoint=e.data.init.savedPacket?(await decodeHybridBrowserPacket(e.data.init.savedPacket)).checkpoint:e.data.init.checkpoint;epoch=e.data.now??Date.now();started=performance.now();recoveredHybrid=!!checkpoint;const saved=checkpoint?recoverPlanningScenarioSession(freezeScenario(checkpoint) as PlanningScenarioSession,policies):undefined;
      engine=createPlanningEditorEngine(saved?.original??original!,saved?.sources??sources!,policies,()=>epoch+performance.now()-started,saved);if(saved)self.postMessage({id:0,binding,ready:true});return;}
    if(e.data.binding!==binding)throw Error('Evaluación de otro modelo, fuente o ámbito de permisos.');
    if(e.data.archive){const session=engine.getSession();if(session.original.inventory?.source.hybridFinancialPreparation?.identity.model!=='hybrid')throw Error('Sólo se admite el aplicado del Modelo híbrido.');if(session.applied.version!==e.data.archive.version||session.draft)throw Error('El aplicado cambió antes de preparar el guardado.');
      const {bytes,digest,delta}=await encodeHybridBrowserUpload(withHybridRoyaltyCheckpoint(session,e.data.archive.royalty),e.data.archive.base);
      self.postMessage({id:e.data.id,binding,archive:bytes,digest,delta,appliedVersion:session.applied.version},{transfer:delta?[bytes.buffer as ArrayBuffer,delta.localGzip.buffer as ArrayBuffer]:[bytes.buffer as ArrayBuffer]});return;}
    if(e.data.validity&&!['discard','cancel'].includes(e.data.message!.kind))engine.renewValidity(e.data.validity);
    const result=engine.run(e.data.message!);
    const original=engine.getSession().original;
    self.postMessage(original.tbx||recoveredHybrid?{id:e.data.id,binding,packed:packPlanningEditorReply(result,original)}:{id:e.data.id,binding,result});
  }catch(error){self.postMessage({id:e.data.id,binding,error:error instanceof Error?error.message:'Evaluación no disponible.'});}
};
