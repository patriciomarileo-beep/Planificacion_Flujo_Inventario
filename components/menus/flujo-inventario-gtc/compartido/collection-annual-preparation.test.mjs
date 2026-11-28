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
function input(f,plans={}){
 const draft=plans[gtcHistoryKey(f.scope)]??EMPTY_COLLECTION_DRAFT;
 return ({scope:f.scope,aggregate:f.aggregate,participations:f.history,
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


const {collectionAnnualPlanPreview:preview,collectionGenerationPreview:generation}=await import('./collection-planning-state.ts');
const {aggregateStockSource,proposeStockDistribution}=await import('./stock-opening-distribution.ts');
const key=f=>gtcHistoryKey(f.scope);
function stock(f){
 const source=aggregateStockSource({brand:f.scope.brand,className:f.scope.className,year:2027,value:1000,
 nature:'plan guardado',origin:'Synthetic aggregate fixture',referenceDate:'2026-12',version:'v1',planId:'synthetic',planVersion:'v1'});
 const composition={source:'bigquery',table:RECEIPTS_TABLE,filters:{brand:f.scope.brand,className:f.scope.className,year:2027},
 sourceVersion:'2026-11-03T15:03:24.372Z',expiresAt:'2099-01-01T00:00:00Z',estimatedBytes:1,billedBytes:1,warnings:['Experimental'],
 rows:[['INVIERNO2026',60],['INVIERNO2025',10],[null,30]].map(([collection,value])=>({year:2025,month:12,collection,value,records:1,adjustment:0,warnings:[]}))};
 const proposal=proposeStockDistribution(source,composition,2025,[f.scope.collection,'"INVIERNO-2026"']);
 return{source,proposal};
}
function source(f,plans={},s=stock(f)){
 return prepare({...input(f,plans),adopted:collectionAssumptions(f.scope,plans[key(f)]??EMPTY_COLLECTION_DRAFT,s.source,s.activeDistribution??s.proposal)});
}
function generate(f,plans={},s=stock(f),override={}){
 const i=input(f,plans),review=preview(i,plans[key(f)]??EMPTY_COLLECTION_DRAFT,s);
 return reduce(plans,{type:'generate-plan',scope:f.scope,input:i,stock:s,reviewedToken:review.token,...override});
}
function engine(f,plans,s=stock(f)){const p=source(f,plans,s),b=collectionEngineInputs(p,plans[key(f)]);return simulateInventory(b.context,b.inputs).months;}
test('one atomic transition accepts an unadopted proposal and feeds twelve months to the original engine',()=>{
 const f=fixture(),s=stock(f),plans=generate(f,{},s),p=source(f,plans,s),rows=engine(f,plans,s);
 assert.equal(p.opening.value,600);assert.equal(p.opening.status,'adoptado');
 assert.equal(rows.filter(r=>r.opening!==null&&r.closing!==null).length,12);
 assert.equal(rows[1].opening,rows[0].closing);
 assert.equal(plans[key(f)].annualPreparation.adoptedOpening.value,600);
 assert.equal(generate(f,plans,{...s,activeDistribution:s.proposal}),plans);
});
test('manual openings including zero take precedence; undo preserves them',()=>{
 const f=fixture(),s=stock(f);
 for(const raw of ['0','100']){
 let plans=reduce({},{type:'opening',scope:f.scope,raw}),review=preview(input(f,plans),plans[key(f)],s);
 assert.equal(review.adoptsOpening,false);plans=generate(f,plans,s);
 assert.equal(source(f,plans,s).opening.value,Number(raw));
 plans=reduce(plans,{type:'undo-plan',scope:f.scope});assert.equal(source(f,plans,s).opening.value,Number(raw));
 assert.equal(source(f,plans,s).months[3].receipts.value,null);
 }
});
test('a previously accepted opening is retained and is not undone by a later compound generation',()=>{
 const f=fixture(),s=stock(f);s.activeDistribution=s.proposal;
 let plans=reduce({},{type:'distribution-opening',scope:f.scope,source:s.source,distribution:s.proposal,replaceConfirmed:false});
 const prior=structuredClone(plans[key(f)].openingBase);plans=generate(f,plans,s);
 assert.equal(preview(input(f,plans),plans[key(f)],s).adoptsOpening,false);
 plans=reduce(plans,{type:'undo-plan',scope:f.scope});assert.deepEqual(plans[key(f)].openingBase,prior);
});
test('invalid opening, conflicting distribution and incomplete manual inputs leave every prior value untouched',()=>{
 const f=fixture(),s=stock(f),bad={...s,proposal:{...s.proposal,valid:false}};
 assert.deepEqual(generate(f,{},bad),{});
 assert.deepEqual(generate(f,{},{}),{});
 let plans=reduce({},{type:'receipt',scope:f.scope,period:'2027-4',raw:''});
 const r=preview(input(f,plans),plans[key(f)],s);assert.equal(r.valid,false);assert.match(r.reason,/4\/2027.*ingresos/);
 assert.equal(generate(f,plans,s),plans);assert.equal(plans[key(f)].openingBase,undefined);
});
test('stale confirmation rejects changed totals, source versions, filters and later manual decisions',()=>{
 const f=fixture(),s=stock(f),i=input(f),r=preview(i,EMPTY_COLLECTION_DRAFT,s);
 const changed={...s,source:{...s.source,token:'new source',value:2000}};
 assert.deepEqual(generate(f,{},changed,{reviewedToken:r.token}),{});
 assert.deepEqual(generate(f,{},s,{scope:{...f.scope,collection:'"INVIERNO-2028"'}}),{});
 const plans=reduce({},{type:'opening',scope:f.scope,raw:'99'});
 assert.equal(generate(f,plans,s,{reviewedToken:r.token}),plans);
});
test('an invalidated adoption cannot be used without a new valid proposal or a manual opening',()=>{
 const f=fixture(),s=stock(f);let plans=generate(f,{},s);
 const stale={source:{...s.source,token:'another aggregate'},activeDistribution:s.proposal,proposal:null};
 const r=preview(input(f,plans),plans[key(f)],stale);assert.equal(r.valid,false);assert.match(r.reason,/invalidada/);
 assert.equal(generate(f,plans,stale),plans);
});
test('undo removes only this operation and preserves subsequent manual edits and another collection',()=>{
 const f=fixture(),s=stock(f);let plans=generate(f,{},s);
 const otherScope={...f.scope,collection:'"INVIERNO-2028"'};
 plans=reduce(plans,{type:'opening',scope:otherScope,raw:'77'});
 plans=reduce(plans,{type:'receipt',scope:f.scope,period:'2027-4',raw:'15'});
 plans=reduce(plans,{type:'adjustment',scope:f.scope,period:'2027-4',raw:'-5'});
 plans=reduce(plans,{type:'undo-plan',scope:f.scope});
 assert.equal(source(f,plans,s).opening.value,null);assert.equal(source(f,plans,s).months[3].receipts.value,15);
 assert.equal(source(f,plans,s).months[3].adjustments.value,-5);assert.equal(plans[gtcHistoryKey(otherScope)].opening,'77');
 assert.equal(plans[key(f)].generated,undefined);
});
test('undo keeps a manual opening edited after the compound operation, including explicit zero',()=>{
 const f=fixture(),s=stock(f);let plans=generate(f,{},s);
 plans=reduce(plans,{type:'opening',scope:f.scope,raw:'0'});
 plans=reduce(plans,{type:'undo-plan',scope:f.scope});assert.equal(source(f,plans,s).opening.value,0);
 assert.equal(source(f,plans,s).opening.status,'manual');
});
test('undo retains hypotheses introduced before this operation and restores later months after an April edit',()=>{
 const f=fixture(),s=stock(f);let plans=reduce({},{type:'opening',scope:f.scope,raw:'100'});
 const p=source(f,plans,s),r=generation(p,plans[key(f)]);
 plans=reduce(plans,{type:'generate-annual',scope:f.scope,prepared:p,reviewedToken:r.token});
 const previous=structuredClone(plans[key(f)].months);
 plans=generate(f,plans,s);const before=engine(f,plans,s);
 plans=reduce(plans,{type:'receipt',scope:f.scope,period:'2027-4',raw:'50'});
 const after=engine(f,plans,s);assert.deepEqual(after.slice(0,3),before.slice(0,3));
 for(let j=3;j<12;j++)assert.equal(after[j].closing,before[j].closing+50);
 plans=reduce(plans,{type:'undo-plan',scope:f.scope});assert.deepEqual(plans[key(f)].months['2027-6'].simulationBase,previous['2027-6'].simulationBase);
 assert.equal(source(f,plans,s).months[3].receipts.value,50);
});
test('the compound path preserves the original 100 + 40 - 30 = 110 accounting rule',()=>{
 const f=fixture();f.aggregate.rows=f.aggregate.rows.map(r=>({...r,sales:240}));
 f.aggregate.businesses=Object.fromEntries(Array.from({length:12},(_,i)=>['2027-'+(i+1),[{name:'WHOLESALE',sales:240,cost:120,margin:50}]]));
 let plans=reduce({},{type:'opening',scope:f.scope,raw:'100'});plans=generate(f,plans);
 const rows=engine(f,plans);assert.equal(rows[0].cost,30);assert.equal(rows[0].closing,110);assert.equal(rows[1].opening,110);
});
