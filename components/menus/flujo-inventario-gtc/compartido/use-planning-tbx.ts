'use client';
import {useEffect,useState}from'react';
import{readOnlyFetch}from'./read-only-request';
import{TBX_COMMERCIAL_REFERENCE_CONTRACT,validateTbxBundle}from'./planning-tbx-model';
import type{TbxFinancialOriginals}from'./planning-tbx-originals';
import type{PlanningTbxBundle,TbxContext}from'./planning-tbx-model';
import type{PlanningRuntimeRegistry}from'./planning-scenario-runtime';
import type{PlanningModelIdentity}from'./planning-data-model';
export function usePlanningTbx(active:boolean,context:TbxContext,registry:PlanningRuntimeRegistry|null,identity:PlanningModelIdentity|null){
 const key=JSON.stringify([TBX_COMMERCIAL_REFERENCE_CONTRACT,identity?.permissionScope,context]),[state,setState]=useState<{key:string;bundle:PlanningTbxBundle|null;originals:TbxFinancialOriginals|null;error:string|null;loading:boolean}>({key:'',bundle:null,originals:null,error:null,loading:false});
 const[attempt,setAttempt]=useState(0);
 useEffect(()=>{if(!active||!registry||!identity)return;let live=true;
  const scope={...identity,model:'tbx' as const};setState(s=>({...s,key,bundle:s.key===key?s.bundle:null,originals:s.key===key?s.originals:null,error:null,loading:true}));
  void registry.readHistorical(context,scope,async()=>{
   const params=new URLSearchParams({marca:context.brand,clase:context.className,anio:String(context.year)});if(attempt)params.set('actualizar','1');
   const response=await readOnlyFetch('/api/flujo-inventario-gtc/tbx?'+params,{cache:'no-store'}),body=await response.json();
   if(response.status===401||response.status===403)registry.invalidateHistorical(scope);
   if(!response.ok)throw Error(body.error??'Error de carga de Modelo TBX.');return validateTbxBundle(body,context,scope);
  },attempt>0,TBX_COMMERCIAL_REFERENCE_CONTRACT).then(async bundle=>{const originals=await registry.prepareTbxOriginals(bundle);if(live)setState({key,bundle,originals,error:null,loading:false});}).catch(e=>{if(live)setState({key,bundle:null,originals:null,error:e instanceof Error?e.message:'Error de carga',loading:false});});
  return()=>{live=false;};
 },[active,key,registry,attempt]);
 useEffect(()=>{if(!active||!state.bundle)return;const check=()=>{if(document.visibilityState==='visible'&&Date.now()-Date.parse(state.bundle!.checkedAt)>60000)setAttempt(n=>n+1);};
  const timer=setInterval(check,60000);window.addEventListener('focus',check);return()=>{clearInterval(timer);window.removeEventListener('focus',check);};
 },[active,state.bundle]);
 return {originals:active&&state.key===key&&!state.error?state.originals:null,bundle:active&&state.key===key&&!state.error?state.bundle:null,error:active&&state.key===key?state.error:null,loading:active&&(state.key!==key||state.loading),retry:()=>setAttempt(n=>n+1)};
}
