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

const {collectionCompletionPreview:preview}=await import('./collection-planning-state.ts');
const {summarizePlan}=await import('./planning-model.ts');
const {calculateAnnual,calculateSemester}=await import('./semester-totals.ts');
const select=(months,variable='sales',businesses=names,decision='zero')=>({months,variable,businesses,decision});
function complete(f,plans,selection,prepared=source(f,plans)){
 const draft=plans[gtcHistoryKey(f.scope)]??EMPTY_COLLECTION_DRAFT;
 const review=preview(prepared,draft,selection);
 return reduce(plans,{type:'complete-pending',scope:f.scope,prepared,selection,reviewedToken:review.token});
}
test('explicit no-sales applies to selected months and businesses only, reusing original zero-cost edits',()=>{
 const f=fixture();f.history.points=f.history.points.filter(row=>row.month<10);let plans=apply(f);
 plans=complete(f,plans,select([10,11,12]));
 const p=source(f,plans),draft=plans[gtcHistoryKey(f.scope)];
 assert.deepEqual(draft.lastCompletion,{sales:12,receipts:0,costs:12});
 for(const month of [10,11,12])for(const row of p.months[month-1].businesses){
 assert.equal(row.sales.value,0);assert.equal(row.sales.status,'manual');assert.match(row.sales.origin,/Supuesto manual: sin ventas previstas/);
 assert.equal(row.cost.value,0);assert.equal(row.margin.value,null);
 }
 assert.equal(p.months[0].businesses[0].sales.value,null);
 assert.equal(p.months[2].businesses[0].sales.value,25);assert.equal(p.months[0].receipts.value,40);
 assert.equal(run(f,plans)[9].sales,0);assert.equal(run(f,plans)[9].cost,0);
});
test('a business subset never fabricates a complete total',()=>{
 const f=fixture(),plans=complete(f,{},select([10],'sales',[names[0]]));
 const p=source(f,plans);assert.equal(p.months[9].businesses[0].sales.value,0);
 assert.equal(p.months[9].businesses[1].sales.value,null);
 assert.equal(run(f,plans)[9].sales,null);assert.equal(run(f,plans)[9].cost,null);
});
test('no-receipts protects prior adopted receipts and leaves sales independent',()=>{
 const f=fixture();let plans=apply(f);plans=complete(f,plans,select([1,2,4,10],'receipts'));
 const p=source(f,plans);assert.equal(p.months[0].receipts.value,40);assert.equal(p.months[1].receipts.value,30);
 assert.equal(p.months[3].receipts.value,0);assert.equal(p.months[9].receipts.value,0);
 assert.match(p.months[3].receipts.origin,/Supuesto manual: sin ingresos previstos/);
 assert.equal(p.months[9].businesses[0].sales.value,null);assert.equal(plans[gtcHistoryKey(f.scope)].lastCompletion.receipts,2);
});
test('all existing sales, zeroes, blanks, costs and margins retain manual priority',()=>{
 const f=fixture();let plans=reduce({},{type:'business',scope:f.scope,period:'2027-10',name:names[0],field:'sales',raw:'77',names});
 plans=reduce(plans,{type:'business',scope:f.scope,period:'2027-10',name:names[1],field:'sales',raw:'',names});
 plans=reduce(plans,{type:'business',scope:f.scope,period:'2027-10',name:names[2],field:'cost',raw:'9',names});
 plans=reduce(plans,{type:'business',scope:f.scope,period:'2027-10',name:names[3],field:'margin',raw:'',names});
 const p=source(f,plans),review=preview(p,plans[gtcHistoryKey(f.scope)],select([10]));
 assert.equal(review.cells.length,0);assert.equal(review.protectedCells.length,4);
 assert.deepEqual(complete(f,plans,select([10])),plans);
});
test('manual receipts including blank and zero cannot be overwritten',()=>{
 const f=fixture();let plans=reduce({},{type:'receipt',scope:f.scope,period:'2027-4',raw:'7'});
 plans=reduce(plans,{type:'receipt',scope:f.scope,period:'2027-5',raw:''});
 plans=reduce(plans,{type:'receipt',scope:f.scope,period:'2027-6',raw:'0'});
 assert.deepEqual(complete(f,plans,select([4,5,6],'receipts')),plans);
});
test('zero sale uses an existing valid margin without creating a second cost assumption',()=>{
 const f=fixture();let plans=reduce({},{type:'business',scope:f.scope,period:'2027-10',name:names[0],field:'margin',raw:'50',names});
 const p=source(f,plans);assert.equal(preview(p,plans[gtcHistoryKey(f.scope)],select([10],'sales',[names[0]])).cells[0].explicitCost,false);
 plans=complete(f,plans,select([10],'sales',[names[0]]));const row=source(f,plans).months[9].businesses[0];
 assert.equal(row.sales.value,0);assert.equal(collectionEngineInputs(source(f,plans),plans[gtcHistoryKey(f.scope)]).businessMonths['2027-10'][0].cost,0);
 assert.equal(row.margin.value,50);assert.equal(plans[gtcHistoryKey(f.scope)].lastCompletion.costs,0);
});
test('September is never auto-filled; explicitly selected future zero preserves historical warnings',()=>{
 const f=fixture(),before=structuredClone(f.history);let plans=complete(f,{},select([10]));
 assert.equal(source(f,plans).months[8].businesses[0].sales.value,null);
 const review=preview(source(f,plans),plans[gtcHistoryKey(f.scope)],select([9],'sales',[names[0]]));
 assert.ok(review.cells[0].warnings.some(w=>/registros repetidos/.test(w)));
 plans=complete(f,plans,select([9],'sales',[names[0]]));
 const row=source(f,plans).months[8].businesses[0];assert.equal(row.sales.value,0);
 assert.match(row.sales.origin,/Supuesto manual/);assert.ok(row.sales.origin.includes('registros repetidos'));assert.deepEqual(f.history,before);
});
test('WHOLESALE excess shares remain pending unless consciously included in an explicit decision',()=>{
 const f=fixture();for(const p of f.history.points)if(p.month===1&&p.business==='WHOLESALE'){
 p.selectedSales=150;p.totalSales=100;p.share=null;p.status='not-calculable';p.warnings=['Participación superior al 100%'];
 }
 const before=structuredClone(f.history);let plans=complete(f,{},select([1],'sales',[names[0]]));
 assert.equal(source(f,plans).months[0].businesses[3].sales.value,null);
 plans=complete(f,plans,select([1],'sales',['WHOLESALE']));
 assert.equal(source(f,plans).months[0].businesses[3].sales.value,0);
 assert.match(source(f,plans).months[0].businesses[3].sales.origin,/100%/);assert.deepEqual(f.history,before);
});
test('empty, invalid and foreign selections or changed reviews never apply',()=>{
 const f=fixture(),p=source(f),draft=EMPTY_COLLECTION_DRAFT;
 for(const selection of [select([]),select([0]),select([1,1]),select([10],'sales',[]),select([10],'sales',['UNKNOWN'])])
 assert.deepEqual(complete(f,{},selection),{});
 const selection=select([10]),token=preview(p,draft,selection).token;
 assert.deepEqual(reduce({},{type:'complete-pending',scope:f.scope,prepared:p,selection,reviewedToken:token+'old'}),{});
 assert.deepEqual(reduce({},{type:'complete-pending',scope:{...f.scope,collection:'"INVIERNO-2028"'},prepared:p,selection,reviewedToken:token}),{});
 const invalid=structuredClone(p);invalid.months[0].year=2026;assert.deepEqual(complete(f,{},selection,invalid),{});
});
test('expecting activity never invents a number',()=>{
 const f=fixture();assert.deepEqual(complete(f,{},select([10],'sales',names,'activity')),{});
});
test('repeat application is idempotent and restoration returns to adopted base or genuine absence',()=>{
 const f=fixture();let plans=apply(f);const p=source(f,plans),selection=select([10]);
 const action={type:'complete-pending',scope:f.scope,prepared:p,selection,reviewedToken:preview(p,plans[gtcHistoryKey(f.scope)],selection).token};
 plans=reduce(plans,action);assert.deepEqual(reduce(plans,action),plans);
 plans=complete(f,plans,select([4],'receipts'));
 plans=reduce(plans,{type:'reset-month',scope:f.scope,period:'2027-10'});
 plans=reduce(plans,{type:'reset-month',scope:f.scope,period:'2027-4'});
 assert.equal(source(f,plans).months[9].businesses[0].sales.value,null);
 assert.equal(source(f,plans).months[3].receipts.value,null);
 assert.equal(source(f,plans).months[3].businesses[0].sales.value,25);
});
test('completion remains isolated between collections and does not touch aggregate inputs or sources',()=>{
 const f=fixture(),before=structuredClone(f);let plans=complete(f,{},select([10]));
 const original=structuredClone(plans[gtcHistoryKey(f.scope)]),other={...f,scope:{...f.scope,collection:'"INVIERNO-2028"'}};
 plans=complete(other,plans,select([11],'receipts'));
 assert.deepEqual(plans[gtcHistoryKey(f.scope)],original);assert.deepEqual(f,before);
});
test('year totals stay pending until all required months and businesses are explicit, then original engine carries every close',()=>{
 const f=fixture();let plans=apply(f);
 plans=reduce(plans,{type:'opening',scope:f.scope,raw:'1000'});
 plans=reduce(plans,{type:'zero-adjustments',scope:f.scope,enabled:true});
 assert.equal(summarizePlan(run(f,plans),2027).sales,null);
 plans=complete(f,plans,select([1,2,9,10,11,12]));
 assert.equal(summarizePlan(run(f,plans),2027).receipts,null);
 const months=Array.from({length:12},(_,i)=>i+1);plans=complete(f,plans,select(months,'receipts'));
 const rows=run(f,plans),summary=summarizePlan(rows,2027);
 assert.equal(rows.length,12);for(let i=0;i<12;i++){assert.notEqual(rows[i].closing,null);if(i)assert.equal(rows[i].opening,rows[i-1].closing);}
 assert.equal(summary.sales,600);assert.equal(summary.receipts,100);assert.equal(summary.closing,800);
 assert.equal(calculateAnnual({rule:'sum',values:rows.map(r=>({month:r.month,value:r.sales}))}).value,600);
 assert.equal(calculateSemester({rule:'sum',values:rows.map(r=>({month:r.month,value:r.sales}))},1).value,400);
 const unknown=run(f,apply(f));assert.equal(calculateAnnual({rule:'sum',values:unknown.map(r=>({month:r.month,value:r.sales}))}).status,'partial');
});
test('completion never clamps negative stocks or supplies a default opening',()=>{
 const f=fixture();let plans=complete(f,{},select(Array.from({length:12},(_,i)=>i+1)));
 plans=complete(f,plans,select(Array.from({length:12},(_,i)=>i+1),'receipts'));
 assert.equal(run(f,plans)[0].opening,null);assert.equal(run(f,plans)[0].closing,null);
 plans=reduce(plans,{type:'opening',scope:f.scope,raw:'0'});plans=reduce(plans,{type:'zero-adjustments',scope:f.scope,enabled:true});
 plans=reduce(plans,{type:'business',scope:f.scope,period:'2027-1',name:names[0],field:'sales',raw:'60',names});
 plans=reduce(plans,{type:'business',scope:f.scope,period:'2027-1',name:names[0],field:'margin',raw:'50',names});
 assert.equal(run(f,plans)[0].closing,-30);assert.equal(run(f,plans)[1].opening,-30);
});
test('UI contains a compact explicit selection and no financial engine or HTTP client',()=>{
 const ui=readFileSync(new URL('./collection-pending-completion.tsx',import.meta.url),'utf8');
 assert.match(ui,/Completar meses pendientes/);assert.match(ui,/Vista previa de celdas pendientes/);
 assert.match(ui,/Se espera actividad/);assert.match(ui,/Sin ventas previstas/);assert.match(ui,/Sin ingresos adicionales previstos/);
 assert.ok(!ui.includes('simulateInventory'));assert.ok(!ui.includes('fetch('));assert.ok(!ui.includes('DetailedPlanningWorkspace'));
});


