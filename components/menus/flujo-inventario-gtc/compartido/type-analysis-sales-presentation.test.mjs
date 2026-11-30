import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { capturedIntermediateContext } from './intermediate-planning-adapter.fixtures.mjs';
const {createIntermediatePlanningAdapter}=await import('./intermediate-planning-adapter.ts');
const {typeAnalysisSalesPresentation:present,formatCommercialComparisonMoney:money}=await import('./type-analysis-sales-presentation.ts');
const {prepareTypeAnalysis}=await import('./intermediate-type-analysis-model.ts');
const scope=(f,type=f.all)=>({...f.context,collection:f.all,gender:JSON.stringify('MUJER'),type:type===f.all?type:JSON.stringify(type)});
const month=n=>({kind:'month',year:2026,month:n});

test('all 16 captured Type comparisons format the original values and preserve pending states without formulas',async()=>{
 const f=await capturedIntermediateContext(),a=createIntermediatePlanningAdapter(f.input);let checked=0;
 for(const t of a.types(JSON.stringify('MUJER')))for(const m of[11,12]){const c=t.salesComparison(month(m)),p=present(c,JSON.parse(t.scope.type));
  assert.equal(p.lines.find(l=>l.key==='reference').value,c.referenceSales.value);assert.equal(p.lines.find(l=>l.key==='current').value,c.comparableSales.value);
  assert.equal(p.lines.find(l=>l.key==='difference').value,c.difference.value);assert.equal(p.lines.find(l=>l.key==='variation').value,c.variation.value);
  assert.ok(p.text.includes('MM CLP'));assert.ok(p.text.includes('\n'));assert.ok(!p.text.includes(f.s.revision));checked++;
 }assert.equal(checked,16);
 const c=a.read(scope(f,'ZAPATILLA')).salesComparison(month(11)),p=present(c,'ZAPATILLA');
 assert.match(p.text,/278,71 MM CLP/);assert.match(p.text,/226,73 MM CLP/);assert.match(p.text,/-51,98 MM CLP/);assert.match(p.text,/-18,7 %/);
 assert.match(p.source,/FORECAST 2026.*2025/);
 const z=present(a.read(scope(f,'ZAPATO')).salesComparison(month(11)),'ZAPATO');assert.match(z.text,/0,14 MM CLP/);assert.match(z.text,/1\.581,3 %/);
});
test('money always uses two decimals except that very small nonzero values retain their sign and visible magnitude',()=>{
 assert.equal(money(0),'0,00');assert.equal(money(-0),'0,00');assert.equal(money(1000),'1.000,00');assert.equal(money(.005),'0,01');
 for(const n of[.0049,-.0049,.000000001,-.000000001,1e-20,-1e-20]){const s=money(n);assert.notEqual(s,'0,00');assert.notEqual(s,'-0,00');assert.equal(s.startsWith('-'),n<0)}
 assert.equal(money(.0049),'0,0049');assert.equal(money(.000000001),'0,000000001');assert.match(money(1e-20),/e-20/);
});
test('BOTA absence, GUILLERMINA non-evaluation and SLIP ON projection are not converted into a reference zero',async()=>{
 const f=await capturedIntermediateContext(),a=createIntermediatePlanningAdapter(f.input);
 const b=present(a.read(scope(f,'BOTA')).salesComparison(month(11)),'BOTA');assert.match(b.text,/Venta visible 2026: 1,54 MM CLP/);assert.match(b.text,/Sin registros de referencia compatibles de 2025/);
 const g=present(a.read(scope(f,'GUILLERMINA')).salesComparison(month(11)),'GUILLERMINA');assert.match(g.text,/Referencia no evaluada/);assert.ok(!g.text.includes('Sin registros de referencia'));
 const slip=present(a.read(scope(f,'SLIP ON')).salesComparison(month(12)),'SLIP ON');assert.match(slip.text,/Venta visible 2026: 0,01 MM CLP/);assert.match(slip.text,/No se sustituye por otro año/);assert.ok(!slip.text.includes('Venta histórica 2024'));
});
test('historical, October REAL-estimated, future and annual labels retain their source and dynamic reference year',async()=>{
 const f=await capturedIntermediateContext(),a=createIntermediatePlanningAdapter(f.input),t=a.read(scope(f,'BOTIN'));
 assert.match(present(t.salesComparison(month(1)),'BOTIN').source,/GT registrada/);
 const oct=present(t.salesComparison(month(10)),'BOTIN');assert.match(oct.source,/REAL comercial agregado; desglose GT estimado/);assert.ok(!oct.text.includes('Venta registrada GT 2026'));
 const annual=present(t.salesComparison({kind:'period',year:2026,period:'year'}),'BOTIN');assert.match(annual.source,/no se promedian porcentajes/);
 const custom=structuredClone(t.salesComparison(month(11)));custom.currentYear=2030;custom.referenceYear=2029;const p=present(custom,'BOTIN');assert.match(p.text,/Venta histórica 2029/);assert.match(p.text,/Venta proyectada GT 2030/);
});
test('partial universes show both amounts; annual ZAPATO remains pending despite its GMROI zeros',async()=>{
 const f=await capturedIntermediateContext(),a=createIntermediatePlanningAdapter(f.input),c=a.read(scope(f)).salesComparison(month(11)),p=present(c,'MUJER');
 assert.equal(p.lines.find(l=>l.key==='visible').value,321.126351534);assert.equal(p.lines.find(l=>l.key==='current').value,319.59125629799996);
 assert.ok(p.notices.some(n=>n.includes('universo diferente')));assert.ok(p.notices.some(n=>n.includes('parcial')));
 const z=present(a.read(scope(f,'ZAPATO')).salesComparison({kind:'period',year:2026,period:'year'}),'ZAPATO');
 assert.equal(z.lines.find(l=>l.key==='current').value,null);assert.equal(z.lines.find(l=>l.key==='reference').value,null);assert.match(z.text,/Acumulado pendiente/);
});
test('zero and negative validated references keep their amount while the existing percentage stays not calculable',async()=>{
 for(const value of[0,-2]){const f=await capturedIntermediateContext();const refs=f.s.commercialReference.rows.filter(r=>r.year===2025&&r.month===1&&r.gender==='MUJER'&&r.type==='BOTIN');refs.forEach((r,i)=>r.sales=i===0?value:0);
  const c=createIntermediatePlanningAdapter(f.input).read(scope(f,'BOTIN')).salesComparison(month(1)),p=present(c,'BOTIN');assert.equal(p.lines.find(l=>l.key==='reference').value,value);assert.match(p.text,/No calculable/);assert.match(p.text,value===0?/Referencia cero respaldada/:/Referencia negativa conservada/);
 }
});
test('dashboard consumes the cached shared contract without changing signals, original cells, source objects or requests',async()=>{
 const f=await capturedIntermediateContext(),a=createIntermediatePlanningAdapter(f.input),before=JSON.stringify({s:f.s,c:f.c,d:f.d,h:f.h}),fetch=globalThis.fetch;
 globalThis.fetch=()=>{throw Error('No additional request allowed')};
 try{for(const period of[1,9,10,11,12,'year']){const d=prepareTypeAnalysis({scope:scope(f),catalog:f.catalog,adapter:a,period});assert.equal(d.state,'ready');
  for(const row of d.rows){const t=a.read({...scope(f),type:row.type}),p=period==='year'?{kind:'period',year:2026,period:'year'}:month(period);assert.equal(row.comparison,t.salesComparison(p));
   assert.equal(row.indicators.sales.value,row.comparison.visibleSales.value);assert.equal(row.indicators.variation.value,row.comparison.variation.value);
  }
 }assert.equal(JSON.stringify({s:f.s,c:f.c,d:f.d,h:f.h}),before)}finally{globalThis.fetch=fetch}
 const component=readFileSync(new URL('type-analysis-sales-cell.tsx',import.meta.url),'utf8');assert.ok(!/title=|fetch\(|variationFromSales/.test(component));assert.match(component,/usePlanningCellTooltip/);
});

test('structured tooltip headings retain periods and dynamic years without changing the plain explanation',async()=>{
 const f=await capturedIntermediateContext(),a=createIntermediatePlanningAdapter(f.input),t=a.read(scope(f,'BOTIN'));
 for(const period of[month(1),month(12),{kind:'period',year:2026,period:1},{kind:'period',year:2026,period:2},{kind:'period',year:2026,period:'year'}]){
  const c=t.salesComparison(period),p=present(c,'BOTIN');
  assert.equal(p.name,'BOTIN');assert.equal(p.currentYear,c.currentYear);assert.equal(p.referenceYear,c.referenceYear);
  assert.equal(p.title,p.name+' — '+p.period+' '+p.currentYear);
  assert.equal(p.text,[p.title,p.unitLabel,...p.lines.map(l=>l.label+': '+l.text),'Procedencia: '+p.source,...p.notices].join('\n'));
 }
 const custom=structuredClone(t.salesComparison(month(11)));custom.currentYear=2030;custom.referenceYear=2029;
 const p=present(custom,'BOTIN');assert.equal(p.currentYear,2030);assert.equal(p.referenceYear,2029);
});
