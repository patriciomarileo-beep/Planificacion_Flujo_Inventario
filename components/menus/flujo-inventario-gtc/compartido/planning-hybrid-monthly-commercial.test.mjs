import test, {mock} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {f,prior,capture,stockDerived,get,id,q} from './planning-hybrid-stocks.fixtures.mjs';
const {distributeBaseCommercial,createBaseCommercialCache}=await import('./intermediate-base-planning.ts');
const {compatibleEstimatedAggregateActual}=await import('./intermediate-commercial-distribution.ts');
const {selectV2CommercialMonths}=await import('../../../../lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales-v2.ts');
const {simulateJointReplenishment}=await import('./intermediate-replenishment.ts');
const {jointProjectedReceipts}=await import('./intermediate-receipt-presentation.ts');
const {createIntermediatePlanningAdapter}=await import('./intermediate-planning-adapter.ts');
const {distributeIntermediateBusinesses}=await import('./intermediate-business-distribution.ts');
const {createPlanningScenario}=await import('./planning-scenario-source.ts');
const {hybridReceiptBase}=await import('./planning-hybrid-receipts.ts');
const {planningRuntimeOriginalSignature}=await import('./planning-scenario-runtime-identity.ts');
const fixture=JSON.parse(readFileSync(new URL('./hybrid-monthly-toolbox.fixture.json',import.meta.url),'utf8'));
mock.method(Date,'now',()=>f.now);
const options={recoverCoverage:true,alignOctoberActual:true};
const run=(totals=fixture.totals)=>{const snapshot=stockDerived(),commercial=distributeBaseCommercial(snapshot,totals,options);
 return {snapshot,commercial,distribution:simulateJointReplenishment(snapshot,commercial,f.anchor,{scenario:'base-september',allocationPolicy:'future-coverage',now:f.now})};};
const month=(c,n=11)=>c.months.find(m=>m.month===n);
const selected=t=>selectV2CommercialMonths(t,f.context);
const real=(t,n)=>t.scenarios.find(s=>s.scenario==='2026E').months.find(m=>m.month===n);
const forecast=(t,n)=>t.scenarios.find(s=>s.scenario==='2026FR').months.find(m=>m.month===n);
const adapter=p=>createIntermediatePlanningAdapter({...f.input,finance:{snapshot:p.snapshot,active:true,loading:false,error:null},
 commercial:{distribution:p.commercial,loading:false,error:null},projectedReceipts:jointProjectedReceipts(p.snapshot,f.anchor),replenishment:p.distribution,coverageHorizon:null});

test('genuine cached November REAL pair follows General, never TY total or total scenario cost',()=>{
 const {commercial:c}=run(),m=month(c),parent=selected(fixture.totals).find(m=>m.month===11),raw=real(fixture.totals,11);
 assert.equal(m.origin,'REAL');assert.equal(m.scenario,parent.scenario);assert.equal(m.originalSales,parent.sales);assert.equal(m.originalCost,parent.cost);
 assert.equal(m.originalSales,raw.sales);assert.equal(m.originalCost,-raw.realCost);assert.notEqual(m.originalSales,raw.totalSales);assert.notEqual(m.originalCost,-raw.cost);
 assert.equal(compatibleEstimatedAggregateActual(c,m),true);assert.equal(m.mode,'estimated');assert.match(m.provenance,/GT ESTIMADO/);
 for(const field of ['sales','cost'])assert.equal(m.allocations.reduce((n,g)=>n+(g[field]===null?0n:q(g[field],9)),q(m[field==='sales'?'unassignedSales':'unassignedCost'],9)),q(m[field],9));
});

test('MUJER and BOTIN show their own November sales/cost and existing margins before any edit',()=>{
 const p=run(),a=adapter(p),m=month(p.commercial);
 for(const type of [null,'BOTIN']){
  const scope={...f.context,collection:f.all,gender:JSON.stringify('MUJER'),type:type?JSON.stringify(type):f.all},rows=a.read(scope).rows;
  const groups=m.allocations.filter(g=>g.gender==='MUJER'&&(!type||g.type===type));
  for(const field of ['sales','cost']){const value=rows.find(r=>r.id===field).cells[10].value;
   assert.equal(value,Number(groups.reduce((n,g)=>n+(g[field]===null?0n:q(g[field],9)),0n))/1e9);assert(value>0);}
  assert(Number.isFinite(rows.find(r=>r.id==='margin').cells[10].value));
 }
});

