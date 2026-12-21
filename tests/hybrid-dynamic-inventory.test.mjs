// SYNTHETIC ONLY: no saved plans, source queries, SQL, metadata calls or server access.
import test from 'node:test';
import assert from 'node:assert/strict';
import {syntheticCompleteNormalSources,contexts,sha,forbiddenCalls} from './fixtures/hybrid-normal-sources.mjs';
import {deriveHybridReceiptSnapshot,hybridReceiptSource} from '../components/menus/flujo-inventario-gtc/compartido/planning-hybrid-receipts.ts';
import {deriveHybridStockSnapshot,hybridStockSource} from '../components/menus/flujo-inventario-gtc/compartido/planning-hybrid-stocks.ts';
import {hybridInventoryStockCalendar,hybridDirectReceiptProtected} from '../components/menus/flujo-inventario-gtc/compartido/planning-hybrid-financial-calendar.ts';
import {hybridReceiptMonth,hybridPilotPolicy} from '../components/menus/flujo-inventario-gtc/compartido/planning-hybrid-compatibility.ts';
import {observedPlanningSnapshotRevision,validateObservedPlanningSnapshot} from '../components/menus/flujo-inventario-gtc/compartido/observed-inventory-planning.ts';
import {distributeBaseCommercial,baseReceiptAnchor} from '../components/menus/flujo-inventario-gtc/compartido/intermediate-base-planning.ts';
import {historicalMeanReceiptProjection} from '../components/menus/flujo-inventario-gtc/compartido/general-receipt-forecast.ts';
import {connectEstimatedReceiptAnchor} from '../components/menus/flujo-inventario-gtc/compartido/intermediate-receipt-anchor.ts';
import {simulateJointReplenishment} from '../components/menus/flujo-inventario-gtc/compartido/intermediate-replenishment.ts';
import {hybridIndicatorInputs} from '../components/menus/flujo-inventario-gtc/compartido/planning-hybrid-indicator-inputs.ts';
import {createIntermediatePlanningAdapter} from '../components/menus/flujo-inventario-gtc/compartido/intermediate-planning-adapter.ts';
import {auxiliaryCoverageCosts} from '../components/menus/flujo-inventario-gtc/compartido/coverage-cost-horizon.ts';
import {preparePlanningRuntime,EXPERIMENTAL_PLANNING_POLICIES as policies} from '../components/menus/flujo-inventario-gtc/compartido/planning-scenario-runtime.ts';
import {createPlanningEditorEngine} from '../components/menus/flujo-inventario-gtc/compartido/planning-scenario-editor-engine.ts';
import {selectV2CommercialMonths} from '../lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales-v2.ts';
import {buildObservedPlanningSnapshot} from '../app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/history/observed-reader.ts';

