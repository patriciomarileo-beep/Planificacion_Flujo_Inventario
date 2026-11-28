import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {registerHooks} from 'node:module';
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith('.')&&c.parentURL){const u=new URL(s+'.ts',c.parentURL);if(existsSync(u))return{url:u.href,shortCircuit:true};}throw e;}}});
const {distributeCollectionCommercial:distribute,selectedCommercialAllocation:selected,COMMERCIAL_TOLERANCE,COMMERCIAL_TABLE,commercialTargetCollection:target}=await import('./commercial-distribution.ts');
const {prepareCollectionPlanningSource:prepare}=await import('./planning-source-adapter.ts');
const {collectionPlanningReducer:reduce,collectionAssumptions,collectionEngineInputs,EMPTY_COLLECTION_DRAFT,collectionAnnualPlanPreview}=await import('./collection-planning-state.ts');
const {simulateInventory}=await import('./projection-model.ts');
const {gtcHistoryKey}=await import('./gtc-history-model.ts');
const all='__GTC_ALL__',names=['BRICK & LIFE','ECOMMERCE','MARKETPLACE','WHOLESALE'];
const scope={brand:'BRAND',className:'SHOES',year:2027,collection:'"INVIERNO-2027"',gender:all,type:all};
function fixture(){
 const aggregate={...scope,ready:true,error:null,sourceVersion:'toolbox-v1',scenario:'2027_E',hasLocalEdits:false,origin:'Toolbox effective including saved/manual priority',
 rows:Array.from({length:12},(_,i)=>({year:2027,month:i+1,sales:1000,cost:400.123456,receipts:40,opening:100,closing:null})),
 businesses:Object.fromEntries(Array.from({length:12},(_,i)=>['2027-'+(i+1),names.map((name,j)=>({name,sales:(j+1)*100,cost:(j+1)*40.0123456,margin:50}))]))};
 const composition={source:'bigquery',kind:'commercial-composition',table:COMMERCIAL_TABLE,
 filters:{...scope,year:2026,collection:all},sourceModifiedAt:'2026-11-01T00:00:00Z',expiresAt:'2099-01-01T00:00:00Z',
 snapshotTime:'2026-11-01T00:00:00Z',fetchedAt:'2026-11-01T00:00:00Z',estimatedBytes:1,billedBytes:1,
 rows:Array.from({length:12},(_,i)=>names.flatMap(name=>[['INVIERNO2026',60],['VERANO-2026',30],[null,10]].map(([collection,sales])=>({
 year:2026,month:i+1,business:name==='BRICK & LIFE'?'BRICK & MORTAR':name,collection,sales,records:12,invalidSales:0})))).flat()};
 return{aggregate,composition};
}
function prepared(f,drafts={}){
 const draft=drafts[gtcHistoryKey(scope)]??EMPTY_COLLECTION_DRAFT;
 return prepare({scope,aggregate:f.aggregate,participations:null,mappings:[],quality:null,adopted:collectionAssumptions(scope,draft),
 commercialDistribution:distribute(f.aggregate,[f.composition],drafts)});
}
function balance(d){for(const p of d.points){for(const[field,residual,difference]of[['sales','residualSales','salesDifference'],['cost','residualCost','costDifference']]){
 assert.ok(Math.abs(p[field]-p.allocations.reduce((s,a)=>s+a[field],0)-p[residual]-p[difference])<=COMMERCIAL_TOLERANCE);
 }}}
