import test,{mock} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {f,stockDerived,receiptBase,get,id,q} from './planning-hybrid-stocks.fixtures.mjs';
const {distributeBaseCommercial}=await import('./intermediate-base-planning.ts');
const {simulateJointReplenishment,createReplenishmentCache,HYBRID_REPLENISHMENT_POLICY}=await import('./intermediate-replenishment.ts');
const {replenishmentIncomeSummary,selectedReplenishment}=await import('./intermediate-replenishment-presentation.ts');
const {validateObservedPlanningSnapshot}=await import('./observed-inventory-planning.ts');
const {validateReceiptPoolProtections}=await import('./replenishment-receipt-constraints.ts');
const raw=JSON.parse(readFileSync(new URL('./hybrid-monthly-toolbox.fixture.json',import.meta.url),'utf8')).totals;
const options={scenario:'base-september',allocationPolicy:'future-coverage',now:f.now};
const commercial=s=>distributeBaseCommercial(s,raw,{recoverCoverage:true,alignOctoberActual:true});
const fixture=()=>{const snapshot=stockDerived();return {snapshot,commercial:commercial(snapshot),anchor:structuredClone(f.anchor)};};
const run=p=>simulateJointReplenishment(p.snapshot,p.commercial,p.anchor,options);
const month=(d,n)=>d.months.find(m=>m.month===n);
const row=(d,n,type='BOTIN',gender='MUJER')=>month(d,n).rows.find(r=>r.gender===gender&&r.type===type);
const scope=type=>({...f.context,collection:f.all,gender:JSON.stringify('MUJER'),type:type?JSON.stringify(type):f.all});
const sourceMonth=(p,n)=>p.anchor.months.find(m=>m.month===n);
mock.method(Date,'now',()=>f.now);

test('Hybrid original distribution now starts at effective September, not the earlier reconstructed stock',()=>{
 const p=fixture(),d=run(p);assert.equal(d.months.length,3,d.reason);assert.equal(d.lastObservedMonth,9);
 assert(JSON.parse(d.revision).includes(HYBRID_REPLENISHMENT_POLICY));
 for(const r of month(d,10).rows)assert.equal(r.opening,get(p.snapshot,9,r.id).closing);
 assert.equal(row(d,10).opening,get(p.snapshot,9,id).closing);assert.notEqual(row(d,10).opening,get(f.s,9,id).closing);
});

test('every monthly General budget is retained and assigned plus residual conserves it exactly',()=>{
 const p=fixture(),d=run(p);for(const m of d.months){const expected=sourceMonth(p,m.month).value;
 assert(Math.abs(Number(m.budget)-expected)<1e-9);assert(q(m.assigned,9)>=0n);assert(q(m.residual,9)>=0n);
 assert.equal(q(m.assigned,9)+q(m.residual,9),q(m.budget,9));assert(q(m.assigned,9)<=q(m.budget,9));
 assert.equal(m.rows.reduce((n,r)=>n+(r.receipts===null?0n:q(r.receipts,9)),0n),q(m.assigned,9));
 assert.equal(q(m.minimumAssigned,9)+q(m.additionalAssigned,9),q(m.assigned,9));}
});

test('computed BOTIN zero is an available assignment; November and December stocks recover without invented receipts',()=>{
 const d=run(fixture());for(const n of [10,11,12]){const r=row(d,n);assert.equal(r.receipts,'0');assert.equal(r.state,'provisional');assert.notEqual(r.closing,null);
 assert.equal(q(r.opening,9)-q(r.cost,9),q(r.closing,9));}
});

test('MUJER/ZAPATO receives its own minimum and coverage needs, avoiding an artificial deficit',()=>{
 const d=run(fixture());for(const n of [10,11,12]){const r=row(d,n,'ZAPATO');assert.equal(r.state,'provisional');assert(q(r.closing,9)>=0n);
 assert.equal(q(r.opening,9)+q(r.receipts,9)-q(r.cost,9),q(r.closing,9));}
 assert(q(row(d,10,'ZAPATO').receipts,9)>0n);assert(q(row(d,11,'ZAPATO').receipts,9)>0n);assert.equal(row(d,12,'ZAPATO').receipts,'0');
});

test('MUJER keeps a partial compatible cohort; missing references do not become zero-cost Types',()=>{
 const p=fixture(),d=run(p),summary=replenishmentIncomeSummary(d,scope());
 for(const m of summary.months){assert.equal(m.localViable,6);assert.equal(m.localTotal,8);assert.equal(m.localPartial,true);}
 for(const n of [10,11,12])for(const type of ['GUILLERMINA','SLIP ON']){
  const r=row(d,n,type);assert.notEqual(r.state,'provisional');assert.equal(r.receipts,null);assert.equal(r.closing,null);}
 for(const type of ['BOTIN','ZAPATO'])for(const m of replenishmentIncomeSummary(d,scope(type)).months)assert.equal(m.localViable,1);
});

