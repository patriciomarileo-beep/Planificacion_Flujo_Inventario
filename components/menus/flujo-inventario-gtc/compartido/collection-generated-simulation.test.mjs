import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {registerHooks} from 'node:module';
registerHooks({resolve(s,c,n){try{return n(s,c);}catch(e){if(s.startsWith('.')&&c.parentURL){const u=new URL(s+'.ts',c.parentURL);if(existsSync(u))return{url:u.href,shortCircuit:true};}throw e;}}});
const {GTC_ALL}=await import('../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog.ts');
const {gtcHistoryKey}=await import('./gtc-history-model.ts');
const {buildAllocationPoints}=await import('./gtc-allocation-model.ts');
const {buildReceiptMonths,RECEIPTS_TABLE}=await import('./collection-receipts.ts');
const {prepareCollectionPlanningSource:prepare}=await import('./planning-source-adapter.ts');
const {collectionBusinessMappings,collectionReferenceComparable,collectionBaseAvailability}=await import('./use-collection-planning.ts');
const {collectionPlanningReducer:reduce,collectionAssumptions,collectionEngineInputs,EMPTY_COLLECTION_DRAFT}=await import('./collection-planning-state.ts');
const {simulateInventory}=await import('./projection-model.ts');
const names=['BRICK & LIFE','ECOMMERCE','MARKETPLACE','WHOLESALE'];
function fixture(){
 const scope={brand:'TEST',className:'SHOES',year:2027,collection:'"INVIERNO-2027"',gender:GTC_ALL,type:GTC_ALL};
 const filters={...scope,year:2026,collection:'"INVIERNO-2026"'};
 const history={source:'bigquery',kind:'participaciones',table:'fixture.commercial',filters,sourceModifiedAt:'2026-11-15T00:00:00Z',
 snapshotTime:'2026-11-15T00:00:00Z',fetchedAt:'2026-11-15T00:00:00Z',expiresAt:'2099-01-01T00:00:00Z',estimatedBytes:1,billedBytes:1};
 history.points=buildAllocationPoints(filters,names.flatMap(name=>Array.from({length:12},(_,i)=>[true,false].map(selected=>({
 year:2026,month:i+1,business:name==='BRICK & LIFE'?'BRICK & MORTAR':name,selected,sales:(selected?25:75)*1e6,records:1,invalidSales:0})))).flat());
 const rf={brand:scope.brand,className:scope.className,collection:filters.collection,firstYear:2025,lastYear:2027};
 const receipt={source:'bigquery',table:RECEIPTS_TABLE,filters:rf,rows:buildReceiptMonths(rf,[
 [2025,11,5],[2025,12,6],[2026,1,40],[2026,2,30],[2026,3,20],[2026,5,10]
 ].map(([year,month,value])=>({year,month,collection:'INVIERNO2026',records:1,value:value*1e6,invalid:0,negative:0}))),
 sourceModifiedAt:'2026-11-03T15:03:24.372Z',fetchedAt:'2026-11-15T00:00:00Z',expiresAt:'2099-01-01T00:00:00Z',warnings:[],estimatedBytes:1,billedBytes:1};
 const aggregate={brand:scope.brand,className:scope.className,year:2027,ready:true,error:null,origin:'fixture financial',
 sourceVersion:'version1',scenario:'2027_E',hasLocalEdits:false,
 rows:Array.from({length:12},(_,i)=>({year:2027,month:i+1,sales:400})),
 businesses:Object.fromEntries(Array.from({length:12},(_,i)=>['2027-'+(i+1),names.map(name=>({name,sales:100,cost:50,margin:50}))]))};
 return{scope,history,receipt,aggregate};
}
function source(f,plans={}){
 const draft=plans[gtcHistoryKey(f.scope)]??EMPTY_COLLECTION_DRAFT;
 return prepare({scope:f.scope,aggregate:f.aggregate,participations:f.history,
 mappings:collectionBusinessMappings(names,f.history,{},'version').mappings,
 quality:{targetKey:gtcHistoryKey(f.scope),referenceKey:gtcHistoryKey(f.history.filters),
 sourceVersion:f.history.sourceModifiedAt,comparable:collectionReferenceComparable(f.scope,f.history.filters),
 comparisonReason:'Calendar comparable fixture',includesUnclassified:true},
 adopted:collectionAssumptions(f.scope,draft),receiptReference:f.receipt,automaticReceipts:true,automaticCommercial:{references:[{history:f.history,mappings:collectionBusinessMappings(names,f.history,{},'version').mappings,quality:{targetKey:gtcHistoryKey(f.scope),referenceKey:gtcHistoryKey(f.history.filters),sourceVersion:f.history.sourceModifiedAt,comparable:true,comparisonReason:'Equivalent stage',includesUnclassified:true}}]}});
}
function apply(f,plans={},extra={}){
 const prepared=source(f,plans),draft=plans[gtcHistoryKey(f.scope)]??EMPTY_COLLECTION_DRAFT;
 const part=extra.part??'all';
 const availability=collectionBaseAvailability(prepared,draft,{part,commercialReady:true,receiptsReady:Boolean(f.receipt),token:'v1'});
 return reduce(plans,{type:'adopt-base',scope:f.scope,prepared,part,reviewedToken:'v1',currentToken:'v1',ready:availability.ready,...extra});
}
function run(f,plans){const p=source(f,plans),draft=plans[gtcHistoryKey(f.scope)]??EMPTY_COLLECTION_DRAFT,b=collectionEngineInputs(p,draft);return simulateInventory(b.context,b.inputs).months;}

