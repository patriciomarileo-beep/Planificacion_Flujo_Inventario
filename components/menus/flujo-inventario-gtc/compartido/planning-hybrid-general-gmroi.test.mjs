import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {capturedIntermediateContext} from './intermediate-planning-adapter.fixtures.mjs';
const {generalProjectedGmroi:calculate}=await import('./general-projected-gmroi.ts');
const {generalHistoricalRatios}=await import('./general-historical-ratios.ts');
const {generalCoverageDays}=await import('./planning-coverage-adapter.ts');
const {historicalMeanReceiptProjection}=await import('./general-receipt-forecast.ts');
const {automaticFinancialContext}=await import('./automatic-financial-context.ts');
const {simulateInventory}=await import('./projection-model.ts');
const {scenarioYearMonths}=await import('./scenario-year.ts');
const {v2CommercialValues,selectV2CommercialMonths}=await import('../../../../lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales-v2.ts');
const read=n=>JSON.parse(readFileSync(new URL(n,import.meta.url),'utf8'));
const f=await capturedIntermediateContext();
function withRows(input){
 const sourced=v2CommercialValues(input.commercial,input.scope);
 const forecast=historicalMeanReceiptProjection(input.scope,input.history,{ready:true,
  historyVersion:JSON.parse(f.f.histories['2026'].cacheVersion).history,sourceModifiedAt:f.s.sources.financial.version});
 const sim=simulateInventory(automaticFinancialContext(input.history,2026),{originalSourcesOnly:true,startAfter:{year:2026,month:9},
  period:{startYear:2026,endYear:2026},growth:0,margin:null,manualOpening:null,salesBases:{},receipts:{},adjustments:{},
  sourcedSales:sourced.sales,sourcedCosts:sourced.costs,sourcedMargins:sourced.margins,generalReceiptForecast:forecast});
 return {...input,rows:scenarioYearMonths(sim.months,input.history,2026,sourced.sales,sourced.costs,sourced.margins,true)};
}
const base=withRows({scope:f.context,history:Object.values(f.f.histories).flatMap(h=>h.rows.map(r=>({...r,source:h.source,margin:0}))),
 commercial:read('./hybrid-monthly-toolbox.fixture.json').totals,
 accounting:read('./hybrid-general-accounting.fixture.json').accounting,
 budget:read('./hybrid-indicator-auxiliary.fixture.json').budget});
const fixture=()=>structuredClone(base),hybrid=input=>calculate(input,undefined,undefined,'hybrid');
const point=(i,m=11)=>i.accounting.months.find(p=>p.month===m);
const near=(a,b)=>assert(a!==null&&b!==null&&Math.abs(a-b)<1e-10,a+' != '+b);

test('same-revision saved November REAL and December FORECAST recover the original accounting formula only for Hybrid',()=>{
 const input=fixture(),before=JSON.stringify(input),result=hybrid(input);
 assert.deepEqual(selectV2CommercialMonths(input.commercial,input.scope).slice(9).map(p=>p.origin),['REAL','REAL','FORECAST']);
 assert.equal(calculate(input)[10].indicator.value,null);assert.equal(calculate(input)[11].indicator.value,null);
 let margin=0,stocks=0;
 for(const {month,indicator} of result){margin+=point(input,month).value;stocks+=input.rows[month-1].closing;
  near(indicator.cumulativeMargin,margin);near(indicator.averageStock,stocks/month);
  near(indicator.value,(margin/month*12)/(stocks/month));}
 assert.equal(result[10].indicator.value.toFixed(2),'2.18');assert.equal(result[11].indicator.value.toFixed(2),'2.24');
 assert.equal(JSON.stringify(input),before);
});

test('Current, omitted model and TBX retain their complete prior result objects',()=>{
 const input=fixture(),legacy=calculate(input);
 assert.deepEqual(calculate(input,undefined,undefined,'current'),legacy);
 assert.deepEqual(calculate(input,undefined,undefined,'tbx'),legacy);
 const old={...input,commercial:f.f.commercial['2026'],accounting:f.f.accounting,budget:f.f.budget};
 assert.deepEqual(calculate(old,undefined,undefined,'current'),calculate(old));
});

test('January to September preserve the same historical indicator references; other ratios and stocks are untouched',()=>{
 const input=fixture(),historical=generalHistoricalRatios(input),coverage=generalCoverageDays(input,historical),before=JSON.stringify(input);
 const result=calculate(input,historical,coverage,'hybrid');
 result.slice(0,9).forEach((p,i)=>assert.equal(p.indicator,historical[i].gmroi));
 assert.deepEqual(generalCoverageDays(input),coverage);assert.equal(JSON.stringify(input),before);
});

