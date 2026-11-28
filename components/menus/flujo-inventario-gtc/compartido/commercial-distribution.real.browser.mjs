
import { createRequire, registerHooks } from 'node:module';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { createServer } from 'node:http';
import assert from 'node:assert/strict';
const project = process.cwd();
if(!process.argv[2])throw Error('Usage: node commercial-distribution.real.browser.mjs <real-reader-replay.json>');
const actual=JSON.parse(readFileSync(process.argv[2],'utf8'));
assert.equal(actual.compositions.length,2);assert.ok(actual.modelEvidence);


registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith('.')&&c.parentURL){const u=new URL(s+'.ts',c.parentURL);if(existsSync(u))return{url:u.href,shortCircuit:true};}throw e;}}});
const replay=actual;
assert.equal(replay.receiptComposition.rows.length,280);assert.equal(replay.aggregateRows.length,12);
const{toolboxScenarioSalesBreakdown,toolboxScenarioCostBreakdown}=await import('../../../../lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales.ts');
const{businessPlanTotals}=await import('../../../../lib/menus/flujo-inventario/planificacion/inventory-business-plan.ts');
const{referenceBusinessMonths}=await import('./aggregate-planning-reference.ts');
const{prepareCollectionPlanningSource:prepare}=await import('./planning-source-adapter.ts');
const{collectionPlanningReducer:reduce,collectionEngineInputs,collectionAssumptions,EMPTY_COLLECTION_DRAFT,collectionAnnualPlanPreview}=await import('./collection-planning-state.ts');
const{distributeCollectionCommercial,COMMERCIAL_TOLERANCE}=await import('./commercial-distribution.ts');
const{distributeCollectionReceipts}=await import('./receipt-distribution.ts');
const{proposeStockDistribution}=await import('./stock-opening-distribution.ts');
const{gtcHistoryKey}=await import('./gtc-history-model.ts');
const{simulateInventory}=await import('./projection-model.ts');
const all='__GTC_ALL__',scope={brand:'CATERPILLAR',className:'CALZADO',year:2027,collection:'"INVIERNO-2027"',gender:all,type:all};
const financial=referenceBusinessMonths(replay.aggregateRows,{},
toolboxScenarioSalesBreakdown(replay.data.sales,'2027_E',2027,{year:2026,month:10}),
toolboxScenarioCostBreakdown(replay.data.sales,'2027_E',2027,{year:2026,month:10}),
{persisted:false,sales:{},margins:{},costs:{},marginBases:{}});
const aggregate={brand:scope.brand,className:scope.className,year:2027,ready:true,error:null,rows:replay.aggregateRows,businesses:financial,
 origin:'Toolbox 2027_E 2026-11-16; apertura del plan guardado 2026',sourceVersion:'referencia financiera real previamente consultada',
 scenario:'2027_E',hasLocalEdits:false,receiptReferences:replay.receiptReferences,
 receiptHistoryVersion:replay.receiptComposition.historyVersion,receiptsReady:true,receiptScenarioId:replay.stockSource.token};
let plans={},stock={source:replay.stockSource,proposal:proposeStockDistribution(replay.stockSource,replay.composition,2025,['"INVIERNO-2027"','"INVIERNO-2026"','"INVIERNO-2025"'])};
const input=()=>({scope,aggregate,participations:null,mappings:[],quality:null,automaticReceipts:true,
 commercialDistribution:distributeCollectionCommercial(aggregate,replay.compositions,plans),
 receiptDistribution:distributeCollectionReceipts(aggregate,replay.receiptComposition,plans),
 adopted:collectionAssumptions(scope,plans[gtcHistoryKey(scope)]??EMPTY_COLLECTION_DRAFT,stock.source,stock.activeDistribution)});
const before=prepare(input()),review=collectionAnnualPlanPreview(input(),EMPTY_COLLECTION_DRAFT,stock);
assert.ok(review.valid,review.reason);
plans=reduce(plans,{type:'generate-plan',scope,input:input(),stock,reviewedToken:review.token});
assert.ok(plans[gtcHistoryKey(scope)].openingBase);stock.activeDistribution=stock.proposal;
const prepared=prepare(input()),draft=plans[gtcHistoryKey(scope)],bridge=collectionEngineInputs(prepared,draft),rows=simulateInventory(bridge.context,bridge.inputs).months;
assert.equal(rows.length,12);assert.equal(rows.filter(r=>r.opening!==null&&r.closing!==null).length,12);
for(let i=0;i<12;i++){const r=rows[i];assert.ok(Math.abs(r.opening+r.receipts+r.adjustments-r.cost-r.closing)<=COMMERCIAL_TOLERANCE);if(i)assert.equal(r.opening,rows[i-1].closing);}
const commercial=input().commercialDistribution,receipts=input().receiptDistribution;
assert.equal(commercial.points.length,48);
for(const point of commercial.points)for(const[field,res]of[['sales','residualSales'],['cost','residualCost']])
 assert.ok(Math.abs(point[field]-point.allocations.reduce((s,a)=>s+(a[field]??0),0)-point[res])<=COMMERCIAL_TOLERANCE);
for(const r of receipts.months)assert.ok(Math.abs(r.total-r.allocations.reduce((s,a)=>s+a.amount,0)-r.residual)<=COMMERCIAL_TOLERANCE);
assert.ok(Math.abs(rows.reduce((s,r)=>s+r.receipts,0)-replay.modelEvidence.receiptsCollection)<COMMERCIAL_TOLERANCE);
const modelNames=[...new Set(Object.values(financial).flat().map(e=>e.name))];
const byBusiness=modelNames.map(name=>({name,V1:businessPlanTotals(Object.values(financial).flat().filter(e=>e.name===name)),
 collection:businessPlanTotals(Object.values(bridge.businessMonths).flat().filter(e=>e.name===name)),
 residualSales:commercial.points.filter(p=>p.name===name).reduce((s,p)=>s+p.residualSales,0),
 residualCost:commercial.points.filter(p=>p.name===name).reduce((s,p)=>s+p.residualCost,0)}));
