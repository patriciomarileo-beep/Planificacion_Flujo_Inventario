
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

const {calculateCommercialGmroi:math,intermediateCommercialGmroi:prepare,connectIntermediateCommercialGmroi:connectGmroi}=await import('./intermediate-commercial-gmroi.ts');
const compute=f=>prepare(f.s,f.c,f.d,f.scope,f.now);
const point=(month,margin,closing,extra={})=>({year:2026,month,margin,closing,issues:[],provenance:'Test only',...extra});
test('pure commercial annualization and mean use monetary amounts, not monthly ratios',()=>{
 const rows=[point(1,10,100),point(2,30,200)],r=math(rows,2026,2);
 assert.equal(r.cumulativeMargin,40);assert.equal(r.annualizedMargin,240);assert.equal(r.averageStock,150);assert.equal(r.value,1.6);
 assert.notEqual(r.value,(10*12/100+30*12/200)/2);
});
test('a changing stock base never averages monthly GMROI',()=>{const r=math([point(1,10,50),point(2,30,200)],2026,2);assert.equal(r.value,1.92);assert.notEqual(r.value,(2.4+1.8)/2);});
test('a backed zero margin produces numerical zero with positive inventory',()=>{const r=math([point(1,0,10)],2026,1);assert.equal(r.value,0);assert.equal(r.status,'provisional');});
test('signed commercial losses stay negative without clipping',()=>{const r=math([point(1,-10,100)],2026,1);assert.equal(r.value,-1.2);});
test('zero monthly final stock is allowed when the cumulative mean remains positive',()=>{const r=math([point(1,10,100),point(2,20,0)],2026,2);assert.equal(r.averageStock,50);assert.equal(r.value,3.6);});
for(const [name,rows] of [
 ['zero average',[point(1,10,0)]],['negative stock',[point(1,10,-1)]],['unknown stock',[point(1,10,null)]],
 ['nonfinite stock',[point(1,10,NaN)]],['unknown margin',[point(1,null,10)]],['nonfinite margin',[point(1,Infinity,10)]],
 ['duplicate month',[point(1,10,10),point(1,10,10)]],['missing month',[point(2,10,10)]]
])test(name+' keeps the indicator pending',()=>{const r=math(rows,2026,1);assert.equal(r.value,null);assert.equal(r.status,'pending');});
test('one unknown historical margin blocks later cumulative values without suppressing known future margins',()=>{
 const rows=[point(1,10,100),point(2,null,100),point(3,20,100)];
 assert.equal(math(rows,2026,1).value,1.2);const r=math(rows,2026,3);assert.equal(r.value,null);assert.deepEqual(r.missingMargin,[2]);assert.equal(r.averageStock,100);
});
test('calendar duplicates and invalid evaluated periods never yield a value',()=>{for(const m of [0,13,1.5])assert.equal(math([point(1,10,100)],2026,m).value,null);});
test('opening balances are excluded and inputs are immutable',()=>{const rows=Object.freeze([Object.freeze(point(1,10,100,{opening:99999})),Object.freeze(point(2,30,200,{opening:99999}))]);const r=math(rows,2026,2);assert.equal(r.averageStock,150);assert.equal(r.value,1.6);});
const expected={
 BOTIN:[.6943958429597362,.7828128430558862,1.3488140542849931,1.5686659879719598,1.8978783148486174,2.213096351963868,2.275159245864761,2.2812297956440624,2.2069027890878834,2.1324351402944752,2.0413640966466877,1.98050816445666],
 BOTA:[.03913516223283714,.08197632464583318,.3109558154333363,.6125891149123102,1.306176508617148,1.8820686332628815,2.3092263926401975,2.6857238166155737,2.8969895894604876,2.910213509912332,2.931884808822599,2.937913563841393]
};
for(const name of ['BOTIN','BOTA'])test(name+' reproduces all twelve captured regression values and the fixed Type universe',()=>{
 const f=fixture(name),p=compute(f);assert.equal(p.count,1);assert.equal(p.total,1);assert.equal(p.groupIds[0],JSON.stringify(['MUJER',name]));
 p.indicators.forEach((r,i)=>near(r.value,expected[name][i]));
 for(const r of p.indicators)near(r.value,r.annualizedMargin/r.averageStock);
});
test('MUJER preserves the financial fixed 6/8 cohort including ZAPATO, not a five-Type workaround',()=>{
 const f=fixture('MUJER'),p=compute(f);assert.equal(p.count,6);assert.equal(p.total,8);assert.equal(p.partial,true);assert.ok(p.groupIds.includes(JSON.stringify(['MUJER','ZAPATO'])));
 near(p.indicators[0].value,1.1969467582585678);near(p.indicators[4].value,1.836965313136692);
 const expected=[2.0413717467644874,2.0181822869237247,2.035383984259309,2.1125558534045057,2.1566456979059065,2.1431605423795044,2.273130263435077];
 p.indicators.slice(5).forEach((r,i)=>near(r.value,expected[i]));assert.deepEqual(p.series.filter(r=>r.provisionalZeros?.length).map(r=>r.month),[6,8,9]);
 assert.match(p.indicators[11].provenance,/ZAPATO/);assert.ok(p.indicators.slice(5).every(r=>r.averageStock>0));
});
test('MUJER margin and all historical average stocks use the same six Types as future financial stock',()=>{
 const f=fixture('MUJER'),p=compute(f);near(p.series[0].closing,2445.746632661);near(p.series[9].closing,1293.195630285);near(p.series[11].closing,867.659245941);
 assert.notEqual(p.series[0].closing,f.rows.find(r=>r.id==='closing').cells[0].value); // The existing historical row has all eight Types.
 near(p.indicators[11].averageStock,p.series.reduce((n,r)=>n+r.closing,0)/12);
 near(p.indicators[0].monthlyMargin,243.95237529044937);
});
test('an observed negative commercial month remains signed for an incomplete Type',()=>{const f=fixture('GUILLERMINA'),p=compute(f);assert.ok(p.series[0].margin<0);assert.ok(p.indicators[0].value<0);assert.equal(p.indicators[11].value,null);});
test('a pending future anchor does not prevent calculating an individual Type historical GMROI',()=>{const f=fixture();f.d=null;const p=compute(f);near(p.indicators[8].value,2.2069027890878834);assert.ok(p.indicators.slice(9).every(r=>r.value===null));});
test('a Gender without a compatible fixed future cohort stays pending rather than switching its universe',()=>{const f=fixture('MUJER');f.d=null;const p=compute(f);assert.equal(p.count,0);assert.ok(p.indicators.every(r=>r.value===null));});
test('H1 uses June, H2 and annual use December, never sums or averages',()=>{for(const name of ['BOTIN','BOTA','MUJER']){const f=fixture(name),p=compute(f),row=connectGmroi(f.rows,f.s,f.c,f.d,f.scope,f.now).find(r=>r.id==='gmroi');assert.equal(row.periodCells[1].value,p.indicators[5].value);assert.equal(row.periodCells[2].value,p.indicators[11].value);assert.equal(row.periodCells.year.value,p.indicators[11].value);assert.match(row.periodCells[2].provenance,/enero-diciembre/);}});
test('the row identifies commercial and provisional with tooltips off and retains ratio formatting',()=>{const f=fixture(),r=connectGmroi(f.rows,f.s,f.c,f.d,f.scope,f.now).find(r=>r.id==='gmroi');assert.equal(r.label,'GMROI comercial');assert.match(r.unit,/Provisional/);assert.equal(r.cells[0].unit,'ratio');assert.match(r.cells[0].provenance,/no es margen contable/);});
test('the existing optional tooltip uses the commercial explanation, not accounting or undefined-indicator text',()=>{const f=fixture('MUJER'),cell=connectGmroi(f.rows,f.s,f.c,f.d,f.scope,f.now).find(r=>r.id==='gmroi').cells[9];const text=planningCellExplanation(cell,'gmroi');assert.match(text,/GMROI comercial provisional/);assert.match(text,/6\/8/);assert.match(text,/ZAPATO/);assert.doesNotMatch(text,/pendiente de definición financiera aprobada/);});
test('future provenance distinguishes estimated REAL from FORECAST and signed costs remain original',()=>{const f=fixture(),p=compute(f);assert.match(p.series[9].provenance,/REAL comercial agregado/);assert.match(p.series[10].provenance,/FORECAST/);assert.match(p.series[0].provenance,/históricos registrados/);});
for(const [name,change]of[
 ['unknown historical sale',f=>f.s.commercial.find(r=>r.year===2026&&r.month===1&&r.gender==='MUJER'&&r.type==='BOTIN').sales=null],
 ['duplicate historical source key',f=>f.s.commercial.push({...f.s.commercial.find(r=>r.year===2026&&r.month===1&&r.gender==='MUJER'&&r.type==='BOTIN')})],
 ['foreign commercial revision',f=>f.c.revision='[]'],['foreign scope',f=>f.scope.className='OTHER'],['expired snapshot',f=>f.now=Date.parse(f.s.expiresAt)+1]
])test(name+' preserves pending and the original finance data',()=>{const f=fixture();change(f);const before=JSON.stringify(f);const p=compute(f);if(name==='foreign commercial revision'){assert.ok(p.indicators.slice(9).every(r=>r.value===null));}else assert.equal(p.indicators[0].value,null);assert.equal(JSON.stringify(f),before);});
test('a future financial cohort changing across months is rejected for Gender totals',()=>{const f=fixture('MUJER');f.d.months[2].rows.find(r=>r.gender==='MUJER'&&r.type==='ZAPATO').state='incomplete';const p=compute(f);assert.ok(p.indicators.every(r=>r.value===null));assert.equal(p.count,0);});
test('every row other than GMROI, including the implemented variation, is preserved by identity',()=>{
 const f=fixture('MUJER');f.rows=connect(f.rows,f.scope,f.s,f.c,f.now);const before=JSON.stringify(f);const after=connectGmroi(f.rows,f.s,f.c,f.d,f.scope,f.now);
 assert.equal(after.length,f.rows.length);for(const row of f.rows)if(row.id!=='gmroi')assert.equal(after.find(r=>r.id===row.id),row);assert.equal(JSON.stringify(f),before);
});
test('general, Collection and 2027 callers keep their existing GMROI and all rows',()=>{const f=fixture();for(const scope of[{...f.scope,gender:all},{...f.scope,collection:JSON.stringify('VERANO 2026')},{...f.scope,year:2027}])assert.equal(connectGmroi(f.rows,f.s,f.c,f.d,scope,f.now),f.rows);});
test('navigation preserves the single shared financial allocation and computes each Type separately',()=>{const f=fixture(),before=JSON.stringify(f.d),a=compute(f);const b=fixture('BOTA');near(compute(b).indicators[11].value,2.937913563841393);assert.deepEqual(compute(f),a);assert.equal(JSON.stringify(f.d),before);});
test('calculation works with source fetching disabled and leaves financial attribution intact',()=>{const f=fixture(),before=JSON.stringify(f.d),original=globalThis.fetch;let calls=0;globalThis.fetch=()=>{calls++;throw Error('No source reads authorized')};try{assert.doesNotThrow(()=>compute(f));assert.equal(calls,0);assert.equal(JSON.stringify(f.d),before);}finally{globalThis.fetch=original;}});
