import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
registerHooks({ resolve(s, c, next) { try { return next(s, c); } catch (e) {
  if (s.startsWith('.') && c.parentURL) { const url = new URL(s + '.ts', c.parentURL); if (existsSync(url)) return { url: url.href, shortCircuit: true }; } throw e;
} } });
const { replenishmentIncomeOverview: overview } = await import('./intermediate-replenishment-presentation.ts');
const { distributeBaseCommercial, baseReceiptAnchor } = await import('./intermediate-base-planning.ts');
const { simulateJointReplenishment } = await import('./intermediate-replenishment.ts');
const { generalReceiptAnchor } = await import('./intermediate-receipt-anchor.ts');
const { buildProjectionContext, simulateInventory } = await import('./projection-model.ts');
const { scenarioYearMonths } = await import('./scenario-year.ts');
const { inventoryUnits: q } = await import('./inventory-distribution-money.ts');
const json = name => JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8'));
const all = '__GTC_ALL__';
function fixture() {
  const s = json('./observed-inventory-financial-days.fixture.json').snapshot;
  const ref = json('./commercial-monthly-gt.fixture.json').commercialReference;
  s.commercialReference = { ...ref, rows: [...ref.rows, ...json('./base-planning-reference.fixture.json').rows] };
  const c = distributeBaseCommercial(s, json('../../../../lib/menus/flujo-inventario-gtc/compartido/monthly-commercial.fixture.json').totals, { recoverCoverage: true });
  const h = json('./intermediate-receipt-history.fixture.json').histories;
  const history = Object.values(h).flatMap(x => x.rows.map(r => ({ ...r, margin: 0, source: 'bigquery' })));
  const ctx = buildProjectionContext(history);
  const sim = simulateInventory(ctx, { period: { startYear: 2026, endYear: 2026 }, growth: 0, margin: null, manualOpening: null, salesBases: {}, receipts: {}, adjustments: {} });
  const raw = generalReceiptAnchor({ brand: s.brand, className: s.className, year: 2026, ready: true, receiptsReady: true,
    receiptScenarioId: 'capture', receiptHistoryVersion: JSON.parse(h['2026'].cacheVersion).history,
    receiptSourceModifiedAt: s.sources.financial.version, receiptReferences: ctx.receiptReferences, rows: scenarioYearMonths(sim.months, history, 2026) }, true, {}, undefined, history);
  const a = baseReceiptAnchor(s, raw, { historicalHypothesis: true });
  const d = simulateJointReplenishment(s, c, a, { scenario: 'base-september', allocationPolicy: 'future-coverage', now: Date.parse(s.checkedAt) });
  return { s, c, a, d, scope: { brand: s.brand, className: s.className, year: 2026, gender: JSON.stringify('MUJER'), type: all, collection: all } };
}

