import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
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

const {intermediateInventoryTargets}=await import('./intermediate-inventory-target.ts');
const {calculatePlanningFinancialDays}=await import('./planning-financial-days.ts');
const advance=f=>{const base=improved(f);return{...base,n:simulateJointReplenishment(f.s,base.c,base.a,{scenario:'base-september',allocationPolicy:'future-coverage',now:f.now})};};
const r=(n,g,t,m)=>n.months.find(x=>x.month===m).rows.find(x=>x.gender===g&&x.type===t);
const unitSum=(items,key)=>items.reduce((n,x)=>n+(x[key]===null?0n:q(x[key],9)),0n);
function freeze(x){if(x&&typeof x==='object'){Object.freeze(x);Object.values(x).forEach(freeze);}return x;}
const {partialPlanningFinancialDays}=await import('./partial-planning-financial-days.ts');
function sample(){const f=fixture(),v=advance(f);return{f,...v,sc:scope(f),context:{snapshot:f.s,commercial:v.c,now:f.now}};}
function base(v,sc=v.sc){return intermediatePlanningRows(sc,observedPlanningHistory(v.f.s,sc),'ready',null,{snapshot:v.f.s,active:true,loading:false,error:null},{distribution:v.c,loading:false,error:null});}
const present=(v,sc=v.sc,context=v.context)=>connectReplenishmentRows(base(v,sc),sc,v.n,context);
const df=(rows,m)=>rows.find(r=>r.id==='financial-days').cells[m-1];
const prepared=v=>partialPlanningFinancialDays(v.sc,v.n,v.context);
const fail=v=>{assert.equal(prepared(v).ready,false);const rs=present(v);for(const m of [10,11,12]){assert.equal(df(rs,m).value,null);assert.match(df(rs,m).provenance,/DF parcial pendiente:/);}};

