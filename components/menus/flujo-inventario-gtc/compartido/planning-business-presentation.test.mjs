import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { capturedIntermediateContext, legacyIntermediateRows } from './intermediate-planning-adapter.fixtures.mjs';
const {presentBusinessRows,presentPlanningBusinessRows}=await import('./planning-business-presentation.ts');
const {assembleIntermediatePlanningRows}=await import('./intermediate-planning-adapter.ts');
const {observedPlanningHistory}=await import('./observed-inventory-planning.ts');
const serial=v=>JSON.parse(JSON.stringify(v));
const row=(name,id=name)=>({id:JSON.stringify(['sales',id]),label:name??'Sin negocio informado',business:{originalName:name},cells:[{kind:'value',value:1.234567890123,unit:'money',availability:'provisional',provenance:'Original source '+name}],periodCells:{year:{kind:'value',value:null,provenance:'Pending original'}},semester:{rule:'sum',values:[{month:1,value:1.234567890123}]}});

test('both accepted source names use the common label without changing the original name or identity',()=>{
 for(const name of['BRICK & LIFE','BRICK & MORTAR']){const source=row(name),[result]=presentBusinessRows([source]);assert.equal(result.label,'BRICK & LIFE');assert.equal(result.business.originalName,name);assert.equal(result.id,source.id);assert.equal(result.cells,source.cells);assert.equal(result.periodCells,source.periodCells);assert.equal(result.semester,source.semester);assert.equal(result.hierarchy,true);}
});
test('all businesses are ordered by the visible label with the existing es-CL convention',()=>{
 const source=['WHOLESALE','MARKETPLACE','ECOMMERCE','BRICK & MORTAR'].map(n=>row(n));const before=serial(source);
 assert.deepEqual(presentBusinessRows(source).map(r=>r.label),['BRICK & LIFE','ECOMMERCE','MARKETPLACE','WHOLESALE']);assert.deepEqual(serial(source),before);
});
test('new, unknown and missing businesses remain available and keep their original identifiers',()=>{
 const source=['VENTA DIRECTA','OUTLET','BRICK & MORTAR',null,'CANAL NUEVO'].map(n=>row(n));const result=presentBusinessRows(source);
 assert.equal(result.length,source.length);assert.deepEqual(result.map(r=>r.id).sort(),source.map(r=>r.id).sort());assert.ok(result.some(r=>r.business.originalName===null&&r.label==='Sin negocio informado'));assert.ok(result.some(r=>r.label==='CANAL NUEVO'));
});
test('ambiguous aliases remain two original rows with visible warnings, without financial fusion',()=>{
 const source=[row('BRICK & MORTAR'),row('BRICK & LIFE'),row('ECOMMERCE')],result=presentBusinessRows(source);
 assert.equal(result.length,3);for(const original of source){const r=result.find(r=>r.id===original.id);assert.equal(r.label,original.label);assert.equal(r.cells,original.cells);if(original.label!=='ECOMMERCE'){assert.match(r.note,/ambigua/);assert.match(r.business.warning,/sin fusionar/);}}
 assert.deepEqual(serial(presentBusinessRows(result)),serial(result));
});
test('equal display names never merge repeated source identifiers or discard invalid duplicate evidence',()=>{
 const source=[row('OTRO','one'),row('OTRO','two'),row('OTRO','one')],result=presentBusinessRows(source);assert.equal(result.length,3);assert.equal(result.filter(r=>r.id===source[0].id).length,2);
});
test('monetary precision, zeros, unknowns and existing warning/provenance remain unchanged by identity',()=>{
 const source=row('BRICK & MORTAR');source.cells=[0,null,-1.00000000009].map(value=>({kind:'value',value,availability:value===null?'not-connected':'provisional',warning:'Original warning',provenance:'Original evidence'}));const [result]=presentBusinessRows([source]);assert.equal(result.cells,source.cells);assert.equal(result.periodCells,source.periodCells);assert.deepEqual(result.cells.map(c=>c.value),[0,null,-1.00000000009]);
});
test('editable callbacks, restore callbacks, raw keys and readonly cells survive presentation unchanged',()=>{
 const calls=[],source=row('BRICK & MORTAR');source.cells=[{kind:'editable',props:{label:'Original BRICK & MORTAR',value:'1.23456789',onChange:v=>calls.push(['BRICK & MORTAR',v]),onRestore:()=>calls.push(['restore','BRICK & MORTAR'])}}];
 const [result]=presentBusinessRows([source]);assert.equal(result.cells[0].props,source.cells[0].props);result.cells[0].props.onChange('2');result.cells[0].props.onRestore();assert.deepEqual(calls,[['BRICK & MORTAR','2'],['restore','BRICK & MORTAR']]);assert.equal(presentBusinessRows([row('ECOMMERCE')])[0].cells[0].kind,'value');
});
test('only tagged business disclosures receive the common presentation',()=>{
 const plain={id:'ratio',label:'Ratio',cells:[],kind:'calculated',unit:'ratio'},parent={id:'sales',label:'Sale',cells:[],kind:'reference',unit:'money',breakdown:[row('BRICK & MORTAR')]};const result=presentPlanningBusinessRows([plain,parent]);assert.equal(result[0],plain);assert.equal(result[1].cells,parent.cells);assert.equal(result[1].breakdown[0].label,'BRICK & LIFE');
});
test('original captured GT financial cells and totals remain identical when compared using original row IDs',async()=>{
 const f=await capturedIntermediateContext(),controls={sales:true,margin:true,cost:true,toggle:()=>{}},before=serial(f.s);
 for(const [gender,type]of[['MUJER',null],['HOMBRE',null],...['BOTIN','ZAPATILLA','GUILLERMINA','SLIP ON'].map(t=>['MUJER',t])]){
  const scope={...f.context,collection:f.all,gender:JSON.stringify(gender),type:type===null?f.all:JSON.stringify(type)};
  const raw=await legacyIntermediateRows(f,scope,controls),actual=assembleIntermediatePlanningRows({...f.input,scope,data:observedPlanningHistory(f.s,scope),disclosures:controls,now:f.now});
  for(const old of raw){const next=actual.find(r=>r.id===old.id);assert.deepEqual(next.cells,old.cells);assert.deepEqual(next.periodCells,old.periodCells);assert.deepEqual(next.semester,old.semester);
   for(const original of old.breakdown??[]){const presented=next.breakdown.find(r=>r.id===original.id);assert.ok(presented);assert.deepEqual(presented.cells,original.cells);assert.deepEqual(presented.periodCells,original.periodCells);assert.deepEqual(presented.semester,original.semester);assert.ok(presented.cells.every(c=>c.kind==='value'));assert.equal(presented.hierarchy,true);assert.equal(presented.business.originalName,original.business.originalName);}
  }
 }assert.deepEqual(serial(f.s),before);
});
test('scope gating keeps the common appearance out of Collection, 2027 and V1; grid only exposes original-name metadata',()=>{
 const read=n=>readFileSync(new URL(n,import.meta.url),'utf8');
 assert.match(read('./intermediate-planning-adapter.ts'),/scope\.year===2026&&scope\.collection===GTC_ALL&&scope\.gender!==GTC_ALL \? presentPlanningBusinessRows/);
 const general=read('../planificacion/flujo-inventario-gtc-planificacion.tsx');assert.match(general,/year===2026&&props\.historicalRatioScope\?\.year===2026&&!reconstruction&&!local&&!prepared/);assert.match(general,/shared \? presentBusinessRows\(result\)/);
 const grid=read('./monthly-planning-grid.tsx');assert.match(grid,/Nombre original del Negocio:/);assert.doesNotMatch(grid,/presentBusinessRows|commercialBusinessNames/);
});
