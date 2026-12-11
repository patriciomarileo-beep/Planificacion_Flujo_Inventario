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


const {currentRuntimeOriginalsMatch}=await import('./planning-current-source-compatibility.ts');
const {CURRENT_PLANNING_MODEL}=await import('./planning-data-model.ts');
const {baseReceiptAnchor}=await import('./intermediate-base-planning.ts');
const incoming=()=>({identity:CURRENT_PLANNING_MODEL,context:structuredClone(source.input.context),
 snapshot:structuredClone(source.inventory.snapshot),catalog:structuredClone(source.indicators.catalog),
 commercial:structuredClone(source.input.totals),distribution:structuredClone(source.input.commercial),businesses:structuredClone(source.input.businesses??null),
 historyVersion:source.inventory.historyVersion,sourceModifiedAt:source.inventory.sourceModifiedAt,history:structuredClone(source.inventory.history),
 anchor:structuredClone(source.inventory.anchor),generalMonths:structuredClone(source.generalMonths),
 budget:structuredClone(source.indicators.budget),accounting:structuredClone(source.indicators.accounting),reference:structuredClone(source.indicators.reference)});

test('Current original proof matches the consumed production builder inputs',async()=>{
 const {entry}=await setup();assert.equal(currentRuntimeOriginalsMatch(entry,incoming(),now),true);
});
test('presentation-only General fields can change the legacy signature without changing financial originals',async()=>{
 const {entry,registry}=await setup(),next=incoming();
 const raw={...next,generalMonths:next.generalMonths.map(m=>({...m,phase:'preparing',receiptsOrigin:'presentation metadata'}))};
 const later={...raw,generalMonths:raw.generalMonths.map(m=>({...m,phase:'ready',receiptsOrigin:'presentation ready'}))};
 assert.notEqual(signature(raw),signature(later));
 registry.observe(context,'auxiliary-signature-only',renewed());assert(entry.sourceConflict);
 const session=entry.session;
 assert.equal(currentRuntimeOriginalsMatch(entry,later,now),true);
 registry.observe(context,entry.key,identity.planningRuntimeValidity(later.snapshot,later.catalog));
 assert.equal(entry.sourceConflict,null);assert.equal(entry.session,session);
});
test('the validated receipt anchor, not its changing upstream presentation ID, binds originals',async()=>{
 const {entry}=await setup(),next=incoming(),raw=structuredClone(source.inventory.anchor);
 raw.id='different-upstream-presentation-id';
 const a=baseReceiptAnchor(next.snapshot,source.inventory.anchor),b=baseReceiptAnchor(next.snapshot,raw);
 assert.deepEqual(a,b);next.anchor=b;
 assert.equal(currentRuntimeOriginalsMatch(entry,next,now),true);
});
test('object property order is not a financial change and lease renewal can unblock the retained entry',async()=>{
 const {entry}=await setup(),next=incoming();next.context={year:2026,className:next.context.className,brand:next.context.brand};
 next.snapshot={...next.snapshot,checkedAt:new Date(now+31000).toISOString(),expiresAt:new Date(now+331000).toISOString()};
 next.catalog.expiresAt=new Date(now+331000).toISOString();
 assert.equal(currentRuntimeOriginalsMatch(entry,next,now+31000),true);
});
for(const field of ['snapshot revision','snapshot data','snapshot provenance','acquisition provenance','commercial totals','distribution','business','history','M2 anchor','M2 revision','general sales','general cost','catalog','budget','accounting','reference','brand','class','year','permissions','model'])test('unchanged revision never authorizes incompatible original: '+field,async()=>{
 const {entry}=await setup(),n=incoming();
 if(field==='snapshot revision')n.snapshot.revision+=' changed';
 if(field==='snapshot data')n.snapshot.study.input.composition.groups[0].numerator+='1';
 if(field==='snapshot provenance')n.snapshot.sources.financial.table+=' changed';
 if(field==='acquisition provenance')n.snapshot.fetchedAt='2026-01-01T00:00:00Z';
 if(field==='commercial totals')n.commercial.scenarios[0].months[0].sales+=1;
 if(field==='distribution')n.distribution.months[11].unassignedSales='999';
 if(field==='business')n.businesses={changed:true};
 if(field==='history')n.history[0].receipts+=1;
 if(field==='M2 anchor')n.anchor.months[0].value+=1;
 if(field==='M2 revision')n.historyVersion+=' changed';
 if(field==='general sales')n.generalMonths[0].sales+=1;
 if(field==='general cost')n.generalMonths[0].cost+=1;
 if(field==='catalog')n.catalog.combinations[0].type='OTHER';
 if(field==='budget')n.budget={changed:true};
 if(field==='accounting')n.accounting={changed:true};
 if(field==='reference')n.reference={changed:true};
 if(field==='brand')n.context.brand='KEDS';
 if(field==='class')n.context.className='VESTUARIO';
 if(field==='year')n.context.year=2027;
 if(field==='permissions')n.identity={...n.identity,permissionScope:'OTHER'};
 if(field==='model')n.identity={...n.identity,model:'tbx'};
 assert.equal(currentRuntimeOriginalsMatch(entry,n,now),false);
});
test('expired, future-dated and stale leases cannot recover a session',async()=>{
 const {entry}=await setup();
 for(const patch of [{expiresAt:new Date(now-1).toISOString()},{checkedAt:new Date(now+61000).toISOString()}]){
  const n=incoming();Object.assign(n.snapshot,patch);assert.equal(currentRuntimeOriginalsMatch(entry,n,now),false);
 }
 const n=incoming();entry.validity=renewed();assert.equal(currentRuntimeOriginalsMatch(entry,n,now),false);
});
test('proof and recovery preserve the actual applied scenario and financial protections by reference',async()=>{
 const {entry,registry,builds}=await setup(),engine=createPlanningEditorEngine(entry.session.original,entry.session.sources,runtime.EXPERIMENTAL_PLANNING_POLICIES);
 engine.run({kind:'commit',cell,text:'100'});const result=engine.run({kind:'apply',sources:entry.session.sources});assert.equal(result.error,null);entry.session=result.session;
 const held=entry.session,original=entry.session.original;registry.observe(context,'auxiliary',renewed());
 assert.equal(currentRuntimeOriginalsMatch(entry,incoming(),now),true);
 registry.observe(context,entry.key,identity.planningRuntimeValidity(payload.snapshot,payload.catalog));
 assert.equal(entry.session,held);assert.equal(entry.session.original,original);assert.equal(sales(entry.session.applied.commercial),100);assert.equal(builds(),1);
});
test('proof and recovery preserve a pending draft without transferring it to another original',async()=>{
 const {entry,registry}=await setup(),engine=createPlanningEditorEngine(entry.session.original,entry.session.sources,runtime.EXPERIMENTAL_PLANNING_POLICIES);
 entry.session=engine.run({kind:'text',cell,text:'100'}).session;const held=entry.session;
 registry.observe(context,'auxiliary',renewed());assert.equal(currentRuntimeOriginalsMatch(entry,incoming(),now),true);
 registry.observe(context,entry.key,identity.planningRuntimeValidity(payload.snapshot,payload.catalog));assert.equal(entry.session,held);assert(entry.session.draft.edit);
});
test('the proof cannot be used for a direct TBX session',async()=>{
 const {entry}=await setup();assert.equal(currentRuntimeOriginalsMatch({...entry,direct:{}},incoming(),now),false);
});