test('dynamic REAL availability works in every future month, without month-specific fallbacks',()=>{
 for(const n of [10,11,12]){const t=structuredClone(fixture.totals),e=t.scenarios.find(s=>s.scenario==='2026E'),template=real(t,11);
  e.months=e.months.filter(m=>m.month!==n);e.months.push({...structuredClone(template),month:n});
  const {commercial:c}=run(t),m=month(c,n);assert.equal(m.origin,'REAL');assert.equal(m.originalCost,-template.realCost);assert(compatibleEstimatedAggregateActual(c,m));}
});

test('a missing REAL cost cannot be combined with its sale; only the complete valid parent pair can be selected',()=>{
 const t=structuredClone(fixture.totals);real(t,11).realCost=null;
 let p=run(t);assert.equal(month(p.commercial).sales,null);assert.equal(month(p.commercial).cost,null);
 const fr=forecast(t,11),template=structuredClone(forecast(t,12));Object.assign(fr,template,{month:11});
 p=run(t);assert.equal(month(p.commercial).origin,'FORECAST');assert.equal(month(p.commercial).originalSales,fr.sales);assert.equal(month(p.commercial).originalCost,-fr.cost);
});

test('wrong execution, revision, scenario controls, duplicate months and incompatible costs retain validation',()=>{
 for(const change of [t=>t.scenarios.find(s=>s.scenario==='2026FR').executionDate='2026-12-09',t=>t.cacheVersion='invalid',
  t=>real(t,11).sales=null,t=>real(t,11).realRecords=0,t=>t.scenarios.find(s=>s.scenario==='2026E').months.push(structuredClone(real(t,11))),
  t=>real(t,11).realCost=123]){const t=structuredClone(fixture.totals);change(t);const c=run(t).commercial;assert.equal(month(c).sales,null);assert.equal(month(c).cost,null);}
});

test('proof cannot transfer REAL permission to another source, model, context, snapshot or amount',()=>{
 const c=run().commercial;for(const change of [c=>c.brand='KEDS',c=>c.projection.hybridActuals.model='current',c=>c.projection.hybridActuals.snapshotRevision=f.s.revision,
  c=>c.projection.hybridActuals.months.find(a=>a.month===11).table='another.table',c=>c.projection.hybridActuals.months.find(a=>a.month===11).revision='other',
  c=>c.projection.hybridActuals.months.push(structuredClone(c.projection.hybridActuals.months.find(a=>a.month===11))),
  c=>month(c).cost='0',c=>month(c).mode='observed']){const value=structuredClone(c);change(value);assert.equal(compatibleEstimatedAggregateActual(value,month(value)),false);}
});

test('business detail reuses the same REAL source revision and the existing proportional estimator',()=>{
 const p=run(),input={context:f.context,totals:fixture.totals,detail:fixture.detail,commercial:p.commercial,
  revisions:{toolbox:fixture.totals.cacheVersion,commercial:p.commercial.revision,snapshot:p.snapshot.revision}};
 const d=distributeIntermediateBusinesses(input),m=month(d);assert.notEqual(m.state,'pending',m.reason);
 for(const g of month(p.commercial).allocations.filter(g=>g.gender==='MUJER'&&g.type==='BOTIN')){
  const parts=m.rows.filter(r=>r.gender===g.gender&&r.type===g.type);assert(parts.length);for(const field of ['sales','cost'])assert(Math.abs(parts.reduce((n,r)=>n+r[field],0)-Number(g[field]))<1e-7);}
 const wrong=structuredClone(input);wrong.detail.cacheVersion='another';assert.equal(distributeIntermediateBusinesses(wrong).state,'incompatible');
});

