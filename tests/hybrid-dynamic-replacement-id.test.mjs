// Synthetic ROCKFORD only. Network and real BigQuery calls are blocked by the shared fixture.
import test from 'node:test';
import assert from 'node:assert/strict';
import {contexts,syntheticCompleteNormalSources,forbiddenCalls,sha} from './fixtures/hybrid-normal-sources.mjs';
const load=name=>import('../lib/menus/flujo-inventario-gtc/compartido/'+name+'.ts');
const component=name=>import('../components/menus/flujo-inventario-gtc/compartido/'+name+'.ts');
const {accessScope}=await import('../lib/compartido/company-policy.ts');
const {createHybridNormalSourceFactory}=await load('hybrid-plan-normal-sources');
const {createHybridTrustedOriginalResolver}=await load('hybrid-plan-server-originals');
const {hybridRealConfiguration,createHybridRealPlanService}=await load('hybrid-plan-real-service');
const {createHybridBigQueryStorageClient}=await load('hybrid-plan-bigquery');
const {prepareHybridPlanPersistence}=await load('hybrid-plan-persistence');
const {HYBRID_SAVE_TRANSACTION_SQL}=await load('hybrid-plan-save-transaction');
const {simulatedBigQuerySdk}=await import('./fixtures/hybrid-bigquery-sdk-simulator.mjs');
const {createHybridPlanClient,hybridAppliedSaved}=await component('planning-hybrid-plan-client');
const {createPlanningEditorEngine}=await component('planning-scenario-editor-engine');
const {recoverPlanningScenarioSession}=await component('planning-scenario-recovery');
const {withHybridRoyaltyCheckpoint}=await component('hybrid-royalty-snapshot');
const {freezeScenario}=await component('planning-scenario-model');
const {financialGraphEqual}=await component('planning-scenario-financial-integrity');
const {encodeHybridBrowserCheckpoint,browserArchiveHash}=await load('hybrid-plan-browser');
const context={brand:'ROCKFORD',className:'CALZADO',year:2026};contexts.push(context);
const f=await syntheticCompleteNormalSources(context),permissionScope=sha(accessScope(f.user)),identity={model:'hybrid',permissionScope};
const origin='http://unit.invalid',url=origin+'/api/flujo-inventario-gtc/hybrid-plan?'+new URLSearchParams({...context,year:'2026'});
const source=createHybridNormalSourceFactory({get:f.get,authorize:f.authorize,now:()=>f.clock.value});
const baseline=await createHybridTrustedOriginalResolver({sources:source,now:()=>f.clock.value})(context,permissionScope,f.user,new Request(url)),policies=baseline.policies;
const saved=baseline.session,oldId='1f089443-b6bc-421e-ad18-0b1de32a4b62',metadata={id:oldId,updatedAt:new Date(f.clock.value).toISOString(),updatedBy:f.user.email,identity};
const plan=prepareHybridPlanPersistence(saved,metadata),scopes=[{kind:'type',gender:'HOMBRE',type:'ZAPATILLA'},{kind:'type',gender:'MUJER',type:'BOTIN'}];
const env={HYBRID_REAL_PERSISTENCE_ENABLED:'true',HYBRID_REAL_PERSISTENCE_READS_ENABLED:'true',HYBRID_REAL_PERSISTENCE_CONTEXTS:JSON.stringify([context]),
 HYBRID_REAL_PERSISTENCE_PROJECT_ID:'forus-analitica-test-datalake',HYBRID_REAL_PERSISTENCE_MAXIMUM_BYTES_BILLED:'536870912',HYBRID_REAL_PERSISTENCE_READ_MAXIMUM_BYTES_BILLED:'33554432'};