test('all valid future financial identities and monthly carry-forward use the existing ledger precision',()=>{
 const d=run(fixture());for(const m of d.months)for(const r of m.rows){if(r.closing!==null){assert.equal(q(r.opening,9)+q(r.receipts,9)+q(r.adjustments,9)-q(r.cost,9),q(r.closing,9));}
 if(m.month>10)assert.equal(r.opening,month(d,m.month-1).rows.find(p=>p.id===r.id).closing);}
});

test('a missing future cost or source anchor remains pending, never a computed receipt zero',()=>{
 for(const change of [p=>{sourceMonth(p,11).value=null;},p=>{const m=month(p.commercial,11),g=m.allocations.find(g=>g.id===id);m.unassignedCost=String(Number(m.unassignedCost)+Number(g.cost));g.cost=null;}]){
  const p=fixture();change(p);const d=run(p);assert.equal(row(d,11).receipts,null);assert.equal(row(d,11).closing,null);assert.notEqual(row(d,11).state,'provisional');assert.equal(row(d,12).closing,null);}
});

test('an insufficient early budget stays infeasible and cannot borrow from later months',()=>{
 const p=fixture();for(const n of [10,11,12])Object.assign(sourceMonth(p,n),{kind:'manual',value:n===10?0:1000000,origin:'Controlled test budget'});
 const d=run(p);assert.equal(month(d,10).assigned,'0');assert(q(month(d,10).shortfall,9)>0n);
 const failed=month(d,10).rows.filter(r=>r.state==='infeasible');assert(failed.length);
 for(const r of failed)for(const n of [11,12]){const next=month(d,n).rows.find(x=>x.id===r.id);assert.equal(next.state,'blocked');assert.equal(next.closing,null);}
});

test('existing Type protections and Gender reservations remain hard constraints in the same distributor',()=>{
 const p=fixture(),constraints={mode:'shadow-manual-receipts-v1',brand:f.context.brand,className:f.context.className,year:2026,
 snapshotRevision:p.snapshot.revision,commercialRevision:p.commercial.revision,months:[{month:11,types:[{id,value:'10',operationId:'protected-type'}],genders:[{gender:'MUJER',value:'20',operationId:'reserved-gender'}]}]};
 const before=structuredClone(p),d=simulateJointReplenishment(p.snapshot,p.commercial,p.anchor,{...options,receiptConstraints:constraints});
 assert.equal(row(d,11).receipts,'10');assert.equal(month(d,11).genderReservations.find(g=>g.gender==='MUJER').target,'20');
 assert.equal(q(month(d,11).assigned,9)+q(month(d,11).residual,9),q(month(d,11).budget,9));assert.deepEqual(p,before);
 assert.doesNotThrow(()=>validateReceiptPoolProtections(11,q(month(d,11).budget,9),constraints.months[0],[{month:11,scope:{kind:'type',gender:'MUJER',type:'BOTIN'},target:'10'}]));
 const changed=structuredClone(constraints);changed.months[0].types[0].value='11';assert.throws(()=>validateReceiptPoolProtections(11,q(month(d,11).budget,9),changed.months[0],[{month:11,scope:{kind:'type',gender:'MUJER',type:'BOTIN'},target:'10'}]),/protegido|protegida/);
 changed.months[0].genders[0].value=String(Math.ceil(Number(sourceMonth(p,11).value))+1);
 assert.throws(()=>simulateJointReplenishment(p.snapshot,p.commercial,p.anchor,{...options,receiptConstraints:changed}),/presupuesto/);assert.deepEqual(p,before);
});

test('historical snapshots, commercial values and source proofs are untouched by future allocation',()=>{
 const p=fixture(),before=structuredClone(p);run(p);assert.deepEqual(p,before);validateObservedPlanningSnapshot(p.snapshot,f.context,f.now);
});

test('cache shares the joint scenario across navigation and invalidates changed monthly budgets',()=>{
 const p=fixture(),cache=createReplenishmentCache(),d=cache.read(p.snapshot,p.commercial,p.anchor,options);assert.equal(cache.read(p.snapshot,p.commercial,p.anchor,options),d);
 sourceMonth(p,11).value+=1;const next=cache.read(p.snapshot,p.commercial,p.anchor,options);assert.notEqual(next,d);assert.notEqual(month(next,11).budget,month(d,11).budget);
 const expired={...p.snapshot,expiresAt:new Date(f.now-1).toISOString()};assert.equal(cache.read(expired,p.commercial,p.anchor,options).months.length,0);
});

test('Current and receipt-only legacy Hybrid keep their existing allocation policy and revision format',()=>{
 const c=distributeBaseCommercial(f.s,raw,{recoverCoverage:true,alignOctoberActual:true}),d=simulateJointReplenishment(f.s,c,f.anchor,options);
 assert(!JSON.parse(d.revision).includes(HYBRID_REPLENISHMENT_POLICY));assert.equal(row(d,11).receipts,null);
 const s=receiptBase(),legacy=simulateJointReplenishment(s,commercial(s),f.anchor,options);assert(!JSON.parse(legacy.revision).includes(HYBRID_REPLENISHMENT_POLICY));assert.equal(row(legacy,11).receipts,null);
});
