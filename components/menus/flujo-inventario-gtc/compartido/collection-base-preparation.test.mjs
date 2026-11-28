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
 adopted:collectionAssumptions(f.scope,draft),receiptReference:f.receipt});
}
function apply(f,plans={},extra={}){
 const prepared=source(f,plans),draft=plans[gtcHistoryKey(f.scope)]??EMPTY_COLLECTION_DRAFT;
 const part=extra.part??'all';
 const availability=collectionBaseAvailability(prepared,draft,{part,commercialReady:true,receiptsReady:Boolean(f.receipt),token:'v1'});
 return reduce(plans,{type:'adopt-base',scope:f.scope,prepared,part,reviewedToken:'v1',currentToken:'v1',ready:availability.ready,...extra});
}
function run(f,plans){const p=source(f,plans),draft=plans[gtcHistoryKey(f.scope)]??EMPTY_COLLECTION_DRAFT,b=collectionEngineInputs(p,draft);return simulateInventory(b.context,b.inputs).months;}
test('known businesses map without repeated confirmations and preserve raw source identities',()=>{
 const f=fixture(),m=collectionBusinessMappings(names,f.history,{},'version');
 assert.equal(m.issues.length,0);assert.equal(m.mappings.filter(x=>x.financialBusiness!=='BRICK & LIFE').length,3);
 const p=source(f);for(const business of p.months[2].businesses)assert.equal(business.proposal.sales.value,25);
 assert.deepEqual(p.months[2].businesses[0].proposal.sourceBusinesses,['BRICK & MORTAR']);
 assert.match(p.months[2].businesses[1].proposal.sales.origin,/NEGOCIO ECOMMERCE/);
});
test('same-family comparison respects collection year and actual movement year, including summer tails',()=>{
 const f=fixture();assert.equal(collectionReferenceComparable(f.scope,f.history.filters),true);
 for(const reference of [{...f.history.filters,year:2025},{...f.history.filters,collection:'"VERANO-2026"'},{...f.history.filters,collection:f.scope.collection}])
 assert.equal(collectionReferenceComparable(f.scope,reference),false);
 assert.equal(collectionReferenceComparable({...f.scope,year:2028,collection:'"VERANO-2027"'},{collection:'"VERANO-2026"',year:2027}),true);
});
test('one action adopts 24 seasonal sales, their 24 margins and four correctly mapped receipts',()=>{
 const f=fixture(),before=structuredClone(f),plans=apply(f),draft=plans[gtcHistoryKey(f.scope)],p=source(f,plans);
 assert.deepEqual(draft.lastBaseApplication,{sales:24,margins:24,receipts:4});
 for(const month of [3,4,5,6,7,8])for(const row of p.months[month-1].businesses){assert.equal(row.sales.value,25);assert.equal(row.margin.value,50);}
 assert.equal(p.months[0].receipts.value,40);assert.equal(p.months[1].receipts.value,30);
 assert.equal(p.months[10].receipts.value,null);assert.equal(p.months[11].receipts.value,null);
 assert.equal(p.months[0].businesses[0].sales.value,null);assert.equal(p.months[8].businesses[0].sales.value,null);
 assert.equal(p.opening.value,null);assert.equal(p.months[0].adjustments.value,null);assert.deepEqual(f,before);
});
test('a missing or failed receipt read requires an explicit partial choice',()=>{
 const f=fixture();f.receipt=null;const p=source(f);
 const all=collectionBaseAvailability(p,EMPTY_COLLECTION_DRAFT,{part:'all',commercialReady:true,receiptsReady:false,token:'v'});
 assert.equal(all.ready,false);assert.deepEqual(apply(f),{});
 const plans=apply(f,{}, {part:'commercial'});assert.deepEqual(plans[gtcHistoryKey(f.scope)].lastBaseApplication,{sales:24,margins:24,receipts:0});
 assert.equal(source(f,plans).months[0].receipts.value,null);
});
test('receipts-only is an explicit decision and does not adopt any sales or margin',()=>{
 const f=fixture(),plans=apply(f,{}, {part:'receipts'});
 assert.deepEqual(plans[gtcHistoryKey(f.scope)].lastBaseApplication,{sales:0,margins:0,receipts:4});
 assert.equal(source(f,plans).months[2].businesses[0].sales.value,null);
});
test('ambiguous BRICK stays blocked, and partial business sums remain pending',()=>{
 const f=fixture();f.history.points.push(...f.history.points.filter(p=>p.business==='BRICK & MORTAR').map(p=>({...p,business:'BRICK & LIFE'})));
 const plans=apply(f),p=source(f,plans);assert.equal(p.months[2].businesses[0].sales.value,null);
 assert.equal(p.months[2].businesses[0].margin.value,null);
 assert.equal(run(f,plans)[2].sales,null);assert.equal(plans[gtcHistoryKey(f.scope)].lastBaseApplication.sales,18);
});
test('quality warnings block both sale and corresponding margin, with no fabricated zero',()=>{
 const f=fixture();for(const point of f.history.points)if(point.month===4)point.warnings.push('PerÃ­odo con registros repetidos');
 const plans=apply(f),p=source(f,plans);
 assert.equal(p.months[3].businesses[0].sales.value,null);assert.equal(p.months[3].businesses[0].margin.value,null);
 assert.equal(p.months[8].businesses[0].margin.value,null);
 assert.equal(run(f,plans)[3].sales,null);
});
test('manual sales, manual receipt zero and explicit blank survive joint adoption',()=>{
 const f=fixture();let plans=reduce({},{type:'business',scope:f.scope,period:'2027-3',name:names[0],field:'sales',raw:'70',names});
 plans=reduce(plans,{type:'receipt',scope:f.scope,period:'2027-1',raw:'0'});
 plans=reduce(plans,{type:'receipt',scope:f.scope,period:'2027-2',raw:''});
 plans=apply(f,plans);const p=source(f,plans);
 assert.equal(p.months[2].businesses[0].sales.value,70);assert.equal(p.months[2].businesses[0].sales.status,'manual');
 assert.equal(p.months[0].receipts.value,0);assert.equal(p.months[1].receipts.value,null);
});
test('repeated preparation never duplicates adopted values and restore recovers the adopted base',()=>{
 const f=fixture();let plans=apply(f);
 const initial=structuredClone(plans);
 plans=apply(f,plans);assert.deepEqual(plans,initial);
 plans=reduce(plans,{type:'business',scope:f.scope,period:'2027-3',name:names[0],field:'sales',raw:'99',names});
 plans=reduce(plans,{type:'receipt',scope:f.scope,period:'2027-3',raw:'77'});
 plans=apply(f,plans);assert.equal(source(f,plans).months[2].businesses[0].sales.value,99);assert.equal(source(f,plans).months[2].receipts.value,77);
 plans=reduce(plans,{type:'reset-month',scope:f.scope,period:'2027-3'});
 assert.equal(source(f,plans).months[2].businesses[0].sales.value,25);assert.equal(source(f,plans).months[2].receipts.value,20);
});
test('a reviewed token cannot adopt changed source revisions or foreign collection/periods',()=>{
 const f=fixture(),p=source(f),base={type:'adopt-base',scope:f.scope,prepared:p,part:'all',reviewedToken:'old',currentToken:'new',ready:true};
 assert.deepEqual(reduce({},base),{});
 assert.deepEqual(reduce({},{...base,currentToken:'old',scope:{...f.scope,collection:'"INVIERNO-2028"'}}),{});
 const invalid=structuredClone(p);invalid.months[0].year=2026;
 assert.deepEqual(reduce({},{...base,currentToken:'old',prepared:invalid}),{});
});
test('source reference changed to a non-comparable movement never produces commercial proposals',()=>{
 const f=fixture();f.history.filters.year=2025;
 const p=source(f);assert.equal(p.months[2].businesses[0].proposal.sales.value,null);
 const available=collectionBaseAvailability(p,EMPTY_COLLECTION_DRAFT,{part:'all',commercialReady:true,receiptsReady:true,token:'v'});
 assert.equal(available.ready,false);
});
test('opening remains manual; explicit zero is preserved and missing is never inherited',()=>{
 const f=fixture();let plans=apply(f);assert.equal(source(f,plans).opening.value,null);
 plans=reduce(plans,{type:'opening',scope:f.scope,raw:'0'});assert.equal(source(f,plans).opening.value,0);
 plans=reduce(plans,{type:'opening',scope:f.scope,raw:''});assert.equal(source(f,plans).opening.value,null);
});
test('existing motor computes cost 30, January closing 110 and February opening 110 using adopted receipt',()=>{
 const f=fixture();let plans=apply(f);
 plans=reduce(plans,{type:'opening',scope:f.scope,raw:'100'});plans=reduce(plans,{type:'zero-adjustments',scope:f.scope,enabled:true});
 for(const [index,name] of names.entries()){
 plans=reduce(plans,{type:'business',scope:f.scope,period:'2027-1',name,field:'sales',raw:index===0?'60':'0',names});
 plans=reduce(plans,{type:'business',scope:f.scope,period:'2027-1',name,field:'margin',raw:'50',names});
 }
 const rows=run(f,plans);assert.equal(rows[0].cost,30);assert.equal(rows[0].closing,110);assert.equal(rows[1].opening,110);
});
test('different collections and aggregate state are never consolidated or overwritten',()=>{
 const f=fixture();let plans=apply(f);const before=structuredClone(plans);
 const other={...f.scope,collection:'"INVIERNO-2028"'};
 plans=reduce(plans,{type:'opening',scope:other,raw:'7'});assert.deepEqual(plans[gtcHistoryKey(f.scope)],before[gtcHistoryKey(f.scope)]);
 assert.equal(plans[gtcHistoryKey(other)].opening,'7');
});
test('UI shows automatic commercial projection, retains explicit receipts and has no redundant confirmations or experimental workspace',()=>{
 const ui=readFileSync(new URL('../proyecciones/flujo-inventario-gtc-proyecciones.tsx',import.meta.url),'utf8');
 assert.match(ui,/Proyección comercial automática/);assert.ok(!ui.includes('Utilizar base propuesta'));assert.ok(!ui.includes('Confirmo correspondencia de'));
 assert.ok(!ui.includes('Confirmo que la referencia indicada'));
 assert.ok(!ui.includes('Utilizar ingresos histÃ³ricos como referencia'));
 assert.ok(!ui.includes('DetailedPlanningWorkspace'));assert.ok(!ui.includes('localPlan:'));
 assert.match(ui,/Planificar sin ajustes futuros/);assert.match(ui,/Supuesto manual de apertura/);
});

