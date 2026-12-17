import {readFileSync} from 'node:fs';
import {mock} from 'node:test';
import {hybridIndicatorsFixture} from './planning-hybrid-indicators.fixtures.mjs';
import {runtimeSource,capture} from './planning-hybrid-stocks.fixtures.mjs';
export {capture};
const {preparePlanningRuntime,createPlanningRuntimeRegistry,EXPERIMENTAL_PLANNING_POLICIES}=await import('./planning-scenario-runtime.ts');
const {selectV2CommercialMonths}=await import('../../../../lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales-v2.ts');
const {simulateInventory}=await import('./projection-model.ts');
const {automaticFinancialContext}=await import('./automatic-financial-context.ts');
const {scenarioYearMonths}=await import('./scenario-year.ts');
const {v2CommercialValues}=await import('../../../../lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales-v2.ts');
const {createPlanningEditorEngine}=await import('./planning-scenario-editor-engine.ts');
const {createPlanningRuntimeEditor}=await import('./planning-scenario-editor.ts');
const {planningRuntimeValidity}=await import('./planning-scenario-runtime-identity.ts');
const {createPlanningScenarioSession}=await import('./planning-scenario-session.ts');
const read=n=>JSON.parse(readFileSync(new URL(n,import.meta.url),'utf8'));
export const p=await runtimeSource(),h=await hybridIndicatorsFixture(),adapter=h.adapter();
mock.method(Date,'now',()=>h.f.now);
const revisions={...p.source.input.revisions,snapshot:h.s.revision,commercial:h.c.revision,toolbox:h.t.cacheVersion};
export const source={...p.source,input:{...p.source.input,totals:h.t,businesses:read('./hybrid-monthly-toolbox.fixture.json').detail,commercial:h.c,
 revisions,expectedRevisions:revisions,readScope:s=>adapter.read(s)},inventory:{...p.source.inventory,snapshot:h.s},
 indicators:{...p.source.indicators,reference:null,accounting:read('./hybrid-general-accounting.fixture.json').accounting,budget:h.budget},
 generalMonths:selectV2CommercialMonths(h.t,h.f.context).map(x=>({month:x.month,sales:x.sales,cost:x.cost})),adapter};
export const prepared=await preparePlanningRuntime(source),original=prepared.session.original,inv=original.inventory;
const sourced=v2CommercialValues(h.t,h.f.context),context=automaticFinancialContext(inv.source.history,2026);
const legacyInputs={...structuredClone(inv.source.generalInputs),startAfter:{year:2026,month:9}};
export const legacyGeneral=scenarioYearMonths(simulateInventory(context,legacyInputs).months,inv.source.history,2026,sourced.sales,sourced.costs,sourced.margins,true);
export const ratios=rows=>({scope:h.f.context,rows,history:inv.source.history,commercial:h.t,budget:h.budget,accounting:source.indicators.accounting});
export const general={kind:'general'},gender={kind:'gender',gender:'MUJER'},type={kind:'type',gender:'MUJER',type:'BOTIN'};
export const point=(s,scope,month=12)=>{
 const m=s.commerce.months.find(m=>m.month===month);
 return scope.kind==='general'?m.general:scope.kind==='gender'?m.genders.find(g=>g.gender===scope.gender):m.groups.find(g=>g.gender===scope.gender&&g.type===scope.type);
};
export const engine=()=>createPlanningEditorEngine(original,prepared.session.sources,EXPERIMENTAL_PLANNING_POLICIES);
export const commit=(e,scope,field,text,month=12)=>e.run({kind:'commit',cell:{key:JSON.stringify([scope,field,month]),scope,field,month},text});
export function protectPending(e,origin){
 for(const flow of original.inventory.scopes.filter(s=>s.scope.kind==='type')){
  const p=flow.months.find(p=>p.month===12);
  if(p.opening!==null&&p.cost!==null&&p.closing!==null&&p.availability!=='infeasible')continue;
  if(point(original,flow.scope).sales===null)continue;
  const reply=e.run({kind:'protect',cell:{key:'protect-'+flow.id,scope:origin,field:'sales',month:12},target:flow.scope,field:'sales',value:true});
  if(reply.error)throw Error(reply.error);
 }
}
export async function registered(){
 let builds=0;
 const transport=()=>{let evaluator,binding;return {onmessage:null,onerror:null,terminate(){},postMessage(m){
  if(m.init){binding=m.binding;evaluator=createPlanningEditorEngine(m.init.original,m.init.sources,m.init.policies);return;}
  const result=evaluator.run(m.message);queueMicrotask(()=>this.onmessage?.({data:{id:m.id,binding,result}}));
 }};};
 const registry=createPlanningRuntimeRegistry(async()=>{builds++;return {...prepared,session:createPlanningScenarioSession(original,prepared.session.sources)};},
  h.s.hybridReceipts.source.identity,(e,policies,notify,_worker,current)=>createPlanningRuntimeEditor(e,policies,notify,transport,current));
 const entry=await registry.prepare('dynamic-cut-fixture',source);
 const {planningRuntimeContextKey}=await import('./planning-scenario-runtime.ts');
 const ctx=planningRuntimeContextKey(h.f.context,h.s.hybridReceipts.source.identity);
 registry.observe(ctx,entry.key,planningRuntimeValidity(h.s,h.f.catalog));
 return {registry,entry,editor:()=>registry.editor(entry),builds:()=>builds};
}