const totals=businessPlanTotals(Object.values(bridge.businessMonths).flat()),V1=businessPlanTotals(Object.values(financial).flat());
const residualSales=commercial.points.reduce((s,p)=>s+p.residualSales,0),residualCost=commercial.points.reduce((s,p)=>s+p.residualCost,0);
const assignedSales=commercial.points.reduce((s,p)=>s+p.allocations.reduce((a,x)=>a+x.sales,0),0),assignedCost=commercial.points.reduce((s,p)=>s+p.allocations.reduce((a,x)=>a+x.cost,0),0);
const original=structuredClone(rows);
plans=reduce(plans,{type:'receipt',scope,period:'2027-4',raw:String(rows[3].receipts+10)});
const edited=collectionEngineInputs(prepare(input()),plans[gtcHistoryKey(scope)]),editedRows=simulateInventory(edited.context,edited.inputs).months;
for(let i=0;i<3;i++)assert.deepEqual(editedRows[i],original[i]);for(let i=3;i<12;i++)assert.ok(Math.abs(editedRows[i].closing-original[i].closing-10)<=.000001);
plans=reduce(plans,{type:'reset-month',scope,period:'2027-4'});
const evidence={billing:replay.billing,aggregate:V1,collection:totals,opening:prepared.opening.value,openingStatus:prepared.opening.status,
 december:rows[11].closing,byBusiness,rows,receiptsAggregate:receipts.months.reduce((s,r)=>s+r.total,0),receiptsCollection:rows.reduce((s,r)=>s+r.receipts,0),
 reconciliation:{salesAssigned:assignedSales,salesResidual:residualSales,costAssigned:assignedCost,costResidual:residualCost,
 salesDifference:V1.sales-assignedSales-residualSales,costDifference:V1.cost-assignedCost-residualCost},
 automaticBusinessCells:before.months.flatMap(m=>m.businesses).filter(b=>b.sales.status==='estimado').length,
 assumedSales:prepared.months.flatMap(m=>m.businesses.filter(b=>b.sales.status==='supuesto').map(b=>({month:m.month,name:b.name,value:b.sales.value}))),
 referencePoints:commercial.points.map(p=>({month:p.month,name:p.name,referenceYear:p.referenceYear,status:p.status,warnings:p.warnings,
 sales:p.sales,cost:p.cost,residualSales:p.residualSales,residualCost:p.residualCost,allocations:p.allocations})),
 generated:draft.generated,openings:rows.filter(r=>r.opening!==null).length,closings:rows.filter(r=>r.closing!==null).length,
 aprilEditPropagates:true,financialSource:'Previously checked real V1 reader responses; 2027_E; saved 2026 opening plan efa17be3-863f-4f06-9d85-db301c1e9557',
 validation:'Real commercial readers executed now; local model and reducer, not a corporate browser session'};

const {calculatePlanningFinancialDays}=await import('./planning-financial-days.ts');
evidence.days=[1,2,12].map(month=>calculatePlanningFinancialDays(rows,2027,month));
const baseline=replay.modelEvidence, recoveryCases=[[1,'BRICK & LIFE',595.0224343434381],[2,'MARKETPLACE',45.57253734609749],
 [3,'BRICK & LIFE',945.7966218717094],[5,'ECOMMERCE',531.14775204288],[5,'MARKETPLACE',289.63745543314064],
 [8,'BRICK & LIFE',338.8791681400799],[8,'MARKETPLACE',39.584833326580295]];
const established=baseline.referencePoints.filter(p=>p.allocations.length);assert.equal(established.length,23);
for(const p of established){
 const current=evidence.referencePoints.find(x=>x.month===p.month&&x.name===p.name);
 const values=point=>({referenceYear:point.referenceYear,sales:point.sales,cost:point.cost,residualSales:point.residualSales,residualCost:point.residualCost,
  allocations:point.allocations.map(({collection,sales,cost,share})=>({collection,sales,cost,share}))});
 assert.deepEqual(values(current),values(p),'Previously eligible '+p.month+'/'+p.name);
}
evidence.recovered=recoveryCases.map(([month,name,targetSales])=>{
 const p=evidence.referencePoints.find(p=>p.month===month&&p.name===name),a=p.allocations.find(a=>a.collection==='INVIERNO-2027');
 assert.equal(p.referenceYear,2025);assert.ok(Math.abs(a.sales-targetSales)<=COMMERCIAL_TOLERANCE);
 assert.match(a.origin,/Referencia alternativa elegible.*2026/);
 return {month,name,sales:a.sales,cost:a.cost,others:p.allocations.filter(a=>a.collection!=='INVIERNO-2027').reduce((s,a)=>s+a.sales,0),residual:p.residualSales};
});
assert.equal(evidence.automaticBusinessCells,30);assert.equal(evidence.assumedSales.length,18);
assert.equal(evidence.receiptsCollection,baseline.receiptsCollection);
evidence.remaining=evidence.referencePoints.filter(p=>p.allocations.length===0).map(({month,name,sales,warnings})=>({month,name,sales,warnings}));
evidence.validation='Previously checked real commercial/V1/H11 responses; no new BigQuery query. Actual reducer, engine and browser components.';

const signedPlans=reduce(plans,{type:'commercial-distribution-mode',scope,mode:'signed'});
const signedDistribution=distributeCollectionCommercial(aggregate,replay.compositions,signedPlans,'signed');
const signedInput={...input(),commercialDistribution:signedDistribution,
 adopted:collectionAssumptions(scope,signedPlans[gtcHistoryKey(scope)],stock.source,stock.activeDistribution)};
