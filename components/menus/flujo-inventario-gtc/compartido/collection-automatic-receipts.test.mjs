import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import {registerHooks} from 'node:module';
registerHooks({resolve(s,c,n){try{return n(s,c);}catch(e){if(s.startsWith('.')&&c.parentURL){const u=new URL(s+'.ts',c.parentURL);if(existsSync(u))return{url:u.href,shortCircuit:true};}throw e;}}});
const {prepareCollectionPlanningSource:prepare,collectionCommercialPhase}=await import('./planning-source-adapter.ts');
const {buildReceiptMonths,RECEIPTS_TABLE,isReceiptResponse}=await import('./collection-receipts.ts');
const {collectionAssumptions,collectionPlanningReducer:reduce,collectionEngineInputs,EMPTY_COLLECTION_DRAFT}=await import('./collection-planning-state.ts');
const {gtcHistoryKey}=await import('./gtc-history-model.ts');
const {GTC_ALL}=await import('../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog.ts');
const {simulateInventory}=await import('./projection-model.ts');
const scope={brand:'BRAND',className:'SHOES',year:2027,collection:'"INVIERNO-2027"',gender:GTC_ALL,type:GTC_ALL};
const raw=(year,month,value,extra={})=>({year,month,value,collection:'INVIERNO2026',records:1,invalid:0,negative:0,...extra});
function history(rows=[raw(2025,11,5e6),raw(2025,12,6e6),raw(2026,1,40e6),raw(2026,2,30e6),raw(2026,3,20e6),raw(2026,5,10e6)],collection='"INVIERNO-2026"',firstYear=2025){
 const filters={brand:'BRAND',className:'SHOES',collection,firstYear,lastYear:firstYear+2};
 return{source:'bigquery',table:RECEIPTS_TABLE,filters,rows:buildReceiptMonths(filters,rows),sourceModifiedAt:'2026-11-03T15:03:24.372Z',
 fetchedAt:'2026-11-15T00:00:00Z',expiresAt:'2099-01-01T00:00:00Z',estimatedBytes:1,billedBytes:1,warnings:[]};
}
function input(h=history(),draft=EMPTY_COLLECTION_DRAFT,s=scope){return{scope:s,aggregate:null,participations:null,mappings:[],quality:null,
 receiptReference:h,automaticReceipts:true,adopted:collectionAssumptions(s,draft)};}
