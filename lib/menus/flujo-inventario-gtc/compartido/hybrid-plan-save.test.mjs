import test from 'node:test';
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {prepared,original,engine,commit,type,gender} from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-hybrid-financial-calendar.fixtures.mjs';
const {prepareHybridPlanPersistence:prepare,restoreHybridPlanPersistence:restore}=await import('./hybrid-plan-persistence.ts');
const {prepareHybridSaveTransaction:transaction,expandCompactHybridPlan:expand,HYBRID_SAVE_TRANSACTION_SQL:sql}=await import('./hybrid-plan-save-transaction.ts');
const {encodeHybridSaveTransport:encode,HybridSaveError}=await import('./hybrid-plan-save-transport.ts');
const {createHybridSaveHandler,validateHybridSaveCheckpoint}=await import('./hybrid-plan-save-coordinator.ts');
const {localBackend}=await import('./hybrid-plan-save.fixtures.mjs');
const {financialGraphEqual}=await import('../../../../components/menus/flujo-inventario-gtc/compartido/planning-scenario-financial-integrity.ts');
const {EXPERIMENTAL_PLANNING_POLICIES:policies}=await import('../../../../components/menus/flujo-inventario-gtc/compartido/planning-scenario-runtime.ts');
const identity=original.inventory.source.hybridFinancialPreparation.identity;
const saved={id:'90328723-e3a4-469d-9eea-17445aa3e418',updatedAt:'2026-12-13T14:00:00.000Z',updatedBy:'persistencia.local@forus.cl',identity};
const context={brand:original.identity.brand,className:original.identity.className,year:2026,identity};
const e=engine();assert.equal(commit(e,type,'sales','100').error,null);assert.equal(e.run({kind:'apply',sources:prepared.session.sources}).error,null);
for(const amount of ['100','101']){assert.equal(commit(e,gender,'receipt-assignment',amount).error,null);assert.equal(e.run({kind:'apply',sources:prepared.session.sources}).error,null);}
const session=e.getSession(),plan=prepare(session,saved),expected={general:null,gender:null,type:null};
const options={projectId:'forus-analitica-test-datalake',maximumBytesBilled:'1000000000'};
const built=transaction(plan,expected,options),wire=encode({version:1,plan,expected});
const dimensions=['general','gender','type'];
const {hybridLocalStorageHeads:heads}=await import('./hybrid-plan-storage-identity.ts');
function changedJob(id,author='other@forus.cl',prior=expected){
 const job=structuredClone(built.job);job.jobReference.jobId=id;
 const param=Object.fromEntries(job.configuration.query.queryParameters.map(p=>[p.name,p]));
 param.saveId.parameterValue.value=id;param.author.parameterValue.value=author;param.heads.parameterValue.value=JSON.stringify(prior);
 const manifest=JSON.parse(param.manifest.parameterValue.value);manifest.save.id=id;manifest.save.updatedBy=author;param.manifest.parameterValue.value=JSON.stringify(manifest);
 return job;
}
const bodyRequest=(id=saved.id)=>new Request('http://localhost:3000/save?year=2026&brand=CATERPILLAR&className=CALZADO',{
 method:'POST',body:wire.body,headers:{...wire.headers,origin:'http://localhost:3000','Idempotency-Key':id}});
const user={email:saved.updatedBy,personId:'test-only',role:'PLANIFICADOR FINANCIERO',allowedBrands:null};
const now=Date.now(),validity={snapshotCheckedAt:new Date(now-1000).toISOString(),snapshotExpiresAt:new Date(now+60000).toISOString(),catalogExpiresAt:new Date(now+60000).toISOString()};
function dependencies(local,overrides={}){return{mode:'local-simulation',origin:'http://localhost:3000',authorize:async()=>({user,permissionScope:identity.permissionScope,status:200}),
 original:async()=>({session:prepared.session,validity,policies}),backend:local.backend,...options,now:()=>now,...overrides};}

