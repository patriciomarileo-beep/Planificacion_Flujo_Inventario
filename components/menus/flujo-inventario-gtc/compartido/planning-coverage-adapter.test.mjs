
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {registerHooks} from 'node:module';
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith('.')&&c.parentURL){const u=new URL(s+'.ts',c.parentURL);if(existsSync(u))return{url:u.href,shortCircuit:true}}throw e}}});
const {intermediateSalesVariation:compare,connectIntermediateVariationRows:connect}=await import('./intermediate-sales-variation.ts');
const {historicalMeanReceiptProjection}=await import('./general-receipt-forecast.ts');
const {connectEstimatedReceiptAnchor}=await import('./intermediate-receipt-anchor.ts');
const {distributeBaseCommercial,baseReceiptAnchor}=await import('./intermediate-base-planning.ts');
const {simulateJointReplenishment}=await import('./intermediate-replenishment.ts');
const {observedPlanningHistory}=await import('./observed-inventory-planning.ts');
const {intermediatePlanningRows}=await import('./intermediate-planning-rows.ts');
const {connectReplenishmentRows}=await import('./intermediate-replenishment-presentation.ts');
const {variationFromSales}=await import('./planning-model.ts');
const {calculateAnnual,calculateSemester}=await import('./semester-totals.ts');
const {planningCellExplanation}=await import('./planning-cell-explanation.ts');
const all='__GTC_ALL__';
const read=n=>JSON.parse(readFileSync(new URL(n,import.meta.url),'utf8'));
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,a+' != '+b);
function fixture(type='BOTIN'){
 const s=read('observed-inventory-financial-days.fixture.json').snapshot;
 const ref=read('commercial-monthly-gt.fixture.json').commercialReference;
 s.commercialReference={...ref,rows:[...ref.rows,...read('base-planning-reference.fixture.json').rows]};
 const f=read('general-receipt-forecast.fixture.json'),now=Date.parse(s.checkedAt);
 const scope={brand:s.brand,className:s.className,year:2026,collection:all,gender:JSON.stringify('MUJER'),type:type==='MUJER'?all:JSON.stringify(type)};
 const history=Object.values(f.histories).flatMap(b=>b.rows.map(r=>({...r,source:b.source,margin:0})));
 const source={ready:true,historyVersion:JSON.parse(f.histories['2026'].cacheVersion).history,sourceModifiedAt:s.sources.financial.version};
 const mean=historicalMeanReceiptProjection(scope,history,source);
 const anchor=baseReceiptAnchor(s,connectEstimatedReceiptAnchor({brand:s.brand,className:s.className,year:2026,source:'effective-v2-general-plan',unit:'MMCLP',ready:true,id:'original',historyVersion:source.historyVersion,sourceModifiedAt:source.sourceModifiedAt,months:[10,11,12].map(month=>({month,kind:'pending',value:null,origin:'Pending',reason:'Pending'}))},mean));
 const c=distributeBaseCommercial(s,f.commercial['2026'],{recoverCoverage:true,alignOctoberActual:true});
 const d=simulateJointReplenishment(s,c,anchor,{scenario:'base-september',allocationPolicy:'future-coverage',now});
 const initial=intermediatePlanningRows(scope,observedPlanningHistory(s,scope),'ready',null,{snapshot:s,active:true,loading:false,error:null},{distribution:c,loading:false,error:null});
 const rows=connectReplenishmentRows(initial,scope,d,{snapshot:s,commercial:c,now});
 return {s,c,d,rows,scope,now};
}
const run=f=>compare(f.rows,f.scope,f.s,f.c,f.now);
const ref=(f,m=1)=>f.s.commercialReference.rows.find(r=>r.year===2025&&r.month===m&&r.gender==='MUJER'&&r.type==='BOTIN');
const current=(f,m=1)=>f.s.commercial.find(r=>r.year===2026&&r.month===m&&r.gender==='MUJER'&&r.type==='BOTIN');
const patchCell=(f,month,value)=>f.rows.find(r=>r.id==='sales').cells[month-1].value=value;


