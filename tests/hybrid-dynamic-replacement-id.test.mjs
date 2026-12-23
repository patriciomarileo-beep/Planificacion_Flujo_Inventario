// Synthetic ROCKFORD only. Network and real BigQuery calls are blocked by the shared fixture.
import test from 'node:test';
import {gunzipSync} from 'node:zlib';
import assert from 'node:assert/strict';
import {contexts,syntheticCompleteNormalSources,forbiddenCalls,sha} from './fixtures/hybrid-normal-sources.mjs';
const load=name=>import('../lib/menus/flujo-inventario-gtc/compartido/'+name+'.ts');
const component=name=>import('../components/menus/flujo-inventario-gtc/compartido/'+name+'.ts');
const {accessScope}=await import('../lib/compartido/company-policy.ts');
const {createHybridNormalSourceFactory}=await load('hybrid-plan-normal-sources');
const {createHybridTrustedOriginalResolver}=await load('hybrid-plan-server-originals');
const {hybridRealConfiguration,createHybridRealPlanService}=await load('hybrid-plan-real-service');
const {createHybridBigQueryStorageClient}=await load('hybrid-plan-bigquery');
const {prepareHybridPlanPersistence,restoreHybridPlanPersistence}=await load('hybrid-plan-persistence');
const {HYBRID_SAVE_TRANSACTION_SQL}=await load('hybrid-plan-save-transaction');
const {simulatedBigQuerySdk}=await import('./fixtures/hybrid-bigquery-sdk-simulator.mjs');
const {createHybridPlanClient,hybridAppliedSaved}=await component('planning-hybrid-plan-client');
const {resolvePlanningEditorNavigation}=await component('planning-scenario-editor');
const {createPlanningEditorEngine}=await component('planning-scenario-editor-engine');
const {recoverPlanningScenarioSession}=await component('planning-scenario-recovery');
const {withHybridRoyaltyCheckpoint}=await component('hybrid-royalty-snapshot');
const {freezeScenario}=await component('planning-scenario-model');
const {financialGraphEqual}=await component('planning-scenario-financial-integrity');
const {encodeHybridBrowserUpload}=await load('hybrid-plan-browser');
const {diffHybridArchive,restoreHybridArchive,MAX_DELTA_BYTES}=await load('hybrid-plan-delta');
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
function setup(writes=true){
 const config=hybridRealConfiguration(env);assert(config);const simulation=simulatedBigQuerySdk(plan.tables),posts=[];
 let race=false,user=f.user,sourceCalls=0;
 const replace=(id='22222222-2222-4222-8222-222222222222')=>{const changed=prepareHybridPlanPersistence(saved,{...metadata,id,updatedAt:new Date(f.clock.value).toISOString()});for(const level of ['general','gender','type'])simulation.local.state[level]=structuredClone(changed.tables[level]);};
 const sdk={...simulation.sdk,async createJob(request){assert.equal(request.configuration.query.query,HYBRID_SAVE_TRANSACTION_SQL);if(race){race=false;replace();}return simulation.sdk.createJob(request);}};
 const client=createHybridBigQueryStorageClient({gate:{mode:'bigquery',realEnabled:()=>true},projectId:config.projectId,client:sdk});
 const service=createHybridRealPlanService({config,enabled:()=>writes,readEnabled:()=>true,origin,client,now:()=>f.clock.value,
  authorize:async()=>({user,status:user?200:403}),original:async()=>{sourceCalls++;throw Error('Current financial sources prohibited');}});
 async function browser({lost=false,refreshFailed=false,corrupt=false}={}){
  let entry,engine,archives=0;
  const editor={
   snapshot:()=>({pending:!!entry.session.draft,canApply:!!entry.session.draft}),
   apply:async()=>{apply();return true;},
   discard:async()=>{entry.session=engine.run({kind:'discard'}).session;return true;},
   archive:async(version,royalty,base)=>{archives++;return {version,...await encodeHybridBrowserUpload(withHybridRoyaltyCheckpoint(entry.session,royalty),base)};}
  };
  const registry={contextKey:()=> 'pilot',pendingEditor:()=>null,saved:()=>entry,savedSelected:()=>true,selectSaved(){},existingEditor:()=>editor,editor:()=>editor,
   async installSaved(raw,packet,accept){assert(accept());const session=recoverPlanningScenarioSession(freezeScenario(raw),policies);entry={session,binding:{identity},saved:{packet,editable:true,ready:true,authorized:true}};engine=createPlanningEditorEngine(session.original,session.sources,policies,()=>f.clock.value,session);return entry;}};
  const controller=createHybridPlanClient(registry,async(address,init={})=>{
   const request=new Request(new URL(address,origin),{...init,headers:{...init.headers,origin}});
   if(request.method==='POST'){
    if(corrupt)request.headers.set('X-Hybrid-Archive-SHA256','0'.repeat(64));
    posts.push({url:request.url,delta:request.headers.has('x-hybrid-base-sha256'),key:request.headers.get('idempotency-key'),expected:JSON.parse(atob(request.headers.get('x-hybrid-expected')))});const response=await service.POST(request);
    if(response.ok)posts.at(-1).view=(await response.clone().json()).view;
    if(lost){lost=false;throw Error('Synthetic lost response');}return response;}
   const params=new URL(request.url).searchParams;
   if(refreshFailed&&params.get('intent')==='browse'&&params.get('id')!==oldId)return Response.json({error:'Synthetic refresh unavailable'},{status:503});
   return service.GET(request);
  },async()=>{});
  assert(await controller.recoverContext(context,oldId),controller.state('pilot').error);
  controller.selectContext('pilot');
  function draft(scope=scopes[0]){const old=engine.getSession().applied.commercial.commerce.months[11].groups.find(p=>p.gender===scope.gender&&p.type===scope.type).sales;
   const cell={key:JSON.stringify(scope),scope,month:12,field:'sales'};const r=engine.run({kind:'commit',cell,text:String(old+1)});assert.equal(r.error,null);entry.session=r.session;
  }
  function apply(){const r=engine.run({kind:'apply',sources:engine.getSession().sources});assert.equal(r.error,null);entry.session=r.session;return r.session;}
  return {controller,editor,draft,get archives(){return archives;},get entry(){return entry;},edit(scope){draft(scope);return apply();}};
 }
 return{config,simulation,posts,service,browser,replace,race(){race=true;},revoke(){user={...f.user,role:'EJECUTIVO COMERCIAL'};},get sources(){return sourceCalls;}};
}
test.afterEach(()=>assert.equal(forbiddenCalls(),0));
const refreshed=async b=>{if(b.controller.state('pilot').refreshing)await new Promise(resolve=>{const stop=b.controller.subscribe(()=>{if(!b.controller.state('pilot').refreshing){stop();resolve();}});});};