for(const name of names)test(name+' receives joint sales and actual effective cost; shared margin is explicit',()=>{
 const f=fixture(),d=distribute(f.aggregate,[f.composition],{}),p=selected(d,scope.collection,1,name),index=names.indexOf(name);
 assert.equal(p.sales,(index+1)*60);assert.equal(p.cost,(index+1)*40.0123456*.6);
 assert.match(p.item.origin,/costo efectivo comparten ponderación/);balance(d);
});
test('all monthly business totals and annual controls preserve V1 with one CLP tolerance and unknown residual',()=>{
 const f=fixture(),d=distribute(f.aggregate,[f.composition],{});balance(d);assert.equal(COMMERCIAL_TOLERANCE,1e-6);
 for(const month of d.monthly){assert.equal(month.sales,1000);assert.ok(Math.abs(month.cost-400.123456)<1e-9);}
 const january=d.points.filter(p=>p.month===1);assert.ok(Math.abs(january.reduce((s,p)=>s+p.residualSales,0)-100)<1e-8);
 assert.equal(d.monthly.reduce((s,m)=>s+m.sales,0),12000);
});
test('cohort normalization preserves residual and anticipated ages, summer year crossing and raw year identity',()=>{
 assert.equal(target('INVIERNO2025',2026,2027),'INVIERNO-2026');assert.equal(target('INVIERNO-2027',2026,2027),'INVIERNO-2028');
 assert.equal(target('VERANO 2025',2026,2027),'VERANO-2026');assert.equal(target('FUTURAS',2026,2027),null);assert.equal(target('COLEGIO2006',2026,2027),null);
});
test('missing evidence stays pending and full source totals remain residual; absence is not zero',()=>{
 const f=fixture(),d=distribute(f.aggregate,[],{});assert.equal(selected(d,scope.collection,1,names[0]).sales,null);
 assert.equal(d.points[0].residualSales,100);assert.equal(d.points[0].residualCost,40.0123456);balance(d);
});
test('no automatic independent phase estimates: warned periods can only use same month of an older common frame',()=>{
 const f=fixture(),older=structuredClone(f.composition);older.filters.year=2025;
 for(const row of older.rows){row.year=2025;if(row.collection)row.collection=row.collection.replace('2026','2025');}
 const d=distribute(f.aggregate,[f.composition,older],{});
 assert.equal(d.points.find(p=>p.month===9).referenceYear,2025);assert.equal(d.points[0].referenceYear,2026);
 assert.equal(d.points.find(p=>p.month===12).referenceYear,2026);
});
test('aggregate sales and direct cost edits scale the same joint weights and change scenario identity',()=>{
 const f=fixture(),before=distribute(f.aggregate,[f.composition],{});
 f.aggregate.businesses['2027-1'][0].sales=120;f.aggregate.rows[0].sales=1020;
 f.aggregate.businesses['2027-1'][0].cost=31;f.aggregate.rows[0].cost+=31-40.0123456;
 const after=distribute(f.aggregate,[f.composition],{});assert.equal(selected(after,scope.collection,1,names[0]).sales,72);
 assert.equal(selected(after,scope.collection,1,names[0]).cost,31*.6);assert.notEqual(before.id,after.id);balance(after);
});
test('manual collection sale keeps priority and uses original sale-edit cost while other cohorts stay intact',()=>{
 const f=fixture();let drafts=reduce({},{type:'business',scope,period:'2027-1',name:names[0],field:'sales',raw:'50',names,
 baseline:collectionEngineInputs(prepared(f),EMPTY_COLLECTION_DRAFT).businessMonths['2027-1']});
 const d=distribute(f.aggregate,[f.composition],drafts),p=selected(d,scope.collection,1,names[0]);assert.equal(p.sales,50);
 assert.ok(Math.abs(p.cost-50*(40.0123456/100))<1e-9);
 assert.equal(d.points[0].allocations.find(a=>a.collection==='VERANO-2027').sales,30);balance(d);
 assert.equal(prepared(f,drafts).months[0].businesses[0].sales.status,'manual');
 drafts=reduce(drafts,{type:'reset-month',scope,period:'2027-1'});assert.equal(selected(distribute(f.aggregate,[f.composition],drafts),scope.collection,1,names[0]).sales,60);
});
test('manual cost or margin keep original financial priorities and explicitly expose oversubscription',()=>{
 const f=fixture(),baseline=collectionEngineInputs(prepared(f),EMPTY_COLLECTION_DRAFT).businessMonths['2027-1'];
 for(const[field,raw]of[['cost','100'],['margin','80']]){
 const drafts=reduce({},{type:'business',scope,period:'2027-1',name:names[0],field,raw,names,baseline});
 const d=distribute(f.aggregate,[f.composition],drafts),p=selected(d,scope.collection,1,names[0]);
 if(field==='cost'){assert.equal(p.cost,100);assert.equal(p.point.residualCost,0);assert.equal(p.point.status,'discrepant');assert.ok(p.point.costDifference<0);}
 else assert.ok(Math.abs(p.cost-12)<1e-9);balance(d);
 }
});
test('net returns, alias duplicates and simultaneous BRICK aliases never form fabricated positive shares',()=>{
 for(const change of ['negative','duplicate','brick']){const f=fixture();
 if(change==='negative')f.composition.rows[0].sales=-1;
 if(change==='duplicate')f.composition.rows.push({...f.composition.rows[0],collection:'INVIERNO-2026'});
 if(change==='brick')f.composition.rows.push({...f.composition.rows[0],business:'BRICK & LIFE'});
 const d=distribute(f.aggregate,[f.composition],{});assert.equal(selected(d,scope.collection,1,names[0]).sales,null);assert.equal(d.points[0].residualSales,100);balance(d);}
});
test('signed financial cost and cost without sales remain exactly the source values, no forced margin or ABS',()=>{
 for(const sale of [0,100]){const f=fixture();f.aggregate.businesses['2027-1'][0].sales=sale;f.aggregate.rows[0].sales=900+sale;
 f.aggregate.businesses['2027-1'][0].cost=-5;f.aggregate.rows[0].cost=360.1111104-5;
 const p=prepared(f),b=collectionEngineInputs(p,EMPTY_COLLECTION_DRAFT);assert.equal(b.businessMonths['2027-1'][0].cost,-3);
 assert.equal(b.businessMonths['2027-1'][0].sales,sale*.6);assert.equal(b.businessMonths['2027-1'][0].margin,sale===0?null:105);balance(distribute(f.aggregate,[f.composition],{}));}
});
test('different source versions or financial scope invalidate basis, collection order never changes a joint distribution',()=>{
 const f=fixture(),d=distribute(f.aggregate,[f.composition],{});selected(d,'"VERANO-2027"',1,names[0]);assert.deepEqual(d,distribute(f.aggregate,[f.composition],{}));
 const foreign=structuredClone(f.composition);foreign.filters.brand='OTHER';assert.equal(selected(distribute(f.aggregate,[foreign],{}),scope.collection,1,names[0]).sales,null);
 const older=structuredClone(f.composition);older.filters.year=2025;older.sourceModifiedAt='2026-11-02T00:00:00Z';older.rows.forEach(r=>r.year=2025);
 assert.equal(selected(distribute(f.aggregate,[f.composition,older],{}),scope.collection,1,names[0]).sales,null);
});
test('same engine preserves exact Toolbox cost, 12-month continuity, April edits, restore and half-year completeness',()=>{
 const f=fixture(); // Synthetic evidence only; no claims about real historical shares.
 const draft={...EMPTY_COLLECTION_DRAFT,opening:'100',zeroAdjustments:true};let drafts={[gtcHistoryKey(scope)]:draft};
 const run=()=>{const p=prepared(f,drafts);for(const m of p.months)m.receipts={...m.receipts,value:40,status:'adoptado'};
 const b=collectionEngineInputs(p,drafts[gtcHistoryKey(scope)]);return {b,rows:simulateInventory(b.context,b.inputs).months};};
 // September is flagged; explicitly fill missing business amounts only through existing generation decisions.
 f.composition.rows=f.composition.rows.filter(r=>r.month!==9);f.composition.filters.year=2024;f.composition.rows.forEach(r=>{r.year=2024;if(r.collection)r.collection=r.collection.replace('2026','2024')});
 // December 2024 is valid; create September evidence in this unflagged frame.
 f.composition.rows.push(...f.composition.rows.filter(r=>r.month===8).map(r=>({...r,month:9})));
 const before=run();assert.equal(before.rows.filter(r=>r.closing!==null).length,12);
 for(let i=0;i<12;i++){const r=before.rows[i];assert.ok(Math.abs(r.opening+r.receipts+r.adjustments-r.cost-r.closing)<=COMMERCIAL_TOLERANCE);
 if(i)assert.equal(r.opening,before.rows[i-1].closing);assert.ok(Math.abs(r.cost-240.0740736)<1e-7);}
 drafts=reduce(drafts,{type:'receipt',scope,period:'2027-4',raw:'50'}); // actual adapter receipt priority remains H11's responsibility
 const p=prepared(f,drafts);for(const m of p.months)if(m.month!==4)m.receipts={...m.receipts,value:40,status:'adoptado'};
 const b=collectionEngineInputs(p,drafts[gtcHistoryKey(scope)]),after=simulateInventory(b.context,b.inputs).months;
 for(let i=0;i<3;i++)assert.deepEqual(after[i],before.rows[i]);for(let i=3;i<12;i++)assert.ok(Math.abs(after[i].closing-before.rows[i].closing-10)<1e-6);
});

