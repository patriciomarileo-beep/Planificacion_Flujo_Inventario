import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
registerHooks({resolve(s,c,n){try{return n(s,c);}catch(e){if(s.startsWith('.')&&c.parentURL){const u=new URL(s+'.ts',c.parentURL);if(existsSync(u))return{url:u.href,shortCircuit:true};}throw e;}}});
const {toolboxScenarioSales,toolboxScenarioCosts,toolboxScenarioMargins}=await import('../../../../lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales.ts');
const {october}=JSON.parse(readFileSync(new URL('./observed-inventory-study.fixture.json',import.meta.url),'utf8'));
test('October cached data reproduces pending FR sales while preserving the independent E/REAL cost',()=>{
 const sales=toolboxScenarioSales(october.body,'2026_E',2026,october.boundary),cost=toolboxScenarioCosts(october.body,'2026_E',2026,october.boundary),margin=toolboxScenarioMargins(october.body,'2026_E',2026,october.boundary);
 assert.equal(sales['2026-10'].value,null);assert.match(sales['2026-10'].origin,/2026FR/);
 assert.equal(cost['2026-10'].value,799.399445);assert.match(cost['2026-10'].origin,/2026E/);assert.match(cost['2026-10'].origin,/2026-11-23/);
 assert.equal(margin['2026-10'],undefined); // REAL presence suppresses the fallback margin, not the sales-source override.
});
test('October actual aggregate sales exist but are not selected by the existing FR boundary rule',()=>{
 const e=october.body.scenarios.find(s=>s.scenario==='2026E').months[0],fr=october.body.scenarios.find(s=>s.scenario==='2026FR').months[0];
 assert.equal(e.sales,1810.453866);assert.equal(e.realRecords,454);assert.equal(fr.records,0);assert.equal(fr.sales,null);
 assert.equal(october.body.scenarios.find(s=>s.scenario==='2026E').executionDate,'2026-11-23');
});
