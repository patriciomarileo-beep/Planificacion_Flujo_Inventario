// Synthetic financial fixtures + in-memory SDK only. All real network/BigQuery methods are prohibited.
import test from 'node:test';
import assert from 'node:assert/strict';
import {contexts,syntheticCompleteNormalSources,forbiddenCalls,sha} from './fixtures/hybrid-normal-sources.mjs';
const load=name=>import('../lib/menus/flujo-inventario-gtc/compartido/'+name+'.ts');
const component=name=>import('../components/menus/flujo-inventario-gtc/compartido/'+name+'.ts');
const {accessScope}=await import('../lib/compartido/company-policy.ts');
const {createHybridNormalSourceFactory}=await load('hybrid-plan-normal-sources');
const {createHybridTrustedOriginalResolver,createHybridSessionOriginalRegistry}=await load('hybrid-plan-server-originals');
const {createHybridBigQueryStorageClient}=await load('hybrid-plan-bigquery');
const {createHybridPlanStorageBackend}=await load('hybrid-plan-storage-backend');
const {createHybridPlanEndpoints}=await load('hybrid-plan-endpoints');
const {prepareHybridPlanPersistence}=await load('hybrid-plan-persistence');
const {simulatedBigQuerySdk}=await import('./fixtures/hybrid-bigquery-sdk-simulator.mjs');
const {createHybridPlanClient,hybridAppliedSaved,hybridPlanActivity}=await component('planning-hybrid-plan-client');
const {createPlanningEditorEngine}=await component('planning-scenario-editor-engine');
const {recoverPlanningScenarioSession}=await component('planning-scenario-recovery');
const {withHybridRoyaltyCheckpoint}=await component('hybrid-royalty-snapshot');
const {freezeScenario}=await component('planning-scenario-model');
const {financialGraphEqual}=await component('planning-scenario-financial-integrity');
const {buildFinancialTree}=await component('planning-financial-tree');
const {encodeHybridBrowserCheckpoint,browserArchiveHash}=await load('hybrid-plan-browser');
const {createSavedPlanDirectory}=await load('hybrid-plan-directory');
const {prepareHybridRecoveryQuery}=await load('hybrid-plan-recovery');
const context={brand:'ROCKFORD',className:'CALZADO',year:2026};contexts.push(context);
const f=await syntheticCompleteNormalSources(context),permissionScope=sha(accessScope(f.user)),identity={model:'hybrid',permissionScope};
const origin='http://unit.invalid',url=origin+'/api/flujo-inventario-gtc/hybrid-plan?'+new URLSearchParams({...context,year:'2026'});
const source=createHybridNormalSourceFactory({get:f.get,authorize:f.authorize,now:()=>f.clock.value});
const baseline=await createHybridTrustedOriginalResolver({sources:source,now:()=>f.clock.value})(context,permissionScope,f.user,new Request(url)),policies=baseline.policies;
const woman={kind:'type',gender:'MUJER',type:'BOTIN'},man={kind:'type',gender:'HOMBRE',type:'ZAPATILLA'},cell=scope=>({key:JSON.stringify(scope),scope,month:12,field:'sales'});
const point=(s,scope)=>s.applied.commercial.commerce.months[11].groups.find(g=>g.gender===scope.gender&&g.type===scope.type);
function edit(engine,scope){assert.equal(engine.run({kind:'commit',cell:cell(scope),text:String(point(engine.getSession(),scope).sales+1)}).error,null);const r=engine.run({kind:'apply',sources:engine.getSession().sources});assert.equal(r.error,null);return r.session;}
const oldEngine=createPlanningEditorEngine(baseline.session.original,baseline.session.sources,policies,()=>f.clock.value);
const saved=withHybridRoyaltyCheckpoint(edit(oldEngine,woman),baseline.session.hybridRoyalty),oldId='1f089443-b6bc-421e-ad18-0b1de32a4b62';
const plan=prepareHybridPlanPersistence(saved,{id:oldId,updatedAt:new Date(f.clock.value).toISOString(),updatedBy:f.user.email,identity});
f.clock.value+=86400000;
const oldWindow=globalThis.window,events=[];globalThis.window={dispatchEvent:e=>{events.push(e);return true;}};
test.after(()=>{if(oldWindow===undefined)delete globalThis.window;else globalThis.window=oldWindow;});
test.afterEach(()=>assert.equal(forbiddenCalls(),0));

