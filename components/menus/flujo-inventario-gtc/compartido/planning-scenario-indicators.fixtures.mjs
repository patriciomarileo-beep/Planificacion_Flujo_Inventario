import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as flow from './planning-scenario-inventory.fixtures.mjs';
export {flow};
export const {f,commerce,run}=flow;
export const {attachPlanningScenarioIndicators}=await import('./planning-scenario-indicators-source.ts');
export const indicators=await import('./planning-scenario-indicators-presentation.ts');
export const compute=await import('./planning-scenario-indicators.ts');
let cached;
export function capturedIndicators(){return cached??=(async()=>{
 const c=await flow.capturedInventory(),raw=JSON.parse(readFileSync(new URL('./planning-scenario-indicators.fixture.json',import.meta.url),'utf8'));
 const input={catalog:c.context.catalog,budget:raw.budget,accounting:raw.accounting,reference:raw.reference,now:c.input.now,
  expectedScenarioKey:c.original.identity.key,expectedInventorySourceIdentity:c.original.inventory.sourceIdentity};
 const original=await attachPlanningScenarioIndicators(c.original,input);
 return {original,input,inventoryOriginal:c.original,c,raw};
})(); }
export const selected=(s,id,scope=f.type('BOTIN'),period={kind:'month',month:12})=>indicators.selectedScenarioIndicator(s,scope,id,period);
export const value=(s,id,scope=f.type('BOTIN'),month=12)=>selected(s,id,scope,{kind:'month',month}).effective.value;
export const near=(a,b,tolerance=1e-9)=>assert.ok(a!==null&&b!==null&&Math.abs(a-b)<=tolerance,a+' != '+b);
