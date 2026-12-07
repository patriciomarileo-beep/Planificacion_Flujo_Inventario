import test from 'node:test';
import assert from 'node:assert/strict';
import { capturedIndicators } from './planning-scenario-indicators.fixtures.mjs';
import { capturedScenarioInput } from './planning-scenario.fixtures.mjs';
const runtime=await import('./planning-scenario-runtime.ts');
const identity=await import('./planning-scenario-runtime-identity.ts');
const {createPlanningEditorEngine}=await import('./planning-scenario-editor-engine.ts');
const {createPlanningRuntimeEditor}=await import('./planning-scenario-editor.ts');
const {createIntermediatePlanningAdapter}=await import('./intermediate-planning-adapter.ts');
const captured=await capturedIndicators(),x=captured.c,prior=await capturedScenarioInput();
const viewInput={...x.context.input,commercial:{distribution:prior.commercial,loading:false,error:null},
  replenishment:x.original.inventory.distribution,coverageHorizon:captured.original.indicators.source.horizon};
const adapter=createIntermediatePlanningAdapter(viewInput);
const source={input:{...prior,readScope:s=>adapter.read(s)},adapter,viewInput,inventory:{...x.input},
  indicators:{...captured.input},generalMonths:x.original.inventory.general.map(m=>({month:m.month,sales:m.sales,cost:m.cost}))};
const prepared=await runtime.preparePlanningRuntime(source),now=source.inventory.now;
const payload={context:source.input.context,snapshot:source.inventory.snapshot,catalog:source.indicators.catalog,
  revisions:source.input.revisions,totals:source.input.totals,history:source.inventory.history};
const signature=v=>identity.planningRuntimeOriginalSignature(v);
const key=signature(payload),context=runtime.planningRuntimeContextKey(source.input.context);
const renewed=()=>({...identity.planningRuntimeValidity(payload.snapshot,payload.catalog),
  snapshotCheckedAt:new Date(now+31_000).toISOString(),snapshotExpiresAt:new Date(now+331_000).toISOString(),catalogExpiresAt:new Date(now+331_000).toISOString()});
async function setup(){let builds=0;const registry=runtime.createPlanningRuntimeRegistry(async()=>{builds++;return prepared;});
  const entry=await registry.prepare(key,source);registry.observe(context,key,identity.planningRuntimeValidity(payload.snapshot,payload.catalog));
  return {registry,entry,builds:()=>builds};}
const cell={key:'BOTIN-sales-12',scope:{kind:'type',gender:'MUJER',type:'BOTIN'},field:'sales',month:12};
const sales=(s,scope='type')=>scope==='general'?s.commerce.months[11].general.sales:
  scope==='gender'?s.commerce.months[11].genders.find(g=>g.gender==='MUJER').sales:s.commerce.months[11].groups.find(g=>g.type==='BOTIN'&&g.gender==='MUJER').sales;

