import test from 'node:test';
import assert from 'node:assert/strict';
import { build, syntheticCommercialInput, capturedCommercial, prior as f, simulations, run, margin, point, session } from './planning-scenario-commercial.fixtures.mjs';
const {inventoryUnits}=await import('./inventory-distribution-money.ts');
const s=(await build(syntheticCommercialInput({rows:[['MUJER','A','30','15'],['MUJER','B','70','21']]}))).original;
test('aggregate simulations distinguish proportional percentage scaling from sales-weighted monetary cost changes',()=>{
  const a=simulations.simulateScenarioAggregateMargin(s,f.general,12,70,'scale-margins');
  const b=simulations.simulateScenarioAggregateMargin(s,f.general,12,70,'sales-weighted-cost-change');
  assert.equal(a.state,'simulated');assert.equal(b.state,'simulated');
  assert.deepEqual(a.rows.map(p=>p.cost),[13.59375,16.40625]);
  assert.deepEqual(b.rows.map(p=>p.cost),[13.2,16.8]);
  assert.equal(a.effectiveCost,'30');assert.equal(b.effectiveCost,'30');
  assert.equal(a.effectiveMargin,70);assert.equal(b.effectiveMargin,70);assert.equal(a.difference,'0');assert.equal(b.difference,'0');
});
test('protected explicit margin stays fixed only in the explicit protection simulation',()=>{
  const edited=run(s,margin(f.type(),'55'));
  const result=simulations.simulateScenarioAggregateMargin(edited,f.general,12,70,'protect-specific-margins');
  assert.equal(result.state,'simulated');assert.equal(result.rows.find(p=>p.id===JSON.stringify(['MUJER','A'])).cost,13.5);
  assert.equal(result.rows.find(p=>p.id===JSON.stringify(['MUJER','B'])).cost,16.5);
  assert.equal(result.effectiveCost,'30');assert.equal(result.difference,'0');
});
test('zero profit prevents proportional scaling without a newly invented uniform rule',async()=>{
  const s=(await build(syntheticCommercialInput({rows:[['MUJER','A','100','100']]}))).original;
  assert.equal(simulations.simulateScenarioAggregateMargin(s,f.general,12,50,'scale-margins').state,'pending');
  const b=simulations.simulateScenarioAggregateMargin(s,f.general,12,50,'sales-weighted-cost-change');
  assert.equal(b.state,'simulated');assert.equal(b.effectiveCost,'50');
});
test('scaling beyond the original margin bounds and allocation requiring negative cost stay pending',()=>{
  assert.equal(simulations.simulateScenarioAggregateMargin(s,f.general,12,99,'scale-margins').state,'pending');
  assert.equal(simulations.simulateScenarioAggregateMargin(s,f.general,12,99,'sales-weighted-cost-change').state,'pending');
});
test('no free group means protected margins cannot silently be overwritten',()=>{
  let b=run(s,margin(f.type(),'55'));b=run(b,margin(f.type('B'),'70'));
  assert.equal(simulations.simulateScenarioAggregateMargin(b,f.general,12,75,'protect-specific-margins').state,'pending');
});
for(const [scope,value]of[[f.type(),70],[f.general,NaN],[f.general,-1],[f.general,101]])
test('invalid aggregate simulation is pending: '+scope.kind+'/'+String(value),()=>{
  assert.equal(simulations.simulateScenarioAggregateMargin(s,scope,12,value,'sales-weighted-cost-change').state,'pending');
});
test('aggregate simulation has no default policy',()=>{
  assert.equal(simulations.simulateScenarioAggregateMargin(s,f.general,12,70,undefined).state,'pending');
});
test('simulations preserve the exact scenario, log, original budget/detail and source stocks',()=>{
  const before=JSON.stringify(s);
  for(const policy of['scale-margins','sales-weighted-cost-change','protect-specific-margins'])simulations.simulateScenarioAggregateMargin(s,f.general,12,70,policy);
  assert.equal(JSON.stringify(s),before);assert.equal(s.operations.length,0);assert.equal(s.derived.inventory,null);assert.equal(s.derived.businesses,null);
});
test('captured simulations use explicit policies, retain partiality and reconcile monetary alternatives without changing inputs',async()=>{
  const {original}=await capturedCommercial(),before=JSON.stringify(original);
  for(const month of[11,12])for(const scope of[f.general,f.gender('MUJER'),f.gender('HOMBRE')]){
    const p=point(original,scope,month);
    for(const policy of['scale-margins','sales-weighted-cost-change','protect-specific-margins']){
      const result=simulations.simulateScenarioAggregateMargin(original,scope,month,p.marginPercent+5,policy);
      assert.equal(result.financialComplete,false);
      if(result.state==='simulated'){
        assert.ok(result.pendingIds.every(id=>original.commerce.months[month-1].groups.some(g=>g.id===id)));
        if(policy!=='scale-margins')assert.equal(inventoryUnits(result.difference,9),0n);
      }else assert.ok(result.reason.length>0);
    }
  }
  assert.equal(JSON.stringify(original),before);
});
test('existing session source tokens reject incompatible commercial candidate revisions',()=>{
  const a=session(s),b=f.draft(a);
  const token=structuredClone(f.token(b));token.sources.financialSourceIdentity='older-commercial-cut';
  const command=f.command(b,f.action());
  const result=f.sessions.appendPlanningDraftOperation(b,token,command,b.draft.origin);
  assert.equal(result.ok,false);assert.equal(result.session,b);assert.equal(result.code,'source-conflict');
});