f.clock.value+=86400000;
function setup(){
 const config=hybridRealConfiguration(env);assert(config);const simulation=simulatedBigQuerySdk(plan.tables),posts=[];
 let race=false,user=f.user,sourceCalls=0;
 const replace=(id='22222222-2222-4222-8222-222222222222')=>{const changed=prepareHybridPlanPersistence(saved,{...metadata,id,updatedAt:new Date(f.clock.value).toISOString()});for(const level of ['general','gender','type'])simulation.local.state[level]=structuredClone(changed.tables[level]);};
 const sdk={...simulation.sdk,async createJob(request){assert.equal(request.configuration.query.query,HYBRID_SAVE_TRANSACTION_SQL);if(race){race=false;replace();}return simulation.sdk.createJob(request);}};
 const client=createHybridBigQueryStorageClient({gate:{mode:'bigquery',realEnabled:()=>true},projectId:config.projectId,client:sdk});
 const service=createHybridRealPlanService({config,enabled:()=>true,readEnabled:()=>true,origin,client,now:()=>f.clock.value,
  authorize:async()=>({user,status:user?200:403}),original:async()=>{sourceCalls++;throw Error('Current financial sources prohibited');}});
 async function browser({lost=false,refreshFailed=false}={}){
  let entry,engine;const editor={snapshot:()=>({pending:!!entry.session.draft}),archive:async(version,royalty)=>{const bytes=await encodeHybridBrowserCheckpoint(withHybridRoyaltyCheckpoint(entry.session,royalty));return{version,bytes,digest:await browserArchiveHash(bytes)};}};
  const registry={contextKey:()=> 'pilot',pendingEditor:()=>null,saved:()=>entry,selectSaved(){},existingEditor:()=>editor,editor:()=>editor,
   async installSaved(raw,packet,accept){assert(accept());const session=recoverPlanningScenarioSession(freezeScenario(raw),policies);entry={session,binding:{identity},saved:{packet,editable:true,ready:true,authorized:true}};engine=createPlanningEditorEngine(session.original,session.sources,policies,()=>f.clock.value,session);return entry;}};
  const controller=createHybridPlanClient(registry,async(address,init={})=>{
   const request=new Request(new URL(address,origin),{...init,headers:{...init.headers,origin}});
   if(request.method==='POST'){posts.push({url:request.url,expected:JSON.parse(atob(request.headers.get('x-hybrid-expected')))});const response=await service.POST(request);if(lost){lost=false;throw Error('Synthetic lost response');}return response;}
   const params=new URL(request.url).searchParams;
   if(refreshFailed&&params.get('intent')==='browse'&&params.get('id')!==oldId)return Response.json({error:'Synthetic refresh unavailable'},{status:503});
   return service.GET(request);
  },async()=>{});
  assert(await controller.recoverContext(context,oldId));
  return {controller,get entry(){return entry;},edit(scope=scopes[0]){const old=engine.getSession().applied.commercial.commerce.months[11].groups.find(p=>p.gender===scope.gender&&p.type===scope.type).sales;
   const cell={key:JSON.stringify(scope),scope,month:12,field:'sales'};assert.equal(engine.run({kind:'commit',cell,text:String(old+1)}).error,null);
   const r=engine.run({kind:'apply',sources:engine.getSession().sources});assert.equal(r.error,null);entry.session=r.session;return r.session;}};
 }
 return{config,simulation,posts,service,browser,replace,race(){race=true;},revoke(){user={...f.user,role:'EJECUTIVO COMERCIAL'};},get sources(){return sourceCalls;}};
}
test.afterEach(()=>assert.equal(forbiddenCalls(),0));
const refreshed=async b=>{if(b.controller.state('pilot').refreshing)await new Promise(resolve=>{const stop=b.controller.subscribe(()=>{if(!b.controller.state('pilot').refreshing){stop();resolve();}});});};

test('three explicitly confirmed saves follow the recovered ID without changing configuration or the job workflow',async()=>{
 const h=setup(),b=await h.browser(),stable=JSON.stringify(h.config),ids=[oldId];
 for(let step=0;step<3;step++){
  const applied=b.edit(scopes[step%2]),before=h.simulation.local.calls;
  await b.controller.save(b.entry);assert.equal(b.controller.state('pilot').replacement.id,ids.at(-1));assert.equal(h.simulation.local.calls,before);
  if(step===0){b.controller.cancel('pilot');assert.equal(h.simulation.local.calls,before);await b.controller.save(b.entry);}
  await b.controller.confirm('pilot');await refreshed(b);const state=b.controller.state('pilot');assert.equal(state.error,null);assert.equal(h.simulation.local.calls,before+1);
  assert(financialGraphEqual(b.entry.session,applied));assert(hybridAppliedSaved(b.entry.session.applied,state.savedApplied));assert.notEqual(state.plan.id,ids.at(-1));
  assert.equal(b.entry.saved.packet.recovery.metadata.id,state.plan.id);assert.deepEqual([...new Set(Object.values(h.posts.at(-1).expected).map(p=>p.id))],[ids.at(-1)]);
  assert.equal(new URL(h.posts.at(-1).url).searchParams.get('id'),ids.at(-1));ids.push(state.plan.id);assert.equal(JSON.stringify(h.config),stable);
 }
 assert.equal(new Set(ids).size,4);assert.equal(h.simulation.calls.filter(c=>c.phase==='submit').length,3);assert.equal(h.simulation.calls.filter(c=>c.phase==='read').length,4);assert.equal(h.sources,0);b.controller.dispose();
});

