import test,{mock} from 'node:test';
import assert from 'node:assert/strict';
import {f,prior,capture,source,stocks,receiptBase,stockDerived,get,id,runtimeSource,q,money,recorded} from './planning-hybrid-stocks.fixtures.mjs';
const {deriveHybridStockSnapshot,hybridStockBase,hybridStockNote,hybridStockRows}=await import('./planning-hybrid-stocks.ts');
const {validateObservedPlanningSnapshot,validateImmutableObservedPlanningSnapshot}=await import('./observed-inventory-planning.ts');
const {planningRuntimeOriginalSignature,planningRuntimeValidity}=await import('./planning-scenario-runtime-identity.ts');
const {createPlanningRuntimeRegistry,planningRuntimeContextKey}=await import('./planning-scenario-runtime.ts');
const {createObservedPlanningCache}=await import('./observed-inventory-client.ts');
const {createPlanningRuntimeEditor}=await import('./planning-scenario-editor.ts');
const {createPlanningEditorEngine}=await import('./planning-scenario-editor-engine.ts');
const {calculateInventoryAdjustment}=await import('./projection-model.ts');
mock.method(Date,'now',()=>f.now);
const context={...f.context,collection:'__GTC_ALL__',gender:'"MUJER"',type:'"BOTIN"'};

