import test, {mock} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {capturedIndicators} from './planning-scenario-indicators.fixtures.mjs';
import {capturedScenarioInput} from './planning-scenario.fixtures.mjs';
const runtime=await import('./planning-scenario-runtime.ts');
const models=await import('./planning-data-model.ts');
const {createPlanningEditorEngine}=await import('./planning-scenario-editor-engine.ts');
const {createPlanningRuntimeEditor}=await import('./planning-scenario-editor.ts');
const {createIntermediatePlanningAdapter}=await import('./intermediate-planning-adapter.ts');
const {planningRuntimeValidity,planningRuntimeOriginalSignature}=await import('./planning-scenario-runtime-identity.ts');
const {createPlanningDataCache}=await import('./planning-data-cache.ts');
const {createObservedPlanningCache}=await import('./observed-inventory-client.ts');
const c=await capturedIndicators(),x=c.c,prior=await capturedScenarioInput();
const viewInput={...x.context.input,commercial:{distribution:prior.commercial,loading:false,error:null},
 replenishment:x.original.inventory.distribution,coverageHorizon:c.original.indicators.source.horizon};
const adapter=createIntermediatePlanningAdapter(viewInput);
const source={input:{...prior,readScope:s=>adapter.read(s)},adapter,viewInput,inventory:{...x.input},
 indicators:{...c.input},generalMonths:x.original.inventory.general.map(m=>({month:m.month,sales:m.sales,cost:m.cost}))};
const prepared=await runtime.preparePlanningRuntime(source);
// Replay the capture clock; production lease checks remain enabled and unchanged.
mock.method(Date,'now',()=>source.inventory.now);
const current={model:'current',permissionScope:'opaque-permissions-a'},tbx={...current,model:'tbx'};
const context=m=>runtime.planningRuntimeContextKey(source.input.context,m);
const lease=()=>planningRuntimeValidity(source.inventory.snapshot,source.indicators.catalog);
const cell={key:'BOTIN-sales-12',scope:{kind:'type',gender:'MUJER',type:'BOTIN'},field:'sales',month:12};
const sales=s=>s.commerce.months[11].groups.find(g=>g.gender==='MUJER'&&g.type==='BOTIN').sales;
// An injected builder/transport exercises registry isolation only. It is not a TBX source or loader.
function transport(){let engine,binding;const worker={onmessage:null,onerror:null,terminate(){},postMessage(m){
 if(m.init){binding=m.binding;engine=createPlanningEditorEngine(m.init.original,m.init.sources,m.init.policies);return;}
 const result=engine.run(m.message);queueMicrotask(()=>worker.onmessage?.({data:{id:m.id,binding,result}}));
}};return worker;}
async function setup(){let builds=0;const registry=runtime.createPlanningRuntimeRegistry(async()=>{builds++;return {...prepared};},current,
 (entry,policies,notify,_worker,isCurrent)=>createPlanningRuntimeEditor(entry,policies,notify,transport,isCurrent));
 const a=await registry.prepare('same-financial-key',source),b=await registry.prepare('same-financial-key',source,tbx);
 registry.observe(context(current),a.key,lease());registry.observe(context(tbx),b.key,lease(),tbx);
 return {registry,a,b,builds:()=>builds};}
async function commit(editor,field,text){const target={...cell,field,key:cell.key+'/'+field};editor.text(target,text,'original');assert.equal(await editor.commit(target),true);}