const refreshed=async h=>{if(h.client.state('pilot').refreshing)await new Promise(resolve=>{const stop=h.client.subscribe(()=>{if(!h.client.state('pilot').refreshing){stop();resolve();}});});};
async function setup({failure=false,lostResponse=false,refreshFailure=false,transientStatus=false,holdRefresh=false}={}){
 const simulation=simulatedBigQuerySdk(plan.tables),handles=new Map(),requests=[],posts=[],statusJobs=[],gate={mode:'bigquery',realEnabled:()=>true};
 let submits=0,metadataReads=0,statusRequests=0,entry,engine,installs=0,allowed=true,allowRefresh=!refreshFailure;
 const sdk={...simulation.sdk,async createJob(request){
  submits++;let base;
  if(failure)base={getMetadata:async()=>[{jobReference:{projectId:'forus-analitica-test-datalake',location:'us-east4',jobId:request.jobId},configuration:request.configuration}],getQueryResults:async()=>[[],null]};
  else [base]=await simulation.sdk.createJob(request);
  const handle={...base,async getMetadata(){const [m]=await base.getMetadata();metadataReads++;return[{...m,status:metadataReads<3?{state:'RUNNING'}:failure?{state:'DONE',errorResult:{reason:'invalidQuery',message:'synthetic private SQL must not be exposed'}}:{state:'DONE'}}];}};
  handles.set(request.jobId,handle);return[handle];
 },job(id){statusJobs.push(id);return handles.get(id)??simulation.sdk.job(id);}};
 const sdkClient=createHybridBigQueryStorageClient({gate,projectId:'forus-analitica-test-datalake',client:sdk});
 const backend=createHybridPlanStorageBackend({...gate,projectId:'forus-analitica-test-datalake',maximumBytesBilled:'536870912',readMaximumBytesBilled:'33554432',client:sdkClient});
 const pins=createHybridSessionOriginalRegistry({original:async()=>{throw Error('No current financial sources allowed');},now:()=>f.clock.value});
 const endpoints=createHybridPlanEndpoints({...gate,origin,backend,policies,projectId:'forus-analitica-test-datalake',maximumBytesBilled:'536870912',readMaximumBytesBilled:'33554432',now:()=>f.clock.value,
  originalMode:'session-capture',authorize:async()=>({user:allowed?f.user:null,status:allowed?200:403,permissionScope}),original:pins.resolve,revalidateOriginal:pins.resolve,
  registerRecoveredOriginals:async p=>pins.registerRecovered(context,permissionScope,f.user,p.archive.checkpoint,policies)});
 const editor={snapshot:()=>({pending:!!entry.session.draft}),archive:async(version,royalty)=>{const bytes=await encodeHybridBrowserCheckpoint(withHybridRoyaltyCheckpoint(entry.session,royalty));return{version,bytes,digest:await browserArchiveHash(bytes)};}};
 const registry={contextKey:()=> 'pilot',pendingEditor:()=>null,saved:()=>entry,selectSaved(){},existingEditor:()=>editor,editor:()=>editor,
  async installSaved(raw,packet,accept){assert(accept());installs++;const session=recoverPlanningScenarioSession(freezeScenario(raw),policies);entry={session,binding:{identity},saved:{packet,editable:true,ready:true,authorized:true}};engine=createPlanningEditorEngine(session.original,session.sources,policies,()=>f.clock.value,session);return entry;}};
 let release,waiting;const barrier=new Promise(r=>release=r),waited=new Promise(r=>waiting=r);
 let releaseRefresh;const refreshBarrier=new Promise(r=>releaseRefresh=r);
 const client=createHybridPlanClient(registry,async(address,init={})=>{
  const req=new Request(new URL(address,origin),{...init,headers:{...init.headers,origin}}),params=new URL(req.url).searchParams;requests.push(req.method+' '+params.get('intent'));
  if(req.method==='POST'){posts.push(req.url);const response=await endpoints.POST(req);if(lostResponse)throw Error('synthetic lost HTTP response');return response;}
  if(params.get('intent')==='status'){statusRequests++;if(transientStatus&&statusRequests===1)return Response.json({error:'synthetic temporary outage'},{status:502});}
  if(params.get('intent')==='browse'&&params.get('id')!==oldId){if(holdRefresh)await refreshBarrier;if(!allowRefresh)return Response.json({error:'synthetic refresh unavailable'},{status:503});}
  return endpoints.GET(req);
 },async()=>{waiting();await barrier;});
 await client.recoverContext(context,oldId);assert(entry);entry.session=edit(engine,man);
 return {client,get entry(){return entry;},get installs(){return installs;},get submits(){return submits;},get metadataReads(){return metadataReads;},requests,posts,statusJobs,waited,release,releaseRefresh,
  editAgain(){entry.session=edit(engine,man);return entry.session;},allowRefresh(){allowRefresh=true;},revoke(){allowed=false;},endpoints,simulation};
}

