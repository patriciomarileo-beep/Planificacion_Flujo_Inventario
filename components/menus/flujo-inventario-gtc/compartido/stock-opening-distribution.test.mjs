import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {registerHooks} from 'node:module';
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith('.')&&c.parentURL){const u=new URL(s+'.ts',c.parentURL);if(existsSync(u))return{url:u.href,shortCircuit:true};}throw e;}}});
const {aggregateStockSource,proposeStockDistribution:propose,editStockShare,acceptedOpeningCurrent,STOCK_TOLERANCE,stockContextKey}=await import('./stock-opening-distribution.ts');
const {collectionPlanningReducer:reduce,collectionAssumptions,collectionEngineInputs,EMPTY_COLLECTION_DRAFT}=await import('./collection-planning-state.ts');
const {prepareCollectionPlanningSource:prepare}=await import('./planning-source-adapter.ts');
const {simulateInventory}=await import('./projection-model.ts');
const {gtcHistoryKey}=await import('./gtc-history-model.ts');
const {GTC_ALL}=await import('../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog.ts');
const {RECEIPTS_TABLE}=await import('./collection-receipts.ts');
const scope={brand:'BRAND',className:'SHOES',year:2027,collection:'"INVIERNO-2027"',gender:GTC_ALL,type:GTC_ALL};
const source=(value=1000,nature='plan guardado')=>aggregateStockSource({brand:scope.brand,className:scope.className,year:2027,value,nature,
 planId:'plan-version',planVersion:'2026-11-10T19:00:49Z',referenceDate:'2026-12',origin:'synthetic saved plan',version:'v1'});
const collections=['"INVIERNO-2027"','"INVIERNO-2026"','"VERANO-2026"','"INVIERNO-2028"'];
function composition(){return{source:'bigquery',table:RECEIPTS_TABLE,filters:{brand:scope.brand,className:scope.className,year:2027},
 sourceVersion:'2026-11-03T15:03:24.372Z',expiresAt:'2099-01-01T00:00:00Z',estimatedBytes:1,billedBytes:1,warnings:['not validated'],
 rows:[['INVIERNO2026',60],['INVIERNO2025',10],['VERANO2025',20],['COLEGIO2006',5],[null,5]].map(([collection,value])=>({
 year:2025,month:12,collection,value,records:1,adjustment:0,warnings:collection==='INVIERNO2025'?['Coverage not validated']:[]}))};}
const distribution=()=>propose(source(),composition(),2025,collections);
const accept=(plans,d=distribution(),s=scope,replaceConfirmed=false)=>reduce(plans,{type:'distribution-opening',scope:s,distribution:d,source:d.source,replaceConfirmed});
function prepared(plans,d=distribution(),s=scope,aggregateSource=d.source){return prepare({scope:s,aggregate:null,participations:null,mappings:[],quality:null,
 adopted:collectionAssumptions(s,plans[gtcHistoryKey(s)]??EMPTY_COLLECTION_DRAFT,aggregateSource,d)});}