const signedPrepared=prepare(signedInput),signedBridge=collectionEngineInputs(signedPrepared,signedPlans[gtcHistoryKey(scope)]);
const signedRows=simulateInventory(signedBridge.context,signedBridge.inputs).months;
assert.equal(signedRows.filter(r=>r.opening!==null&&r.closing!==null).length,12);
assert.equal(signedDistribution.points.filter(p=>p.allocations.length>0).length,44);
for(const point of signedDistribution.points)for(const[field,res]of[['sales','residualSales'],['cost','residualCost']])
 assert.ok(Math.abs(point[field]-point.allocations.reduce((s,a)=>s+(a[field]??0),0)-point[res])<=COMMERCIAL_TOLERANCE);
for(let i=0;i<12;i++){
 assert.equal(signedRows[i].receipts,rows[i].receipts);
 assert.ok(Math.abs(signedRows[i].opening+signedRows[i].receipts+signedRows[i].adjustments-signedRows[i].cost-signedRows[i].closing)<=COMMERCIAL_TOLERANCE);
 if(i)assert.equal(signedRows[i].opening,signedRows[i-1].closing);
}
const changedReferences=signedDistribution.points.flatMap(p=>{
 const old=evidence.referencePoints.find(x=>x.month===p.month&&x.name===p.name);
 return old.allocations.length&&old.referenceYear!==p.referenceYear?[{month:p.month,name:p.name,from:old.referenceYear,to:p.referenceYear,
 beforeSales:old.allocations.find(a=>a.collection==='INVIERNO-2027')?.sales,
 afterSales:p.allocations.find(a=>a.collection==='INVIERNO-2027')?.sales,
 beforeCost:old.allocations.find(a=>a.collection==='INVIERNO-2027')?.cost,
 afterCost:p.allocations.find(a=>a.collection==='INVIERNO-2027')?.cost}]:[];
});
assert.equal(changedReferences.length,7);
for(const point of signedDistribution.points.filter(p=>p.allocations.length)){
 assert.ok(Math.abs(point.shareTotal-1)<=1e-10);
 const prior=evidence.referencePoints.find(p=>p.month===point.month&&p.name===point.name);
 if(prior.allocations.length&&prior.referenceYear===point.referenceYear){
  const amounts=p=>p.allocations.map(({collection,sales,cost,share})=>({collection,sales,cost,share}));
  assert.deepEqual(amounts(point),amounts(prior));
 }
}
assert.equal(signedDistribution.points.filter(p=>p.month===12).every(p=>p.allocations.length===0),true);
const expectedExperimental={
 rows:signedRows,...businessPlanTotals(Object.values(signedBridge.businessMonths).flat()),opening:signedRows[0].opening,december:signedRows[11].closing,
 days:[1,2,12].map(month=>calculatePlanningFinancialDays(signedRows,2027,month)),
 residualSales:signedDistribution.points.reduce((s,p)=>s+p.residualSales,0),
 residualCost:signedDistribution.points.reduce((s,p)=>s+p.residualCost,0),
 assignedSales:signedDistribution.points.reduce((s,p)=>s+p.allocations.reduce((s,a)=>s+a.sales,0),0),
 assignedCost:signedDistribution.points.reduce((s,p)=>s+p.allocations.reduce((s,a)=>s+a.cost,0),0),
 negativeSales:signedDistribution.points.reduce((s,p)=>s+p.allocations.filter(a=>a.sales<0).reduce((s,a)=>s+a.sales,0),0),
 negativeCost:signedDistribution.points.reduce((s,p)=>s+p.allocations.filter(a=>a.cost<0).reduce((s,a)=>s+a.cost,0),0),
 changedReferences,assignedPoints:44,comparedPoints:48,openings:12,closings:12
};
const expectedModel=evidence;
console.log(JSON.stringify({signedModel:{...expectedExperimental,rows:undefined}},null,2));

console.log(JSON.stringify({fallbackModel:{...evidence,referencePoints:undefined,rows:undefined,generated:undefined}},null,2));


const auxiliary = createRequire(resolve(project, '../forus-intelligence-dashboard/package.json'));
const { build } = auxiliary('esbuild');
const { chromium } = auxiliary('playwright');
const entry = [
"import React, {useState} from 'react';",
"import {createRoot} from 'react-dom/client';",
"import {ProyeccionesFlujoInventario as Original} from './components/flujo-inventario/flujo-inventario-proyecciones';",
"import {ProyeccionesFlujoInventario as Recovered} from './components/menus/flujo-inventario-gtc/proyecciones/flujo-inventario-gtc-proyecciones';",
"import {PlanningDisplayProvider as Display1} from './components/flujo-inventario/planning-display';",
"import {PlanningDisplayProvider as Display2} from './components/menus/flujo-inventario-gtc/compartido/planning-display';",
"import {FlujoInventarioGtc} from './components/menus/flujo-inventario-gtc/flujo-inventario-gtc';",
"function App(){const [year,setYear]=useState(Number(new URLSearchParams(location.search).get('year')||2027)); const props={active:true,brand:'CATERPILLAR',className:'CALZADO',historicalYears:[2024,2025,2026],selectedYear:year,catalogLoading:false,catalogError:null,view:'planning'}; if(new URLSearchParams(location.search).has('root'))return <FlujoInventarioGtc/>; return <><label>Test year<select aria-label='Test year' value={year} onChange={e=>setYear(Number(e.target.value))}><option>2026</option><option>2027</option></select></label><div id='v1'><Display1><Original {...props}/></Display1></div><div id='v2'><Display2><Recovered {...props}/></Display2></div></>};",
"createRoot(document.getElementById('app')).render(<App/>);"
].join('\n');
const bundle = await build({stdin:{contents:entry,resolveDir:project,loader:'jsx'},bundle:true,write:false,platform:'browser',jsx:'automatic',
  define:{'process.env.NODE_ENV':'"development"'},plugins:[{name:'css-reference',setup(api){api.onLoad({filter:/\.module\.css$/},()=>({contents:'export default new Proxy({},{get:(_,key)=>String(key)})',loader:'js'}));}}]});
