// Synthetic ROCKFORD only. The established fixture prohibits network and BigQuery calls.
import test from 'node:test';
import assert from 'node:assert/strict';
import {contexts,syntheticCompleteNormalSources,forbiddenCalls,sha} from './fixtures/hybrid-normal-sources.mjs';
const {accessScope}=await import('../lib/compartido/company-policy.ts');
const {createHybridNormalSourceFactory}=await import('../lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-normal-sources.ts');
const {createHybridTrustedOriginalResolver,createHybridSessionOriginalRegistry}=await import('../lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-server-originals.ts');
const {createHybridPlanEndpoints}=await import('../lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-endpoints.ts');
const {createHybridPlanClient}=await import('../components/menus/flujo-inventario-gtc/compartido/planning-hybrid-plan-client.ts');
const {createPlanningEditorEngine}=await import('../components/menus/flujo-inventario-gtc/compartido/planning-scenario-editor-engine.ts');
const {recoverPlanningScenarioSession}=await import('../components/menus/flujo-inventario-gtc/compartido/planning-scenario-recovery.ts');
const {withHybridRoyaltyCheckpoint}=await import('../components/menus/flujo-inventario-gtc/compartido/hybrid-royalty-snapshot.ts');
const {freezeScenario}=await import('../components/menus/flujo-inventario-gtc/compartido/planning-scenario-model.ts');
const {financialGraphEqual}=await import('../components/menus/flujo-inventario-gtc/compartido/planning-scenario-financial-integrity.ts');
const {encodeHybridBrowserCheckpoint,browserArchiveHash}=await import('../lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-browser.ts');
const {prepareHybridPlanPersistence,restoreHybridPlanPersistence}=await import('../lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-persistence.ts');
const {localBackend}=await import('../lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-save.fixtures.mjs');

const context={brand:'ROCKFORD',className:'CALZADO',year:2026};contexts.push(context);
const f=await syntheticCompleteNormalSources(context),permissionScope=sha(accessScope(f.user)),identity={model:'hybrid',permissionScope};
const origin='http://unit.invalid',url=origin+'/api/flujo-inventario-gtc/hybrid-plan?'+new URLSearchParams({...context,year:'2026'});
const source=createHybridNormalSourceFactory({get:f.get,authorize:f.authorize,now:()=>f.clock.value});
const baseline=await createHybridTrustedOriginalResolver({sources:source,now:()=>f.clock.value})(context,permissionScope,f.user,new Request(url));
const policies=baseline.policies,woman={kind:'type',gender:'MUJER',type:'BOTIN'},man={kind:'type',gender:'HOMBRE',type:'ZAPATILLA'};
const cell=scope=>({key:JSON.stringify(scope),scope,month:12,field:'sales'});
const point=(s,scope)=>s.applied.commercial.commerce.months[11].groups.find(g=>g.gender===scope.gender&&g.type===scope.type);
const initial=createPlanningEditorEngine(baseline.session.original,baseline.session.sources,policies,()=>f.clock.value);
assert.equal(initial.run({kind:'commit',cell:cell(woman),text:String(point(baseline.session,woman).sales+1)}).error,null);
assert.equal(initial.run({kind:'apply',sources:baseline.session.sources}).error,null);
const saved=withHybridRoyaltyCheckpoint(initial.getSession(),baseline.session.hybridRoyalty),id='1f089443-b6bc-421e-ad18-0b1de32a4b62';
const metadata={id,updatedAt:new Date(f.clock.value).toISOString(),updatedBy:f.user.email,identity};
const plan=prepareHybridPlanPersistence(saved,metadata);
f.clock.value+=86400000;

