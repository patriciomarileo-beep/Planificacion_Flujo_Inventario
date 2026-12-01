import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
registerHooks({resolve(s,c,next){try{return next(s,c)}catch(error){if(s.startsWith('.')&&c.parentURL){const url=new URL(s+'.ts',c.parentURL);if(existsSync(url))return{url:url.href,shortCircuit:true};}throw error;}}});
const {generalAccountingGmroi}=await import('./general-historical-ratios.ts');
const {calculatePlanningGmroi}=await import('../../flujo-inventario/compartido/planning-gmroi.ts');
const rows=[{year:2026,month:1,sales:100,closing:80},{year:2026,month:2,sales:120,closing:90}];
const accounting={source:'bigquery',brand:'CATERPILLAR',className:'CALZADO',year:2026,scenario:'2026E',executionDate:null,table:'captured-contract-shape',months:[{month:1,value:0,records:1},{month:2,value:30,records:1}]};
test('ordinary V2 callers reuse the exact shared calculation and preserve signed margins and zero profit',()=>{
 for(const amount of [0,-10,25]){const source=structuredClone(accounting);source.months[0].value=amount;assert.deepEqual(generalAccountingGmroi(rows,source,2026,2),calculatePlanningGmroi(rows,source,2026,2));}
});
test('V2 keeps zero-sale GMROI unavailable while the merged V1 policy remains independently available',()=>{
 for(const amount of [0,-10,25]){const data=structuredClone(rows);data[0].sales=0;const source=structuredClone(accounting);source.months[0].value=amount;const before=JSON.stringify({data,source});
  const v2=generalAccountingGmroi(data,source,2026,2),v1=calculatePlanningGmroi(data,source,2026,2);
  assert.equal(v1.status,'available');assert.equal(v2.status,'not-calculable');assert.equal(v2.value,null);assert.equal(v2.cumulativeMargin,null);assert.equal(v2.annualizedMargin,null);assert.match(v2.description,/criterio de disponibilidad validado en V2/);assert.equal(JSON.stringify({data,source}),before);
 }
});
test('a missing source still stays pending and cannot be promoted to a zero or a calculable result',()=>{
 const data=structuredClone(rows);data[0].sales=0;const out=generalAccountingGmroi(data,null,2026,2);assert.equal(out.status,'pending');assert.equal(out.value,null);assert.equal(out.cumulativeMargin,null);
});
