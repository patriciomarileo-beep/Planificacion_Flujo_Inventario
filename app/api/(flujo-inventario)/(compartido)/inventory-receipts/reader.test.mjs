import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
registerHooks({ resolve(s,c,n) { if(s.startsWith('.')&&!/\.[a-z]+$/i.test(s)){try{return n(s+'.ts',c);}catch{}}return n(s,c); } });
const {createInventoryReceiptsReader,MAX_RECEIPT_BYTES}=await import('./reader.ts');
const {inventoryReceiptValues,parseInventoryReceiptFilters,parseInventoryReceiptYears}=await import('../../../../../lib/menus/flujo-inventario/compartido/inventory-receipts.ts');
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
 assert.equal((actual.query.match(/@className != @totalBrand OR UPPER\(TRIM\(CLASE\)\) NOT IN \('SERVICIOS', 'UNIFORMES'\)/g) ?? []).length,2);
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
 assert.equal(result.classes.find(group=>group.className==='CALZADO').months[0].value,100);
 assert.equal(result.classes.find(group=>group.className==='VESTUARIO').months[0].value,50);
 assert.ok(result.classes.every(group=>group.months.length===24));
 assert.equal(state.calls.length,2,'Class breakdown uses the same query, without additional reads');
 state.rows[1].invalidPurchases=1;result=await read({...filters,className:'__TOTAL_BRAND__'});assert.equal(result.months[0].value,null);
 assert.equal(result.classes.find(group=>group.className==='CALZADO').months[0].value,100);
 assert.equal(result.classes.find(group=>group.className==='VESTUARIO').months[0].value,null);
});
test('collection breakdown uses only inventory amounts and consolidates matching collections across selected classes',async()=>{
 const {state,read}=fixture([
  row(2027,1,{receipts:30,receiptEvidence:2,collectionReceipts:[{collection:'WINTER',receipts:10.125},{collection:null,receipts:19.875}]}),
  row(2027,1,{className:'VESTUARIO',receipts:20,receiptEvidence:1,collectionReceipts:[{collection:'WINTER',receipts:20}]}),
  row(2027,2,{className:'VESTUARIO',purchase:99,purchaseRecords:1}),
  row(2026,1,{collectionReceipts:[{collection:'OLD',receipts:100}]}),
 ]);
 const result=await read({...filters,className:'__TOTAL_BRAND__',years:[2027]});
 const winter=result.collections.find(item=>item.collection==='WINTER');
 assert.equal(winter.months[0].value,30.125); assert.equal(winter.months[1].value,null);
 assert.equal(result.collections.find(item=>item.collection===null).months[0].value,19.875);
 assert.equal(result.months[1].value,99);
 assert.match(state.calls[1].query,/COLECCION/); assert.match(state.calls[1].query,/SUM\(CTO_ACUM_INGRESO\)/);
});
test('report receipts fill missing inventory amounts only for a year and class without a saved plan',async()=>{
 const {read}=fixture([
  row(2027,1,{receipts:12,receiptEvidence:1,reportReceipts:99,reportEvidence:1,purchase:42,purchaseRecords:1}),
  row(2027,2,{reportReceipts:7.123456,reportEvidence:1,purchase:42,purchaseRecords:1}),
  row(2027,3,{reportReceipts:0,reportEvidence:1,purchase:42,purchaseRecords:1}),
  row(2027,4,{reportReceipts:99,reportEvidence:1,purchase:42,purchaseRecords:1,hasSavedPlan:true}),
  row(2027,5,{reportReceipts:null,reportEvidence:0,purchase:42,purchaseRecords:1}),
  row(2027,6,{reportReceipts:10,reportEvidence:1}),
  row(2027,6,{className:'VESTUARIO',reportReceipts:30,reportEvidence:1,purchase:4,purchaseRecords:1,hasSavedPlan:true}),
 ]);
 const result=await read({...filters,className:'__TOTAL_BRAND__',years:[2027]});
 const month=n=>result.months.find(item=>item.month===n);
 assert.equal(month(1).value,12);
 assert.equal(month(2).value,7.123456); assert.match(month(2).origin,/REPORTE_ACUMULATIVO_E/);
 assert.equal(month(3).value,0);
 assert.equal(month(4).value,42); assert.doesNotMatch(month(4).origin,/REPORTE_ACUMULATIVO_E/);
 assert.equal(month(5).value,42);
 assert.equal(month(6).value,14);
 assert.equal(result.classes.find(group=>group.className==='VESTUARIO').months[5].value,4);
});
test('collection detail uses the selected source per class and month without double counting',async()=>{
 const {read}=fixture([
  row(2027,1,{receipts:10,receiptEvidence:1,collectionReceipts:[{collection:'WINTER',receipts:10}],
    reportReceipts:900,reportEvidence:1,reportCollectionReceipts:[{collection:'WINTER',receipts:900}]}),
  row(2027,1,{className:'VESTUARIO',reportReceipts:20,reportEvidence:1,
    reportCollectionReceipts:[{collection:'WINTER',receipts:15},{collection:'SUMMER',receipts:5}]}),
  row(2027,2,{reportReceipts:30,reportEvidence:1,hasSavedPlan:true,purchase:7,purchaseRecords:1,
    reportCollectionReceipts:[{collection:'WINTER',receipts:30}]}),
  row(2027,3,{reportReceipts:0,reportEvidence:1,reportCollectionReceipts:[{collection:'ZERO',receipts:0}]}),
 ]);
 const result=await read({...filters,className:'__TOTAL_BRAND__',years:[2027]});
 const winter=result.collections.find(item=>item.collection==='WINTER');
 assert.equal(result.months[0].value,30); assert.equal(winter.months[0].value,25);
 assert.deepEqual(new Set(winter.months[0].sources),new Set(['CTO_ACUM_INGRESO','REPORTE_ACUMULATIVO_E']));
 assert.equal(result.collections.find(item=>item.collection==='SUMMER').months[0].value,5);
 assert.equal(winter.months[1].value,30); assert.equal(result.months[1].value,7);
 assert.equal(result.collections.find(item=>item.collection==='ZERO').months[2].value,0);
});
test('invalid filters and excessive or unknown query sizes never become data',async()=>{
 assert.deepEqual(parseInventoryReceiptFilters(new URLSearchParams('marca=rockford&clase=__TOTAL_BRAND__')),{brand:'ROCKFORD',className:'__TOTAL_BRAND__'});
 for(const p of ['marca=__ALL_BRANDS__&clase=CALZADO','marca=ROCKFORD&clase=__OTHER__','marca=ROCKFORD'])assert.equal(parseInventoryReceiptFilters(new URLSearchParams(p)),null);
 for(const bytes of [MAX_RECEIPT_BYTES+1,NaN]){const{state,read}=fixture();state.bytes=bytes;await assert.rejects(read(filters),e=>e.status===413);assert.equal(state.calls.length,1);}
});

