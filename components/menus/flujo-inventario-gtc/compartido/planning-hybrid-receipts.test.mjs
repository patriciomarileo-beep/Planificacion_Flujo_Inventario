import test,{mock} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {capturedIndicators} from './planning-scenario-indicators.fixtures.mjs';
import {capturedScenarioInput} from './planning-scenario.fixtures.mjs';
import {capturedIntermediateContext} from './intermediate-planning-adapter.fixtures.mjs';
const {deriveHybridReceiptSnapshot,hybridReceiptSource,hybridReceiptNote}=await import('./planning-hybrid-receipts.ts');
const {validateObservedPlanningSnapshot,validateImmutableObservedPlanningSnapshot}=await import('./observed-inventory-planning.ts');
const {inventoryUnits:q,inventoryMoney:money}=await import('./inventory-distribution-money.ts');
const {distributeBaseCommercial}=await import('./intermediate-base-planning.ts');
const {simulateJointReplenishment}=await import('./intermediate-replenishment.ts');
const {createIntermediatePlanningAdapter}=await import('./intermediate-planning-adapter.ts');
const {jointProjectedReceipts}=await import('./intermediate-receipt-presentation.ts');
const {auxiliaryCoverageCosts}=await import('./coverage-cost-horizon.ts');
const {createPlanningRuntimeRegistry}=await import('./planning-scenario-runtime.ts');
const {planningRuntimeOriginalSignature,planningRuntimeValidity}=await import('./planning-scenario-runtime-identity.ts');
const {createPlanningRuntimeEditor}=await import('./planning-scenario-editor.ts');
const {createPlanningEditorEngine}=await import('./planning-scenario-editor-engine.ts');
const {createObservedPlanningCache}=await import('./observed-inventory-client.ts');
const f=await capturedIntermediateContext(),prior=await capturedScenarioInput(),capture=await capturedIndicators();
mock.method(Date,'now',()=>f.now);
const recorded=JSON.parse(readFileSync(new URL('./planning-hybrid-receipts.fixture.json',import.meta.url),'utf8'));
const source=()=>structuredClone(recorded),derived=()=>deriveHybridReceiptSnapshot(f.s,source(),f.now,capture.c.input.history);
const originalRows=f.s.study.reconstruction.rows;
const get=(snapshot,month,id)=>snapshot.study.reconstruction.rows.find(r=>r.month===month&&r.groupId===id);
const id=JSON.stringify(['MUJER','BOTIN']);
const bump=(s,month,targetDifferenceClp)=>{
 const m=f.s.study.input.months.find(m=>m.month===month),rows=s.table.rows.filter(r=>Number(r.MES)===month);
 const sum=rows.reduce((n,r)=>n+q(r.receipts_original_unit,3),0n),delta=q(m.receipts,9)+q(targetDifferenceClp,3)-sum;
 rows[0].receipts_original_unit=money(q(rows[0].receipts_original_unit,3)+delta,3);
};
test('the first Hybrid financial frame incorporates the five eligible months, preserving every direct receipt exactly',()=>{
 const next=derived();assert.deepEqual(next.hybridReceipts.decisions.filter(d=>d.accepted).map(d=>d.month),[1,2,3,5,6]);
 for(const d of next.hybridReceipts.decisions.filter(d=>d.accepted))for(const [id,value]of Object.entries(d.direct))assert.equal(get(next,d.month,id).receipts,value);
 assert(next.study.reconstruction.rows.length);assert.equal(next.kind,'hybrid-inventory-planning-2026');
});
test('original parent controls, commercial sources, adjustments, costs and input anchors are immutable',()=>{
 const before=structuredClone(f.s),next=derived();assert.deepEqual(f.s,before);
 assert.deepEqual(next.sources,f.s.sources);assert.deepEqual(next.commercial,f.s.commercial);assert.deepEqual(next.commercialBusinesses,f.s.commercialBusinesses);
 for(const m of next.study.input.months){const old=f.s.study.input.months.find(p=>p.month===m.month);
  for(const key of ['adjustments','costs','financialCost','parentObservedCost','publishedOpening','publishedClosing','anchor'])assert.deepEqual(m[key],old[key]);
 }
 assert.deepEqual(next.study.input.opening,f.s.study.input.opening);
});
test('April, July, August and September keep original per-Type receipt allocations without claiming observed zeroes',()=>{
 const next=derived();for(const month of [4,7,8,9])for(const old of originalRows.filter(r=>r.month===month))assert.equal(get(next,month,old.groupId).receipts,old.receipts);
 assert.match(hybridReceiptNote(next,7),/Escala incompatible/);assert.match(hybridReceiptNote(next,4),/original/);
});
test('the 11 CLP allowance applies only to January, February and May and never changes the general control',()=>{
 const next=derived();assert.deepEqual(next.hybridReceipts.decisions.filter(d=>d.materialityAccepted).map(d=>d.month),[1,2,5]);
 for(const d of next.hybridReceipts.decisions.filter(d=>d.materialityAccepted)){
  assert(Number(d.differenceClp)>0&&Number(d.differenceClp)<=11);
  assert.equal(d.originalControl,String(capture.c.input.history.find(r=>r.year===2026&&r.month===d.month).receipts));
  assert.equal(d.engineBudget,d.directTotal);assert.match(hybridReceiptNote(next,d.month),/no ajuste observado ni ampliación de tolerancias/);
 }
});
test('the exact 11 CLP edge is admitted, while 11.001 CLP is rejected without trimming',()=>{
 for(const [difference,accepted]of [['11',true],['11.001',false]]){
  const s=source();bump(s,1,difference);const history=structuredClone(capture.c.input.history);history.find(r=>r.year===2026&&r.month===1).receipts=Number(f.s.study.input.months[0].receipts);const next=deriveHybridReceiptSnapshot(f.s,s,f.now,history),d=next.hybridReceipts.decisions[0];assert.equal(d.accepted,accepted);
  if(!accepted)for(const old of originalRows.filter(r=>r.month===1))assert.equal(get(next,1,old.groupId).receipts,old.receipts);
 }
});
test('materiality compares the original control, without hiding its existing boundary rounding',()=>{
 const s=source();bump(s,1,'11');const next=deriveHybridReceiptSnapshot(f.s,s,f.now,capture.c.input.history);assert.equal(next.hybridReceipts.decisions[0].accepted,false);
 assert(Number(next.hybridReceipts.decisions[0].differenceClp)>11);
});

