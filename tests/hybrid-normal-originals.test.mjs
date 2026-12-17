import test from 'node:test';
import assert from 'node:assert/strict';
import { contexts, syntheticNormalSources, syntheticCompleteNormalSources, forbiddenCalls, sha } from './fixtures/hybrid-normal-sources.mjs';
const { createHybridNormalSourceFactory } = await import('../lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-normal-sources.ts');
const { createHybridOriginalSourceService } = await import('../lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-source-registry.ts');
const { createHybridTrustedOriginalResolver } = await import('../lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-server-originals.ts');
const { hybridRealConfiguration } = await import('../lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-real-service.ts');
const request = () => new Request('https://unit.invalid/api/flujo-inventario-gtc/hybrid-plan', { method: 'POST',
  headers: { cookie: 'unit-cookie-only', 'x-goog-iap-jwt-assertion': 'unit-assertion-only', 'Idempotency-Key': 'must-not-forward', 'X-Hybrid-Content-SHA256': 'must-not-trust' }, body: 'untrusted-originals' });
const params = (context, extra={}) => new URLSearchParams({ marca: context.brand, clase: context.className, anio: String(context.year), ...extra });
const make = f => createHybridNormalSourceFactory({ get: f.get, authorize: f.authorize, now: () => f.clock.value })(f.context, request());

for (const context of contexts.slice(0,2)) test('complete trusted originals prepare and reuse the same immutable baseline: '+context.brand+'/'+context.className,async()=>{
  const f=await syntheticCompleteNormalSources(context);
  const factory=createHybridNormalSourceFactory({get:f.get,authorize:f.authorize,now:()=>f.clock.value});
  const provider=createHybridOriginalSourceService({startup:()=>null,normal:factory});
  const resolver=createHybridTrustedOriginalResolver({sources:provider,now:()=>f.clock.value});
  const {accessScope}=await import('../lib/compartido/company-policy.ts');
  const value=await resolver(context,sha(accessScope(f.user)),f.user,request());
  assert.equal(value.session.original.identity.brand,context.brand);assert.equal(value.session.original.identity.className,context.className);
  assert.equal(value.session.original.identity.year,2026);assert.equal(value.session.applied.version,0);
  assert.equal(value.session.applied.commercial.inventory.scopes.length,26);
  assert.equal(value.session.applied.commercial.inventory.scopes.reduce((n,r)=>n+r.months.length,0),312);
  assert(Object.isFrozen(value.session.original));assert.equal(value.session.hybridRoyalty.source.months.length,12);
  assert.strictEqual(await resolver(context,sha(accessScope(f.user)),f.user,request()),value);
  if(context===contexts[0]){
    const {createPlanningRuntimeRegistry,planningRuntimeContextKey}=await import('../components/menus/flujo-inventario-gtc/compartido/planning-scenario-runtime.ts');
    const {createPlanningEditorEngine}=await import('../components/menus/flujo-inventario-gtc/compartido/planning-scenario-editor-engine.ts');
    const namespace={model:'hybrid',permissionScope:sha(accessScope(f.user))};let builds=0;
    const registry=createPlanningRuntimeRegistry(async()=>{builds++;return {session:value.session,validity:value.validity};},namespace);
    const entry=await registry.prepare('original-source',{}),key=planningRuntimeContextKey(context,namespace);
    registry.observe(key,entry.key,value.validity);
    const engine=createPlanningEditorEngine(value.session.original,value.session.sources,value.policies,()=>f.clock.value);
    const cell={key:'synthetic-BOTIN-12',scope:{kind:'type',gender:'MUJER',type:'BOTIN'},month:12,field:'sales'};
    const base=value.session.applied.commercial.commerce.months.find(m=>m.month===12).groups.find(g=>g.gender==='MUJER'&&g.type==='BOTIN').sales;
    let change=engine.run({kind:'commit',cell,text:String(Number(base)+1)});assert.equal(change.error,null);
    change=engine.run({kind:'apply',sources:value.session.sources});assert.equal(change.error,null);
    change=engine.run({kind:'text',cell,text:'101'});assert.equal(change.error,null);entry.session=change.session;
    const before=entry.session,applied=before.applied,draft=before.draft;assert(draft);assert.equal(applied.version,1);
    const conflict=registry.observe(key,'changed-financial-source',value.validity);assert(conflict.error);
    assert.strictEqual(entry.session,before);assert.strictEqual(entry.session.applied,applied);assert.strictEqual(entry.session.draft,draft);assert.equal(builds,1);
    registry.dispose();
  }
  assert.equal(forbiddenCalls(),0);
});

