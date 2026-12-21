// Controlled synthetic ROCKFORD finances only. Network and BigQuery are prohibited by the fixture.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Worker,isMainThread,parentPort,workerData } from 'node:worker_threads';
import { pathToFileURL } from 'node:url';
const root=workerData?.root??process.cwd(),load=p=>import(pathToFileURL(root+'/'+p));
if(!isMainThread){
 await load('tests/fixtures/hybrid-normal-sources.mjs');
 globalThis.self={postMessage:(value,options)=>parentPort.postMessage(value,options?.transfer)};
 await load('components/menus/flujo-inventario-gtc/compartido/planning-scenario-editor.worker.ts');
 parentPort.on('message',data=>globalThis.self.onmessage({data}));
}else{
 const {contexts,syntheticCompleteNormalSources,forbiddenCalls,sha}=await load('tests/fixtures/hybrid-normal-sources.mjs');
 const {accessScope}=await load('lib/compartido/company-policy.ts');
 const {gtcValue}=await load('lib/menus/flujo-inventario-gtc/compartido/gtc-catalog.ts');
 const {createHybridNormalSourceFactory}=await load('lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-normal-sources.ts');
 const {createHybridTrustedOriginalResolver,createHybridSessionOriginalRegistry}=await load('lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-server-originals.ts');
 const {createHybridPlanEndpoints}=await load('lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-endpoints.ts');
 const {createHybridPlanClient}=await load('components/menus/flujo-inventario-gtc/compartido/planning-hybrid-plan-client.ts');
 const {createPlanningRuntimeRegistry,planningRuntimeEntryCurrent}=await load('components/menus/flujo-inventario-gtc/compartido/planning-scenario-runtime.ts');
 const {createPlanningRuntimeEditor}=await load('components/menus/flujo-inventario-gtc/compartido/planning-scenario-editor.ts');
 const {createPlanningEditorEngine}=await load('components/menus/flujo-inventario-gtc/compartido/planning-scenario-editor-engine.ts');
 const {prepareHybridPlanPersistence,restoreHybridPlanPersistence}=await load('lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-persistence.ts');
 const {validateHybridSaveCheckpoint}=await load('lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-save-coordinator.ts');
 const {decodeHybridBrowserRecovery}=await load('lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-browser.ts');
 const {localBackend}=await load('lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-save.fixtures.mjs');
 const {financialGraphEqual}=await load('components/menus/flujo-inventario-gtc/compartido/planning-scenario-financial-integrity.ts');
 const {withHybridRoyaltyCheckpoint}=await load('components/menus/flujo-inventario-gtc/compartido/hybrid-royalty-snapshot.ts');
 const {freezeScenario}=await load('components/menus/flujo-inventario-gtc/compartido/planning-scenario-model.ts');
 const context={brand:'ROCKFORD',className:'CALZADO',year:2026};contexts.push(context);
 const f=await syntheticCompleteNormalSources(context),scope=sha(accessScope(f.user)),identity={model:'hybrid',permissionScope:scope};
 const origin='http://unit.invalid',url=origin+'/api/flujo-inventario-gtc/hybrid-plan?'+new URLSearchParams({...context,year:'2026'});
 const source=createHybridNormalSourceFactory({get:f.get,authorize:f.authorize,now:()=>f.clock.value});
 const baseline=await createHybridTrustedOriginalResolver({sources:source,now:()=>f.clock.value})(context,scope,f.user,new Request(url));
 const woman={kind:'type',gender:'MUJER',type:'BOTIN'},man={kind:'type',gender:'HOMBRE',type:'ZAPATILLA'};
 const point=(session,s)=>session.applied.commercial.commerce.months[11].groups.find(g=>g.gender===s.gender&&g.type===s.type);
 const cell=s=>({key:JSON.stringify(s),scope:s,month:12,field:'sales'});
 const initial=createPlanningEditorEngine(baseline.session.original,baseline.session.sources,baseline.policies,()=>f.clock.value);
 const priorValue=point(baseline.session,woman).sales+1;
 assert.equal(initial.run({kind:'commit',cell:cell(woman),text:String(priorValue)}).error,null);
 assert.equal(initial.run({kind:'apply',sources:baseline.session.sources}).error,null);
 const saved=withHybridRoyaltyCheckpoint(initial.getSession(),baseline.session.hybridRoyalty),id='1f089443-b6bc-421e-ad18-0b1de32a4b62';
 const plan=prepareHybridPlanPersistence(saved,{id,updatedAt:new Date(f.clock.value).toISOString(),updatedBy:f.user.email,identity});
 // The capture has expired; recovery must never call a current-source reader.
 f.clock.value+=86400000;
 const request=(suffix='')=>new Request(url+suffix,{headers:{'X-Hybrid-Transport':'checkpoint-gzip-v1'}});
 function setup(policies=baseline.policies){
  let currentUser=f.user,sourceCalls=0;
  const pins=createHybridSessionOriginalRegistry({original:async()=>{sourceCalls++;throw Error('No current financial sources permitted');},now:()=>f.clock.value});
  const storage=localBackend(plan.tables),deps={mode:'local-simulation',origin,backend:storage.backend,projectId:'forus-analitica-test-datalake',maximumBytesBilled:'536870912',readMaximumBytesBilled:'33554432',
   now:()=>f.clock.value,policies,authorize:async()=>({user:currentUser,permissionScope:scope,status:currentUser?200:403}),
   originalMode:'session-capture',original:pins.resolve,revalidateOriginal:pins.resolve,currentOriginal:async()=>{sourceCalls++;throw Error('No current sources');},
   registerRecoveredOriginals:async p=>pins.registerRecovered(context,scope,currentUser,p.archive.checkpoint,p.archive.checkpoint.applied.financial?.policies??policies)};
  return {pins,storage,deps,endpoints:createHybridPlanEndpoints(deps),sourceCalls:()=>sourceCalls,setUser:u=>currentUser=u};
 }
 test.afterEach(()=>assert.equal(forbiddenCalls(),0));

 test('selector, explorer and tree resume archived originals; actual Worker edits another branch and saves exactly in simulated storage',{timeout:90000},async()=>{
  const x=setup(),threads=[],requests=[];
  const makeEditor=(entry,policies,notify,_worker,isCurrent,retain)=>{
   const w=new Worker(new URL(import.meta.url),{workerData:{root},execArgv:['--experimental-strip-types']});threads.push(w);
   const adapter={onmessage:null,onerror:null,postMessage:v=>w.postMessage(v),terminate:()=>{void w.terminate();}};
   w.on('message',data=>adapter.onmessage?.({data}));w.on('error',error=>adapter.onerror?.({message:error.message}));
   return createPlanningRuntimeEditor(entry,policies,notify,()=>adapter,isCurrent,retain);
  };
  const registry=createPlanningRuntimeRegistry(undefined,identity,makeEditor,()=>f.clock.value,()=>false);
  let lastPost;
  const client=createHybridPlanClient(registry,async(address,init={})=>{
   const req=new Request(new URL(address,origin),{...init,headers:{...init.headers,origin}});requests.push(req.method+' '+new URL(req.url).search);
   if(req.method==='POST'){lastPost={address,init};return x.endpoints.POST(req);}return x.endpoints.GET(req);
  });
  try{
   // Normal selector does not provide an ID; explorer does. Both use the same archived session.
   const automatic={session:baseline.session};
   await client.recover(automatic);let entry=registry.saved(registry.contextKey(context));assert(entry?.saved.editable);
   assert.equal(client.state(registry.contextKey(context)).error,null);
   entry=await client.recoverContext(context,id);assert(entry?.saved.editable);assert(planningRuntimeEntryCurrent(entry,f.clock.value));
   assert.equal(entry.saved.packet.recovery.sourceState,'archived');assert.equal(entry.validity,undefined);
   assert(financialGraphEqual(entry.session,saved));assert.equal(point(entry.session,woman).sales,priorValue);
   const previousToken=client.originalState(entry).descriptor.token;
   await client.recover(entry);entry=registry.saved(registry.contextKey(context));
   await client.registerOriginal(entry);const registration=client.originalState(entry).descriptor;assert(registration);assert.notEqual(registration.token,previousToken);
   assert.equal(registration.capturedAt,saved.original.inventory.source.snapshot.fetchedAt);
   const beforeNavigation=requests.length;
   for(const s of [woman,man])registry.read(entry,{...context,collection:'__GTC_ALL__',gender:gtcValue(s.gender),type:gtcValue(s.type)});
   assert.equal(requests.length,beforeNavigation,'tree navigation must use the recovered in-memory plan');
   const editor=registry.editor(entry),old=point(entry.session,man).sales,priorOperations=entry.session.applied.commercial.operations;
   editor.text(cell(man),String(old+1),String(old));assert.equal(await editor.commit(cell(man)),true,editor.snapshot().error);
   assert.equal(await editor.apply(),true,editor.snapshot().error);
   assert.equal(point(entry.session,woman).sales,priorValue);assert.equal(point(entry.session,man).sales,old+1);
   assert.equal(entry.session.applied.commercial.commerce.months[11].general.sales,saved.applied.commercial.commerce.months[11].general.sales+1);
   for(const operation of priorOperations)assert(entry.session.applied.commercial.operations.some(o=>financialGraphEqual(o,operation)));
   assert.equal(entry.session.key,saved.key);assert(financialGraphEqual(entry.session.original,saved.original));
   assert(financialGraphEqual(entry.session.hybridRoyalty,saved.hybridRoyalty));assert.equal(entry.session.applied.version,2);
   const held=entry.session.applied;
   editor.text(cell(man),String(old+2),String(old+1));assert.equal(await editor.commit(cell(man)),true);assert.equal(await editor.discard(),true);assert(financialGraphEqual(entry.session.applied,held));
   assert.equal(await editor.restore(cell(man)),true,editor.snapshot().error);assert.equal(await editor.discard(),true);assert(financialGraphEqual(entry.session.applied,held));
   assert.equal(client.originalState(entry).descriptor,registration);
   await client.save(entry);assert.equal(client.state(registry.contextKey(context)).replacement.id,id);
   await client.confirm(registry.contextKey(context));assert.equal(client.state(registry.contextKey(context)).error,null);assert.equal(x.storage.calls,1);
   const actual=prepareHybridPlanPersistence(entry.session,{id:'11111111-1111-4111-8111-111111111111',updatedAt:new Date(f.clock.value).toISOString(),updatedBy:f.user.email,identity});
   assert.equal(Object.values(x.storage.state).flat().length,Object.values(actual.tables).flat().length);
   const recovered=restoreHybridPlanPersistence({...actual,tables:x.storage.state},{...context,identity}).checkpoint;
   assert(financialGraphEqual(recovered,entry.session),Object.keys(recovered).filter(k=>!financialGraphEqual(recovered[k],entry.session[k])).join(','));assert.equal(x.sourceCalls(),0);
   x.setUser(null);const denied=await x.endpoints.POST(new Request(new URL(lastPost.address,origin),{...lastPost.init,headers:{...lastPost.init.headers,origin}}));assert.equal(denied.status,403);assert.equal(x.storage.calls,1);
   registry.denySaved(registry.contextKey(context),'Synthetic corporate permission revoked');assert(!planningRuntimeEntryCurrent(entry));
   assert.equal(await editor.apply(),false);assert(financialGraphEqual(entry.session.applied,held));
  }finally{registry.dispose();await Promise.all(threads.map(t=>t.terminate()));}
 });

 test('readonly corporate role and incompatible policies cannot enable the recovered editor',async()=>{
  const x=setup();x.setUser({...f.user,role:'EJECUTIVO COMERCIAL'});
  let r=await decodeHybridBrowserRecovery(await x.endpoints.GET(request('&intent=browse&id='+id)));
  assert.equal(r.packet.recovery.editable,false);assert(r.packet.recovery.reasons.includes('read-only-role'));assert.equal(r.packet.recovery.originals,undefined);
  const y=setup({...baseline.policies,version:99});r=await decodeHybridBrowserRecovery(await y.endpoints.GET(request()));
  assert.equal(r.packet.recovery.editable,false);assert(r.packet.recovery.reasons.includes('policies-changed'));assert.equal(y.sourceCalls(),0);
 });

 test('unverified, tampered or incomplete archives never become trusted originals',async()=>{
  const x=setup();assert.throws(()=>x.pins.registerRecovered(context,scope,f.user,freezeScenario(structuredClone(saved)),baseline.policies));
  const altered=structuredClone(plan.tables);altered.general[0].VENTA_NETA++;
  const backend=localBackend(altered);let accepted=0;
  const endpoints=createHybridPlanEndpoints({...x.deps,backend:backend.backend,registerRecoveredOriginals:async()=>{accepted++;throw Error('must not register');}});
  assert.equal((await endpoints.GET(request())).status,409);assert.equal(accepted,0);
  const incomplete=createHybridPlanEndpoints({...x.deps,backend:localBackend({...plan.tables,type:[]}).backend});
  assert.equal((await incomplete.GET(request())).status,409);
 });

 test('mixed expected IDs cannot replace the coordinated current save',async()=>{
  const x=setup();
  const expected=(await decodeHybridBrowserRecovery(await x.endpoints.GET(request()))).packet.expected;
  expected.type={...expected.type,id:'96915c95-a95d-4179-ba36-057601191894'};
  const response=await x.endpoints.POST(new Request(url,{method:'POST',headers:{origin,'X-Hybrid-Transport':'checkpoint-gzip-v1','X-Hybrid-Expected':btoa(JSON.stringify(expected)),'Idempotency-Key':crypto.randomUUID()},body:'not decoded'}));
  assert.equal(response.status,409);assert.equal(x.storage.calls,0);assert.equal(x.sourceCalls(),0);
 });

 test('a missing server registration is reported without silently preparing current financial sources',async()=>{
  const x=setup(),r=await decodeHybridBrowserRecovery(await x.endpoints.GET(request()));
  const token=r.packet.recovery.originals.token,empty=createHybridSessionOriginalRegistry({original:async()=>{throw Error('no refresh');}});
  await assert.rejects(empty.resolve(context,scope,f.user,new Request(url,{headers:{'X-Hybrid-Original-Session':token}})),e=>e.code==='session-original-unavailable');
  const entry={binding:{identity},session:r.checkpoint,saved:{editable:true,packet:{recovery:{}}}};
  const client=createHybridPlanClient({contextKey:()=> 'missing'},async()=>{throw Error('no network fallback');});
  await client.registerOriginal(entry);assert.match(client.originalState(entry).error,/no quedaron registrados/);assert.equal(x.sourceCalls(),0);
 });
}
