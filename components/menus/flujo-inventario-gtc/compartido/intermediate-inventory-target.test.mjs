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

const {intermediateInventoryTargets:targets}=await import('./intermediate-inventory-target.ts');
const evaluateScope=(f,type,days=30)=>{const {c,d}=improved(f);return targets(f.s,c,d,scope(f,type),days,f.now);};
function deepFreeze(x){if(x&&typeof x==='object'){Object.freeze(x);Object.values(x).forEach(deepFreeze);}return x;}
test('BOTIN uses existing closes and subsequent projected costs, not averages of financial days',()=>{
 const f=fixture(),r=evaluateScope(f,'BOTIN');assert.equal(r.state,'provisional');assert.equal(r.eligible,1);assert.equal(r.rows.length,4);
 assert.deepEqual(r.rows.map(x=>x.stock),['619.533549383','548.813684572','524.973075429','491.409804251']);
 assert.deepEqual(r.rows.slice(0,3).map(x=>x.coverage.days),[90,60,30]);assert.ok(r.rows.slice(0,3).every(x=>x.coverage.state==='at-least'));
 assert.deepEqual(r.rows.slice(0,3).map(x=>x.target.inventory.value),[70.719864811,23.840609143,33.563271178]);assert.ok(r.rows.slice(0,3).every(x=>x.target.otb.value<0&&x.target.additional.value===0));
 assert.equal(r.rows[3].target.state,'insufficient-horizon');
});
test('BOTA stays at zero stock and shows additional position need without receiving it',()=>{
 const f=fixture(),r=evaluateScope(f,'BOTA');assert.ok(r.rows.every(x=>x.stock==='0'));assert.deepEqual(r.rows.slice(0,3).map(x=>x.target.additional.value),[1.259455444,0.88340501,0.392738605]);assert.ok(r.rows.slice(0,3).every(x=>x.coverage.days===0));
});
test('MUJER is the same six of eight Types for every stock and future cost, including September',()=>{
 const f=fixture(),{c,d}=improved(f),r=targets(f.s,c,d,scope(f),30,f.now);assert.equal(r.partial,true);assert.equal(r.total,8);assert.equal(r.eligible,6);assert.match(r.reason,/SUBTOTAL PARCIAL 6\/8/);
 assert.deepEqual(r.rows.map(x=>x.stock),['1560.714036434','1215.48838395','1084.092035405','793.15486755']);assert.equal(r.rows[0].target.inventory.value,346.485107928);assert.equal(r.rows[1].target.inventory.value,134.599216489);assert.equal(r.rows[2].target.inventory.value,293.682725566);
 assert.ok(r.excluded.some(x=>x.includes('GUILLERMINA')));assert.ok(r.excluded.some(x=>x.includes('SLIP ON')));
 const types=f.s.study.input.composition.groups.filter(g=>g.gender==='MUJER'&&!['GUILLERMINA','SLIP ON'].includes(g.type));
 for(const row of r.rows){const stock=types.reduce((n,g)=>n+q(evaluateScope(f,g.type).rows.find(x=>x.close.month===row.close.month).stock,9),0n);assert.equal(stock,q(row.stock,9));}
});
test('aggregate coverage is calculated from aggregated stock and costs, never mean Type days',()=>{
 const f=fixture(),r=evaluateScope(f),b=evaluateScope(f,'BOTA');assert.equal(r.rows[1].coverage.days,60);assert.equal(b.rows[1].coverage.days,0);assert.equal(r.rows[1].coverage.state,'at-least');
});
test('all six incomplete groups retain reasons and no target, even isolated December SLIP ON cost',()=>{
 const f=fixture(),{c,d}=improved(f);for(const [g,t] of originalMissing.filter(x=>x[1]!=='ZAPATO')){const sc={...scope(f),gender:JSON.stringify(g),type:JSON.stringify(t)},r=targets(f.s,c,d,sc,30,f.now);assert.equal(r.eligible,0);assert.equal(r.state,'pending');assert.ok(r.rows.every(x=>x.target.inventory===null&&x.coverage.days===null));assert.match(r.reason,/2026/);}
});
test('UNISEX/ZAPATO retains low confidence and conditional-commercial uncertainty',()=>{
 const f=fixture(),{c,d}=improved(f),r=targets(f.s,c,d,{...scope(f),gender:JSON.stringify('UNISEX'),type:JSON.stringify('ZAPATO')},30,f.now);assert.equal(r.eligible,1);assert.equal(r.rows[1].coverage.days,0);assert.match(r.provenance.join(' '),/Sin curva anual propia/);assert.equal(r.rows[1].target.additional.value,1.152122728);
});
test('30-60-90 sensitivities require their full future horizon without extension to 2027',()=>{
 const f=fixture();for(const days of [30,60,90]){const r=evaluateScope(f,'BOTIN',days);for(const row of r.rows){const available=(12-row.close.month)*30;assert.equal(row.target.state,available>=days?'available':'insufficient-horizon');}}
 assert.equal(evaluateScope(f,'BOTIN',90).rows[0].target.inventory.value,128.123745132);assert.equal(evaluateScope(f,'BOTIN',60).rows[1].target.inventory.value,57.403880321);
});
test('the read-only evaluator preserves all financial outputs, source data and existing DF byte for byte',()=>{
 const f=fixture(),{c,d}=improved(f),before=JSON.stringify({s:f.s,c,d,a:f.a}),sc=scope(f),rows=()=>connectReplenishmentRows(intermediatePlanningRows(sc,observedPlanningHistory(f.s,sc),'ready',null,{snapshot:f.s,active:true,loading:false,error:null},{distribution:c,loading:false,error:null}),sc,d),previous=JSON.stringify(rows());
 targets(deepFreeze(f.s),deepFreeze(c),deepFreeze(d),sc,30,f.now);assert.equal(JSON.stringify({s:f.s,c,d,a:f.a}),before);assert.equal(JSON.stringify(rows()),previous);
 assert.equal(group(d,'BOTIN',12).closing,'491.409804251');assert.equal(group(d,'BOTA',12).closing,'0');assert.equal(d.months.reduce((n,m)=>n+q(m.minimumNeed,9),0n),q('13.718194222',9));assert.equal(d.months.reduce((n,m)=>n+q(m.residual,9),0n),q('1621.658830408',9));
});
for(const [name,change] of [['foreign commercial revision',(f,c,d)=>c.revision='[]'],['foreign replenishment revision',(f,c,d)=>d.revision='[]'],['wrong context',(f,c,d)=>c.brand='OTHER'],['wrong cut',(f,c,d)=>d.lastObservedMonth=10],['REAL October',(f,c,d)=>c.months.find(m=>m.month===10).origin='REAL'],['legacy allocation scenario',(f,c,d)=>d.scenario='O2'],['duplicate group',(f,c,d)=>d.months[0].rows.push({...d.months[0].rows[0]})],['expired snapshot',(f,c,d)=>f.now=Date.parse(f.s.expiresAt)+1]])test(name+' blocks presentation instead of reusing incompatible inputs',()=>{
 const f=fixture(),{c,d}=improved(f);change(f,c,d);const r=targets(f.s,c,d,scope(f),30,f.now);assert.equal(r.state,'pending');assert.equal(r.rows.length,0);assert.ok(r.reason);
});
test('partial or infeasible financial trajectories cannot enter the fixed cohort',()=>{const f=fixture(),{c,d}=improved(f);group(d,'BOTA',11).closing='-1';const r=targets(f.s,c,d,scope(f,'BOTA'),30,f.now);assert.equal(r.state,'pending');assert.equal(r.eligible,0);assert.ok(r.rows.every(x=>x.target.inventory===null));});
test('missing intermediate future month never becomes a zero',()=>{const f=fixture(),{c,d}=improved(f);c.months.find(m=>m.month===11).allocations.find(a=>a.type==='BOTIN'&&a.gender==='MUJER').cost=null;const r=targets(f.s,c,d,scope(f,'BOTIN'),30,f.now);assert.equal(r.eligible,0);assert.match(r.reason,/11\/2026/);});
test('new October actual records do not change the prospective position evaluation',()=>{const f=fixture(),before=evaluateScope(f,'BOTIN');f.s.commercial.push({...f.s.commercial[0],month:10,sales:9e8,cost:8e8});f.t.scenarios.find(s=>s.scenario==='2026E').months[9].sales=9e9;assert.deepEqual(evaluateScope(f,'BOTIN'),before);});
test('no panel or calculation leaks into V1, general, Collection or 2027',()=>{const f=fixture(),{c,d}=improved(f);for(const sc of [{...scope(f),year:2027},{...scope(f),collection:JSON.stringify('INVIERNO-2026')},{...scope(f),gender:all}])assert.equal(targets(f.s,c,d,sc,30,f.now),null);});