for(const month of [10,11,12])test('dynamic REAL availability follows the existing General selector in month '+month,()=>{
 const input=fixture(),scenario=input.commercial.scenarios.find(s=>s.scenario==='2026E');
 const source=structuredClone(scenario.months.find(p=>p.month===11));
 scenario.months=scenario.months.filter(p=>p.month!==month);scenario.months.push({...source,month});
 Object.assign(point(input,month),{scenario:scenario.scenario,executionDate:scenario.executionDate,records:source.realRecords});
 const selected=selectV2CommercialMonths(input.commercial,input.scope)[month-1];assert.equal(selected.origin,'REAL');
 assert.notEqual(hybrid(withRows(input))[month-1].indicator.value,null);
});

test('a valid FORECAST is accepted only when General itself selects it, never as an accounting-only fallback',()=>{
 const input=fixture(),real=input.commercial.scenarios.find(s=>s.scenario==='2026E'),fr=input.commercial.scenarios.find(s=>s.scenario==='2026FR');
 real.months.find(p=>p.month===11).realCost=null;
 fr.months=fr.months.filter(p=>p.month!==11);fr.months.push({...structuredClone(fr.months.find(p=>p.month===12)),month:11});
 Object.assign(point(input),{scenario:fr.scenario,executionDate:fr.executionDate,records:fr.months.find(p=>p.month===11).records});
 const selected=withRows(input);assert.equal(selectV2CommercialMonths(selected.commercial,selected.scope)[10].origin,'FORECAST');
 assert.notEqual(hybrid(selected)[10].indicator.value,null);
 const mismatch=fixture();point(mismatch).scenario='2026FR';assert.equal(hybrid(mismatch)[10].indicator.value,null);
});

for(const [name,change] of [
 ['missing amount',i=>point(i).value=null],['nonfinite amount',i=>point(i).value=NaN],
 ['absent month',i=>i.accounting.months=i.accounting.months.filter(p=>p.month!==11)],
 ['duplicate month',i=>i.accounting.months.push({...point(i)})],['zero records',i=>point(i).records=0],
 ['record mismatch',i=>point(i).records++],['execution mismatch',i=>point(i).executionDate='2026-01-01'],
 ['scenario mismatch',i=>point(i).scenario='2026FR'],['permission/context boundary',i=>i.accounting.brand='OTHER'],
 ['class mismatch',i=>i.accounting.className='OTHER'],['year mismatch',i=>i.accounting.year=2025],
 ['foreign revision',i=>i.accounting.cacheVersion='{"toolbox":"other"}'],
 ['unverified revision',i=>i.commercial.cacheVersion='{}'],['wrong source',i=>i.accounting.source='simulation'],
 ['wrong table',i=>i.accounting.table='unapproved'],['source error',i=>i.accountingError='Unavailable'],
 ['visible sales mismatch',i=>i.rows[10].sales++],['visible cost mismatch',i=>i.rows[10].cost++],
 ['null commercial cost',i=>i.commercial.scenarios.find(s=>s.scenario==='2026E').months.find(p=>p.month===11).nullCostRecords++],
 ['missing stock',i=>i.rows[10].closing=null],['broken stock continuity',i=>i.rows[10].opening++],
 ['nonzero future adjustment',i=>i.rows[10].adjustments=1],['unverified stock method',i=>i.rows[10].receiptEstimateMethod=undefined]
])test(name+' keeps required cumulative accounting GMROI pending',()=>{
 const input=fixture();change(input);const before=JSON.stringify(input),result=hybrid(input);
 assert.equal(result[10].indicator.value,null);assert.equal(result[11].indicator.value,null);assert.equal(JSON.stringify(input),before);
});

test('missing December accounting cannot invalidate the valid November accumulation',()=>{
 const input=fixture();point(input,12).value=null;const result=hybrid(input);
 assert.notEqual(result[10].indicator.value,null);assert.equal(result[11].indicator.value,null);
});

test('accounting original amounts retain their signs and zero meaning; a missing historical component is never zero',()=>{
 const input=fixture();point(input).value=0;assert.notEqual(hybrid(input)[10].indicator.value,null);
 point(input).value=-1;assert.notEqual(hybrid(input)[10].indicator.value,null);
 point(input,6).value=null;assert.equal(hybrid(input)[10].indicator.value,null);
});
