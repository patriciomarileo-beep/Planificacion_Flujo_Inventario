import test,{mock} from 'node:test';
import assert from 'node:assert/strict';
import { capturedIndicators } from './planning-scenario-indicators.fixtures.mjs';
import { capturedScenarioInput } from './planning-scenario.fixtures.mjs';
const models=await import('./planning-data-model.ts');
const runtime=await import('./planning-scenario-runtime.ts');
const {createIntermediatePlanningAdapter}=await import('./intermediate-planning-adapter.ts');
const {createPlanningEditorEngine}=await import('./planning-scenario-editor-engine.ts');
const {createPlanningRuntimeEditor}=await import('./planning-scenario-editor.ts');
const {planningRuntimeValidity}=await import('./planning-scenario-runtime-identity.ts');
const {currentRuntimeOriginalsMatch}=await import('./planning-current-source-compatibility.ts');
const {createPlanningDataCache}=await import('./planning-data-cache.ts');
const {createObservedPlanningCache}=await import('./observed-inventory-client.ts');
const capture=await capturedIndicators(),x=capture.c,prior=await capturedScenarioInput();
mock.method(Date,'now',()=>x.input.now);
const scope={...prior.context,collection:'__GTC_ALL__',gender:JSON.stringify('MUJER'),type:JSON.stringify('BOTIN')};
const cell={key:'hybrid-botin-sales-12',scope:{kind:'type',gender:'MUJER',type:'BOTIN'},field:'sales',month:12};
const sales=s=>s.commerce.months[11].groups.find(g=>g.gender==='MUJER'&&g.type==='BOTIN').sales;
const identity=model=>models.planningModelIdentity({model,permissionScope:'hybrid-test-permissions'});
function source(model){
 const viewInput={...x.context.input,commercial:{distribution:prior.commercial,loading:false,error:null},
  replenishment:x.original.inventory.distribution,coverageHorizon:capture.original.indicators.source.horizon};
 const adapter=createIntermediatePlanningAdapter(viewInput),datasetId=models.planningModelKey(identity(model),prior.datasetId);
 return {input:{...prior,datasetId,expectedDatasetId:datasetId,readScope:s=>adapter.read(s)},adapter,viewInput,inventory:{...x.input},
  indicators:{...capture.input},generalMonths:x.original.inventory.general.map(m=>({month:m.month,sales:m.sales,cost:m.cost}))};
}
function transport(){let engine,binding;const worker={onmessage:null,onerror:null,terminate(){},postMessage(m){
 if(m.init){binding=m.binding;engine=createPlanningEditorEngine(m.init.original,m.init.sources,m.init.policies);return;}
 const result=engine.run(m.message);queueMicrotask(()=>worker.onmessage?.({data:{id:m.id,binding,result}}));
}};return worker;}
async function setup(){
 const prepare=async model=>{
  const s=source(model),id=identity(model);
  const registry=runtime.createPlanningRuntimeRegistry(undefined,id,
   (entry,policies,notify,_worker,isCurrent)=>createPlanningRuntimeEditor(entry,policies,notify,transport,isCurrent));
  const entry=await registry.prepare('same-key',s);
  const context=runtime.planningRuntimeContextKey(s.input.context,id);
  registry.observe(context,entry.key,planningRuntimeValidity(s.inventory.snapshot,s.indicators.catalog));
  return {source:s,registry,entry,context};
 };
 return {current:await prepare('current'),hybrid:await prepare('hybrid')};
}
async function commit(editor,value){editor.text(cell,String(value),'original');assert.equal(await editor.commit(cell),true,editor.snapshot().error);}
const incoming=r=>({identity:r.entry.binding.identity,context:r.source.input.context,snapshot:r.source.inventory.snapshot,
 catalog:r.source.indicators.catalog,commercial:r.source.input.totals,distribution:r.source.input.commercial,businesses:r.source.input.businesses,
 historyVersion:r.source.inventory.historyVersion,sourceModifiedAt:r.source.inventory.sourceModifiedAt,history:r.source.inventory.history,
 anchor:r.source.inventory.anchor,generalMonths:r.source.generalMonths,budget:r.source.indicators.budget,accounting:r.source.indicators.accounting,
 reference:r.source.indicators.reference});

test('Hybrid has its own model identity while explicitly using only the current source contract',()=>{
 assert.equal(models.PLANNING_DATA_MODELS.hybrid,'Modelo híbrido');
 assert.notEqual(models.planningModelKey(identity('current'),'same'),models.planningModelKey(identity('hybrid'),'same'));
 assert.deepEqual(models.planningHistoricalBoundary('hybrid'),{model:'hybrid',contract:'h4.2c-toolbox',state:'existing-reader'});
 models.assertCurrentPlanningReader(identity('hybrid'));assert.throws(()=>models.assertCurrentPlanningReader(identity('tbx')),/lectores/);
});

