import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
registerHooks({resolve(s,c,n){try{return n(s,c);}catch(e){if(s.startsWith('.')&&c.parentURL){const u=new URL(s+'.ts',c.parentURL);if(existsSync(u))return{url:u.href,shortCircuit:true};}throw e;}}});
const {replenishmentIncomeSummary:summary,selectedReplenishment}=await import('./intermediate-replenishment-presentation.ts');
const {simulateJointReplenishment}=await import('./intermediate-replenishment.ts');
const {distributeIntermediateCommercial}=await import('./intermediate-commercial-distribution.ts');
const {buildProjectionContext,simulateInventory}=await import('./projection-model.ts');
const {scenarioYearMonths}=await import('./scenario-year.ts');
const {generalReceiptAnchor}=await import('./intermediate-receipt-anchor.ts');
const read=p=>JSON.parse(readFileSync(new URL(p,import.meta.url),'utf8'));
const all='__GTC_ALL__';
function fixture(scenario='O2',coverageDays=0){
 const s=structuredClone(read('./observed-inventory-financial-days.fixture.json').snapshot);
 s.commercialReference=read('./commercial-monthly-gt.fixture.json').commercialReference;
 const c=distributeIntermediateCommercial(s,read('../../../../lib/menus/flujo-inventario-gtc/compartido/monthly-commercial.fixture.json').totals);
 const h=read('./intermediate-receipt-history.fixture.json').histories;
 const rows=Object.values(h).flatMap(v=>v.rows.map(r=>({...r,margin:0,source:'bigquery'}))),context=buildProjectionContext(rows);
 const sim=simulateInventory(context,{period:{startYear:2026,endYear:2026},growth:0,margin:null,manualOpening:null,salesBases:{},receipts:{},adjustments:{}});
 const a=generalReceiptAnchor({brand:s.brand,className:s.className,year:2026,ready:true,receiptsReady:true,receiptScenarioId:'captured',receiptSourceModifiedAt:s.sources.financial.version,receiptHistoryVersion:JSON.parse(h['2026'].cacheVersion).history,rows:scenarioYearMonths(sim.months,rows,2026),receiptReferences:context.receiptReferences},true);
 const d=simulateJointReplenishment(s,c,a,{scenario,coverageDays,now:Date.parse(s.checkedAt)});
 const scope={brand:s.brand,className:s.className,year:2026,gender:JSON.stringify('MUJER'),type:all,collection:all};return {d,scope};
}
const month=(s,m)=>s.months.find(v=>v.month===m);
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-12,`${a} != ${b}`);

