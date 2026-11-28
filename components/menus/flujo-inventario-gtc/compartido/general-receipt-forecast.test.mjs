import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
registerHooks({ resolve(s,c,next) { try { return next(s,c); } catch(error) {
  if(s.startsWith('.') && c.parentURL) { const u=new URL(s+'.ts',c.parentURL); if(existsSync(u)) return {url:u.href,shortCircuit:true}; } throw error;
} } });
const { historicalMeanReceiptProjection: estimate, withoutMeanReceiptForecast, HISTORICAL_MEAN_RECEIPT_METHOD: method }=await import('./general-receipt-forecast.ts');
const { automaticFinancialContext }=await import('./automatic-financial-context.ts');
const { simulateInventory }=await import('./projection-model.ts');
const { scenarioYearMonths }=await import('./scenario-year.ts');
const { calculatePlanningFinancialDays }=await import('./planning-financial-days.ts');
const { generalHistoricalRatios }=await import('./general-historical-ratios.ts');
const { generalReceiptAnchor }=await import('./intermediate-receipt-anchor.ts');
const { selectV2CommercialMonths, v2CommercialValues }=await import('../../../../lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales-v2.ts');
function fixture(){
 const f=JSON.parse(readFileSync(new URL('./general-receipt-forecast.fixture.json',import.meta.url),'utf8'));
 const scope={brand:'CATERPILLAR',className:'CALZADO',year:2026};
 const history=Object.values(f.histories).flatMap(b=>b.rows.map(r=>({...r,margin:0,source:b.source})));
 const source={ready:true,historyVersion:JSON.parse(f.histories['2026'].cacheVersion).history,sourceModifiedAt:new Date(Number(history[0].daysEvidence.version)).toISOString()};
 const sourced=v2CommercialValues(f.commercial['2026'],scope);
 return {...f,scope,history,source,sourced};
}
function inputs(f,forecast){return {originalSourcesOnly:true,startAfter:{year:2026,month:9},period:{startYear:2026,endYear:2026},growth:0,margin:null,manualOpening:null,salesBases:{},receipts:{},adjustments:{},
 sourcedSales:f.sourced.sales,sourcedCosts:f.sourced.costs,sourcedMargins:f.sourced.margins,...(forecast?{generalReceiptForecast:forecast}:{})};}
function run(f,forecast=estimate(f.scope,f.history,f.source),extra={}){
 const context=automaticFinancialContext(f.history,2026),sim=simulateInventory(context,{...inputs(f,forecast),...extra});
 const rows=scenarioYearMonths(sim.months,f.history,2026,f.sourced.sales,f.sourced.costs,f.sourced.margins,true);return{context,sim,rows,forecast};
}
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-9,a+' != '+b);
const ref=(f,y=2024,m=10)=>f.history.find(r=>r.year===y&&r.month===m);
const receipt=(f,m=10)=>estimate(f.scope,f.history,f.source).months.find(r=>r.month===m);
function freeze(v){if(v&&typeof v==='object'){Object.freeze(v);Object.values(v).forEach(freeze);}return v;}

