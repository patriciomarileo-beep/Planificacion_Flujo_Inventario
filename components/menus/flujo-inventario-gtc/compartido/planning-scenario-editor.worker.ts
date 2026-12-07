import { createPlanningEditorEngine } from './planning-scenario-editor-engine';
import type { PlanningEditorMessage } from './planning-scenario-editor-engine';
import type { FrozenPlanningScenario } from './planning-scenario-model';
import type { ScenarioSessionSources } from './planning-scenario-session-model';
import type { ScenarioPlanningPolicies } from './planning-scenario-policies';
let binding:string|undefined;
let engine:ReturnType<typeof createPlanningEditorEngine>;
/** A worker keeps the original registry and financial validation proofs in the same execution realm. */
self.onmessage=(e:MessageEvent<{id:number;binding?:string;init?:{original:FrozenPlanningScenario;sources:ScenarioSessionSources;policies:ScenarioPlanningPolicies};message?:PlanningEditorMessage}>)=>{
  try{
    if(e.data.init){binding=e.data.binding;const {original,sources,policies}=e.data.init;engine=createPlanningEditorEngine(original,sources,policies);return;}
    if(e.data.binding!==binding)throw Error('Evaluación de otro modelo, fuente o ámbito de permisos.');
    const result=engine.run(e.data.message!);self.postMessage({id:e.data.id,binding,result});
  }catch(error){self.postMessage({id:e.data.id,binding,error:error instanceof Error?error.message:'Evaluación no disponible.'});}
};
