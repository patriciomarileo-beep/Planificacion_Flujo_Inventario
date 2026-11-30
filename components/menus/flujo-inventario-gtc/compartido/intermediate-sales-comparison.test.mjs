import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { capturedIntermediateContext, legacyIntermediateRows } from './intermediate-planning-adapter.fixtures.mjs';
const {createIntermediatePlanningAdapter}=await import('./intermediate-planning-adapter.ts');
const {intermediateSalesVariation}=await import('./intermediate-sales-variation.ts');
const {prepareTypeAnalysis}=await import('./intermediate-type-analysis-model.ts');
const month=n=>({kind:'month',year:2026,month:n}),period=p=>({kind:'period',year:2026,period:p});
const scope=(f,type=f.all)=>({...f.context,collection:f.all,gender:JSON.stringify('MUJER'),type:type===f.all?type:JSON.stringify(type)});
const near=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-8,actual+' != '+expected);

test('original Collection/GT captures expose the 16 November/December cases and original tiny bases',async()=>{
 const f=await capturedIntermediateContext(),a=createIntermediatePlanningAdapter(f.input),expected={
 BOTIN:[[56.505512511,70.024335,-19.31],[74.86666799,108.190274,-30.8]],
 ZAPATILLA:[[226.732593041,278.713478,-18.65],[550.884578783,399.984448,37.73]],
 'ZAPATILLA C/CANA':[[30.587097999,11.048915,176.83],[42.173415581,14.918024,182.7]],
 ZAPATO:[[2.310910667,.137445,1581.33],[.715280926,.062814,1038.73]],
 SANDALIA:[[3.45514208,102.869954,-96.64],[2.718693931,171.898409,-98.42]],
 };
 assert.equal(f.s.commercial.length,583);assert.equal(f.e.commercialReference.rows.filter(r=>r.year===2024&&r.month===4).length,90);
 let checked=0;for(const t of a.types(JSON.stringify('MUJER'))){const name=JSON.parse(t.scope.type);
  for(const[m,i]of[[11,0],[12,1]]){const c=t.salesComparison(month(m)),e=expected[name]?.[i];checked++;
   assert.deepEqual(c.context,t.scope);assert.equal(c.currentYear,2026);assert.equal(c.referenceYear,f.context.year-1);
   assert.equal(c.visibleSales.value,t.indicator('sales',month(m)).value);assert.equal(c.variation.value,t.indicator('variation',month(m)).value);
   if(e){near(c.comparableSales.value,e[0]);near(c.referenceSales.value,e[1]);assert.equal(c.variation.value,e[2]);
    assert.equal(c.difference.value,c.comparableSales.value-c.referenceSales.value);assert.equal(c.comparisonValidated,true);assert.equal(c.universe.same,true);
    assert.equal(c.referenceSource.table,f.s.commercialReference.table);assert.equal(c.referenceSource.revision,f.s.commercialReference.version);
   }else{assert.equal(c.comparableSales.value,null);assert.equal(c.referenceSales.value,null);assert.equal(c.difference.value,null);assert.equal(c.comparisonValidated,false)}
  }
 }assert.equal(checked,16);
});

test('MUJER keeps the commercial five-Type comparison separate from visible sales and financial six-Type scope',async()=>{
 const f=await capturedIntermediateContext(),a=createIntermediatePlanningAdapter(f.input),t=a.read(scope(f));
 for(const[p,visible,current,reference]of[[month(11),321.126351534,319.591256298,462.794127],[month(12),671.918886011,671.358637211,695.053969],
 [period('year'),7138.025040764,7037.540974997,8119.012424]]){
  const c=t.salesComparison(p);near(c.visibleSales.value,visible);near(c.comparableSales.value,current);near(c.referenceSales.value,reference);
  assert.equal(c.partial,true);assert.equal(c.universe.same,false);assert.ok(c.warnings.some(w=>w.includes('universo')));
 }
 const n=t.salesComparison(month(11));assert.equal(n.membersByMonth[0].ids.length,5);assert.equal(t.indicator('gmroi',month(11)).universe.includedIds.length,6);
 const annual=t.salesComparison(period('year'));assert.deepEqual(annual.membersByMonth.map(m=>m.ids.length),[6,6,6,6,6,4,5,4,4,5,5,5]);
 assert.equal(annual.variation.value,t.indicator('variation',period('year')).value);
});