const {createReadOnlyFetcher}=await import('./read-only-request.ts');
const {reconstruct2026Segment,reconstructionSourceRevision,COMPLETE_RECONSTRUCTION_OPTIONS}=await import('./segment-reconstruction-2026.ts');
const {createSegmentReconstructionReader,SEGMENT_READS}=await import('../../../../app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/history/segment-reader.ts');
const {createGtcHistoryGet}=await import('../../../../app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/history/handler.ts');
const {distributeIntermediateReceipts}=await import('./intermediate-receipt-distribution.ts');
const {automaticFinancialContext}=await import('./automatic-financial-context.ts');
const originalInputs={originalSourcesOnly:true,startAfter:{year:2026,month:9},period:{startYear:2026,endYear:2026},growth:0,margin:null,manualOpening:null,salesBases:{},receipts:{},adjustments:{}};
function automatic(f,extra={}) {
 const history=Object.values(json('./intermediate-receipt-history.fixture.json').histories).flatMap(h=>h.rows.map(r=>({...r,margin:0,source:'bigquery'})));
 const ctx=automaticFinancialContext(history,2026);
 return {history,ctx,sim:simulateInventory(ctx,{...originalInputs,...extra})};
}
test('automatic stock, costs and receipts are independent of absent/forged/altered annual plans',()=>{
 const f=fixture(),base=automatic(f).sim;
 for(const savedMonths of [undefined,[],base.months.map(r=>({...r,opening:999999,closing:888888,sales:777777,cost:666666,receipts:555555,adjustments:444444,receiptsOrigin:'Plan guardado en BigQuery'}))]) {
  assert.deepEqual(automatic(f,{savedMonths}).sim,base);
 }
 assert.equal(base.months[0].month,10);assert.equal(base.months[0].opening,4705.665044);
 for(const m of base.months){assert.equal(m.receipts,null);assert.equal(m.adjustments,0);assert.equal(m.closing,null);}
 assert.equal(base.months[1].opening,null);
});
test('historical receipts remain original; unknown receipt is not converted to zero or a residual adjustment',()=>{
 const f=fixture(),{history,sim}=automatic(f),rows=scenarioYearMonths(sim.months,history,2026,{}, {}, {},true);
 assert.equal(rows[0].receipts,history.find(r=>r.year===2026&&r.month===1).receipts);assert.equal(rows[8].receipts,history.find(r=>r.year===2026&&r.month===9).receipts);
 assert.equal(rows[3].receipts,null);assert.equal(rows[3].adjustments,null);
 assert.equal(rows[9].receipts,null);assert.equal(rows[9].adjustments,0);
});
test('saved-plan anchors cannot reach either receipt allocation engine',()=>{
 const f=fixture(),bad={...f.a,months:f.a.months.map(m=>({...m,value:999999,kind:'saved-plan'}))};
 const a=baseReceiptAnchor(f.s,bad);assert.ok(a.months.every(m=>m.value===null));
 const direct=simulateJointReplenishment(f.s,f.c,bad,{scenario:'base-september',allocationPolicy:'future-coverage',now:Date.parse(f.s.checkedAt)});
 assert.ok(direct.months.every(m=>m.budget===null));
 assert.ok(distributeIntermediateReceipts(f.s,bad).months.every(m=>m.total===null));
 const automaticDistribution=simulateJointReplenishment(f.s,f.c,a,{scenario:'base-september',allocationPolicy:'future-coverage',now:Date.parse(f.s.checkedAt)});
 assert.equal(automaticDistribution.lastObservedMonth,9);assert.equal(automaticDistribution.months.length,3);
 assert.ok(automaticDistribution.months.every(m=>m.rows.every(r=>r.closing===null)));
});
test('2025 budget scenario remains an explicit diagnostic hypothesis, never the automatic fallback',()=>{
 const f=fixture();assert.deepEqual(f.d.months.map(m=>m.budget),['591.509217678','816.308074628','227.559732324']);
 const v=overview(f.d,f.scope,f.a);
 assert.equal(v.totals.assigned,'13.718194222');assert.equal(v.totals.residual,'1621.658830408');
 assert.ok(baseReceiptAnchor(f.s,f.a).months.every(m=>m.value===null));
});
test('annual endpoints are rejected before network access for logical and direct private URLs',async()=>{
 let calls=0;const read=createReadOnlyFetcher(async()=>{calls++;throw Error('annual unavailable');});
 for(const url of ['/api/inventory-annual-plan','/api/flujo-inventario-gtc/annual-plan']) await assert.rejects(read(url));
 assert.equal(calls,0);
});
const scope={brand:'BRAND',className:'CLASS',year:2026,collection:'"INVIERNO-2026"',gender:'"MUJER"',type:'"BOTIN"'};
function sourceClient(mode){
 const log=[];const client={dataset(){return{table(name){log.push(['metadata',name]);const spec=SEGMENT_READS.find(s=>'ft_cl_planificacion_'+s.table===name);
 if(spec.key==='plan'&&mode==='error')throw Error('annual unavailable');
 return{async getMetadata(){return[{lastModifiedTime:'1794420598575',schema:{fields:spec.required.map(name=>({name,type:'STRING'}))}}]}};}}},
 async createQueryJob(o){log.push([o.dryRun?'dry':'query',o.query]);return[o.dryRun?{metadata:{statistics:{totalBytesProcessed:'100'}}}:{async getQueryResults(){return[[]]},async getMetadata(){return[{statistics:{totalBytesProcessed:'100',query:{totalBytesBilled:'100'}}}]}}];}};
 return{client,log};
}
test('automatic Collection metadata, SQL and cached responses never depend on the annual table',async()=>{
 for(const mode of ['absent','different-plan','error']){
  const {client,log}=sourceClient(mode),read=createSegmentReconstructionReader(client,'us-east4',()=>1000);
  const auto=await read(scope);assert.deepEqual(auto.plan,[]);assert.equal(auto.sources.plan,undefined);
  assert.equal(log.some(x=>x[1].includes('TB_FLUJO_INVENTARIO_ANUAL')),false);
  await read(scope,false,true); // explicit Collection-only recovery populates a DIFFERENT cache key
  const n=log.length;assert.deepEqual(await read(scope),auto);assert.equal(log.length,n);
 }
});
test('Collection recovery is requested only with the explicit request parameter',async()=>{
 const calls=[];const get=createGtcHistoryGet(async()=>({user:{},status:200,error:null}),async()=>{},undefined,undefined,async(...args)=>{calls.push(args);return{};});
 const params=new URLSearchParams({marca:scope.brand,clase:scope.className,anio:'2026',coleccion:scope.collection,genero:scope.gender,tipo:scope.type,detalle:'reconstruccion-2026'});
 await get(new Request('http://test/?'+params));assert.equal(calls[0][2],false);
 params.set('recuperarPlan','1');await get(new Request('http://test/?'+params));assert.equal(calls[1][2],true);
});