function setup(){
 const storage=localBackend(plan.tables);let pins,endpoints,currentUser=f.user,sourceCalls=0,reads=0,posts=0,resetAfterCapture=false,lastPost,failNextPost=false;
 const makePins=()=>createHybridSessionOriginalRegistry({original:async()=>{sourceCalls++;throw Error('Current financial sources prohibited');},now:()=>f.clock.value});
 const authorize=async()=>({user:currentUser,permissionScope,status:currentUser?200:403});
 const deps={mode:'local-simulation',origin,projectId:'forus-analitica-test-datalake',maximumBytesBilled:'536870912',readMaximumBytesBilled:'33554432',policies,
  originalMode:'session-capture',now:()=>f.clock.value,authorize:async()=>{
   if(resetAfterCapture===2){pins=makePins();resetAfterCapture=false;}return authorize();
  },backend:{...storage.backend,snapshot:async query=>{reads++;assert.equal(query.maximumBytesBilled,'33554432');return storage.backend.snapshot(query);}},
  original:(...args)=>pins.resolve(...args),revalidateOriginal:(...args)=>pins.resolve(...args),
  registerRecoveredOriginals:async(p,request)=>{
   const a=await authorize(),capture=pins.registerRecovered(context,a.permissionScope,a.user,p.archive.checkpoint,policies);
   if(resetAfterCapture===true&&request.method==='POST')resetAfterCapture=2;return capture;
  }};
 const reset=()=>{pins=makePins();endpoints=createHybridPlanEndpoints(deps);};reset();
 function browser(){
  let entry,engine,installs=0;
  const editor={snapshot:()=>({pending:!!entry.session.draft}),archive:async(version,royalty)=>{
   const bytes=await encodeHybridBrowserCheckpoint(withHybridRoyaltyCheckpoint(entry.session,royalty));return{version,bytes,digest:await browserArchiveHash(bytes)};
  }};
  const registry={contextKey:()=> 'pilot',pendingEditor:()=>null,saved:()=>entry,selectSaved(){},existingEditor:()=>editor,editor:()=>editor,
   async installSaved(raw,packet,accept){assert(accept());installs++;const session=recoverPlanningScenarioSession(freezeScenario(raw),policies);
    entry={session,binding:{identity},saved:{packet,editable:packet.recovery.editable,ready:true,authorized:true}};
    engine=createPlanningEditorEngine(session.original,session.sources,policies,()=>f.clock.value,session);return entry;}};
  const client=createHybridPlanClient(registry,async(address,init={})=>{
   const request=new Request(new URL(address,origin),{...init,headers:{...init.headers,origin}});
   if(request.method==='POST'){
    posts++;lastPost={address:new URL(address,origin).href,init:{...init,headers:{...init.headers,origin}}};
    if(failNextPost){failNextPost=false;return Response.json({code:'session-original-unavailable',error:'Synthetic reference loss'},{status:409});}
    return endpoints.POST(request);
   }return endpoints.GET(request);
  });
  return {client,get entry(){return entry;},get installs(){return installs;},async recover(){assert(await client.recoverContext(context,id));},
   edit(scope=man){const value=point(entry.session,scope).sales+1;let r=engine.run({kind:'commit',cell:cell(scope),text:String(value)});assert.equal(r.error,null);
    r=engine.run({kind:'apply',sources:entry.session.sources});assert.equal(r.error,null);entry.session=r.session;return r.session;}};
 }
 return {storage,browser,reset,get reads(){return reads;},get posts(){return posts;},get sources(){return sourceCalls;},get lastPost(){return lastPost;},get endpoints(){return endpoints;},
  invalidateDuringSave(){resetAfterCapture=true;},failPost(){failNextPost=true;},revoke(){currentUser=null;},
  replace(nextId=id){const changed=prepareHybridPlanPersistence(saved,{...metadata,id:nextId,updatedAt:new Date(f.clock.value).toISOString()});for(const l of ['general','gender','type'])storage.state[l]=structuredClone(changed.tables[l]);}};
}
test.afterEach(()=>assert.equal(forbiddenCalls(),0));
const refreshed=async b=>{if(b.client.state('pilot').refreshing)await new Promise(resolve=>{const stop=b.client.subscribe(()=>{if(!b.client.state('pilot').refreshing){stop();resolve();}});});};