test('captured monthly means use both original source years without pre-rounding',()=>{const f=fixture(),p=estimate(f.scope,f.history,f.source);assert.equal(p.method,method);
 for(const m of [10,11,12])assert.equal(p.months.find(r=>r.month===m).value,(ref(f,2024,m).receipts+ref(f,2025,m).receipts)/2);
 near(p.months[0].value,342.81471374749996);near(p.months[1].value,514.2927215194501);near(p.months[2].value,487.7133059160001);near(p.months.reduce((n,r)=>n+r.value,0),1344.82074118295);
});
test('provenance identifies source field, formula, selection, revisions and limited confidence',()=>{const f=fixture(),r=receipt(f);for(const text of ['Estimación provisional: promedio del mismo mes de 2024 y 2025','CTO_ACUM_INGRESO','CATERPILLAR / CALZADO','no es recepción confirmada','Confianza limitada',f.source.historyVersion])assert.ok(r.origin.includes(text),text);assert.equal(r.references.length,2);});
test('generic brand and class names do not change the authorized formula',()=>{const f=fixture(),scope={...f.scope,brand:'OTRA MARCA',className:'OTRA CLASE'},p=estimate(scope,f.history,f.source);assert.equal(p.brand,scope.brand);assert.equal(p.className,scope.className);assert.equal(p.months[0].value,receipt(f).value);assert.match(p.months[0].origin,/OTRA MARCA \/ OTRA CLASE/);});
for(const delta of [{year:2027},{year:2025},{className:'__TOTAL_BRAND__'},{brand:''}])test('other year or aggregate context stays outside scope '+JSON.stringify(delta),()=>{const f=fixture();assert.equal(estimate({...f.scope,...delta},f.history,f.source),null);});
for(const state of [{ready:false},{historyVersion:undefined},{sourceModifiedAt:undefined},{sourceModifiedAt:'invalid'}])test('unready or unverifiable source stays pending '+JSON.stringify(state),()=>{const f=fixture(),p=estimate(f.scope,f.history,{...f.source,...state});assert.ok(p.months.every(r=>r.value===null));});
for(const [name,change] of [
 ['missing historical month',f=>f.history.splice(f.history.indexOf(ref(f)),1)],
 ['duplicate historical month',f=>f.history.push({...ref(f)})],
 ['null receipt',f=>ref(f).receipts=null],
 ['negative receipt',f=>ref(f).receipts=-1],
 ['nonfinite receipt',f=>ref(f).receipts=Infinity],
 ['wrong source',f=>ref(f).source='simulation'],
 ['unverified period',f=>ref(f).quality='unverified'],
 ['missing receipt controls',f=>delete ref(f).receiptZeroEvidence],
 ['null Collection income',f=>ref(f).receiptZeroEvidence.nullRows=1],
 ['duplicate Collection controls',f=>ref(f).receiptZeroEvidence.collectionsUnique=false],
 ['mixed source versions',f=>ref(f).daysEvidence.version='1'],
 ['foreign table provenance',f=>ref(f).receiptZeroEvidence.table='unapproved'],
 ['incomplete scope',f=>ref(f).daysEvidence.segmentsComplete=false],
 ['inconsistent activity counters',f=>ref(f).receiptsEvidence=0],
])test(name+' preserves pending, not zero, without borrowing a different month',()=>{const f=fixture();change(f);const p=estimate(f.scope,f.history,f.source);assert.equal(p.months[0].value,null);assert.equal(p.months[1].status,'estimated');assert.match(p.months[0].origin,/ausente|duplicado|inválido|cobertura|evidencia/);});
test('a backed financial zero participates in the mean; absence alone cannot certify zero',()=>{const f=fixture(),r=ref(f);r.receipts=0;r.receiptsEvidence=0;r.receiptZeroEvidence.nonzeroRows=0;r.receiptZeroEvidence.zeroRows=r.collections;assert.equal(receipt(f).value,ref(f,2025).receipts/2);r.daysEvidence.costNonzeroRows=0;assert.equal(receipt(f).value,null);});
test('both backed zeros produce an explicit estimated zero',()=>{const f=fixture();for(const y of [2024,2025]){const r=ref(f,y);r.receipts=0;r.receiptsEvidence=0;r.receiptZeroEvidence.nonzeroRows=0;r.receiptZeroEvidence.zeroRows=r.collections;}assert.equal(receipt(f).value,0);assert.equal(receipt(f).status,'estimated');});
test('estimation and the existing ledger leave frozen source objects untouched',()=>{const f=freeze(fixture()),before=JSON.stringify(f);run(f);assert.equal(JSON.stringify(f),before);});
test('existing general costs, sales and margins remain unchanged, October remains REAL',()=>{const f=fixture(),after=run(f),before=run(f,null);for(let i=0;i<12;i++)for(const key of ['sales','cost','margin','costOrigin','salesOrigin','marginOrigin'])assert.equal(after.rows[i][key],before.rows[i][key],key);assert.equal(after.rows[9].cost,799.399445);assert.match(after.rows[9].costOrigin,/REAL/);});
test('future ledger uses exact source precision, zero adjustments, continuous stock and unchanged DF formula',()=>{const f=fixture(),v=run(f);let stock=4705.665044;for(const row of v.sim.months){assert.equal(row.opening,stock);assert.equal(row.adjustments,0);assert.equal(row.closing,row.opening+row.receipts-row.cost);assert.notEqual(row.closing,Math.round(row.closing*100)/100);stock=row.closing;const df=calculatePlanningFinancialDays(v.rows,2026,row.month);assert.equal(df.value,row.closing/(df.cumulativeCost/(30*row.month)));}near(stock,3786.324085644025);near(calculatePlanningFinancialDays(v.rows,2026,12).value,126.24991452259908);});
test('all January–September rows, including April income and adjustment, stay identical',()=>{const f=fixture(),before=run(f,null),after=run(f);assert.deepEqual(after.rows.slice(0,9),before.rows.slice(0,9));assert.equal(after.rows[3].receipts,0);near(after.rows[3].adjustments,-8.429579);});
test('GMROI and Días Cobertura stay byte-identical',()=>{const f=fixture(),before=run(f,null),after=run(f);const indicators=rows=>generalHistoricalRatios({scope:f.scope,rows,history:f.history,commercial:f.commercial['2026'],budget:f.budget,accounting:f.accounting});assert.deepEqual(indicators(after.rows),indicators(before.rows));});
test('missing October reference blocks the stock trajectory without inventing receipts or adjustments',()=>{const f=fixture();ref(f).receipts=null;const v=run(f);assert.equal(v.sim.months[0].receipts,null);assert.equal(v.sim.months[0].closing,null);for(const r of v.sim.months.slice(1)){assert.equal(r.opening,null);assert.equal(r.closing,null);assert.equal(r.adjustments,0);assert.ok(r.receipts>0);}});
test('missing September stock does not use the published October close',()=>{const f=fixture();f.history=f.history.filter(r=>r.year!==2026||r.month!==9);const v=run(f);assert.equal(v.sim.months[0].opening,null);assert.equal(v.sim.months[0].closing,null);});
test('large actual October/November source values cannot recalibrate the historical receipt mean',()=>{const f=fixture(),expected=estimate(f.scope,f.history,f.source);for(const r of f.history.filter(r=>r.year===2026&&r.month>=10)){r.receipts=999999;r.closing=999999;}assert.deepEqual(estimate(f.scope,f.history,f.source),expected);});
test('manual receipt overrides remain explicit and an empty override does not fall back to the mean',()=>{const f=fixture(),a=run(f,undefined,{receipts:{'2026-10':1.23456789}});assert.equal(a.rows[9].receipts,1.23456789);assert.equal(a.rows[9].receiptsOrigin,'Supuesto manual');assert.equal(a.rows[9].receiptEstimateMethod,undefined);const b=run(f,undefined,{receipts:{'2026-10':NaN}});assert.equal(b.rows[9].receipts,null);});
test('forecast input cannot activate without originalSourcesOnly or leak into 2027',()=>{const f=fixture(),p=estimate(f.scope,f.history,f.source);const before=run(f,null,{originalSourcesOnly:false}),after=run(f,p,{originalSourcesOnly:false});assert.deepEqual(after.sim,before.sim);const input=inputs(f,p);delete input.period;const sim=simulateInventory(automaticFinancialContext(f.history,2026),input);assert.ok(sim.months.filter(r=>r.year!==2026).every(r=>r.receiptEstimateMethod===undefined&&r.receipts===null));});
test('negative stock is preserved as a financial shortfall, without clamp or invented income',()=>{const f=fixture(),v=run(f,undefined,{monthlyCosts:{'2026-10':999999}});assert.ok(v.rows[9].closing<0);assert.equal(v.rows[9].adjustments,0);assert.equal(v.rows[9].receipts,receipt(f).value);});
test('stored financial results cannot change the original-source estimate or ledger',()=>{const f=fixture(),v=run(f),forged=v.sim.months.map(r=>({...r,sales:999999,cost:0,receipts:999999,closing:999999}));assert.deepEqual(run(f,undefined,{savedMonths:forged}).sim,v.sim);});
test('general receipt anchors remain exactly identical and cannot transmit the new mean to GT',()=>{const f=fixture(),before=run(f,null),after=run(f);function anchor(v){const rows=withoutMeanReceiptForecast(v.rows);return generalReceiptAnchor({brand:f.scope.brand,className:f.scope.className,year:2026,ready:true,receiptsReady:true,receiptHistoryVersion:f.source.historyVersion,receiptSourceModifiedAt:f.source.sourceModifiedAt,receiptScenarioId:JSON.stringify(rows.map(r=>[r.month,r.receipts,r.receiptsOrigin])),receiptReferences:v.context.receiptReferences,rows,businesses:{},origin:'Original',sourceVersion:null,scenario:'2026E',hasLocalEdits:false,error:null},true,{},undefined,f.history);}assert.deepEqual(anchor(after),anchor(before));assert.ok(anchor(after).months.every(m=>m.value===null));assert.ok(after.rows.slice(9).every(r=>r.receipts>0));});
test('F.3.2 adds no endpoint or automatic saved-plan source and is gated to visible general planning',()=>{const ws=readFileSync(new URL('../proyecciones/flujo-inventario-gtc-proyecciones.tsx',import.meta.url),'utf8');assert.match(ws,/generalReceiptForecast = showHistoricalRatios \?/);assert.match(ws,/rows: receiptAnchorRows/);assert.doesNotMatch(ws,/useAnnualInventoryPlan|savedMonths:|inventory-receipts/);const helper=readFileSync(new URL('./general-receipt-forecast.ts',import.meta.url),'utf8');assert.doesNotMatch(helper,/fetch\(|BigQuery\(|CTO.*COMPRA/);});
