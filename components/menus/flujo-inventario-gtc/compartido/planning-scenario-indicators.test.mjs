import test from'node:test';import assert from'node:assert/strict';
import * as x from './planning-scenario-indicators.fixtures.mjs';
const {original:base}=await x.capturedIndicators();
const {f,run,commerce,selected,value,near}=x;
const {calculatePlanningFinancialDays}=await import('./planning-financial-days.ts');
const {calculatePlanningCoverageDays}=await import('../../flujo-inventario/compartido/planning-coverage-days.ts');
const {calculateCommercialGmroi}=await import('./intermediate-commercial-gmroi.ts');
const sale=run(base,f.action(f.type('BOTIN'),'100'),'BOTIN100');

test('BOTIN100 retains the F.9.2C.1 flow and recalculates financial indicators in the same candidate',()=>{
 const p=x.flow.flow(sale);assert.equal(p.cost,44.830726516);assert.equal(p.closing,495.492525458);
 for(const id of['financial-days','coverage-days','gmroi','variation']){
  const r=selected(sale,id);assert.notEqual(r.effective.value,null,id);assert.notEqual(r.effective.value,r.original.value,id);
  assert.equal(r.scenarioVersion,sale.version);assert.equal(r.scenarioKey,sale.identity.key);
  assert.ok(r.effective.audit.ids.includes(JSON.stringify(['MUJER','BOTIN'])));
 }
});
test('financial days use compatible YTD cost in MUJER, excluding SLIP ON rather than the commercial total',()=>{
 const r=selected(sale,'financial-days',f.gender('MUJER')).effective;
 const detail=r.audit.detail;assert.equal(r.audit.numerator,856.391790603);
 near(r.audit.denominator,detail.cumulativeCost/360);
 near(r.value,r.audit.numerator/r.audit.denominator);
 assert.ok(!r.audit.ids.includes(JSON.stringify(['MUJER','SLIP ON'])));
 assert.equal(r.partial,true);
 near(x.flow.flow(sale,f.gender('MUJER')).commercialMinusFinancialCost,.021460963);
});
test('coverage excludes closing month and uses twelve future costs with a 360-day year',()=>{
 const before=selected(base,'coverage-days').effective,after=selected(sale,'coverage-days').effective;
 assert.equal(after.audit.detail.windowMonths,12);assert.equal(after.audit.detail.annualDays,360);
 assert.equal(after.audit.detail.excludedClosingMonth,12);
 assert.equal(before.audit.denominator,after.audit.denominator);
 near(after.value,495.492525458/after.audit.denominator);
 assert.deepEqual(sale.indicators.source.horizon,base.indicators.source.horizon);
});
test('December edit legitimately changes June coverage, while every observed historical input stays exactly original',()=>{
 for(const scope of[f.type('BOTIN'),f.gender('MUJER'),f.general]){
  assert.notEqual(value(base,'coverage-days',scope,6),value(sale,'coverage-days',scope,6));
  assert.equal(value(base,'financial-days',scope,6),value(sale,'financial-days',scope,6));
  assert.equal(value(base,'gmroi',scope,6),value(sale,'gmroi',scope,6));
 }
 for(const t of sale.inventory.scopes)assert.deepEqual(t.months.slice(0,9),base.inventory.scopes.find(b=>b.id===t.id).months.slice(0,9));
 assert.deepEqual(sale.originals,base.originals);
});
test('commercial GMROI uses monetary margins, annualization and mean closing stocks on one financial cohort',()=>{
 for(const scope of[f.type('BOTIN'),f.gender('MUJER')]){
  const r=selected(sale,'gmroi',scope).effective;
  near(r.value,r.audit.numerator/r.audit.denominator);
  near(r.audit.numerator,r.audit.detail.cumulativeMargin*12/12);
  near(r.audit.denominator,r.audit.detail.cumulativeStock/12);
  assert.ok(!r.audit.ids.includes(JSON.stringify(['MUJER','SLIP ON'])));
 }
});
test('general accounting GMROI stays pending; original reference and clearly unapproved sensitivity remain separate',()=>{
 const p=selected(sale,'gmroi',f.general);
 assert.notEqual(p.original.value,null);assert.equal(p.effective.value,null);
 assert.equal(p.effective.classification,'pending-policy');
 assert.equal(p.effective.sensitivity.kind,'hold-original-accounting-amount');
 assert.equal(p.effective.sensitivity.approval,'pending');
 assert.equal(p.effective.audit.denominator,p.effective.sensitivity.audit.denominator);assert.notEqual(p.effective.sensitivity.value,null);
 assert.deepEqual(sale.indicators.source.accounting,base.indicators.source.accounting);
 near(p.effective.sensitivity.value,p.effective.sensitivity.audit.numerator/p.effective.sensitivity.audit.denominator);
 assert.equal(value(sale,'gmroi',f.general,11),value(base,'gmroi',f.general,11));
});
test('variation uses original comparable 2025 sales, preserving visible/comparable distinction',()=>{
 const before=selected(base,'variation',f.gender('MUJER')).effective,after=selected(sale,'variation',f.gender('MUJER')).effective;
 assert.equal(after.audit.denominator,before.audit.denominator);
 assert.notEqual(after.audit.numerator,before.audit.numerator);
 assert.ok(after.audit.detail.visibleSales!==after.audit.detail.comparableSales);
 assert.equal(after.audit.detail.referenceState,'available');
 assert.notEqual(after.value,before.value);
});
test('November targets and signed gaps reuse original provisional 30-day methodology; December stays pending',()=>{
 const target=selected(sale,'stock-target',f.type('BOTIN'),{kind:'month',month:11}).effective;
 assert.equal(target.value,44.830726516);
 const gap=selected(sale,'stock-gap',f.type('BOTIN'),{kind:'month',month:11}).effective;
 near(gap.value,target.value-x.flow.flow(sale,f.type('BOTIN'),11).closing);
 assert.ok(gap.value<0);
 for(const id of['stock-target','stock-gap']){
  assert.equal(value(sale,id),null);assert.match(selected(sale,id).effective.reason,/horizonte|diciembre|costo|disponible|posterior/i);
 }
});
test('H2 and annual accumulated ratios reuse December evaluations, and H1 coverage is recalculated from future costs',()=>{
 for(const scope of[f.type('BOTIN'),f.gender('MUJER'),f.general])for(const id of['financial-days','coverage-days','gmroi']){
  for(const period of[2,'year'])assert.equal(selected(sale,id,scope,{kind:'period',period}).effective.value,value(sale,id,scope,12));
  assert.equal(selected(sale,id,scope,{kind:'period',period:1}).effective.value,value(sale,id,scope,6));
 }
});
test('original stock target and financial twelve-month coverage are distinct indicators',()=>{
 assert.equal(value(base,'stock-target'),null);assert.notEqual(value(base,'coverage-days'),null);
 assert.equal(selected(base,'stock-target').effective.audit.detail.targetState,'insufficient-horizon');
});
test('manual zero sale and margin 100 keep supported zero cost and do not invent missing percentages',()=>{
 for(const s of[run(base,f.action(f.type('BOTIN'),'0'),'sale-zero'),run(base,commerce.margin(f.type('BOTIN'),'100'),'cost-zero')]){
  assert.equal(x.flow.flow(s).cost,0);assert.notEqual(value(s,'financial-days'),null);
  assert.notEqual(value(s,'coverage-days'),null);assert.notEqual(value(s,'gmroi'),null);
 }
 assert.equal(x.flow.flow(base,f.type('BOTA')).closing,0);
 const cov=value(base,'coverage-days',f.type('BOTA'));assert.ok(cov===0||cov===null);
});
test('synthetic zero denominators/stocks reuse exact primitive policies rather than new shadow formulas',()=>{
 const rows=Array.from({length:24},(_,i)=>({year:2026+Math.floor(i/12),month:i%12+1,cost:1,closing:0}));
 assert.equal(calculatePlanningCoverageDays(rows,2026,12).value,0);
 assert.equal(calculatePlanningFinancialDays(rows.map(r=>({...r,cost:0})),2026,12).value,null);
 assert.equal(calculatePlanningCoverageDays(rows.map(r=>({...r,cost:0})),2026,12).value,null);
 assert.equal(calculateCommercialGmroi(rows.filter(r=>r.year===2026).map(r=>({...r,margin:0,issues:[],provenance:'Synthetic zero test'})),2026,12).value,null);
});
test('pending Types retain independent commercial and financial availability',()=>{
 for(const scope of[f.type('GUILLERMINA'),f.type('SLIP ON')]){
  for(const id of['financial-days','coverage-days','gmroi'])assert.equal(value(base,id,scope),null);
 }
 const s=run(base,f.action(f.type('SLIP ON'),'0.02'),'SLIP');
 assert.notEqual(s.commerce.months[11].groups.find(g=>g.id===JSON.stringify(['MUJER','SLIP ON'])).sales,null);
 for(const id of['financial-days','coverage-days','gmroi'])assert.equal(value(s,id,f.type('SLIP ON')),null);
});
test('November and consecutive edits preserve determinism and recalculate earlier dependent coverage',()=>{
 const make=()=>run(run(base,f.action(f.type('BOTIN'),'100',11),'Nov'),f.action(f.type('BOTIN'),'120'),'Dec');
 const a=make(),b=make();assert.deepEqual(a.indicators,b.indicators);
 assert.equal(a.indicators.recalculations,2);assert.notEqual(value(a,'coverage-days',f.type('BOTIN'),10),value(base,'coverage-days',f.type('BOTIN'),10));
});
test('macro sales reuse all three explicitly selected policies without independent per-view indicator state',()=>{
 for(const policy of['original-shares','effective-shares','protect-specific']){
  let s=sale;if(policy==='protect-specific')s=run(s,{kind:'protect',month:12,gender:'MUJER',type:'BOTIN',value:true},'protect');
  s=run(s,f.action(f.gender('MUJER'),'800',12,policy),'MUJER');
  for(const id of['financial-days','coverage-days','gmroi'])assert.notEqual(selected(s,id,f.gender('MUJER')).effective,undefined);
  if(policy==='protect-specific')assert.equal(s.commerce.months[11].groups.find(g=>g.id===JSON.stringify(['MUJER','BOTIN'])).sales,100);
 }
 const general=run(base,f.action(f.general,'2400',12,'original-shares'),'general');
 assert.equal(selected(general,'gmroi',f.general).effective.classification,'pending-policy');
});
test('insufficient budget keeps nonviable stocks/ratios pending and exposes new unresolved dependencies',()=>{
 const s=run(base,f.action(f.type('BOTIN'),'10000'),'stress');
 assert.equal(x.flow.flow(s).closing,null);
 for(const id of['financial-days','coverage-days','gmroi'])assert.equal(value(s,id),null);
 const readiness=x.indicators.scenarioIndicatorPublicationReadiness(s);
 assert.equal(readiness.financialPublicationEnabled,false);assert.ok(readiness.newPending.length);
 assert.ok(readiness.unresolvedPolicy.length);
});
test('discard restores the exact controlled applied checkpoint, including indicators',()=>{
 let session=f.draft(commerce.session(base,'controlled-test'),f.type('BOTIN'));
 session=f.op(session,f.action(f.type('BOTIN'),'100'));session=f.checkpoint(session);const applied=session.applied;
 session=f.op(f.draft(session,f.type('ZAPATILLA'),'ZAP'),f.action(f.type('ZAPATILLA'),'600'));
 session=f.success(f.sessions.discardPlanningDraft(session,f.token(session)));
 assert.equal(session.applied,applied);
 assert.deepEqual(session.applied.commercial.indicators,sale.indicators);
});
test('partial and complete restoration retain independent operations and recover original indicators',()=>{
 let s=run(sale,f.action(f.type('ZAPATILLA'),'600'),'ZAP');
 s=run(s,{kind:'restore-operation',operationId:'BOTIN100'},'restore-BOTIN');
 assert.equal(s.commerce.months[11].groups.find(g=>g.id===JSON.stringify(['MUJER','ZAPATILLA'])).sales,600);
 assert.equal(value(s,'gmroi'),value(base,'gmroi'));
 s=run(s,{kind:'restore-all'},'all');assert.deepEqual(s.indicators.points,base.indicators.points);
});
test('cell text checkpoints do not chain financial recalculations across prefixes',()=>{
 const results=[];
 for(const values of[['100'],['','1','10','100']]){
  let session=f.draft(commerce.session(base),f.type('BOTIN'));
  session=f.success(f.editing.beginPlanningScenarioCellEdit(session,f.token(session),{id:'sale',operationId:'sale',scope:f.type('BOTIN'),month:12}));
  for(const value of values)session=f.success(f.editing.updatePlanningScenarioCellText(session,f.token(session),value));
  session=f.success(f.editing.confirmPlanningScenarioCellEdit(session,f.token(session)));results.push(session.draft.candidate.indicators);
 }
 assert.deepEqual(results[0],results[1]);
});
test('read contracts share scenario identity/version, reject stale reads and never recalculate on visual actions',()=>{
 const before=JSON.stringify(sale.indicators),count=sale.indicators.recalculations;
 const contract=x.indicators.scenarioEffectiveViewContract(sale,f.type('BOTIN'));
 assert.equal(contract.scenarioVersion,sale.version);
 assert.ok(contract.indicators.every(p=>p.scenarioVersion===sale.version));
 assert.throws(()=>x.indicators.selectedScenarioIndicator(sale,f.type('BOTIN'),'gmroi',{kind:'month',month:12},{scenarioKey:sale.identity.key,version:0}),/versión/);
 assert.equal(JSON.stringify(sale.indicators),before);assert.equal(sale.indicators.recalculations,count);
});
test('financial publication stays blocked even with calculated commercial, inventory and indicator dependencies',()=>{
 let session=f.draft(commerce.session(base),f.type('BOTIN'));session=f.op(session,f.action(f.type('BOTIN'),'100'));
 const validation=f.publication.validatePlanningScenarioPublication(session,{id:'blocked',token:f.token(session)});
 assert.equal(validation.canPublish,false);assert.ok(validation.issues.some(i=>i.code==='financial-pipeline-pending'));
});
test('original sources/inputs are immutable, no HTTP is introduced and production consumers remain opt-in',()=>{
 const originals=JSON.stringify(base.originals),sources=JSON.stringify(base.indicators.source);
 const fetch=globalThis.fetch;let calls=0;globalThis.fetch=()=>{calls++;throw Error('No HTTP permitted');};
 try{for(const id of['gmroi','coverage-days'])selected(sale,id);assert.equal(calls,0);}finally{globalThis.fetch=fetch;}
 assert.equal(JSON.stringify(base.originals),originals);assert.equal(JSON.stringify(sale.indicators.source),sources);
});
