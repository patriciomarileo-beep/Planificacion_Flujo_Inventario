import test from'node:test';import assert from'node:assert/strict';
import * as x from'./planning-scenario-indicators.fixtures.mjs';
const {selectedScenarioBusinesses:B}=await import('./planning-scenario-business-periods.ts');
const {inventoryUnits:units}=await import('./inventory-distribution-money.ts');
const {original:base}=await x.capturedIndicators(),{f,commerce,run}=x,scope=f.type('BOTIN');
const businessId=B(base,scope,{kind:'month',month:12}).businesses.find(b=>b.projectionBusiness==='BRICK & LIFE').id;
const s=run(base,{kind:'set-business-sales',scope,month:12,businessId,value:'57.04904088246482'},'business-edit');
test('captured Business edit feeds the existing global inventory pipeline with same candidate identity/version',()=>{
 assert.equal(commerce.point(s,scope).cost,37.685657140966974);
 const flow=x.flow.flow(s);
 assert.equal(flow.cost,37.685657141);assert.notEqual(flow.closing,x.flow.flow(base).closing);
 assert.equal(flow.identity.state,'reconciled');assert.equal(flow.continuity.state,'continuous');
 assert.equal(s.inventory.recalculations,base.inventory.recalculations+1);
 for(const m of s.inventory.distribution.months){
  const old=base.inventory.distribution.months.find(p=>p.month===m.month);
  assert.equal(m.budget,old.budget);
  assert.equal(units(m.assigned,9)+units(m.residual,9),units(m.budget,9));
 }
});
test('all compatible financial indicators are recomputed once for the same Business candidate',()=>{
 for(const id of['financial-days','coverage-days','gmroi','variation']){
  const r=x.selected(s,id);assert.equal(r.scenarioVersion,s.version);assert.equal(r.scenarioKey,s.identity.key);
  assert.notEqual(r.effective.value,null);assert.notEqual(r.effective.value,r.original.value);
 }
 for(const sc of[f.gender('MUJER'),f.general]){
  const flow=x.flow.flow(s,sc);assert.equal(flow.identity.state,'reconciled');
  for(const id of['financial-days','coverage-days'])assert.notEqual(x.selected(s,id,sc).effective.value,null);
 }
});
test('Business edits preserve observed inputs, October and auxiliary 2027 costs',()=>{
 for(const sc of[scope,f.gender('MUJER'),f.general])for(const month of[1,6,9,10,11])
  for(const field of['opening','receipts','adjustments','cost','closing'])assert.equal(x.flow.flow(s,sc,month)[field],x.flow.flow(base,sc,month)[field],field+' '+month);
 assert.deepEqual(s.indicators.source.horizon,base.indicators.source.horizon);
 assert.deepEqual(s.inventory.source,base.inventory.source);
});
test('commercial/financial universes remain separate for SLIP ON and GUILLERMINA',()=>{
 const woman=x.flow.flow(s,f.gender('MUJER'));
 assert.ok(woman.excluded.some(g=>g.id===JSON.stringify(['MUJER','SLIP ON'])));
 assert.ok(Math.abs(woman.commercialMinusFinancialCost-.021460963)<1e-9);
 const pending=x.flow.flow(s,f.type('GUILLERMINA'));assert.equal(pending.closing,null);
 const accounting=x.selected(s,'gmroi',f.general).effective;assert.equal(accounting.value,null);
 assert.ok(accounting.reason);
});
test('Business edits of November propagate continuity and consecutive December changes coherently',()=>{
 const id=B(base,scope,{kind:'month',month:11}).businesses.find(b=>b.projectionBusiness==='BRICK & LIFE').id;
 const nov=run(base,{kind:'set-business-sales',scope,month:11,businessId:id,value:'35'},'nov');
 const next=run(nov,{kind:'set-business-margin',scope,month:12,businessId,value:'60'},'dec');
 assert.equal(x.flow.flow(next,scope,12).opening,x.flow.flow(next,scope,11).closing);
 assert.equal(x.flow.flow(next,scope,12).identity.state,'reconciled');
 assert.equal(x.flow.flow(next,scope,11).identity.state,'reconciled');
 assert.equal(next.inventory.recalculations,nov.inventory.recalculations+1);
});
test('restoring Business operation recovers original financial/indicator values',()=>{
 const restored=run(s,{kind:'restore-operation',operationId:'business-edit'},'restore');
 for(const sc of[scope,f.gender('MUJER'),f.general]){
  assert.deepEqual(x.flow.flow(restored,sc),x.flow.flow(base,sc));
  for(const id of['financial-days','coverage-days','gmroi','variation'])assert.deepEqual(x.selected(restored,id,sc).effective,x.selected(base,id,sc).effective);
 }
});
test('aggregate margins reuse global fixed-M2 flow and preserve legitimate pending accounting',()=>{
 const target=commerce.point(base,f.gender('MUJER')).marginPercent+5;
 const next=run(base,{kind:'set-margin',scope:f.gender('MUJER'),month:12,value:String(target),marginPolicy:'sales-weighted-cost-change'},'aggregate');
 assert.equal(x.flow.flow(next,f.gender('MUJER')).identity.state,'reconciled');
 assert.equal(x.selected(next,'gmroi',f.general).effective.value,null);
 for(const m of next.inventory.distribution.months)assert.equal(m.budget,base.inventory.distribution.months.find(p=>p.month===m.month).budget);
});
