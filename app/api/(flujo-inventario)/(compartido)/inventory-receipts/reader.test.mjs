import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
registerHooks({ resolve(s,c,n) { if(s.startsWith('.')&&!/\.[a-z]+$/i.test(s)){try{return n(s+'.ts',c);}catch{}}return n(s,c); } });
const {createInventoryReceiptsReader,MAX_RECEIPT_BYTES}=await import('./reader.ts');
const {inventoryReceiptValues,parseInventoryReceiptFilters}=await import('../../../../../lib/menus/flujo-inventario/compartido/inventory-receipts.ts');
const row=(year,month,overrides={})=>({year,month,className:'CALZADO',receipts:0,receiptEvidence:0,purchase:null,purchaseRecords:0,invalidPurchases:0,...overrides});
function fixture(rows=[]){const state={rows,calls:[],bytes:100};const read=createInventoryReceiptsReader({async createQueryJob(options){state.calls.push(options);return options.dryRun?[{metadata:{statistics:{totalBytesProcessed:String(state.bytes)}}}]:[{async getQueryResults(){return[state.rows];}}];}},'us-east4');return{state,read};}
const filters={brand:'CATERPILLAR',className:'CALZADO'};
test('monthly 2026/2027 receipts prefer CTO, use exact-year purchases for gaps, preserve confirmed zeros and reject unusable amounts',async()=>{
 const {state,read}=fixture([
  row(2026,1,{receipts:123.456789,receiptEvidence:2,purchase:999,purchaseRecords:1}),
  row(2026,2,{purchase:234.567891234,purchaseRecords:2}),
  row(2026,3,{receipts:0,receiptEvidence:2,purchase:999,purchaseRecords:1}),
  row(2027,1,{purchase:0,purchaseRecords:1}),
  row(2027,2,{purchase:100,purchaseRecords:2,invalidPurchases:1}),
  row(2028,1,{purchase:999999,purchaseRecords:1}),
 ]);
 const result=await read(filters),get=(y,m)=>result.months.find(r=>r.year===y&&r.month===m);
 assert.equal(result.months.length,24);
 assert.equal(get(2026,1).value,123.456789);assert.match(get(2026,1).origin,/CTO_ACUM_INGRESO/);
 assert.equal(get(2026,2).value,234.567891234);assert.match(get(2026,2).origin,/Respaldo COMPRA/);
 assert.equal(get(2026,3).value,0);assert.equal(get(2027,1).value,0);
 assert.equal(get(2027,2).value,null);assert.equal(get(2027,12).value,0);
 assert.ok(result.months.every(r=>r.year===2026||r.year===2027));
 const actual=state.calls.find(c=>!c.dryRun);assert.deepEqual(actual.params,{...filters,years:[2026,2027],totalBrand:'__TOTAL_BRAND__'});
 assert.match(actual.query,/SAFE_CAST\(NULLIF\(CASE/);assert.match(actual.query,/REPLACE\(TRIM\(COMPRA\), ',', ''\)/);assert.match(actual.query,/FULL OUTER JOIN/);
 assert.equal(actual.maximumBytesBilled,String(MAX_RECEIPT_BYTES));
 assert.equal(inventoryReceiptValues(result)['2026-2'].value,234.567891234);
 assert.equal(inventoryReceiptValues(null)['2026-2'].value,null);
 assert.equal(inventoryReceiptValues(result)['2028-1'],undefined);
});
test('TODAS applies the fallback per class before consolidation, avoiding double counts and partial invalid totals',async()=>{
 const {state,read}=fixture([row(2026,1,{receipts:100,receiptEvidence:1,purchase:900,purchaseRecords:1}),row(2026,1,{className:'VESTUARIO',purchase:50,purchaseRecords:1})]);
 let result=await read({...filters,className:'__TOTAL_BRAND__'});
 assert.equal(result.months[0].value,150);assert.match(result.months[0].origin,/CTO_ACUM_INGRESO/);assert.match(result.months[0].origin,/Respaldo COMPRA/);
 state.rows[1].invalidPurchases=1;result=await read({...filters,className:'__TOTAL_BRAND__'});assert.equal(result.months[0].value,null);
});
test('invalid filters and excessive or unknown query sizes never become data',async()=>{
 assert.deepEqual(parseInventoryReceiptFilters(new URLSearchParams('marca=rockford&clase=__TOTAL_BRAND__')),{brand:'ROCKFORD',className:'__TOTAL_BRAND__'});
 for(const p of ['marca=__ALL_BRANDS__&clase=CALZADO','marca=ROCKFORD&clase=__OTHER__','marca=ROCKFORD'])assert.equal(parseInventoryReceiptFilters(new URLSearchParams(p)),null);
 for(const bytes of [MAX_RECEIPT_BYTES+1,NaN]){const{state,read}=fixture();state.bytes=bytes;await assert.rejects(read(filters),e=>e.status===413);assert.equal(state.calls.length,1);}
});