test('absent reference differs from a reference not evaluated after missing current sales',async()=>{
 const f=await capturedIntermediateContext(),a=createIntermediatePlanningAdapter(f.input);
 for(const m of[11,12]){const b=a.read(scope(f,'BOTA')).salesComparison(month(m));assert.ok(b.visibleSales.value>0);
  assert.equal(b.referenceSales.state,'absent');assert.equal(b.comparableSales.value,null);assert.equal(b.referenceEvaluation,'absent');}
 const g=a.read(scope(f,'GUILLERMINA')).salesComparison(month(11));assert.equal(g.referenceEvaluation,'not-evaluated');assert.equal(g.visibleSales.value,null);
 const slip=a.read(scope(f,'SLIP ON'));assert.equal(slip.salesComparison(month(11)).referenceEvaluation,'not-evaluated');
 const d=slip.salesComparison(month(12));assert.ok(d.visibleSales.value>0);assert.equal(d.referenceSales.state,'absent');assert.equal(d.referenceYear,2025);
 assert.equal(d.comparableSales.value,null);assert.equal(d.variation.value,null);
 const z=a.read(scope(f,'ZAPATO'));for(const m of[6,8,9]){const c=z.salesComparison(month(m));assert.equal(c.referenceEvaluation,'not-evaluated');assert.equal(c.comparableSales.value,null);
  assert.ok(f.s.commercialReference.rows.some(r=>r.year===2025&&r.month===m&&r.type==='ZAPATO'&&r.gender==='MUJER'));}
 const annual=z.salesComparison(period('year'));assert.equal(annual.referenceEvaluation,'incomplete');assert.equal(annual.referenceSales.value,null);
 assert.equal(annual.variation.value,null);assert.equal(annual.difference.value,null);
});

test('H1, H2 and annual reuse every original aggregate variation rather than averaging percentages',async()=>{
 const f=await capturedIntermediateContext(),a=createIntermediatePlanningAdapter(f.input);
 for(const t of[a.read(scope(f)),...a.types(JSON.stringify('MUJER'))]){const v=intermediateSalesVariation(t.rows,t.scope,f.s,f.c,f.now);
  for(const p of[1,2,'year']){const c=t.salesComparison(period(p)),original=v.periods.find(v=>v.period===p);
   assert.equal(c.variation.value,original.value);assert.equal(c.availability,original.availability);assert.equal(c.partial,original.partial);
   if(c.comparisonValidated){assert.equal(c.comparableSales.value,original.currentSales);assert.equal(c.referenceSales.value,original.referenceSales)}
   assert.equal(c.referenceEvaluationByMonth.length,p==='year'?12:6);
  }
 }
 const botin=a.read(scope(f,'BOTIN')).salesComparison(period('year'));near(botin.comparableSales.value,2738.447796871);near(botin.referenceSales.value,3040.814419);
});

test('backed zero, negative and small references retain original monthly amounts and not-calculable percentages',async()=>{
 for(const reference of[0,-2,.000001]){const f=await capturedIntermediateContext();const refs=f.s.commercialReference.rows.filter(r=>r.year===2025&&r.month===1&&r.gender==='MUJER'&&r.type==='BOTIN');
  refs.forEach((r,i)=>r.sales=i===0?reference:0);const a=createIntermediatePlanningAdapter(f.input),t=a.read(scope(f,'BOTIN')),c=t.salesComparison(month(1));
  assert.equal(c.referenceSales.value,reference);assert.equal(c.referenceSales.state,'available');assert.equal(c.comparisonValidated,true);
  assert.equal(c.difference.value,c.comparableSales.value-reference);assert.equal(c.variation.value,t.indicator('variation',month(1)).value);
  if(reference<=0){assert.equal(c.variation.value,null);assert.equal(c.availability,'not-calculable')}else assert.ok(c.variation.value>100);
 }
});

test('backed current zero gives minus 100; a negative current retains its sign and existing pending percentage',async()=>{
 for(const current of[0,-2]){const f=await capturedIntermediateContext();const rows=f.s.commercial.filter(r=>r.year===2026&&r.month===1&&r.gender==='MUJER'&&r.type==='BOTIN');rows.forEach((r,i)=>r.sales=i===0?current:0);
  const a=createIntermediatePlanningAdapter(f.input),c=a.read(scope(f,'BOTIN')).salesComparison(month(1));
  assert.equal(c.visibleSales.value,current);assert.equal(c.comparableSales.value,current);assert.equal(c.variation.value,current===0?-100:null);
  assert.equal(c.difference.value,current-c.referenceSales.value);
 }
});

test('invalid or duplicate original references remain distinct from absent and unaudited references',async()=>{
 for(const mutation of['null','duplicate','unaudited']){const f=await capturedIntermediateContext(),row=f.s.commercialReference.rows.find(r=>r.year===2025&&r.month===1&&r.gender==='MUJER'&&r.type==='BOTIN');
  if(mutation==='null'){row.sales=null;row.invalidSales=1}else if(mutation==='duplicate')f.s.commercialReference.rows.push({...row});
  else f.s.commercialReference.auditedPeriods=f.s.commercialReference.auditedPeriods.filter(p=>p.year!==2025||p.month!==1);
  const c=createIntermediatePlanningAdapter(f.input).read(scope(f,'BOTIN')).salesComparison(month(1));
  assert.equal(c.referenceEvaluation,mutation==='unaudited'?'not-evaluated':'invalid');assert.equal(c.referenceSales.value,null);assert.equal(c.difference.value,null);assert.equal(c.variation.value,null);
 }
});