test('the complete applied scenario fits both bounded HTTP transport and the full REST BigQuery job',()=>{
 assert(plan.sizes.archiveBytes>100_000_000);assert(wire.body.length<8*1024*1024);assert(built.requestBytes<9_500_000);
 assert.equal(built.requestBytes,Buffer.byteLength(JSON.stringify(built.job)));assert.equal(plan.tables.general.length,12);assert.equal(plan.tables.gender.length,60);assert.equal(plan.tables.type.length,300);
 assert.equal(built.job.configuration.query.maximumBytesBilled,options.maximumBytesBilled);
 const result={rows:372,stage2:plan.sizes,httpBytes:wire.body.length,bigqueryRestBytes:built.requestBytes,sqlBytes:Buffer.byteLength(sql),publication:'blocked',writes:0};
 writeFileSync(new URL('../../../../stage3-results.json',import.meta.url),JSON.stringify(result,null,2));console.log('MEASURED',JSON.stringify(result));
 writeFileSync(new URL('../../../../stage3-wire.gz',import.meta.url),wire.body);
 writeFileSync(new URL('../../../../stage3-wire-headers.json',import.meta.url),JSON.stringify(wire.headers));
});
test('compact parameters rebuild every scalar, provenance and archive chunk without numeric loss',()=>{
 const expanded=expand(built.compact);
 for(const l of dimensions)for(let i=0;i<expanded[l].length;i++)assert.deepEqual({...expanded[l][i],DETALLE_JSON:JSON.parse(expanded[l][i].DETALLE_JSON)},{...plan.tables[l][i],DETALLE_JSON:JSON.parse(plan.tables[l][i].DETALLE_JSON)});
 const recovered=restore({...plan,tables:expanded},context);assert(financialGraphEqual(recovered.checkpoint,session));
});
test('trusted originals and the existing V2 validator reproduce the applied checkpoint, reservations and protection state',()=>{
 validateHybridSaveCheckpoint(session,prepared.session,policies);assert.equal(e.getSession(),session);assert.equal(session.draft,null);
});
for(const [name,change] of [
 ['forged applied version',s=>({...s,applied:{...s.applied,version:999}})],
 ['forged publication identity',s=>({...s,applied:{...s.applied,publicationId:'changed'}})],
 ['changed revisions',s=>({...s,sources:{...s.sources,catalogRevision:'changed'}})],
 ['changed financial originals',s=>({...s,original:{...s.original,version:99}})],
 ['weakened policies',s=>({...s,applied:{...s.applied,financial:{...s.applied.financial,policies:{...policies,id:'other'}}}})],
 ['forged applied accounting',s=>({...s,applied:{...s.applied,financial:{...s.applied.financial,accounting:[]}}})],
])test(name+' cannot be authenticated by a valid archive hash alone',()=>assert.throws(()=>validateHybridSaveCheckpoint(change(session),prepared.session,policies)));
test('a detached client original is never accepted as a registered server source',()=>assert.throws(()=>validateHybridSaveCheckpoint(session,structuredClone(prepared.session),policies)));
test('one successful transaction saves all scopes with a common author, time and id',async()=>{
 const b=localBackend(),result=await b.backend.submit(built.job,built.fingerprint);assert.deepEqual(result.counts,{general:12,gender:60,type:300});
 for(const l of dimensions)for(const r of b.state[l]){assert.equal(r.ID_GUARDADO,saved.id);assert.equal(r.ACTUALIZADO_EN,saved.updatedAt);assert.equal(r.ACTUALIZADO_POR,saved.updatedBy);}
});
for(const stage of ['general-delete','general-insert','gender-delete','gender-insert','type-delete','type-insert','commit'])test('failure at '+stage+' rolls all three tables back',async()=>{
 const b=localBackend();b.fail(stage);await assert.rejects(b.backend.submit(built.job,built.fingerprint));assert.deepEqual(b.state,{general:[],gender:[],type:[]});
});
test('simultaneous saves by two users admit one complete commit, rejecting the stale second writer',async()=>{
 const b=localBackend();const r=await Promise.allSettled([b.backend.submit(built.job,built.fingerprint),b.backend.submit(changedJob('ad239a1d-0341-4ca2-ae9e-3af99235c997'),'another')]);
 assert.equal(r.filter(x=>x.status==='fulfilled').length,1);assert.equal(r.find(x=>x.status==='rejected').reason.status,409);assert.equal(b.state.general[0].ID_GUARDADO,saved.id);
});
test('duplicate retries return the same commit without adding records',async()=>{
 const b=localBackend();const first=await b.backend.submit(built.job,built.fingerprint),retry=await b.backend.submit(built.job,built.fingerprint);assert.deepEqual(retry,first);
 assert.deepEqual(dimensions.map(l=>b.state[l].length),[12,60,300]);await assert.rejects(b.backend.submit(built.job,'changed'),e=>e.code==='id-reused');
});
test('uncertain response after commit is resolved by the SAME job id, not a new submission',async()=>{
 const b=localBackend();b.lostResponse();await assert.rejects(b.backend.submit(built.job,built.fingerprint));
 const recovered=await b.backend.lookup(built.job.jobReference.jobId);assert.equal(recovered.fingerprint,built.fingerprint);assert.equal(b.calls,1);assert.equal(b.state.general.length,12);
});
test('a partial previously stored save is rejected, never silently completed or overwritten',async()=>{
 const b=localBackend({general:plan.tables.general,gender:[],type:[]});await assert.rejects(b.backend.submit(built.job,built.fingerprint),e=>e.status===409);assert.equal(b.state.gender.length,0);
});
test('legacy Patricio plans are protected even when the caller supplies the current expected id',async()=>{
 const legacy=plan.tables.general.map(r=>({...r,DETALLE_JSON:'{"phase":"projection"}'}));const b=localBackend({general:legacy,gender:[],type:[]});
 const job=changedJob('ad239a1d-0341-4ca2-ae9e-3af99235c997',saved.updatedBy,heads(b.state));await assert.rejects(b.backend.submit(job,'legacy'),e=>e.code==='legacy-protected');assert.deepEqual(b.state.general,legacy);
});
test('CAS protects each lower-level head as well as General',async()=>{
 for(const l of dimensions){const initial={general:plan.tables.general,gender:plan.tables.gender,type:plan.tables.type};const stale=heads(initial);stale[l]={...stale[l],id:'ad239a1d-0341-4ca2-ae9e-3af99235c997'};
 const b=localBackend(initial);await assert.rejects(b.backend.submit(changedJob('be239a1d-0341-4ca2-ae9e-3af99235c997',saved.updatedBy,stale),'stale'),e=>e.status===409);assert.deepEqual(b.state,initial);}
});
test('production publication is blocked before authentication, source loading or any backend call',async()=>{
 const b=localBackend();const never=()=>{throw Error('must not run');};const response=await createHybridSaveHandler(dependencies(b,{mode:'blocked',authorize:never,original:never}))(new Request('http://localhost:3000/save',{method:'POST'}));
 assert.equal(response.status,423);assert.equal((await response.json()).code,'real-hybrid-storage-disabled');assert.equal(b.calls,0);
});
for(const [name,overrides,req,status] of [
 ['unauthenticated',{authorize:async()=>({user:null,status:401,permissionScope:''})},()=>bodyRequest(),401],
 ['read-only role',{authorize:async()=>({user:{...user,role:'EJECUTIVO COMERCIAL'},status:200,permissionScope:identity.permissionScope})},()=>bodyRequest(),403],
 ['unauthorized brand',{authorize:async()=>({user:{...user,allowedBrands:['KEDS']},status:200,permissionScope:identity.permissionScope})},()=>bodyRequest(),403],
 ['cross-site origin',{},()=>{const r=bodyRequest();r.headers.set('origin','https://other.example');return r;},403],
 ['invalid context',{},()=>new Request('http://localhost:3000/save?year=2026',{method:'POST',headers:{origin:'http://localhost:3000'}}),400],
])test(name+' is rejected before any write',async()=>{const b=localBackend();const r=await createHybridSaveHandler(dependencies(b,overrides))(req());assert.equal(r.status,status);assert.equal(b.calls,0);});
test('server validates, owns the save timestamp and submits one simulated transaction',async()=>{
 const b=localBackend(),handler=createHybridSaveHandler(dependencies(b));const r=await handler(bodyRequest());const result=await r.json();assert.equal(r.status,200,JSON.stringify(result));
 assert.equal(result.simulated,true);assert.equal(result.updatedBy,user.email);assert.equal(result.updatedAt,new Date(now).toISOString());assert.equal(b.calls,1);
});
test('SQL uses one transaction, three context-scoped mutations, atomic rollback and optimistic version checks',()=>{
 assert.equal((sql.match(/BEGIN TRANSACTION;/g)||[]).length,1);assert.equal((sql.match(/COMMIT TRANSACTION;/g)||[]).length,1);
 assert.equal((sql.match(/MERGE INTO `/g)||[]).length,3);assert.equal((sql.match(/WHEN NOT MATCHED BY SOURCE AND ANIO = @year AND MARCA = @brand AND CLASE = @className THEN DELETE/g)||[]).length,3);
 assert.match(sql,/EXCEPTION WHEN ERROR THEN\nROLLBACK TRANSACTION;\nRAISE;/);assert.match(sql,/HYBRID_LEGACY_PLAN_PROTECTED/);assert.match(sql,/HYBRID_SAVE_CONFLICT/);
 assert(!sql.includes('UPDATE '));assert(!sql.includes('_VERSION'));assert(sql.includes('TO_BASE64(SUBSTR(@archive'));
});

for(const stage of ['general-insert','gender-insert','type-insert','commit'])test('failed replacement at '+stage+' preserves the entire previous plan',async()=>{
 const initial={general:plan.tables.general,gender:plan.tables.gender,type:plan.tables.type};const b=localBackend(initial);b.fail(stage);
 await assert.rejects(b.backend.submit(changedJob('be239a1d-0341-4ca2-ae9e-3af99235c997',saved.updatedBy,heads(initial)),'replacement'));
 assert.deepEqual(b.state,initial);
});
test('expired trusted sources reject the save while preserving the local applied scenario',async()=>{
 const b=localBackend();const r=await createHybridSaveHandler(dependencies(b,{original:async()=>({session:prepared.session,policies,validity:{...validity,snapshotExpiresAt:new Date(now-1).toISOString()}})}))(bodyRequest());
 assert.equal(r.status,409);assert.equal((await r.json()).code,'expired');assert.equal(b.calls,0);assert.equal(e.getSession(),session);
});
test('a retry after a lost server response resolves the same durable result without a second submission',async()=>{
 const b=localBackend();b.lostResponse();const handler=createHybridSaveHandler(dependencies(b));const first=await handler(bodyRequest());assert.equal(first.status,503);assert.equal(b.calls,1);
 const retry=await handler(bodyRequest());assert.equal(retry.status,200,JSON.stringify(await retry.json()));assert.equal(b.calls,1);assert.equal(b.state.general.length,12);
});
test('missing/invalid expected heads and missing budget are rejected before building a job',()=>{
 for(const value of [{general:null},{...expected,type:{id:saved.id,count:12,updatedAt:'invalid'}},{...expected,type:{id:saved.id,count:13,updatedAt:saved.updatedAt}}])assert.throws(()=>transaction(plan,value,options));
 assert.throws(()=>transaction(plan,expected,{...options,maximumBytesBilled:''}));
});

// Stage 5: actual endpoint factories + job adapter, always a local atomic simulator.
const {createHybridPlanEndpoints}=await import('./hybrid-plan-endpoints.ts');
const {createHybridPlanStorageBackend}=await import('./hybrid-plan-storage-backend.ts');
const {localStorageClient}=await import('./hybrid-plan-current.fixtures.mjs');
const {freezeScenario}=await import('../../../../components/menus/flujo-inventario-gtc/compartido/planning-scenario-model.ts');
const {createPlanningScenarioSession}=await import('../../../../components/menus/flujo-inventario-gtc/compartido/planning-scenario-session.ts');
const {decodeHybridSaveTransport}=await import('./hybrid-plan-save-transport.ts');
function endpoints(initial,overrides={}){
 const database=localBackend(initial),io=localStorageClient(database),backend=createHybridPlanStorageBackend({mode:'local-simulation',client:io.client,...options});
 const deps={...dependencies(database),backend,policies,...overrides};
 return{database,io,deps,api:createHybridPlanEndpoints(deps)};
}
const currentRequest=()=>new Request('http://localhost:3000/api/flujo-inventario-gtc/hybrid-plan?year=2026&brand=CATERPILLAR&className=CALZADO');
function packetRequest(packet,prior){
 const wire=encode({version:1,plan:packet,expected:prior});
 return new Request(currentRequest(),{method:'POST',body:wire.body,headers:{...wire.headers,origin:'http://localhost:3000','Idempotency-Key':packet.tables.general[0].ID_GUARDADO}});
}
const newPlan=id=>({...plan,tables:Object.fromEntries(Object.entries(plan.tables).map(([level,rows])=>[level,rows.map(row=>{const detail=JSON.parse(row.DETALLE_JSON);detail.hybrid.manifest.save={...saved,id};return{...row,ID_GUARDADO:id,DETALLE_JSON:JSON.stringify(detail)};})]))});
const responsePacket=async response=>decodeHybridSaveTransport(new Request('http://offline.invalid/body',{method:'POST',headers:response.headers,body:response.body,duplex:'half'}));
test('Stage 5 endpoint creates one complete current plan, then discovers its id and restores every applied field',async()=>{
 const local=endpoints();const response=await local.api.POST(packetRequest(plan,expected));assert.equal(response.status,200,JSON.stringify(await response.clone().json()));
 assert.equal(local.io.counts.submits,1);assert.deepEqual(dimensions.map(l=>local.database.state[l].length),[12,60,300]);
 const get=await local.api.GET(currentRequest());assert.equal(get.status,200);assert.equal(get.headers.get('x-hybrid-save-id'),saved.id);
 const packet=await responsePacket(get),restored=restore(packet.plan,context);assert(financialGraphEqual(restored.checkpoint,session));
 for(const l of dimensions){assert.match(packet.expected[l].contentHash,/^[a-f0-9]{64}$/);assert.equal(packet.expected[l].id,saved.id);}
 const retry=await local.api.POST(packetRequest(plan,expected));assert.equal(retry.status,200);assert.equal(local.io.counts.submits,1);
});
test('Stage 5 confirmed replacement uses the prior full content proof and preserves another context',async()=>{
 const local=endpoints();assert.equal((await local.api.POST(packetRequest(plan,expected))).status,200);
 const previous=await responsePacket(await local.api.GET(currentRequest()));
 for(const l of dimensions)local.database.state[l].push(...structuredClone(local.database.state[l]).map(r=>({...r,MARCA:'KEDS'})));
 const keds=Object.fromEntries(dimensions.map(l=>[l,structuredClone(local.database.state[l].filter(r=>r.MARCA==='KEDS'))]));
 const packet=newPlan('ad239a1d-0341-4ca2-ae9e-3af99235c997'),result=await local.api.POST(packetRequest(packet,previous.expected));
 assert.equal(result.status,200,JSON.stringify(await result.clone().json()));assert.equal(local.io.counts.submits,2);
 for(const l of dimensions){assert.deepEqual(local.database.state[l].filter(r=>r.MARCA==='KEDS'),keds[l]);assert(local.database.state[l].filter(r=>r.MARCA==='CATERPILLAR').every(r=>r.ID_GUARDADO===packet.tables.general[0].ID_GUARDADO));}
});
for(const stage of ['general-delete','general-insert','gender-delete','gender-insert','type-delete','type-insert','commit'])
 test('Stage 5 endpoint rollback at '+stage+' preserves all prior data',async()=>{
  const initial={general:plan.tables.general,gender:plan.tables.gender,type:plan.tables.type},local=endpoints(initial),before=structuredClone(local.database.state);
  const prior=(await responsePacket(await local.api.GET(currentRequest()))).expected;local.database.fail(stage);
  const response=await local.api.POST(packetRequest(newPlan('be239a1d-0341-4ca2-ae9e-3af99235c997'),prior));assert.notEqual(response.status,200);
  assert.deepEqual(local.database.state,before);assert.equal(e.getSession(),session);
 });
for(const [name,mutate]of [
 ['Patricio legacy',t=>{t.general=t.general.map(r=>({...r,DETALLE_JSON:'{"phase":"projection"}'}));}],
 ['missing level',t=>{t.type=[];}],['missing month',t=>{t.gender=t.gender.slice(1);}],
 ['mixed identifiers',t=>{t.type[0]={...t.type[0],ID_GUARDADO:'be239a1d-0341-4ca2-ae9e-3af99235c997'};}],
 ['changed General amount with unchanged id/date/count',t=>{t.general[0]={...t.general[0],STOCK_FINAL:t.general[0].STOCK_FINAL+1};}],
])test('Stage 5 never replaces '+name,async()=>{
 const initial=structuredClone(plan.tables),prior=heads(initial);mutate(initial);const local=endpoints(initial),before=structuredClone(local.database.state);
 const r=await local.api.POST(packetRequest(newPlan('be239a1d-0341-4ca2-ae9e-3af99235c997'),prior));
 assert.equal(r.status,409,JSON.stringify(await r.clone().json()));assert.equal(local.io.counts.submits,0);assert.deepEqual(local.database.state,before);
});
test('Stage 5 detects a same-id/date/count content change BETWEEN preflight and commit',async()=>{
 const local=endpoints(plan.tables),prior=(await responsePacket(await local.api.GET(currentRequest()))).expected;
 local.io.hooks.beforeCreate=()=>{local.database.state.general[0].STOCK_FINAL+=1;};
 const r=await local.api.POST(packetRequest(newPlan('be239a1d-0341-4ca2-ae9e-3af99235c997'),prior));assert.equal(r.status,409);
 assert.equal(local.database.state.general[0].STOCK_FINAL,plan.tables.general[0].STOCK_FINAL+1);assert.equal(local.database.state.type[0].ID_GUARDADO,saved.id);
});
test('Stage 5 lost response can be confirmed with the same id and one submission',async()=>{
 const local=endpoints();local.database.lostResponse();assert.equal((await local.api.POST(packetRequest(plan,expected))).status,503);
 const r=await local.api.POST(packetRequest(plan,expected));assert.equal(r.status,200);assert.equal(local.io.counts.submits,1);assert.equal(local.database.state.general.length,12);
});
test('Stage 5 two concurrent endpoint writers cannot publish partial or duplicate plans',async()=>{
 const local=endpoints(),second=newPlan('be239a1d-0341-4ca2-ae9e-3af99235c997');
 const results=await Promise.all([local.api.POST(packetRequest(plan,expected)),local.api.POST(packetRequest(second,expected))]);
 assert.equal(results.filter(r=>r.status===200).length,1);assert.equal(local.io.counts.submits,1);
 assert.deepEqual(dimensions.map(l=>local.database.state[l].length),[12,60,300]);
});
test('Stage 5 denied reads remain errors rather than absence during replacement',async()=>{
 const local=endpoints(plan.tables);local.io.hooks.readFailure={code:403,message:'private token'};
 const r=await local.api.POST(packetRequest(newPlan('be239a1d-0341-4ca2-ae9e-3af99235c997'),heads(plan.tables)));
 assert.equal(r.status,403);assert.equal(local.io.counts.submits,0);assert(!(await r.text()).includes('private'));
});
test('Stage 5 a role revoked during preflight prevents submission',async()=>{
 let calls=0;const local=endpoints(undefined,{authorize:async()=>({user:++calls<3?user:{...user,role:'EJECUTIVO COMERCIAL'},permissionScope:identity.permissionScope,status:200})});
 const r=await local.api.POST(packetRequest(plan,expected));assert.equal(r.status,403);assert.equal(local.io.counts.submits,0);
});
test('Stage 5 jobId/fetchedAt-only renewal of trusted originals preserves valid save eligibility',()=>{
 const renew=snapshot=>({...snapshot,fetchedAt:'2099-01-01T00:00:00.000Z',checkedAt:'2099-01-01T00:00:00.000Z',expiresAt:'2099-01-02T00:00:00.000Z',
  sources:Object.fromEntries(Object.entries(snapshot.sources).map(([k,v])=>[k,{...v,jobId:'another-job'}])),
  ...(snapshot.hybridReceipts?{hybridReceipts:{...snapshot.hybridReceipts,base:renew(snapshot.hybridReceipts.base)}}:{}),
  ...(snapshot.hybridStocks?{hybridStocks:{...snapshot.hybridStocks,base:renew(snapshot.hybridStocks.base)}}:{})});
 const changed=freezeScenario({...prepared.session.original,inventory:{...prepared.session.original.inventory,source:{...prepared.session.original.inventory.source,snapshot:renew(prepared.session.original.inventory.source.snapshot)}}});
 const trusted=createPlanningScenarioSession(changed,prepared.session.sources,'shadow',true);validateHybridSaveCheckpoint(session,trusted,policies);
 assert(financialGraphEqual(e.getSession(),session));
});