test('direct stock affects the first Hybrid snapshot only; receipt originals and all commercial amounts stay unchanged',()=>{
 const b=receiptBase(),before=structuredClone(b),next=deriveHybridStockSnapshot(b,stocks(),f.now);assert.deepEqual(b,before);
 for(const k of ['sources','commercial','commercialBusinesses','commercialReference','hybridReceipts'])assert.deepEqual(next[k],b[k]);
 for(const r of b.study.reconstruction.rows){const n=get(next,r.month,r.groupId);assert.equal(n.receipts,r.receipts);assert.equal(n.observedCost,r.observedCost);}
 assert.equal(next.method,'hybrid-current-direct-stocks-v1');assert.equal(next.study.reconstruction.status,'unreconciled');
});
test('January uses the direct December closure and January direct closure without rounding or financial hardcodes',()=>{
 const next=stockDerived(),s=stocks(),sum=(year,month)=>s.table.rows.filter(r=>Number(r.ANO)===year&&Number(r.MES)===month&&r.GENERO_NAME==='MUJER'&&r.TIPO_NAME==='BOTIN').reduce((n,r)=>n+q(r.STOCK_COST,3),0n);
 assert.equal(q(get(next,1,id).opening,9),sum(2025,12));assert.equal(q(get(next,1,id).closing,9),sum(2026,1));
});
test('every direct compatible closure is retained; no stock from different months is summed',()=>{
 const next=stockDerived();for(const d of next.hybridStocks.decisions.filter(d=>d.year===2026&&d.direct!==null))assert.equal(get(next,d.month,d.groupId).closing,d.direct);
 for(const r of next.study.reconstruction.rows)if(r.month>1)assert.equal(r.opening,get(next,r.month-1,r.groupId).closing);
});
test('all monthly identities and residuals use the existing financial equation and ledger precision',()=>{
 const next=stockDerived();for(const r of next.study.reconstruction.rows){assert.equal(q(r.opening,9)+q(r.receipts,9)+q(r.adjustments,9)-q(r.observedCost,9),q(r.closing,9));
  assert(Math.abs(Number(r.adjustments)-calculateInventoryAdjustment(Number(r.closing),Number(r.opening),Number(r.receipts),Number(r.observedCost)))<1e-9);
 }
});
test('General remains a separate original control; stock and cost discrepancies are preserved, never spread',async()=>{
 const p=await runtimeSource(),registry=createPlanningRuntimeRegistry(undefined,recorded.identity),entry=await registry.prepare('stock-general',p.source);
 const inventory=entry.session.original.inventory,control=capture.c.original.inventory.general;
 assert.deepEqual(inventory.general.filter(m=>m.month<=9),control.filter(m=>m.month<=9));
 for(const m of inventory.general)for(const field of ['sales','cost','margin'])assert.equal(m[field],control.find(p=>p.month===m.month)[field]);
 const published=p.source.inventory.history.find(m=>m.year===2026&&m.month===10);
 assert.equal(inventory.general.find(m=>m.month===10).closing,published.closing);
 assert.equal(inventory.general.find(m=>m.month===11).opening,published.closing);
 assert.deepEqual(inventory.distribution,p.replenishment);
 const c=p.snapshot.study.reconstruction.controls.find(c=>c.month===8);assert.notEqual(c.difference,'0');assert.equal(q(c.difference,9),q(c.publishedClosing,9)-q(c.closing,9));registry.dispose();
});
test('missing stock is an explicit original-method fallback, not an observed zero',()=>{
 const n=stockDerived(),missing=JSON.stringify(['NINO','BOTIN']);assert(n.hybridStocks.decisions.filter(d=>d.groupId===missing).every(d=>d.direct===null));
 assert.equal(get(n,1,missing).opening,get(receiptBase(),1,missing).opening);assert.equal(get(n,1,missing).origin.closing,'calculated');
 assert.match(hybridStockNote(n,1,{gender:'"NINO"',type:'"BOTIN"'}),/no cero observado/);
});
test('null monetary records do not become zero or a partially summed direct closure',()=>{
 const s=stocks();s.table.rows.find(r=>Number(r.ANO)===2026&&Number(r.MES)===2&&r.GENERO_NAME==='MUJER'&&r.TIPO_NAME==='BOTIN').STOCK_COST=null;
 const n=deriveHybridStockSnapshot(receiptBase(),s,f.now),d=n.hybridStocks.decisions.find(d=>d.year===2026&&d.month===2&&d.groupId===id);
 assert.equal(d.direct,null);assert.match(d.reason,/nulo/);assert.equal(get(n,2,id).adjustments,get(receiptBase(),2,id).adjustments);
});
test('repeated stock dimension keys are rejected as incompatible instead of doubled or silently removed',()=>{
 const s=stocks(),r=s.table.rows.find(r=>Number(r.ANO)===2026&&Number(r.MES)===1&&r.GENERO_NAME==='MUJER'&&r.TIPO_NAME==='BOTIN');s.table.rows.push(structuredClone(r));
 const n=deriveHybridStockSnapshot(receiptBase(),s,f.now);assert.equal(n.hybridStocks.decisions.find(d=>d.year===2026&&d.month===1&&d.groupId===id).direct,null);
 assert.match(hybridStockNote(n,1,context),/duplicaci/);
});
test('signed physical stock records are retained and summed once without clipping negatives',()=>{
 const s=stocks(),r=s.table.rows.find(r=>Number(r.ANO)===2026&&Number(r.MES)===1&&r.GENERO_NAME==='MUJER'&&r.TIPO_NAME==='BOTIN');
 s.table.rows.push({...r,TIENDA_NAME:'NEGATIVE-LOCATION',STOCK_COST:'-1000'});
 const n=deriveHybridStockSnapshot(receiptBase(),s,f.now);assert.equal(q(get(n,1,id).closing,9),q(r.STOCK_COST,3)-q('1000',3));assert.equal(s.table.rows.at(-1).STOCK_COST,'-1000');
});
test('a negative consolidated candidate stays in originals and uses explicit fallback without zero-clamping',()=>{
 const s=stocks(),r=s.table.rows.find(r=>Number(r.ANO)===2026&&Number(r.MES)===1&&r.GENERO_NAME==='MUJER'&&r.TIPO_NAME==='BOTIN');r.STOCK_COST='-1';
 const n=deriveHybridStockSnapshot(receiptBase(),s,f.now);assert(n.hybridStocks.source.table.rows.some(r=>r.STOCK_COST==='-1'));assert.equal(get(n,1,id).origin.closing,'calculated');
});
test('September carries the effective August close, preserving original receipts, costs and adjustments',()=>{
 const n=stockDerived(),b=receiptBase();for(const r of n.study.reconstruction.rows.filter(r=>r.month===9)){
 assert.equal(r.opening,get(n,8,r.groupId).closing);for(const k of ['receipts','observedCost','adjustments'])assert.equal(r[k],get(b,9,r.groupId)[k]);}
});
test('an infeasible direct continuation keeps the original group path atomically and retains the rejected candidates',()=>{
 const b=receiptBase(),before=structuredClone(b),s=stocks();for(const r of s.table.rows.filter(r=>Number(r.ANO)===2026&&Number(r.MES)===8))r.STOCK_COST='0';
 const n=deriveHybridStockSnapshot(b,s,f.now),rejected=n.hybridStocks.decisions.filter(d=>d.candidate!==undefined&&d.availability==='incompatible');
 assert(rejected.length);for(const id of new Set(rejected.map(d=>d.groupId))){
  assert.deepEqual(n.study.reconstruction.rows.filter(r=>r.groupId===id),b.study.reconstruction.rows.filter(r=>r.groupId===id));
  assert(n.hybridStocks.decisions.filter(d=>d.groupId===id).every(d=>d.direct===null));
 }
 assert.deepEqual(n.hybridStocks.source.table.rows,s.table.rows);assert.deepEqual(b,before);
});
test('future allocation conserves original monthly budgets and uses the effective September stock',async()=>{
 const p=await runtimeSource();for(const m of p.replenishment.months){const old=capture.c.original.inventory.distribution.months.find(x=>x.month===m.month);assert.equal(m.budget,old.budget);
 assert.equal(q(m.assigned,9)+q(m.residual,9),q(m.budget,9));for(const r of m.rows)if(r.closing!==null){
 assert.equal(q(r.opening,9)+q(r.receipts,9)-q(r.cost,9),q(r.closing,9));if(m.month===10)assert.equal(r.opening,get(p.snapshot,9,r.id).closing);}}
});

