import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {registerHooks} from 'node:module';
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){const u=new URL(s+'.ts',c.parentURL);if(s.startsWith('.')&&existsSync(u))return{url:u.href,shortCircuit:true};throw e}}});
const v1=await import('../../flujo-inventario/compartido/projection-model.ts');
const v2=await import('./projection-model.ts');
const context={base:null,baseWarnings:[],salesReferences:{},receiptReferences:{},suggestedMargin:null,marginMonths:0};
const base={growth:0,margin:50,manualOpening:100,salesBases:{},receipts:{'2027-1':40},adjustments:{'2027-1':0},monthlySales:{'2027-1':60}};
test('ordinary V2 period preserves Patricio cost, rounding, residual adjustment and monthly continuity',()=>{
 const result=v2.simulateInventory(context,{...base,period:{startYear:2027,endYear:2027}});
 assert.equal(result.months.length,12);assert.equal(result.months[0].cost,30);assert.equal(result.months[0].closing,110);
 assert.equal(result.months[0].adjustments,0);assert.equal(result.months[1].opening,110);
 assert.deepEqual(result.months,v1.simulateInventory(context,base).months.filter(r=>r.year===2027));
});
test('explicit unknown receipts or adjustments stay pending instead of using aggregate zero defaults',()=>{
 for(const missing of [{receipts:{'2027-1':null}},{adjustments:{'2027-1':null}}]){
 const result=v2.simulateInventory(context,{...base,...missing,period:{startYear:2027,endYear:2027}});
 assert.equal(result.months[0].closing,null);assert.equal(result.months[1].opening,null);
 }
 const zero=v2.simulateInventory(context,{...base,receipts:{'2027-1':0},period:{startYear:2027,endYear:2027}});
 assert.equal(zero.months[0].receipts,0);assert.equal(zero.months[0].closing,70);
});
test('calendar bounds support other years without localPlan and keep manual cost priority',()=>{
 const result=v2.simulateInventory(context,{...base,period:{startYear:2026,endYear:2026},
 monthlySales:{'2026-1':60},monthlyCosts:{'2026-1':20},receipts:{'2026-1':40},adjustments:{'2026-1':0}});
 assert.equal(result.months[0].year,2026);assert.equal(result.months[0].cost,20);assert.equal(result.months[0].closing,120);
 assert.equal(result.months.length,12);
 assert.deepEqual(v2.simulateInventory(context,{...base,period:{startYear:2027,endYear:2026}}).months,[]);
});
test('unscoped defaults and original scenarios remain exactly equal to V1',()=>{
 const history=Array.from({length:12},(_,i)=>({year:2026,month:i+1,opening:100,closing:100,sales:60,cost:30,receipts:30,adjustments:0,quality:'observed',source:'bigquery',salesEvidence:1,receiptsEvidence:1}));
 const ctx=v1.buildProjectionContext(history);
 for(const edit of [{},{monthlySales:{'2027-3':71.123456}},{monthlyMargins:{'2027-4':61.12345}},{monthlyCosts:{'2027-5':19.12345}},{receipts:{'2027-2':0}}])
 assert.deepEqual(v2.simulateInventory(ctx,{...base,...edit}),v1.simulateInventory(ctx,{...base,...edit}));
});
