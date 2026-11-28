import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync,readdirSync } from 'node:fs';
const {distributeConstrainedOutflow:allocate,simulateConstrainedOutflowSequence:sequence}=await import('./constrained-outflow-model.ts');
const context={poolKey:'compatible-siblings',scenarioKey:'experimental-fixture',sourceRevision:'fixture-v1',unit:'fixture-money'};
const group=(id,opening,weight,extra={})=>({id,poolKey:context.poolKey,opening,receipts:0,adjustments:0,weight,eligible:true,...extra});
const frame=(groups=[group('INVIERNO',500,.7),group('VERANO',1500,.3)],extra={})=>({context:{...context},period:{year:2026,month:1},amountDecimals:6,totalOutflow:1000,detailEvidence:'projected',groups,...extra});
const byId=(result,id)=>result.groups.find(g=>g.id===id);
const units=(value,decimals)=>{const [a,b='']=value.split('.');return BigInt(a+b.padEnd(decimals,'0'));};
function audit(result){
 assert.ok(['feasible','infeasible'].includes(result.status));
 const d=result.amountDecimals,requested=units(result.requestedOutflow,d),assigned=units(result.assignedOutflow,d),remaining=units(result.unassignedOutflow,d);
 assert.equal(result.groups.reduce((n,g)=>n+units(g.proposedOutflow,d),0n),requested);
 assert.equal(result.groups.reduce((n,g)=>n+units(g.assignedOutflow,d),0n),assigned);assert.equal(assigned+remaining,requested);
 for(const g of result.groups){
  assert.equal(units(g.opening,d)+units(g.receipts,d)+units(g.adjustments,d)-units(g.assignedOutflow,d),units(g.closing,d));
  if(result.status==='feasible')assert.ok(units(g.closing,d)>=0n);
  if(g.effectiveWeight)assert.ok(Number.isFinite(g.effectiveWeight.approximate)&&g.effectiveWeight.approximate>=0&&g.effectiveWeight.approximate<=1);
 }
}
test('required 500/1500 example redistributes 700/300 to 500/500 and keeps 50%/50%',()=>{
 const result=allocate(frame());assert.equal(result.status,'feasible');audit(result);
 const winter=byId(result,'INVIERNO'),summer=byId(result,'VERANO');
 assert.deepEqual([winter.proposedOutflow,summer.proposedOutflow],['700','300']);
 assert.deepEqual([winter.assignedOutflow,summer.assignedOutflow],['500','500']);
 assert.deepEqual([winter.closing,summer.closing],['0','1000']);
 assert.deepEqual([winter.effectiveWeight.approximate,summer.effectiveWeight.approximate],[.5,.5]);
 assert.equal(result.redistributedOutflow,'200');assert.equal(winter.redistributedOutflow,'-200');assert.equal(summer.redistributedOutflow,'200');
});
test('adequate group capacities preserve original proportions without redistribution',()=>{
 const result=allocate(frame([group('A',1000,.7),group('B',1000,.3)],{totalOutflow:100}));
 assert.equal(result.status,'feasible');audit(result);assert.equal(result.redistributedOutflow,'0');
 assert.deepEqual(result.groups.map(g=>g.assignedOutflow),['70','30']);
});
test('a group exactly reaches zero without clipping the stock after allocation',()=>{
 const r=allocate(frame([group('A',70,.7),group('B',30,.3)],{totalOutflow:100}));
 audit(r);assert.ok(r.groups.every(g=>g.closing==='0'));assert.equal(r.unassignedOutflow,'0');
});
test('progressive saturation redistributes to several remaining groups using original relative weights',()=>{
 const r=allocate(frame([group('A',50,.6),group('B',100,.3),group('C',500,.1)],{totalOutflow:200}));
 audit(r);assert.equal(r.status,'feasible');assert.equal(r.iterations,3);
 assert.deepEqual(r.groups.map(g=>g.assignedOutflow),['50','100','50']);assert.equal(r.redistributedOutflow,'70');
});
test('insufficient total stock returns the explicit unassigned amount without reducing the original target',()=>{
 const r=allocate(frame(undefined,{totalOutflow:3000}));audit(r);
 assert.equal(r.status,'infeasible');assert.equal(r.requestedOutflow,'3000');assert.equal(r.assignedOutflow,'2000');assert.equal(r.unassignedOutflow,'1000');
 assert.equal(byId(r,'INVIERNO').effectiveWeight.denominator,'3000');assert.equal(byId(r,'VERANO').assignedMix.denominator,'2000');
});
test('a zero-stock group gets no outflow, and another weighted eligible sibling can receive it',()=>{
 const r=allocate(frame([group('A',0,.7),group('B',1000,.3)],{totalOutflow:100}));audit(r);
 assert.equal(byId(r,'A').assignedOutflow,'0');assert.equal(byId(r,'B').assignedOutflow,'100');
 assert.ok(byId(r,'A').restrictions.includes('NO_AVAILABLE_STOCK'));
});
test('unknown opening is incomplete data, never an inventory zero or a numeric distribution',()=>{
 const r=allocate(frame([group('A',null,.7),group('B',1000,.3)]));
 assert.equal(r.status,'incomplete-data');assert.equal(r.assignedOutflow,null);assert.equal(r.unassignedOutflow,null);assert.deepEqual(r.groups,[]);
 assert.ok(r.issues.some(i=>i.code==='MISSING_AMOUNT'&&i.groupId==='A'));
});
test('missing receipts or adjustments are not silently replaced by zero',()=>{
 for(const field of ['receipts','adjustments']){const r=allocate(frame([group('A',500,.7,{[field]:null}),group('B',1500,.3)]));assert.equal(r.status,'incomplete-data');assert.equal(r.assignedOutflow,null);}
});
test('an unknown weight blocks allocation rather than assuming a zero participation',()=>{
 const r=allocate(frame([group('A',500,null),group('B',1500,.3)]));assert.equal(r.status,'incomplete-data');assert.equal(r.assignedOutflow,null);
});
test('known incomplete or excessive compositions are rejected without normalization',()=>{
 for(const weight of [.2,.4]){const r=allocate(frame([group('A',500,.7),group('B',1500,weight)]));assert.equal(r.status,'invalid-input');assert.ok(r.issues.some(i=>i.code==='WEIGHTS_NOT_ONE'));}
});
test('invalid percentages and nonfinite numbers never produce NaN outputs',()=>{
 for(const weight of [-.1,1.1,NaN,Infinity,'NaN']){const r=allocate(frame([group('A',500,weight),group('B',1500,.3)]));assert.equal(r.status,'invalid-input');assert.equal(r.assignedOutflow,null);assert.ok(!JSON.stringify(r).includes('NaN'));}
});
test('negative adjustments that invalidate availability return infeasible and preserve the negative diagnostic',()=>{
 const r=allocate(frame([group('A',10,.7,{adjustments:-20}),group('B',1500,.3)]));audit(r);
 assert.equal(r.status,'infeasible');assert.equal(r.assignedOutflow,'0');assert.equal(r.unassignedOutflow,'1000');
 assert.equal(byId(r,'A').available,'-10');assert.equal(byId(r,'A').closing,'-10');assert.ok(r.issues.some(i=>i.code==='NEGATIVE_AVAILABILITY'));
});
test('signed known flows enter the same availability equation without artificial receipts',()=>{
 const r=allocate(frame([group('A',100,.7,{receipts:-10,adjustments:-20}),group('B',100,.3)],{totalOutflow:100}));
 audit(r);assert.equal(r.status,'feasible');assert.equal(byId(r,'A').available,'70');assert.equal(byId(r,'A').closing,'0');
});
test('an explicitly ineligible sibling is not treated as commercially substitutable',()=>{
 const r=allocate(frame([group('A',500,.7,{eligible:false}),group('B',1500,.3)],{totalOutflow:100}));audit(r);
 assert.equal(byId(r,'A').assignedOutflow,'0');assert.equal(byId(r,'A').closing,'500');assert.equal(byId(r,'B').assignedOutflow,'100');
 assert.ok(byId(r,'A').restrictions.includes('INELIGIBLE_GROUP'));
});
test('zero weights are not an implicit equal-weight emergency fallback',()=>{
 const r=allocate(frame([group('A',500,0),group('B',20,1)],{totalOutflow:100}));audit(r);
 assert.equal(r.status,'infeasible');assert.equal(r.eligibleCapacity,'20');assert.equal(r.unassignedOutflow,'80');assert.equal(byId(r,'A').assignedOutflow,'0');
});
test('no eligible groups yields an explicit fully unassigned target',()=>{
 const r=allocate(frame([group('A',500,.7,{eligible:false}),group('B',1500,.3,{eligible:false})]));audit(r);
 assert.equal(r.status,'infeasible');assert.equal(r.unassignedOutflow,'1000');
});
test('groups from another parent total are rejected rather than mixed',()=>{
 const r=allocate(frame([group('A',500,.7,{poolKey:'another-total'}),group('B',1500,.3)]));assert.equal(r.status,'invalid-input');assert.ok(r.issues.some(i=>i.code==='INCOMPATIBLE_POOL'));
});
test('missing context, eligibility and provenance are incomplete data',()=>{
 for(const input of [frame(undefined,{context:null}),frame([group('A',500,.7,{eligible:undefined}),group('B',1500,.3)]),frame(undefined,{detailEvidence:'unknown'})]){
  const r=allocate(input);assert.equal(r.status,'incomplete-data');assert.equal(r.assignedOutflow,null);
 }
});
test('evidence, not fixed months, governs whether outflows may be redistributed',()=>{
 const observed=allocate(frame(undefined,{period:{year:2099,month:12},detailEvidence:'observed'}));
 assert.equal(observed.status,'invalid-input');assert.ok(observed.issues.some(i=>i.code==='OBSERVED_OUTFLOW'));
 assert.equal(allocate(frame(undefined,{period:{year:2020,month:1}})).status,'feasible');
});
test('invalid identities, periods, target and precision return explicit errors',()=>{
 for(const input of [frame([group('A',500,.7),group('A',1500,.3)]),frame(undefined,{period:{year:2026,month:13}}),
  frame(undefined,{amountDecimals:10}),frame(undefined,{totalOutflow:-1}),frame([group('',500,.7),group('B',1500,.3)])]){
  assert.equal(allocate(input).status,'invalid-input');
 }
});
test('decimal conservation is exact in quantum units even for 0.1 + 0.2',()=>{
 const r=allocate(frame([group('A','0.1',.7),group('B','0.2',.3)],{totalOutflow:'0.3',amountDecimals:2}));audit(r);
 assert.equal(r.status,'feasible');assert.deepEqual(r.groups.map(g=>g.assignedOutflow),['0.1','0.2']);assert.equal(r.unassignedOutflow,'0');
 assert.equal(byId(r,'A').effectiveWeight.numerator,'0.1');assert.equal(byId(r,'A').effectiveWeight.denominator,'0.3');
});
test('one-quantum remainders are assigned deterministically by id without creating or losing money',()=>{
 const r=allocate(frame([group('B',1,.5),group('A',1,.5)],{totalOutflow:'.01',amountDecimals:2}));
 assert.equal(r.status,'invalid-input'); // Decimal strings require a leading digit.
 const a=allocate(frame([group('B',1,.5),group('A',1,.5)],{totalOutflow:'0.01',amountDecimals:2}));audit(a);
 assert.equal(byId(a,'A').assignedOutflow,'0.01');assert.equal(byId(a,'B').assignedOutflow,'0');
 const b=allocate(frame([group('A',1,.5),group('B',1,.5)],{totalOutflow:'0.01',amountDecimals:2}));
 for(const id of ['A','B'])assert.deepEqual(byId(a,id),byId(b,id));
});
test('excess precision is rejected, while redundant trailing zeros are losslessly accepted',()=>{
 assert.equal(allocate(frame(undefined,{totalOutflow:'0.0000001'})).status,'invalid-input');
 assert.equal(allocate(frame(undefined,{totalOutflow:0.1+0.2})).status,'invalid-input');
 const r=allocate(frame(undefined,{totalOutflow:'1.0000000'}));audit(r);assert.equal(r.requestedOutflow,'1');
});
test('large exact amounts use strings; unsafe numeric inputs are rejected',()=>{
 const amount='10000000000000000000000000',r=allocate(frame([group('A',amount,.7),group('B',amount,.3)],{totalOutflow:amount}));
 audit(r);assert.equal(r.status,'feasible');assert.equal(r.assignedOutflow,amount);assert.doesNotThrow(()=>JSON.stringify(r));
 assert.equal(allocate(frame(undefined,{totalOutflow:1e25})).status,'invalid-input');
});
test('scientific decimal inputs retain the declared quantum exactly',()=>{
 const r=allocate(frame([group('A','1e-7',.7),group('B','2e-7',.3)],{totalOutflow:'3e-7',amountDecimals:9}));audit(r);
 assert.equal(r.status,'feasible');assert.equal(r.assignedOutflow,'0.0000003');
});
test('zero target has no undefined numeric ratios and does not require a fake movement',()=>{
 const r=allocate(frame(undefined,{totalOutflow:0}));audit(r);assert.equal(r.status,'feasible');
 assert.equal(r.unassignedOutflow,'0');assert.ok(r.groups.every(g=>g.effectiveWeight===null&&g.assignedMix===null));
});
test('requests and group order are never mutated',()=>{
 const input=frame(),copy=structuredClone(input);
 Object.freeze(input.context);Object.freeze(input.period);input.groups.forEach(Object.freeze);Object.freeze(input.groups);Object.freeze(input);
 allocate(input);assert.deepEqual(input,copy);
});
const carried=(month,receiptsA=0,receiptsB=0,adjustmentB=0,total=300)=>({openingSource:'previous-closing',
 input:frame([group('INVIERNO',null,.7,{receipts:receiptsA}),group('VERANO',null,.3,{receipts:receiptsB,adjustments:adjustmentB})],
 {period:{year:2026,month},totalOutflow:total})});
