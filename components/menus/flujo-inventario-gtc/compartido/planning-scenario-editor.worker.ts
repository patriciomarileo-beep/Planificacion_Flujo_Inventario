import { packPlanningEditorReply } from './planning-scenario-editor-wire';
import { createPlanningEditorEngine } from './planning-scenario-editor-engine';
import type { PlanningFinancialOriginalValidity } from './planning-financial-originals';
import type { PlanningEditorMessage } from './planning-scenario-editor-engine';
import type { FrozenPlanningScenario } from './planning-scenario-model';
import type { ScenarioSessionSources } from './planning-scenario-session-model';
import type { ScenarioPlanningPolicies } from './planning-scenario-policies';
let binding:string|undefined;
let epoch=0,started=0;
let engine:ReturnType<typeof createPlanningEditorEngine>;
/** A worker keeps the original registry and financial validation proofs in the same execution realm. */
self.onmessage=(e:MessageEvent<{id:number;binding?:string;now?:number;validity?:PlanningFinancialOriginalValidity;init?:{original:FrozenPlanningScenario;sources:ScenarioSessionSources;policies:ScenarioPlanningPolicies};message?:PlanningEditorMessage}>)=>{
  try{
    if(e.data.init){binding=e.data.binding;const {original,sources,policies}=e.data.init;epoch=e.data.now??Date.now();started=performance.now();engine=createPlanningEditorEngine(original,sources,policies,()=>epoch+performance.now()-started);return;}
    if(e.data.binding!==binding)throw Error('Evaluación de otro modelo, fuente o ámbito de permisos.');
    if(e.data.validity&&!['discard','cancel'].includes(e.data.message!.kind))engine.renewValidity(e.data.validity);
    const result=engine.run(e.data.message!);
    const original=engine.getSession().original;
    self.postMessage(original.tbx?{id:e.data.id,binding,packed:packPlanningEditorReply(result,original)}:{id:e.data.id,binding,result});
  }catch(error){self.postMessage({id:e.data.id,binding,error:error instanceof Error?error.message:'Evaluación no disponible.'});}
};
