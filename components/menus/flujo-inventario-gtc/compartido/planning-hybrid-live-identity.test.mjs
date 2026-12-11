import test,{mock}from'node:test';import assert from'node:assert/strict';import{createHash}from'node:crypto';
import{f,prior,capture,recorded}from'./planning-hybrid-stocks.fixtures.mjs';
import{simulatedSdk}from'../../../../app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/hybrid-sources/live-reader.fixtures.mjs';
const{createTbxReader}=await import('../../../../app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/tbx/reader.ts');
const{createHybridLiveInventoryReader}=await import('../../../../app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/hybrid-sources/live-reader.ts');
const{deriveHybridReceiptSnapshot,hybridReceiptSource}=await import('./planning-hybrid-receipts.ts');
const{deriveHybridStockSnapshot,hybridStockSource}=await import('./planning-hybrid-stocks.ts');
const{distributeBaseCommercial}=await import('./intermediate-base-planning.ts');
const{simulateJointReplenishment}=await import('./intermediate-replenishment.ts');
const{createIntermediatePlanningAdapter}=await import('./intermediate-planning-adapter.ts');
const{jointProjectedReceipts}=await import('./intermediate-receipt-presentation.ts');
const{auxiliaryCoverageCosts}=await import('./coverage-cost-horizon.ts');
const{preparePlanningRuntime,createPlanningRuntimeRegistry,planningRuntimeContextKey,EXPERIMENTAL_PLANNING_POLICIES}=await import('./planning-scenario-runtime.ts');
const{planningRuntimeOriginalSignature,planningRuntimeValidity}=await import('./planning-scenario-runtime-identity.ts');
const{currentRuntimeOriginalsMatch}=await import('./planning-current-source-compatibility.ts');
const{createPlanningEditorEngine}=await import('./planning-scenario-editor-engine.ts');
const{validateObservedPlanningSnapshot}=await import('./observed-inventory-planning.ts');
const{createHybridInventorySourceCache}=await import('./planning-hybrid-inventory-cache.ts');
const{createHybridInventoryGet}=await import('../../../../app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/hybrid-sources/handler.ts');
mock.method(Date,'now',()=>f.now);
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
async function source(generation){
 const sdk=simulatedSdk({generation}),reader=createTbxReader(sdk,'us-east4',{now:()=>f.now+generation*1000,allowDataReads:()=>true});
 const bundle=await createHybridLiveInventoryReader(reader.readInventory,()=>f.now+generation*1000).read(recorded.context,recorded.identity);
 const snapshot=deriveHybridStockSnapshot(deriveHybridReceiptSnapshot(f.s,hybridReceiptSource(bundle,recorded.identity.permissionScope),f.now,capture.c.input.history),hybridStockSource(bundle,recorded.identity.permissionScope),f.now);
 const commercial=distributeBaseCommercial(snapshot,prior.totals,{recoverCoverage:true,alignOctoberActual:true});
 const replenishment=simulateJointReplenishment(snapshot,commercial,f.anchor,{scenario:'base-september',allocationPolicy:'future-coverage',now:f.now});
 const coverageHorizon=auxiliaryCoverageCosts(snapshot,commercial,capture.input.budget,f.now);
 const viewInput={...f.input,finance:{snapshot,active:true,loading:false,error:null},commercial:{distribution:commercial,loading:false,error:null},projectedReceipts:jointProjectedReceipts(snapshot,f.anchor),replenishment,coverageHorizon};
 const adapter=createIntermediatePlanningAdapter(viewInput),revisions={...prior.revisions,snapshot:snapshot.revision,commercial:commercial.revision};
 return{snapshot,bundle,sdk,input:{...prior,revisions,expectedRevisions:revisions,commercial,readScope:s=>adapter.read(s)},inventory:{...capture.c.input,snapshot},
 indicators:{...capture.input},generalMonths:capture.c.original.inventory.general.map(m=>({month:m.month,sales:m.sales,cost:m.cost})),adapter,viewInput};
}
const a=await source(1),b=await source(2),prepared=await preparePlanningRuntime(a);
const payload=p=>({identity:recorded.identity,context:p.input.context,snapshot:p.snapshot,catalog:p.indicators.catalog,commercial:p.input.totals,distribution:p.input.commercial,
 businesses:p.input.businesses??null,historyVersion:p.inventory.historyVersion,sourceModifiedAt:p.inventory.sourceModifiedAt,history:p.inventory.history,anchor:p.inventory.anchor,
 generalMonths:p.generalMonths,budget:p.indicators.budget,accounting:p.indicators.accounting,reference:p.indicators.reference});