test('generated zero assumptions remain editable fallback only when distribution has no usable evidence',()=>{
 const f=fixture();f.composition.rows=[];
 const draft={...EMPTY_COLLECTION_DRAFT,opening:'100',zeroAdjustments:true,months:Object.fromEntries(Array.from({length:12},(_,i)=>['2027-'+(i+1),{
 simulationBase:{receipts:{value:0,status:'supuesto',origin:'Explicit generation'},businesses:names.map(name=>({name,sales:{value:0,status:'supuesto',origin:'No activity modelled'},cost:{value:0,status:'supuesto',origin:'Cost of explicit zero sale'}}))}}]))};
 let drafts={[gtcHistoryKey(scope)]:draft};const p=prepared(f,drafts),bridge=collectionEngineInputs(p,draft);
 assert.equal(p.months[0].businesses[0].sales.status,'supuesto');assert.equal(simulateInventory(bridge.context,bridge.inputs).months.filter(m=>m.closing!==null).length,12);
 assert.equal(distribute(f.aggregate,[],drafts).points[0].residualSales,100);
});
test('a manual blank remains unknown and an independently known manual sale still exposes a sale excess',()=>{
 const f=fixture(),baseline=collectionEngineInputs(prepared(f),EMPTY_COLLECTION_DRAFT).businessMonths['2027-1'];
 let drafts=reduce({},{type:'business',scope,period:'2027-1',name:names[0],field:'sales',raw:'200',names,baseline});
 drafts=reduce(drafts,{type:'business',scope,period:'2027-1',name:names[0],field:'cost',raw:'',names,baseline});
 const d=distribute(f.aggregate,[f.composition],drafts),p=selected(d,scope.collection,1,names[0]);
 assert.equal(p.sales,200);assert.equal(p.cost,null);assert.equal(p.point.residualSales,0);assert.ok(p.point.salesDifference<0);
 assert.equal(p.point.residualCost,null);assert.equal(p.point.costDifference,null);
});