for (const context of contexts) test('normal original inputs use existing handlers dynamically: '+context.brand+'/'+context.className, async () => {
  const f = syntheticNormalSources(context), source = make(f);
  await source.verify(f.user);
  const id = source.datasetIdentity;
  for (const year of [2024,2025,2026]) {
    await source.read('/api/flujo-inventario-gtc/financial-history', params(context, { anio: String(year) }), f.user);
    await source.read('/api/flujo-inventario-gtc/sales', params(context, { anio: String(year) }), f.user);
  }
  await source.read('/api/flujo-inventario-gtc/sales', params(context,{politica:'real-forecast-2026',detalle:'negocio'}), f.user);
  await source.read('/api/flujo-inventario-gtc/accounting-margin', params(context), f.user);
  await source.read('/api/flujo-inventario-gtc/accounting-margin', params(context,{metrica:'royalty'}), f.user);
  await source.read('/api/flujo-inventario-gtc/budget', params(context,{anio:'2027'}), f.user);
  const before = f.calls.length;
  await source.read('/api/flujo-inventario-gtc/budget', params(context,{anio:'2027'}), f.user);
  assert.equal(f.calls.length,before);
  f.clock.value+=1000;
  await source.verify(f.user); assert.equal(source.datasetIdentity,id);
  const history=f.calls.find(c=>c.resource==='history').request;
  assert.equal(history.nextUrl.searchParams.get('genero'),'__GTC_ALL__');
  assert.equal(history.nextUrl.searchParams.get('detalle'),'inventario-observado-2026');
  assert.equal(f.calls.find(c=>c.resource==='hybrid-sources').request.nextUrl.searchParams.get('modelo'),'hybrid');
  for (const call of f.calls) {
    assert.equal(call.request.method,'GET'); assert.equal(call.request.body,null);
    assert.equal(call.request.headers.get('Idempotency-Key'),null); assert.equal(call.request.headers.get('X-Hybrid-Content-SHA256'),null);
    assert.equal(call.request.headers.get('cookie'),'unit-cookie-only');
    if(call.resource!=='version') {
      assert.equal(call.request.nextUrl.searchParams.get('marca'),context.brand);
      assert.equal(call.request.nextUrl.searchParams.get('clase'),context.className);
    }
  }
  assert.equal(forbiddenCalls(),0);
});

test('normal selection needs no registered manifest and production cannot select a local capture', () => {
  let normal=0,local=0;
  const service=createHybridOriginalSourceService({ startup:()=>null,normal:context=>{normal++;return {datasetIdentity:context.brand};},local:()=>{local++;throw Error();} });
  for (const context of contexts) assert.equal(service(context,request()).datasetIdentity,context.brand);
  assert.equal(normal,3);assert.equal(local,0);assert.equal(hybridRealConfiguration({}),null);
});

test('local manifests remain isolated and never escape to normal reads or frozen persistence', () => {
  let calls=0;const held={datasetIdentity:'synthetic-local-capture'};
  const options={startup:()=>({kind:'rockford-preparation',context:contexts[0]}),normal:()=>{calls++;throw Error();},local:()=>held};
  const local=createHybridOriginalSourceService(options);
  assert.equal(local(contexts[0]),held);assert.throws(()=>local(contexts[1]),e=>e.status===423);assert.equal(calls,0);
  assert.throws(()=>createHybridOriginalSourceService({...options,startup:()=>({kind:'merrell',context:contexts[0]}),frozen:()=>true})(contexts[0]),e=>e.status===423);
});

test('the trusted resolver passes the authenticated request to the provider before financial preparation', async () => {
  // A controlled financial-reader rejection proves the real resolver uses this provider, not a prepared brand registry.
  for (const context of contexts) {
    const f=syntheticNormalSources(context), req=request();let passed;
    const source=make(f);f.state.status=413;
    const resolver=createHybridTrustedOriginalResolver({ sources:(selected,incoming)=>{passed={selected,incoming};return source;},now:()=>f.clock.value });
    const { accessScope }=await import('../lib/compartido/company-policy.ts');const {sha}=await import('./fixtures/hybrid-normal-sources.mjs');
    await assert.rejects(resolver(context,sha(accessScope(f.user)),f.user,req),e=>e.status===413);
    assert.deepEqual(passed.selected,context);assert.equal(passed.incoming,req);
  }
});

test('permission revocation and a changed corporate identity reject cached originals',async()=>{
  const f=syntheticNormalSources(),source=make(f);await source.verify(f.user);
  await assert.rejects(source.verify({...f.user,role:'ADMINISTRADOR'}),e=>e.status===403);
  f.state.denied=true;await assert.rejects(source.verify(f.user),e=>e.status===403);
});

test('read errors and budget refusals stay errors, never empty financial data',async()=>{
  for(const status of [403,413,502]){
    const f=syntheticNormalSources(),source=make(f);f.state.status=status;
    await assert.rejects(source.verify(f.user),e=>e.status===status);
    assert.throws(()=>source.datasetIdentity,e=>e.status===409);
  }
});

test('real revision changes reject the cohort; identical acquisition dates do not grant a new revision',async()=>{
  const f=syntheticNormalSources(),source=make(f);await source.verify(f.user);f.state.revision='toolbox-synthetic-2';
  await assert.rejects(source.verify(f.user),e=>e.status===409);
});

test('an incompatible native cache response is rejected without replacing its revision',async()=>{
  const f=syntheticNormalSources(),source=make(f);await source.verify(f.user);f.state.changed=true;
  await assert.rejects(source.read('/api/flujo-inventario-gtc/sales',params(f.context),f.user),e=>e.status===409);
});

test('sources cannot be selected through browser parameters, writes, extra years or different contexts',async()=>{
  const f=syntheticNormalSources(),source=make(f);await source.verify(f.user);
  for(const [resource,p]of [['hybrid-plan',params(f.context)],['sales',params(contexts[1])],['sales',params(f.context,{actualizar:'1'})],['budget',params(f.context,{anio:'2028'})]])
    await assert.rejects(source.read('/api/flujo-inventario-gtc/'+resource,p,f.user),e=>e.status===400);
  assert.throws(()=>createHybridNormalSourceFactory()({...f.context,year:2027},request()),e=>e.status===400);
  assert.throws(()=>createHybridNormalSourceFactory()(f.context),e=>e.status===403);
  assert.equal(forbiddenCalls(),0);
});