const {collectionGenerationPreview:review}=await import('./collection-planning-state.ts');
function pilot(){
 const f=fixture();f.history.points=buildAllocationPoints(f.history.filters,names.flatMap(name=>Array.from({length:12},(_,i)=>[true,false].map(selected=>({
 year:2026,month:i+1,business:name==='BRICK & LIFE'?'BRICK & MORTAR':name,selected,
 sales:(name==='WHOLESALE'&&(i===0||i===11)?(selected?150:-50):(selected?25:75))*1e6,records:1,invalidSales:0})))).flat());
 return f;
}
const key=f=>gtcHistoryKey(f.scope);
function opening(f,raw='3051.753497'){return reduce({},{type:'opening',scope:f.scope,raw});}
function generate(f,plans){const p=source(f,plans),r=review(p,plans[key(f)]??EMPTY_COLLECTION_DRAFT);return reduce(plans,{type:'generate-annual',scope:f.scope,prepared:p,reviewedToken:r.token});}
const yearRows=(f,plans)=>run(f,plans).filter(r=>r.year===2027);
test('generation preserves 46 automatic values, four receipts and computes twelve real-engine openings and closings',()=>{
 const f=pilot();let plans=opening(f);const before=source(f,plans);
 assert.equal(before.months.flatMap(m=>m.businesses).filter(b=>b.sales.value!==null).length,46);
 plans=generate(f,plans);const p=source(f,plans),rows=yearRows(f,plans);
 assert.equal(p.months.flatMap(m=>m.businesses).filter(b=>b.sales.status==='supuesto').length,2);
 assert.equal(p.months.filter(m=>m.receipts.status==='supuesto').length,8);
 assert.equal(p.months.filter(m=>m.adjustments.status==='supuesto').length,12);
 for(let i=0;i<12;i++){
  assert.equal(p.months[i].receipts.value,[40,30,20,null,10][i]??0);
  for(let j=0;j<4;j++)if(before.months[i].businesses[j].sales.value!==null)assert.deepEqual(p.months[i].businesses[j].sales,before.months[i].businesses[j].sales);
  assert.notEqual(rows[i].opening,null);assert.notEqual(rows[i].closing,null);
  assert.ok(Math.abs(rows[i].opening+rows[i].receipts+rows[i].adjustments-rows[i].cost-rows[i].closing)<.011);
  if(i)assert.equal(rows[i].opening,rows[i-1].closing);
 }
 assert.equal(rows[0].opening,3051.753497);
 assert.equal(generate(f,plans),plans);
});
test('no accepted opening, stale review and another collection cannot generate hypotheses',()=>{
 const f=pilot(),p=source(f),r=review(p,EMPTY_COLLECTION_DRAFT);
 assert.equal(r.valid,false);assert.deepEqual(generate(f,{}),{});
 let plans=opening(f);const prepared=source(f,plans),token=review(prepared,plans[key(f)]).token;
 plans=reduce(plans,{type:'receipt',scope:f.scope,period:'2027-4',raw:'9'});
 assert.equal(reduce(plans,{type:'generate-annual',scope:f.scope,prepared:source(f,plans),reviewedToken:token}),plans);
 assert.equal(reduce(plans,{type:'generate-annual',scope:{...f.scope,collection:'"INVIERNO-2028"'},prepared,reviewedToken:token}),plans);
});
test('manual zero, explicit blanks and prior adoptions remain protected',()=>{
 const f=pilot();let plans=opening(f,'0');
 plans=reduce(plans,{type:'receipt',scope:f.scope,period:'2027-4',raw:'7'});
 plans=reduce(plans,{type:'business',scope:f.scope,period:'2027-1',name:'WHOLESALE',field:'sales',raw:'0',names});
 plans=reduce(plans,{type:'receipt',scope:f.scope,period:'2027-6',raw:''});
 plans=generate(f,plans);const p=source(f,plans);
 assert.equal(p.opening.value,0);assert.equal(p.months[3].receipts.value,7);
 assert.equal(p.months[0].businesses[3].sales.status,'manual');assert.equal(p.months[5].receipts.value,null);
 assert.equal(yearRows(f,plans)[5].closing,null);
});
test('April edits propagate forward, signed adjustments work, undo preserves later manual decisions',()=>{
 const f=pilot();let plans=generate(f,opening(f));const before=yearRows(f,plans);
 plans=reduce(plans,{type:'receipt',scope:f.scope,period:'2027-4',raw:'50'});
 plans=reduce(plans,{type:'adjustment',scope:f.scope,period:'2027-4',raw:'-10'});
 let rows=yearRows(f,plans);
 assert.deepEqual(rows.slice(0,3),before.slice(0,3));for(let i=3;i<12;i++)assert.ok(Math.abs(rows[i].closing-before[i].closing-40)<.011);
 plans=reduce(plans,{type:'undo-generation',scope:f.scope});const p=source(f,plans);
 assert.equal(p.months[3].receipts.value,50);assert.equal(p.months[3].adjustments.value,-10);
 assert.equal(p.months[0].businesses[3].sales.value,null);assert.equal(p.months[5].receipts.value,null);
 assert.equal(p.opening.value,3051.753497);
});
test('restoration returns to generated assumptions; undo then restores original pending',()=>{
 const f=pilot();let plans=generate(f,opening(f));
 plans=reduce(plans,{type:'receipt',scope:f.scope,period:'2027-4',raw:'70'});
 plans=reduce(plans,{type:'reset-month',scope:f.scope,period:'2027-4'});
 assert.equal(source(f,plans).months[3].receipts.value,0);
 assert.equal(source(f,plans).months[3].receipts.status,'supuesto');
 plans=reduce(plans,{type:'undo-generation',scope:f.scope});assert.equal(source(f,plans).months[3].receipts.value,null);
});
test('negative inventory is visible without balancing receipts; scenarios remain independent',()=>{
 const f=pilot();let plans=generate(f,opening(f,'0'));const rows=yearRows(f,plans);
 assert.ok(rows.some(r=>r.closing<0));
 const other={...f,scope:{...f.scope,collection:'"INVIERNO-2028"'}};
 assert.equal(source(other,plans).opening.value,null);
 assert.ok(source(f,plans).months[3].receipts.origin.includes('Supuesto de simulación'));
});
test('100 + 40 - 30 yields 110 and the same engine carries it to February',()=>{
 const f=fixture();f.aggregate.businesses=Object.fromEntries(Array.from({length:12},(_,i)=>['2027-'+(i+1),[{name:'WHOLESALE',sales:240,cost:120,margin:50}]]));
 f.aggregate.rows=f.aggregate.rows.map(r=>({...r,sales:240}));
 let plans=generate(f,opening(f,'100'));const rows=yearRows(f,plans);
 assert.equal(rows[0].sales,60);assert.equal(rows[0].cost,30);assert.equal(rows[0].closing,110);assert.equal(rows[1].opening,110);
});