function olderFrame(composition){
 const older=structuredClone(composition);older.filters.year=2025;
 older.rows.forEach(r=>{r.year=2025;if(r.collection)r.collection=r.collection.replace('2026','2025');});
 return older;
}
function januaryPoint(d){return d.points.find(p=>p.month===1&&p.name===names[0]);}
test('eligible latest complete frame retains precedence over a valid older composition',()=>{
 const f=fixture(),older=olderFrame(f.composition);older.rows[0].sales=20;
 const d=distribute(f.aggregate,[older,f.composition],{}),p=januaryPoint(d);
 assert.equal(p.referenceYear,2026);assert.equal(p.allocations[0].sales,60);
 assert.match(p.allocations[0].origin,/Referencia principal elegible/);balance(d);
});
test('negative latest frame falls back as a whole: denominator, all cohorts, costs and provenance use only older frame',()=>{
 const f=fixture(),older=olderFrame(f.composition);f.composition.rows[1].sales=-1;
 older.rows[0].sales=20;older.rows[1].sales=60;
 const original=structuredClone([f.composition,older]),d=distribute(f.aggregate,[f.composition,older],{}),p=januaryPoint(d);
 assert.equal(p.referenceYear,2025);assert.equal(p.allocations[0].sales,100*20/90);
 assert.ok(Math.abs(p.allocations[1].sales-100*60/90)<=COMMERCIAL_TOLERANCE);assert.ok(Math.abs(p.residualSales-100*10/90)<=COMMERCIAL_TOLERANCE);
 assert.ok(Math.abs(p.allocations[0].cost-40.0123456*20/90)<1e-10);
 assert.match(p.allocations[0].origin,/Referencia 1\/2025.*Referencia alternativa elegible.*2026\/1.*negativas/);
 assert.equal(p.allocations[0].collection,'INVIERNO-2027');
 assert.deepEqual([f.composition,older],original);balance(d);
});
test('all negative candidates remain unassigned and no returns are removed from source',()=>{
 const f=fixture(),older=olderFrame(f.composition);f.composition.rows[1].sales=-1;older.rows[1].sales=-2;
 const p=januaryPoint(distribute(f.aggregate,[f.composition,older],{}));
 assert.deepEqual(p.allocations,[]);assert.equal(p.residualSales,100);assert.equal(p.residualCost,40.0123456);
 assert.equal(p.warnings.filter(w=>w.includes('negativas')).length,2);assert.equal(f.composition.rows[1].sales,-1);
});
test('empty or nonpositive complete denominator can use the next eligible same-month frame',()=>{
 for(const missing of [true,false]){
  const f=fixture(),older=olderFrame(f.composition);
  if(missing)f.composition.rows=f.composition.rows.filter(r=>!(r.month===1&&r.business==='BRICK & MORTAR'));
  else f.composition.rows.filter(r=>r.month===1&&r.business==='BRICK & MORTAR').forEach(r=>r.sales=0);
  const d=distribute(f.aggregate,[f.composition,older],{}),p=januaryPoint(d);
  assert.equal(p.referenceYear,2025);assert.equal(p.allocations[0].sales,60);
  assert.match(p.allocations[0].origin,missing?/sin filas/:/denominador histórico no positivo/);balance(d);
 }
});
test('ambiguous identity, invalid numeric data, duplicate aliases and overflow block integrity even with a usable older frame',()=>{
 for(const failure of ['brick','duplicate','invalid','null','overflow']){
  const f=fixture(),older=olderFrame(f.composition);
  if(failure==='brick')f.composition.rows.push({...f.composition.rows[0],business:'BRICK & LIFE'});
  if(failure==='duplicate')f.composition.rows.push({...f.composition.rows[0],collection:'INVIERNO-2026'});
  if(failure==='invalid')f.composition.rows[0].invalidSales=1;
  if(failure==='null')f.composition.rows[0].sales=null;
  if(failure==='overflow')f.composition.rows.filter(r=>r.month===1&&r.business==='BRICK & MORTAR').forEach(r=>r.sales=Number.MAX_VALUE);
  const d=distribute(f.aggregate,[f.composition,older],{}),p=januaryPoint(d);
  assert.equal(p.referenceYear,2026,failure);assert.equal(p.allocations.length,0,failure);
  assert.equal(p.residualSales,100);assert.match(p.warnings.join(' '),/integridad/);balance(d);
 }
});
test('fallback keeps residual and future cohorts at their actual relative ages instead of moving everything to the selected collection',()=>{
 const f=fixture(),older=olderFrame(f.composition);f.composition.rows[1].sales=-1;
 older.rows[0].collection='INVIERNO2024';older.rows[1].collection='INVIERNO2026';
 const d=distribute(f.aggregate,[f.composition,older],{}),p=januaryPoint(d);
 assert.equal(p.allocations[0].collection,'INVIERNO-2026');assert.equal(p.allocations[1].collection,'INVIERNO-2028');
 assert.equal(p.residualSales,10);balance(d);
});
test('fallback preserves explicit decisions and restores the current alternative base, with excess exposed',()=>{
 const f=fixture(),older=olderFrame(f.composition);f.composition.rows[1].sales=-1;
 let drafts=reduce({},{type:'business',scope,period:'2027-1',name:names[0],field:'sales',raw:'95',names,
  baseline:collectionEngineInputs(prepared(f),EMPTY_COLLECTION_DRAFT).businessMonths['2027-1']});
 let d=distribute(f.aggregate,[f.composition,older],drafts),p=januaryPoint(d);
 assert.equal(selected(d,scope.collection,1,names[0]).sales,95);assert.equal(p.allocations.find(a=>a.collection==='VERANO-2027').sales,30);
 assert.equal(p.residualSales,0);assert.equal(p.status,'discrepant');assert.equal(p.salesDifference,-25);
 drafts=reduce(drafts,{type:'reset-month',scope,period:'2027-1'});
 d=distribute(f.aggregate,[f.composition,older],drafts);assert.equal(selected(d,scope.collection,1,names[0]).sales,60);balance(d);
});
test('fallback follows effective aggregate versions and edited amounts without reusing previous allocations',()=>{
 const f=fixture(),older=olderFrame(f.composition);f.composition.rows[1].sales=-1;
 const before=distribute(f.aggregate,[f.composition,older],{});
 f.aggregate.sourceVersion='new-plan-version';f.aggregate.businesses['2027-1'][0].sales=200;
 f.aggregate.rows[0].sales=1100;f.aggregate.businesses['2027-1'][0].cost=80;f.aggregate.rows[0].cost+=80-40.0123456;
 const after=distribute(f.aggregate,[f.composition,older],{});
 assert.notEqual(before.id,after.id);assert.equal(selected(after,scope.collection,1,names[0]).sales,120);
 assert.equal(selected(after,scope.collection,1,names[0]).cost,48);balance(after);
});
test('seven pilot-shaped gaps recover without changing 23 previously eligible business/month points',()=>{
 const f=fixture(),older=olderFrame(f.composition);
 // Synthetic compositions reproduce the selection paths, not real pilot amounts.
 const existing=[[1,1],[2,1],[3,1],[3,2],[4,0],[4,1],[4,2],[4,3],[5,0],[6,0],[6,1],[6,2],
 [7,0],[7,1],[7,2],[7,3],[8,1],[9,0],[9,1],[9,2],[10,1],[10,2],[11,1]];
 const recovered=[[1,0],[2,2],[3,0],[5,1],[5,2],[8,0],[8,2]];
 const has=(list,m,n)=>list.some(([month,index])=>month===m&&names[index]===n);
 for(const frame of [f.composition,older]){
  frame.rows=frame.rows.filter(r=>frame.filters.year===2025||r.month<=9);
  frame.rows.forEach(r=>{
   const n=r.business==='BRICK & MORTAR'?names[0]:r.business;
   if(r.collection?.startsWith('VERANO')&&!has(existing,r.month,n)
     &&!(frame.filters.year===2025&&has(recovered,r.month,n)))r.sales=-1;
  });
 }
 const before=distribute(f.aggregate,[f.composition,older],{});
 // Simulate the previous seven early stops by omitting only the seven older candidate frames.
 const blockedOlder=structuredClone(older);blockedOlder.rows=blockedOlder.rows.filter(r=>{
  const n=r.business==='BRICK & MORTAR'?names[0]:r.business;return !has(recovered,r.month,n);
 });
 const prior=distribute(f.aggregate,[f.composition,blockedOlder],{});
 for(const[m,n]of existing)assert.deepEqual(before.points.find(p=>p.month===m&&p.name===names[n]),prior.points.find(p=>p.month===m&&p.name===names[n]));
 for(const[m,n]of recovered){const p=before.points.find(p=>p.month===m&&p.name===names[n]);assert.equal(p.referenceYear,2025);assert.equal(p.allocations[0].sales,(n+1)*60);}
 assert.equal(before.points.filter(p=>p.allocations.length>0).length,30);balance(before);
});


