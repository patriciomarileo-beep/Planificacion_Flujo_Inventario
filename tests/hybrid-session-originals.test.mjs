import test from 'node:test';
import assert from 'node:assert/strict';
import { contexts, syntheticCompleteNormalSources, forbiddenCalls, sha } from './fixtures/hybrid-normal-sources.mjs';
import { accessScope } from '../lib/compartido/company-policy.ts';
import { createHybridNormalSourceFactory } from '../lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-normal-sources.ts';
import { createHybridTrustedOriginalResolver, createHybridSessionOriginalRegistry } from '../lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-server-originals.ts';
import { hybridBoundOriginal, hybridComparableOriginalContent } from '../components/menus/flujo-inventario-gtc/compartido/planning-hybrid-saved-identity.ts';
import { scenarioCanonical } from '../components/menus/flujo-inventario-gtc/compartido/planning-scenario-model.ts';
import { createPlanningEditorEngine } from '../components/menus/flujo-inventario-gtc/compartido/planning-scenario-editor-engine.ts';
import { withHybridRoyaltyCheckpoint } from '../components/menus/flujo-inventario-gtc/compartido/hybrid-royalty-snapshot.ts';
import { financialGraphEqual } from '../components/menus/flujo-inventario-gtc/compartido/planning-scenario-financial-integrity.ts';
import { createHybridPlanClient } from '../components/menus/flujo-inventario-gtc/compartido/planning-hybrid-plan-client.ts';
import { createHybridPlanEndpoints } from '../lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-endpoints.ts';
import { encodeHybridBrowserCheckpoint, browserArchiveHash, decodeHybridBrowserRecovery } from '../lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-browser.ts';
import { prepareHybridPlanPersistence } from '../lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-persistence.ts';
import { validateHybridSaveCheckpoint } from '../lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-save-coordinator.ts';
import { localBackend } from '../lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-save.fixtures.mjs';

// SYNTHETIC ONLY: reuse the established controlled generator, recontextualized to the pilot.
// No live financial replies, existing plans, real user sessions or BigQuery calls are touched.
const context={brand:'ROCKFORD',className:'CALZADO',year:2026};contexts.push(context);
const f=await syntheticCompleteNormalSources(context),scope=sha(accessScope(f.user)),origin='http://unit.invalid';
const baseUrl=origin+'/api/flujo-inventario-gtc/hybrid-plan?'+new URLSearchParams({brand:context.brand,className:context.className,year:'2026'});
const request=(headers={},intent)=>new Request(baseUrl+(intent?'&intent='+intent:''),{headers});
const sourceFactory=createHybridNormalSourceFactory({get:f.get,authorize:f.authorize,now:()=>f.clock.value});
const liveResolver=createHybridTrustedOriginalResolver({sources:sourceFactory,now:()=>f.clock.value});
const baseline=await liveResolver(context,scope,f.user,request()),captureTime=f.clock.value;
const fingerprint=sha(scenarioCanonical(hybridComparableOriginalContent(hybridBoundOriginal(baseline.session.original))));
const oldId='96915c95-a95d-4179-ba36-057601191894';
const oldPlan=prepareHybridPlanPersistence(baseline.session,{id:oldId,updatedAt:new Date(captureTime).toISOString(),updatedBy:f.user.email,identity:{model:'hybrid',permissionScope:scope}});
function pins(){let builds=0;const store=createHybridSessionOriginalRegistry({original:async()=>{builds++;return baseline;},now:()=>captureTime});return {store,builds:()=>builds};}
test.afterEach(()=>assert.equal(forbiddenCalls(),0));

test('registration retains the same trusted original and shares a reference without refreshing sources',async()=>{
 const p=pins(),first=await p.store.register(context,scope,f.user,fingerprint,request());
 const second=await p.store.register(context,scope,f.user,fingerprint,request());assert.equal(first,second);assert.equal(p.builds(),1);
 const resolved=await p.store.resolve(context,scope,f.user,request({'X-Hybrid-Original-Session':first.token}));assert.equal(resolved,baseline);assert.equal(resolved.session.original,baseline.session.original);
 assert.equal(first.capturedAt,baseline.session.original.inventory.source.snapshot.fetchedAt);assert.deepEqual(first.revisions,baseline.session.sources.revisions);assert.equal(first.royalty,baseline.session.hybridRoyalty);
});

