import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {registerHooks} from 'node:module';
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith('.')&&c.parentURL){const u=new URL(s+'.ts',c.parentURL);if(existsSync(u))return{url:u.href,shortCircuit:true};}throw e;}}});
const {distributeCollectionReceipts:distribute,selectedReceiptAllocation:selected,receiptTargetCollection:target,RECEIPT_TOLERANCE,parseReceiptCompositionFilters:parse,receiptCompositionParams:params}=await import('./receipt-distribution.ts');
const {RECEIPTS_TABLE}=await import('./collection-receipts.ts');
const {gtcHistoryKey}=await import('./gtc-history-model.ts');
const {collectionPlanningReducer:reduce,collectionAssumptions,collectionEngineInputs,EMPTY_COLLECTION_DRAFT,collectionGenerationPreview}=await import('./collection-planning-state.ts');
const {prepareCollectionPlanningSource:prepare}=await import('./planning-source-adapter.ts');
const {simulateInventory}=await import('./projection-model.ts');
const scope={brand:'CATERPILLAR',className:'CALZADO',year:2027,collection:'"INVIERNO-2027"',gender:'__GTC_ALL__',type:'__GTC_ALL__'};
const observations=[[2026,1,'INVIERNO2026',3037.729128201599],[2026,2,'INVIERNO2026',1155.9806605957],
[2026,3,'INVIERNO2026',688.7049483024],[2025,4,'INVIERNO2025',571.0096625234999],[2026,5,'INVIERNO2026',107.7172863557],
[2026,6,'VERANO2026',882.8874481751999],[2026,7,'VERANO2026',987.0808327876],[2026,8,'VERANO2026',89.16767890599999],
[2026,9,'VERANO2026',922.0214975303998],[2025,10,'VERANO2025',591.5092176784999],
[2025,11,'INVIERNO2026',270.30762845280003],[2025,11,'VERANO2025',546.0004461747001],[2025,12,'INVIERNO2026',227.55973232400004]];
function fixture(){
 const refs=Object.fromEntries(Array.from({length:12},(_,i)=>{const rows=observations.filter(r=>r[1]===i+1);return[i+1,{year:rows[0][0],month:i+1,value:rows.reduce((s,r)=>s+r[3],0)}]}));
 const aggregate={...scope,ready:true,error:null,origin:'V1 replay fixture from previously checked financial periods',sourceVersion:'financial-v1',
 receiptHistoryVersion:'history-v1',receiptReferences:refs,receiptScenarioId:'saved-2026-scenario',scenario:'2027_E',hasLocalEdits:false,
 rows:Array.from({length:12},(_,i)=>({year:2027,month:i+1,receipts:refs[i+1].value,sales:60,receiptsOrigin:'V1 reference '+refs[i+1].year})),
 businesses:Object.fromEntries(Array.from({length:12},(_,i)=>['2027-'+(i+1),[{name:'BUSINESS',sales:60,cost:30,margin:50}]]))};
 const composition={source:'bigquery',kind:'receipt-composition',table:RECEIPTS_TABLE,sourceModifiedAt:'2026-11-03T15:03:24.372Z',historyVersion:'history-v1',
 filters:{brand:scope.brand,className:scope.className,periods:Object.values(refs).map(({year,month})=>({year,month}))},
 rows:observations.map(([year,month,collection,value])=>({year,month,collection,value,records:1,invalid:0,negative:0})),
 fetchedAt:'2026-11-16T00:00:00Z',expiresAt:'2099-01-01T00:00:00Z',estimatedBytes:1,billedBytes:1,warnings:[]};
 return{aggregate,composition};
}
test('January, April, June and future November/December use V1 reference periods and equal-age cohorts',()=>{
 const f=fixture(),d=distribute(f.aggregate,f.composition,{});
 assert.equal(selected(d,scope.collection,1).value,3037.729128201599);
 assert.equal(selected(d,scope.collection,4).value,571.0096625234999);
 assert.equal(selected(d,scope.collection,6).value,0);
 assert.equal(selected(d,scope.collection,11).value,0);assert.equal(selected(d,scope.collection,12).value,0);
 assert.equal(selected(d,'"INVIERNO-2028"',11).value,270.30762845280003);
 assert.equal(selected(d,'"VERANO-2027"',11).value,546.0004461747001);
 for(const m of d.months)assert.ok(Math.abs(m.total-m.allocations.reduce((s,a)=>s+a.amount,0)-m.residual)<RECEIPT_TOLERANCE);
 assert.equal(RECEIPT_TOLERANCE,1e-6);
});
test('effective V1 edits scale amounts, never replace the edited total with history',()=>{
 const f=fixture();f.aggregate.rows[3].receipts=700;
 const d=distribute(f.aggregate,f.composition,{});
 assert.equal(selected(d,scope.collection,4).value,700);assert.equal(d.months[3].total,700);
});
test('manual decisions consume residual, preserve other assignments and expose over-allocation without negative residuals',()=>{
 const f=fixture();let drafts=reduce({},{type:'receipt',scope,period:'2027-4',raw:'500'});
 let d=distribute(f.aggregate,f.composition,drafts);
 assert.equal(selected(d,scope.collection,4).value,500);assert.ok(Math.abs(d.months[3].residual-71.0096625234999)<1e-6);
 drafts=reduce(drafts,{type:'receipt',scope,period:'2027-4',raw:'700'});d=distribute(f.aggregate,f.composition,drafts);
 assert.equal(selected(d,scope.collection,4).value,700);assert.equal(d.months[3].residual,0);
 assert.equal(d.months[3].status,'exceeded');assert.ok(d.months[3].difference<0);
 assert.deepEqual(d.months[5].allocations,distribute(f.aggregate,f.composition,{}).months[5].allocations);
});
test('null, unknown and reclassified categories remain residual; a missing allocation is not a historical zero',()=>{
 const f=fixture();f.composition.rows[0].collection=null;
 let d=distribute(f.aggregate,f.composition,{});assert.equal(selected(d,scope.collection,1).value,null);
 assert.equal(d.months[0].residual,f.aggregate.rows[0].receipts);
 f.composition.rows[0].collection='COLEGIO2006';d=distribute(f.aggregate,f.composition,{});
 assert.equal(d.months[0].allocations.length,0);assert.ok(d.months[0].residual>0);
 assert.equal(target('INVIERNO2026',2025,2027),'INVIERNO-2028');
 assert.equal(target('VERANO2025',2026,2027),'VERANO-2026'); // January of the following summer year.
 assert.equal(target('COLEGIO2025',2025,2027),'COLEGIO-2027');assert.equal(target('CORE',2025,2027),null);
});
test('duplicates, negatives, source changes and mismatched reference totals block automatic assignments',()=>{
 for(const mutate of [
 f=>f.composition.rows.push({...f.composition.rows[0]}),
 f=>f.composition.rows[0].records=2,
 f=>f.composition.rows[0].negative=1,
 f=>f.composition.rows[0].value=-10,
 f=>f.composition.rows[0].value+=1,
 f=>f.composition.historyVersion='changed',
 f=>f.composition.filters.brand='OTHER',
 f=>f.aggregate.receiptReferences[1].month=2,
 ]){
 const f=fixture();mutate(f);const d=distribute(f.aggregate,f.composition,{});
 assert.equal(selected(d,scope.collection,1).value,null);assert.equal(d.months[0].residual,f.aggregate.rows[0].receipts);
 }
});
test('zero aggregate, zero participation, missing basis and an explicit manual blank have different meanings',()=>{
 const f=fixture();f.aggregate.rows[0].receipts=0;
 let d=distribute(f.aggregate,f.composition,{});assert.equal(selected(d,scope.collection,1).value,0);
 assert.equal(selected(d,scope.collection,6).value,0);assert.equal(selected(d,scope.collection,6).row.reference.year,2026);
 d=distribute(f.aggregate,null,{});assert.equal(selected(d,scope.collection,6).value,null);
 const drafts=reduce({},{type:'receipt',scope,period:'2027-6',raw:''});d=distribute(f.aggregate,f.composition,drafts);
 assert.equal(selected(d,scope.collection,6).value,null);assert.equal(d.months[5].status,'residual');
});
test('distribution is order independent, aliases do not duplicate assignments, and foreign scopes do not reserve funds',()=>{
 const f=fixture(),before=structuredClone(f),empty=distribute(f.aggregate,f.composition,{});
 const draft=reduce({},{type:'receipt',scope:{...scope,brand:'OTHER'},period:'2027-4',raw:'20'});
 assert.deepEqual(distribute(f.aggregate,f.composition,draft),empty);
 f.composition.rows.reverse();assert.deepEqual(distribute(f.aggregate,f.composition,{}).months,empty.months);
 assert.equal(selected(empty,'"INVIERNO2027"',4).value,selected(empty,scope.collection,4).value);
 assert.deepEqual(before.aggregate,f.aggregate);
});
test('new receipt amounts feed the original business and inventory engine with no change to its equations',()=>{
 const f=fixture();f.aggregate.rows[0].receipts=40;
 let plans=reduce({},{type:'opening',scope,raw:'100'});
 plans=reduce(plans,{type:'zero-adjustments',scope,enabled:true});
 for(let month=1;month<=12;month++)for(const [field,raw]of[['sales','60'],['margin','50']])
 plans=reduce(plans,{type:'business',scope,period:'2027-'+month,name:'BUSINESS',field,raw,names:['BUSINESS']});
 const get=()=>prepare({scope,aggregate:f.aggregate,participations:null,mappings:[],quality:null,
 receiptDistribution:distribute(f.aggregate,f.composition,plans),automaticReceipts:true,adopted:collectionAssumptions(scope,plans[gtcHistoryKey(scope)])});
 let p=get(),g=collectionGenerationPreview(p,plans[gtcHistoryKey(scope)]);
 plans=reduce(plans,{type:'generate-annual',scope,prepared:p,reviewedToken:g.token});p=get();
 const bridge=collectionEngineInputs(p,plans[gtcHistoryKey(scope)]),rows=simulateInventory(bridge.context,bridge.inputs).months;
 assert.equal(rows[0].receipts,40);assert.equal(rows[0].cost,30);assert.equal(rows[0].closing,110);assert.equal(rows[1].opening,110);
 assert.equal(rows.filter(r=>r.closing!==null).length,12);
 assert.equal(p.months[3].receipts.value,571.0096625234999);
 const before=rows.slice(0,3);plans=reduce(plans,{type:'receipt',scope,period:'2027-4',raw:'700'});p=get();
 const changed=collectionEngineInputs(p,plans[gtcHistoryKey(scope)]),after=simulateInventory(changed.context,changed.inputs).months;
 assert.deepEqual(after.slice(0,3),before);assert.notEqual(after[11].closing,rows[11].closing);
 plans=reduce(plans,{type:'reset-month',scope,period:'2027-4'});assert.equal(get().months[3].receipts.value,571.0096625234999);
});
test('composition transport accepts only explicit valid periods and excludes unsupported dimensions',()=>{
 const f=fixture().composition.filters;assert.deepEqual(parse(params(f)),{...f,periods:[...f.periods].sort((a,b)=>a.year-b.year||a.month-b.month)});
 for(const key of ['genero','tipo','coleccion']){const p=params(f);p.set(key,'X');assert.equal(parse(p),null);}
 const p=params(f);p.set('periodos','2026-01,2026-01');assert.equal(parse(p),null);
});