test('models have final labels, Hybrid reuses current sources and TBX has no legacy fallback',()=>{
 assert.deepEqual(models.PLANNING_DATA_MODELS,{current:'Modelo actual',tbx:'Modelo TBX',hybrid:'Modelo h\u00edbrido'});
 assert.deepEqual(models.AVAILABLE_PLANNING_MODELS,['current','hybrid']);
 assert.equal(models.planningHistoricalBoundary('tbx').state,'adapter-required');
 assert.equal(models.planningHistoricalBoundary('tbx').editable,false);
 assert.equal(models.planningHistoricalBoundary('current').contract,'h4.2c-toolbox');
});
test('model, permissions, brand, class and year are independent identity dimensions',()=>{
 const keys=[];for(const model of ['current','tbx','hybrid'])for(const permissionScope of ['scope-a','scope-b'])
 for(const brand of ['CATERPILLAR','KEDS'])for(const className of ['CALZADO','VESTUARIO'])for(const year of [2026,2027])
 keys.push(runtime.planningRuntimeContextKey({brand,className,year},{model,permissionScope}));
 assert.equal(new Set(keys).size,48);assert.throws(()=>models.planningModelIdentity({...current,permissionScope:'user@example.com'}),/opaco/);
});
test('production preparation refuses TBX before invoking legacy financial reconstruction',async()=>{
 const registry=runtime.createPlanningRuntimeRegistry(undefined,tbx);
 await assert.rejects(registry.prepare('tbx',source),/lectores/);assert.equal(registry.stats().entries,0);
});
test('same financial key in two models has separate originals binding and coalesces only within each model',async()=>{
 const {registry,a,b,builds}=await setup();assert.notEqual(a,b);assert.notEqual(a.binding.source,b.binding.source);
 assert.equal(registry.get(a.key,current),a);assert.equal(registry.get(b.key,tbx),b);
 assert.equal(await registry.prepare(a.key,source),a);assert.equal(builds(),2);
 assert.throws(()=>registry.editor(b),/lectores/);
});
test('applied financial version, all levels and protections survive a test-model round trip',async()=>{
 const {registry,a,b}=await setup(),editor=registry.editor(a);await commit(editor,'sales','100');
 assert.equal(await editor.protect(cell,cell.scope,'sales',true),true);assert.equal(await editor.apply(),true);
 const applied=a.session;assert.equal(applied.applied.publicationDomain,'financial-memory');assert.equal(sales(applied.applied.commercial),100);
 assert.equal((await registry.changeModel(context(current),'tbx')).continue,true);
 assert.equal(b.session.applied.version,0);assert.equal(sales(b.session.original),74.86666799);
 assert.equal((await registry.changeModel(context(tbx),'current')).entry,a);
 assert.equal(a.session,applied);assert.equal(a.session.applied.financial,applied.applied.financial);
 assert(applied.applied.commercial.commercialProtections.some(p=>p.field==='sales'));
 assert.equal(a.session.applied.commercial.commercialProtections,applied.applied.commercial.commercialProtections);
});
test('pending source change requires a decision and stay preserves draft and candidate exactly',async()=>{
 const {registry,a}=await setup(),editor=registry.editor(a);await commit(editor,'sales','100');const before=a.session;
 assert.equal((await registry.changeModel(context(current),'tbx')).requiresDecision,true);
 assert.equal((await registry.changeModel(context(current),'tbx','stay')).continue,false);assert.equal(a.session,before);
 assert.equal((await registry.changeModel(context(current),'current')).entry,a);assert.equal(a.session,before);
});
test('apply and change uses full financial validation and leaves no draft',async()=>{
 const {registry,a,b}=await setup();await commit(registry.editor(a),'sales','100');
 assert.equal((await registry.changeModel(context(current),'tbx','apply')).continue,true);
 assert.equal(a.session.draft,null);assert(a.session.applied.financial);assert.equal(b.session.applied.version,0);
});
test('failed apply prevents source change and preserves prior applied, draft and other model',async()=>{
 const {registry,a,b}=await setup(),editor=registry.editor(a);await commit(editor,'sales','100');
 const target={...cell,field:'receipt-assignment'};editor.text(target,'999999','0');assert.equal(await editor.commit(target),false);
 const before=a.session,other=b.session;assert.equal((await registry.changeModel(context(current),'tbx','apply')).continue,false);
 assert.equal(a.session,before);assert.equal(b.session,other);assert(editor.snapshot().pending);
});
test('discard and change restores the complete prior applied checkpoint',async()=>{
 const {registry,a}=await setup(),editor=registry.editor(a);await commit(editor,'sales','100');assert.equal(await editor.apply(),true);
 const applied=a.session.applied;await commit(editor,'cost','45');
 assert.equal((await registry.changeModel(context(current),'tbx','discard')).continue,true);
 assert.equal(a.session.applied,applied);assert.equal(a.session.draft,null);
 assert.equal((await registry.changeModel(context(tbx),'current')).entry,a);assert.equal(sales(a.session.applied.commercial),100);
});
test('restoration removes one operation without contaminating the second model',async()=>{
 const {registry,a,b}=await setup(),editor=registry.editor(a);await commit(editor,'sales','100');await commit(editor,'receipt-assignment','100');
 const originalOther=b.session;assert.equal(await editor.restore({...cell,field:'receipt-assignment'}),true);
 assert.equal(sales(editor.snapshot().candidate),100);assert.equal(editor.snapshot().candidate.inventory.scopes.find(s=>s.scope.kind==='type'&&s.scope.type==='BOTIN'&&s.scope.gender==='MUJER').months[11].receipts,prepared.session.original.inventory.scopes.find(s=>s.scope.kind==='type'&&s.scope.type==='BOTIN'&&s.scope.gender==='MUJER').months[11].receipts);assert.equal(b.session,originalOther);
});
test('lease renewal updates each model independently and cannot hide a financial source conflict',async()=>{
 const {registry,a,b,builds}=await setup(),held=a.session,other=b.session;
 const next={...lease(),snapshotCheckedAt:new Date(source.inventory.now+1000).toISOString()};
 registry.observe(context(current),a.key,next);assert.equal(a.session,held);assert.equal(b.session,other);assert.equal(b.validity.snapshotCheckedAt,lease().snapshotCheckedAt);
 registry.observe(context(tbx),b.key,next,tbx);assert.equal(b.validity.snapshotCheckedAt,next.snapshotCheckedAt);
 assert(registry.observe(context(current),'changed-revision',next).error);assert.equal(b.sourceConflict,null);assert.equal(builds(),2);
});
test('expired originals stay blocked independently of model identity',async()=>{
 const {a,b}=await setup(),now=source.inventory.now;
 a.validity={...lease(),snapshotExpiresAt:new Date(now-1).toISOString()};
 assert.equal(runtime.planningRuntimeEntryCurrent(a,now),false);assert.equal(runtime.planningRuntimeEntryCurrent(b,now),true);
});
test('initialization signature binds model and permissions but not renewed freshness timestamps',()=>{
 const payload={snapshot:source.inventory.snapshot,catalog:source.indicators.catalog,model:current};
 const before=planningRuntimeOriginalSignature(payload);
 assert.notEqual(before,planningRuntimeOriginalSignature({...payload,model:tbx}));
 assert.notEqual(before,planningRuntimeOriginalSignature({...payload,model:{...current,permissionScope:'scope-b'}}));
 assert.equal(before,planningRuntimeOriginalSignature({...payload,snapshot:{...payload.snapshot,checkedAt:'renewed',expiresAt:'renewed'}}));
});
test('foreign permission scope cannot prepare, renew or read an entry',async()=>{
 const {registry,a}=await setup(),foreign={...current,permissionScope:'different-permissions'};
 await assert.rejects(registry.prepare('foreign',source,foreign),/permisos/);
 assert.throws(()=>registry.observe(context(current),a.key,lease(),foreign),/permisos/);
 assert.throws(()=>registry.read(a,{...source.input.context,collection:'__GTC_ALL__',gender:'__GTC_ALL__',type:'__GTC_ALL__'},false,foreign),/permisos/);
});
test('a TBX fixture view cannot be served under the current model identity',async()=>{
 const {registry,b}=await setup(),scope={...source.input.context,collection:'__GTC_ALL__',gender:'"MUJER"',type:'"BOTIN"'};
 assert.throws(()=>registry.read(b,scope),/modelo/);assert(registry.read(b,scope,false,tbx));
});
test('a worker reply with matching request id but foreign model binding is quarantined',async()=>{
 const {a,b}=await setup();let worker;const messages=[];
 const editor=createPlanningRuntimeEditor(a,runtime.EXPERIMENTAL_PLANNING_POLICIES,()=>{},()=>worker={postMessage:m=>messages.push(m),onmessage:null,onerror:null,terminate(){}});
 editor.text(cell,'100','74');const operation=editor.commit(cell),command=messages.at(-1),before=a.session;
 assert.equal(command.binding,JSON.stringify(a.binding));
 worker.onmessage({data:{id:command.id,binding:JSON.stringify(b.binding),result:{session:b.session}}});
 assert.equal(await operation,false);assert.equal(a.session,before);assert.equal(editor.snapshot().canApply,false);editor.dispose();
});
for(const dimension of ['model','permissionScope'])test('worker binding rejects a late result from another '+dimension,async()=>{
 const {a}=await setup();let worker;const messages=[];
 const editor=createPlanningRuntimeEditor(a,runtime.EXPERIMENTAL_PLANNING_POLICIES,()=>{},()=>worker={postMessage:m=>messages.push(m),onmessage:null,onerror:null,terminate(){}});
 editor.text(cell,'100','74');const pending=editor.commit(cell),m=messages.at(-1),prior=a.session;
 const binding={...a.binding,identity:{...a.binding.identity,[dimension]:dimension==='model'?'tbx':'scope-b'}};
 worker.onmessage({data:{id:m.id,binding:JSON.stringify(binding)}});assert.equal(await pending,false);assert.equal(a.session,prior);editor.dispose();
});
test('source caches coalesce within a permission scope and never share responses across scopes',async()=>{
 let calls=0;const fetcher=async()=>{calls++;await Promise.resolve();return Response.json({source:'bigquery',cacheVersion:'{}',rows:[calls]});};
 const a=createPlanningDataCache(fetcher,current),b=createPlanningDataCache(fetcher,{...current,permissionScope:'scope-b'});
 const [one,two]=await Promise.all([a.read('/api/inventory-history?anio=2026'),a.read('/api/inventory-history?anio=2026')]);
 assert.deepEqual(one,two);assert.equal(calls,1);await b.read('/api/inventory-history?anio=2026');assert.equal(calls,2);
 one.rows.push(999);assert.deepEqual((await a.read('/api/inventory-history?anio=2026')).rows,[1]);assert(Object.isFrozen(a.identity));
});
test('TBX cache and observed cache refuse legacy endpoints before any HTTP request',async()=>{
 let calls=0;const fetcher=async()=>{calls++;throw Error('must not fetch');};
 const cache=createPlanningDataCache(fetcher,tbx),observed=createObservedPlanningCache(fetcher,Date.now,tbx);
 await assert.rejects(cache.read('/api/inventory-history'),/lectores/);await assert.rejects(cache.poll(),/lectores/);
 await assert.rejects(observed.read({...source.input.context}),/lectores/);assert.equal(calls,0);
});
test('source cache revisions and late responses remain isolated between permission scopes',async()=>{
 let release,started;const ready=new Promise(r=>started=r);let version='h1',calls=0;
 const fetcher=async url=>{if(url.includes('version'))return Response.json({versions:{history:version,toolbox:'t1'}});
 const body={source:'bigquery',cacheVersion:JSON.stringify({history:version}),rows:[version]};if(++calls===1){started();await new Promise(r=>release=r);}return Response.json(body);};
 const a=createPlanningDataCache(fetcher,current),b=createPlanningDataCache(async()=>Response.json({source:'bigquery',cacheVersion:'{"history":"separate"}',rows:['separate']}),{...current,permissionScope:'scope-b'});
 await a.poll();const request=a.read('/api/inventory-history');await ready;await b.read('/api/inventory-history');version='h2';await a.poll();release();
 assert.deepEqual((await request).rows,['h2']);assert.deepEqual((await b.read('/api/inventory-history')).rows,['separate']);
});
test('provider receives only the opaque permission scope and keeps the current model as the only normal mode',()=>{
 const shell=readFileSync(new URL('../../../compartido/dashboard-shell.tsx',import.meta.url),'utf8');
 const provider=readFileSync(new URL('./planning-scenario-runtime-provider.tsx',import.meta.url),'utf8');
 assert.match(shell,/PlanningScenarioRuntimeProvider key=\{permissionScope\} permissionScope=\{scenarioPermissionScope\}/);
 const page=readFileSync(new URL('../../../../app/(compartido)/page.tsx',import.meta.url),'utf8');
 assert.match(page,/createHash\('sha256'\)\.update\(accessScope\(access.user\)\)/);
 assert.match(provider,/model:'current',permissionScope/);assert(!/localStorage|<select/.test(provider));assert.match(provider,/tbxLocalEnabled/);assert.match(provider,/useState<PlanningDataModel>\('current'\)/);
});

test('a model-mismatched renewal cannot update the current session lease',async()=>{
 const {registry,a}=await setup(),before=a.validity;
 assert.throws(()=>registry.observe(context(current),a.key,{...lease(),snapshotCheckedAt:'foreign'},tbx),/otro contexto/);
 assert.equal(a.validity,before);
});
test('separate permission registries cannot read each other even with an explicit foreign identity',async()=>{
 const {a}=await setup(),foreign={...current,permissionScope:'scope-b'};
 const registry=runtime.createPlanningRuntimeRegistry(async()=>prepared,foreign);
 assert.throws(()=>registry.read(a,{...source.input.context},false,current),/permisos/);
 assert.throws(()=>registry.editor(a),/permisos/);
});