test('an arbitrary browser fingerprint or detached unregistered original cannot acquire trust',async()=>{
 const p=pins();await assert.rejects(p.store.register(context,scope,f.user,'a'.repeat(64),request()),e=>e.code==='session-original-mismatch');
 const detached=createHybridSessionOriginalRegistry({original:async()=>({...baseline,session:structuredClone(baseline.session)}),now:()=>captureTime});
 await assert.rejects(detached.register(context,scope,f.user,fingerprint,request()),e=>e.code==='session-original-unavailable');
});

test('missing registrations, restart, other contexts and revoked permissions reject without substituting new originals',async()=>{
 const p=pins(),ref=await p.store.register(context,scope,f.user,fingerprint,request()),token=request({'X-Hybrid-Original-Session':ref.token});
 const empty=pins();await assert.rejects(empty.store.resolve(context,scope,f.user,token),e=>e.code==='session-original-unavailable');assert.equal(empty.builds(),0);
 await assert.rejects(p.store.resolve({...context,className:'VESTUARIO'},scope,f.user,token),e=>e.code==='session-original-unavailable');
 await assert.rejects(p.store.resolve(context,scope,{...f.user,allowedBrands:[]},token),e=>e.status===403);
 await assert.rejects(p.store.resolve(context,scope,f.user,request({'X-Hybrid-Original-Session':'invalid'})),e=>e.code==='session-original-unavailable');assert.equal(p.builds(),1);
});

test('concurrent equivalent registrations use one immutable server preparation',async()=>{
 let release,builds=0;const barrier=new Promise(resolve=>release=resolve);
 const store=createHybridSessionOriginalRegistry({original:async()=>{builds++;await barrier;return baseline;},now:()=>captureTime});
 const a=store.register(context,scope,f.user,fingerprint,request()),b=store.register(context,scope,f.user,fingerprint,request());release();
 const [first,second]=await Promise.all([a,b]);assert.equal(first.token,second.token);assert.equal(builds,1);
});

function endpointFixture(){
 const pinned=pins(),storage=localBackend(oldPlan.tables);let currentUser=f.user,currentLoads=0;
 const authorize=async()=>({user:currentUser,permissionScope:sha(accessScope(currentUser)),status:200});
 const deps={mode:'local-simulation',origin,backend:storage.backend,projectId:'forus-analitica-test-datalake',maximumBytesBilled:'536870912',readMaximumBytesBilled:'33554432',
  now:()=>f.clock.value,policies:baseline.policies,authorize,expectedPreviousId:oldId,originalMode:'session-capture',original:pinned.store.resolve,revalidateOriginal:pinned.store.resolve,
  currentOriginal:async()=>{currentLoads++;return null;},registerOriginals:async req=>{const a=await authorize();return pinned.store.register(context,a.permissionScope,a.user,req.headers.get('x-hybrid-original-fingerprint')??'',req);}};
 return {pinned,storage,deps,endpoints:createHybridPlanEndpoints(deps),currentLoads:()=>currentLoads,setUser:u=>currentUser=u};
}

