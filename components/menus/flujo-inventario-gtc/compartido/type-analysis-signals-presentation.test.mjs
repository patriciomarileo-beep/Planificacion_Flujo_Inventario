import test from 'node:test';
import assert from 'node:assert/strict';
import { capturedIntermediateContext } from './intermediate-planning-adapter.fixtures.mjs';
const {createIntermediatePlanningAdapter}=await import('./intermediate-planning-adapter.ts');
const {prepareTypeAnalysis,selectTypeAnalysisRows}=await import('./intermediate-type-analysis-model.ts');
const {commonAnalysisSignals:common,presentTypeAnalysisSignals:present,analysisVariationSign:sign}=await import('./type-analysis-signals-presentation.ts');
const f=await capturedIntermediateContext(),adapter=createIntermediatePlanningAdapter(f.input);
const data=period=>prepareTypeAnalysis({scope:{...f.context,collection:f.all,gender:JSON.stringify('MUJER'),type:f.all},catalog:f.catalog,adapter,period});
const sorted=xs=>xs.map(s=>[s.id,s.label]).sort((a,b)=>a[0].localeCompare(b[0]));

test('original Collection/GT responses preserve every signal and quality flag for all 13 periods',()=>{
 for(const period of[...Array.from({length:12},(_,i)=>i+1),'year']){
  const d=data(period),before=JSON.stringify(d),c=common(d.rows);
  for(const row of d.rows){
   const p=present(row,c),all=[...p.primary,...p.quality,...p.grouped];
   assert.deepEqual(sorted(all.filter(s=>s.kind==='signal')),sorted(row.signals));
   assert.equal(all.some(s=>s.kind==='quality'&&s.id==='partial'),row.partial);
   assert.equal(all.some(s=>s.kind==='quality'&&s.id==='provisional'),row.provisional);
   assert.deepEqual(sorted(present(row).all),sorted(all));
  }
  assert.equal(JSON.stringify(d),before);
 }
});

test('December and annual group exactly the six existing horizon signals, never GUILLERMINA or SLIP ON',()=>{
 for(const period of[12,'year']){const d=data(period),c=common(d.rows);
  assert.equal(c.horizonTypes.length,6);assert.match(c.horizonNote,/6 Tipos visibles/);
  for(const name of['GUILLERMINA','SLIP ON']){const row=d.rows.find(r=>r.name===name),p=present(row,c);
   assert.ok(!c.horizonTypes.includes(row.type));assert.deepEqual(p.quality.filter(s=>s.kind==='signal').map(s=>s.id),['commercial-incomplete','pending-stock','financial-incomplete']);
   assert.ok(p.quality.some(s=>s.id==='partial'));assert.equal(p.grouped.some(s=>s.id==='target-horizon'),false);
  }
 }
});

test('common warning scopes are recomputed from the active filter and keep singleton warnings in the row',()=>{
 const d=data(12);
 for(const [filter,count]of[['all',6],['zero-stock',2],['pending-stock',0]]){
  const rows=selectTypeAnalysisRows(d,filter,{key:'name',direction:'asc'}),c=common(rows);
  assert.equal(c.horizonTypes.length,count);assert.equal(c.provisionalTypes.length,rows.length);
  assert.equal(c.horizonNote===null,count===0);
 }
 const row=d.rows.find(r=>r.name==='BOTIN'),c=common([row]);assert.equal(c.horizonNote,null);
 assert.ok(present(row,c).quality.some(s=>s.id==='target-horizon'));
 assert.ok(present(row,c).quality.some(s=>s.id==='provisional'));
 assert.deepEqual(common([]),{horizonTypes:[],horizonNote:null,provisionalTypes:[],provisionalNote:null});
});

test('November preserves the above-target and sales-decline signals while historical sales keep their provenance',()=>{
 const d=data(11),c=common(d.rows);assert.equal(c.horizonNote,null);
 const botin=present(d.rows.find(r=>r.name==='BOTIN'),c);
 assert.deepEqual(botin.primary.map(s=>s.id),['sales-decline','above-target']);
 assert.equal(botin.primary[0].tone,'negative');assert.equal(botin.primary[1].tone,'blue');
 const historical=data(1),before=JSON.stringify(historical.rows.map(r=>r.comparison));
 const h=common(historical.rows);assert.match(h.provisionalNote,/contienen indicadores provisionales/);assert.match(h.provisionalNote,/ventas conservan su procedencia/);
 historical.rows.forEach(r=>present(r,h));assert.equal(JSON.stringify(historical.rows.map(r=>r.comparison)),before);
});

test('a mixed financial block is not swallowed by the horizon note and mixed provisional flags remain particular',()=>{
 const d=data(12),b=structuredClone(d.rows.find(r=>r.name==='BOTIN')),z=structuredClone(d.rows.find(r=>r.name==='ZAPATILLA'));
 b.signals.push({id:'financial-incomplete',label:'Trayectoria incompleta'});z.provisional=false;
 const c=common([b,z]);assert.equal(c.horizonNote,null);assert.equal(c.provisionalNote,null);
 assert.ok(present(b,c).quality.some(s=>s.id==='financial-incomplete'));assert.ok(present(b,c).quality.some(s=>s.id==='target-horizon'));
 assert.ok(present(b,c).quality.some(s=>s.id==='provisional'));
});

test('stable presentation order and unknown future signals do not mutate or delete the original items',()=>{
 const row=structuredClone(data(12).rows.find(r=>r.name==='SANDALIA'));
 row.signals.push({id:'unknown-quality',label:'Advertencia particular completa'});
 const before=JSON.stringify(row),one=present(row),two=present({...row,signals:[...row.signals].reverse()});
 assert.deepEqual(one,two);assert.equal(JSON.stringify(row),before);
 assert.ok(one.quality.some(s=>s.id==='unknown-quality'&&s.label==='Advertencia particular completa'));
 assert.deepEqual(one.primary.map(s=>s.id),['sales-decline','zero-stock']);
});

test('attention and sign presentation does not reinterpret zero, unknown or tiny percentages',()=>{
 for(const [value,expected]of[[0,'zero'],[-0,'zero'],[null,'pending'],[NaN,'pending'],[Infinity,'pending'],[.000000001,'positive'],[-.000000001,'negative']])assert.equal(sign(value),expected);
 const row=structuredClone(data(1).rows[0]);row.signals=['zero-stock','calculated-shortfall','below-target','above-target'].map(id=>({id,label:id}));
 assert.deepEqual(present(row).primary.map(s=>s.tone),['attention','attention','attention','blue']);
});

test('presentation consumes retained results only, with no requests or redistribution',()=>{
 const d=data(12),before=JSON.stringify(d),original=globalThis.fetch;
 globalThis.fetch=()=>{throw Error('No HTTP allowed')};
 try{for(const filter of['all','zero-stock','pending-stock']){const rows=selectTypeAnalysisRows(d,filter,{key:'closing',direction:'desc'}),c=common(rows);rows.forEach(r=>present(r,c));}
  assert.equal(JSON.stringify(d),before);
 }finally{globalThis.fetch=original;}
});