test('Current keeps its original monthly policy and TBX never participates in this selector',()=>{
 const original=structuredClone(f.s),totals=structuredClone(fixture.totals),c=distributeBaseCommercial(original,totals,options);
 assert.equal(c.projection.hybridActuals,undefined);assert.equal(c.projection.receiptCommercialReference,undefined);assert.equal(month(c).sales,null);assert.equal(month(c).cost,null);
 assert.deepEqual(original,f.s);assert.deepEqual(totals,fixture.totals);
 const wrong=stockDerived();wrong.hybridReceipts.source.identity.model='tbx';assert.equal(distributeBaseCommercial(wrong,totals,options).projection.hybridActuals,undefined);
});

test('all historical balances, direct receipts, stock proofs and commercial source records remain immutable',()=>{
 const snapshot=stockDerived(),before=structuredClone(snapshot);distributeBaseCommercial(snapshot,fixture.totals,options);assert.deepEqual(snapshot,before);
 const p=run();assert.deepEqual(p.snapshot.study.reconstruction,before.study.reconstruction);assert.deepEqual(p.snapshot.hybridReceipts,before.hybridReceipts);assert.deepEqual(p.snapshot.hybridStocks,before.hybridStocks);
 for(let m=1;m<=9;m++)assert.deepEqual(get(p.snapshot,m,id),get(before,m,id));
});

test('Hybrid future grants use effective stocks while General budgets retain their original amounts',()=>{
 const p=run(),original=hybridReceiptBase(p.snapshot),reference=distributeBaseCommercial(original,fixture.totals,options),
 old=simulateJointReplenishment(original,reference,f.anchor,{scenario:'base-september',allocationPolicy:'future-coverage',now:f.now});
 assert.equal(p.distribution.months.length,3,p.distribution.reason);
 for(const m of p.distribution.months){const ref=month(old,m.month);assert.equal(m.budget,ref.budget);assert.equal(q(m.assigned,9)+q(m.residual,9),q(m.budget,9));
  for(const r of m.rows){if(r.closing!==null){assert.equal(q(r.opening,9)+q(r.receipts,9)-q(r.cost,9),q(r.closing,9));
   assert.equal(r.opening,m.month===10?get(p.snapshot,9,r.id).closing:month(p.distribution,m.month-1).rows.find(g=>g.id===r.id).closing);}}}
 const botin=month(p.distribution).rows.find(r=>r.id===id);assert.notEqual(botin.cost,null);assert.equal(botin.receipts,'0');assert.notEqual(botin.closing,null);assert.equal(botin.state,'provisional');
 assert.notEqual(month(p.distribution,12).rows.find(r=>r.id===id).closing,null);
});

test('commercial cache reuses navigation but invalidates a changed source even under an incorrectly unchanged revision',()=>{
 const s=stockDerived(),cache=createBaseCommercialCache(options),t=structuredClone(fixture.totals),before=cache.read(s,t,f.now);
 assert.equal(cache.read(s,t,f.now),before);real(t,11).sales+=1;const next=cache.read(s,t,f.now);assert.notEqual(next,before);assert.notEqual(month(next).sales,month(before).sales);
 assert.equal(cache.read(f.s,t,f.now).projection.hybridActuals,undefined);
 assert.throws(()=>cache.read({...s,expiresAt:new Date(f.now-1).toISOString()},t,f.now),/vencido/);
 const renewed={...s,checkedAt:new Date(f.now+1000).toISOString(),expiresAt:new Date(f.now+301000).toISOString()};
 assert.equal(planningRuntimeOriginalSignature({snapshot:s,catalog:f.catalog}),planningRuntimeOriginalSignature({snapshot:renewed,catalog:f.catalog}));
});

test('existing scenario contract accepts source-bound Hybrid originals and rejects obsolete source revision',async()=>{
 const p=run(),a=adapter(p),revisions={snapshot:p.snapshot.revision,toolbox:fixture.totals.cacheVersion,commercial:p.commercial.revision};
 const input={...prior,revisions,expectedRevisions:revisions,commercial:p.commercial,totals:fixture.totals,businesses:fixture.detail,readScope:s=>a.read(s)};
 const result=await createPlanningScenario(input);assert.equal(result.ok,true,result.reason);
 const wrong=await createPlanningScenario({...input,expectedRevisions:{...revisions,toolbox:'other'}});assert.equal(wrong.ok,false);
});