test('production preparation gives Hybrid identical financial originals, indicators and row values',async()=>{
 const {current:a,hybrid:b}=await setup(),first=a.entry.session.original,second=b.entry.session.original;
 assert.notEqual(a.entry,b.entry);assert.notEqual(a.entry.session,b.entry.session);assert.notEqual(first.identity.key,second.identity.key);
 assert.equal(b.entry.binding.identity.model,'hybrid');assert.equal(second.tbx,undefined);
 const money=s=>s.inventory.scopes.map(p=>({id:p.id,scope:p.scope,months:p.months.map(m=>({month:m.month,opening:m.opening,
  receipts:m.receipts,cost:m.cost,adjustments:m.adjustments,closing:m.closing,availability:m.availability,partial:m.partial}))}));
 assert.deepEqual(money(first),money(second));
 const indicators=s=>s.indicators.points.map(p=>({key:p.key,value:p.value,classification:p.classification,partial:p.partial}));
 assert.deepEqual(indicators(first),indicators(second));
 // Event callbacks belong to each adapter instance; compare all serializable row values and provenance.
 assert.deepEqual(JSON.parse(JSON.stringify(a.registry.read(a.entry,scope).rows)),JSON.parse(JSON.stringify(b.registry.read(b.entry,scope).rows)));
 assert.throws(()=>a.registry.read(b.entry,scope),/modelo|permisos/);
 a.registry.dispose();b.registry.dispose();
});

test('Hybrid applies, propagates and discards through the existing editor without changing Current',async()=>{
 const {current:a,hybrid:b}=await setup(),original=a.entry.session;
 const editor=b.registry.editor(b.entry);await commit(editor,100);
 assert.equal(a.entry.session,original);assert.equal(a.entry.session.draft,null);
 assert.equal(await editor.apply(),true,editor.snapshot().error);assert.equal(sales(b.entry.session.applied.commercial),100);
 assert.equal(sales(a.entry.session.applied.commercial),sales(a.entry.session.original));
 const base=b.entry.session.original.commerce.months[11],now=b.entry.session.applied.commercial.commerce.months[11];
 const delta=100-sales(b.entry.session.original);
 assert(Math.abs(now.general.sales-base.general.sales-delta)<1e-8);
 assert(Math.abs(now.genders.find(g=>g.gender==='MUJER').sales-base.genders.find(g=>g.gender==='MUJER').sales-delta)<1e-8);
 const applied=b.entry.session.applied;await commit(editor,120);assert.equal(await editor.discard(),true);
 assert.equal(b.entry.session.applied,applied);assert.equal(sales(b.entry.session.applied.commercial),100);
 const currentEditor=a.registry.editor(a.entry);await commit(currentEditor,110);assert.equal(await currentEditor.apply(),true);
 assert.equal(sales(b.entry.session.applied.commercial),100);assert.equal(sales(a.entry.session.applied.commercial),110);
 a.registry.dispose();b.registry.dispose();
});

test('Hybrid renewal preserves its draft and rejects a proof belonging to Current',async()=>{
 const {current:a,hybrid:b}=await setup(),editor=b.registry.editor(b.entry);await commit(editor,100);
 const session=b.entry.session,lease=planningRuntimeValidity(b.source.inventory.snapshot,b.source.indicators.catalog);
 b.registry.observe(b.context,b.entry.key,{...lease,snapshotCheckedAt:new Date(x.input.now+1000).toISOString()});
 assert.equal(b.entry.session,session);assert(b.entry.session.draft);
 // The original check must use a non-stale lease, independently for the two namespaces.
 const fresh=incoming(b);fresh.snapshot={...fresh.snapshot,checkedAt:new Date(x.input.now+1000).toISOString()};
 assert.equal(currentRuntimeOriginalsMatch(b.entry,fresh,x.input.now+1000),true);
 assert.equal(currentRuntimeOriginalsMatch(b.entry,{...fresh,identity:identity('current')},x.input.now+1000),false);
 assert.equal(a.entry.session.draft,null);
 assert(b.registry.observe(b.context,'new-financial-content',lease).error);
 assert.equal(b.entry.session,session);assert.equal(a.entry.sourceConflict,null);
 a.registry.dispose();b.registry.dispose();
});

test('Hybrid source caches keep independent copies and never call a TBX endpoint',async()=>{
 const requests=[];
 const fetcher=async url=>{requests.push(url);return Response.json(url.includes('version')?{versions:{history:'h1',toolbox:'t1'}}:
  {source:'bigquery',cacheVersion:'{"history":"h1"}',rows:[1]});};
 const a=createPlanningDataCache(fetcher,identity('current')),b=createPlanningDataCache(fetcher,identity('hybrid'));
 await b.poll();const value=await a.read('/api/inventory-history?anio=2026');value.rows.push(2);
 assert.deepEqual((await b.read('/api/inventory-history?anio=2026')).rows,[1]);assert.equal(requests.some(url=>url.includes('/tbx')),false);
 const requests2=[],s=x.input.snapshot;
 const observed=createObservedPlanningCache(async url=>{requests2.push(url);return Response.json(s);},()=>x.input.now,identity('hybrid'));
 await observed.read({...scope});assert.equal(requests2.length,1);assert(requests2[0].includes('inventario-observado-2026'));
 assert.equal(observed.identity.model,'hybrid');
});