const context=contexts[0],f=await syntheticCompleteNormalSources(context),now=f.clock.value;
const response=async(resource,year=2026)=>await (await f.get(resource,{nextUrl:new URL('http://synthetic.invalid?anio='+year)})).json();
const base=await response('history'),bundleTemplate=await response('hybrid-sources'),totals=await response('sales'),catalog=await response('options');
const history=(await Promise.all([2024,2025,2026].map(year=>response('financial-history',year)))).flatMap(p=>p.rows);
const budget=await response('budget',2027),accounting=await response('accounting-margin');
const groups=base.study.input.composition.groups,identity=bundleTemplate.identity,historyVersion='synthetic-history';
const mean=historicalMeanReceiptProjection(context,history,{ready:true,historyVersion,sourceModifiedAt:base.sources.financial.version});
const anchor=baseReceiptAnchor(base,connectEstimatedReceiptAnchor({...context,source:'effective-v2-general-plan',unit:'MMCLP',ready:true,id:'synthetic',historyVersion,sourceModifiedAt:base.sources.financial.version,months:[10,11,12].map(month=>({month,kind:'pending',value:null,origin:'synthetic',reason:'synthetic'}))},mean));
const options={scenario:'base-september',allocationPolicy:'future-coverage',now};
const scope=(type=groups[0].type,gender=groups[0].gender)=>({...context,collection:'__GTC_ALL__',gender:JSON.stringify(gender),type:type===null?'__GTC_ALL__':JSON.stringify(type)});
const cost=g=>Number(base.study.input.months[0].costs.find(r=>r.groupId===g.id).value);
function bundle(){
 const b=structuredClone(bundleTemplate);
 for(const month of [9,10,11])for(const [i,g]of groups.entries()){
  b.tables.stock.rows.push({ANO:2026,MES:month,GENERO_ID:String(i),GENERO_NAME:g.gender,TIPO_NAME:g.type,COLECCION_NAME:'SYNTHETIC',TEMPORADA_COLECCION_NAME:'SYNTHETIC',
    TIENDA_NAME:'SYNTHETIC',TIENDA_NAME_NO_ESTANDAR:'SYNTHETIC',CENTRO_COSTO_HOST:'TEST',CANAL_NAME:'TEST',CADENA_NAME:'TEST',MARCA_ID:'TEST',MARCA_NAME:context.brand,CLASE_ID:'TEST',CLASE_NAME:context.className,STOCK_COST:String(cost(g)*(20-(month-9)*2)*1e6),STOCK_UNIT:'100'});
  b.tables.receipts.rows.push({ANO:2026,MES:month,GENERO_ID:String(i),GENERO_NAME:g.gender,TIPO_NAME:g.type,COLECCION_NAME:'SYNTHETIC',source_rows:1,known_cost_rows:1,known_unit_rows:1,
    null_cost_rows:0,null_unit_rows:0,zero_cost_rows:0,negative_cost_rows:0,zero_unit_rows:0,negative_unit_rows:0,opposite_sign_rows:0,receipts_original_unit:String(cost(g)*1e6),units_original:'1'});
 }
 for(const t of Object.values(b.tables))t.capture.resultHash=sha(JSON.stringify(t.rows));
 return b;
}
function build(change=()=>{}){
 const b=bundle();change(b);
 const s=deriveHybridStockSnapshot(deriveHybridReceiptSnapshot(base,hybridReceiptSource(b,identity.permissionScope),now,history),hybridStockSource(b,identity.permissionScope),now);
 const c=distributeBaseCommercial(s,totals,{recoverCoverage:true,alignOctoberActual:true}),d=simulateJointReplenishment(s,c,anchor,options);
 return {s,c,d,b};
}
const current=build(),flow=(d,month,id=groups[0].id)=>d.months.find(m=>m.month===month).rows.find(r=>r.id===id);
const input=(x=current)=>hybridIndicatorInputs(x.s,x.c,x.d,scope(),now);
test.afterEach(()=>assert.equal(forbiddenCalls(),0));

