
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
function setCurrent(f,value){for(const r of f.s.commercial.filter(r=>r.year===2026&&r.month===1&&r.gender==='MUJER'&&r.type==='BOTIN'))r.sales=0;current(f).sales=value;patchCell(f,1,value);}
test('same year-minus-one business criterion and monthly formula as the general sheet',()=>{const f=fixture(),r=run(f);assert.equal(r.referenceYear,2025);near(r.months[0].currentSales,115.900466);near(r.months[0].referenceSales,129.890202);assert.equal(r.months[0].value,-10.77);assert.equal(r.months[0].value,variationFromSales(129.890202,115.900466));});
test('October REAL aggregate remains estimated GT and uses 2025 same-Type history',()=>{const f=fixture(),m=run(f).months[9];near(m.currentSales,110.67507137);near(m.referenceSales,152.308257);assert.equal(m.value,-27.33);assert.match(m.provenance,/REAL agregado.*GT estimado/);assert.equal(m.availability,'provisional');});
test('November and December retain existing projected sales and provenance',()=>{const f=fixture(),r=run(f);near(r.months[10].currentSales,56.505512511);near(r.months[11].currentSales,74.86666799);assert.equal(r.months[10].value,-19.31);assert.equal(r.months[11].value,-30.8);assert.match(r.months[10].provenance,/FORECAST/);});
for(const [period,expected] of [[1,-9.851804961214306],[2,-10.156987921328165],['year',-9.943606562758822]])test('period '+period+' uses unrounded accumulated amounts, never mean percentages',()=>{
 const f=fixture(),r=run(f),p=r.periods.find(p=>p.period===period);near(p.value,expected);
 const selected=r.months.slice(period===2?6:0,period===1?6:12);
 const spec={rule:'variation',sales:selected.map(m=>({month:m.month,value:m.currentSales})),reference:selected.map(m=>({month:m.month,value:m.referenceSales}))};
 assert.equal(p.value,(period==='year'?calculateAnnual(spec):calculateSemester(spec,period)).value);
 assert.notEqual(p.value,selected.reduce((n,m)=>n+m.value,0)/selected.length);
});
test('missing 2025 never falls back to 2024; affected periods remain partial',()=>{const f=fixture();f.s.commercialReference.rows=f.s.commercialReference.rows.filter(r=>r!==ref(f));const r=run(f);assert.equal(r.months[0].referenceSales,null);assert.equal(r.months[0].value,null);assert.equal(r.periods[0].value,null);assert.equal(r.periods[2].value,null);assert.equal(r.periods[1].value!==null,true);});
test('reference zero is backed but monthly division remains not calculable',()=>{const f=fixture();ref(f).sales=0;const r=run(f);assert.equal(r.months[0].referenceSales,0);assert.equal(r.months[0].value,null);assert.equal(r.months[0].availability,'not-calculable');assert.ok(r.periods[0].value!==null);});
test('a period with all reference sales zero stays not calculable',()=>{const f=fixture();for(const r of f.s.commercialReference.rows.filter(r=>r.year===2025&&r.gender==='MUJER'&&r.type==='BOTIN'))r.sales=0;const r=run(f);assert.ok(r.months.every(m=>m.value===null));assert.ok(r.periods.every(m=>m.value===null&&m.availability==='not-calculable'));});
test('recorded current zero with positive reference yields exactly -100%',()=>{const f=fixture();setCurrent(f,0);assert.equal(run(f).months[0].value,-100);});
test('unknown current sales stays pending despite a positive historical reference',()=>{const f=fixture();patchCell(f,1,null);const r=run(f);assert.equal(r.months[0].value,null);assert.match(r.months[0].reason,/Venta actual pendiente/);assert.equal(r.periods[0].value,null);});
test('negative reference follows the general monthly contract without absolute value or clipping',()=>{const f=fixture();ref(f).sales=-2;const m=run(f).months[0];assert.equal(m.referenceSales,-2);assert.equal(m.value,null);assert.equal(m.availability,'not-calculable');});
test('negative current sale follows the general monthly contract',()=>{const f=fixture();setCurrent(f,-2);const m=run(f).months[0];assert.equal(m.currentSales,-2);assert.equal(m.value,null);assert.match(m.reason,/Venta actual negativa/);});
for(const [name,mutate] of [['null',r=>r.sales=null],['invalid sales',r=>r.invalidSales=1],['record controls',r=>r.records=0]])test('historical '+name+' remains pending',()=>{const f=fixture();mutate(ref(f));assert.equal(run(f).months[0].value,null);});
test('duplicate source keys remain pending, without silent deduplication',()=>{const f=fixture();f.s.commercialReference.rows.push({...ref(f)});const m=run(f).months[0];assert.equal(m.value,null);assert.match(m.reason,/repetidas/);});
for(const [name,change] of [
 ['missing reference',f=>delete f.s.commercialReference],
 ['reference version',f=>f.s.commercialReference.version='other'],
 ['reference table',f=>f.s.commercialReference.table='other'],
 ['unverified extraction',f=>f.s.commercialReference.auditedPeriods.find(p=>p.year===2025&&p.month===1).state='failed'],
 ['expired snapshot',f=>f.now=Date.parse(f.s.expiresAt)+1],
 ['different brand',f=>f.scope.brand='OTHER'],
 ['different class',f=>f.scope.className='OTHER'],
 ['different Type with retained cells',f=>f.scope.type=JSON.stringify('BOTA')]
])test(name+' cannot leak a comparison from retained data',()=>{const f=fixture();change(f);assert.equal(run(f).months[0].value,null);});
test('foreign projected revision blocks only future comparisons',()=>{const f=fixture();f.c.revision='[]';const r=run(f);assert.ok(r.months[0].value!==null);assert.equal(r.months[9].value,null);});
test('unapproved REAL or duplicate future allocation cannot enter the ratio',()=>{for(const change of [f=>delete f.c.projection.aggregateActual,f=>f.c.months[9].allocations.push({...f.c.months[9].allocations[0]})]){const f=fixture();change(f);assert.equal(run(f).months[9].value,null);}});
test('BOTA scarcity is preserved: five available comparisons, no reference from June onward',()=>{const f=fixture('BOTA'),r=run(f);assert.deepEqual(r.months.slice(0,5).map(m=>m.value),[-74.88,243.67,5910.44,16809.9,21719.5]);assert.ok(r.months.slice(5).every(m=>m.referenceSales===null&&m.value===null));assert.ok(r.periods.every(p=>p.value===null&&p.availability==='partial'));});
test('MUJER uses identical commercial Type sets on both sides, not full eight-Type reference against partial current stock',()=>{const f=fixture('MUJER'),r=run(f),m=r.months[9];assert.equal(m.partial,true);assert.equal(m.totalTypes,8);assert.equal(m.comparableTypes.length,5);assert.ok(!m.comparableTypes.includes('BOTA'));assert.ok(!m.comparableTypes.includes('GUILLERMINA'));near(m.currentSales,565.685078488);near(m.displayedSales,567.223541219);near(m.referenceSales,628.575553);assert.equal(m.value,-10.01);assert.match(m.provenance,/BOTA.*2025 sin registros/);});
test('MUJER historical comparison excludes only unmatched Types while retaining the original sales row',()=>{const f=fixture('MUJER'),before=f.rows.find(r=>r.id==='sales');const r=run(f);near(r.months[0].currentSales,436.030501);near(r.months[0].displayedSales,436.034661);assert.equal(r.months[0].value,-24.47);assert.equal(connect(f.rows,f.scope,f.s,f.c,f.now).find(r=>r.id==='sales'),before);});
test('partial Gender periods sum the same paired monthly amounts, without completing missing Types',()=>{const f=fixture('MUJER'),r=run(f);near(r.periods[0].value,-16.43865763034299);near(r.periods[1].value,-8.931056849602626);near(r.periods[2].value,-13.320233946263492);assert.ok(r.periods.every(p=>p.availability==='partial'));assert.match(r.periods[2].provenance,/conjunto puede variar entre meses/);});
test('commercial reference can include SLIP ON in December independently of its blocked financial trajectory',()=>{const f=fixture('MUJER');const example=f.s.commercialReference.rows.find(r=>r.year===2025&&r.month===12&&r.gender==='MUJER'&&r.type==='BOTIN');f.s.commercialReference.rows.push({...example,type:'SLIP ON',collection:'TEST-ONLY-COMPARABLE',sales:1});const m=run(f).months[11];assert.ok(m.comparableTypes.includes('SLIP ON'));assert.equal(f.d.months[2].rows.find(r=>r.gender==='MUJER'&&r.type==='SLIP ON').closing,null);});
test('source quality warnings persist without re-estimating, deduplicating or changing observed amounts',()=>{const f=fixture(),r=run(f);assert.match(r.months[8].provenance,/registros repetidos/);assert.match(r.months[11].provenance,/registros repetidos/);near(r.months[11].referenceSales,108.190274);});
test('one-row connection preserves every financial and commercial result by identity',()=>{const f=fixture(),before=JSON.stringify(f),rows=connect(f.rows,f.scope,f.s,f.c,f.now);for(const r of f.rows)if(r.id!=='variation')assert.equal(rows.find(x=>x.id===r.id),r);assert.equal(JSON.stringify(f),before);assert.equal(rows.length,f.rows.length);near(rows.find(r=>r.id==='closing').cells[11].value,506.759980796);});
test('navigation recalculates the correct reference without altering the shared joint allocation',()=>{const f=fixture(),d=JSON.stringify(f.d);const first=run(f);const g=fixture('BOTA');assert.equal(run(g).months[9].value,null);assert.deepEqual(run(f),first);assert.equal(JSON.stringify(f.d),d);});
test('unsupported general, collection and 2027 views remain entirely untouched',()=>{const f=fixture();for(const scope of [{...f.scope,gender:all},{...f.scope,collection:JSON.stringify('VERANO 2026')},{...f.scope,year:2027}])assert.equal(connect(f.rows,scope,f.s,f.c,f.now),f.rows);});
test('existing tooltip mechanism exposes concise context and preserves full technical provenance',()=>{const f=fixture('MUJER'),rows=connect(f.rows,f.scope,f.s,f.c,f.now),cell=rows.find(r=>r.id==='variation').cells[9],text=planningCellExplanation(cell,'variation');assert.match(text,/2025/);assert.match(text,/5\/8/);assert.match(text,/REAL agregado.*GT estimado/);assert.doesNotMatch(text,/revision|TB_TBX/);assert.match(cell.provenance,/TB_TBX_VENTA_TRX_INV_ERP_CL/);assert.match(cell.provenance,/venta visible sin modificar/);});
test('pending Type tooltip explains missing reference without claiming zero demand',()=>{const f=fixture('BOTA'),r=connect(f.rows,f.scope,f.s,f.c,f.now),cell=r.find(x=>x.id==='variation').cells[9];assert.match(planningCellExplanation(cell,'variation'),/2025 sin registros/);assert.equal(cell.value,null);});