const {collectionCommercialMode,COMMERCIAL_SHARE_TOLERANCE}=await import('./commercial-distribution.ts');
function signedFixture(){
 const f=fixture();
 f.composition.rows=f.composition.rows.filter(r=>!(r.month===1&&r.business==='BRICK & MORTAR'&&r.collection===null));
 f.composition.rows[0].sales=100;f.composition.rows[1].sales=-2;
 f.aggregate.businesses['2027-1'][0].sales=1000;f.aggregate.rows[0].sales=1900;
 return f;
}
test('signed mode is explicit; default conservative values and fallback remain unchanged',()=>{
 const f=signedFixture(),older=olderFrame(f.composition);older.rows[1].sales=30;
 const defaults=distribute(f.aggregate,[f.composition,older],{}),explicit=distribute(f.aggregate,[f.composition,older],{},'conservative');
 assert.deepEqual(defaults,explicit);assert.equal(defaults.mode,'conservative');assert.equal(januaryPoint(defaults).referenceYear,2025);
 const signed=distribute(f.aggregate,[f.composition,older],{},'signed');assert.equal(januaryPoint(signed).referenceYear,2026);
 assert.notEqual(defaults.id,signed.id);assert.notEqual(defaults.overridesToken,signed.overridesToken);
});
test('algebraic shares over 100% and negative counterpart retain cohort identity and actual V1 costs',()=>{
 const f=signedFixture(),snapshot=structuredClone(f.composition),d=distribute(f.aggregate,[f.composition],{},'signed'),p=januaryPoint(d);
 const winter=p.allocations.find(a=>a.collection==='INVIERNO-2027'),summer=p.allocations.find(a=>a.collection==='VERANO-2027');
 assert.ok(Math.abs(winter.share-100/98)<COMMERCIAL_SHARE_TOLERANCE);
 assert.ok(Math.abs(summer.share+2/98)<COMMERCIAL_SHARE_TOLERANCE);
 assert.ok(winter.sales>1000);assert.ok(summer.sales<0);assert.ok(summer.cost<0);
 assert.equal(winter.cost,40.0123456*100/98);assert.equal(winter.margin,summer.margin);
 assert.equal(p.hasNegativeMovements,true);assert.ok(Math.abs(p.shareTotal-1)<COMMERCIAL_SHARE_TOLERANCE);
 assert.match(winter.origin,/experimental.*superior al 100%/);assert.match(summer.origin,/no es una devolución confirmada/);
 assert.deepEqual(f.composition,snapshot);balance(d);
});
test('signed nonpositive denominators never create shares; an eligible older complete year may still be used',()=>{
 for(const negative of [-100,-101]){
  const f=signedFixture();f.composition.rows[1].sales=negative;
  let p=januaryPoint(distribute(f.aggregate,[f.composition],{},'signed'));
  assert.equal(p.allocations.length,0);assert.equal(p.residualSales,1000);
  const older=olderFrame(f.composition);older.rows[1].sales=10;
  p=januaryPoint(distribute(f.aggregate,[f.composition,older],{},'signed'));assert.equal(p.referenceYear,2025);
 }
});
test('signed mode retains duplicate, alias, invalid and source-version integrity blocks',()=>{
 for(const failure of ['duplicate','alias','invalid','version']){
  const f=signedFixture(),older=olderFrame(f.composition);
  if(failure==='duplicate')f.composition.rows.push({...f.composition.rows[0]});
  if(failure==='alias')f.composition.rows.push({...f.composition.rows[0],business:'BRICK & LIFE'});
  if(failure==='invalid')f.composition.rows[0].invalidSales=1;
  if(failure==='version')older.sourceModifiedAt='2026-11-02T00:00:00Z';
  const p=januaryPoint(distribute(f.aggregate,[f.composition,older],{},'signed'));
  assert.equal(p.allocations.length,0,failure);assert.equal(p.residualSales,1000);
 }
});
test('December warnings remain blocked in signed mode; no December 2024 reference is introduced',()=>{
 const f=fixture(),older=olderFrame(f.composition);
 f.composition.rows=f.composition.rows.filter(r=>r.month!==12);
 const d=distribute(f.aggregate,[f.composition,older],{},'signed');
 for(const p of d.points.filter(p=>p.month===12)){assert.equal(p.allocations.length,0);assert.equal(p.shareTotal,null);assert.ok(p.warnings.some(w=>w.includes('registros repetidos')));}
});
test('unmapped negative source stays explicitly residual; manual excess cannot invent a compensating residual',()=>{
 const f=signedFixture();f.composition.rows[1].collection='FUTURAS';
 const baseline=distribute(f.aggregate,[f.composition],{},'signed'),p=januaryPoint(baseline);
 assert.ok(Math.abs(p.residualSales+1000*2/98)<COMMERCIAL_TOLERANCE);balance(baseline);
 let drafts=reduce({},{type:'commercial-distribution-mode',scope,mode:'signed'});
 const b=collectionEngineInputs(prepare({scope,aggregate:f.aggregate,participations:null,mappings:[],quality:null,commercialDistribution:baseline}),EMPTY_COLLECTION_DRAFT);
 drafts=reduce(drafts,{type:'business',scope,period:'2027-1',name:names[0],field:'sales',raw:'1100',names,baseline:b.businessMonths['2027-1']});
 const after=januaryPoint(distribute(f.aggregate,[f.composition],drafts,'signed'));
 assert.equal(after.status,'discrepant');assert.ok(Math.abs(after.residualSales-p.residualSales)<=COMMERCIAL_TOLERANCE);assert.ok(after.salesDifference<0);
});
test('unstable algebraic arithmetic blocks distribution instead of hiding a difference in residual',()=>{
 const f=signedFixture();f.composition.rows[0].sales=1e15;f.composition.rows[1].sales=1;
 f.composition.rows.push({...f.composition.rows[0],collection:'INVIERNO-2025',sales:-1e15});
 const p=januaryPoint(distribute(f.aggregate,[f.composition],{},'signed'));
 assert.equal(p.status,'discrepant');assert.equal(p.allocations.length,0);assert.match(p.warnings.join(' '),/no concilia algebraicamente/);
});
test('mode switch isolates commercial decisions across all cohorts but preserves receipts, opening and adjustments',()=>{
 const f=fixture(),other={...scope,collection:'"VERANO-2027"'};
 let plans=reduce({},{type:'opening',scope,raw:'100'});
 plans=reduce(plans,{type:'receipt',scope,period:'2027-4',raw:'70'});
 plans=reduce(plans,{type:'adjustment',scope,period:'2027-4',raw:'-2'});
 plans=reduce(plans,{type:'business',scope,period:'2027-1',name:names[0],field:'sales',raw:'50',names,baseline:collectionEngineInputs(prepared(f),EMPTY_COLLECTION_DRAFT).businessMonths['2027-1']});
 plans=reduce(plans,{type:'business',scope:other,period:'2027-1',name:names[0],field:'sales',raw:'20',names});
 const before=structuredClone(plans);
 plans=reduce(plans,{type:'commercial-distribution-mode',scope,mode:'signed'});
 assert.equal(collectionCommercialMode(plans,other),'signed');
 assert.equal(plans[gtcHistoryKey(scope)].months['2027-1'].edited,undefined);
 assert.equal(plans[gtcHistoryKey(other)].months['2027-1'].edited,undefined);
 assert.equal(plans[gtcHistoryKey(scope)].months['2027-4'].receipt,'70');
 assert.equal(plans[gtcHistoryKey(scope)].months['2027-4'].adjustment,'-2');assert.equal(plans[gtcHistoryKey(scope)].opening,'100');
 plans=reduce(plans,{type:'commercial-distribution-mode',scope,mode:'conservative'});
 for(const targetScope of [scope,other])assert.deepEqual(plans[gtcHistoryKey(targetScope)].months,before[gtcHistoryKey(targetScope)].months);
 assert.equal(collectionCommercialMode(plans,{...scope,brand:'OTHER'}),'conservative');
 assert.equal(collectionCommercialMode(plans,{...scope,year:2026}),'conservative');
 const readonly={...scope,gender:'"HOMBRE"'};assert.equal(reduce(plans,{type:'commercial-distribution-mode',scope:readonly,mode:'signed'}),plans);
});
test('derived negative business and manual negative attempts retain original values through reducer actions',()=>{
 const f=signedFixture(),negativeScope={...scope,collection:'"VERANO-2027"'};
 let plans=reduce({},{type:'commercial-distribution-mode',scope:negativeScope,mode:'signed'});
 const source=prepare({scope:negativeScope,aggregate:f.aggregate,participations:null,mappings:[],quality:null,
 commercialDistribution:distribute(f.aggregate,[f.composition],plans,'signed')});
 const baseline=collectionEngineInputs(source,EMPTY_COLLECTION_DRAFT).businessMonths['2027-1'];
 assert.ok(baseline[0].sales<0);assert.ok(baseline[0].cost<0);
 for(const[field,raw]of[['sales','0'],['cost','10'],['margin','50']]){
  assert.equal(reduce(plans,{type:'business',scope:negativeScope,period:'2027-1',name:names[0],field,raw,names,baseline}),plans);
 }
 const positive=collectionEngineInputs(prepared(f),EMPTY_COLLECTION_DRAFT).businessMonths['2027-1'];
 assert.equal(reduce(plans,{type:'business',scope,period:'2027-1',name:names[0],field:'sales',raw:'-1',names,baseline:positive}),plans);
});
test('signed values survive annual generation and existing engine continuity without zero replacement',()=>{
 const f=signedFixture(),negativeScope={...scope,collection:'"VERANO-2027"'};
 let plans=reduce({},{type:'commercial-distribution-mode',scope:negativeScope,mode:'signed'});
 plans=reduce(plans,{type:'opening',scope:negativeScope,raw:'100'});
 const input=()=>({scope:negativeScope,aggregate:f.aggregate,participations:null,mappings:[],quality:null,
 commercialDistribution:distribute(f.aggregate,[f.composition],plans,'signed'),
 adopted:collectionAssumptions(negativeScope,plans[gtcHistoryKey(negativeScope)]??EMPTY_COLLECTION_DRAFT)});
 const preview=collectionAnnualPlanPreview(input(),plans[gtcHistoryKey(negativeScope)],{source:null});
 assert.ok(preview.valid,preview.reason);
 plans=reduce(plans,{type:'generate-plan',scope:negativeScope,input:input(),stock:{source:null},reviewedToken:preview.token});
 const bridge=collectionEngineInputs(prepare(input()),plans[gtcHistoryKey(negativeScope)]),rows=simulateInventory(bridge.context,bridge.inputs).months;
 assert.ok(bridge.businessMonths['2027-1'][0].sales<0);assert.ok(bridge.businessMonths['2027-1'][0].cost<0);
 assert.equal(rows.filter(r=>r.opening!==null&&r.closing!==null).length,12);
 for(let i=1;i<12;i++)assert.equal(rows[i].opening,rows[i-1].closing);
});

