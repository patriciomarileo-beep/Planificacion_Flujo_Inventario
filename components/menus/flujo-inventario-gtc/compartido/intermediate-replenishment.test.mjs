import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
registerHooks({resolve(s,c,n){try{return n(s,c);}catch(error){if(s.startsWith('.')&&c.parentURL){const u=new URL(s+'.ts',c.parentURL);if(existsSync(u))return {url:u.href,shortCircuit:true};}throw error;}}});
const {simulateJointReplenishment:simulate,createReplenishmentCache}=await import('./intermediate-replenishment.ts');
const {connectReplenishmentRows:connect,selectedReplenishment:selected}=await import('./intermediate-replenishment-presentation.ts');
const {distributeIntermediateCommercial:commercial}=await import('./intermediate-commercial-distribution.ts');
const {generalReceiptAnchor}=await import('./intermediate-receipt-anchor.ts');
const {buildProjectionContext,simulateInventory}=await import('./projection-model.ts');
const {scenarioYearMonths}=await import('./scenario-year.ts');
const {intermediatePlanningRows}=await import('./intermediate-planning-rows.ts');
const {observedPlanningHistory}=await import('./observed-inventory-planning.ts');
const {inventoryUnits:q,inventoryMoney:money}=await import('./inventory-distribution-money.ts');
const json=p=>JSON.parse(readFileSync(new URL(p,import.meta.url),'utf8'));
const base=json('./observed-inventory-financial-days.fixture.json');
function fixture(){
 const s=structuredClone(base.snapshot),ref=json('./commercial-monthly-gt.fixture.json');
 s.commercialReference=ref.commercialReference;
 const t=json('../../../../lib/menus/flujo-inventario-gtc/compartido/monthly-commercial.fixture.json').totals;
 const h=json('./intermediate-receipt-history.fixture.json').histories;
 const rows=Object.values(h).flatMap(v=>v.rows.map(r=>({...r,margin:0,source:'bigquery'}))),ctx=buildProjectionContext(rows);
 const sim=simulateInventory(ctx,{period:{startYear:2026,endYear:2026},growth:0,margin:null,manualOpening:null,salesBases:{},receipts:{},adjustments:{}});
 const a=generalReceiptAnchor({brand:s.brand,className:s.className,year:2026,ready:true,receiptsReady:true,receiptScenarioId:'captured-base',receiptHistoryVersion:JSON.parse(h['2026'].cacheVersion).history,receiptSourceModifiedAt:s.sources.financial.version,receiptReferences:ctx.receiptReferences,rows:scenarioYearMonths(sim.months,rows,2026)},true);
 return {s,c:commercial(s,t),a,options:{scenario:'O2',now:Date.parse(s.checkedAt)}};
}
const run=(f,o={})=>simulate(f.s,f.c,f.a,{...f.options,...o});
const month=(d,m)=>d.months.find(x=>x.month===m);
const group=(d,t,m=10,g='MUJER')=>month(d,m).rows.find(r=>r.gender===g&&r.type===t);
const all='__GTC_ALL__';
const scope=f=>({brand:f.s.brand,className:f.s.className,year:2026,collection:all,gender:JSON.stringify('MUJER'),type:all});
function presented(f,d,sc=scope(f)){
 const history=observedPlanningHistory(f.s,sc),finance={snapshot:f.s,active:true,loading:false,error:null};
 const rows=intermediatePlanningRows(sc,history,'ready',null,finance,{distribution:f.c,loading:false,error:null});
 return {before:rows,after:connect(rows,sc,d)};
}
const cell=(rows,id,m)=>rows.find(r=>r.id===id).cells[m-1];