test('renewing only validity preserves financial identity while expired leases still block all uses',()=>{
 const n=stockDerived(),renewed={...n,checkedAt:new Date(f.now+1000).toISOString(),expiresAt:new Date(f.now+301000).toISOString()};
 validateObservedPlanningSnapshot(renewed,f.context,f.now+1000);assert.equal(planningRuntimeOriginalSignature({snapshot:n,catalog:f.catalog}),planningRuntimeOriginalSignature({snapshot:renewed,catalog:f.catalog}));
 assert.throws(()=>validateObservedPlanningSnapshot({...n,expiresAt:new Date(f.now-1).toISOString()},f.context,f.now),/vencido/);
});
test('stock content changes under an incorrectly identical revision still invalidate the financial signature',()=>{
 const s=stocks(),n=stockDerived();s.table.rows.find(r=>Number(r.ANO)===2026&&Number(r.MES)===1).STOCK_COST='100000000';
 const changed=deriveHybridStockSnapshot(receiptBase(),s,f.now);assert.equal(n.revision,changed.revision);assert.notEqual(planningRuntimeOriginalSignature({snapshot:n,catalog:f.catalog}),planningRuntimeOriginalSignature({snapshot:changed,catalog:f.catalog}));
});
test('wrong permissions, models, revisions, brands and years cannot create a Hybrid stock frame',()=>{
 for(const change of [s=>s.identity.permissionScope='OTHER',s=>s.identity.model='current',s=>s.context.brand='KEDS',s=>s.context.year=2025,s=>s.table.recordedRevision='different']){
 const s=stocks();change(s);assert.throws(()=>deriveHybridStockSnapshot(receiptBase(),s,f.now));}
});
test('full proof validation rejects changed direct balances, residuals, costs and receipt proof',()=>{
 const n=stockDerived();for(const change of [s=>get(s,1,id).closing='0',s=>get(s,1,id).adjustments='0',s=>get(s,1,id).observedCost='0',s=>s.hybridReceipts.decisions[0].directTotal='0']){
 const s=structuredClone(n);change(s);assert.throws(()=>validateObservedPlanningSnapshot(s,f.context,f.now));}
 const frozen=validateImmutableObservedPlanningSnapshot(n,f.context,f.now);assert(Object.isFrozen(frozen.hybridStocks.source.table.rows[0]));
});
test('Current and TBX caches cannot adopt a Hybrid stock original',async()=>{
 for(const model of ['current','tbx']){const cache=createObservedPlanningCache(async()=>Response.json(stockDerived()),()=>f.now,{model,permissionScope:recorded.identity.permissionScope});
 await assert.rejects(cache.read(context),model==='current'?/otro modelo/:/TBX/);}
});
test('technical provenance uses only existing tooltips and leaves values and inline warnings intact',async()=>{
 const p=await runtimeSource(),rows=p.source.adapter.read(context).rows;
 for(const name of ['opening','closing','adjustments']){const r=rows.find(r=>r.id===name);assert.match(r.cells[0].tooltipExplanation,/TOTAL_STOCK_TBX/);assert(!r.cells[0].warning);assert.match(r.cells[0].provenance,/residuo calculado/);}
 assert.equal(rows.find(r=>r.id==='closing').cells[0].value,Number(get(p.snapshot,1,id).closing));
});
test('existing Worker applies, discards and prepares a funded restoration without losing applied history',async()=>{
 const p=await runtimeSource(),transport=()=>{let engine,binding;const w={onmessage:null,onerror:null,terminate(){},postMessage(m){
 if(m.init){binding=m.binding;engine=createPlanningEditorEngine(m.init.original,m.init.sources,m.init.policies);return;}
 const result=engine.run(m.message);queueMicrotask(()=>w.onmessage?.({data:{id:m.id,binding,result}}));}};return w;};
 const registry=createPlanningRuntimeRegistry(undefined,recorded.identity,(e,policies,notify,_worker,current)=>createPlanningRuntimeEditor(e,policies,notify,transport,current));
 const entry=await registry.prepare('stock-worker',p.source),ctx=planningRuntimeContextKey(prior.context,recorded.identity);
 registry.observe(ctx,entry.key,planningRuntimeValidity(p.snapshot,f.catalog));const e=registry.editor(entry),cell={key:'sales12',scope:{kind:'type',gender:'MUJER',type:'BOTIN'},month:12,field:'sales'};
 e.text(cell,'100','original');assert.equal(await e.commit(cell),true,e.snapshot().error);assert.equal(await e.apply(),true,e.snapshot().error);
 e.text(cell,'120','original');assert.equal(await e.commit(cell),true,e.snapshot().error);assert.equal(await e.discard(),true,e.snapshot().error);
 assert.equal(registry.read(entry,context).rows.find(r=>r.id==='closing').cells[0].value,Number(get(p.snapshot,1,id).closing));
 assert.equal(entry.session.draft,null);const applied=entry.session.applied;assert.equal(await e.restore(cell),true,e.snapshot().error);assert.equal(e.snapshot().error,null);assert.equal(e.snapshot().canApply,true);assert.equal(entry.session.applied,applied);assert.equal(await e.discard(),true);
 assert.equal(registry.read(entry,context).rows.find(r=>r.id==='closing').cells[0].value,Number(get(p.snapshot,1,id).closing));registry.dispose();
});