test('summary reads exact existing general, attributed and residual amounts for all months',()=>{
 const {d,scope}=fixture(),s=summary(d,scope);assert.ok(s);
 assert.deepEqual(s.months.map(m=>[m.general,m.assigned,m.residual]),[['1.53067655','1.53067655','0'],['816.308074628','3.173686644','813.134387984'],['227.559732324','3.13611181','224.423620514']]);
 for(const m of s.months){assert.equal(m.general,d.months.find(v=>v.month===m.month).budget);assert.equal(m.reconciled,true);}
});
test('percentages derive from unrounded model amounts, including a small attributed share',()=>{
 const {d,scope}=fixture(),s=summary(d,scope),m=month(s,11);close(m.assignedPercent,3.173686644/816.308074628*100);close(m.residualPercent,813.134387984/816.308074628*100);close(m.assignedPercent+m.residualPercent,100);
 assert.ok(m.assignedPercent>0&&m.assignedPercent<1);
});
test('navigation preserves the parent reconciliation while the selected local amount changes',()=>{
 const {d,scope}=fixture(),woman=summary(d,scope),botin=summary(d,{...scope,type:JSON.stringify('BOTIN')}),bota=summary(d,{...scope,type:JSON.stringify('BOTA')});
 const global=s=>s.months.map(m=>[m.general,m.assigned,m.residual,m.assignedPercent]);assert.deepEqual(global(woman),global(botin));assert.deepEqual(global(woman),global(bota));
 assert.equal(month(botin,11).localAssigned,0);assert.equal(month(bota,11).localAssigned,0.885038643);assert.equal(month(woman,11).localAssigned,selectedReplenishment(d,scope,11).receipts);
 assert.equal(botin.localLabel,'MUJER / BOTIN');
});
test('O1 valid assumed zero has no ratio, exposes the deficit and retains inherited nonviability',()=>{
 const {d,scope}=fixture('O1'),s=summary(d,scope),m=month(s,10);assert.equal(m.general,'0');assert.equal(m.reconciled,true);assert.equal(m.assignedPercent,null);assert.equal(m.residualPercent,null);assert.equal(m.shortfall,'1.53067655');assert.match(m.originLabel,/Cero supuesto/);
 assert.equal(m.viableGroups,15);assert.equal(m.nonviableGroups,3);assert.equal(month(s,11).nonviableGroups,3);assert.equal(month(s,12).nonviableGroups,3);
});
test('fully attributed O2 October has 100 percent attributed and no residual',()=>{
 const {d,scope}=fixture(),m=month(summary(d,scope),10);assert.equal(m.assignedPercent,100);assert.equal(m.residualPercent,0);assert.equal(m.residual,'0');assert.match(m.originLabel,/hipotético/);
});
test('missing or invalid anchors never create a percentage or silently replace an amount with zero',()=>{
 for(const bad of [null,'NaN','-1']){
  const {d,scope}=fixture();d.months.find(m=>m.month===11).budget=bad;const m=month(summary(d,scope),11);assert.equal(m.reconciled,false);assert.equal(m.general,null);assert.equal(m.assignedPercent,null);assert.equal(m.residualPercent,null);
 }
});
test('an inconsistent monetary triplet does not produce a misleading proportional bar',()=>{
 const {d,scope}=fixture();Object.assign(d.months[1],{budget:'1',assigned:'2',residual:'1'});const m=month(summary(d,scope),11);assert.equal(m.reconciled,false);assert.equal(m.assignedPercent,null);assert.equal(m.assigned,null);assert.equal(m.residual,null);
});
test('coverage counts and missing group names come from the model, including the local six-of-eight subtotal',()=>{
 const {d,scope}=fixture(),s=summary(d,scope);assert.equal(s.totalGroups,25);assert.equal(s.completeCostGroups,18);assert.equal(s.missingCostGroups.length,7);assert.ok(s.missingCostGroups.includes('MUJER / SLIP ON'));
 for(const m of s.months){assert.equal(m.viableGroups,18);assert.equal(m.incompleteGroups,7);assert.equal(m.localViable,6);assert.equal(m.localTotal,8);assert.equal(m.localPartial,true);}
 d.months.forEach(m=>m.rows=m.rows.filter(r=>r.id!==JSON.stringify(['UNISEX','ZAPATO'])));const changed=summary(d,scope);assert.equal(changed.totalGroups,24);assert.equal(changed.missingCostGroups.length,6);
});
test('30-day display follows the same simulation and explicitly identifies the missing December horizon',()=>{
 const {d,scope}=fixture('O2',30),s=summary(d,scope);assert.equal(s.coverageDays,30);assert.equal(month(s,11).assigned,'6.309798454');assert.equal(month(s,11).residual,'809.998276174');assert.equal(month(s,12).coverageLimited,true);assert.equal(month(s,12).targetAvailableGroups,0);
 assert.equal(month(s,10).targetGap,'3.173686644');
});
test('a selected unresolved Type does not inherit the parent residual or an invented local attribution',()=>{
 const {d,scope}=fixture(),s=summary(d,{...scope,type:JSON.stringify('SLIP ON')});assert.equal(month(s,12).localAssigned,null);assert.equal(month(s,12).residual,'224.423620514');assert.equal(month(s,12).localViable,0);
});
test('summary never renders another brand, class, year, Collection or general-sheet context',()=>{
 const {d,scope}=fixture();for(const s of [{...scope,brand:'OTHER'},{...scope,className:'OTHER'},{...scope,year:2027},{...scope,collection:JSON.stringify('INVIERNO-2026')},{...scope,gender:all}])assert.equal(summary(d,s),null);
 assert.equal(summary(null,scope),null);assert.equal(summary({...d,months:[]},scope),null);
});
test('render preparation accepts frozen input and changes no source amounts, stocks, costs or warnings',()=>{
 const {d,scope}=fixture();const before=JSON.stringify(d);function freeze(v){if(v&&typeof v==='object'){Object.values(v).forEach(freeze);Object.freeze(v);}return v;}
 freeze(d);freeze(scope);summary(d,scope);summary(d,{...scope,type:JSON.stringify('BOTA')});assert.equal(JSON.stringify(d),before);
});
