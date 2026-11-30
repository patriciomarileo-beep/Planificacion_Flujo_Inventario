import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
registerHooks({resolve(s,c,next){try{return next(s,c);}catch(error){if(s.startsWith('.')&&c.parentURL){const u=new URL(s+'.ts',c.parentURL);if(existsSync(u))return{url:u.href,shortCircuit:true};}throw error;}}});
const {generalMonthProvenance:general,intermediateMonthProvenance:intermediate}=await import('./planning-month-provenance.ts');
const {historicalMeanReceiptProjection}=await import('./general-receipt-forecast.ts');
const {automaticFinancialContext}=await import('./automatic-financial-context.ts');
const {simulateInventory}=await import('./projection-model.ts');
const {scenarioYearMonths}=await import('./scenario-year.ts');
const {v2CommercialValues}=await import('../../../../lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales-v2.ts');
const read=p=>JSON.parse(readFileSync(new URL(p,import.meta.url),'utf8'));
function fixture(){
 const f=read('./general-receipt-forecast.fixture.json'),scope={brand:'CATERPILLAR',className:'CALZADO',year:2026};
 const history=Object.values(f.histories).flatMap(b=>b.rows.map(r=>({...r,margin:0,source:b.source})));
 const source={ready:true,historyVersion:JSON.parse(f.histories['2026'].cacheVersion).history,sourceModifiedAt:new Date(Number(history[0].daysEvidence.version)).toISOString()};
 const sourced=v2CommercialValues(f.commercial['2026'],scope),sim=simulateInventory(automaticFinancialContext(history,2026),{
  originalSourcesOnly:true,startAfter:{year:2026,month:9},period:{startYear:2026,endYear:2026},growth:0,margin:null,manualOpening:null,salesBases:{},receipts:{},adjustments:{},
  sourcedSales:sourced.sales,sourcedCosts:sourced.costs,sourcedMargins:sourced.margins,generalReceiptForecast:historicalMeanReceiptProjection(scope,history,source)});
 const rows=scenarioYearMonths(sim.months,history,2026,sourced.sales,sourced.costs,sourced.margins,true);
 return {scope,history,rows,commercial:f.commercial['2026']};
}
test('original financial and Toolbox responses identify nine historical, one mixed and two projected general periods',()=>{
 const f=fixture(),before=JSON.stringify(f),m=general(f);assert.deepEqual([...m.values()].map(m=>m.label),[...Array(9).fill('REAL'),'Mixto','Proyectado','Proyectado']);assert.equal(JSON.stringify(f),before);
 assert.ok(m.get(4).historicalConcepts.includes('receipts'),'audited published zero remains historical');
 assert.deepEqual(m.get(10).historicalConcepts,['sales','cost','margin']);assert.ok(!m.get(10).historicalConcepts.includes('closing'));
});
for(const [name,change] of [
 ['missing original',f=>{f.history=f.history.filter(h=>h.year!==2026||h.month!==1);}],
 ['duplicate original',f=>f.history.push({...f.history.find(h=>h.year===2026&&h.month===1)})],
 ['missing financial revision',f=>{f.history.find(h=>h.year===2026&&h.month===1).daysEvidence.version=null;}],
 ['incomplete collections',f=>{f.history.find(h=>h.year===2026&&h.month===1).daysEvidence.segmentsComplete=false;}],
 ['null receipt',f=>{f.rows[0].receipts=null;}],
 ['incompatible receipt revision',f=>{f.history.find(h=>h.year===2026&&h.month===1).receiptZeroEvidence.version='other';}],
 ['commercial context',f=>{f.commercial.brand='OTHER';}],
 ['commercial revision',f=>{f.commercial.cacheVersion=null;}],
 ['commercial null',f=>{f.commercial.scenarios.find(s=>s.scenario==='2026E').months[0].nullRecords=1;}],
 ['changed displayed cost',f=>{f.rows[0].cost+=1;}],
])test('insufficient evidence never labels the full column REAL: '+name,()=>{const f=fixture();change(f);assert.notEqual(general(f).get(1).kind,'actual');});
test('numeric zero and null remain distinct without mutating the calendar',()=>{const f=fixture();assert.equal(f.rows[3].receipts,0);assert.equal(general(f).get(4).kind,'actual');f.rows[3].receipts=null;assert.notEqual(general(f).get(4).kind,'actual');});
test('a future REAL source cannot promote a financial projection to a historical month',()=>{const f=fixture();assert.equal(f.rows[9].readOnly,undefined);assert.equal(general(f).get(10).kind,'mixed');});
test('a missing source yields no fabricated historical evidence',()=>{const f=fixture();f.commercial=null;f.history=[];assert.ok([...general(f).values()].every(m=>m.kind!=='actual'));assert.equal(general({...f,scope:{...f.scope,year:2027}}).size,0);});
function segment(){
 const snapshot=read('./observed-inventory-financial-days.fixture.json').snapshot;
 const scope={brand:snapshot.brand,className:snapshot.className,year:2026,gender:JSON.stringify('MUJER'),type:'__GTC_ALL__',collection:'__GTC_ALL__'};
 const rows=['opening','receipts','adjustments','closing','sales','cost','margin'].map(id=>({id,cells:Array.from({length:12},()=>({kind:'value',value:0,availability:id==='sales'||id==='cost'?'observed':'provisional'}))}));
 const commercial={brand:scope.brand,className:scope.className,year:2026,projection:{cutoffMonth:Math.max(...snapshot.study.input.months.map(m=>m.month))},months:Array.from({length:12},(_,i)=>({month:i+1,mode:i<9?'observed':'estimated',origin:i===9?'REAL':'FORECAST'}))};
 return{scope,snapshot,rows,commercial};
}
test('original reconstruction contract owns Historical labels; an estimated GT split is never REAL',()=>{const f=segment(),before=JSON.stringify(f),m=intermediate(f.scope,f.snapshot,f.commercial,f.rows);assert.deepEqual([...m.values()].map(m=>m.label),[...Array(9).fill('Histórico'),...Array(3).fill('Proyectado')]);assert.match(m.get(10).description,/desglose|Desglose/);assert.equal(JSON.stringify(f),before);});
test('incompatible reconstruction revision stays pending',()=>{const f=segment();f.snapshot.revision='old';assert.ok([...intermediate(f.scope,f.snapshot,f.commercial,f.rows).values()].every(m=>m.kind==='pending'));});
test('duplicate financial period stays pending',()=>{const f=segment();f.snapshot.study.input.months.push({...f.snapshot.study.input.months[0]});assert.equal(intermediate(f.scope,f.snapshot,f.commercial,f.rows).get(1).kind,'pending');});
test('missing reconstructed cell cannot be presented as compatible history',()=>{const f=segment();f.rows.find(r=>r.id==='receipts').cells[0].value=null;assert.equal(intermediate(f.scope,f.snapshot,f.commercial,f.rows).get(1).kind,'pending');});
test('new prospective cutoff is read from the contract, not from a fixed month list',()=>{const f=segment();f.commercial.projection.cutoffMonth=10;assert.equal(intermediate(f.scope,f.snapshot,f.commercial,f.rows).get(10).kind,'pending');});
test('Type selection uses the same historical boundary without certifying physical inventory',()=>{const f=segment();f.scope.type=JSON.stringify('BOTIN');const m=intermediate(f.scope,f.snapshot,f.commercial,f.rows);assert.equal(m.get(1).label,'Histórico');assert.match(m.get(1).description,/No es inventario físico certificado/);});
test('V1 exact label declarations and historical palette are reused inside the scoped skin',()=>{
 const css=readFileSync(new URL('./monthly-planning-appearance.module.css',import.meta.url),'utf8'),v1=readFileSync(new URL('../../flujo-inventario/compartido/flujo-inventario.module.css',import.meta.url),'utf8');
 const declarations=(text,name)=>text.match(new RegExp('\\.'+name+' \\{([^}]+)\\}'))[1].trim();
 assert.equal(declarations(css,'monthProvenanceLabel'),declarations(v1,'planActualMonthLabel'));
 for(const color of ['#dfe3e8','#374151','#f0f1f3'])assert.ok(css.includes(color));
 assert.ok(css.includes(':not([data-financial-concept=closing])'));assert.ok(css.includes(':not([data-financial-negative=true])'));
});