test('requested future years stay parameterized, bounded and isolated without extra queries',async()=>{
 const{state,read}=fixture([row(2028,12,{purchase:123.456789,purchaseRecords:1}),row(2030,1,{receipts:200.123456,receiptEvidence:1}),row(2026,12,{purchase:999,purchaseRecords:1})]);
 const result=await read({...filters,years:[2030,2028]});
 assert.deepEqual(result.years,[2028,2030]);assert.equal(result.months.length,24);assert.equal(result.classes[0].months.length,24);
 assert.equal(inventoryReceiptValues(result)['2028-12'].value,123.456789);
 assert.equal(inventoryReceiptValues(result)['2030-1'].value,200.123456);
 assert.equal(inventoryReceiptValues(result)['2026-12'],undefined);
 assert.deepEqual(state.calls[1].params.years,[2028,2030]);assert.equal(state.calls.length,2);
 assert.deepEqual(parseInventoryReceiptYears(new URLSearchParams('anios=2030,2028,2028')),[2028,2030]);
 for(const raw of ['', '2028,NaN','2101','2028.0','2028,'])assert.equal(parseInventoryReceiptYears(new URLSearchParams({anios:raw})),null);
 for(const years of [[],[NaN],[2101],Array.from({length:11},(_,i)=>2026+i)]){
  const f=fixture();await assert.rejects(f.read({...filters,years}),e=>e.status===400);assert.equal(f.state.calls.length,0);
 }
});