test('renewal removes only lease metadata from identity and retains financial provenance',()=>{
  const next=structuredClone(payload);next.snapshot.checkedAt=renewed().snapshotCheckedAt;next.snapshot.expiresAt=renewed().snapshotExpiresAt;
  next.catalog.expiresAt=renewed().catalogExpiresAt;assert.equal(signature(next),key);
  next.snapshot.fetchedAt='2026-01-01T00:00:00Z';assert.notEqual(signature(next),key);
});
for(const change of ['revision','amount','provenance','catalog','context'])test('identity detects real change: '+change,()=>{
  const next=structuredClone(payload);
  if(change==='revision')next.snapshot.revision+=' changed';
  if(change==='amount')next.snapshot.study.input.composition.groups[0].numerator+='1';
  if(change==='provenance')next.snapshot.sources.financial.table+=' changed';
  if(change==='catalog')next.catalog.combinations[0].type='DIFFERENT';
  if(change==='context')next.context.brand='OTHER';
  assert.notEqual(signature(next),key);
});
test('applied BOTIN 100 and all higher levels survive renewal without a rebuild',async()=>{
  const {registry,entry,builds}=await setup(),engine=createPlanningEditorEngine(entry.session.original,entry.session.sources,runtime.EXPERIMENTAL_PLANNING_POLICIES);
  assert.equal(engine.run({kind:'commit',cell,text:'100'}).error,null);
  const result=engine.run({kind:'apply',sources:entry.session.sources});assert.equal(result.error,null);entry.session=result.session;
  const held=entry.session,original=entry.session.original;
  const observation=registry.observe(context,key,renewed());assert.equal(observation.entry,entry);assert.equal(entry.session,held);assert.equal(entry.session.original,original);
  assert.equal(sales(entry.session.applied.commercial),100);assert.equal(sales(entry.session.applied.commercial,'gender'),697.052218021);
  assert.equal(sales(entry.session.applied.commercial,'general'),2051.520989761);assert.equal(builds(),1);
  assert.equal(entry.validity.snapshotCheckedAt,renewed().snapshotCheckedAt);assert(runtime.planningRuntimeEntryCurrent(entry,now+31_000));
});
test('pending draft and cell checkpoint survive a lease renewal by reference',async()=>{
  const {registry,entry}=await setup(),engine=createPlanningEditorEngine(entry.session.original,entry.session.sources,runtime.EXPERIMENTAL_PLANNING_POLICIES);
  const result=engine.run({kind:'text',cell,text:'100'});entry.session=result.session;const before=entry.session;
  registry.observe(context,key,renewed());assert.equal(entry.session,before);assert(entry.session.draft.edit);assert.equal(entry.session.applied.version,0);
});
test('a changed financial key retains applied and draft, reports conflict, and does not build replacement',async()=>{
  const {registry,entry,builds}=await setup(),engine=createPlanningEditorEngine(entry.session.original,entry.session.sources,runtime.EXPERIMENTAL_PLANNING_POLICIES);
  entry.session=engine.run({kind:'commit',cell,text:'100'}).session;const before=entry.session;
  const conflict=registry.observe(context,'different-financial-content',renewed());assert.equal(conflict.entry,entry);assert.match(conflict.error,/revisiones cambiaron/);
  assert.equal(entry.session,before);assert.equal(registry.retained(context),entry);assert.equal(builds(),1);
  assert.equal(runtime.planningRuntimeEntryCurrent(entry,now),false);
});
test('expiry still blocks entry after renewal; invalid dates and future checks cannot grant availability',async()=>{
  const {registry,entry}=await setup();registry.observe(context,key,renewed());
  assert.equal(runtime.planningRuntimeEntryCurrent(entry,now+332_000),false);
  for(const patch of [{snapshotExpiresAt:'invalid'},{catalogExpiresAt:'invalid'},{snapshotCheckedAt:new Date(now+100_000).toISOString()}]){
    entry.validity={...renewed(),...patch};assert.equal(runtime.planningRuntimeEntryCurrent(entry,now+31_000),false);
  }
  entry.validity={...renewed(),snapshotCheckedAt:new Date(now+76_000).toISOString()};
  assert(runtime.planningRuntimeEntryCurrent(entry,now+31_000)); // Same 60-second clock tolerance as the existing reader.
});
test('temporary source failure retains session and compatible revalidation can recover it',async()=>{
  const {registry,entry}=await setup(),session=entry.session;registry.suspend(context,'No se pudo verificar la revisión.');
  assert.equal(registry.retained(context).session,session);assert.equal(runtime.planningRuntimeEntryCurrent(entry,now),false);
  registry.observe(context,key,renewed());assert.equal(entry.session,session);assert(runtime.planningRuntimeEntryCurrent(entry,now+31_000));
});
test('a conflicting renewal in one context does not alter another context binding',async()=>{
  const {registry,entry}=await setup();const otherContext=runtime.planningRuntimeContextKey({...source.input.context,className:'VESTUARIO'});
  assert.equal(registry.retained(otherContext),null);assert.notEqual(otherContext,context);
  assert.notEqual(runtime.planningRuntimeContextKey({...source.input.context,year:2027}),context);
  assert.notEqual(runtime.planningRuntimeContextKey({...source.input.context,brand:'KEDS'}),context);
  assert.throws(()=>registry.observe(otherContext,key,renewed()),/otro contexto/);assert.equal(registry.retained(context),entry);
});
test('a late worker result after source invalidation cannot replace the applied or draft',async()=>{
  const {entry}=await setup();let current=true,terminated=false;const messages=[];
  const worker={postMessage:m=>messages.push(m),terminate:()=>{terminated=true;},onmessage:null,onerror:null};
  const editor=createPlanningRuntimeEditor(entry,runtime.EXPERIMENTAL_PLANNING_POLICIES,()=>{},()=>worker,()=>current);
  const previous=entry.session;editor.text(cell,'100',String(sales(previous.original)));const operation=editor.commit(cell);
  const command=messages.at(-1);current=false;
  const result=createPlanningEditorEngine(previous.original,previous.sources,runtime.EXPERIMENTAL_PLANNING_POLICIES).run(command.message);
  worker.onmessage({data:{id:command.id,result}});assert.equal(await operation,false);assert.equal(entry.session,previous);
  assert.equal(editor.snapshot().canApply,false);assert(editor.snapshot().pending);assert(terminated);editor.dispose();
});
test('expired originals block text and publication before any financial message is sent',async()=>{
  const {entry}=await setup(),messages=[];const worker={postMessage:m=>messages.push(m),terminate(){},onmessage:null,onerror:null};
  const editor=createPlanningRuntimeEditor(entry,runtime.EXPERIMENTAL_PLANNING_POLICIES,()=>{},()=>worker,()=>false);
  editor.text(cell,'100','74');assert.equal(await editor.apply(),false);assert.equal(messages.length,1);assert.equal(entry.session.applied.version,0);editor.dispose();
});