test('RUNNING and transient status failures stay saving; one job completes and refreshes the stored tree and metadata',async()=>{
 const h=await setup({transientStatus:true,holdRefresh:true}),applied=h.entry.session,priorEvents=events.length;
 h.client.dispose();h.client.resumeTracking();
 await h.client.save(h.entry);assert(!h.requests.includes('GET inspect'));const saving=h.client.confirm('pilot');await h.waited;
 assert.equal(h.client.state('pilot').error,null);assert.equal(h.client.state('pilot').busy,true);assert.match(hybridPlanActivity(h.client.state('pilot'),applied.applied,false),/^Guardando/);
 await h.client.save(h.entry);await h.client.confirm('pilot');assert.equal(h.posts.length,1);
 h.release();await saving;
 assert.equal(h.client.state('pilot').busy,false);assert.equal(h.client.state('pilot').refreshing,true);assert.match(hybridPlanActivity(h.client.state('pilot'),applied.applied,false),/Guardado exitoso/);
 assert.equal(h.simulation.calls.filter(c=>c.phase==='read').length,1);assert.equal(h.installs,1);
 h.releaseRefresh();await refreshed(h);assert.equal(h.simulation.calls.filter(c=>c.phase==='read').length,2);
 const state=h.client.state('pilot');assert.equal(state.error,null);assert.equal(state.busy,false);assert.notEqual(state.plan.id,oldId);assert.equal(state.confirmation.id,state.plan.id);
 assert.equal(state.plan.updatedBy,f.user.email);assert.equal(state.plan.updatedAt,new Date(f.clock.value).toISOString());assert(hybridAppliedSaved(h.entry.session.applied,state.savedApplied));
 assert.equal(h.submits,1);assert.equal(h.posts.length,1);assert(h.metadataReads>=3);assert.equal(new Set(h.statusJobs).size,1);assert.equal(h.installs,2);
 assert(financialGraphEqual(h.entry.session,applied));const tree=buildFinancialTree(h.entry);assert.equal(tree.id,state.plan.id);assert.equal(tree.directSheets,2);assert.equal(tree.sheets,26);assert(tree.root.propagated);
 for(const gender of ['MUJER','HOMBRE'])assert(tree.root.children.find(node=>node.scope.gender===gender).propagated);
 assert.equal(events.length,priorEvents+1);assert.equal(events.at(-1).type,'inventory-annual-plan-saved');assert.equal(events.at(-1).detail.id,state.plan.id);h.client.dispose();
});

test('a lost POST response is resolved with GET status for the same job, never a second transaction',async()=>{
 const h=await setup({lostResponse:true});await h.client.save(h.entry);const task=h.client.confirm('pilot');await h.waited;assert.equal(h.client.state('pilot').error,null);h.release();await task;await refreshed(h);
 assert.equal(h.client.state('pilot').error,null);assert.equal(h.submits,1);assert.equal(h.posts.length,1);assert.equal(h.installs,2);assert.equal(new Set(h.statusJobs).size,1);h.client.dispose();
});

test('only a DONE job failure reports a save error and preserves the applied scenario',async()=>{
 const h=await setup({failure:true}),applied=h.entry.session;await h.client.save(h.entry);const task=h.client.confirm('pilot');await h.waited;
 assert.equal(h.client.state('pilot').error,null);h.release();await task;assert(h.client.state('pilot').error);assert(!h.client.state('pilot').error.includes('private SQL'));
 assert.equal(h.client.state('pilot').confirmation,null);assert.equal(h.entry.session,applied);assert.equal(h.installs,1);assert.equal(h.submits,1);assert.equal(h.posts.length,1);h.client.dispose();
});

test('a committed save with failed view refresh remains successful and can be recovered without another POST',async()=>{
 const h=await setup({refreshFailure:true}),applied=h.entry.session;await h.client.save(h.entry);const task=h.client.confirm('pilot');await h.waited;h.release();await task;await refreshed(h);
 const state=h.client.state('pilot');assert.equal(state.error,null);assert(state.lastSaved);assert.match(state.notice,/Guardado exitoso/);assert(hybridAppliedSaved(applied.applied,state.savedApplied));assert.equal(h.entry.session,applied);
 h.allowRefresh();await h.client.recover(h.entry);assert.equal(h.client.state('pilot').error,null);assert.equal(h.installs,2);assert.equal(h.submits,1);assert.equal(h.posts.length,1);h.client.dispose();
});

