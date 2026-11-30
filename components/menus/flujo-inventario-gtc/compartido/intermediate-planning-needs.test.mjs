import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { capturedIntermediateContext, legacyIntermediateRows } from './intermediate-planning-adapter.fixtures.mjs';
const {createIntermediatePlanningAdapter}=await import('./intermediate-planning-adapter.ts');
const {intermediateInventoryTargets}=await import('./intermediate-inventory-target.ts');
const {prepareTypeAnalysis}=await import('./intermediate-type-analysis-model.ts');
const {simulateJointReplenishment}=await import('./intermediate-replenishment.ts');
const scope=f=>({...f.context,collection:f.all,gender:JSON.stringify('MUJER'),type:f.all});
const month=n=>({kind:'month',year:2026,month:n}),annual={kind:'period',year:2026,period:'year'};
const near=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-6,actual+' != '+expected);

test('original Collection/GT contracts retain exact target, signed OTB and all existing allocations',async()=>{
 const f=await capturedIntermediateContext(),a=createIntermediatePlanningAdapter(f.input);
 assert.equal(f.e.commercialReference.rows.filter(r=>r.year===2024&&r.month===4).length,90);
 assert.equal(f.e.commercialReference.rows.filter(r=>r.year===2025&&r.month===4).length,76);
 const types=a.types(JSON.stringify('MUJER'));assert.equal(types.length,8);
 for(const t of types){const targets=intermediateInventoryTargets(f.s,f.c,f.d,t.scope,30,f.now);
  for(const m of[9,10,11,12]){const n=t.inventoryNeeds(month(m)),r=targets.rows.find(r=>r.close.month===m);
   for(const[key,source]of[['stockTarget','inventory'],['signedGap','otb'],['additionalPending','additional'],['excess','excess']]){
    assert.equal(n[key].value,r.target[source]?.value??null);assert.deepEqual(n[key].exact,r.target[source]??null);
   }
   if(m>9){const original=f.d.months.find(r=>r.month===m).rows.find(r=>r.id===JSON.stringify(['MUJER',JSON.parse(t.scope.type)]));
    for(const key of['minimumNeed','minimumAssigned','additionalAssigned','shortfall'])assert.equal(n[key].exact,original[key]);}
   assert.equal(n.targetDays,30);assert.equal(n.revision,f.d.revision);
  }
 }
});
test('November regression preserves positive, negative and exact zero gaps without display rounding',async()=>{
 const f=await capturedIntermediateContext(),a=createIntermediatePlanningAdapter(f.input);
 const expected={BOTIN:[33.563271178,-506.759980796],ZAPATILLA:[239.761887636,-224.969465605],
 'ZAPATILLA C/CANA':[16.994484803,-123.311046903],ZAPATO:[.617524238,-12.618752637],BOTA:[.392738605,0],SANDALIA:[2.352819106,0]};
 for(const t of a.types(JSON.stringify('MUJER'))){const n=t.inventoryNeeds(month(11)),e=expected[JSON.parse(t.scope.type)];
  if(e){near(n.stockTarget.value,e[0]);near(n.signedGap.value,e[1]);assert.equal(n.additionalPending.value,0);assert.equal(n.shortfall.value,0)}
  else{assert.equal(n.stockTarget.state,'pending');assert.equal(n.minimumNeed.value,null);}}
 const b=a.types(JSON.stringify('MUJER')).find(t=>JSON.parse(t.scope.type)==='BOTA');
 near(b.inventoryNeeds(month(9)).signedGap.value,.986082984);
 near(b.inventoryNeeds(month(10)).minimumAssigned.value,.986082984);near(b.inventoryNeeds(month(10)).additionalAssigned.value,.88340501);
 assert.equal(b.inventoryNeeds(month(10)).additionalPending.value,0);
});
test('historical prospective concepts are not applicable; earlier objectives are pending, never fabricated',async()=>{
 const f=await capturedIntermediateContext(),a=createIntermediatePlanningAdapter(f.input),b=a.types(JSON.stringify('MUJER')).find(t=>JSON.parse(t.scope.type)==='BOTIN');
 for(const m of[1,6,9]){const n=b.inventoryNeeds(month(m));for(const key of['minimumNeed','minimumAssigned','additionalAssigned','shortfall']){assert.equal(n[key].state,'not-applicable');assert.equal(n[key].value,null)}}
 assert.equal(b.inventoryNeeds(month(1)).stockTarget.state,'pending');assert.equal(b.inventoryNeeds(month(9)).stockTarget.state,'available');
});
test('December and annual closing never use auxiliary 2027 costs or convert unavailable target to zero',async()=>{
 const f=await capturedIntermediateContext(),a=createIntermediatePlanningAdapter(f.input);
 assert.equal(f.h.frames.length,12);
 for(const t of a.types(JSON.stringify('MUJER'))){const n=t.inventoryNeeds(month(12)),year=t.inventoryNeeds(annual);
  for(const key of['stockTarget','signedGap','additionalPending','excess']){assert.equal(n[key].value,null);assert.deepEqual(year[key],n[key])}
  assert.equal(year.close.month,12);
  if(!['GUILLERMINA','SLIP ON'].includes(JSON.parse(t.scope.type))){assert.equal(n.targetState,'insufficient-horizon');assert.equal(n.shortfall.value,0);assert.equal(n.additionalAssigned.value,0)}
 }
 const gender=a.read(scope(f)).inventoryNeeds(month(12));assert.equal(gender.minimumNeed.value,null);assert.equal(gender.shortfall.value,null);
});
test('descriptive signals retain incomplete Types and do not net a Type need against another Type excess',async()=>{
 const f=await capturedIntermediateContext(),a=createIntermediatePlanningAdapter(f.input),run=p=>prepareTypeAnalysis({scope:scope(f),catalog:f.catalog,adapter:a,period:p});
 const september=run(9),b=september.rows.find(r=>r.name==='BOTA');assert.ok(b.signals.some(s=>s.id==='below-target'));
 assert.ok(a.read(scope(f)).inventoryNeeds(month(9)).signedGap.value<0);
 const nov=run(11);assert.ok(nov.rows.find(r=>r.name==='BOTIN').signals.some(s=>s.id==='above-target'));
 assert.ok(!nov.rows.find(r=>r.name==='BOTA').signals.some(s=>s.id==='below-target'||s.id==='above-target'));
 const dec=run(12);assert.equal(dec.rows.filter(r=>r.signals.some(s=>s.id==='target-horizon')).length,6);
 assert.ok(dec.rows.find(r=>r.name==='GUILLERMINA').signals.some(s=>s.id==='financial-incomplete'));
 assert.ok(!dec.rows.some(r=>r.signals.some(s=>/sobrestock|falta mercadería/i.test(s.label))));
});
test('a calculated shortfall is distinct from pending continuity and from a missing target',async()=>{
 const f=await capturedIntermediateContext(),anchor=structuredClone(f.anchor);anchor.months=anchor.months.map(m=>m.month===10?{...m,kind:'manual',value:0,origin:'Test: explicit zero budget'}:m);
 const d=simulateJointReplenishment(f.s,f.c,anchor,{scenario:'base-september',allocationPolicy:'future-coverage',now:f.now});
 const a=createIntermediatePlanningAdapter({...f.input,replenishment:d});
 const data=prepareTypeAnalysis({scope:scope(f),catalog:f.catalog,adapter:a,period:10}),b=data.rows.find(r=>r.name==='BOTA');
 assert.equal(data.state,'ready');near(b.needs.shortfall.value,.986082984);assert.ok(b.signals.some(s=>s.id==='calculated-shortfall'));
 const next=a.types(JSON.stringify('MUJER')).find(t=>JSON.parse(t.scope.type)==='BOTA').inventoryNeeds(month(11));assert.equal(next.shortfall.value,null);
});
test('original sheets and source objects remain identical; cached needs never read or redistribute',async()=>{
 const f=await capturedIntermediateContext(),before=JSON.stringify({s:f.s,c:f.c,d:f.d,h:f.h}),a=createIntermediatePlanningAdapter(f.input),fetch=globalThis.fetch;
 globalThis.fetch=()=>{throw Error('Additional HTTP forbidden')};
 try{for(const t of[a.read(scope(f)),...a.types(JSON.stringify('MUJER'))]){
  assert.equal(JSON.stringify(t.rows),JSON.stringify(await legacyIntermediateRows(f,t.scope)));
  for(const p of[month(1),month(9),month(10),month(11),month(12),annual])assert.equal(t.inventoryNeeds(p),t.inventoryNeeds(p));
  assert.equal(JSON.stringify(t.rows),JSON.stringify(await legacyIntermediateRows(f,t.scope)));
 }assert.equal(JSON.stringify({s:f.s,c:f.c,d:f.d,h:f.h}),before)}finally{globalThis.fetch=fetch}
 for(const file of['intermediate-planning-needs.ts','intermediate-planning-adapter.ts','intermediate-type-analysis-model.ts']){
  const text=readFileSync(new URL(file,import.meta.url),'utf8');assert.ok(!/simulateJointReplenishment|distributeIntermediateReceipts|fetch\(/.test(text));}
});
test('incompatible and expired revisions still block needs; changes of context never reuse the former scope',async()=>{
 const f=await capturedIntermediateContext(),a=createIntermediatePlanningAdapter(f.input),b=a.types(JSON.stringify('MUJER'))[0];
 assert.throws(()=>b.inventoryNeeds({...month(11),year:2027}),/incompatible/);
 assert.throws(()=>a.read({...scope(f),brand:'OTRA'}),/contexto/);
 const expired=createIntermediatePlanningAdapter({...f.input,now:()=>Date.parse(f.s.expiresAt)+1});assert.throws(()=>expired.types(JSON.stringify('MUJER')),/venció/);
 f.d.revision='changed';assert.throws(()=>b.inventoryNeeds(month(11)));
});