test('a surplus within 11 CLP in March is not silently admitted as technical tolerance',()=>{
 const s=source();bump(s,3,'1');const next=deriveHybridReceiptSnapshot(f.s,s,f.now,capture.c.input.history);
 assert.equal(next.hybridReceipts.decisions[2].accepted,false);assert.equal(next.hybridReceipts.decisions[2].materialityAccepted,false);
});
test('only a positive compatible remainder reaches missing Types; an absent Type remains estimated',()=>{
 const next=derived();for(const d of next.hybridReceipts.decisions.filter(d=>d.accepted)){
  const missing=next.study.reconstruction.rows.filter(r=>r.month===d.month&&!(r.groupId in d.direct));
  assert.equal(missing.reduce((n,r)=>n+q(r.receipts,9),0n),q(d.remaining,9));
 }
 assert.match(hybridReceiptNote(next,5,{gender:'"MUJER"',type:'"BOTIN"'}),/no cero observado/);
});
test('null, unrepresentable, negative and unmatched direct records retain the original monthly method',()=>{
 for(const mutate of [s=>s.table.rows.find(r=>Number(r.MES)===1).receipts_original_unit=null,
  s=>s.table.rows.find(r=>Number(r.MES)===1).receipts_original_unit='0.000000001',
  s=>s.table.rows.find(r=>Number(r.MES)===1).receipts_original_unit='-1',
  s=>s.table.rows.find(r=>Number(r.MES)===1).TIPO_NAME='UNMATCHED']){
  const s=source();mutate(s);const next=deriveHybridReceiptSnapshot(f.s,s,f.now,capture.c.input.history);assert.equal(next.hybridReceipts.decisions[0].accepted,false);assert.equal(next.hybridReceipts.decisions[0].directTotal,null);assert.equal(next.hybridReceipts.decisions[0].differenceClp,null);
  for(const old of originalRows.filter(r=>r.month===1))assert.equal(get(next,1,old.groupId).receipts,old.receipts);
 }
});
test('all reconstructed Types preserve monthly identity and uninterrupted stock carry-forward',()=>{
 const next=derived();for(const row of next.study.reconstruction.rows){
  assert.equal(q(row.opening,9)+q(row.receipts,9)+q(row.adjustments,9)-q(row.observedCost,9),q(row.closing,9));
  assert(q(row.opening,9)>=0n&&q(row.closing,9)>=0n);
  if(row.month>1)assert.equal(row.opening,get(next,row.month-1,row.groupId).closing);
 }
});
test('renewing only original leases preserves derived financial identity and the source proof',()=>{
 const first=derived(),base={...f.s,checkedAt:new Date(f.now+1000).toISOString(),expiresAt:new Date(f.now+301000).toISOString()};
 const next=deriveHybridReceiptSnapshot(base,source(),f.now+1000,capture.c.input.history);
 assert.equal(first.revision,next.revision);
 const signature=s=>planningRuntimeOriginalSignature({snapshot:s,catalog:f.catalog});
 assert.equal(signature(first),signature(next));
});
test('changed receipt content under the same mistaken revision still changes the full financial signature',()=>{
 const first=derived(),s=source();bump(s,1,'3');const next=deriveHybridReceiptSnapshot(f.s,s,f.now,capture.c.input.history);
 assert.equal(first.revision,next.revision);
 assert.notEqual(planningRuntimeOriginalSignature({snapshot:first,catalog:f.catalog}),planningRuntimeOriginalSignature({snapshot:next,catalog:f.catalog}));
});
test('ordinary full validation rejects forged direct bounds, a modified direct amount and an expired lease',()=>{
 const frame=derived();for(const mutate of [s=>s.study.reconstruction.rows.find(r=>r.month===1&&r.groupId===id).receipts='0',
  s=>s.study.input.months[0].receipts='0',s=>s.hybridReceipts.decisions[0].materialityAccepted=false]){
  const s=structuredClone(frame);mutate(s);assert.throws(()=>validateObservedPlanningSnapshot(s,f.context,f.now));
 }
 assert.throws(()=>validateObservedPlanningSnapshot({...frame,expiresAt:new Date(f.now-1).toISOString()},f.context,f.now),/vencido/);
 const immutable=validateImmutableObservedPlanningSnapshot(frame,f.context,f.now);assert(Object.isFrozen(immutable.hybridReceipts.source.table.rows));
});
test('Current source cache cannot adopt a derived Hybrid frame',async()=>{
 const s=derived(),cache=createObservedPlanningCache(async()=>Response.json(s),()=>f.now,{model:'current',permissionScope:recorded.identity.permissionScope});
 await assert.rejects(cache.read({...f.context,gender:'__GTC_ALL__',type:'__GTC_ALL__',collection:'__GTC_ALL__'}),/otro modelo/);
});
test('stock TBX and unrelated combined-package identity never enter the effective Hybrid receipt source',()=>{
 const s=source(),bundle={model:'hybrid',identity:s.identity,context:s.context,tables:{receipts:{...s.table,capture:{...s.table.capture,sourceCheckedAt:'2026-12-09T00:00:00Z'}},stock:{rows:[{STOCK_COST:'99999999999999'}]}}};
 const first=hybridReceiptSource(bundle,s.identity.permissionScope);bundle.tables.stock.rows[0].STOCK_COST='0';bundle.sourceKey='unrelated-stock-change';
 assert.deepEqual(first,hybridReceiptSource(bundle,s.identity.permissionScope));assert(!JSON.stringify(first).includes('STOCK_COST'));
});
let prepared;
async function runtimeSource(){return prepared??=(async()=>{
 const snapshot=derived(),commercial=distributeBaseCommercial(snapshot,prior.totals,{recoverCoverage:true,alignOctoberActual:true});
 const replenishment=simulateJointReplenishment(snapshot,commercial,f.anchor,{scenario:'base-september',allocationPolicy:'future-coverage',now:f.now});
 const coverageHorizon=auxiliaryCoverageCosts(snapshot,commercial,capture.input.budget,f.now);
 const viewInput={...f.input,finance:{snapshot,active:true,loading:false,error:null},commercial:{distribution:commercial,loading:false,error:null},
  projectedReceipts:jointProjectedReceipts(snapshot,f.anchor),replenishment,coverageHorizon};
 const adapter=createIntermediatePlanningAdapter(viewInput),revisions={...prior.revisions,snapshot:snapshot.revision,commercial:commercial.revision};
 return {snapshot,replenishment,source:{input:{...prior,revisions,expectedRevisions:revisions,commercial,readScope:s=>adapter.read(s)},
  inventory:{...capture.c.input,snapshot},indicators:{...capture.input},generalMonths:capture.c.original.inventory.general.map(m=>({month:m.month,sales:m.sales,cost:m.cost})),adapter,viewInput}};
})();}
test('October–December retain the original projected receipts per Type and general budget',async()=>{
 const p=await runtimeSource(),base=capture.c.original.inventory.distribution;
 for(const month of p.replenishment.months){const old=base.months.find(m=>m.month===month.month);
  assert.equal(month.budget,old.budget);assert.equal(month.assigned,old.assigned);assert.equal(month.residual,old.residual);
  for(const row of month.rows)assert.equal(row.receipts,old.rows.find(r=>r.id===row.id).receipts);
 }
});
test('production runtime initialization publishes direct receipts immediately at version zero and preserves the General',async()=>{
 const p=await runtimeSource(),registry=createPlanningRuntimeRegistry(undefined,recorded.identity),entry=await registry.prepare('hybrid-direct-original',p.source);
 assert.equal(entry.session.original.version,0);assert.equal(entry.session.draft,null);
 const view=registry.read(entry,{...f.context,collection:'__GTC_ALL__',gender:'"MUJER"',type:'"BOTIN"'});
 assert.equal(view.rows.find(r=>r.id==='receipts').cells[0].value,Number(get(p.snapshot,1,id).receipts));
 assert.match(view.rows.find(r=>r.id==='receipts').cells[0].provenance,/TB_RECEPCION_TBX/);
 for(const m of entry.session.original.inventory.general)assert.equal(m.receipts,capture.c.original.inventory.general.find(old=>old.month===m.month).receipts);
 registry.dispose();
});
test('the derived identity keeps financial days and period provenance connected to the existing calculators',async()=>{
 const p=await runtimeSource();
 const {calculatePlanningFinancialDays}=await import('./planning-financial-days.ts');
 const {intermediateMonthProvenance}=await import('./planning-month-provenance.ts');
 for(const type of ['__GTC_ALL__','\"BOTIN\"']){
  const scope={...f.context,collection:'__GTC_ALL__',gender:'\"MUJER\"',type};
  const rows=p.source.adapter.read(scope).rows;
  const read=(id,month)=>rows.find(r=>r.id===id).cells[month-1].value;
  const series=Array.from({length:12},(_,i)=>({year:2026,month:i+1,cost:read('cost',i+1),closing:read('closing',i+1)}));
  for(let month=1;month<=(type==='__GTC_ALL__'?9:12);month++){
   const expected=calculatePlanningFinancialDays(series,2026,month).value;assert(expected!==null);assert(Math.abs(read('financial-days',month)-expected)<1e-9);assert(read('financial-days',month)!==null);
  }
  const provenance=intermediateMonthProvenance(scope,p.snapshot,p.source.input.commercial,rows);
  assert.equal(provenance.get(1).label,'Hist\u00f3rico');assert.equal(provenance.get(12).label,'Proyectado');
 }
});