test('three-month sequence carries closing once and preserves signed monthly flows',()=>{
 const months=[{input:frame(),openingSource:'provided'},carried(2,100),carried(3,0,100,-50,250)],copy=structuredClone(months),r=sequence(months);
 assert.equal(r.status,'feasible');r.months.forEach(m=>audit(m.result));assert.deepEqual(months,copy);
 assert.deepEqual(r.months.map(m=>byId(m.result,'VERANO').closing),['1000','800','600']);
 assert.equal(byId(r.months[1].result,'INVIERNO').opening,'0');assert.equal(byId(r.months[2].result,'VERANO').opening,'800');
 assert.deepEqual(r.months[1].carriedFrom,{year:2026,month:1});
});
test('twelve consecutive simulated months do not create stock or invent earlier activity',()=>{
 const r=sequence([{input:frame([group('INVIERNO',5000,.7),group('VERANO',15000,.3)]),openingSource:'provided'},...Array.from({length:11},(_,i)=>carried(i+2,0,0,0,1000))]);
 assert.equal(r.status,'feasible');assert.equal(r.months.length,12);r.months.forEach(m=>audit(m.result));
 assert.equal(r.months[11].result.groups.reduce((s,g)=>s+Number(g.closing),0),8000);
});
test('a calendar gap blocks that month and every subsequent continuation',()=>{
 const r=sequence([{input:frame(),openingSource:'provided'},carried(3),carried(4)]);
 assert.equal(r.status,'invalid-input');assert.ok(r.months[1].result.issues.some(i=>i.code==='PERIOD_GAP'));assert.equal(r.months[2].result.status,'blocked-continuity');
});
test('continuity requires the same parent, scenario, source revision, unit and quantum',()=>{
 for(const field of ['poolKey','scenarioKey','sourceRevision','unit']){
  const next=carried(2);next.input.context={...context,[field]:'changed'};
  const r=sequence([{input:frame(),openingSource:'provided'},next]);assert.equal(r.status,'invalid-input');
  assert.ok(r.months[1].result.issues.some(i=>i.code==='INCOMPATIBLE_CONTINUITY'));
 }
 const next=carried(2);next.input.amountDecimals=5;assert.equal(sequence([{input:frame(),openingSource:'provided'},next]).status,'invalid-input');
});
test('provided openings may confirm continuity but never silently reanchor',()=>{
 const good=frame([group('INVIERNO',0,.7),group('VERANO',1000,.3)],{period:{year:2026,month:2},totalOutflow:100});
 const r=sequence([{input:frame(),openingSource:'provided'},{input:good,openingSource:'provided'}]);assert.equal(r.status,'feasible');
 const bad=structuredClone(good);bad.groups[1].opening=999;
 const mismatch=sequence([{input:frame(),openingSource:'provided'},{input:bad,openingSource:'provided'}]);
 assert.equal(mismatch.status,'invalid-input');assert.ok(mismatch.months[1].result.issues.some(i=>i.code==='OPENING_DISCONTINUITY'));
});
test('an unresolved period cannot be crossed and shortages are never hidden as an approved lower forecast',()=>{
 for(const input of [frame(undefined,{totalOutflow:3000}),frame([group('INVIERNO',null,.7),group('VERANO',1500,.3)])]){
  const r=sequence([{input,openingSource:'provided'},carried(2)]);assert.equal(r.months[1].result.status,'blocked-continuity');
  assert.equal(r.months[1].result.assignedOutflow,null);
 }
});
test('a first-month carry, a changed group universe or an overridden opening are rejected',()=>{
 assert.equal(sequence([carried(1)]).status,'invalid-input');
 const changed=carried(2);changed.input.groups[0].id='NEW';assert.equal(sequence([{input:frame(),openingSource:'provided'},changed]).status,'invalid-input');
 const explicit=carried(2);explicit.input.groups[0].opening=0;assert.equal(sequence([{input:frame(),openingSource:'provided'},explicit]).status,'invalid-input');
 assert.equal(sequence([]).status,'invalid-input');
});
test('every feasible randomly generated fixture conserves the target and has nonnegative closing',()=>{
 let seed=7919;const random=n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%n;};
 for(let i=0;i<1000;i++){
  const n=2+random(5),cuts=[0,...Array.from({length:n-1},()=>random(101)),100].sort((a,b)=>a-b);
  const groups=Array.from({length:n},(_,j)=>group('GROUP-'+j,random(1000),(cuts[j+1]-cuts[j])/100,{eligible:random(5)!==0}));
  const target=random(2500),r=allocate(frame(groups,{amountDecimals:0,totalOutflow:target}));
  audit(r);const capacity=groups.filter(g=>g.eligible&&g.weight>0).reduce((s,g)=>s+g.opening,0);
  assert.equal(r.status,target<=capacity?'feasible':'infeasible');assert.equal(Number(r.assignedOutflow),Math.min(target,capacity));
  assert.ok(r.groups.every(g=>Number(g.closing)>=0));assert.ok(r.iterations<=groups.length+1);
 }
});
test('the experimental module is not imported by any existing V2 runtime component or engine',()=>{
 const url=new URL('./',import.meta.url);
 for(const file of readdirSync(url).filter(f=>/\.tsx?$/.test(f)&&f!=='constrained-outflow-model.ts')){
  assert.doesNotMatch(readFileSync(new URL(file,url),'utf8'),/from\s+['"][^'"]*constrained-outflow-model['"]/);
 }
 const code=readFileSync(new URL('./constrained-outflow-model.ts',import.meta.url),'utf8');
 assert.doesNotMatch(code,/\bfetch\s*\(|BigQuery|process\.env|from ['"]react/);
});

test('an absent group universe is incomplete data rather than an infeasible or normalized distribution',()=>{
 const r=allocate(frame([]));assert.equal(r.status,'incomplete-data');assert.equal(r.assignedOutflow,null);
 assert.ok(r.issues.some(i=>i.code==='MISSING_GROUPS'));
});
