import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
registerHooks({ resolve(s,c,n) { try { return n(s,c); } catch(e) {
 if(s.startsWith('.') && c.parentURL) { const u=new URL(s+'.ts',c.parentURL); if(existsSync(u))return {url:u.href,shortCircuit:true}; } throw e;
} } });
const { RECEIPTS_TABLE,buildReceiptMonths,parseReceiptFilters,receiptParams,isReceiptResponse }=await import('./collection-receipts.ts');
const { prepareCollectionPlanningSource:prepare }=await import('./planning-source-adapter.ts');
const {collectionPlanningReducer:reduce,collectionAssumptions,collectionEngineInputs,EMPTY_COLLECTION_DRAFT}=await import('./collection-planning-state.ts');
const {simulateInventory}=await import('./projection-model.ts');
const {gtcHistoryKey}=await import('./gtc-history-model.ts');
const {GTC_ALL}=await import('../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog.ts');
const scope={brand:'BRAND',className:'SHOES',year:2027,collection:'"INVIERNO-2027"',gender:GTC_ALL,type:GTC_ALL};
const filters={brand:'BRAND',className:'SHOES',collection:'"INVIERNO-2026"',firstYear:2025,lastYear:2027};
const raw=(year,month,value,extra={})=>({year,month,collection:'INVIERNO2026',value,records:1,invalid:0,negative:0,...extra});
function response(rows=[raw(2025,11,5e6),raw(2025,12,6e6),raw(2026,1,40e6),raw(2026,2,30e6)]) {
 return {source:'bigquery',table:RECEIPTS_TABLE,filters:{...filters},rows:buildReceiptMonths(filters,rows),
 sourceModifiedAt:'2026-11-03T15:03:24.372Z',fetchedAt:new Date().toISOString(),expiresAt:new Date(Date.now()+300000).toISOString(),estimatedBytes:1,billedBytes:1,warnings:[]};
}
function prepared(history=response(),draft=EMPTY_COLLECTION_DRAFT,s=scope) {
 return prepare({scope:s,aggregate:null,participations:null,mappings:[],quality:null,receiptReference:history,adopted:collectionAssumptions(s,draft)});
}
test('financial filters are specific, bounded and have no fictional gender/type dimensions',()=>{
 assert.deepEqual(parseReceiptFilters(receiptParams(filters)),filters);
 for(const change of [{collection:GTC_ALL},{collection:'null'},{firstYear:2020},{lastYear:2024},{className:'__TOTAL_MARCA__'}])
 assert.equal(parseReceiptFilters(receiptParams({...filters,...change})),null);
 const params=receiptParams(filters);params.set('genero',GTC_ALL);assert.equal(parseReceiptFilters(params),null);
});
test('receipt references shift by collection year, keeping prior-cycle context outside selected year',()=>{
 const p=prepared();assert.equal(p.months[0].receiptProposal.value,40);assert.equal(p.months[1].receiptProposal.value,30);
 assert.equal(p.months[10].receiptProposal.value,null);
 assert.deepEqual(p.receiptContext.map(r=>[r.reference.year,r.reference.month,r.year,r.month,r.value]),
 [[2025,11,2026,11,5],[2025,12,2026,12,6]]);
 assert.equal(p.months[0].receipts.value,null);assert.equal(p.opening.value,null);
 assert.equal(p.months[0].receiptProposal.reference.source,RECEIPTS_TABLE);
});
test('summer crosses calendar years without moving earlier receipts into next November',()=>{
 const s={...scope,collection:'"VERANO-2027"',year:2028};
 const h=response();h.filters={...filters,collection:'"VERANO-2026"'};
 h.rows=buildReceiptMonths(h.filters,[raw(2026,9,2e6,{collection:'VERANO2026'}),raw(2027,1,3e6,{collection:'VERANO2026'})]);
 const p=prepared(h,EMPTY_COLLECTION_DRAFT,s);assert.equal(p.months[0].receiptProposal.value,3);
 assert.equal(p.months[8].receiptProposal.value,null);assert.deepEqual(p.receiptContext.map(r=>[r.year,r.month,r.value]),[[2027,9,2]]);
});
test('other families, brands and invalid contracts cannot leak references into a scenario',()=>{
 for(const mutate of [h=>h.filters.brand='OTHER',h=>h.filters.collection='"VERANO-2026"',h=>h.rows.pop()]){
 const h=response();mutate(h);assert.equal(prepared(h).months[0].receiptProposal.value,null);
 }
});
test('raw zero, missing, invalid, negative and repeated rows remain distinct and unadoptable',()=>{
 const h=response([raw(2026,1,0),raw(2026,3,-1,{negative:1}),raw(2026,4,null,{invalid:1}),
 raw(2026,5,10,{records:2}),raw(2026,6,1),raw(2026,6,2,{collection:'INVIERNO-2026'})]);
 const rows=h.rows.filter(r=>r.year===2026);
 assert.equal(rows[0].status,'unverified-zero');assert.equal(rows[0].sourceValue,0);assert.equal(rows[1].status,'missing');
 for(const r of rows)assert.equal(r.value,null);
 const state=reduce({}, {type:'adopt-receipts',scope,prepared:prepared(h)});
 assert.deepEqual(state[gtcHistoryKey(scope)].months,{});
});
test('adoption is explicit, leaves sales and opening unchanged and preserves provenance and precision',()=>{
 const p=prepared(response([raw(2026,1,40123456.789)]));const before=structuredClone(p);
 const state=reduce({}, {type:'adopt-receipts',scope,prepared:p}),draft=state[gtcHistoryKey(scope)];
 assert.equal(draft.opening,'');assert.equal(draft.months['2027-1'].receiptBase.value,40123456.789/1e6);
 assert.equal(draft.months['2027-1'].base,undefined);assert.deepEqual(p,before);
 const adopted=prepared(response(),draft).months[0].receipts;
 assert.equal(adopted.status,'adoptado');assert.equal(adopted.reference.year,2026);assert.equal(adopted.reference.collection,'"INVIERNO-2026"');
 const other={...scope,collection:'"INVIERNO-2028"'};
 assert.deepEqual(reduce({}, {type:'adopt-receipts',scope:other,prepared:p}),{});
});
test('manual zero/blank and prior adoptions cannot be overwritten, resetting restores adopted receipts',()=>{
 let state=reduce({}, {type:'adopt-receipts',scope,prepared:prepared()});
 state=reduce(state,{type:'receipt',scope,period:'2027-1',raw:'0'});
 state=reduce(state,{type:'receipt',scope,period:'2027-2',raw:''});
 state=reduce(state,{type:'adopt-receipts',scope,prepared:prepared(response([raw(2026,1,99e6),raw(2026,2,99e6)]))});
 let draft=state[gtcHistoryKey(scope)],p=prepared(response(),draft);
 assert.equal(p.months[0].receipts.value,0);assert.equal(p.months[0].receipts.status,'manual');assert.equal(p.months[1].receipts.value,null);
 state=reduce(state,{type:'reset-month',scope,period:'2027-1'});
 assert.equal(prepared(response(),state[gtcHistoryKey(scope)]).months[0].receipts.value,40);
 assert.equal(state[gtcHistoryKey(scope)].months['2027-2'].receipt,'');
});
test('ordinary existing engine consumes adopted receipts and carries January 110 into February',()=>{
 let state=reduce({}, {type:'opening',scope,raw:'100'});
 state=reduce(state,{type:'zero-adjustments',scope,enabled:true});
 const names=['FINANCIAL BUSINESS'];
 state=reduce(state,{type:'business',scope,period:'2027-1',name:names[0],field:'sales',raw:'60',names});
 state=reduce(state,{type:'business',scope,period:'2027-1',name:names[0],field:'margin',raw:'50',names});
 const draft=state[gtcHistoryKey(scope)];
 state=reduce(state,{type:'adopt-receipts',scope,prepared:prepared(response(),draft)});
 const current=state[gtcHistoryKey(scope)],bridge=collectionEngineInputs(prepared(response(),current),current);
 const result=simulateInventory(bridge.context,bridge.inputs);
 assert.equal(result.months[0].cost,30);assert.equal(result.months[0].closing,110);assert.equal(result.months[1].opening,110);
 assert.equal(result.months[1].closing,null);assert.equal(bridge.inputs.localPlan,undefined);
});
test('no inputs are mutated, receipts of other collections remain independent',()=>{
 const h=response(),original=structuredClone(h);prepared(h);assert.deepEqual(h,original);
 const a=reduce({}, {type:'adopt-receipts',scope,prepared:prepared()});
 const other={...scope,collection:'"INVIERNO-2028"'};
 const b=reduce(a,{type:'receipt',scope:other,period:'2027-1',raw:'7'});
 assert.equal(b[gtcHistoryKey(scope)].months['2027-1'].receiptBase.value,40);
 assert.equal(b[gtcHistoryKey(other)].months['2027-1'].receipt,'7');
});
test('only the existing sheet and engine are wired; write methods stay blocked for the new GET',async()=>{
 const {createReadOnlyFetcher}=await import('./read-only-request.ts');let calls=0;
 const fetch=createReadOnlyFetcher(async()=>{calls++;return Response.json({});});
 await fetch('/api/flujo-inventario-gtc/receipts');
 for(const method of ['POST','PUT','PATCH','DELETE'])await assert.rejects(fetch('/api/flujo-inventario-gtc/receipts',{method}));
 assert.equal(calls,1);
 const ui=readFileSync(new URL('../proyecciones/flujo-inventario-gtc-proyecciones.tsx',import.meta.url),'utf8');
 assert.ok(!ui.includes('DetailedPlanningWorkspace'));assert.ok(!ui.includes('localPlan:'));
});
