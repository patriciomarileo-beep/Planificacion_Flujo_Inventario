import test from 'node:test';import assert from 'node:assert/strict';
import{readFileSync,existsSync}from'node:fs';import{registerHooks}from'node:module';
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith('.')&&c.parentURL){const u=new URL(s+'.ts',c.parentURL);if(existsSync(u))return{url:u.href,shortCircuit:true}}throw e}}});
const {generalHistoricalRatios:calculate}=await import('./general-historical-ratios.ts');
const {automaticFinancialContext}=await import('./automatic-financial-context.ts');
const {simulateInventory}=await import('./projection-model.ts');const {scenarioYearMonths}=await import('./scenario-year.ts');
const {toolboxScenarioSales,toolboxScenarioCosts,toolboxScenarioMargins}=await import('../../../../lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales.ts');
const {calculatePlanningGmroi}=await import('../../flujo-inventario/compartido/planning-gmroi.ts');
const read=()=>JSON.parse(readFileSync(new URL('./general-historical-ratios.fixture.json',import.meta.url),'utf8'));
function fixture(){
 const f=read(),scope={brand:f.commercial.brand,className:f.commercial.className,year:2026};
 const history=Object.values(f.history).flatMap(h=>h.rows.map(r=>({...r,source:'bigquery',margin:0})));
 const boundary={year:2026,month:10},sales=toolboxScenarioSales(f.commercial,'2026E',2026,boundary),costs=toolboxScenarioCosts(f.commercial,'2026E',2026,boundary),margins=toolboxScenarioMargins(f.commercial,'2026E',2026,boundary);
 const context=automaticFinancialContext(history,2026),sim=simulateInventory(context,{originalSourcesOnly:true,startAfter:{year:2026,month:9},period:{startYear:2026,endYear:2026},growth:0,margin:null,manualOpening:null,salesBases:{},receipts:{},adjustments:{},sourcedSales:sales,sourcedCosts:costs,sourcedMargins:margins});
 const rows=scenarioYearMonths(sim.months,history,2026,sales,costs,margins,true);
 return{...f,scope,rows,history,sales,costs,margins};
}
const expectedCoverage=[263.3762679567184,270.84100150219945,258.4744493363449,223.79198642293736,189.50007368406412,154.94436145042414,160.88827319021217,139.20112732423513,151.75024924396604];
const expectedGmroi=[1.4074382069020592,1.3831931138822864,1.6393265900738614,1.7503944524632018,1.9078370446015576,2.147841364436102,2.173098534392458,2.202719236790662,2.1541021392677075];
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-10,a+' != '+b);
test('nine historical months use the original accounting margin and already available budget cost',()=>{
 const f=fixture(),out=calculate(f);assert.equal(out.length,9);
 out.forEach((m,i)=>{assert.equal(m.month,i+1);assert.equal(m.coverage.status,'available');assert.equal(m.gmroi.status,'available');near(m.coverage.value,expectedCoverage[i]);near(m.gmroi.value,expectedGmroi[i]);});
});
test('all financial inputs, April receipts/adjustments and projected months remain byte-identical',()=>{
 const f=fixture(),before=JSON.stringify(f);calculate(f);assert.equal(JSON.stringify(f),before);
 assert.equal(f.rows[3].receipts,0);near(f.rows[3].adjustments,-8.429579);
 assert.equal(f.rows[8].closing,4705.665044);for(const m of f.rows.slice(9)){assert.equal(m.receipts,null);assert.equal(m.adjustments,0);assert.equal(m.closing,null);}
});
test('GMROI reuses the shared January-to-month formula rather than commercial margin',()=>{
 const f=fixture(),out=calculate(f);for(const m of out)near(m.gmroi.value,calculatePlanningGmroi(f.rows,f.accounting,2026,m.month).value);
 const jan=out[0].gmroi;near(jan.averageStock,f.rows[0].closing);near(jan.cumulativeMargin,f.accounting.months[0].value);
 assert.notEqual(jan.cumulativeMargin,f.rows[0].sales-f.rows[0].cost);
 const feb=out[1].gmroi;near(feb.averageStock,(f.rows[0].closing+f.rows[1].closing)/2);near(feb.annualizedMargin,feb.cumulativeMargin/2*12);
 f.rows[0].opening=999999;near(calculate(f)[0].gmroi.value,jan.value);
});
test('coverage excludes the current month and requires the next twelve exact periods',()=>{
 const f=fixture(),out=calculate(f);const janFuture=f.rows.slice(1).reduce((n,r)=>n+r.cost,0)+f.budget.rows[0].costCandidate;
 near(out[0].coverage.futureCost,janFuture);assert.match(out[0].coverage.description,/2\/2026 a 1\/2027/);assert.match(out[8].coverage.description,/10\/2026 a 9\/2027/);
 f.rows[0].cost=999999;near(calculate(f)[0].coverage.value,out[0].coverage.value);
});
test('no scope, 2027, total classes and Collection callers do not activate the adapter',()=>{
 const f=fixture();assert.equal(calculate({...f,scope:undefined}),null);assert.equal(calculate({...f,scope:{...f.scope,year:2027}}),null);assert.equal(calculate({...f,scope:{...f.scope,className:'__TOTAL_BRAND__'}}),null);
});
for(const [label,change]of[
 ['missing margin',f=>{f.accounting=null;}],['wrong accounting brand',f=>{f.accounting.brand='OTHER';}],['wrong accounting class',f=>{f.accounting.className='OTHER';}],
 ['mismatched revision',f=>{f.accounting.cacheVersion=JSON.stringify({toolbox:'other'});}],['different execution',f=>{f.accounting.months[0].executionDate='2026-11-27';}],
 ['fallback forecast margin',f=>{f.accounting.months[0].scenario='2026FR';}],['incompatible row coverage',f=>{f.accounting.months[0].records++;}],
 ['missing accounting amount',f=>{f.accounting.months[0].value=null;}],['duplicate accounting point',f=>{f.accounting.months.push({...f.accounting.months[0]});}],
 ['different historical sale',f=>{f.rows[0].sales++;}],['incompatible historical cost',f=>{f.rows[0].cost++;}],
 ['partial source stock',f=>{f.history.find(r=>r.year===2026&&r.month===1).daysEvidence.segmentsComplete=false;}],
])test(label+' keeps GMROI pending',()=>{const f=fixture();change(f);assert.equal(calculate(f)[0].gmroi.value,null);});
test('a missing March margin preserves January and February and blocks later cumulative GMROI',()=>{
 const f=fixture();f.accounting.months[2].value=null;const out=calculate(f);assert.ok(out.slice(0,2).every(m=>m.gmroi.value!==null));assert.ok(out.slice(2).every(m=>m.gmroi.value===null));
});
test('negative accounting margin remains signed; zero sales and zero mean stock are not calculable',()=>{
 const f=fixture();f.accounting.months[0].value=-10;assert.ok(calculate(f)[0].gmroi.value<0);
 f.rows[0].sales=0;f.commercial.scenarios.find(s=>s.scenario==='2026E').months[0].sales=0;assert.equal(calculate(f)[0].gmroi.status,'not-calculable');
 const z=fixture();z.rows[0].closing=0;z.history.find(r=>r.year===2026&&r.month===1).closing=0;assert.equal(calculate(z)[0].gmroi.status,'not-calculable');
});
for(const [label,change]of[
 ['missing budget',f=>{f.budget=null;}],['wrong budget year',f=>{f.budget.year=2028;}],['wrong budget scenario',f=>{f.budget.scenario='2027E';}],
 ['different budget revision',f=>{f.budget.cacheVersion=JSON.stringify({toolbox:'other'});}],['missing snapshot',f=>{f.budget.snapshotTime=null;}],
 ['unknown budget cost',f=>{f.budget.rows[0].costCandidate=null;}],['partial budget cost',f=>{f.budget.rows[0].nullCostRecords=1;}],
 ['negative candidate',f=>{f.budget.rows[0].costCandidate=-1;}],['incorrect signed cost',f=>{f.budget.rows[0].costSigned=100;}],
 ['duplicate budget point',f=>{f.budget.rows.push({...f.budget.rows[0]});}],['missing following month cost',f=>{f.rows[1].cost=null;}],
 ['unbacked future cost',f=>{f.rows[10].cost=987654;}],
])test(label+' keeps coverage pending without inventing zero',()=>{const f=fixture();change(f);assert.equal(calculate(f)[0].coverage.value,null);});
test('missing 2027 May affects only closures that require May in their twelve-month window',()=>{
 const f=fixture();f.budget.rows[4].costCandidate=null;const out=calculate(f);assert.ok(out.slice(0,4).every(m=>m.coverage.value!==null));assert.ok(out.slice(4).every(m=>m.coverage.value===null));
});
test('a certified zero future cost is valid and does not consume invented money',()=>{
 const f=fixture();f.budget.rows[0].costSigned=0;f.budget.rows[0].costCandidate=0;f.budget.rows[0].status='zero';assert.equal(calculate(f)[0].coverage.status,'available');assert.ok(calculate(f)[0].coverage.value>expectedCoverage[0]);
});
test('source failures have explicit provenance and no annual-plan dependency',()=>{
 const f=fixture();f.accounting=null;f.accountingError='Fuente contable no disponible';assert.match(calculate(f)[0].gmroi.description,/Fuente contable no disponible/);
 const hook=readFileSync(new URL('./use-historical-accounting-margin.ts',import.meta.url),'utf8');assert.doesNotMatch(hook,/annual|saved.plan|purchases/);
 const sheet=readFileSync(new URL('../planificacion/flujo-inventario-gtc-planificacion.tsx',import.meta.url),'utf8');assert.match(sheet,/2: pending, year: pending/);
});
test('new original-field route is read-only and preserves the existing dry-run byte limit',()=>{
 const route=readFileSync(new URL('../../../../app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/accounting-margin/route.ts',import.meta.url),'utf8');
 assert.match(route,/authorizeGtcRequest/);assert.match(route,/readAccountingMargin/);assert.doesNotMatch(route,/createQueryJob|POST|PUT|DELETE/);
 const reader=readFileSync(new URL('../../../../app/api/(flujo-inventario)/(planificacion)/inventory-accounting-margin/reader.ts',import.meta.url),'utf8');assert.match(reader,/dryRun: true/);assert.match(reader,/300_000_000/);assert.match(reader,/MARGEN_CONTABILIDAD/);
});
