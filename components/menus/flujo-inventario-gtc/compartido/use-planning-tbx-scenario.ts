'use client';
import { useEffect,useState } from 'react';
import { usePlanningScenarioRuntime } from './planning-scenario-runtime-provider';
import type { PlanningRuntimeEntry } from './planning-scenario-runtime';
import type { TbxFinancialOriginals } from './planning-tbx-originals';
import type { TbxInventoryTargetDays } from './planning-tbx-inventory';
export function usePlanningTbxScenario(originals:TbxFinancialOriginals|null,target:TbxInventoryTargetDays,enabled:boolean){
 const runtime=usePlanningScenarioRuntime();
 const [state,setState]=useState<{originals:TbxFinancialOriginals|null;target:number;entry:PlanningRuntimeEntry|null;error:string|null}>({originals:null,target,entry:null,error:null});
 useEffect(()=>{
  if(!enabled||!originals||!runtime)return;
  let context:string|null=null;
  try{
   const entry=runtime.registry.prepareTbxEditor(originals,target);context=entry.binding!.context;
   setState({originals,target,entry,error:entry.sourceConflict??null});
   runtime.setActive({context,key:entry.sourceConflict?null:entry.key,entry,error:entry.sourceConflict??null});
  }catch(e){setState({originals,target,entry:null,error:e instanceof Error?e.message:'No se pudo preparar el editor TBX.'});}
  return()=>{if(context)runtime.registry.activate(context,null);};
 },[originals,target,enabled,runtime?.registry]);
 const matches=state.originals===originals&&state.target===target;
 return {entry:matches?state.entry:null,error:matches?state.error:null,loading:enabled&&(!matches||!state.entry&&!state.error)};
}