const signature=p=>digest(planningRuntimeOriginalSignature(payload(p)));
test('live execution evidence changes without altering prepared financial results or nested original signatures',()=>{
 assert.notEqual(a.bundle.tables.stock.capture.jobId,b.bundle.tables.stock.capture.jobId);assert.notEqual(a.bundle.retrievedAt,b.bundle.retrievedAt);
 assert.equal(signature(a),signature(b));assert.equal(a.snapshot.revision,b.snapshot.revision);
 assert.deepEqual(a.snapshot.study.reconstruction,b.snapshot.study.reconstruction);assert.deepEqual(a.snapshot.commercial,b.snapshot.commercial);
});
for(const state of ['original','applied','draft'])test('live '+state+' session, protections and originals survive repeated metadata-only navigation',async()=>{
 const registry=createPlanningRuntimeRegistry(async()=>prepared,recorded.identity),key=signature(a),context=planningRuntimeContextKey(a.input.context,recorded.identity),entry=await registry.prepare(key,a);
 registry.observe(context,key,planningRuntimeValidity(a.snapshot,a.indicators.catalog));
 if(state!=='original'){
  const engine=createPlanningEditorEngine(entry.session.original,entry.session.sources,EXPERIMENTAL_PLANNING_POLICIES),cell={key:'live-BOTIN12',scope:{kind:'type',gender:'MUJER',type:'BOTIN'},month:12,field:'sales'};
  let r=engine.run({kind:'commit',cell,text:'100'});assert.equal(r.error,null);
  if(state==='applied')r=engine.run({kind:'apply',sources:entry.session.sources});assert.equal(r.error,null);entry.session=r.session;
 }
 const session=entry.session;
 assert.equal(currentRuntimeOriginalsMatch(entry,payload(b),f.now),true);
 for(let i=0;i<3;i++)for(const [gender,type]of [['__GTC_ALL__','__GTC_ALL__'],['"MUJER"','__GTC_ALL__'],['"MUJER"','"BOTIN"'],['__GTC_ALL__','__GTC_ALL__']]){
  const observed=registry.observe(context,signature(b),planningRuntimeValidity(b.snapshot,b.indicators.catalog));assert.equal(observed.error,null);assert.equal(observed.entry,entry);
  if(gender==='__GTC_ALL__')assert.equal(entry.session.original.inventory.general.length,12);
  else assert(registry.read(entry,{...f.context,collection:'__GTC_ALL__',gender,type}).rows.length);
  assert.equal(entry.session,session);
 }
 assert.equal(entry.session.applied.version,state==='applied'?1:0);assert.equal(!!entry.session.draft,state==='draft');registry.dispose();
});
test('a live receipt/stock refresh cannot hide real amounts, source revisions, provenance, context or permission changes',async()=>{
 const registry=createPlanningRuntimeRegistry(async()=>prepared,recorded.identity),entry=await registry.prepare(signature(a),a);
 for(const mutate of [p=>p.identity.permissionScope='other',p=>p.context.className='OTHER',p=>p.snapshot.hybridStocks.source.table.rows[0].STOCK_COST='123',
   p=>p.snapshot.hybridStocks.source.table.revision='changed',p=>p.snapshot.hybridReceipts.source.table.capture.sqlHash='changed']){
  const p=structuredClone(payload(b));mutate(p);assert.equal(currentRuntimeOriginalsMatch(entry,p,f.now),false);
 }
 registry.dispose();
});
test('expired live complement blocks even if someone extends only the outer original lease',()=>{
 const n=structuredClone(a.snapshot);n.hybridStocks.source.table.validity.expiresAt=new Date(f.now-1).toISOString();
 n.expiresAt=new Date(f.now+300000).toISOString();assert.throws(()=>validateObservedPlanningSnapshot(n,f.context,f.now),/vencido/);
});
test('a successful empty simulated extraction preserves original historical amounts and continuity',async()=>{
 const sdk=simulatedSdk({rows:{stock:[],receipts:[]}}),reader=createTbxReader(sdk,'us-east4',{now:()=>f.now,allowDataReads:()=>true});
 const bundle=await createHybridLiveInventoryReader(reader.readInventory,()=>f.now).read(recorded.context,recorded.identity);
 const n=deriveHybridStockSnapshot(deriveHybridReceiptSnapshot(f.s,hybridReceiptSource(bundle,recorded.identity.permissionScope),f.now,capture.c.input.history),hybridStockSource(bundle,recorded.identity.permissionScope),f.now);
 const fields=['month','groupId','opening','receipts','adjustments','observedCost','closing'],amounts=s=>s.study.reconstruction.rows.map(r=>Object.fromEntries(fields.map(k=>[k,r[k]])));
 assert.deepEqual(amounts(n),amounts(f.s));assert(n.hybridReceipts.decisions.every(d=>!d.accepted&&d.availability==='absent'));
});
test('failed revalidation preserves applied changes plus a pending draft; identical renewal restores that exact session',async()=>{
 const registry=createPlanningRuntimeRegistry(async()=>prepared,recorded.identity),key=signature(a),context=planningRuntimeContextKey(a.input.context,recorded.identity),entry=await registry.prepare(key,a);
 registry.observe(context,key,planningRuntimeValidity(a.snapshot,a.indicators.catalog));
 const engine=createPlanningEditorEngine(entry.session.original,entry.session.sources,EXPERIMENTAL_PLANNING_POLICIES),cell={key:'retained-draft12',scope:{kind:'type',gender:'MUJER',type:'BOTIN'},month:12,field:'sales'};
 let result=engine.run({kind:'commit',cell,text:'100'});assert.equal(result.error,null);
 result=engine.run({kind:'apply',sources:entry.session.sources});assert.equal(result.error,null);
 result=engine.run({kind:'commit',cell,text:'101'});assert.equal(result.error,null);entry.session=result.session;
 const session=entry.session,original=session.original,applied=session.applied,draft=session.draft;assert(draft);assert.equal(applied.version,1);
 const legacyError=new(class TbxReadError extends Error{status=403;})('Retained previous reader');
 const denied=createHybridLiveInventoryReader(async()=>{throw legacyError;},()=>f.now);
 const get=createHybridInventoryGet(async()=>({user:{},status:200,error:null}),()=>recorded.identity.permissionScope,denied.read,()=>true);
 let fail=false;const cache=createHybridInventorySourceCache(recorded.identity,async path=>fail?get(new Request('http://localhost'+path)):Response.json(a.bundle),()=>f.now);
 await cache.read(recorded.context);fail=true;
 try{await cache.read(recorded.context,true);assert.fail('Expected a refused revalidation');}catch(error){registry.suspend(context,error.message);assert.match(error.message,/autorizacion/);}
 assert.equal(entry.session,session);assert.equal(entry.session.original,original);assert.equal(entry.session.applied,applied);assert.equal(entry.session.draft,draft);assert(entry.sourceConflict);
 assert.equal(currentRuntimeOriginalsMatch(entry,payload(b),f.now),true);
 const restored=registry.observe(context,signature(b),planningRuntimeValidity(b.snapshot,b.indicators.catalog));assert.equal(restored.error,null);assert.equal(restored.entry,entry);assert.equal(entry.session,session);
 const changed=structuredClone(payload(b));changed.snapshot.hybridStocks.source.table.rows[0].STOCK_COST='123';
 assert.equal(currentRuntimeOriginalsMatch(entry,changed,f.now),false);assert.equal(entry.session.applied,applied);assert.equal(entry.session.draft,draft);registry.dispose();
});