function automaticSource(f,plans={}){
 const draft=plans[gtcHistoryKey(f.scope)]??EMPTY_COLLECTION_DRAFT;
 const mappings=collectionBusinessMappings(names,f.history,{},'version').mappings;
 const quality={targetKey:gtcHistoryKey(f.scope),referenceKey:gtcHistoryKey(f.history.filters),
 sourceVersion:f.history.sourceModifiedAt,comparable:true,comparisonReason:'Synthetic equivalent collection age',includesUnclassified:true};
 return prepare({scope:f.scope,aggregate:f.aggregate,participations:f.history,mappings,quality,
 adopted:collectionAssumptions(f.scope,draft),receiptReference:f.receipt,automaticReceipts:true,
 automaticCommercial:{references:[{history:f.history,mappings,quality}],catalogCollections:[f.scope.collection,f.history.filters.collection]}});
}
function annualFixture(){
 const f=fixture();f.scope.brand='CATERPILLAR';f.scope.className='CALZADO';
 f.aggregate.brand=f.history.filters.brand=f.receipt.filters.brand=f.scope.brand;
 f.aggregate.className=f.history.filters.className=f.receipt.filters.className=f.scope.className;
 for(const row of f.history.points)if(row.business==='WHOLESALE'&&[1,12].includes(row.month)){
 row.selectedSales=140;row.totalSales=100;row.share=null;row.status='not-calculable';row.warnings=['Synthetic unreviewed share above 100%'];}
 return f;
}
function autoComplete(f,plans,selection,prepared=automaticSource(f,plans)){
 const draft=plans[gtcHistoryKey(f.scope)]??EMPTY_COLLECTION_DRAFT;
 return reduce(plans,{type:'complete-pending',scope:f.scope,prepared,selection,reviewedToken:preview(prepared,draft,selection).token});
}
function autoRun(f,plans={}){
 const p=automaticSource(f,plans),draft=plans[gtcHistoryKey(f.scope)]??EMPTY_COLLECTION_DRAFT,bridge=collectionEngineInputs(p,draft);
 return{prepared:p,draft,bridge,result:simulateInventory(bridge.context,bridge.inputs)};
}
function completeAnnualFixture(){
 const f=annualFixture();let plans=reduce({},{type:'opening',scope:f.scope,raw:'100'});
 plans=reduce(plans,{type:'zero-adjustments',scope:f.scope,enabled:true});
 plans=autoComplete(f,plans,select([1,12],'sales',['WHOLESALE']));
 plans=autoComplete(f,plans,select(Array.from({length:12},(_,i)=>i+1),'receipts'));
 const {bridge}=autoRun(f,plans);
 plans=reduce(plans,{type:'total',scope:f.scope,period:'2027-1',field:'sales',raw:'60',names,baseline:bridge.businessMonths['2027-1']});
 return{f,plans,...autoRun(f,plans)};
}
test('annual preparation protects all 46 automatic sales and four automatic receipts',()=>{
 const f=annualFixture(),p=automaticSource(f),snapshot=structuredClone(p);
 assert.equal(p.months.flatMap(r=>r.businesses).filter(r=>r.sales.status==='estimado').length,46);
 const review=preview(p,EMPTY_COLLECTION_DRAFT,select(Array.from({length:12},(_,i)=>i+1)));
 assert.equal(review.cells.length,2);assert.equal(review.protectedCells.length,46);
 assert.deepEqual(review.cells.map(r=>[r.month,r.name]),[[1,'WHOLESALE'],[12,'WHOLESALE']]);
 const plans=autoComplete(f,{},select(Array.from({length:12},(_,i)=>i+1)));
 const after=automaticSource(f,plans);
 for(let m=0;m<12;m++)for(let n=0;n<4;n++)if(snapshot.months[m].businesses[n].sales.value!==null)
 assert.deepEqual(after.months[m].businesses[n].sales,snapshot.months[m].businesses[n].sales);
 const incomes=preview(p,EMPTY_COLLECTION_DRAFT,select(Array.from({length:12},(_,i)=>i+1),'receipts'));
 assert.equal(incomes.cells.length,8);assert.equal(incomes.protectedCells.length,4);
});
test('one explicit receipt amount completes only selected pending months, preserving automatic and manual values',()=>{
 const f=annualFixture();let plans=reduce({},{type:'receipt',scope:f.scope,period:'2027-6',raw:'17'});
 const selection={...select([1,4,6,7],'receipts',[],'amount'),raw:'12.5'};
 plans=autoComplete(f,plans,selection);const p=automaticSource(f,plans);
 assert.equal(p.months[0].receipts.value,40);assert.equal(p.months[3].receipts.value,12.5);
 assert.equal(p.months[5].receipts.value,17);assert.equal(p.months[6].receipts.value,12.5);
 assert.equal(p.months[7].receipts.value,null);assert.match(p.months[3].receipts.origin,/Supuesto de escenario: ingreso manual/);
});
test('manual sales amount completes missing businesses without replacing model estimates or cost priorities',()=>{
 const f=annualFixture(),before=automaticSource(f);
 const plans=autoComplete(f,{}, {...select([1,12],'sales',names,'amount'),raw:'20'});
 const {prepared,result}=autoRun(f,plans);
 assert.equal(prepared.months[0].businesses[3].sales.value,20);assert.equal(result.months[0].sales,95);
 assert.equal(result.months[0].cost,47.5);
 assert.deepEqual(prepared.months[0].businesses[0].sales,before.months[0].businesses[0].sales);
 assert.equal(prepared.months[0].businesses[3].cost.status,'pendiente');
});
test('empty, negative, infinite and invalid batch amounts never change planning state',()=>{
 const f=annualFixture();
 for(const raw of ['', ' ', '-1','NaN','Infinity','oops'])assert.deepEqual(autoComplete(f,{}, {...select([4],'receipts',[],'amount'),raw}),{});
 assert.deepEqual(autoComplete(f,{}, {...select([],'receipts',[],'amount'),raw:'20'}),{});
 assert.deepEqual(autoComplete(f,{},select([4],'receipts',[],'activity')),{});
});
test('zero amount retains explicit scenario provenance and restoring recovers automatic, adopted or pending',()=>{
 const f=annualFixture();let plans=autoComplete(f,{}, {...select([4],'receipts',[],'amount'),raw:'0'});
 assert.equal(automaticSource(f,plans).months[3].receipts.value,0);
 assert.match(automaticSource(f,plans).months[3].receipts.origin,/Supuesto de escenario: sin ingresos adicionales/);
 plans=reduce(plans,{type:'reset-month',scope:f.scope,period:'2027-4'});
 assert.equal(automaticSource(f,plans).months[3].receipts.value,null);
 plans=reduce(plans,{type:'receipt',scope:f.scope,period:'2027-1',raw:'77'});
 plans=reduce(plans,{type:'reset-month',scope:f.scope,period:'2027-1'});
 assert.equal(automaticSource(f,plans).months[0].receipts.value,40);
 let adopted=apply(f);
 adopted=reduce(adopted,{type:'receipt',scope:f.scope,period:'2027-1',raw:'77'});
 adopted=reduce(adopted,{type:'reset-month',scope:f.scope,period:'2027-1'});
 assert.equal(automaticSource(f,adopted).months[0].receipts.status,'adoptado');
});
test('stale batch previews, repeated application and foreign identities cannot change a scenario',()=>{
 const f=annualFixture(),prepared=automaticSource(f),selection={...select([4],'receipts',[],'amount'),raw:'11'};
 const action={type:'complete-pending',scope:f.scope,prepared,selection,reviewedToken:preview(prepared,EMPTY_COLLECTION_DRAFT,selection).token};
 const plans=reduce({},action);assert.deepEqual(reduce(plans,action),plans);
 assert.deepEqual(reduce({},{...action,reviewedToken:'stale'}),{});
 assert.deepEqual(reduce({},{...action,scope:{...f.scope,collection:'"INVIERNO-2028"'}}),{});
 const changed=structuredClone(prepared);changed.months[3].receiptProposal.value=5;
 assert.deepEqual(reduce({},{...action,prepared:changed}),{});
});
test('an annual simulation is blocked until opening, adjustments, businesses and receipts are explicit',()=>{
 const f=annualFixture();let plans=autoComplete(f,{},select([1,12],'sales',['WHOLESALE']));
 plans=autoComplete(f,plans,select(Array.from({length:12},(_,i)=>i+1),'receipts'));
 assert.ok(autoRun(f,plans).result.months.every(r=>r.closing===null));
 plans=reduce(plans,{type:'opening',scope:f.scope,raw:'100'});
 assert.ok(autoRun(f,plans).result.months.every(r=>r.closing===null));
 plans=reduce(plans,{type:'zero-adjustments',scope:f.scope,enabled:true});
 assert.ok(autoRun(f,plans).result.months.every(r=>r.closing!==null));
 plans=reduce(plans,{type:'receipt',scope:f.scope,period:'2027-4',raw:''});
 const rows=autoRun(f,plans).result.months;assert.notEqual(rows[2].closing,null);
 assert.ok(rows.slice(3).every(r=>r.closing===null));assert.equal(summarizePlan(rows,2027).closing,null);
});
test('complete annual evidence comes directly from the existing engine with twelve continuous monthly balances',()=>{
 const {result,bridge,prepared}=completeAnnualFixture(),rows=result.months;
 assert.equal(rows.length,12);assert.equal(bridge.inputs.localPlan,undefined);
 for(let i=0;i<12;i++){
 const r=rows[i];assert.notEqual(r.closing,null);
 assert.ok(Math.abs(r.opening+r.receipts+r.adjustments-r.cost-r.closing)<1e-9);
 if(i)assert.equal(r.opening,rows[i-1].closing);
 }
 assert.equal(rows[0].sales,60);assert.equal(rows[0].margin,50);assert.equal(rows[0].cost,30);
 assert.equal(rows[0].closing,110);assert.equal(rows[1].opening,110);
 assert.equal(rows[11].closing,-367.5);
 assert.equal(calculateAnnual({rule:'sum',values:rows.map(r=>({month:r.month,value:r.sales}))}).value,1135);
 assert.equal(calculateSemester({rule:'sum',values:rows.map(r=>({month:r.month,value:r.sales}))},1).value,560);
 assert.equal(calculateSemester({rule:'sum',values:rows.map(r=>({month:r.month,value:r.sales}))},2).value,575);
 if(process.env.GTC_ANNUAL_SIMULATION_EVIDENCE==='1')console.log('ANNUAL_EVIDENCE:'+JSON.stringify(rows.map((r,i)=>({
 month:r.month,sales:r.sales,margin:r.margin,cost:r.cost,opening:r.opening,receipts:r.receipts,adjustments:r.adjustments,closing:r.closing,
 receiptOrigin:prepared.months[i].receipts.status,salesOrigin:i===0?'manual':i===11?'automatic + explicit WHOLESALE zero':'automatic'}))));
});
test('opening zero, clearing, batch decisions and adjustment approval stay isolated per collection',()=>{
 const {f,plans}=completeAnnualFixture(),before=structuredClone(plans),other={...f,scope:{...f.scope,collection:'"INVIERNO-2028"'}};
 let next=autoComplete(other,plans,{...select([4],'receipts',[],'amount'),raw:'22'});
 next=reduce(next,{type:'opening',scope:other.scope,raw:'0'});next=reduce(next,{type:'zero-adjustments',scope:other.scope,enabled:true});
 assert.deepEqual(next[gtcHistoryKey(f.scope)],before[gtcHistoryKey(f.scope)]);
 assert.equal(automaticSource(other,next).opening.value,0);
 next=reduce(next,{type:'opening',scope:other.scope,raw:''});assert.equal(automaticSource(other,next).opening.value,null);
});
test('annual UI groups existing controls and reuses preview/action rather than adding a calculator',()=>{
 const ui=readFileSync(new URL('../proyecciones/flujo-inventario-gtc-proyecciones.tsx',import.meta.url),'utf8');
 const completion=readFileSync(new URL('./collection-pending-completion.tsx',import.meta.url),'utf8');
 assert.match(ui,/Preparación avanzada/);assert.match(ui,/Estado de simulación anual/);
 assert.equal((ui.match(/Stock inicial planificado — Enero/g)||[]).length,1);
 assert.equal((ui.match(/Planificar sin ajustes futuros/g)||[]).length,1);
 assert.match(completion,/Importe manual para pendientes/);assert.match(completion,/Seleccionar meses pendientes/);
 assert.ok(!completion.includes('simulateInventory'));assert.ok(!completion.includes('fetch('));
});