test('one complete set conserves aggregate and unclassified/reclassified residual without normalizing known categories',()=>{
 const d=distribution();assert.equal(d.valid,true);assert.equal(d.historicalTotal,100);
 assert.equal(d.allocations.reduce((a,r)=>a+r.amount,0),900);assert.equal(d.residual,100);assert.equal(d.difference,0);
 assert.ok(d.warnings.some(w=>w.includes('no validada')));assert.equal(STOCK_TOLERANCE,1e-6);
});
test('equivalent cohorts distinguish current, residual and summer crossing January',()=>{
 const d=distribution();assert.equal(d.allocations.find(r=>r.collection==='"INVIERNO-2027"').sourceCollection,'INVIERNO2026');
 assert.equal(d.allocations.find(r=>r.collection==='"INVIERNO-2026"').amount,100);
 assert.equal(d.allocations.find(r=>r.collection==='"VERANO-2026"').sourceCollection,'VERANO2025');
});
test('future cohorts can receive anticipatory stock only with their actual equivalent historical evidence',()=>{
 const c=composition();c.rows.push({...c.rows[0],collection:'INVIERNO2027',value:25});
 const d=propose(source(),c,2025,collections);assert.equal(d.allocations.find(r=>r.collection==='"INVIERNO-2028"').share,.2);
});
test('missing catalog correspondence and ambiguous aliases stay unassigned instead of being duplicated',()=>{
 const d=propose(source(),composition(),2025,['"INVIERNO-2027"','"INVIERNO2027"']);
 assert.equal(d.allocations.length,0);assert.equal(d.residual,1000);
});
test('published original-coverage warnings remain experimental; duplicate financial rows block the denominator',()=>{
 const c=composition(),d=propose(source(),c,2025,collections);
 assert.ok(d.allocations.find(r=>r.sourceCollection==='INVIERNO2025').warnings.length);
 c.rows[0].records=2;assert.equal(propose(source(),c,2025,collections).valid,false);
});
test('negative, missing and same-period normalized duplicate categories never create a fabricated share',()=>{
 for(const mutate of [c=>c.rows[0].value=-1,c=>c.rows[0].value=null,c=>c.rows.push({...c.rows[0],collection:'INVIERNO-2026'}),
 c=>c.filters.brand='OTHER',c=>c.table='other.table']){
 const c=composition();mutate(c);const d=propose(source(),c,2025,collections);assert.equal(d.valid,false);assert.equal(d.residual,1000);}
});
test('a zero or absent published numerator does not become an invented zero opening',()=>{
 const c=composition();c.rows[0].value=0;assert.equal(propose(source(),c,2025,collections).allocations.some(r=>r.collection===scope.collection),false);
 const empty=composition();empty.rows=[];assert.equal(propose(source(),empty,2025,collections).valid,false);
});
test('editing one share updates residual only; excessive combined shares invalidate acceptance',()=>{
 const d=distribution(),changed=editStockShare(d,scope.collection,50);
 assert.equal(changed.residual,200);assert.equal(changed.allocations.find(r=>r.collection==='"INVIERNO-2026"').amount,100);
 const excessive=editStockShare(d,scope.collection,90);assert.equal(excessive.valid,false);assert.equal(excessive.residual,-200);
 assert.deepEqual(accept({},excessive),{});
});
test('manual positive and explicit zero openings require replacement confirmation and undo returns prior state',()=>{
 for(const raw of ['77','0']){
 let plans=reduce({},{type:'opening',scope,raw});assert.deepEqual(accept(plans),plans);
 plans=accept(plans,distribution(),scope,true);assert.equal(prepared(plans).opening.value,600);assert.equal(prepared(plans).opening.status,'adoptado');
 plans=reduce(plans,{type:'restore-distribution-opening',scope});assert.equal(prepared(plans).opening.value,Number(raw));assert.equal(prepared(plans).opening.status,'manual');}
});
test('unaccepted proposals leave opening pending and ordinary manual edits retain priority after acceptance',()=>{
 assert.equal(prepared({}).opening.value,null);let plans=accept({});
 plans=reduce(plans,{type:'opening',scope,raw:'22'});assert.equal(prepared(plans).opening.value,22);assert.equal(prepared(plans).opening.status,'manual');
 plans=reduce(plans,{type:'opening',scope,raw:''});assert.equal(prepared(plans).opening.value,null);
});
test('a changed total or provenance cannot reuse an accepted opening, even when its amount is otherwise plausible',()=>{
 const plans=accept({}),d=distribution();
 assert.equal(prepared(plans,d,scope,source(1100)).opening.value,null);
 assert.equal(prepared(plans,d,scope,source(1000,'different provenance')).opening.value,null);
 const action={type:'distribution-opening',scope,distribution:d,source:source(1100),replaceConfirmed:true};assert.deepEqual(reduce({},action),{});
});
test('editing distribution weights invalidates an old selected acceptance without silently changing other rows',()=>{
 const d=distribution(),plans=accept({}),changed=editStockShare(d,scope.collection,50);
 assert.equal(prepared(plans,changed).opening.value,null);assert.equal(plans[gtcHistoryKey(scope)].opening,'600');
 assert.equal(acceptedOpeningCurrent(plans[gtcHistoryKey(scope)].openingBase,d.source,d,scope.collection),true);
});
test('accepted opening enters original engine once; receipts remain independent and carry closing into next month',()=>{
 let plans=accept({});plans=reduce(plans,{type:'opening',scope,raw:'100'});
 plans=reduce(plans,{type:'zero-adjustments',scope,enabled:true});
 plans=reduce(plans,{type:'receipt',scope,period:'2027-1',raw:'40'});
 for(const [field,raw]of[['sales','60'],['margin','50']])plans=reduce(plans,{type:'business',scope,period:'2027-1',name:'FINANCIAL',field,raw,names:['FINANCIAL']});
 // Accept an explicit 10% share = 100, replacing the prior manual opening only by confirmation.
 const d=editStockShare(distribution(),scope.collection,10);plans=accept(plans,d,scope,true);
 const p=prepared(plans,d),draft=plans[gtcHistoryKey(scope)],b=collectionEngineInputs(p,draft),r=simulateInventory(b.context,b.inputs);
 assert.equal(p.opening.status,'adoptado');assert.equal(b.inputs.manualOpening,100);assert.equal(b.inputs.receipts['2027-1'],40);
 assert.equal(r.months[0].cost,30);assert.equal(r.months[0].closing,110);assert.equal(r.months[1].opening,110);assert.equal(b.inputs.localPlan,undefined);
});
test('scope changes, gender/type and aggregate selections cannot receive an unrelated stock opening',()=>{
 const d=distribution();for(const s of[{...scope,brand:'OTHER'},{...scope,year:2026},{...scope,gender:'"HOMBRE"'},{...scope,type:'"BOTIN"'},{...scope,collection:GTC_ALL}])
 assert.deepEqual(accept({},d,s),{});
 const plans=accept({});const other={...scope,collection:'"INVIERNO-2026"'};const next=accept(plans,d,other);
 assert.equal(next[gtcHistoryKey(scope)].opening,'600');assert.equal(next[gtcHistoryKey(other)].opening,'100');
 assert.notEqual(stockContextKey(scope),stockContextKey({...scope,year:2026}));
});
test('allocation functions do not mutate sources or historical references',()=>{
 const s=source(),c=composition(),before=structuredClone({s,c}),d=propose(s,c,2025,collections);editStockShare(d,scope.collection,1);
 assert.deepEqual({s,c},before);assert.equal(d.residual,100);
 const ui=readFileSync(new URL('./stock-opening-distribution-panel.tsx',import.meta.url),'utf8');
 assert.ok(!ui.includes('simulateInventory'));assert.ok(!ui.includes('POST'));assert.match(ui,/Hipótesis basada en consolidada histórica/);
});

test('repeated acceptance is idempotent and undo preserves the immediately preceding manual opening',()=>{
 let plans=accept({});assert.deepEqual(accept(plans),plans);
 plans=reduce(plans,{type:'opening',scope,raw:'88'});
 plans=accept(plans,distribution(),scope,true);
 plans=reduce(plans,{type:'restore-distribution-opening',scope});
 assert.equal(prepared(plans).opening.value,88);
});
test('distribution storage keys separate aggregate versions even in the same brand/class/year',async()=>{
 const {stockDistributionKey}=await import('./stock-opening-distribution.ts');
 assert.notEqual(stockDistributionKey(source(1000)),stockDistributionKey(source(1100)));
});
test('the new endpoint remains inside the same GET-only transport',async()=>{
 const {createReadOnlyFetcher}=await import('./read-only-request.ts');let calls=0;
 const fetch=createReadOnlyFetcher(async()=>{calls++;return Response.json({});});
 await fetch('/api/flujo-inventario-gtc/stock-composition');
 for(const method of ['POST','PUT','PATCH','DELETE'])await assert.rejects(fetch('/api/flujo-inventario-gtc/stock-composition',{method}));
 assert.equal(calls,1);
});