test('new stock and receipts enter independently after the commercial historical window, preserving continuity and General budgets',()=>{
 assert.equal(current.d.independentInventory,true);assert.equal(current.s.study.input.months.at(-1).month,9);
 for(const month of [10,11]){const r=flow(current.d,month);assert.equal(r.stockOrigin,'direct-conditioned');assert.equal(r.receiptOrigin,'direct-conditioned');assert.equal(Number(r.receipts),cost(groups[0]));assert.equal(Number(r.closing),cost(groups[0])*(20-(month-9)*2));}
 assert.equal(flow(current.d,11).opening,flow(current.d,10).closing);assert.equal(flow(current.d,12).opening,flow(current.d,11).closing);
 for(const m of current.d.months){assert.equal(Number(m.assigned)+Number(m.residual),Number(m.budget));assert.equal(m.budget,String(anchor.months.find(p=>p.month===m.month).value));}
 assert.equal(current.s.sources.financial.version,base.sources.financial.version);
});
test('a stock without receipts, or receipts without stock, remains independently usable',()=>{
 const noReceipts=build(b=>b.tables.receipts.rows=b.tables.receipts.rows.filter(r=>r.MES!==11));
 assert.equal(flow(noReceipts.d,11).stockOrigin,'direct-conditioned');assert.equal(flow(noReceipts.d,11).receiptOrigin,'projected');assert.equal(input(noReceipts).stock(groups[0],11),cost(groups[0])*16);
 const noStock=build(b=>b.tables.stock.rows=b.tables.stock.rows.filter(r=>r.MES!==11));
 assert.equal(flow(noStock.d,11).receiptOrigin,'direct-conditioned');assert.equal(flow(noStock.d,11).stockOrigin,'projected');assert.equal(flow(noStock.d,12).opening,flow(noStock.d,11).closing);
});
test('a later compatible close recovers an anchor without inventing missing costs or movements',()=>{
 const c=structuredClone(current.c);const frame=c.months.find(m=>m.month===10);frame.unassignedCost=frame.allocations[0].cost;frame.allocations[0].cost=null;frame.status='partial';
 const d=simulateJointReplenishment(current.s,c,anchor,options),r=flow(d,10);
 assert.equal(r.cost,null);assert.equal(r.adjustments,null);assert.equal(r.stockOrigin,'direct-conditioned');assert.equal(Number(r.closing),cost(groups[0])*18);
 assert.equal(flow(d,11).opening,r.closing);
});
test('December can become direct as well; no November cutoff is introduced',()=>{
 const x=build(b=>{for(const t of Object.values(b.tables))t.rows.push(...t.rows.filter(r=>r.MES===11).map(r=>({...r,MES:12})));});
 assert.equal(flow(x.d,12).stockOrigin,'direct-conditioned');assert.equal(flow(x.d,12).receiptOrigin,'direct-conditioned');
 assert.equal(input(x).stock(groups[0],12),cost(groups[0])*16);
});
test('the reconstruction window can advance beyond September independently of later direct closures',()=>{
 const commercial=[...base.commercialReference.rows,...base.commercial,...base.commercial.filter(r=>r.month===1).map(r=>({...r,month:10}))];
 const financial=history.map(r=>({year:r.year,month:r.month,collection:'SYNTHETIC',opening:r.opening,closing:r.closing,receipts:r.receipts,cost:r.cost,sales:r.sales,adjustments:r.adjustments}));
 financial.push({...financial.find(r=>r.year===2026&&r.month===1),month:10});
 const data={schemaVersion:2,source:'bigquery',kind:'reconstruction-2026',...context,sources:base.sources,fetchedAt:base.fetchedAt,errors:{},financial,commercial,commercialBusinesses:commercial.map(r=>({...r,business:'BRICK & LIFE'})),original:financial.map(r=>({year:r.year,month:r.month,collection:r.collection,closing:r.closing,records:1,invalid:0,invalidDates:0,dates:['01-01-'+r.year]})),receipts:[],toolbox:[],plan:[]};
 const initial=buildObservedPlanningSnapshot(data,now),b=bundle();
 const updatedHistory=[...history,{...history.find(r=>r.year===2026&&r.month===1),month:10}];
 const s=deriveHybridStockSnapshot(deriveHybridReceiptSnapshot(initial,hybridReceiptSource(b,identity.permissionScope),now,updatedHistory),hybridStockSource(b,identity.permissionScope),now);
 const c=distributeBaseCommercial(s,totals,{recoverCoverage:true,alignOctoberActual:true}),d=simulateJointReplenishment(s,c,anchor,options);
 assert.equal(d.lastObservedMonth,10);assert.deepEqual(d.months.map(m=>m.month),[11,12]);
 assert.equal(Number(flow(d,11).opening),cost(groups[0])*18);assert.equal(hybridIndicatorInputs(s,c,d,scope(),now).stock(groups[0],11),cost(groups[0])*16);
});
test('each branch uses its own compatible closes, and incomplete receipt coverage is not generalized to its siblings',()=>{
 const x=build(b=>{b.tables.stock.rows=b.tables.stock.rows.filter(r=>r.MES!==11||r.GENERO_NAME!==groups[0].gender||r.TIPO_NAME!==groups[0].type);b.tables.receipts.rows=b.tables.receipts.rows.filter(r=>r.MES!==11||r.GENERO_NAME!==groups[0].gender||r.TIPO_NAME!==groups[0].type);});
 assert.equal(flow(x.d,11).stockOrigin,'projected');assert.equal(flow(x.d,11).receiptOrigin,'projected');
 assert.equal(flow(x.d,11,groups[1].id).stockOrigin,'direct-conditioned');assert.equal(flow(x.d,11,groups[1].id).receiptOrigin,'direct-conditioned');
 for(const g of groups)assert.equal(flow(x.d,12,g.id).opening,flow(x.d,11,g.id).closing);
});
test('nulls, missing records, duplicate stock keys and excess receipts retain their evidence and fallback',()=>{
 for(const change of [b=>b.tables.stock.rows.find(r=>r.MES===11).STOCK_COST=null,b=>b.tables.stock.rows.push({...b.tables.stock.rows.find(r=>r.MES===11)})]){
  const x=build(change),decision=hybridInventoryStockCalendar(x.s).get(JSON.stringify([2026,11,groups[0].id]));assert.equal(decision.direct,null);assert.notEqual(flow(x.d,11).stockOrigin,'direct-conditioned');
 }
 const excess=build(b=>b.tables.receipts.rows.find(r=>r.MES===11).receipts_original_unit='999999999999999');
 assert.equal(flow(excess.d,11).receiptOrigin,'projected');assert.match(flow(excess.d,11).reason,/escala|supera/i);
});
test('an explicit source zero is direct; an absent receipt is not labeled as zero observed',()=>{
 const x=build(b=>{const r=b.tables.receipts.rows.find(r=>r.MES===11);r.receipts_original_unit='0';r.zero_cost_rows=1;});
 assert.equal(flow(x.d,11).receipts,'0');assert.equal(flow(x.d,11).receiptOrigin,'direct-conditioned');
 const b=bundle();const rows=b.tables.receipts.rows.filter(r=>r.MES===11);assert.equal(hybridReceiptMonth(context,11,[],groups).availability,'absent');assert.equal(hybridReceiptMonth(context,11,rows,groups).availability,'available');
});
test('DF, coverage and commercial GMROI use the same effective closings without requiring unknown movements',()=>{
 const h=auxiliaryCoverageCosts(current.s,current.c,budget,now),adapter=createIntermediatePlanningAdapter({context,catalog,state:'ready',finance:{snapshot:current.s,loading:false,error:null},commercial:{distribution:current.c,loading:false,error:null},projectedReceipts:null,replenishment:current.d,coverageHorizon:h,now:()=>now});
 const view=adapter.read(scope());assert.equal(view.rows.find(r=>r.id==='closing').cells[10].value,cost(groups[0])*16);
 for(const id of ['financial-days','coverage-days','gmroi'])assert.notEqual(view.indicator(id,{kind:'month',year:2026,month:11}).value,null,id);
 const g=adapter.read(scope(null));assert.notEqual(g.indicator('financial-days',{kind:'month',year:2026,month:11}).value,null);
});
test('existing pilot exceptions remain unchanged, and receipt evidence is generic across contexts',()=>{
 assert.deepEqual(hybridPilotPolicy({brand:'CATERPILLAR',className:'CALZADO',year:2026},9),{originalOnly:true,scale:false,materialityClp:0});
 for(const c of contexts){const rows=bundle().tables.receipts.rows.filter(r=>r.MES===11);assert.equal(hybridReceiptMonth(c,11,rows,groups).reason,'');}
});
test('old snapshots retain their previous interpretation without modifying their saved content',()=>{
 const old=structuredClone(current.s);delete old.hybridStocks.calendar;old.revision=observedPlanningSnapshotRevision(old);
 validateObservedPlanningSnapshot(old,context,now);const before=JSON.stringify(old),c=distributeBaseCommercial(old,totals,{recoverCoverage:true,alignOctoberActual:true}),d=simulateJointReplenishment(old,c,anchor,options);
 assert.equal(d.independentInventory,undefined);assert.equal(JSON.stringify(old),before);
});
test('applied edits preserve all scopes, source-backed receipts and closings; incompatible receipt edits reject atomically',async()=>{
 const {s,c,d}=current,h=auxiliaryCoverageCosts(s,c,budget,now),viewInput={context,catalog,state:'ready',finance:{snapshot:s,active:true,loading:false,error:null},commercial:{distribution:c,loading:false,error:null},projectedReceipts:null,replenishment:d,coverageHorizon:h,now:()=>now,includeBusinessDetails:true};
 const adapter=createIntermediatePlanningAdapter(viewInput),revisions={snapshot:s.revision,toolbox:totals.cacheVersion,commercial:c.revision};
 const prepared=await preparePlanningRuntime({input:{context,datasetId:'synthetic-dynamic',expectedDatasetId:'synthetic-dynamic',revisions,expectedRevisions:revisions,commercial:c,totals,businesses:totals,readScope:p=>adapter.read(p),state:'ready'},
   inventory:{policy:'fixed-original-m2',snapshot:s,anchor,history,historyVersion,sourceModifiedAt:s.sources.financial.version,now},indicators:{catalog,budget,accounting,reference:null,now},generalMonths:selectV2CommercialMonths(totals,context).map(p=>({month:p.month,sales:p.sales,cost:p.cost})),adapter,viewInput});
 const original=prepared.session.original,engine=createPlanningEditorEngine(original,prepared.session.sources,policies,()=>now),target={kind:'type',gender:groups[0].gender,type:groups[0].type};
 assert.equal(original.inventory.scopes.length,26);assert.equal(hybridDirectReceiptProtected(original,target,11),true);assert.equal(hybridDirectReceiptProtected(original,target,12),false);
 let r=engine.run({kind:'commit',cell:{key:'receipt',scope:target,month:11,field:'receipt-assignment'},text:'5'});assert.match(r.error,/directa protegida/);assert.equal(engine.getSession().applied.version,0);
 engine.run({kind:'discard'});
 r=engine.run({kind:'commit',cell:{key:'sale',scope:target,month:12,field:'sales'},text:String(cost(groups[0])*2+1)});assert.equal(r.error,null);
 r=engine.run({kind:'apply',sources:prepared.session.sources});assert.equal(r.error,null);assert.equal(r.session.applied.version,1);
 const applied=r.session.applied.financial.scenario;assert.equal(applied.inventory.scopes.length,26);
 assert.equal(flow(applied.inventory.distribution,11).closing,flow(d,11).closing);assert.equal(flow(applied.inventory.distribution,11).receipts,flow(d,11).receipts);
 assert.equal(applied.inventory.general[10].closing,original.inventory.general[10].closing);
 assert.equal(original.inventory.source.hybridFinancialPreparation.scopes.find(p=>p.id===groups[0].id).lastDirectStockMonth,11);
});