test('explicit apply prepares one upload, requires confirmation and keeps the applied version on cancel',async()=>{
 const h=setup(),b=await h.browser();
 b.draft();
 await Promise.all([b.controller.applyAndSave(b.entry),b.controller.applyAndSave(b.entry)]);
 const applied=b.entry.session;
 assert(!applied.draft);assert.equal(b.controller.state('pilot').replacement.id,oldId);
 assert.equal(b.archives,1);assert.equal(h.posts.length,0);
 b.controller.cancel('pilot');await b.controller.confirm('pilot');
 assert.equal(h.posts.length,0);assert.equal(b.entry.session,applied);
 await b.controller.save(b.entry);
 await Promise.all([b.controller.confirm('pilot'),b.controller.confirm('pilot')]);
 assert.equal(h.posts.length,1);assert.equal(h.posts[0].expected.general.id,oldId);
 assert.equal(b.controller.state('pilot').error,null);
 assert(hybridAppliedSaved(applied.applied,b.controller.state('pilot').savedApplied));
 assert.equal(h.simulation.calls.filter(c=>c.phase==='read').length,1);
 b.controller.dispose();
});

test('implicit apply, discard, rejected edits and context changes never offer or send a replacement',async()=>{
 const h=setup(),b=await h.browser();
 b.draft();await resolvePlanningEditorNavigation(b.editor,'discard');
 b.draft();await resolvePlanningEditorNavigation(b.editor,'apply');
 b.draft();const apply=b.editor.apply;b.editor.apply=async()=>false;
 await b.controller.applyAndSave(b.entry);assert(b.entry.session.draft);
 b.editor.apply=apply;
 const applying=b.controller.applyAndSave(b.entry);b.controller.selectContext(null);await applying;
 assert(!b.entry.session.draft);assert.equal(b.controller.state('pilot').replacement,null);
 assert.equal(b.archives,0);assert.equal(h.posts.length,0);b.controller.dispose();
});

test('read-only persistence leaves ordinary local apply available without preparing a save',async()=>{
 const h=setup(false),b=await h.browser();
 assert.equal(b.entry.saved.packet.recovery.originals.canReplace,false);
 b.draft();await b.controller.applyAndSave(b.entry);assert(b.entry.session.draft);
 await b.editor.apply();assert(!b.entry.session.draft);
 assert.equal(b.archives,0);assert.equal(h.posts.length,0);b.controller.dispose();
});

