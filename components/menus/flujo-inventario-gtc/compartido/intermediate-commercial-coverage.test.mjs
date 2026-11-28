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

const improved=f=>{const c=distributeBaseCommercial(f.s,f.t,{recoverCoverage:true}),a=baseReceiptAnchor(f.s,f.a, { historicalHypothesis: true });return{c,a,d:simulateJointReplenishment(f.s,c,a,{scenario:'base-september',now:f.now})};};
const allocation=(c,g,t,m)=>c.months.find(x=>x.month===m).allocations.find(x=>x.gender===g&&x.type===t);
const originalMissing=[['MUJER','GUILLERMINA'],['MUJER','SLIP ON'],['NINA','ZAPATILLA'],['NINO','BOTIN'],['NINO','ZAPATILLA'],['UNISEX','BOTA'],['UNISEX','ZAPATO']];
const sum=(items,key)=>items.reduce((n,r)=>n+(r[key]===null?0n:q(r[key],9)),0n);
test('the seven targets have traceable coverage states and paired sale-cost, without category-specific rules',()=>{
 const f=fixture(),{c}=improved(f);for(const [g,t] of originalMissing)for(const m of [10,11,12]){const a=allocation(c,g,t,m);assert.ok(a.evidence);assert.equal(a.sales===null,a.cost===null);}
 for(const [g,t] of originalMissing.filter(x=>x[1]!=='ZAPATO'))for(const m of [10,11,12]){const r=allocation(c,g,t,m);if(g==='MUJER'&&t==='SLIP ON'&&m===12)assert.equal(r.evidence.level,'B');else assert.equal(r.evidence.level,'D');}
});
test('UNISEX/ZAPATO uses 212 registered source records across February-September, not invented prehistory',()=>{
 const f=fixture(),{c}=improved(f);assert.equal(f.s.commercialReference.rows.filter(r=>r.gender==='UNISEX'&&r.type==='ZAPATO').length,0);
 for(const m of [10,11,12]){const r=allocation(c,'UNISEX','ZAPATO',m);assert.equal(r.evidence.level,'C');assert.equal(r.evidence.confidence,'low');assert.ok(Number(r.sales)>0&&Number(r.cost)>0&&Number(r.cost)<Number(r.sales));assert.match(r.evidence.description,/212 registros/);assert.match(r.evidence.description,/2, 3, 4, 5, 6, 7, 8, 9/);assert.match(r.evidence.description,/no se inserta como cero/);assert.match(r.evidence.description,/Sin curva anual propia/);}
});
test('GUILLERMINA remains pending: four months, no future homologous curve, and loss-making observed pairs',()=>{
 const f=fixture(),{c}=improved(f);for(const m of [10,11,12]){const a=allocation(c,'MUJER','GUILLERMINA',m);assert.equal(a.sales,null);assert.match(a.evidence.description,/seis meses/);}
});
test('SLIP ON keeps the valid December reference with its loss-margin warning; October-November stay unknown',()=>{
 const f=fixture(),{c}=improved(f);for(const m of [10,11]){assert.equal(allocation(c,'MUJER','SLIP ON',m).cost,null);assert.match(allocation(c,'MUJER','SLIP ON',m).evidence.description,/ninguno/);}
 assert.match(allocation(c,'MUJER','SLIP ON',12).evidence.description,/margen histórico negativo/);
});
test('NINA/ZAPATILLA negative October 2025 is not used as an absolute positive weight',()=>{
 const f=fixture(),bad=f.s.commercialReference.rows.filter(r=>r.year===2025&&r.month===10&&r.gender==='NINA'&&r.type==='ZAPATILLA');assert.ok(bad.some(r=>r.sales<0&&r.cost<0));
 const {c}=improved(f);for(const m of [10,11,12])assert.equal(allocation(c,'NINA','ZAPATILLA',m).cost,null);
});
test('NINO/BOTIN, NINO/ZAPATILLA and UNISEX/BOTA do not get positive demand from catalog presence alone',()=>{
 const f=fixture(),{c}=improved(f);for(const [g,t] of [['NINO','BOTIN'],['NINO','ZAPATILLA'],['UNISEX','BOTA']]){assert.equal(f.s.commercial.filter(r=>r.gender===g&&r.type===t).length,0);for(const m of [10,11,12])assert.equal(allocation(c,g,t,m).cost,null);}
});
test('all three aggregate sale and cost anchors remain identical to H4.3B.2E',()=>{
 const f=fixture(),old=run(f),{c}=improved(f);for(const m of [10,11,12]){const a=c.months.find(r=>r.month===m),b=old.c.months.find(r=>r.month===m);assert.equal(a.sales,b.sales);assert.equal(a.cost,b.cost);assert.equal(a.referenceYear,b.referenceYear);assert.equal(sum(a.allocations,'sales')+q(a.unassignedSales,9),q(a.sales,9));assert.equal(sum(a.allocations,'cost')+q(a.unassignedCost,9),q(a.cost,9));assert.equal(new Set(a.allocations.map(g=>g.id)).size,a.allocations.length);}
});
test('new weights renormalize existing groups instead of adding sales or costs on top',()=>{
 const f=fixture(),old=run(f),{c}=improved(f);for(const m of [10,11,12]){assert.ok(Number(allocation(c,'MUJER','BOTIN',m).cost)<Number(allocation(old.c,'MUJER','BOTIN',m).cost));assert.ok(Number(allocation(c,'MUJER','BOTA',m).sales)<Number(allocation(old.c,'MUJER','BOTA',m).sales));}
});
test('a new negative projected margin rejects the entire candidate pair without clamping either component',()=>{
 const f=fixture(),fr=f.t.scenarios.find(r=>r.scenario==='2026FR').months.find(r=>r.month===11);fr.cost=-fr.sales*10;
 const {c}=improved(f),a=allocation(c,'UNISEX','ZAPATO',11);assert.equal(a.sales,null);assert.equal(a.cost,null);assert.match(a.evidence.description,/margen razonable/);const m=c.months.find(r=>r.month===11);assert.equal(sum(m.allocations,'cost')+q(m.unassignedCost,9),q(m.cost,9));
});
test('missing or incompatible extraction controls refuse the provisional own-share fallback',()=>{
 for(const change of [f=>f.s.commercialReference.auditedPeriods.find(r=>r.year===2026&&r.month===4).state='failed',f=>f.s.commercialReference.version='foreign']){const f=fixture();change(f);const {c}=improved(f);assert.equal(allocation(c,'UNISEX','ZAPATO',11).cost,null);}
});
test('duplicate source keys, null costs and negative own observations are never silently repaired',()=>{
 for(const change of [f=>f.s.commercial.push({...f.s.commercial.find(r=>r.gender==='UNISEX'&&r.type==='ZAPATO')}),f=>{f.s.commercial.find(r=>r.gender==='UNISEX'&&r.type==='ZAPATO').cost=null;},f=>{f.s.commercial.find(r=>r.gender==='UNISEX'&&r.type==='ZAPATO').sales=-100;}]){
 const f=fixture();change(f);assert.equal(allocation(improved(f).c,'UNISEX','ZAPATO',11).sales,null);}
});
test('an absent own month is not a zero: fewer than six months remains pending',()=>{
 const f=fixture();f.s.commercial=f.s.commercial.filter(r=>!(r.gender==='UNISEX'&&r.type==='ZAPATO'&&r.month<5));assert.equal(allocation(improved(f).c,'UNISEX','ZAPATO',11).cost,null);
});
test('future REAL cannot calibrate the estimate or shift the fixed cut',()=>{
 const f=fixture(),before=improved(f);f.s.commercial.push({...f.s.commercial.find(r=>r.gender==='UNISEX'&&r.type==='ZAPATO'),month:10,sales:9e8,cost:8e8});
 f.t.scenarios.find(s=>s.scenario==='2026E').months.filter(r=>r.month>=10).forEach(r=>{r.sales=9e9;r.realCost=-8e9;});const after=improved(f);assert.deepEqual(after.c.months,before.c.months);assert.deepEqual(after.d.months,before.d.months);assert.equal(after.d.lastObservedMonth,9);
});
test('new coverage is nineteen complete, one partial and five pending, still six of eight for MUJER',async()=>{
 const {selectedCommercialCoverage}=await import('./intermediate-commercial-distribution.ts');const f=fixture(),{c}=improved(f);
 const allScope={...scope(f),gender:all};assert.deepEqual((({total,complete,partial,pending})=>({total,complete,partial,pending}))(selectedCommercialCoverage(c,allScope)),{total:25,complete:19,partial:1,pending:5});const woman=selectedCommercialCoverage(c,scope(f));assert.equal(woman.complete,6);assert.equal(woman.partial,1);assert.equal(woman.pending,1);
});
test('expanded costs recalculate minimum needs and keep budget = assigned + residual exactly',()=>{
 const f=fixture(),old=run(f),{d}=improved(f);for(const m of d.months){assert.equal(m.rows.filter(r=>r.state==='provisional').length,19);assert.equal(q(m.assigned,9)+q(m.residual,9),q(m.budget,9));assert.equal(sum(m.rows,'receipts'),q(m.assigned,9));assert.ok(Number(m.assigned)>Number(old.d.months.find(r=>r.month===m.month).assigned));assert.equal(m.budget,old.d.months.find(r=>r.month===m.month).budget);}
});
test('all valid stocks remain continuous and nonnegative; no changes to history or the input package',()=>{
 const f=fixture(),original=JSON.stringify(f),{d}=improved(f);for(const m of d.months)for(const r of m.rows){if(r.state!=='provisional')continue;assert.ok(q(r.closing,9)>=0n);assert.equal(q(r.opening,9)+q(r.receipts,9)-q(r.cost,9),q(r.closing,9));if(m.month>10)assert.equal(r.opening,d.months.find(x=>x.month===m.month-1).rows.find(x=>x.id===r.id).closing);}
 assert.equal(JSON.stringify(f),original);
});
test('insufficient financial anchor exposes a deficit and blocks following months instead of truncating stock',()=>{
 const f=fixture();f.a.historicalReferences.filter(r=>r.month===10).forEach(r=>r.value=0.000001);const {d}=improved(f);assert.ok(Number(d.months[0].shortfall)>0);assert.ok(d.months[0].rows.some(r=>r.state==='infeasible'&&r.closing===null&&Number(r.candidateClosing)<0));assert.ok(d.months[1].rows.some(r=>r.state==='blocked'));
});
test('historical monthly cells, provenance and H1 remain exactly unchanged',()=>{
 const f=fixture(),old=run(f),{c,d}=improved(f),sc=scope(f),history=observedPlanningHistory(f.s,sc),finance={snapshot:f.s,active:true,loading:false,error:null};
 const rows=(c,d)=>connectReplenishmentRows(intermediatePlanningRows(sc,history,'ready',null,finance,{distribution:c,loading:false,error:null}),sc,d);
 const before=rows(old.c,old.d),after=rows(c,d);for(const r of before){const n=after.find(g=>g.id===r.id);assert.deepEqual(n.cells.slice(0,9),r.cells.slice(0,9));assert.deepEqual(n.periodCells?.[1],r.periodCells?.[1]);}
});
test('MUJER DF stays unavailable while its financial/commercial cohort is partial; UNISEX/ZAPATO may calculate its own DF',()=>{
 const f=fixture(),{c,d}=improved(f);for(const sc of [scope(f),{...scope(f),gender:JSON.stringify('UNISEX'),type:JSON.stringify('ZAPATO')}]){
 const rows=connectReplenishmentRows(intermediatePlanningRows(sc,observedPlanningHistory(f.s,sc),'ready',null,{snapshot:f.s,active:true,loading:false,error:null},{distribution:c,loading:false,error:null}),sc,d);
 for(const month of [10,11,12]){const value=rows.find(r=>r.id==='financial-days').cells[month-1].value;if(sc.gender===JSON.stringify('MUJER'))assert.equal(value,null);else assert.equal(typeof value,'number');}
 }
});
test('technical legacy scenario and active evidence scenario have separate caches with identical aggregates',async()=>{
 const f=fixture(),legacy=createBaseCommercialCache(),active=createBaseCommercialCache({recoverCoverage:true});const a=legacy.read(f.s,f.t,f.now),b=active.read(f.s,f.t,f.now);assert.notEqual(a.revision,b.revision);assert.equal(allocation(a,'UNISEX','ZAPATO',10).sales,null);assert.notEqual(allocation(b,'UNISEX','ZAPATO',10).sales,null);assert.equal(active.read(f.s,f.t,f.now),b);
});