const prep=(h=history(),draft=EMPTY_COLLECTION_DRAFT,s=scope)=>prepare(input(h,draft,s));
test('current collection displays four automatic receipts without adoption, retaining all twelve months',()=>{
 const p=prep();assert.equal(p.months.length,12);
 assert.deepEqual(p.months.filter(r=>r.receipts.value!==null).map(r=>[r.month,r.receipts.value,r.receipts.status]),[[1,40,'estimado'],[2,30,'estimado'],[3,20,'estimado'],[5,10,'estimado']]);
 assert.equal(p.opening.value,null);assert.ok(p.months.every(r=>r.adjustments.value===null));
});
test('receipt provenance distinguishes observed source from future estimate and preserves collection age',()=>{
 const r=prep().months[0].receipts;assert.equal(r.reference.year,2026);assert.equal(r.reference.month,1);
 assert.equal(r.reference.collection,'"INVIERNO-2026"');assert.equal(r.reference.source,RECEIPTS_TABLE);
 assert.equal(r.receiptEstimation.method,'referencia-comparable');assert.equal(r.receiptEstimation.phase,'anticipada');
 assert.match(r.origin,/No es recepción confirmada/);assert.equal(r.status,'estimado');
});
test('previous cycle stays outside annual sheet and is never converted to opening',()=>{
 const p=prep();assert.deepEqual(p.receiptContext.map(r=>[r.reference.year,r.reference.month,r.year,r.month]),[[2025,11,2026,11],[2025,12,2026,12]]);
 assert.equal(p.months[10].receipts.value,null);assert.equal(p.months[11].receipts.value,null);assert.equal(p.opening.value,null);
});
test('older collection cannot repeat its launch curve even when that is the only available reference',()=>{
 const old={...scope,collection:'"INVIERNO-2026"'},p=prep(history(),EMPTY_COLLECTION_DRAFT,old);
 assert.ok(p.months.every(r=>r.receipts.value===null));assert.equal(collectionCommercialPhase(old.collection,2027,1),'residual');
});
test('age-equivalent residual receipts are usable without relaunching an old collection',()=>{
 const h=history([raw(2026,2,7e6,{collection:'INVIERNO2025'})],'"INVIERNO-2025"',2024);
 const p=prep(h,EMPTY_COLLECTION_DRAFT,{...scope,collection:'"INVIERNO-2026"'});
 assert.equal(p.months[1].receipts.value,7);assert.equal(p.months[1].receipts.receiptEstimation.phase,'residual');
});
test('future collection uses prelaunch receipts, never next-year launch receipts',()=>{
 const p=prep(history(),EMPTY_COLLECTION_DRAFT,{...scope,collection:'"INVIERNO-2028"'});
 assert.equal(p.months[10].receipts.value,5);assert.equal(p.months[11].receipts.value,6);
 assert.equal(p.months[0].receipts.value,null);assert.equal(p.months[10].receipts.receiptEstimation.phase,'anticipada');
});
test('summer keeps January of the following year in its proper lifecycle',()=>{
 const h=history([raw(2026,9,8e6,{collection:'VERANO2026'}),raw(2027,1,9e6,{collection:'VERANO2026'})],'"VERANO-2026"');
 const p=prep(h,EMPTY_COLLECTION_DRAFT,{...scope,year:2028,collection:'"VERANO-2027"'});
 assert.equal(p.months[0].receipts.value,9);assert.equal(p.months[0].receipts.receiptEstimation.phase,'principal');
 assert.equal(p.months[8].receipts.value,null);
});
test('missing, synthetic zero, negative, invalid and duplicate references never become automatic zero',()=>{
 const h=history([raw(2026,1,0),raw(2026,3,-1e6,{negative:1}),raw(2026,4,null,{invalid:1}),
 raw(2026,5,10e6,{records:2}),raw(2026,6,1e6),raw(2026,6,2e6)]);
 assert.ok(prep(h).months.every(r=>r.receipts.value===null));
 assert.equal(h.rows.find(r=>r.year===2026&&r.month===1).status,'unverified-zero');
});
test('current source cannot certify an observed zero by relabelling a synthetic row',()=>{
 const h=history([raw(2026,1,0)]),row=h.rows.find(r=>r.year===2026&&r.month===1);
 row.status='available';row.value=0;assert.equal(isReceiptResponse(h,h.filters),false);
 assert.equal(prep(h).months[0].receipts.value,null);
});
test('warned financial months and incompatible identity/source/family remain unestimable',()=>{
 for(const change of [h=>h.filters.brand='OTHER',h=>h.table='other.table',h=>h.filters.collection='"VERANO-2026"',
 h=>h.rows.find(r=>r.year===2026&&r.month===1).warnings.push('Unresolved period quality')]){
 const h=history();change(h);assert.equal(prep(h).months[0].receipts.value,null);
 }
});
test('historical observations from the plan year cannot masquerade as a prior reference',()=>{
 const h=history([raw(2027,1,4e6)]);assert.equal(prep(h).months[0].receipts.value,null);
});
test('manual zero and manual absence both outrank an automatic estimate',()=>{
 for(const value of ['0','']){const state=reduce({},{type:'receipt',scope,period:'2027-1',raw:value}),p=prep(history(),state[gtcHistoryKey(scope)]);
 assert.equal(p.months[0].receipts.value,value===''?null:0);assert.equal(p.months[0].receipts.status,'manual');}
});
test('prior adoption outranks changed automatic reference and resetting a manual edit restores adoption',()=>{
 const h=history(),explicit=prepare({...input(h),automaticReceipts:false});
 let state=reduce({},{type:'adopt-receipts',scope,prepared:explicit});
 state=reduce(state,{type:'receipt',scope,period:'2027-1',raw:'88'});
 const changed=history([raw(2026,1,99e6)]);
 assert.equal(prep(changed,state[gtcHistoryKey(scope)]).months[0].receipts.value,88);
 state=reduce(state,{type:'reset-month',scope,period:'2027-1'});
 const r=prep(changed,state[gtcHistoryKey(scope)]).months[0].receipts;
 assert.equal(r.value,40);assert.equal(r.status,'adoptado');assert.equal(r.reference.collection,'"INVIERNO-2026"');
});
test('resetting a manual edit without adoption restores current automatic base or missing',()=>{
 let state=reduce({},{type:'receipt',scope,period:'2027-1',raw:'88'});
 state=reduce(state,{type:'reset-month',scope,period:'2027-1'});
 assert.equal(prep(history([raw(2026,1,99e6)]),state[gtcHistoryKey(scope)]).months[0].receipts.value,99);
 assert.equal(prep(null,state[gtcHistoryKey(scope)]).months[0].receipts.value,null);
});
test('collections stay independent and late responses from another identity cannot supply receipts',()=>{
 const other={...scope,collection:'"VERANO-2027"'};
 let state=reduce({},{type:'receipt',scope,period:'2027-1',raw:'12'});
 state=reduce(state,{type:'receipt',scope:other,period:'2027-1',raw:'23'});
 assert.equal(prep(history(),state[gtcHistoryKey(scope)]).months[0].receipts.value,12);
 assert.equal(prep(history(),EMPTY_COLLECTION_DRAFT,other).months[0].receipts.value,null);
 assert.equal(state[gtcHistoryKey(other)].months['2027-1'].receipt,'23');
});
test('automatic bridge feeds original engine: cost 30, closing 110 and next opening 110',()=>{
 let state=reduce({},{type:'opening',scope,raw:'100'});
 state=reduce(state,{type:'zero-adjustments',scope,enabled:true});const names=['FINANCIAL BUSINESS'];
 for(const [field,value] of [['sales','60'],['margin','50']])state=reduce(state,{type:'business',scope,period:'2027-1',name:names[0],field,raw:value,names});
 const draft=state[gtcHistoryKey(scope)],bridge=collectionEngineInputs(prep(history(),draft),draft);
 const result=simulateInventory(bridge.context,bridge.inputs);
 assert.equal(result.months[0].cost,30);assert.equal(result.months[0].closing,110);assert.equal(result.months[1].opening,110);
 assert.equal(result.months[1].closing,null);assert.equal(bridge.inputs.localPlan,undefined);
});
test('automatic preparation is pure, idempotent and keeps legacy explicit consumers unchanged',()=>{
 const args=input(),before=structuredClone(args),a=prepare(args),b=prepare(args);
 assert.deepEqual(args,before);assert.deepEqual(a,b);assert.equal(prepare({...args,automaticReceipts:false}).months[0].receipts.value,null);
 assert.equal(EMPTY_COLLECTION_DRAFT.months['2027-1'],undefined);
});
test('hook enables receipt projection only inside collection preparation, UI separates automatic/adopted/manual',()=>{
 const hook=readFileSync(new URL('./use-collection-planning.ts',import.meta.url),'utf8');
 const ui=readFileSync(new URL('../proyecciones/flujo-inventario-gtc-proyecciones.tsx',import.meta.url),'utf8');
 assert.match(hook,/automaticReceipts: true/);assert.match(ui,/Ingresos estimados automáticamente/);
 assert.ok(!ui.includes('meses disponibles para adopción explícita'));assert.ok(!ui.includes('Utilizar ingresos históricos como referencia'));
 assert.ok(!ui.includes('DetailedPlanningWorkspace'));
});