test('stale annual confirmation cannot cross a mode switch, even with the same collection identity',()=>{
 const f=fixture();let plans=reduce({},{type:'opening',scope,raw:'100'});
 const input={scope,aggregate:f.aggregate,participations:null,mappings:[],quality:null,
  commercialDistribution:distribute(f.aggregate,[f.composition],plans),
  adopted:collectionAssumptions(scope,plans[gtcHistoryKey(scope)])};
 const preview=collectionAnnualPlanPreview(input,plans[gtcHistoryKey(scope)],{source:null});assert.ok(preview.valid);
 plans=reduce(plans,{type:'commercial-distribution-mode',scope,mode:'signed'});
 assert.equal(reduce(plans,{type:'generate-plan',scope,input,stock:{source:null},reviewedToken:preview.token}),plans);
});
test('signed manual discrepancy blocks annual generation without partially changing financial decisions',()=>{
 const f=signedFixture();let plans=reduce({},{type:'commercial-distribution-mode',scope,mode:'signed'});
 plans=reduce(plans,{type:'opening',scope,raw:'100'});
 const base=distribute(f.aggregate,[f.composition],plans,'signed');
 const bridge=collectionEngineInputs(prepare({scope,aggregate:f.aggregate,participations:null,mappings:[],quality:null,commercialDistribution:base}),plans[gtcHistoryKey(scope)]);
 plans=reduce(plans,{type:'business',scope,period:'2027-1',name:names[0],field:'sales',raw:'1100',names,baseline:bridge.businessMonths['2027-1']});
 const input={scope,aggregate:f.aggregate,participations:null,mappings:[],quality:null,
  commercialDistribution:distribute(f.aggregate,[f.composition],plans,'signed'),adopted:collectionAssumptions(scope,plans[gtcHistoryKey(scope)])};
 const preview=collectionAnnualPlanPreview(input,plans[gtcHistoryKey(scope)],{source:null});
 assert.equal(preview.valid,false);assert.match(preview.reason,/no concilia/);
 assert.equal(reduce(plans,{type:'generate-plan',scope,input,stock:{source:null},reviewedToken:preview.token}),plans);
 f.aggregate.sourceVersion='changed-plan';f.aggregate.businesses['2027-1'][0].sales=1200;f.aggregate.rows[0].sales=2100;
 const changed=distribute(f.aggregate,[f.composition],{},'signed');assert.notEqual(changed.id,base.id);
 assert.ok(Math.abs(januaryPoint(changed).allocations[0].sales-1200*100/98)<COMMERCIAL_TOLERANCE);
});