test('original historical, October REAL-attributed and FORECAST provenance, warnings and every existing variation are preserved',async()=>{
 const f=await capturedIntermediateContext(),a=createIntermediatePlanningAdapter(f.input);
 const genders=[...new Set(f.catalog.combinations.map(r=>r.gender))].filter(g=>g!==null);
 for(const gender of genders){for(const t of[a.read({...scope(f),gender:JSON.stringify(gender)}),...a.types(JSON.stringify(gender))]){
  const original=await legacyIntermediateRows(f,t.scope);assert.equal(JSON.stringify(t.rows),JSON.stringify(original));
  for(const p of[...Array.from({length:12},(_,i)=>month(i+1)),...['year',1,2].map(period)]){const c=t.salesComparison(p);assert.equal(c.variation.value,t.indicator('variation',p).value);assert.equal(c.visibleSales.value,t.indicator('sales',p).value)}
  assert.equal(JSON.stringify(t.rows),JSON.stringify(original));
 }}
 const t=a.read(scope(f,'BOTIN'));assert.ok(t.salesComparison(month(1)).provenance.some(p=>p.includes('observad')));
 assert.ok(t.salesComparison(month(10)).provenance.some(p=>p.includes('REAL agregado')&&p.includes('GT estimado')));
 assert.ok(t.salesComparison(month(11)).provenance.some(p=>p.includes('FORECAST')));
 assert.ok(t.salesComparison(month(12)).warnings.some(p=>p.includes('registros repetidos')));
});

test('revision and context guards run on cache hits; source objects and dashboard stay identical with zero network or allocation',async()=>{
 const f=await capturedIntermediateContext(),a=createIntermediatePlanningAdapter(f.input),before=JSON.stringify({s:f.s,c:f.c,d:f.d,h:f.h}),fetch=globalThis.fetch;
 const dashboard=JSON.stringify(prepareTypeAnalysis({scope:scope(f),catalog:f.catalog,adapter:a,period:11}));
 globalThis.fetch=()=>{throw Error('No new requests allowed')};
 try{for(const t of a.types(JSON.stringify('MUJER')))for(const p of[month(1),month(11),month(12),period('year')])assert.equal(t.salesComparison(p),t.salesComparison(p));
  assert.equal(JSON.stringify({s:f.s,c:f.c,d:f.d,h:f.h}),before);assert.equal(JSON.stringify(prepareTypeAnalysis({scope:scope(f),catalog:f.catalog,adapter:a,period:11})),dashboard);
 }finally{globalThis.fetch=fetch}
 const t=a.read(scope(f,'BOTIN'));assert.throws(()=>t.salesComparison({...month(11),year:2027}));assert.throws(()=>t.salesComparison(month(13)));
 assert.throws(()=>a.read({...scope(f),brand:'OTHER'}));f.c.revision='incompatible';assert.throws(()=>t.salesComparison(month(11)));
 for(const file of['intermediate-sales-comparison.ts','intermediate-planning-adapter.ts'])assert.ok(!/simulateJointReplenishment|distributeIntermediateReceipts|fetch\(/.test(readFileSync(new URL(file,import.meta.url),'utf8')));
 const expired=await capturedIntermediateContext(),ea=createIntermediatePlanningAdapter({...expired.input,now:()=>Date.parse(expired.s.expiresAt)+1});assert.throws(()=>ea.types(JSON.stringify('MUJER')),/venció/);
});

test('comparison cache rejects reference metadata changes and does not call an unknown universe different',async()=>{
 for(const change of['version','table','scope','audit','replacement']){const f=await capturedIntermediateContext(),a=createIntermediatePlanningAdapter(f.input),t=a.read(scope(f,'BOTIN'));t.salesComparison(month(11));
  if(change==='version')f.s.commercialReference.version='foreign';else if(change==='table')f.s.commercialReference.table='foreign';
  else if(change==='scope')f.s.commercialReference.scope='foreign';else if(change==='audit')f.s.commercialReference.auditedPeriods[0].state='failed';else f.s.commercialReference={...f.s.commercialReference};
  assert.throws(()=>t.salesComparison(month(11)),/referencia comercial/);
 }
 const f=await capturedIntermediateContext(),a=createIntermediatePlanningAdapter(f.input);assert.equal(a.read(scope(f,'BOTA')).salesComparison(month(11)).universe.same,null);
});