test('new automatic evidence replaces a missing-activity hypothesis and its zero-cost fallback together',()=>{
 const f=pilot();f.aggregate.businesses['2027-1'][3].margin=null;f.aggregate.businesses['2027-1'][3].cost=null;
 let plans=generate(f,opening(f));let p=source(f,plans);
 assert.equal(p.months[0].businesses[3].cost.status,'supuesto');
 f.history=fixture().history;
 f.aggregate.businesses['2027-1'][3].margin=50;f.aggregate.businesses['2027-1'][3].cost=50;
 p=source(f,plans);assert.equal(p.months[0].businesses[3].sales.status,'estimado');
 assert.equal(p.months[0].businesses[3].cost.status,'pendiente');
 assert.equal(collectionEngineInputs(p,plans[key(f)]).businessMonths['2027-1'][3].cost,12.5);
});
test('manual edits to generated business values survive re-generation and undo',()=>{
 const f=pilot();let plans=generate(f,opening(f));
 plans=reduce(plans,{type:'business',scope:f.scope,period:'2027-1',name:'WHOLESALE',field:'sales',raw:'17',names});
 plans=generate(f,plans);assert.equal(source(f,plans).months[0].businesses[3].sales.value,17);
 plans=reduce(plans,{type:'undo-generation',scope:f.scope});
 assert.equal(source(f,plans).months[0].businesses[3].sales.value,17);
 assert.equal(source(f,plans).months[0].businesses[3].sales.status,'manual');
});