test('a missing September or an actual October close cannot move the fixed cutoff',()=>{
 const f=fixture(),{history}=automatic(f);
 const noSeptember=history.filter(r=>!(r.year===2026&&r.month===9));
 const ctx=automaticFinancialContext(noSeptember,2026);assert.equal(ctx.base,null);
 const sim=simulateInventory(ctx,originalInputs);assert.equal(sim.months[0].month,10);assert.equal(sim.months[0].opening,null);
 const zero=structuredClone(history);zero.find(r=>r.year===2026&&r.month===9).closing=0;
 assert.equal(automaticFinancialContext(zero,2026).base.closing,0);
 const changed=structuredClone(history);changed.find(r=>r.year===2026&&r.month===10).closing=999999;
 assert.deepEqual(automaticFinancialContext(changed,2026),automaticFinancialContext(history,2026));
});

test('automatic cache rejects annual responses even with a custom transport',async()=>{
 const {createPlanningDataCache}=await import('./planning-data-cache.ts');
 let calls=0;const cache=createPlanningDataCache(async()=>{calls++;return Response.json({source:'bigquery',cacheVersion:'{}',plan:{receipts:999999}});});
 for(const url of ['/api/inventory-annual-plan?anio=2026','/api/flujo-inventario-gtc/annual-plan?anio=2026']) await assert.rejects(cache.read(url));
 assert.equal(calls,0);
});
test('automatic references cannot cross brand, class, year or source revisions',()=>{
 const f=fixture();for(const delta of [{brand:'OTHER'},{className:'OTHER'},{year:2027},{sourceModifiedAt:'other-version'}]) assert.equal(baseReceiptAnchor(f.s,{...f.a,...delta}),null);
});

test('the V2 grid adapter has no saved-plan financial or reference input',()=>{
 const sheet=readFileSync(new URL('../planificacion/flujo-inventario-gtc-planificacion.tsx',import.meta.url),'utf8');
 assert.doesNotMatch(sheet,/persistence|AnnualInventoryPlan|previousYearSales.*plan|stored\.coverageDays|stored\.gmroi/);
 const workspace=readFileSync(new URL('../proyecciones/flujo-inventario-gtc-proyecciones.tsx',import.meta.url),'utf8');
 assert.doesNotMatch(workspace,/useAnnualInventoryPlan|savedMonths:|plan\.businessDetails/);
});