test('partial DF identifies one dynamic six-of-eight cohort across all future months',()=>{const v=sample(),p=prepared(v);assert.equal(p.ready,true,p.reason);assert.equal(p.count,6);assert.equal(p.total,8);assert.equal(new Set(p.groupIds).size,6);for(const id of p.groupIds)for(const m of v.n.months)assert.equal(m.rows.find(r=>r.id===id).state,'provisional');assert.ok(!p.groupIds.some(id=>/GUILLERMINA|SLIP ON/.test(id)));});
test('partial stock equals the same six Types and carries the compatible September close',()=>{const v=sample(),p=prepared(v);for(const m of v.n.months){const rows=m.rows.filter(r=>p.groupIds.includes(r.id));assert.equal(q(String(selectedReplenishment(v.n,v.sc,m.month).closing),9),unitSum(rows,'closing'));assert.equal(p.series[m.month-1].closing,Number(unitSum(rows,'closing'))/1e9);for(const r of rows)assert.equal(r.opening,m.month===10?v.f.s.study.reconstruction.rows.find(h=>h.month===9&&h.groupId===r.id).closing:v.n.months.find(x=>x.month===m.month-1).rows.find(x=>x.id===r.id).closing);}});
test('January-September costs use six source group costs, not the full eight-Type row',()=>{const v=sample(),p=prepared(v);for(const m of v.f.s.study.input.months){const own=m.costs.filter(x=>p.groupIds.includes(x.groupId));assert.equal(p.series[m.month-1].cost,Number(own.reduce((n,x)=>n+q(x.value,9),0n))/1e9);}const six=p.series.slice(0,9).reduce((n,x)=>n+x.cost,0),eight=observedPlanningHistory(v.f.s,v.sc).rows.slice(0,9).reduce((n,x)=>n+x.cost,0);assert.ok(Math.abs(six-eight)>0.05);});
test('projected costs exclude isolated SLIP ON December and match the financial subtotal',()=>{const v=sample(),p=prepared(v);for(const m of v.n.months)assert.equal(p.series[m.month-1].cost,Number(unitSum(m.rows.filter(r=>p.groupIds.includes(r.id)),'cost'))/1e9);assert.notEqual(p.series[11].cost,base(v).find(r=>r.id==='cost').cells[11].value);});
for(const month of [10,11,12])test('partial DF uses unchanged shared formula for month '+month,()=>{const v=sample(),p=prepared(v),c=df(present(v),month),indicator=calculatePlanningFinancialDays(p.series,2026,month);assert.equal(c.value,indicator.value);assert.ok(Math.abs(c.value-p.series[month-1].closing/(indicator.cumulativeCost/(30*month)))<1e-10);assert.equal(c.dayDecimals,2);assert.equal(c.availability,'partial');assert.equal(c.warning,'Parcial 6/8');assert.equal(c.status,'Provisional');});
test('H2 and annual use December endpoint, never sum or average days',()=>{const v=sample(),rows=present(v),row=rows.find(r=>r.id==='financial-days');for(const p of [2,'year']){assert.equal(row.periodCells[p].value,df(rows,12).value);assert.equal(row.periodCells[p].warning,'Parcial 6/8');assert.match(row.periodCells[p].provenance,/cierre del período, no promedio/);}assert.notEqual(df(rows,12).value,[10,11,12].reduce((n,m)=>n+df(rows,m).value,0)/3);});
test('partial DF is not the arithmetic mean of individual Type indicators',()=>{const v=sample(),p=prepared(v),values=p.groupIds.map(id=>df(present(v,scope(v.f,JSON.parse(id)[1])),12).value);assert.notEqual(df(present(v),12).value,values.reduce((n,x)=>n+x,0)/values.length);});
test('tooltip documents excluded Types, changed historical scope and audited-zero uncertainty',()=>{const v=sample(),c=df(present(v),10);for(const text of ['GUILLERMINA','SLIP ON','Enero–septiembre','mismo conjunto fijo','No representa el indicador total','source-zero-provisional'])assert.ok(c.provenance.includes(text),text);});
test('all historical cells, H1 and non-DF future financial and commercial values stay byte-identical',()=>{const v=sample(),before=connectReplenishmentRows(base(v),v.sc,v.n),after=present(v);for(const row of before){const next=after.find(r=>r.id===row.id);assert.deepEqual(next.cells.slice(0,9),row.cells.slice(0,9));assert.deepEqual(next.periodCells?.[1],row.periodCells?.[1]);if(row.id!=='financial-days')assert.deepEqual(next,row);}});
test('all individual Types keep exactly the previous full rows and indicators',()=>{const v=sample();for(const g of v.f.s.study.input.composition.groups){const sc={...v.sc,gender:JSON.stringify(g.gender),type:JSON.stringify(g.type)};assert.deepEqual(present(v,sc),connectReplenishmentRows(base(v,sc),sc,v.n));}});
test('other genders, 2027, general scope and Collection remain unchanged',()=>{const v=sample();for(const sc of [{...v.sc,gender:'"HOMBRE"'},{...v.sc,gender:all},{...v.sc,collection:'"INVIERNO-2026"'},{...v.sc,year:2027}]){const rows=base(v);assert.deepEqual(connectReplenishmentRows(rows,sc,v.n,v.context),connectReplenishmentRows(rows,sc,v.n));}});
test('no inputs, plans, target assessments or residuals are mutated',()=>{const v=sample(),before=JSON.stringify(v),target=intermediateInventoryTargets(v.f.s,v.c,v.n,v.sc,30,v.f.now);present(v);assert.equal(JSON.stringify(v),before);assert.deepEqual(intermediateInventoryTargets(v.f.s,v.c,v.n,v.sc,30,v.f.now),target);});
test('missing snapshot does not unlock partial DF or invent historical costs',()=>{const v=sample();v.context.snapshot=null;fail(v);});
test('mixed source versions stay blocked with an explicit reason',()=>{const v=sample();v.f.s.sources.commercialBusiness.version='foreign';fail(v);assert.match(prepared(v).reason,/versiones/);});
test('foreign commercial plan revisions stay blocked',()=>{const v=sample();v.c.revision='[]';fail(v);});
test('unknown or duplicated historical costs cannot become zero',()=>{for(const mutation of [(m,id)=>m.costs.find(r=>r.groupId===id).value=null,(m,id)=>m.costs.push({...m.costs.find(r=>r.groupId===id)})]){const v=sample(),p=prepared(v);mutation(v.f.s.study.input.months[3],p.groupIds[0]);fail(v);}});
test('missing intermediate historical month blocks subsequent partial DF',()=>{const v=sample();v.f.s.study.input.months.splice(3,1);fail(v);});
test('missing monthly coverage and foreign monthly revisions remain unknown',()=>{for(const mutate of [m=>m.coverage='incomplete',m=>m.commercialRevision='foreign',m=>m.financialRevision='foreign']){const v=sample();mutate(v.f.s.study.input.months[3]);fail(v);}});
test('audited historical zero requires its source controls, not merely numeric zero',()=>{const v=sample(),p=prepared(v),m=v.f.s.study.input.months.find(m=>m.costs.some(c=>p.groupIds.includes(c.groupId)&&c.evidence==='source-zero-provisional'));assert.ok(m);v.f.s.study.coverage.audit.periods.find(a=>a.year===2026&&a.month===m.month).state='failed';fail(v);});
test('certified historical zero requires operational period confirmation',()=>{const v=sample(),p=prepared(v),m=v.f.s.study.input.months.find(m=>m.costs.some(c=>p.groupIds.includes(c.groupId)&&c.evidence==='source-zero-provisional')),cost=m.costs.find(c=>p.groupIds.includes(c.groupId)&&c.evidence==='source-zero-provisional'),cell=v.f.s.study.coverage.cells.find(r=>r.month===m.month&&r.groupId===cost.groupId);cost.evidence='certified-zero';cell.kind='certified-zero';cell.periodLoadConfirmed=true;assert.equal(prepared(v).ready,true);cell.periodLoadConfirmed=false;fail(v);});
test('changing valid cohorts between future months cannot mix five and six Type costs/stocks',()=>{const v=sample(),p=prepared(v);v.n.months[2].rows.find(r=>r.id===p.groupIds[0]).state='incomplete';fail(v);});
test('broken stock continuity stays pending instead of publishing a fabricated subtotal',()=>{const v=sample();v.n.months[1].rows.find(r=>r.gender==='MUJER'&&r.type==='BOTIN').opening='0';fail(v);});
test('a missing projected cost cannot be treated as future zero',()=>{const v=sample();v.c.months.find(m=>m.month===11).allocations.find(r=>r.gender==='MUJER'&&r.type==='BOTIN').cost=null;fail(v);});
test('GUILLERMINA and SLIP ON retain pending trajectories and original historical stocks',()=>{const v=sample();for(const type of ['GUILLERMINA','SLIP ON']){const sc=scope(v.f,type),rows=present(v,sc);for(const m of [10,11,12])assert.equal(df(rows,m).value,null);assert.deepEqual(rows,connectReplenishmentRows(base(v,sc),sc,v.n));}});
test('a compatible zero cumulative denominator stays noncalculable, never infinite days',()=>{
 const v=sample(),ids=new Set(prepared(v).groupIds);
 for(const row of v.f.s.commercial)if(ids.has(JSON.stringify([row.gender,row.type])))row.cost=0;
 for(const input of v.f.s.study.input.months){
  const rows=v.f.s.study.reconstruction.rows.filter(r=>r.month===input.month);
  for(const row of rows.filter(r=>ids.has(r.groupId))){const old=q(row.observedCost,9);row.observedCost='0';row.adjustments=String(Number(q(row.adjustments,9)-old)/1e9);input.costs.find(r=>r.groupId===row.groupId).value='0';}
  input.adjustments=String(Number(unitSum(rows,'adjustments'))/1e9);input.parentObservedCost=String(Number(unitSum(rows,'observedCost'))/1e9);
  const ctrl=v.f.s.study.reconstruction.controls.find(r=>r.month===input.month);ctrl.adjustments=input.adjustments;ctrl.observedCost=input.parentObservedCost;ctrl.commercialMinusFinancialCost=String(Number(q(ctrl.observedCost,9)-q(input.financialCost,9))/1e9);
 }
 for(const month of v.c.months.filter(m=>m.month>9)){
  for(const a of month.allocations.filter(a=>ids.has(a.id))){a.cost='0';a.costEvidence={kind:'certified-zero',revision:v.c.revision,reference:'Synthetic future zero certificate'};}
  month.cost=String(Number(unitSum(month.allocations,'cost'))/1e9);
 }
 v.n=simulateJointReplenishment(v.f.s,v.c,v.a,{scenario:'base-september',allocationPolicy:'future-coverage',now:v.f.now});
 const p=prepared(v);assert.equal(p.ready,true,p.reason);assert.equal(calculatePlanningFinancialDays(p.series,2026,12).cumulativeCost,0);
 for(const m of [10,11,12]){const cell=df(present(v),m);assert.equal(cell.value,null);assert.match(cell.provenance,/denominador cero/);}
});
test('the fixed cohort preparation accepts frozen sources without changing existing results',()=>{const v=sample(),p=prepared(v);freeze(v.f.s);freeze(v.c);freeze(v.n);assert.deepEqual(prepared(v),p);});
if(process.env.GTC_DF_ARTIFACT){const v=sample(),p=prepared(v),rs=present(v),series=p.series.map(x=>({...x,indicator:calculatePlanningFinancialDays(p.series,2026,x.month)}));writeFileSync(process.env.GTC_DF_ARTIFACT,JSON.stringify({capture:v.f.s.checkedAt,groupIds:p.groupIds,series,rows:rs,botin:present(v,scope(v.f,'BOTIN')),plan:v.n},null,2));}