test('three explicitly confirmed saves follow the recovered ID without changing configuration or the job workflow',async()=>{
 const h=setup(),b=await h.browser(),stable=JSON.stringify(h.config),ids=[oldId];
 for(let step=0;step<3;step++){
  const before=h.simulation.local.calls;
  b.draft(scopes[step%2]);await b.controller.applyAndSave(b.entry);
  const applied=b.entry.session;
  assert.equal(b.controller.state('pilot').replacement.id,ids.at(-1));assert.equal(h.simulation.local.calls,before);
  assert.equal(h.posts.length,step);assert.equal(b.archives,step+1);
  await b.controller.confirm('pilot');await refreshed(b);assert.equal(b.archives,step+1);
  const state=b.controller.state('pilot');assert.equal(state.error,null);assert.equal(h.simulation.local.calls,before+1);
  const rows=JSON.parse(gunzipSync(Buffer.from(h.posts.at(-1).view,'base64'))).tables;
  assert(rows.general.every(r=>!JSON.parse(r.DETALLE_JSON).hybrid.chunk));
  if(step===2)for(const tables of [b.entry.saved.packet.plan.tables,h.simulation.local.state]){
   assert(financialGraphEqual(restoreHybridPlanPersistence({...b.entry.saved.packet.plan,tables},{...context,identity}).checkpoint,applied));
  }
  assert(financialGraphEqual(b.entry.session,applied));assert(hybridAppliedSaved(b.entry.session.applied,state.savedApplied));assert.notEqual(state.plan.id,ids.at(-1));
  assert.equal(b.entry.saved.packet.recovery.metadata.id,state.plan.id);assert.deepEqual([...new Set(Object.values(h.posts.at(-1).expected).map(p=>p.id))],[ids.at(-1)]);
  assert.equal(new URL(h.posts.at(-1).url).searchParams.get('id'),ids.at(-1));ids.push(state.plan.id);assert.equal(JSON.stringify(h.config),stable);
 }
 assert.deepEqual(h.posts.map(p=>p.delta),[true,true,true]);
 assert.equal(h.simulation.calls.filter(c=>c.phase==='lookup').length,0);
 assert.equal(new Set(ids).size,4);assert.equal(h.simulation.calls.filter(c=>c.phase==='submit').length,3);assert.equal(h.simulation.calls.filter(c=>c.phase==='read').length,1);assert.equal(h.sources,0);b.controller.dispose();
});

test('an incorrect reconstructed digest fails closed, without a second upload or submission',async()=>{
 const h=setup(),b=await h.browser({corrupt:true}),applied=b.edit();
 await b.controller.save(b.entry);await b.controller.confirm('pilot');
 assert(b.controller.state('pilot').error);assert.equal(b.entry.session,applied);
 assert.deepEqual(h.posts.map(p=>p.delta),[true]);assert.equal(h.simulation.local.calls,0);b.controller.dispose();
});

test('byte ranges preserve insertions, deletion and nulls, and reject truncated or unbounded copies',()=>{
 const base=Buffer.from('abc'.repeat(200)+'old'+'123'.repeat(100));
 const next=Buffer.from('abc'.repeat(170)+'[null,0,-0,"diciembre"]'+'123'.repeat(100));
 const patch=diffHybridArchive(base,next);assert(patch);
 assert.deepEqual(Buffer.from(restoreHybridArchive(base,patch)),next);
 assert.throws(()=>restoreHybridArchive(base,patch.subarray(0,-1)));
 assert.throws(()=>restoreHybridArchive(base.subarray(0,8),patch));
 const tooLarge=Buffer.from(patch);tooLarge.writeUInt32BE(MAX_DELTA_BYTES+1);
 assert.throws(()=>restoreHybridArchive(base,tooLarge));
});

test('a second independent editor cannot overwrite a newer save and retains its applied changes',async()=>{
 const h=setup(),a=await h.browser(),b=await h.browser();a.edit();const applied=b.edit(scopes[1]);
 await a.controller.save(a.entry);await b.controller.save(b.entry);await a.controller.confirm('pilot');await refreshed(a);assert.equal(a.controller.state('pilot').error,null);
 assert.deepEqual(h.posts.map(p=>p.delta),[true,false]);assert.equal(h.posts[0].key,h.posts[1].key);
 await b.controller.confirm('pilot');assert(b.controller.state('pilot').error);assert.equal(h.simulation.local.calls,1);assert.equal(b.entry.session,applied);assert.equal(h.sources,0);
 a.controller.dispose();b.controller.dispose();
});

test('the confirmed receipt ID is reused when the response was lost and the view could not refresh',async()=>{
 const h=setup(),b=await h.browser({lost:true,refreshFailed:true});b.edit();await b.controller.save(b.entry);await b.controller.confirm('pilot');await refreshed(b);
 let state=b.controller.state('pilot');assert.equal(state.error,null);assert.equal(state.plan,null);assert(state.lastSaved);const currentId=state.lastSaved.id;
 const applied=b.edit(scopes[1]);await b.controller.save(b.entry);assert.equal(b.controller.state('pilot').replacement.id,currentId);await b.controller.confirm('pilot');await refreshed(b);
 state=b.controller.state('pilot');assert.equal(state.error,null);assert.equal(h.simulation.local.calls,2);assert.equal(b.entry.session,applied);
 assert.notEqual(state.lastSaved.id,currentId);assert.equal(h.posts[1].expected.general.id,currentId);assert.deepEqual(h.posts.map(p=>p.delta),[true,false]);b.controller.dispose();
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