test('edits made while the job runs survive completion and remain marked unsaved',async()=>{
 const h=await setup();await h.client.save(h.entry);const task=h.client.confirm('pilot');await h.waited;const newer=h.editAgain();h.release();await task;
 const state=h.client.state('pilot');assert.equal(state.error,null);assert.equal(h.entry.session,newer);assert(!hybridAppliedSaved(newer.applied,state.savedApplied));assert.match(state.notice,/posteriores/);assert.equal(h.installs,1);assert.equal(h.submits,1);h.client.dispose();
});

test('edits made during background refresh are never overwritten by the saved archive',async()=>{
 const h=await setup({holdRefresh:true});await h.client.save(h.entry);const task=h.client.confirm('pilot');await h.waited;h.release();await task;
 assert.equal(h.client.state('pilot').busy,false);assert.equal(h.client.state('pilot').refreshing,true);const newer=h.editAgain();
 h.releaseRefresh();await refreshed(h);const state=h.client.state('pilot');assert.equal(state.error,null);assert.equal(h.entry.session,newer);
 assert(!hybridAppliedSaved(newer.applied,state.savedApplied));assert.equal(h.installs,1);assert.equal(h.submits,1);h.client.dispose();
});

test('selecting original data cancels only the late view installation after a successful save',async()=>{
 const h=await setup({holdRefresh:true});await h.client.save(h.entry);const task=h.client.confirm('pilot');await h.waited;h.release();await task;
 const applied=h.entry.session;h.client.original(h.entry);h.releaseRefresh();await refreshed(h);
 assert.equal(h.client.state('pilot').error,null);assert(h.client.state('pilot').lastSaved);assert.equal(h.entry.session,applied);assert.equal(h.installs,1);assert.equal(h.submits,1);h.client.dispose();
});

test('288 archived rows use three bounded result pages under the unchanged read limit',async()=>{
 const calls=[],rows=Array.from({length:288},(_,i)=>({level:'type',rowJson:JSON.stringify({index:i})}));
 const client={kind:'bigquery',createQueryJob:async query=>{assert.equal(query.maximumBytesBilled,'33554432');return[{getQueryResults:async options=>{
  calls.push(options);const start=Number(options.pageToken??0),page=rows.slice(start,start+options.maxResults);return[page,start+page.length<rows.length?{pageToken:String(start+page.length)}:null];
 }}];}};
 const backend=createHybridPlanStorageBackend({mode:'bigquery',realEnabled:()=>true,projectId:'forus-analitica-test-datalake',maximumBytesBilled:'536870912',readMaximumBytesBilled:'33554432',client});
 const result=[];for await(const row of await backend.snapshot(prepareHybridRecoveryQuery(context,'33554432')))result.push(row);
 assert.equal(result.length,288);assert.equal(calls.length,3);assert(calls.every(call=>call.maxResults===128&&call.autoPaginate===false));
});

test('the directory refresh invalidates its existing metadata cache under the same individual limit',async()=>{
 let calls=0,currentId=oldId;
 const row=()=>({brand:context.brand,className:context.className,year:2026,id:currentId,author:f.user.email,savedAt:new Date(f.clock.value).toISOString(),sheets:24,generals:1,genders:2,types:21,invalid_sheets:0,orphan_types:0,ids:1,authors:1,dates:1,missing_metadata:0});
 const read=createSavedPlanDirectory({enabled:()=>true,maximumBytesBilled:'33554432',authorize:async()=>({user:f.user,status:200}),client:{dataset:()=>({table:()=>({getMetadata:async()=>[{lastModifiedTime:'fixed-test-revision',etag:'fixed',numRows:'1'}]})}),query:async q=>{calls++;assert.equal(q.maximumBytesBilled,'33554432');return[[row()]];}}});
 const request=suffix=>new Request(origin+'/api/flujo-inventario-gtc/hybrid-plans'+suffix);
 await read(request(''));await read(request(''));assert.equal(calls,1);currentId='22222222-2222-4222-8222-222222222222';
 const refreshed=await(await read(request('?refresh=1'))).json();assert.equal(refreshed.items[0].id,currentId);await read(request(''));assert.equal(calls,2);
});
