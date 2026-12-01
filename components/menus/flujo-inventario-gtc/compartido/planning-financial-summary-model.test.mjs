import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { capturedIntermediateContext } from './intermediate-planning-adapter.fixtures.mjs';
const {planningFinancialSummary:summary,PLANNING_FINANCIAL_SUMMARY_IDS:ids}=await import('./planning-financial-summary-model.ts');
const {createIntermediatePlanningAdapter}=await import('./intermediate-planning-adapter.ts');
// Execute the grid's exact exported helper, transpiled in memory. No TSX/CSS runtime dependency or copied formula.
const gridSource=readFileSync(new URL('./monthly-planning-grid.tsx',import.meta.url),'utf8');
const helperSource=gridSource.slice(gridSource.indexOf('export function periodValueCell('),gridSource.indexOf('export function MonthlyPlanningReferenceRow('));
const helperJs=ts.transpileModule(helperSource,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
const deps='const {calculateAnnual,calculateSemester}=await import('+JSON.stringify(new URL('./semester-totals.ts',import.meta.url).href)+');\n';
const {periodValueCell}=await import('data:text/javascript;base64,'+Buffer.from(deps+helperJs).toString('base64'));
const {automaticFinancialContext}=await import('./automatic-financial-context.ts');
const {simulateInventory}=await import('./projection-model.ts');
const {scenarioYearMonths}=await import('./scenario-year.ts');
const {historicalMeanReceiptProjection}=await import('./general-receipt-forecast.ts');
const {generalAccountingMarginRow}=await import('./general-accounting-margin-row.ts');
const {v2CommercialValues}=await import('../../../../lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales-v2.ts');
const f=await capturedIntermediateContext(),adapter=createIntermediatePlanningAdapter(f.input);
const scope=(gender=f.all,type=f.all)=>({...f.context,collection:f.all,gender:gender===f.all?gender:JSON.stringify(gender),type:type===f.all?type:JSON.stringify(type)});
const annual={kind:'period',year:2026,period:'year'};
const gt=(gender='MUJER',type=f.all,a=adapter)=>({context:scope(gender,type),expectedRevision:a.revisions,state:'ready',source:{kind:'intermediate',revision:a.revisions,view:a.read(scope(gender,type))}});
function general(brand='CATERPILLAR'){
 const raw=brand==='CATERPILLAR'?f.f:JSON.parse(readFileSync(new URL('./general-accounting-margin-keds.fixture.json',import.meta.url),'utf8'));
 const context={...scope(),brand},history=Object.values(raw.histories).flatMap(h=>h.rows.map(r=>({...r,source:h.source,margin:0})));
 const sourced=v2CommercialValues(raw.commercial['2026'],context),forecast=historicalMeanReceiptProjection(context,history,{ready:true,historyVersion:JSON.parse(raw.histories['2026'].cacheVersion).history,sourceModifiedAt:new Date(Number(history[0].daysEvidence.version)).toISOString()});
 const sim=simulateInventory(automaticFinancialContext(history,2026),{originalSourcesOnly:true,startAfter:{year:2026,month:9},period:{startYear:2026,endYear:2026},growth:0,margin:null,manualOpening:null,salesBases:{},receipts:{},adjustments:{},sourcedSales:sourced.sales,sourcedCosts:sourced.costs,sourcedMargins:sourced.margins,generalReceiptForecast:forecast});
 const months=scenarioYearMonths(sim.months,history,2026,sourced.sales,sourced.costs,sourced.margins,true);
 // Original sheet row contracts and semester specifications; only the existing grid helper aggregates them.
 const rows=['sales','receipts','closing'].map(id=>({id,label:id,unit:'MM CLP',kind:id==='closing'?'calculated':'editable',
  cells:months.map(m=>id==='closing'?{kind:'value',value:m.closing,provenance:'Cierre = apertura + ingresos + ajustes − costo'}:
   {kind:'editable',props:{label:id,value:m[id]??'',exactValue:m[id],origin:m[id==='receipts'?'receiptsOrigin':'salesOrigin'],onChange(){}}}),
  semester:{rule:id==='closing'?'closing':'sum',values:months.map(m=>({month:m.month,value:m[id]}))}}));
 rows.splice(1,0,generalAccountingMarginRow({scope:context,rows:months,commercial:raw.commercial['2026'],accounting:raw.accounting}));
 const revision=JSON.stringify([raw.histories['2026'].cacheVersion,raw.commercial['2026'].cacheVersion,raw.accounting.cacheVersion]);
 return{context,expectedRevision:revision,state:'ready',source:{kind:'general',context:{...context},revision,rows,resolvePeriodCell:periodValueCell},months,raw};
}
const values=r=>r.indicators.map(i=>i.value);
const blocked=r=>{assert.ok(r.indicators.every(i=>i.value===null&&i.originalCell===null&&i.universe===null&&i.revision===null));};

test('all eight original contexts match annual cells at full precision and the approved rounded references',()=>{
 assert.equal(f.s.commercial.length,583);assert.equal(f.s.commercialBusinesses.length,1452);
 assert.equal(f.e.commercialReference.rows.filter(r=>r.year===2024&&r.month===4).length,90);
 assert.equal(f.e.commercialReference.rows.filter(r=>r.year===2025&&r.month===4).length,76);
 const cases=[[general(),[25248.560261,49.241826,9216.110222,3786.324086]],
  [gt(),[7138.025041,54.703620,2395.702437,867.659246]],
  [gt('HOMBRE'),[17505.330432,58.416148,4902.477998,1162.521306]],
  [gt('MUJER','BOTIN'),[2738.447797,53.364019,1038.001178,506.759981]],
  [gt('MUJER','ZAPATILLA'),[3758.901783,56.228242,1088.302095,224.969466]],
  [gt('MUJER','BOTA'),[149.169280,50.570383,53.700627,0]],
  [gt('MUJER','GUILLERMINA'),[null,null,null,null]],[gt('MUJER','SLIP ON'),[null,null,null,null]]];
 for(const [input,reference]of cases){const result=summary(input);assert.equal(result.state,'ready');assert.deepEqual(result.indicators.map(i=>i.id),ids);
  for(let n=0;n<4;n++){const i=result.indicators[n],original=input.source.kind==='general'?(()=>{const row=input.source.rows.find(r=>r.id===i.sourceRowId);return row.periodCells?.year??periodValueCell(row.semester,'year')})():input.source.view.indicator(i.sourceRowId,annual).cell;
   assert.equal(i.value,original.value??null);assert.deepEqual(i.originalCell,original);assert.deepEqual(i.context,input.context);assert.deepEqual(i.period,annual);
   assert.equal(i.unit,n===1?'%':'MMCLP');if(reference[n]===null)assert.equal(i.value,null);else assert.ok(Math.abs(i.value-reference[n])<=.000000501);
  }
 }
});

test('titles distinguish accounting and commercial margins and retain annual receipts rather than future allocation',()=>{
 const g=summary(general()),b=summary(gt('MUJER','BOTIN'));
 assert.deepEqual(g.indicators.map(i=>i.title),['Venta del año','Margen contable anual','Ingresos del año','Stock final de diciembre']);
 assert.equal(g.indicators[1].sourceRowId,'accounting-margin');assert.equal(b.indicators[1].sourceRowId,'margin');assert.equal(b.indicators[1].title,'Margen comercial anual');
 assert.equal(b.indicators[2].value,1038.001177568);assert.equal(b.indicators[2].title,'Ingresos del año');
 assert.equal(f.d.months.flatMap(m=>m.rows).filter(r=>r.gender==='MUJER'&&r.type==='BOTIN').every(r=>r.receipts!==null&&Number(r.receipts)===0),true);
});

test('MUJER retains all four partial flags and separate commercial/financial universes; HOMBRE is not certified uniform',()=>{
 const women=summary(gt()),men=summary(gt('HOMBRE'));
 assert.ok(women.indicators.every(i=>i.partial===true&&i.provisional===true));
 for(const input of[gt(),gt('HOMBRE')])for(const i of summary(input).indicators){const original=input.source.view.indicator(i.sourceRowId,annual);
  assert.deepEqual(i.universe,original.universe);assert.equal(i.availability,original.availability);assert.equal(i.partial,original.partial);assert.equal(i.provisional,original.provisional);
  if(original.warning)assert.ok(i.warnings.includes(original.warning));assert.ok(i.provenance.includes(original.provenance));
 }
 assert.notDeepEqual(women.indicators[0].universe,women.indicators[2].universe);assert.equal(women.indicators[3].universe.includedIds.length,6);
 assert.ok(men.indicators.every(i=>i.partial===false));assert.deepEqual(men.indicators[0].universe.membersByMonth.map(m=>m.ids.length),[6,6,6,6,6,6,6,6,6,7,7,7]);
 assert.ok(men.indicators[0].warnings.some(w=>w.includes('varía entre meses')));assert.ok(men.indicators[1].warnings.some(w=>w.includes('no certifica cobertura uniforme')));
});

test('absent general metadata remains null; provenance retains original M2 origins without source text interpretation',()=>{
 const result=summary(general());
 for(const i of result.indicators){assert.equal(i.partial,null);assert.equal(i.provisional,null);assert.equal(i.universe,null);assert.ok(i.warnings.some(w=>w.includes('Metadatos de calidad no publicados')));}
 for(const n of[0,2,3])assert.equal(result.indicators[n].availability,null);
 assert.equal(result.indicators[1].availability,'calculated');assert.ok(result.indicators[2].provenance.some(p=>p.includes('promedio del mismo mes de 2024 y 2025')));
});

test('missing accounting margin never falls back to the commercial margin and duplicated rows are rejected',()=>{
 const input=general();input.source.rows=input.source.rows.filter(r=>r.id!=='accounting-margin');
 input.source.rows.push({id:'margin',label:'commercial',kind:'calculated',unit:'%',cells:[],periodCells:{year:{kind:'value',value:99,provenance:'Commercial'}}});
 const result=summary(input);assert.equal(result.indicators[1].value,null);assert.equal(result.indicators[1].state,'pending');assert.ok(result.indicators[1].pendingReason.includes('accounting-margin'));
 input.source.rows.push({...input.source.rows[0]});assert.equal(summary(input).indicators[0].state,'incompatible');
});

test('December closing is the original closing cell even with earlier missing months; no stock sum is introduced',()=>{
 const input=general(),row=input.source.rows.find(r=>r.id==='closing');row.cells[0].value=null;row.semester.values[0].value=null;
 assert.equal(summary(input).indicators[3].value,input.months[11].closing);
 row.periodCells={year:{kind:'value',value:12.345678901,availability:'partial',unit:'money',provenance:'Original partial December',warning:'Original closing warning'}};
 const card=summary(input).indicators[3];assert.equal(card.value,12.345678901);assert.equal(card.partial,true);assert.ok(card.warnings.includes('Original closing warning'));
 row.periodCells.year.value=null;assert.equal(summary(input).indicators[3].value,null);
});

test('BOTA zero is numeric; missing annual movements are not replaced with a partial sum or zero',()=>{
 const b=summary(gt('MUJER','BOTA')).indicators[3];assert.equal(b.value,0);assert.equal(b.state,'available');assert.equal(b.pendingReason,null);
 const input=general(),receipts=input.source.rows.find(r=>r.id==='receipts');receipts.semester.values[4].value=null;
 assert.equal(summary(input).indicators[2].value,null);assert.equal(summary(input).indicators[2].state,'pending');
 for(const name of['GUILLERMINA','SLIP ON'])for(const i of summary(gt('MUJER',name)).indicators){assert.equal(i.value,null);assert.equal(i.partial,true);assert.ok(i.pendingReason);}
});

test('zero and negative margins keep their precision, non-calculable margins stay pending, and nonfinite data are rejected',()=>{
 const input=general(),cell=input.source.rows.find(r=>r.id==='accounting-margin').periodCells.year;
 for(const value of[0,-12.345678901234]){cell.value=value;assert.equal(summary(input).indicators[1].value,value);}
 cell.value=null;cell.availability='not-calculable';assert.equal(summary(input).indicators[1].state,'not-calculable');
 cell.value=Infinity;assert.equal(summary(input).indicators[1].state,'error');assert.equal(summary(input).indicators[1].originalCell,null);
});

test('general scope and revision guards never leak previous values, including known-versus-unpublished revisions',()=>{
 const input=general();
 for(const patch of[{brand:'OTHER'},{className:'OTHER'},{year:2027},{gender:JSON.stringify('MUJER')},{type:JSON.stringify('BOTIN')},{collection:'OTHER'}]){
  const result=summary({...input,context:{...input.context,...patch}});assert.equal(result.state,'incompatible');blocked(result);
 }
 blocked(summary({...input,expectedRevision:'new-revision'}));blocked(summary({...input,source:{...input.source,revision:null}}));
 const noRevision=summary({...input,expectedRevision:null,source:{...input.source,revision:null}});assert.equal(noRevision.revision,null);assert.equal(noRevision.indicators[0].value,summary(input).indicators[0].value);assert.ok(noRevision.indicators[0].warnings.some(w=>w.includes('Revisión no publicada')));
});

test('GT navigation and revision changes reject retained views and cache hits revalidate expired or changed sources',async()=>{
 const input=gt('MUJER','BOTIN');blocked(summary({...input,context:scope('MUJER','BOTA')}));blocked(summary({...input,expectedRevision:'new'}));
 const local=await capturedIntermediateContext();let clock=local.now;const a=createIntermediatePlanningAdapter({...local.input,now:()=>clock}),view=a.read(scope('MUJER','BOTIN'));
 const request={context:scope('MUJER','BOTIN'),expectedRevision:a.revisions,state:'ready',source:{kind:'intermediate',revision:a.revisions,view}};
 assert.ok(summary(request).indicators.every(i=>i.value!==null));clock=Date.parse(local.s.expiresAt)+1;
 const expired=summary(request);assert.equal(expired.state,'expired');blocked(expired);clock=local.now;local.s.revision+=' changed';
 const changed=summary(request);assert.equal(changed.state,'incompatible');blocked(changed);
});

test('loading, source errors and missing sources return four explicit states without calling stale indicators',()=>{
 const input=gt();let reads=0;const source={...input.source,view:{...input.source.view,indicator(){reads++;throw Error('Should not be read')}}};
 for(const state of['loading','error']){const result=summary({...input,source,state,error:'Original source failure'});assert.equal(result.state,state);blocked(result);}
 assert.equal(reads,0);const missing=summary({...input,source:null});assert.equal(missing.state,'pending');blocked(missing);
});

test('only the four existing indicators are read, with no network, allocation, other adapter methods or source mutations',()=>{
 const input=gt(),original=input.source.view,before=JSON.stringify({s:f.s,c:f.c,d:f.d,h:f.h}),fetch=globalThis.fetch;let reads=0;
 const view={...original,get rows(){throw Error('No independent row assembly')},indicator(id,p){reads++;return original.indicator(id,p)},inventoryNeeds(){throw Error('No needs evaluation')},salesComparison(){throw Error('No sales comparison')}};
 globalThis.fetch=()=>{throw Error('No requests')};
 try{const result=summary({...input,source:{...input.source,view}});assert.equal(result.state,'ready');assert.equal(reads,4);assert.equal(JSON.stringify({s:f.s,c:f.c,d:f.d,h:f.h}),before);}
 finally{globalThis.fetch=fetch;}
 const source=readFileSync(new URL('./planning-financial-summary-model.ts',import.meta.url),'utf8');assert.ok(!/fetch\(|simulate|summarizePlan|toFixed|Math\.round/.test(source));
});

test('returned metadata are snapshots and cannot mutate the original indicator or context',()=>{
 const input=gt(),original=input.source.view.indicator('sales',annual),before=JSON.stringify(original),result=summary(input),card=result.indicators[0];
 result.context.brand='EDITED';card.context.gender='EDITED';card.universe.selectedIds.push('EDITED');card.universe.membersByMonth[0].ids.push('EDITED');card.originalCell.provenance='EDITED';card.provenance.push('EDITED');
 assert.equal(JSON.stringify(original),before);assert.equal(input.context.brand,'CATERPILLAR');assert.notEqual(input.context.gender,'EDITED');
});

test('original annual overrides, including null, bypass the fallback; only the grid helper resolves absent general cells',()=>{
 const input=general(),calls=[];input.source.resolvePeriodCell=(spec,p)=>{calls.push(p);return periodValueCell(spec,p)};
 summary(input);assert.deepEqual(calls,['year','year','year']);calls.length=0;
 const sales=input.source.rows.find(r=>r.id==='sales');sales.periodCells={year:{kind:'value',value:null,unit:'money',availability:'partial',provenance:'Original annual pending'}};
 const result=summary(input);assert.equal(result.indicators[0].value,null);assert.equal(result.indicators[0].partial,true);assert.equal(calls.length,2);
});

test('different supported brands use their own captured accounting and financial cells',()=>{
 const input=general('KEDS'),result=summary(input);assert.equal(result.context.brand,'KEDS');assert.equal(result.indicators[1].value,input.source.rows.find(r=>r.id==='accounting-margin').periodCells.year.value);
 assert.notEqual(result.indicators[0].value,summary(general()).indicators[0].value);
});

test('invalid annual identities/units and source getter failures remain explicit instead of silently using old values',()=>{
 const input=gt('MUJER','BOTIN'),view=input.source.view;
 for(const patch of[{id:'receipts'},{period:{kind:'month',year:2026,month:12}},{value:1}]){
  const result=summary({...input,source:{...input.source,view:{...view,indicator(id,p){const i=view.indicator(id,p);return id==='sales'?{...i,...patch}:i}}}});
  assert.equal(result.indicators[0].state,'incompatible');assert.equal(result.indicators[0].value,null);
 }
 const g=general();g.source.rows[0].periodCells={year:{kind:'value',value:20,unit:'days',provenance:'Wrong unit'}};assert.equal(summary(g).indicators[0].state,'incompatible');
 g.source.rows[0].periodCells=undefined;g.source.resolvePeriodCell=()=>{throw Error('Original resolver failure')};const failure=summary(g);assert.equal(failure.state,'error');blocked(failure);
});

test('published loading/source-error metadata survive while retained numeric values and original cells stay hidden',()=>{
 for(const availability of['loading','source-error']){const input=general(),row=input.source.rows.find(r=>r.id==='sales');
  row.periodCells={year:{kind:'value',value:999,unit:'money',availability,provenance:'Original current source issue',warning:'Original issue warning'}};
  const i=summary(input).indicators[0];assert.equal(i.value,null);assert.equal(i.originalCell,null);assert.equal(i.availability,availability);assert.equal(i.state,availability==='loading'?'loading':'error');assert.ok(i.warnings.includes('Original issue warning'));assert.ok(i.provenance.includes('Original current source issue'));
 }
});
