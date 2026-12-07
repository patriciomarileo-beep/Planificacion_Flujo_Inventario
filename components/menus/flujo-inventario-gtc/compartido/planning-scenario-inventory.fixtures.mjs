import assert from 'node:assert/strict';
import * as business from './planning-scenario-business.fixtures.mjs';
export { business };
export const {commerce,f}=business;
export const inventory=await import('./planning-scenario-inventory-periods.ts');
export const {attachPlanningScenarioInventory}=await import('./planning-scenario-inventory-source.ts');
const {capturedIntermediateContext}=await import('./intermediate-planning-adapter.fixtures.mjs');
let cached;
export function capturedInventory(){return cached??=(async()=>{
  const b=await business.capturedBusiness(),context=await capturedIntermediateContext();
  const history=Object.values(context.f.histories).flatMap(h=>h.rows.map(r=>({...r,source:h.source,margin:0})));
  const input={policy:'fixed-original-m2',expectedScenarioKey:b.original.identity.key,
    expectedCommercialSourceIdentity:b.original.commerce.sourceIdentity,snapshot:b.snapshot,anchor:context.anchor,
    history,historyVersion:context.anchor.historyVersion,sourceModifiedAt:context.s.sources.financial.version,
    now:context.now,readScope:b.input.readScope};
  const original=await attachPlanningScenarioInventory(b.original,input);
  return {original,input,businessOriginal:b.original,b,context};
})(); }
export const selected=(s,scope=f.type('BOTIN'),month=12)=>inventory.selectedScenarioInventory(s,scope,{kind:'month',month});
export const flow=(s,scope=f.type('BOTIN'),month=12)=>selected(s,scope,month).effective;
export const run=commerce.run;
export const near=(a,b,tol=1e-9)=>assert.ok(a!==null&&Math.abs(a-b)<=tol,a+' != '+b);
export function budgets(s){
  for(const m of s.inventory.distribution.months){
    assert.equal(m.budget,s.inventory.originals.distribution.months.find(o=>o.month===m.month).budget);
    if(m.budget!==null)assert.equal(Number(m.budget),Number(m.assigned)+Number(m.residual));
  }
}
export const cloneInput=input=>({...input,snapshot:structuredClone(input.snapshot),anchor:structuredClone(input.anchor),history:structuredClone(input.history)});