test('a synthetic complete MUJER cohort unlocks aggregate DF through the shared formula only',async()=>{
 const {calculatePlanningFinancialDays}=await import('./planning-financial-days.ts');const f=fixture();
 const sample=f.s.commercialReference.rows.find(r=>r.year===2024&&r.month===10);
 for(const type of ['GUILLERMINA','SLIP ON'])for(const month of [10,11,12])f.s.commercialReference.rows.push({...sample,year:2024,month,collection:'SYNTHETIC-REFERENCE',gender:'MUJER',type,sales:2,cost:1,records:10});
 const {c,d}=improved(f),sc=scope(f),rows=connectReplenishmentRows(intermediatePlanningRows(sc,observedPlanningHistory(f.s,sc),'ready',null,{snapshot:f.s,active:true,loading:false,error:null},{distribution:c,loading:false,error:null}),sc,d);
 for(const month of [10,11,12]){const selected=selectedReplenishment(d,sc,month);assert.equal(selected.partial,false);assert.equal(selected.valid.length,8);const value=rows.find(r=>r.id==='financial-days').cells[month-1].value;
 const series=Array.from({length:12},(_,i)=>({year:2026,month:i+1,cost:rows.find(r=>r.id==='cost').cells[i].value,closing:rows.find(r=>r.id==='closing').cells[i].value}));assert.equal(value,calculatePlanningFinancialDays(series,2026,month).value);assert.equal(typeof value,'number');}
});
test('a synthetic valid alternate whole frame recovers its own GT month before a weaker YTD estimate',()=>{
 const f=fixture();for(const r of f.s.commercialReference.rows.filter(r=>r.year===2025&&r.month===10&&r.gender==='NINA'&&r.type==='ZAPATILLA')){r.sales=0;r.cost=0;}
 const sample=f.s.commercialReference.rows.find(r=>r.year===2025&&r.month===10);f.s.commercialReference.rows.push({...sample,collection:'SYNTHETIC-REFERENCE',gender:'UNISEX',type:'ZAPATO',sales:4,cost:1,records:10});
 const r=allocation(improved(f).c,'UNISEX','ZAPATO',10);assert.equal(r.evidence.level,'B');assert.match(r.evidence.description,/2025/);assert.equal(r.evidence.confidence,'historical-reference');
});
test('explicit registered zero pairs are preserved as net source references, not operational zero certificates',()=>{
 const f=fixture();const sample=f.s.commercialReference.rows.find(r=>r.year===2024&&r.month===10);f.s.commercialReference.rows.push({...sample,collection:'SYNTHETIC-REGISTERED-ZERO',gender:'MUJER',type:'GUILLERMINA',sales:0,cost:0,records:2});
 const r=allocation(improved(f).c,'MUJER','GUILLERMINA',10);assert.equal(r.sales,'0');assert.equal(r.cost,'0');assert.equal(r.evidence.level,'B');assert.match(r.evidence.description,/no movimiento GT observado/);
});