test('a second independent editor cannot overwrite a newer save and retains its applied changes',async()=>{
 const h=setup(),a=await h.browser(),b=await h.browser();a.edit();const applied=b.edit(scopes[1]);
 await a.controller.save(a.entry);await b.controller.save(b.entry);await a.controller.confirm('pilot');await refreshed(a);assert.equal(a.controller.state('pilot').error,null);
 await b.controller.confirm('pilot');assert(b.controller.state('pilot').error);assert.equal(h.simulation.local.calls,1);assert.equal(b.entry.session,applied);assert.equal(h.sources,0);
 a.controller.dispose();b.controller.dispose();
});

test('the confirmed receipt ID is reused when the response was lost and the view could not refresh',async()=>{
 const h=setup(),b=await h.browser({lost:true,refreshFailed:true});b.edit();await b.controller.save(b.entry);await b.controller.confirm('pilot');await refreshed(b);
 let state=b.controller.state('pilot');assert.equal(state.error,null);assert.equal(state.plan,null);assert(state.lastSaved);const currentId=state.lastSaved.id;
 const applied=b.edit(scopes[1]);await b.controller.save(b.entry);assert.equal(b.controller.state('pilot').replacement.id,currentId);await b.controller.confirm('pilot');await refreshed(b);
 state=b.controller.state('pilot');assert.equal(state.error,null);assert.equal(h.simulation.local.calls,2);assert.equal(b.entry.session,applied);
 assert.notEqual(state.lastSaved.id,currentId);assert.equal(h.posts[1].expected.general.id,currentId);b.controller.dispose();
});

test('unchanged IDs with changed stored metadata are rejected by the transaction without an extra archive read',async()=>{
 const h=setup(),b=await h.browser(),applied=b.edit();h.replace(oldId);await b.controller.save(b.entry);
 assert.equal(b.controller.state('pilot').error,null);await b.controller.confirm('pilot');
 assert(b.controller.state('pilot').error);assert.equal(h.posts.length,1);assert.equal(h.simulation.calls.filter(c=>c.phase==='read').length,1);assert.equal(b.entry.session,applied);b.controller.dispose();
});

test('the existing transaction rejects a race after inspection, preserving the externally changed plan',async()=>{
 const h=setup(),b=await h.browser(),applied=b.edit();await b.controller.save(b.entry);h.race();await b.controller.confirm('pilot');
 assert(b.controller.state('pilot').error);assert.equal(b.entry.session,applied);
 assert.deepEqual([...new Set(Object.values(h.simulation.local.state).flat().map(r=>r.ID_GUARDADO))],['22222222-2222-4222-8222-222222222222']);
 assert.equal(h.simulation.calls.filter(c=>c.phase==='submit').length,1);b.controller.dispose();
});

test('corporate edit permissions and the exact ROCKFORD pilot context remain mandatory',async()=>{
 const h=setup();for(const selected of [{...context,brand:'MARCA SINTETICA ALFA'},{...context,className:'VESTUARIO'},{...context,year:2025}]){
  const request=new Request(origin+'/api/flujo-inventario-gtc/hybrid-plan?'+new URLSearchParams({...selected,year:String(selected.year)}),{method:'POST',headers:{origin},body:'not decoded'});
  assert.equal((await h.service.POST(request)).status,403);
 }
 h.revoke();assert.equal((await h.service.POST(new Request(url,{method:'POST',headers:{origin},body:'not decoded'}))).status,403);
 assert.equal(h.simulation.calls.length,0);assert.equal(h.sources,0);
});

test('empty or mixed expected heads cannot overwrite an existing coordinated plan',async()=>{
 const h=setup(),b=await h.browser(),applied=b.edit(),heads=b.entry.saved.packet.expected;
 for(const expected of [{general:null,gender:null,type:null},{...heads,type:{...heads.type,id:'33333333-3333-4333-8333-333333333333'}}]){
  const request=new Request(url+'&id='+oldId,{method:'POST',body:'not decoded',headers:{origin,'X-Hybrid-Transport':'checkpoint-gzip-v1','Idempotency-Key':crypto.randomUUID(),'X-Hybrid-Expected':btoa(JSON.stringify(expected))}});
  assert.equal((await h.service.POST(request)).status,409);assert.equal(h.simulation.local.calls,0);assert.equal(b.entry.session,applied);
 }
 assert.equal(h.sources,0);b.controller.dispose();
});