const css=readFileSync(resolve(project,'app/(compartido)/globals.css'),'utf8')+'\n'+readFileSync(resolve(project,'components/flujo-inventario/flujo-inventario.module.css'),'utf8')+'\n'+readFileSync(resolve(project,'components/menus/flujo-inventario-gtc/compartido/flujo-inventario-gtc.module.css'),'utf8');
const server=createServer((req,res)=>{if(req.url==='/bundle.js'){res.setHeader('Content-Type','text/javascript');res.end(bundle.outputFiles[0].text);}
 else{res.setHeader('Content-Type','text/html');res.end('<!doctype html><style>'+css+'</style><div id="app"></div><script src="/bundle.js"></script>');}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
const versions={history:actual.receiptComposition.historyVersion,toolbox:'fixture-toolbox'}, cacheVersion=JSON.stringify(versions);
const names=['BRICK & LIFE','ECOMMERCE','MARKETPLACE','WHOLESALE'];
const monthPoint=(month,mult=1)=>({month,sales:(100+month)*mult,totalSales:(100+month)*mult,cost:-(100+month)*mult*.45,realCost:-(100+month)*mult*.45,
 records:4,salesRecords:4,realRecords:4,nullRecords:0,nullCostRecords:0});
const history=year=>Array.from({length:12},(_,i)=>({year,month:i+1,opening:500,closing:500,sales:100+i,margin:55,cost:45+i,receipts:70+i,adjustments:0,
 quality:'observed',salesEvidence:1,receiptsEvidence:1,source:'bigquery'}));
const saved2026={id:'fixture-2026',year:2026,brand:'CATERPILLAR',className:'CALZADO',updatedAt:'2026-11-15T12:00:00Z',updatedBy:'fixture@example.test',
 months:history(2026).map((r,i)=>({...r,phase:'projection',readOnly:false,closing:i===11?812.75:500,missing:[],salesOrigin:'Fixture',receiptsOrigin:'Fixture',marginOrigin:'Fixture',businessDetails:names.map((name,j)=>({name,sales:r.sales*(j+1)/10,cost:r.cost*(j+1)/10,margin:(1-r.cost/r.sales)*100}))}))};
let serveSavedPlan=true;
function legacyResponseFor(url){const u=new URL(url), year=Number(u.searchParams.get('anio')||2027), common={source:'bigquery',cacheVersion};
 if(u.pathname==='/api/flujo-inventario-version')return{...common,versions};
 if(u.pathname==='/api/inventory-history/options')return{...common,combinations:[2024,2025,2026].map(year=>({brand:'CATERPILLAR',className:'CALZADO',year,rowCount:12,monthsWithMovements:12}))};
 if(u.pathname==='/api/inventory-history')return{...common,rows:history(year),warnings:[],complete:true};
 if(u.pathname==='/api/inventory-annual-plan')return{...common,plan:year===2026&&serveSavedPlan?saved2026:null};
 if(u.pathname==='/api/flujo-inventario-sales')return{...common,brand:'CATERPILLAR',className:'CALZADO',year,table:'fixture.table',
 scenarios:[{scenario:year<2026?String(year):year+'_E',executionDate:'2026-11-15T12:00:00Z',months:Array.from({length:12},(_,i)=>monthPoint(i+1)),
 businessDetails:names.map((name,j)=>({name,months:Array.from({length:12},(_,i)=>monthPoint(i+1,(j+1)/10))}))}]};
 if(u.pathname==='/api/inventory-budget')return{...common,brand:'CATERPILLAR',className:'CALZADO',year:2027,scenario:'2027_E',origin:'VENTAS_PRESUPUESTO',availability:'available',warnings:[],allZero:false,
 businesses:names,businessScope:'all',rows:Array.from({length:12},(_,i)=>({year:2027,month:i+1,sales:100+i+1,records:4,nullRecords:0,zeroRecords:0,negativeRecords:0,status:'available',costSigned:-(100+i+1)*.45,costCandidate:(100+i+1)*.45,nullCostRecords:0,positiveCostRecords:0,commercialMarginPercent:55,marginStatus:'available',marginReason:'fixture'}))};

 if(u.pathname==='/api/flujo-inventario-gtc/options')return{...common,brand:'CATERPILLAR',years:[2025,2026],fetchedAt:'2026-11-15T12:00:00Z',expiresAt:'2099-01-01T00:00:00Z',
 combinations:['INVIERNO-2028','INVIERNO-2027','INVIERNO-2026','INVIERNO-2025','INVIERNO-2024','VERANO-2027','VERANO-2024'].flatMap(collection=>['HOMBRE','MUJER'].map(gender=>({
 brand:'CATERPILLAR',className:'CALZADO',collection,gender,type:'BOTIN',years:[2025,2026]})))};
 if(u.pathname==='/api/flujo-inventario-gtc/history'){
 const filters={brand:u.searchParams.get('marca'),className:u.searchParams.get('clase'),year,collection:u.searchParams.get('coleccion'),gender:u.searchParams.get('genero'),type:u.searchParams.get('tipo')};
 const collection=JSON.parse(filters.collection);
 return{source:'bigquery',kind:'participaciones',table:'controlled.commercial',filters,
 sourceModifiedAt:'2026-11-15T00:00:00Z',snapshotTime:'2026-11-15T00:00:00Z',fetchedAt:'2026-11-15T00:00:00Z',expiresAt:'2099-01-01T00:00:00Z',estimatedBytes:1,billedBytes:1,
 points:['BRICK & MORTAR',...names.slice(1)].flatMap(business=>Array.from({length:12},(_,i)=>{
 const m=i+1;let share;
 if(collection==='INVIERNO-2026'&&year===2026)share=m<3?(business==='WHOLESALE'?1.4:.1):m<9?.5:null;
 else if(collection==='INVIERNO-2025'&&year===2025)share=m<3?.1:m<9?.4:m<12?.05:null;
 else if(collection==='INVIERNO-2025'&&year===2026)share=.05;
 else if(collection==='INVIERNO-2024'&&year===2025)share=.03;
 else if(collection==='INVIERNO-2027'&&year===2026)share=.01;
 else if(collection==='INVIERNO-2026'&&year===2025)share=.01;
 else share=null;
 if(business==='WHOLESALE'&&[1,12].includes(m)&&((collection==='INVIERNO-2026'&&year===2026)||(collection==='INVIERNO-2025'&&year===2025)))share=1.4;
 return{month:m,business,totalSales:100,selectedSales:share===null?null:share*100,share:share!==null&&share<=1?share:null,
 records:4,selectedRecords:share===null?0:1,status:share===null?'missing':share>1?'not-calculable':'available',
 warnings:share>1?['Participación superior al 100%']:[]};
 }))};
 }
 if(u.pathname==='/api/flujo-inventario-gtc/receipts'){
 const filters={brand:u.searchParams.get('marca'),className:u.searchParams.get('clase'),collection:u.searchParams.get('coleccion'),
 firstYear:Number(u.searchParams.get('desde')),lastYear:Number(u.searchParams.get('hasta'))};
 const rows=Array.from({length:(filters.lastYear-filters.firstYear+1)*12},(_,index)=>{
 const year=filters.firstYear+Math.floor(index/12),month=index%12+1;
 const sourceCollection=JSON.parse(filters.collection);
 const value=sourceCollection==='INVIERNO-2026'?(year===2026&&month===1?40:year===2026&&month===2?30:year===2026&&month===3?20:year===2026&&month===5?10:year===2025&&month===11?5:year===2025&&month===12?6:null)
 :sourceCollection==='INVIERNO-2025'?(year===2026&&month===4?7:null)
 :sourceCollection==='INVIERNO-2027'?(year===2026&&month===11?8:null):null;
 return {year,month,collection:JSON.parse(filters.collection).replace(/[- ]/g,''),records:value===null?0:1,
 value,sourceValue:value,status:value===null?'missing':'available',warnings:value===null?['Sin registros']:[]};});
 return {source:'bigquery',table:'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_PLAN_FLUJO_INVENTARIO',filters,rows,
 sourceModifiedAt:'2026-11-03T15:03:24.372Z',fetchedAt:'2026-11-15T00:00:00Z',expiresAt:'2099-01-01T00:00:00Z',
 estimatedBytes:1,billedBytes:1,warnings:[]};
 }


 if(u.pathname==='/api/flujo-inventario-gtc/stock-composition'){
 const filters={brand:u.searchParams.get('marca'),className:u.searchParams.get('clase'),year:Number(u.searchParams.get('anio'))};
 return{source:'bigquery',table:'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_PLAN_FLUJO_INVENTARIO',filters,
 sourceVersion:'2026-11-03T15:03:24.372Z',expiresAt:'2099-01-01T00:00:00Z',estimatedBytes:1,billedBytes:1,warnings:['Synthetic unvalidated stock fixture'],
 rows:[2025,2024].flatMap(year=>[['INVIERNO'+(year+1),60],['INVIERNO'+year,10],['VERANO'+year,20],['COLEGIO2006',5],[null,5]].map(([collection,value])=>({
 year,month:12,collection,value,records:1,adjustment:0,warnings:['Coverage unvalidated; published ledger only']})))};
 }
 throw new Error('Unexpected API '+u.pathname);
}

let blockCommercial=false;
function controlledResponseFor(url){
 const u=new URL(url);
 if(u.pathname==='/api/flujo-inventario-gtc/history'&&u.searchParams.get('detalle')==='composicion-comercial'){
 const year=Number(u.searchParams.get('anio')),filters={brand:u.searchParams.get('marca'),className:u.searchParams.get('clase'),year,collection:u.searchParams.get('coleccion'),gender:u.searchParams.get('genero'),type:u.searchParams.get('tipo')};
 if(blockCommercial)return{blocked:true,error:'179511998 bytes exceeds 100 MB',estimatedBytes:179511998};
 return{source:'bigquery',kind:'commercial-composition',table:'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_TBX_VENTA_TRX_INV_ERP_CL',filters,sourceModifiedAt:'2026-11-15T00:00:00Z',snapshotTime:'2026-11-15T00:00:00Z',fetchedAt:'2026-11-15T00:00:00Z',expiresAt:'2099-01-01T00:00:00Z',estimatedBytes:1,billedBytes:1,
 rows:Array.from({length:12},(_,i)=>['BRICK & MORTAR',...names.slice(1)].flatMap(business=>[['INVIERNO-'+year,60],['VERANO-'+year,30],['INVIERNO-'+(year-1),10]].map(([collection,sales])=>({year,month:i+1,business,collection,sales,records:5,invalidSales:0})))).flat()};
 }
 if(u.pathname==='/api/flujo-inventario-gtc/receipts'&&u.searchParams.get('modo')==='composicion'){
  const periods=u.searchParams.get('periodos').split(',').map(k=>({year:Number(k.slice(0,4)),month:Number(k.slice(5))}));
  return{source:'bigquery',kind:'receipt-composition',table:'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_PLAN_FLUJO_INVENTARIO',
   filters:{brand:u.searchParams.get('marca'),className:u.searchParams.get('clase'),periods},historyVersion:'fixture-history',
   sourceModifiedAt:'2026-11-03T15:03:24.372Z',fetchedAt:'2026-11-15T00:00:00Z',expiresAt:'2099-01-01T00:00:00Z',estimatedBytes:1,billedBytes:1,warnings:[],
   rows:periods.flatMap(p=>{const value=69+p.month;
    const base={...p,records:1,invalid:0,negative:0};
    return p.month===11?[{...base,collection:'INVIERNO'+(p.year+1),value:value/3},{...base,collection:'VERANO'+p.year,value:value*2/3}]
     :[{...base,collection:(p.month<6?'INVIERNO':p.month===12?'INVIERNO':'VERANO')+(p.year+(p.month===12?1:0)),value}];
   })};
 }
 return legacyResponseFor(url);
}

function responseFor(url){
 const u=new URL(url),year=Number(u.searchParams.get('anio')||2027),common={source:'bigquery',cacheVersion};
 if(u.pathname==='/api/flujo-inventario-gtc/history'&&u.searchParams.get('detalle')==='composicion-comercial'){
  const body=actual.compositions.find(c=>c.filters.year===year);if(!body)throw Error('Unexpected commercial year '+year);return body;
 }
 if(u.pathname==='/api/flujo-inventario-gtc/receipts'&&u.searchParams.get('modo')==='composicion')return actual.receiptComposition;
 if(u.pathname==='/api/flujo-inventario-sales')return {...common,...(year===2027?actual.data.sales:{brand:'CATERPILLAR',className:'CALZADO',year,scenarios:[]})};
 if(u.pathname==='/api/inventory-history')return {...common,rows:actual.context.history[year]??[],warnings:[],complete:true};
 if(u.pathname==='/api/inventory-annual-plan')return {...common,plan:year===2026?actual.context.plan:null};
 if(u.pathname==='/api/inventory-budget')return {...common,brand:'CATERPILLAR',className:'CALZADO',year:2027,scenario:'2027_E',availability:'missing',warnings:[],rows:[],businesses:[],allZero:false};
 if(u.pathname==='/api/flujo-inventario-gtc/stock-composition')return actual.composition;
 if(u.pathname==='/api/flujo-inventario-gtc/options')return {...controlledResponseFor(url),combinations:['INVIERNO-2027','INVIERNO-2026','INVIERNO-2025','VERANO-2024'].map(collection=>({brand:'CATERPILLAR',className:'CALZADO',collection,gender:'HOMBRE',type:'BOTIN',years:[2025,2026]}))};
 return controlledResponseFor(url);
}

const browser=await chromium.launch({headless:true,channel:'msedge'});const reports=[];
async function setup(){const ctx=await browser.newContext({viewport:{width:1440,height:1000}});
 await ctx.addInitScript(()=>{const RealDate=Date;window.Date=class extends RealDate{constructor(...a){super(...(a.length?a:['2026-11-15T15:00:00Z']));}static now(){return new RealDate('2026-11-15T15:00:00Z').valueOf();}};});
 const calls=[],errors=[];await ctx.route('**/api/**',async route=>{const request=route.request();calls.push({url:request.url(),method:request.method()});
 if(request.method()!=='GET'){await route.fulfill({status:405,body:'Writes forbidden in browser validation'});return;}
 try{const body=responseFor(request.url());await route.fulfill({status:body.blocked?413:200,contentType:'application/json',body:JSON.stringify(body)});}
 catch(e){errors.push(String(e));await route.fulfill({status:500,body:JSON.stringify({error:String(e)})});}});
 const page=await ctx.newPage();page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(String(e)));return{ctx,page,calls,errors};}
async function ready(page,year){await page.locator('#v1').getByRole('heading',{name:'Hoja mensual '+year,exact:true}).waitFor({timeout:15000});
 await page.locator('#v2').getByRole('heading',{name:'Hoja mensual '+year,exact:true}).waitFor({timeout:15000});
 await page.waitForFunction(y=>['v1','v2'].every(id=>{const x=document.querySelector('#'+id+' input[aria-label="Venta neta Ene '+y+' en MM CLP"]');return x&&x.value!==''}),year);}
async function snapshot(page,id){return page.locator('#'+id).evaluate(el=>({
 rows:[...el.querySelectorAll('table.planTable tbody tr')].map(row=>({label:row.querySelector('th')?.textContent,values:[...row.querySelectorAll('td')].map(td=>({input:td.querySelector('input')?.value??null,text:td.textContent}))})),
 kpis:[...el.querySelectorAll('.kpiGrid .kpi')].map(x=>x.textContent),
 charts:[...el.querySelectorAll('.planningChartSvg')].map(x=>x.textContent)
}));}
async function compare(page,label){await page.evaluate(()=>document.activeElement instanceof HTMLElement&&document.activeElement.blur());let a,b;for(let retry=0;retry<60;retry++){a=await snapshot(page,'v1');b=await snapshot(page,'v2');if(JSON.stringify(a)===JSON.stringify(b))return a;await new Promise(r=>setTimeout(r,25));}const diffs=a.rows.flatMap((r,i)=>JSON.stringify(r)===JSON.stringify(b.rows[i])?[]:[{label:r.label,changes:r.values.flatMap((v,j)=>JSON.stringify(v)===JSON.stringify(b.rows[i]?.values[j])?[]:[{cell:j,v1:v,v2:b.rows[i]?.values[j]}])}]);throw new Error('UI parity failed '+label+' '+JSON.stringify({diffs:diffs.slice(0,2),kpi1:a.kpis,kpi2:b.kpis}));}
try{
 const h=await setup(),page=h.page;await page.goto(origin+'/?root=1');
 await page.getByRole('tab',{name:'Planificación · Flujo de Inventario',exact:true}).click();
 await page.getByRole('combobox',{name:/Año planificado/}).selectOption('2026');await page.getByRole('heading',{name:'Hoja mensual 2026',exact:true}).waitFor();await page.waitForTimeout(600);
 await page.getByRole('combobox',{name:/Año planificado/}).selectOption('2027');await page.getByRole('heading',{name:'Hoja mensual 2027',exact:true}).waitFor();
 await page.getByLabel('Colección',{exact:true}).selectOption({label:'INVIERNO-2027'});
 const main=page.getByLabel('Planificación anual por Colección',{exact:true}),generate=main.getByRole('button',{name:'Generar planificación anual',exact:true});
 await page.waitForFunction(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent==='Generar planificación anual');return b&&!b.disabled;});
 assert.equal(await page.getByText(/No se pudo preparar la composición comercial V1:/).count(),0);
 const receipt=m=>page.getByRole('spinbutton',{name:'Ingresos previstos '+m+' 2027 en MM CLP',exact:true});
 const sale=(name,month)=>page.getByRole('spinbutton',{name:'Venta neta '+name+' '+month+' 2027',exact:true});
 const monthNames=['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic'];
 for(const {month,name,sales} of expectedModel.recovered){
  const cell=sale(name,monthNames[month-1]);assert.ok(Math.abs(Number(await cell.inputValue())-sales)<COMMERCIAL_TOLERANCE);
  assert.match(await cell.locator('xpath=ancestor::div[@title][1]').getAttribute('title'),/Referencia alternativa elegible.*2026/);
 }
 assert.ok(Math.abs(Number(await receipt('Abr').inputValue())-expectedModel.rows[3].receipts)<1e-6);
 await generate.click();await page.getByRole('button',{name:'Confirmar y generar',exact:true}).click();
 await page.waitForFunction(()=>document.querySelector('[aria-label="Resultado de planificación anual"]')?.textContent.includes('Planificación anual generada'));
 await page.getByRole('button',{name:'2 decimales',exact:true}).first().click();
 const row=label=>page.locator('table.planTable tbody tr').filter({has:page.locator('th',{hasText:label})}).first();
 const cells=label=>row(label).locator('td:not([data-semester]):not([data-annual])');
 const number=text=>{const m=text.match(/^\s*(-?[\d.]+(?:,\d+)?)/);if(!m)throw Error('Missing amount '+text);return Number(m[1].replaceAll('.','').replace(',','.'));};
 for(const indicator of expectedModel.days){
  const text=await page.getByTestId('financial-days-2027-'+indicator.month).innerText();
  assert.ok(Math.abs(number(text)-indicator.value)<.011,'Financial days '+indicator.month+' '+text);
 }
 for(const[label,field]of[['Stock inicial','opening'],['Stock final proyectado','closing'],['Ingresos previstos','receipts'],['Venta neta proyectada','sales'],['Salidas a costo','cost']]){
  const values=await cells(label).evaluateAll(c=>c.map(x=>x.querySelector('input')?.value??x.textContent));assert.equal(values.length,12);
  for(let i=0;i<12;i++){const value=/^-?[0-9]+(?:\.[0-9]+)?$/.test(values[i])?Number(values[i]):number(values[i]);assert.ok(Math.abs(value-expectedModel.rows[i][field])<.011,label+' '+i+' '+value);}
 }
 for(const[label,field]of[['Venta neta proyectada','sales'],['Salidas a costo','cost']])for(const[selector,months]of[['td[data-semester="H1"]',[1,2,3,4,5,6]],['td[data-semester="H2"]',[7,8,9,10,11,12]],['td[data-annual]',[1,2,3,4,5,6,7,8,9,10,11,12]]]){
   const expected=expectedModel.rows.filter(r=>months.includes(r.month)).reduce((s,r)=>s+r[field],0);assert.ok(Math.abs(number(await row(label).locator(selector).innerText())-expected)<.011);
 }
 const before=(await cells('Stock final proyectado').allTextContents()).map(number);
 await receipt('Abr').fill(String(expectedModel.rows[3].receipts+10));await receipt('Abr').press('Tab');
 const edited=(await cells('Stock final proyectado').allTextContents()).map(number);assert.deepEqual(edited.slice(0,3),before.slice(0,3));for(let i=3;i<12;i++)assert.ok(Math.abs(edited[i]-before[i]-10)<.011);
 await page.getByRole('button',{name:'Restaurar mes Abr 2027',exact:true}).click();assert.deepEqual((await cells('Stock final proyectado').allTextContents()).map(number),before);
 const januarySale=Number(await sale('BRICK & LIFE','Ene').inputValue());
 await sale('BRICK & LIFE','Ene').fill(String(januarySale+10));await sale('BRICK & LIFE','Ene').press('Tab');
 assert.notEqual(number(await cells('Stock final proyectado').first().innerText()),before[0]);
 await page.getByRole('button',{name:'Restaurar mes Ene 2027',exact:true}).click();
 assert.deepEqual((await cells('Stock final proyectado').allTextContents()).map(number),before);
 assert.ok(Math.abs(Number(await sale('BRICK & LIFE','Ene').inputValue())-januarySale)<COMMERCIAL_TOLERANCE);
 const mode=page.getByRole('combobox',{name:'Distribución comercial',exact:true});
 assert.equal(await mode.inputValue(),'conservative');
 await mode.selectOption('signed');
 assert.ok(await page.getByText(/Modo experimental: incluye movimientos comerciales negativos históricos/).isVisible());
 for(const[label,field]of[['Stock inicial','opening'],['Stock final proyectado','closing'],['Ingresos previstos','receipts'],['Venta neta proyectada','sales'],['Salidas a costo','cost']]){
  const values=await cells(label).evaluateAll(c=>c.map(x=>x.querySelector('input')?.value??x.textContent));
  for(let i=0;i<12;i++){const value=/^-?[0-9]+(?:\.[0-9]+)?$/.test(values[i])?Number(values[i]):number(values[i]);assert.ok(Math.abs(value-expectedExperimental.rows[i][field])<.011,'Signed '+label+' '+i+' '+value);}
 }
 for(const indicator of expectedExperimental.days)assert.ok(Math.abs(number(await page.getByTestId('financial-days-2027-'+indicator.month).innerText())-indicator.value)<.011);
 for(const[label,field]of[['Venta neta proyectada','sales'],['Salidas a costo','cost']])for(const[selector,months]of[['td[data-semester="H1"]',[1,2,3,4,5,6]],['td[data-semester="H2"]',[7,8,9,10,11,12]],['td[data-annual]',[1,2,3,4,5,6,7,8,9,10,11,12]]]){
  const expected=expectedExperimental.rows.filter(r=>months.includes(r.month)).reduce((s,r)=>s+r[field],0);
  assert.ok(Math.abs(number(await row(label).locator(selector).innerText())-expected)<.011);
 }
 assert.equal(await generate.isEnabled(),true);
 await generate.click();await page.getByRole('button',{name:'Confirmar y generar',exact:true}).click();
 assert.ok(Math.abs(number(await cells('Stock final proyectado').last().innerText())-expectedExperimental.december)<.011);
 const signedJanuary=Number(await sale('BRICK & LIFE','Ene').inputValue());
 await sale('BRICK & LIFE','Ene').fill(String(actual.aggregateRows[0].sales+1));await sale('BRICK & LIFE','Ene').press('Tab');
 await page.getByLabel('Diferencia comercial frente a V1',{exact:true}).waitFor();assert.equal(await generate.isDisabled(),true);
 await page.getByRole('button',{name:'Restaurar mes Ene 2027',exact:true}).click();assert.equal(await generate.isEnabled(),true);
 await sale('BRICK & LIFE','Ene').fill(String(signedJanuary*.9));await sale('BRICK & LIFE','Ene').press('Tab');
 await mode.selectOption('conservative');assert.ok(Math.abs(Number(await sale('BRICK & LIFE','Ene').inputValue())-januarySale)<COMMERCIAL_TOLERANCE);
 await sale('BRICK & LIFE','Ene').fill(String(januarySale*.95));await sale('BRICK & LIFE','Ene').press('Tab');
 await mode.selectOption('signed');assert.ok(Math.abs(Number(await sale('BRICK & LIFE','Ene').inputValue())-signedJanuary*.9)<COMMERCIAL_TOLERANCE);
 await page.getByRole('button',{name:'Restaurar mes Ene 2027',exact:true}).click();
 assert.ok(Math.abs(number(await cells('Stock final proyectado').last().innerText())-expectedExperimental.december)<.011);
 await page.getByLabel('Colección',{exact:true}).selectOption({label:'VERANO-2024'});
 assert.equal(await mode.inputValue(),'signed');
 const negative=sale('BRICK & LIFE','Ene');assert.ok(Number(await negative.inputValue())<0);assert.equal(await negative.isDisabled(),true);
 assert.equal(await negative.getAttribute('aria-invalid'),'false');
 assert.ok((await negative.locator('xpath=ancestor::div[@title][1]').locator('.planCellNumber').innerText()).startsWith('-'));
 const negativeTotal=page.getByRole('spinbutton',{name:'Venta neta Ene 2027 en MM CLP',exact:true});
 assert.ok(Number(await negativeTotal.inputValue())<0);assert.equal(await negativeTotal.isDisabled(),true);assert.equal(await negativeTotal.getAttribute('aria-invalid'),'false');
 const originalNegative=Number(await negative.inputValue());
 await receipt('Ene').fill(String(Number(await receipt('Ene').inputValue())+1));await receipt('Ene').press('Tab');
 await page.getByRole('button',{name:'Restaurar mes Ene 2027',exact:true}).click();assert.equal(Number(await negative.inputValue()),originalNegative);
 await page.getByLabel('Colección',{exact:true}).selectOption({label:'INVIERNO-2027'});
 await mode.selectOption('conservative');assert.ok(Math.abs(Number(await sale('BRICK & LIFE','Ene').inputValue())-januarySale*.95)<COMMERCIAL_TOLERANCE);
 await page.getByRole('button',{name:'Restaurar mes Ene 2027',exact:true}).click();
 assert.deepEqual((await cells('Stock final proyectado').allTextContents()).map(number),before);
 const count=h.calls.filter(c=>new URL(c.url).searchParams.get('detalle')==='composicion-comercial').length;assert.equal(count,2);
 const all=await page.getByLabel('Colección',{exact:true}).locator('option').first().getAttribute('value');
 await page.getByLabel('Colección',{exact:true}).selectOption(all);
 assert.ok(Math.abs(Number(await page.getByRole('spinbutton',{name:'Venta neta Ene 2027 en MM CLP',exact:true}).inputValue())-actual.aggregateRows[0].sales)<1e-6);
 assert.ok(Math.abs(Number(await receipt('Abr').inputValue())-actual.aggregateRows[3].receipts)<1e-6);
 await page.getByLabel('Colección',{exact:true}).selectOption({label:'INVIERNO-2027'});
 assert.deepEqual((await cells('Stock final proyectado').allTextContents()).map(number),before);
 assert.equal(h.calls.filter(c=>new URL(c.url).searchParams.get('detalle')==='composicion-comercial').length,count);
 assert.ok(h.calls.every(c=>c.method==='GET'));assert.deepEqual(h.errors,[]);
 console.log(JSON.stringify({browser:'Edge',validation:'Real commercial reader bodies and previously checked real V1/H11 data replayed through actual V2 components. Navigation metadata controlled; no corporate authenticated browser session.',
 generateEnabled:true,opening:expectedModel.opening,openingAcceptedByCompoundAction:true,openings:12,closings:12,december:before[11],sales:expectedModel.collection.sales,cost:expectedModel.collection.cost,
 H11Receipts:expectedModel.receiptsCollection,halfYearAndAnnual:true,aprilEditAndRestore:true,recoveredSaleEditAndRestore:true,fallbackTooltips:true,financialDaysChecked:true,signedSheetVerified:true,signedManualIsolation:true,signedDiscrepancyBlocksGeneration:true,negativeCellsProtected:true,signedTotalsAndDays:true,aggregateProtected:true,cacheAcrossCollections:true,commercialGETs:count,getOnly:true,errors:h.errors},null,2));
 await h.ctx.close();
}finally{await browser.close();await new Promise(r=>server.close(r));}