test('lost references fall back only during POST and preserve the applied scenario through validation',async()=>{
 const x=setup(),b=x.browser();await b.recover();const applied=b.edit(),oldToken=b.client.originalState(b.entry).descriptor.token;
 x.reset();await b.client.save(b.entry);assert.equal(b.client.state('pilot').error,null);
 assert.equal(b.client.originalState(b.entry).descriptor.token,oldToken);assert.equal(b.entry.session,applied);assert.equal(b.installs,1);assert.equal(x.reads,1);
 x.reset();x.invalidateDuringSave();await b.client.confirm('pilot');await refreshed(b);assert.equal(b.client.state('pilot').error,null);assert.equal(x.storage.calls,1);
 assert(financialGraphEqual(b.entry.session,applied));assert.equal(b.installs,2);assert.equal(x.reads,3);assert.equal(x.sources,0);
 const compact={...plan,tables:x.storage.state};const restored=restoreHybridPlanPersistence(compact,{...context,identity}).checkpoint;
 assert(financialGraphEqual(restored,applied));assert.equal(point(restored,woman).sales,point(saved,woman).sales);
 const post=x.lastPost;x.reset();const retry=await x.endpoints.POST(new Request(post.address,post.init));
 assert.equal(retry.status,200,await retry.clone().text());assert.equal((await retry.json()).reused,true);assert.equal(x.storage.calls,1);assert.equal(x.sources,0);
});

test('two independent sessions tolerate token replacement; a stale second replacement is rejected',async()=>{
 const x=setup(),a=x.browser(),b=x.browser();await a.recover();await b.recover();const appliedA=a.edit(),appliedB=b.edit(woman);
 await a.client.save(a.entry);const tokenA=a.client.originalState(a.entry).descriptor.token;
 await b.client.save(b.entry);assert.notEqual(tokenA,b.client.originalState(b.entry).descriptor.token);
 await a.client.confirm('pilot');await refreshed(a);assert.equal(a.client.state('pilot').error,null);assert.equal(x.storage.calls,1);
 await b.client.confirm('pilot');assert(b.client.state('pilot').error);assert.equal(x.storage.calls,1);
 assert(financialGraphEqual(a.entry.session,appliedA));assert.equal(b.entry.session,appliedB);assert.equal(a.installs,2);assert.equal(b.installs,1);assert.equal(x.sources,0);
});

test('a changed ID or changed stored heads rejects renewal without losing unsaved modifications',async()=>{
 for(const replacement of [id,'22222222-2222-4222-8222-222222222222']){
  const x=setup(),b=x.browser();await b.recover();const applied=b.edit();x.reset();x.replace(replacement);
  await b.client.save(b.entry);assert.equal(b.client.state('pilot').error,null);await b.client.confirm('pilot');assert(b.client.state('pilot').error);assert.equal(b.entry.session,applied);assert.equal(b.installs,1);
  assert.equal(x.storage.calls,0);assert.equal(x.posts,1);assert.equal(x.sources,0);
 }
});

test('a browser whose previous error cleared its token renews only that reference on retry',async()=>{
 const x=setup(),b=x.browser();await b.recover();const applied=b.edit();await b.client.save(b.entry);x.failPost();await b.client.confirm('pilot');
 assert.equal(b.client.originalState(b.entry).descriptor,undefined);assert(b.client.state('pilot').error);
 x.reset();await b.client.save(b.entry);assert.equal(b.client.state('pilot').error,null);await b.client.confirm('pilot');
 await refreshed(b);assert.equal(b.client.state('pilot').error,null);assert(financialGraphEqual(b.entry.session,applied));assert.equal(b.installs,2);assert.equal(x.storage.calls,1);assert.equal(x.sources,0);
});

test('revoked access, incomplete archives and arbitrary browser originals cannot acquire renewed trust',async()=>{
 for(const kind of ['permissions','partial','original']){
  const x=setup(),b=x.browser();await b.recover();let applied=b.edit();if(kind!=='original')x.reset();
  if(kind==='permissions')x.revoke();
  if(kind==='partial')x.storage.state.type=[];
  if(kind==='original'){const forged=structuredClone(applied);forged.original.inventory.originals.scopes[0].months[0].closing++;b.entry.session=freezeScenario(forged);applied=b.entry.session;}
  await b.client.save(b.entry);await b.client.confirm('pilot');assert(b.client.state('pilot').error||b.client.originalState(b.entry).error);
  assert.equal(b.entry.session,applied);assert.equal(b.installs,1);assert.equal(x.storage.calls,0);assert.equal(x.sources,0);
 }
});
