import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
registerHooks({resolve(s,c,next){try{return next(s,c);}catch(error){if(s.startsWith('.')&&c.parentURL){const u=new URL(s+'.ts',c.parentURL);if(existsSync(u))return{url:u.href,shortCircuit:true};}throw error;}}});
const {receiptZeroEvidence,hasPublishedReceiptZero}=await import('./original-receipt-evidence.ts');
const {scenarioYearMonths}=await import('./scenario-year.ts');
const {calculateInventoryAdjustment,simulateInventory}=await import('./projection-model.ts');
const {automaticFinancialContext}=await import('./automatic-financial-context.ts');
const {v2CommercialValues}=await import('../../../../lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales-v2.ts');
const read=name=>JSON.parse(readFileSync(new URL(name,import.meta.url),'utf8'));
const fixture=read('./original-receipt-zero.fixture.json');
const histories=read('./intermediate-receipt-history.fixture.json').histories;
const commercial=read('../../../../lib/menus/flujo-inventario-gtc/compartido/monthly-commercial.fixture.json').totals;
const source={table:fixture.source.table,version:String(Date.parse(fixture.source.version))};
function proof(parts=fixture.rows){
 return receiptZeroEvidence({collections:parts.length,distinctCollections:new Set(parts.map(p=>p.collection)).size,
  receiptsNullRows:parts.filter(p=>p.receipts===null).length,receiptsZeroRows:parts.filter(p=>p.receipts===0).length,
  receiptsEvidence:parts.filter(p=>p.receipts!==null&&p.receipts!==0).length},source,fixture.year,fixture.month);
}
function history(){return Object.values(histories).flatMap(h=>h.rows.map(r=>({...r,source:'bigquery',margin:0})));}
function april(){return {...history().find(r=>r.year===fixture.year&&r.month===fixture.month),receiptZeroEvidence:proof()};}
function calendar(rows){const context=automaticFinancialContext(rows,2026),commercialValues=v2CommercialValues(commercial,commercial);
 const sim=simulateInventory(context,{originalSourcesOnly:true,startAfter:{year:2026,month:9},period:{startYear:2026,endYear:2026},growth:0,margin:null,manualOpening:null,salesBases:{},receipts:{},adjustments:{},sourcedSales:commercialValues.sales,sourcedCosts:commercialValues.costs,sourcedMargins:commercialValues.margins});
 return scenarioYearMonths(sim.months,rows,2026,commercialValues.sales,commercialValues.costs,commercialValues.margins,true);
}
test('original capture: every April Collection publishes zero; none is null or duplicated',()=>{
 const e=proof();assert.equal(e.records,24);assert.equal(e.nullRows,0);assert.equal(e.zeroRows,24);assert.equal(e.nonzeroRows,0);assert.equal(e.collectionsUnique,true);
 assert.equal(april().receiptsEvidence,0);assert.equal(hasPublishedReceiptZero(april()),true);
 assert.equal(fixture.source.version,'2026-11-20T12:17:25.686Z');
});
test('published original cost and current sheet cost produce distinct, explainable residuals',()=>{
 const a=april(),display=calendar([a])[3],sum=k=>fixture.rows.reduce((n,r)=>n+r[k],0);
 assert.equal(display.cost,920.20916);assert.ok(Math.abs(sum('adjustments')-a.adjustments)<1e-10);
 assert.ok(Math.abs(calculateInventoryAdjustment(a.closing,a.opening,0,a.cost)-a.adjustments)<1e-10);
 assert.ok(Math.abs(display.adjustments-(-8.429579))<1e-10);
 assert.ok(Math.abs(display.adjustments-a.adjustments-(display.cost-a.cost))<1e-10);
});
test('only April receipts, residual and receipt provenance change in the current financial calendar',()=>{
 const h=history(),before=calendar(h),withProof=h.map(r=>r.year===fixture.year&&r.month===fixture.month?{...r,receiptZeroEvidence:proof()}:r),after=calendar(withProof);
 for(let i=0;i<12;i++)if(i!==3)assert.deepEqual(after[i],before[i]);
 const {receipts,adjustments,receiptsOrigin,...remaining}=after[3],{receipts:oldReceipts,adjustments:oldAdjustment,receiptsOrigin:oldOrigin,...oldRemaining}=before[3];
 assert.deepEqual(remaining,oldRemaining);assert.equal(oldReceipts,null);assert.equal(oldAdjustment,null);assert.equal(receipts,0);assert.match(receiptsOrigin,/Cero publicado/);
 assert.equal(after[8].closing,before[8].closing);assert.equal(automaticFinancialContext(withProof,2026).base.month,9);
});
test('old cached aggregate zero without NULL counters remains pending',()=>{
 const a=april();delete a.receiptZeroEvidence;assert.equal(hasPublishedReceiptZero(a),false);assert.equal(calendar([a])[3].receipts,null);
 a.receiptZeroEvidence=receiptZeroEvidence({collections:24,distinctCollections:24,receiptsEvidence:0},source,2026,4);
 assert.equal(hasPublishedReceiptZero(a),false);
});
for(const [name,change] of [
 ['one null receipt',a=>{a.receiptZeroEvidence.nullRows=1;a.receiptZeroEvidence.zeroRows=23;}],
 ['all receipts null',a=>{a.receipts=null;a.receiptZeroEvidence.nullRows=24;a.receiptZeroEvidence.zeroRows=0;}],
 ['duplicate Collections',a=>{a.receiptZeroEvidence.collectionsUnique=false;}],
 ['inconsistent counters',a=>{a.receiptZeroEvidence.zeroRows=23;}],
 ['unknown record count',a=>{a.receiptZeroEvidence.records=null;}],
 ['missing source version',a=>{a.receiptZeroEvidence.version=null;}],
 ['mismatched source version',a=>{a.receiptZeroEvidence.version='123';}],
 ['different table',a=>{a.receiptZeroEvidence.table='unverified-source';}],
 ['partial extraction',a=>{a.daysEvidence.segmentsComplete=false;}],
 ['unknown cost',a=>{a.daysEvidence.costNullRows=1;}],
 ['no cost activity',a=>{a.daysEvidence.costNonzeroRows=0;}],
 ['unverified skeleton',a=>{a.quality='unverified';}],
 ['wrong month provenance',a=>{a.receiptZeroEvidence.month=5;}],
 ['wrong year provenance',a=>{a.receiptZeroEvidence.year=2025;}],
 ['negative receipt',a=>{a.receipts=-1;}],
])test(name+' cannot certify a zero',()=>{const a=structuredClone(april());change(a);assert.equal(hasPublishedReceiptZero(a),false);});
test('missing April record is distinct from a published zero',()=>{
 const h=history().filter(r=>!(r.year===2026&&r.month===4));const a=calendar(h)[3];assert.equal(a.receipts,null);assert.equal(a.adjustments,null);
});
test('the rule is independent of brand, April and the reference year',()=>{
 const a=april();a.year=2025;a.month=7;a.receiptZeroEvidence.year=2025;a.receiptZeroEvidence.month=7;
 assert.equal(hasPublishedReceiptZero(a),true);
});
test('positive receipt evidence and the future automatic state remain unchanged',()=>{
 const h=history(),before=calendar(h),after=calendar(h.map(r=>r.year===2026&&r.month===4?{...r,receiptZeroEvidence:proof()}:r));
 for(const m of [1,2,3,5,6,7,8,9,10,11,12])assert.deepEqual(after[m-1],before[m-1]);
});
test('only the original V2 reader adds raw zero/null counters and isolates obsolete disk cache',()=>{
 const code=readFileSync(new URL('../../../../app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/financial-history/route.ts',import.meta.url),'utf8');
 assert.match(code,/COUNTIF\(CTO_ACUM_INGRESO IS NULL\) AS receiptsNullRows/);assert.match(code,/COUNTIF\(CTO_ACUM_INGRESO = 0\) AS receiptsZeroRows/);
 assert.match(code,/receiptZeroEvidence\(row, sourceVersion, year, month\)/);assert.match(code,/gtc-history-receipts-evidence-v2/);assert.match(code,/const MAX_BYTES = 100_000_000/);
});