const {auxiliaryCoverageCosts:aux,costOnlyCoverageReference:costReference,coverageBudgetMonths:budgetMonths}=await import('./coverage-cost-horizon.ts');
const {generalCoverageDays:generalCoverage,intermediateCoverageDays:prepareCoverage,connectIntermediateCoverageRows:connectCoverage,coverageAuditedZero}=await import('./planning-coverage-adapter.ts');
const {connectIntermediateCommercialGmroi}=await import('./intermediate-commercial-gmroi.ts');
const {generalHistoricalRatios}=await import('./general-historical-ratios.ts');
const {automaticFinancialContext}=await import('./automatic-financial-context.ts');
const {simulateInventory}=await import('./projection-model.ts');
const {scenarioYearMonths}=await import('./scenario-year.ts');
const {v2CommercialValues}=await import('../../../../lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales-v2.ts');
const {inventoryUnits,inventoryMoney}=await import('./inventory-distribution-money.ts');
const {calculatePlanningCoverageDays}=await import('../../flujo-inventario/compartido/planning-coverage-days.ts');
const expected={"general":[263.3762679567184,270.84100150219945,258.4744493363449,223.79198642293736,189.50007368406412,154.94436145042414,160.88827319021217,139.20112732423513,151.75024924396604,135.01555598411775,130.47535847167546,117.75076473096284],"MUJER":[268.2850690246511,275.08267122236674,259.83645758433136,224.59777564235006,190.33014634206415,163.5449008101397,168.73378390164882,148.4680766471948,168.82473183322563,137.55521028613967,122.81757429906598,90.31944991879504],"BOTIN":[301.4535880745763,317.27366266977526,298.8182424018302,253.2010341618451,201.21841706971543,151.44951249323776,154.4011781658065,137.82683554242314,174.13514387093085,157.1592864641354,150.11399947427103,140.11878033626076],"BOTA":[266.5846310904887,277.45353899531244,277.2362780833616,259.59459294191515,227.01104487741364,186.54631605981768,142.7087429477247,34.478650571296576,0,18.146691410422385,8.008647757989129,0]};
const full=(type='BOTIN')=>{const f=fixture(type);f.b=read('general-receipt-forecast.fixture.json').budget;f.h=aux(f.s,f.c,f.b,f.now);return f};
const cov=f=>prepareCoverage(f.s,f.c,f.d,f.scope,f.h,f.now);
function generalFixture(){
 const f=read('general-receipt-forecast.fixture.json'),scope={brand:f.commercial['2026'].brand,className:f.commercial['2026'].className,year:2026};
 const history=Object.values(f.histories).flatMap(h=>h.rows.map(r=>({...r,source:h.source,margin:0})));
 const mean=historicalMeanReceiptProjection(scope,history,{ready:true,historyVersion:JSON.parse(f.histories['2026'].cacheVersion).history,sourceModifiedAt:new Date(Number(history[0].daysEvidence.version)).toISOString()});
 const sourced=v2CommercialValues(f.commercial['2026'],scope),sim=simulateInventory(automaticFinancialContext(history,2026),{originalSourcesOnly:true,startAfter:{year:2026,month:9},period:{startYear:2026,endYear:2026},growth:0,margin:null,manualOpening:null,salesBases:{},receipts:{},adjustments:{},sourcedSales:sourced.sales,sourcedCosts:sourced.costs,sourcedMargins:sourced.margins,generalReceiptForecast:mean});
 return {scope,history,rows:scenarioYearMonths(sim.months,history,2026,sourced.sales,sourced.costs,sourced.margins,true),commercial:f.commercial['2026'],budget:f.budget,accounting:f.accounting};
}
for(const type of ['MUJER','BOTIN','BOTA'])test('complete captured twelve-month coverage regression '+type,()=>{
 const f=full(type),p=cov(f);assert.equal(p.indicators.length,12);p.indicators.forEach((r,i)=>near(r.value,expected[type][i]));
 assert.ok(p.indicators.every(r=>r.futureCost>0&&r.dailyCost===r.futureCost/360));assert.ok(p.rows.filter(r=>r.year===2027).every(r=>r.closing===null));
});
test('general coverage preserves all nine historical objects and extends three M2 closes only',()=>{
 const f=generalFixture(),before=generalHistoricalRatios(f),out=generalCoverage(f);assert.equal(out.length,12);assert.deepEqual(out.slice(0,9).map(r=>r.indicator),before.map(r=>r.coverage));
 out.forEach((r,i)=>near(r.indicator.value,expected.general[i]));assert.deepEqual(generalHistoricalRatios(f),before);
});
test('June and December period values do not sum or average monthly ratios',()=>{
 const f=full(),rows=connectCoverage(f.rows,f.s,f.c,f.d,f.scope,f.h,f.now),r=rows.find(r=>r.id==='coverage-days');
 assert.equal(r.periodCells[1].value,r.cells[5].value);assert.equal(r.periodCells[2].value,r.cells[11].value);assert.equal(r.periodCells.year.value,r.cells[11].value);
 assert.notEqual(r.periodCells.year.value,r.cells.reduce((n,c)=>n+c.value,0)/12);
});
test('exact calendar windows exclude the evaluated month and include twelve following periods',()=>{
 const f=full(),p=cov(f);assert.match(p.indicators[0].description,/2\/2026 a 1\/2027/);assert.match(p.indicators[11].description,/1\/2027 a 12\/2027/);
 for(const m of p.indicators){const future=p.rows.filter(r=>r.year*12+r.month>2026*12+m.month&&r.year*12+r.month<=2026*12+m.month+12);assert.equal(future.length,12);near(m.futureCost,future.reduce((n,r)=>n+r.cost,0));}
});
test('cost-only fallback selects wider valid April 2024 without discarding negative sales',()=>{
 const f=full(),a=f.h.frames[3];assert.equal(a.method,'cost-only-reference');assert.equal(a.referenceYear,2024);assert.equal(a.allocations.filter(r=>r.cost!==null).length,21);
 assert.ok(f.s.commercialReference.rows.some(r=>r.year===2024&&r.month===4&&r.sales<0));near(Number(a.allocations.find(r=>r.id==='["MUJER","BOTIN"]').cost),168.890913422);
 assert.deepEqual(a.excluded,['["MUJER","GUILLERMINA"]','["NINO","ZAPATILLA"]','["UNISEX","BOTA"]','["UNISEX","ZAPATO"]']);
});
test('all auxiliary frames conserve cost exactly at the existing monetary quantum',()=>{
 const f=full();for(const m of f.h.frames){assert.equal(inventoryUnits(m.cost,9),m.allocations.reduce((n,a)=>n+(a.cost===null?0n:inventoryUnits(a.cost,9)),0n));assert.equal(m.assigned,m.cost);assert.equal(m.residual,'0');}
 assert.match(f.h.frames[3].provenance,/-0,?0*34|-0\.00000000034/);assert.match(f.h.frames[3].provenance,/CONDICIONAL/);
});
test('fallback ties choose the more recent year dynamically',()=>{
 const f=full(),ref=f.s.commercialReference;
 ref.rows=ref.rows.filter(r=>r.month!==4||![2024,2025].includes(r.year)||r.gender==='MUJER'&&r.type==='BOTIN');
 for(const y of [2024,2025]){const a=f.s.study.coverage.audit.periods.find(p=>p.year===y&&p.month===4),raw=ref.rows.find(r=>r.year===y&&r.month===4);a.primaryRecords=a.businessRecords=raw.records;a.primaryCost=a.businessCost=String(raw.cost);a.quantizationEnvelope='0.0000001';}
 assert.equal(costReference(f.s,4).year,2025);
});
for(const [name,mutate]of[
 ['negative',r=>{r.cost=-1}],['null',r=>{r.cost=null}],['nonfinite',r=>{r.cost=Infinity}],['invalid counter',r=>{r.invalidCost=1}],['no records',r=>{r.records=0}],
])test('rejects entire cost reference with '+name+' rather than dropping a row',()=>{
 const f=full();for(const y of [2024,2025])mutate(f.s.commercialReference.rows.find(r=>r.year===y&&r.month===4));assert.equal(costReference(f.s,4),null);
});
test('duplicate historical keys block the cost fallback',()=>{
 const f=full();for(const y of [2024,2025])f.s.commercialReference.rows.push({...f.s.commercialReference.rows.find(r=>r.year===y&&r.month===4)});assert.equal(costReference(f.s,4),null);
});
test('missing April references retain all later required closures pending',()=>{
 const f=full();f.s.commercialReference.rows=f.s.commercialReference.rows.filter(r=>r.month!==4);f.h=aux(f.s,f.c,f.b,f.now);const p=cov(f);
 assert.ok(p.indicators.slice(0,3).every(r=>r.value!==null));assert.ok(p.indicators.slice(3).every(r=>r.value===null));assert.match(p.indicators[3].warning,/4\/2027/);
});
test('unknown auxiliary cost is never a zero, even for BOTA zero closing',()=>{
 const f=full('BOTA');f.h.frames[3].allocations.find(r=>r.id==='["MUJER","BOTA"]').cost=null;const p=cov(f);
 assert.equal(p.indicators[8].closing,0);assert.equal(p.indicators[8].value,null);assert.equal(p.indicators[11].value,null);
});
test('known zero budget cost is valid; all-zero denominator is not calculable',()=>{
 const f=full();f.b.rows[0].costSigned=0;f.b.rows[0].costCandidate=0;f.b.rows[0].status='zero';f.h=aux(f.s,f.c,f.b,f.now);assert.ok(cov(f).indicators[0].value!==null);
 for(const frame of f.h.frames)for(const row of frame.allocations)if(row.cost!==null)row.cost='0';
 assert.equal(cov(f).indicators[11].status,'not-calculable');assert.equal(cov(f).indicators[11].value,null);
});
test('zero stock with a complete positive horizon produces zero coverage',()=>{
 const f=full('BOTA'),p=cov(f);assert.equal(p.indicators[8].value,0);assert.equal(p.indicators[11].value,0);
});
for(const [name,mutate]of[
 ['wrong scenario',b=>{b.scenario='2027E'}],['wrong origin',b=>{b.origin='NY_ESTIMADO'}],['wrong year',b=>{b.year=2028}],['wrong brand',b=>{b.brand='OTHER'}],
 ['wrong class',b=>{b.className='OTHER'}],['wrong revision',b=>{b.cacheVersion='{"toolbox":"other"}'}],['missing snapshot',b=>{b.snapshotTime=null}],
])test(name+' cannot supply auxiliary costs',()=>{const f=full();mutate(f.b);f.h=aux(f.s,f.c,f.b,f.now);assert.ok(cov(f).indicators.every(r=>r.value===null));});
for(const [name,mutate]of[
 ['null cost',b=>{b.rows[11].costCandidate=null}],['negative cost',b=>{b.rows[11].costCandidate=-1}],['signed cost positive',b=>{b.rows[11].costSigned=1}],
 ['duplicate month',b=>{b.rows.push({...b.rows[11]})}],['missing month',b=>{b.rows.pop()}],['null records',b=>{b.rows[11].nullCostRecords=1}],
])test(name+' blocks only windows that require December 2027',()=>{
 const f=full();mutate(f.b);f.h=aux(f.s,f.c,f.b,f.now);const p=cov(f);assert.ok(p.indicators.slice(0,11).every(r=>r.value!==null));assert.equal(p.indicators[11].value,null);
});
test('MUJER uses fixed six Types including ZAPATO for all stock and cost periods',()=>{
 const f=full('MUJER'),p=cov(f);assert.equal(p.count,6);assert.equal(p.total,8);assert.ok(p.ids.includes('["MUJER","ZAPATO"]'));
 for(const row of p.rows.filter(r=>r.year===2026)){const stocks=f.s.study.reconstruction.rows.filter(r=>r.month===row.month&&p.ids.includes(r.groupId));if(row.month<=9)near(row.closing,stocks.reduce((n,r)=>n+Number(r.closing),0));}
 near(p.indicators[11].closing,867.659245941);
});
test('only explicitly authorized audited ZAPATO zeros are accepted; no operational certification',()=>{
 const f=full('MUJER');for(const month of [6,8,9]){assert.equal(coverageAuditedZero(f.s,month,'["MUJER","ZAPATO"]'),true);assert.equal(f.s.study.coverage.cells.find(c=>c.month===month&&c.groupId==='["MUJER","ZAPATO"]').periodLoadConfirmed,false);}
 assert.equal(coverageAuditedZero(f.s,6,'["MUJER","GUILLERMINA"]'),false);assert.equal(coverageAuditedZero(f.s,1,'["MUJER","ZAPATO"]'),false);
 assert.match(cov(f).indicators[0].warning,/cero provisionales auditados.*no certifican/);
});
test('loss of audited zero evidence prevents the numeric result',()=>{
 const f=full('MUJER');f.s.study.coverage.cells=f.s.study.coverage.cells.filter(c=>!(c.month===6&&c.groupId==='["MUJER","ZAPATO"]'));assert.equal(coverageAuditedZero(f.s,6,'["MUJER","ZAPATO"]'),false);assert.ok(cov(f).indicators.every(r=>r.value===null));
});
test('missing financial Type cannot silently shrink the fixed subtotal',()=>{
 const f=full('MUJER');f.d.months[2].rows.find(r=>r.id==='["MUJER","ZAPATO"]').state='incomplete';assert.ok(cov(f).indicators.every(r=>r.value===null));
});
test('an incomplete Type remains pending rather than receiving fictitious future costs',()=>{
 const f=full('GUILLERMINA');assert.ok(cov(f).indicators.every(r=>r.value===null));
});
test('negative projected stock stays invalid rather than being clamped',()=>{
 const f=full();f.d.months[2].rows.find(r=>r.id==='["MUJER","BOTIN"]').closing='-1';assert.ok(cov(f).indicators.every(r=>r.value===null));
});
test('unrelated contexts, Collection and 2027 preserve existing rows',()=>{
 const f=full();for(const scope of[{...f.scope,gender:all},{...f.scope,year:2027},{...f.scope,collection:'"VERANO 2026"'}])assert.equal(connectCoverage(f.rows,f.s,f.c,f.d,scope,f.h,f.now),f.rows);
});
test('only coverage changes; GMROI, variation, DF and all financial rows retain identity',()=>{
 const f=full('MUJER'),variation=connect(f.rows,f.scope,f.s,f.c,f.now),rows=connectIntermediateCommercialGmroi(variation,f.s,f.c,f.d,f.scope,f.now);
 const before=JSON.stringify({s:f.s,c:f.c,d:f.d,b:f.b,h:f.h}),after=connectCoverage(rows,f.s,f.c,f.d,f.scope,f.h,f.now);
 rows.forEach((r,i)=>{if(r.id!=='coverage-days')assert.equal(after[i],r)});assert.equal(JSON.stringify({s:f.s,c:f.c,d:f.d,b:f.b,h:f.h}),before);assert.equal(after.find(r=>r.id==='gmroi').cells[5].value,rows.find(r=>r.id==='gmroi').cells[5].value);
});
test('partial/provisional labels remain visible when optional tooltips are off',()=>{
 const f=full('MUJER'),r=connectCoverage(f.rows,f.s,f.c,f.d,f.scope,f.h,f.now).find(r=>r.id==='coverage-days');assert.match(r.unit,/Parcial 6\/8.*Provisional/);assert.match(planningCellExplanation(r.cells[0],'coverage-days'),/Subtotal fijo 6\/8/);
});
test('navigation reuses the same joint cost horizon and leaves receipt allocation unchanged',()=>{
 const f=full(),before=JSON.stringify(f.d);for(const type of ['MUJER','BOTA','BOTIN']){const scope={...f.scope,type:type==='MUJER'?all:JSON.stringify(type)};assert.ok(prepareCoverage(f.s,f.c,f.d,scope,f.h,f.now).indicators[11].value!==null);}assert.equal(JSON.stringify(f.d),before);
});
test('general new months require M2 continuity and a compatible source-backed cost horizon',()=>{
 const f=generalFixture(),original=generalCoverage(f);f.rows[9].opening++;let p=generalCoverage(f);assert.deepEqual(p.slice(0,9),original.slice(0,9));assert.ok(p.slice(9).every(r=>r.indicator.value===null));
 const g=generalFixture();g.rows[9].receiptEstimateMethod=undefined;assert.ok(generalCoverage(g).slice(9).every(r=>r.indicator.value===null));
});
test('foreign budget keeps general projected coverage pending without changing accounting GMROI',()=>{
 const f=generalFixture(),before=generalHistoricalRatios(f).map(r=>r.gmroi);f.budget.scenario='2027E';assert.ok(generalCoverage(f).every(r=>r.indicator.value===null));assert.deepEqual(generalHistoricalRatios(f).map(r=>r.gmroi),before);
});
test('source loading is unnecessary for pure observational coverage',()=>{
 const f=full(),original=globalThis.fetch;globalThis.fetch=()=>{throw Error('No queries allowed')};try{assert.ok(cov(f).indicators[11].value>0)}finally{globalThis.fetch=original;}
});
