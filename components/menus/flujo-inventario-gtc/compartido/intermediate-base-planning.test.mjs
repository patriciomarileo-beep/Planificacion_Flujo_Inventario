import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {existsSync,readFileSync} from 'node:fs';
registerHooks({resolve(s,c,n){try{return n(s,c);}catch(e){if(s.startsWith('.')&&c.parentURL){const u=new URL(s+'.ts',c.parentURL);if(existsSync(u))return{url:u.href,shortCircuit:true};}throw e;}}});
const {distributeBaseCommercial,octoberProspectiveCommercial,baseReceiptAnchor,createBaseCommercialCache}=await import('./intermediate-base-planning.ts');
const {simulateJointReplenishment}=await import('./intermediate-replenishment.ts');
const {generalReceiptAnchor}=await import('./intermediate-receipt-anchor.ts');
const {buildProjectionContext,simulateInventory}=await import('./projection-model.ts');
const {scenarioYearMonths}=await import('./scenario-year.ts');
const {distributeIntermediateCommercial}=await import('./intermediate-commercial-distribution.ts');
const {intermediatePlanningRows}=await import('./intermediate-planning-rows.ts');
const {observedPlanningHistory}=await import('./observed-inventory-planning.ts');
const {connectReplenishmentRows,selectedReplenishment,replenishmentIncomeSummary}=await import('./intermediate-replenishment-presentation.ts');
const {inventoryUnits:q}=await import('./inventory-distribution-money.ts');
const json=f=>JSON.parse(readFileSync(new URL(f,import.meta.url),'utf8'));
const all='__GTC_ALL__';
function fixture(){
 const s=json('./observed-inventory-financial-days.fixture.json').snapshot;
 const ref=json('./commercial-monthly-gt.fixture.json').commercialReference;
 s.commercialReference={...ref,rows:[...ref.rows,...json('./base-planning-reference.fixture.json').rows]};
 const t=json('../../../../lib/menus/flujo-inventario-gtc/compartido/monthly-commercial.fixture.json').totals;
 const h=json('./intermediate-receipt-history.fixture.json').histories;
 const history=Object.values(h).flatMap(x=>x.rows.map(r=>({...r,margin:0,source:'bigquery'})));
 const ctx=buildProjectionContext(history),sim=simulateInventory(ctx,{period:{startYear:2026,endYear:2026},growth:0,margin:null,manualOpening:null,salesBases:{},receipts:{},adjustments:{}});
 const a=generalReceiptAnchor({brand:s.brand,className:s.className,year:2026,ready:true,receiptsReady:true,receiptScenarioId:'capture',receiptHistoryVersion:JSON.parse(h['2026'].cacheVersion).history,receiptSourceModifiedAt:s.sources.financial.version,receiptReferences:ctx.receiptReferences,rows:scenarioYearMonths(sim.months,history,2026)},true,{},undefined,history);
 return {s,t,a,history,now:Date.parse(s.checkedAt)};
}
const run=f=>{const c=distributeBaseCommercial(f.s,f.t),a=baseReceiptAnchor(f.s,f.a, { historicalHypothesis: true });return{c,a,d:simulateJointReplenishment(f.s,c,a,{scenario:'base-september',now:f.now})};};
const scope=(f,type)=>({brand:f.s.brand,className:f.s.className,year:2026,collection:all,gender:JSON.stringify('MUJER'),type:type?JSON.stringify(type):all});
const group=(d,type,month)=>d.months.find(m=>m.month===month).rows.find(r=>r.gender==='MUJER'&&r.type===type);
test('base fixes September as financial cut and forecasts all three months',()=>{
 const f=fixture(),{c,d}=run(f);assert.equal(d.lastObservedMonth,9);assert.equal(d.scenario,'base-september');assert.equal(d.coverageDays,0);assert.deepEqual(d.months.map(m=>m.month),[10,11,12]);
 assert.equal(c.months.find(m=>m.month===10).origin,'HISTORICAL');for(const month of [11,12])assert.equal(c.months.find(m=>m.month===month).origin,'FORECAST');
});
test('October uses eligible 2024 monthly GT and separate comparable YTD factors, never REAL',()=>{
 const f=fixture(),oct=octoberProspectiveCommercial(f.s),ref=f.s.commercialReference;
 assert.equal(oct.status,'available');assert.equal(oct.scenario,'GT-2024-YTD-SEP');assert.match(oct.provenance,/cohorte común de 19 grupos/);assert.match(oct.provenance,/Factores independientes/);
 const before=JSON.stringify(oct);f.t.scenarios.find(s=>s.scenario==='2026E').months.find(m=>m.month===10).sales=1e10;
 f.s.commercial.push({...f.s.commercial[0],month:10,sales:1e10,cost:1e10});assert.equal(JSON.stringify(octoberProspectiveCommercial(f.s)),before);
});
test('all future REAL values, including November/December, are excluded before monthly selection',()=>{
 const f=fixture(),before=run(f);const e=f.t.scenarios.find(s=>s.scenario==='2026E');
 for(const m of e.months.filter(m=>m.month>=10)){m.sales=1e8;m.realCost=-1e8;m.realRecords=1;m.salesRecords=1;m.records=1;m.origins=['REAL'];}
 const after=run(f);assert.deepEqual(after.c.months,before.c.months);assert.deepEqual(after.d.months,before.d.months);
});
test('future actual GT records cannot replace prospectively estimated commercial amounts',()=>{
 const f=fixture(),before=run(f);f.s.commercial.push({...f.s.commercial[0],month:10,sales:1e8,cost:1e8});
 assert.deepEqual(run(f).c.months,before.c.months);assert.deepEqual(run(f).d.months,before.d.months);
});
test('missing FORECAST remains unavailable even if that month has REAL',()=>{
 const f=fixture();f.t.scenarios.find(s=>s.scenario==='2026FR').months=f.t.scenarios.find(s=>s.scenario==='2026FR').months.filter(m=>m.month!==11);
 const {c,d}=run(f);assert.equal(c.months.find(m=>m.month===11).status,'pending');assert.equal(group(d,'BOTIN',11).closing,null);assert.equal(group(d,'BOTIN',12).closing,null);
});
test('October without quality-controlled references stays pending, never falls back to REAL',()=>{
 const f=fixture();f.s.commercialReference.rows=f.s.commercialReference.rows.filter(r=>r.month!==10);
 const {c,d}=run(f);assert.equal(c.months.find(m=>m.month===10).cost,null);assert.equal(group(d,'BOTIN',10).closing,null);
});
test('missing YTD audit, invalid classifications and nonpositive denominators block October',()=>{
 for(const change of [f=>f.s.commercialReference.auditedPeriods.find(p=>p.year===2024&&p.month===3).state='failed',f=>f.s.commercialReference.version='foreign',f=>f.s.commercialReference.rows.filter(r=>r.year===2024&&r.month<=9).forEach(r=>r.cost=0)]){
  const f=fixture();change(f);assert.equal(octoberProspectiveCommercial(f.s).status,'pending');
 }
});
test('October receipt is nominal 2025 history, with explicit 2024 uncertainty, no residual reclassification',()=>{
 const f=fixture(),{a,d}=run(f),ref=f.a.historicalReferences.find(r=>r.month===10&&r.year===2025);
 assert.equal(a.months.find(m=>m.month===10).value,ref.value);assert.equal(d.months[0].budget,'591.509217678');assert.match(d.months[0].origin,/referencia histórica 2025/);assert.match(d.months[0].origin,/octubre 2024/);assert.match(d.months[0].origin,/no recepción confirmada/);
});
test('reference fallback is historical 2024 only when 2025 is missing; no arbitrary percentage',()=>{
 const f=fixture();f.a.historicalReferences=f.a.historicalReferences.filter(r=>r.year!==2025);const a=baseReceiptAnchor(f.s,f.a, { historicalHypothesis: true });assert.equal(a.months[0].reference.year,2024);
});
test('missing receipt anchor and incompatible financial version do not create zero or fake receipts',()=>{
 for(const change of [f=>f.a.historicalReferences=[],f=>f.a.sourceModifiedAt='foreign']){const f=fixture();change(f);const {d}=run(f);assert.equal(d.months[0].budget,null);assert.equal(group(d,'BOTIN',10).receipts,null);assert.equal(group(d,'BOTIN',12).closing,null);}
});
test('all old history cells, provenance and H1 are exactly unchanged',()=>{
 const f=fixture(),{c,d}=run(f),sc=scope(f),h=observedPlanningHistory(f.s,sc),finance={snapshot:f.s,active:true,loading:false,error:null};
 const before=intermediatePlanningRows(sc,h,'ready',null,finance,{distribution:distributeIntermediateCommercial(f.s,f.t),loading:false,error:null});
 const after=connectReplenishmentRows(intermediatePlanningRows(sc,h,'ready',null,finance,{distribution:c,loading:false,error:null}),sc,d);
 for(const row of before){const next=after.find(r=>r.id===row.id);assert.deepEqual(next.cells.slice(0,9),row.cells.slice(0,9),row.id);assert.deepEqual(next.periodCells?.[1],row.periodCells?.[1],row.id+' H1');}
});
test('all assigned receipts plus residual exactly conserve the monthly parent budgets',()=>{
 const f=fixture(),{d}=run(f);for(const m of d.months){assert.equal(q(m.assigned,9)+q(m.residual,9),q(m.budget,9));assert.equal(m.rows.reduce((n,r)=>n+(r.receipts===null?0n:q(r.receipts,9)),0n),q(m.assigned,9));assert.ok(q(m.residual,9)>0n);}
 assert.equal(d.months[1].budget,'816.308074628');assert.equal(d.months[2].budget,'227.559732324');
});
test('stocks start at the exact September estimate and continue monthly with nonnegative valid closings',()=>{
 const f=fixture(),{d}=run(f);for(const m of d.months)for(const r of m.rows){if(r.state!=='provisional')continue;assert.ok(q(r.closing,9)>=0n);assert.equal(q(r.opening,9)+q(r.receipts,9)-q(r.cost,9),q(r.closing,9));assert.equal(r.adjustments,'0');assert.equal(r.opening,m.month===10?f.s.study.reconstruction.rows.find(p=>p.month===9&&p.groupId===r.id).closing:d.months.find(p=>p.month===m.month-1).rows.find(p=>p.id===r.id).closing);}
});
test('BOTIN consumes stock; BOTA receives minimum only; needs reflect new projected October costs',()=>{
 const f=fixture(),{d}=run(f);for(const m of d.months){assert.equal(group(d,'BOTIN',m.month).receipts,'0');assert.equal(group(d,'BOTA',m.month).receipts,group(d,'BOTA',m.month).cost);assert.equal(group(d,'BOTA',m.month).closing,'0');}
 assert.notEqual(group(d,'BOTIN',10).cost,'55.472079816');assert.notEqual(d.months[0].minimumNeed,'1.53067655');
});
test('insufficient projected receipt budget exposes negative candidate and blocks continuity without clamp',()=>{
 const f=fixture();f.a.historicalReferences.filter(r=>r.month===10).forEach(r=>r.value=0.000001);const {d}=run(f);assert.ok(Number(d.months[0].shortfall)>0);const b=group(d,'BOTA',10);assert.equal(b.state,'infeasible');assert.equal(b.closing,null);assert.ok(Number(b.candidateClosing)<0);assert.equal(group(d,'BOTA',11).state,'blocked');
});
test('all incomplete groups remain present; MUJER subtotal and DF do not mix cohorts',()=>{
 const f=fixture(),{d,c}=run(f),sc=scope(f);assert.equal(d.months[0].rows.length,25);const summary=replenishmentIncomeSummary(d,sc);assert.equal(summary.completeCostGroups,18);assert.equal(summary.missingCostGroups.length,7);assert.equal(summary.months[0].localViable,6);
 const finance={snapshot:f.s,active:true,loading:false,error:null},rows=connectReplenishmentRows(intermediatePlanningRows(sc,observedPlanningHistory(f.s,sc),'ready',null,finance,{distribution:c,loading:false,error:null}),sc,d);
 for(const m of [10,11,12])assert.equal(rows.find(r=>r.id==='financial-days').cells[m-1].value,null);
 for(const m of [10,11,12]){const local=selectedReplenishment(d,sc,m);assert.equal(local.partial,true);assert.equal(local.valid.length,6);assert.equal(group(d,'GUILLERMINA',m).closing,null);}
});
test('cache is shared by navigation but revalidates source compatibility before reuse',()=>{
 const f=fixture(),cache=createBaseCommercialCache(),first=cache.read(f.s,f.t,f.now);assert.equal(cache.read(f.s,f.t,f.now),first);f.s.sources.commercialBusiness.version='foreign';assert.throws(()=>cache.read(f.s,f.t,f.now));
});
test('inputs remain unmodified and legacy O1/O2/30-day engines remain available',()=>{
 const f=fixture(),initial=JSON.stringify(f);run(f);assert.equal(JSON.stringify(f),initial);const c=distributeIntermediateCommercial(f.s,f.t);
 for(const scenario of ['O1','O2'])assert.equal(simulateJointReplenishment(f.s,c,f.a,{scenario,coverageDays:30,now:f.now}).months.length,3);
});
test('technical scenario selectors are absent from the main sheet and no persistence is added',()=>{
 const sheet=readFileSync(new URL('./intermediate-planning-sheet.tsx',import.meta.url),'utf8');assert.ok(!sheet.includes('Escenario de reposición'));assert.ok(!sheet.includes('Cobertura de reposición'));assert.match(sheet,/BASE_PLANNING_NOTICE/);assert.ok(!sheet.includes('setSimulations'));
});

test('a complete October FORECAST published before the September cut is preferred over historical extrapolation',()=>{
 const f=fixture(),fr=f.t.scenarios.find(s=>s.scenario==='2026FR');fr.executionDate='2026-09-30';
 const m=structuredClone(fr.months.find(m=>m.month===11));m.month=10;fr.months=fr.months.filter(m=>m.month!==10);fr.months.push(m);
 const {c}=run(f),oct=c.months.find(m=>m.month===10);assert.equal(oct.origin,'FORECAST');assert.ok(Math.abs(Number(oct.sales)-m.sales)<=0.000000001);assert.match(oct.provenance,/antes del corte/);
});
test('a later October FORECAST is not relabeled as a prediction available at September close',()=>{
 const f=fixture(),fr=f.t.scenarios.find(s=>s.scenario==='2026FR');const m=structuredClone(fr.months.find(m=>m.month===11));m.month=10;fr.months=fr.months.filter(m=>m.month!==10);fr.months.push(m);
 assert.equal(run(f).c.months.find(m=>m.month===10).origin,'HISTORICAL');
});