test('prior adopted receipts retain priority and become explicit reservations in the joint distribution',()=>{
 const f=fixture(),draft={...EMPTY_COLLECTION_DRAFT,months:{'2027-4':{receiptBase:{value:500,status:'adoptado',origin:'Previously accepted reference'}}}};
 const plans={[gtcHistoryKey(scope)]:draft},d=distribute(f.aggregate,f.composition,plans);
 const p=prepare({scope,aggregate:f.aggregate,participations:null,mappings:[],quality:null,automaticReceipts:true,
  receiptDistribution:d,adopted:collectionAssumptions(scope,draft)});
 assert.equal(p.months[3].receipts.value,500);assert.equal(p.months[3].receipts.status,'adoptado');
 assert.ok(Math.abs(d.months[3].residual-71.0096625234999)<1e-6);
});
test('manual aliases cannot reserve the same cohort twice and unknown selected categories stay unassigned',()=>{
 const f=fixture();let plans=reduce({},{type:'receipt',scope,period:'2027-4',raw:'20'});
 plans=reduce(plans,{type:'receipt',scope:{...scope,collection:'"INVIERNO2027"'},period:'2027-4',raw:'30'});
 const d=distribute(f.aggregate,f.composition,plans);
 assert.equal(d.months[3].allocations.length,0);assert.equal(d.months[3].status,'residual');
 assert.equal(d.months[3].residual,f.aggregate.rows[3].receipts);
 assert.equal(selected(distribute(f.aggregate,f.composition,{}),'"UNKNOWN"',4).value,null);
});
test('a newer April row cannot replace the historical period already chosen by V1',()=>{
 const f=fixture();f.composition.rows.push({year:2026,month:4,collection:'INVIERNO2026',value:999,records:1,invalid:0,negative:0});
 const d=distribute(f.aggregate,f.composition,{});
 assert.equal(d.months[3].reference.year,2025);assert.equal(selected(d,scope.collection,4).value,571.0096625234999);
});