test('the prepared Hybrid input cannot initialize the Current model even with the same permissions',async()=>{
 const p=await runtimeSource(),registry=createPlanningRuntimeRegistry(undefined,{...recorded.identity,model:'current'});
 await assert.rejects(registry.prepare('wrong-model',p.source),/otro modelo/);registry.dispose();
});
test('existing Worker evaluator applies and discards a future sale without changing direct history',async()=>{
 const p=await runtimeSource(),transport=()=>{let engine,binding;const worker={onmessage:null,onerror:null,terminate(){},postMessage(m){
  if(m.init){binding=m.binding;engine=createPlanningEditorEngine(m.init.original,m.init.sources,m.init.policies);return;}
  const result=engine.run(m.message);queueMicrotask(()=>worker.onmessage?.({data:{id:m.id,binding,result}}));
 }};return worker;};
 const registry=createPlanningRuntimeRegistry(undefined,recorded.identity,(e,policies,notify,_worker,current)=>createPlanningRuntimeEditor(e,policies,notify,transport,current));
 const entry=await registry.prepare('hybrid-worker-original',p.source);
 // Use the actual runtime context helper rather than a separate session implementation.
 const {planningRuntimeContextKey}=await import('./planning-scenario-runtime.ts');const context=planningRuntimeContextKey(prior.context,recorded.identity);
 registry.observe(context,entry.key,planningRuntimeValidity(p.snapshot,f.catalog));const editor=registry.editor(entry),cell={key:'sale12',scope:{kind:'type',gender:'MUJER',type:'BOTIN'},month:12,field:'sales'};
 editor.text(cell,'100','original');assert.equal(await editor.commit(cell),true,editor.snapshot().error);assert.equal(await editor.apply(),true,editor.snapshot().error);
 assert.equal(registry.read(entry,{...f.context,collection:'__GTC_ALL__',gender:'"MUJER"',type:'"BOTIN"'}).rows.find(r=>r.id==='receipts').cells[0].value,Number(get(p.snapshot,1,id).receipts));
 editor.text(cell,'120','original');await editor.commit(cell);assert.equal(await editor.discard(),true);assert.equal(entry.session.draft,null);registry.dispose();
});