test('applied capture saves after source expiry, preserves replacement/idempotency protections and recovers exactly',async()=>{
 const x=endpointFixture(),engine=createPlanningEditorEngine(baseline.session.original,baseline.session.sources,baseline.policies,()=>captureTime);
 const group=baseline.session.original.commerce.months[11].groups.find(g=>g.gender==='MUJER'&&g.type==='BOTIN');
 let change=engine.run({kind:'commit',cell:{key:'pilot-sale',scope:{kind:'type',gender:'MUJER',type:'BOTIN'},month:12,field:'sales'},text:String(group.sales+1)});assert.equal(change.error,null);
 change=engine.run({kind:'apply',sources:baseline.session.sources});assert.equal(change.error,null);const applied=change.session;
 const entry={binding:{identity:{model:'hybrid',permissionScope:scope}},session:applied,validity:baseline.validity,sourceConflict:null};
 let pending=false;const editor={snapshot:()=>({pending}),archive:async(version,royalty)=>{const bytes=await encodeHybridBrowserCheckpoint(withHybridRoyaltyCheckpoint(applied,royalty));return{version,bytes,digest:await browserArchiveHash(bytes)};}};
 const reg={contextKey:()=> 'pilot',existingEditor:()=>editor,editor:()=>editor};const posts=[];
 const client=createHybridPlanClient(reg,async(url,init={})=>{const req=new Request(new URL(url,origin),{...init,headers:{...init.headers,origin}});if(req.method==='POST'){posts.push({url:new URL(url,origin).href,init});return x.endpoints.POST(req);}return x.endpoints.GET(req);});
 await client.registerOriginal(entry);assert(client.originalState(entry).descriptor);assert.equal(x.pinned.builds(),1);
 f.clock.value=captureTime+3600000;entry.sourceConflict='Synthetic source revision updated after planning';
 pending=true;await client.save(entry);assert.match(client.state('pilot').error,/Aplica/);assert.equal(posts.length,0);pending=false;
 await client.save(entry);assert.equal(client.state('pilot').replacement.id,oldId);await client.confirm('pilot');
 assert.equal(client.state('pilot').error,null);assert.equal(x.storage.calls,1);assert.equal(posts.length,1);assert.equal(x.pinned.builds(),1);assert.equal(x.currentLoads(),0);assert.equal(entry.session,applied);
 const expected=withHybridRoyaltyCheckpoint(applied,baseline.session.hybridRoyalty);
 const response=await x.endpoints.GET(request({'X-Hybrid-Transport':'checkpoint-gzip-v1'}));assert.equal(response.status,200);
 const restored=await decodeHybridBrowserRecovery(response);assert(financialGraphEqual(restored.checkpoint,expected));
 assert.deepEqual(restored.checkpoint.sources.revisions,baseline.session.sources.revisions);assert.equal(restored.checkpoint.original.inventory.source.snapshot.fetchedAt,baseline.session.original.inventory.source.snapshot.fetchedAt);
 const post=posts[0],repeat=await x.endpoints.POST(new Request(post.url,{...post.init,headers:{...post.init.headers,origin}}));assert.equal(repeat.status,200);assert.equal((await repeat.json()).reused,true);assert.equal(x.storage.calls,1);
 const stale=await x.endpoints.POST(new Request(post.url,{...post.init,headers:{...post.init.headers,origin,'Idempotency-Key':crypto.randomUUID()}}));assert.equal(stale.status,409);assert.equal(x.storage.calls,1);
 x.setUser({...f.user,allowedBrands:[]});const denied=await x.endpoints.POST(new Request(post.url,{...post.init,headers:{...post.init.headers,origin}}));assert.equal(denied.status,403);assert.equal(x.storage.calls,1);
 f.clock.value=captureTime;
});

test('the real POST remains closed independently of registration and recovery',async()=>{
 const x=endpointFixture(),blocked=createHybridPlanEndpoints({...x.deps,mode:'bigquery',realEnabled:()=>false,readEnabled:()=>true,backend:{...x.storage.backend,kind:'bigquery'}});
 const registration=await blocked.GET(request({'X-Hybrid-Original-Fingerprint':fingerprint},'originals'));assert.equal(registration.status,200);
 const response=await blocked.POST(new Request(baseUrl,{method:'POST',headers:{origin},body:'must-not-be-decoded'}));assert.equal(response.status,423);assert.equal(x.storage.calls,0);
});

test('saving without a registration never invokes a source preparation or sends a POST',async()=>{
 let requests=0;const entry={binding:{identity:{model:'hybrid'}},session:baseline.session};
 const client=createHybridPlanClient({contextKey:()=> 'missing',existingEditor:()=>null},async()=>{requests++;throw Error('must not fetch');});
 await client.save(entry);assert.match(client.state('missing').error,/registrados/);assert.equal(requests,0);assert.equal(entry.session,baseline.session);
 const tampered=structuredClone(baseline.session);tampered.original.inventory.originals.scopes[0].months[0].closing++;
 assert.throws(()=>validateHybridSaveCheckpoint(tampered,baseline.session,baseline.policies));
});