test('captured joint universe has 25 groups, 18 complete costs, 13 self sufficient and 5 needing inventory',()=>{
 const f=fixture(),d=run(f);assert.equal(d.months.length,3);assert.equal(month(d,10).rows.length,25);
 const complete=month(d,10).rows.filter(r=>d.months.every(m=>m.rows.find(g=>g.id===r.id).cost!==null));assert.equal(complete.length,18);
 const needs=complete.map(r=>Math.max(0,d.months.reduce((n,m)=>n+Number(m.rows.find(g=>g.id===r.id).cost),0)-Number(r.opening)));
 assert.equal(needs.filter(n=>n>0).length,5);assert.equal(needs.filter(n=>n===0).length,13);
 assert.equal(month(d,10).budget,'1.53067655');assert.equal(month(d,11).assigned,'3.173686644');assert.equal(month(d,12).assigned,'3.13611181');
});
test('BOTIN reproduces all three reference closings and receives no minimum receipts',()=>{
 const d=run(fixture());assert.deepEqual([10,11,12].map(m=>group(d,'BOTIN',m).closing),['564.061468948','540.176772656','506.551434736']);
 assert.deepEqual([10,11,12].map(m=>group(d,'BOTIN',m).receipts),['0','0','0']);
});
test('BOTA receives hypothetical minimum inputs and reaches exactly zero without a clamp',()=>{
 const d=run(fixture());for(const m of [10,11,12]){const r=group(d,'BOTA',m);assert.equal(r.receipts,r.cost);assert.equal(r.closing,'0');assert.equal(r.candidateClosing,'0');assert.equal(r.state,'provisional');}
 assert.equal(group(d,'BOTA').receipts,'0.987906494');assert.match(month(d,10).origin,/HIPOTÉTICO/);
});
test('SANDALIA needs November/December attribution; ZAPATILLA consumes existing inventory',()=>{
 const d=run(fixture());assert.equal(group(d,'SANDALIA',11).receipts,'1.897973836');assert.equal(group(d,'SANDALIA',12).receipts,'2.357170047');
 assert.equal(group(d,'ZAPATILLA',12).closing,'223.995102828');for(const m of [10,11,12])assert.equal(group(d,'ZAPATILLA',m).receipts,'0');
});
test('O1 explicitly assumes October zero and blocks deficit groups permanently instead of healing in November',()=>{
 const d=run(fixture(),{scenario:'O1'});assert.equal(month(d,10).budget,'0');assert.equal(month(d,10).shortfall,'1.53067655');
 const b=group(d,'BOTA');assert.equal(b.state,'infeasible');assert.equal(b.closing,null);assert.equal(b.candidateClosing,'-0.987906494');assert.equal(b.shortfall,'0.987906494');
 for(const m of [11,12]){const b=group(d,'BOTA',m);assert.equal(b.state,'blocked');assert.equal(b.opening,null);assert.equal(b.receipts,null);assert.equal(b.closing,null);assert.match(b.reason,/NO VIABLE/);assert.equal(month(d,m).state,'infeasible');}
 assert.equal(group(d,'BOTIN',12).closing,'506.551434736');
});
test('every month conserves exact anchor = assigned + residual with no source modification',()=>{
 const f=fixture(),original=JSON.stringify(f),d=run(f);for(const m of d.months){assert.equal(q(m.assigned,9)+q(m.residual,9),q(m.budget,9));assert.equal(m.rows.reduce((n,r)=>n+(r.receipts===null?0n:q(r.receipts,9)),0n),q(m.assigned,9));}
 assert.equal(month(d,11).residual,'813.134387984');assert.equal(month(d,12).residual,'224.423620514');assert.equal(JSON.stringify(f),original);
});
test('all valid rows obey the inventory equation, have nonnegative balances and propagate closing exactly',()=>{
 const d=run(fixture());for(const m of d.months)for(const r of m.rows){if(r.state!=='provisional')continue;assert.ok(q(r.closing,9)>=0n);assert.equal(q(r.opening,9)+q(r.receipts,9)+q(r.adjustments,9)-q(r.cost,9),q(r.closing,9));if(m.month>10)assert.equal(r.opening,month(d,m.month-1).rows.find(g=>g.id===r.id).closing);}
});
test('seven incomplete groups stay visible, including a December cost with an unknown earlier trajectory',()=>{
 const d=run(fixture());assert.equal(month(d,10).rows.filter(r=>r.state==='incomplete').length,7);
 const slip=group(d,'SLIP ON',12);assert.notEqual(slip.cost,null);assert.equal(slip.opening,null);assert.equal(slip.closing,null);assert.equal(slip.receipts,null);
 assert.equal(group(d,'GUILLERMINA').cost,null);assert.equal(group(d,'GUILLERMINA').closing,null);
});
test('partial future coverage still permits a valid prefix, but never resumes after a missing cost',()=>{
 const f=fixture(),m=f.c.months.find(m=>m.month===11),r=m.allocations.find(r=>r.gender==='MUJER'&&r.type==='BOTIN');r.cost=null;
 m.cost=money(m.allocations.reduce((n,g)=>n+(g.cost===null?0n:q(g.cost,9)),0n),9);
 const d=run(f);assert.equal(group(d,'BOTIN',10).state,'provisional');assert.equal(group(d,'BOTIN',11).closing,null);assert.equal(group(d,'BOTIN',12).opening,null);
});
test('a missing or incompatible monthly anchor blocks that month and subsequent financial continuity',()=>{
 for(const change of [a=>a.months.find(m=>m.month===11).value=null,a=>a.sourceModifiedAt='other-version',a=>a.ready=false]){
  const f=fixture();change(f.a);const d=run(f);assert.equal(group(d,'BOTIN',10).state,'provisional');assert.equal(group(d,'BOTIN',11).closing,null);assert.equal(group(d,'BOTIN',12).closing,null);assert.equal(month(d,11).budget,null);
 }
});
test('insufficient budget reports a shortfall and never distributes more than available',()=>{
 const f=fixture();f.a.months.find(m=>m.month===11).value=0.1;const d=run(f),m=month(d,11);assert.equal(m.budget,'0.1');assert.equal(m.assigned,'0.1');assert.equal(m.residual,'0');assert.ok(Number(m.shortfall)>0);assert.ok(m.rows.some(r=>r.state==='infeasible'));
});
test('30-day comparison uses the next known cost and never extrapolates December into 2027',()=>{
 const d=run(fixture(),{coverageDays:30});assert.equal(month(d,10).budget,'1.53067655');assert.equal(month(d,11).assigned,'6.309798454');
 for(const r of month(d,12).rows){assert.equal(r.target,null);if(r.state==='provisional')assert.match(r.reason,/No hay horizonte/);}
 assert.equal(month(d,12).assigned,'0');
});
test('expired, foreign and mixed-revision sources cannot return a numeric future simulation',()=>{
 for(const change of [f=>f.s.sources.commercialBusiness.version='other',f=>f.c.className='OTHER',f=>f.c.revision='[]',f=>f.s.expiresAt=f.s.checkedAt,f=>f.s.year=2027]){
  const f=fixture();change(f);assert.equal(run(f).months.length,0);
 }
});
test('cache is joint, bounded and scenario-isolated; source incompatibility never reuses a cached result',()=>{
 const f=fixture(),cache=createReplenishmentCache(),a=cache.read(f.s,f.c,f.a,f.options),b=cache.read(f.s,f.c,f.a,f.options);assert.equal(a,b);
 assert.notEqual(cache.read(f.s,f.c,f.a,{...f.options,scenario:'O1'}),a);
 f.s.sources.commercialBusiness.version='foreign';assert.equal(cache.read(f.s,f.c,f.a,f.options).months.length,0);
});
test('gender financial subtotals sum the same valid Types and retain the unchanged commercial rows',()=>{
 const f=fixture(),d=run(f),sc=scope(f),p=presented(f,d);for(const m of [10,11,12]){
  const sel=selected(d,sc,m);assert.equal(sel.valid.length,6);assert.equal(sel.selected.length,8);assert.equal(sel.partial,true);
  assert.equal(cell(p.after,'closing',m).value,sel.closing);assert.match(cell(p.after,'closing',m).warning,/SUBTOTAL PARCIAL/);
  assert.equal(cell(p.after,'financial-days',m).value,null);assert.match(cell(p.after,'financial-days',m).provenance,/alcance/);
 }
 for(const id of ['sales','margin','cost','variation','coverage-days','gmroi'])assert.deepEqual(p.after.find(r=>r.id===id),p.before.find(r=>r.id===id));
});
test('historical cells and H1 stay identical while future financial days reuse the existing formula',()=>{
 const f=fixture(),d=run(f),sc={...scope(f),type:JSON.stringify('BOTIN')},p=presented(f,d,sc);
 for(const row of p.before){const after=p.after.find(r=>r.id===row.id);assert.deepEqual(after.cells.slice(0,9),row.cells.slice(0,9));assert.deepEqual(after.periodCells?.[1],row.periodCells?.[1]);}
 for(const m of [10,11,12]){const c=cell(p.after,'financial-days',m);assert.ok(c.value>0);assert.match(c.provenance,/SUM\(Salidas/);}
});
test('BOTA future financial days can be zero, while O1 shows NO VIABLE instead of a false zero stock',()=>{
 const f=fixture(),sc={...scope(f),type:JSON.stringify('BOTA')};
 const p=presented(f,run(f),sc);assert.equal(cell(p.after,'financial-days',12).value,0);
 const failed=presented(f,run(f,{scenario:'O1'}),sc);assert.equal(cell(failed.after,'closing',10).value,null);assert.equal(cell(failed.after,'closing',10).emptyLabel,'NO VIABLE');assert.equal(cell(failed.after,'closing',11).emptyLabel,'NO VIABLE');
});
test('presentation leaves general, Collection and 2027 scopes untouched and never contaminates another Type',()=>{
 const f=fixture(),d=run(f),p=presented(f,d);for(const sc of [{...scope(f),gender:all},{...scope(f),collection:JSON.stringify('INVIERNO-2026')},{...scope(f),year:2027}])assert.equal(connect(p.before,sc,d),p.before);
 const botin=selected(d,{...scope(f),type:JSON.stringify('BOTIN')},12),bota=selected(d,{...scope(f),type:JSON.stringify('BOTA')},12);assert.notEqual(botin.closing,bota.closing);
});

test('optional coverage exposes its target and gap rather than implying it was achieved',()=>{
 const f=fixture(),d=run(f,{coverageDays:30}),value=selected(d,{...scope(f),type:JSON.stringify('BOTA')},10);
 assert.ok(value.description.includes('0.885038643'));assert.match(value.description,/brecha de cobertura/);
});
