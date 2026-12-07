import test from'node:test';import assert from'node:assert/strict';
import * as x from './planning-scenario-indicators.fixtures.mjs';
const {original:base,input,inventoryOriginal,c}=await x.capturedIndicators();
const {createIntermediatePlanningAdapter}=await import('./intermediate-planning-adapter.ts');
const {generalProjectedGmroi}=await import('./general-projected-gmroi.ts');
const {generalCoverageDays}=await import('./planning-coverage-adapter.ts');
const {calculatePlanningFinancialDays}=await import('./planning-financial-days.ts');
const {indicatorPeriods,indicatorKey}=await import('./planning-scenario-indicators-model.ts');
const {f,selected,value,near,run}=x;
const adapter=createIntermediatePlanningAdapter({...c.context.input,commercial:{distribution:inventoryOriginal.originals.commercial,loading:false,error:null},
 replenishment:inventoryOriginal.inventory.originals.distribution,coverageHorizon:base.indicators.source.horizon,now:()=>input.now});
test('all original GT native indicator cells retain exact values, provenance, availability and partiality for all months and periods',()=>{
 for(const t of base.inventory.scopes.filter(t=>t.scope.kind!=='general')){
  const scope={...c.context.context,collection:'__GTC_ALL__',gender:JSON.stringify(t.scope.gender),type:t.scope.kind==='type'?JSON.stringify(t.scope.type):'__GTC_ALL__'};
  const view=adapter.read(scope);
  for(const period of indicatorPeriods())for(const id of['financial-days','coverage-days','gmroi','variation']){
   const expected=view.indicator(id,{...period,year:2026}),actual=selected(base,id,t.scope,period).effective;
   assert.equal(actual.value,expected.value,t.id+'/'+id+'/'+JSON.stringify(period));
   assert.equal(actual.availability,expected.availability);assert.equal(actual.partial,expected.partial);assert.equal(actual.provisional,expected.provisional);
   assert.equal(actual.provenance,expected.provenance);assert.deepEqual(actual.cell,expected.cell);
  }
 }
});
test('original targets/gaps reuse all existing needs states without completing December from auxiliary 2027 costs',()=>{
 for(const t of base.inventory.scopes.filter(t=>t.scope.kind!=='general')){
  const scope={...c.context.context,collection:'__GTC_ALL__',gender:JSON.stringify(t.scope.gender),type:t.scope.kind==='type'?JSON.stringify(t.scope.type):'__GTC_ALL__'};
  const view=adapter.read(scope);
  for(const period of indicatorPeriods()){
   const expected=view.inventoryNeeds({...period,year:2026});
   assert.equal(selected(base,'stock-target',t.scope,period).effective.value,expected.stockTarget.value);
   assert.equal(selected(base,'stock-gap',t.scope,period).effective.value,expected.signedGap.value);
  }
 }
});
test('general original GMROI, coverage and DF equal real productive functions with matched original sources',()=>{
 const ratio={scope:c.context.context,rows:base.inventory.originals.general,history:base.inventory.source.history,commercial:base.originals.totals,
  budget:input.budget,accounting:input.accounting};
 const coverage=generalCoverageDays(ratio),gmroi=generalProjectedGmroi(ratio);
 for(let month=1;month<=12;month++){
  assert.equal(value(base,'gmroi',f.general,month),gmroi[month-1].indicator.value);
  assert.equal(value(base,'coverage-days',f.general,month),coverage[month-1].indicator.value);
  assert.equal(value(base,'financial-days',f.general,month),calculatePlanningFinancialDays(base.inventory.originals.general,2026,month).value);
 }
 near(value(base,'gmroi',f.general),2.231625389257431);
 assert.ok(value(base,'gmroi',f.general)!==value(base,'gmroi',f.gender('MUJER')));
});
test('month 1/H1 and month 2/H2 have distinct identities; no period silently reads a monthly record',()=>{
 const keys=base.indicators.points.map(p=>p.key);assert.equal(new Set(keys).size,keys.length);
 assert.notEqual(indicatorKey(f.type('BOTIN'),'gmroi',{kind:'month',month:1}),indicatorKey(f.type('BOTIN'),'gmroi',{kind:'period',period:1}));
});
test('F.9.2C.1 inventory, businesses, stocks, receipts and historical data are lossless after indicator preparation',()=>{
 assert.deepEqual(base.inventory,inventoryOriginal.inventory);assert.deepEqual(base.commerce,inventoryOriginal.commerce);
 assert.deepEqual(base.businessDistribution,inventoryOriginal.businessDistribution);assert.deepEqual(base.originals,inventoryOriginal.originals);
 assert.equal(inventoryOriginal.indicators,undefined);
});
for(const [label,change]of[
 ['scenario key',i=>i.expectedScenarioKey='other'],['inventory source',i=>i.expectedInventorySourceIdentity='other'],
 ['accounting revision',i=>i.accounting.cacheVersion='{"toolbox":"other"}'],['budget revision',i=>i.budget.cacheVersion='{"toolbox":"other"}'],
 ['reference year',i=>i.reference.year=2024],['accounting context',i=>i.accounting.brand='OTHER'],['catalog context',i=>i.catalog.brand='OTHER']
])test('source rejects incompatible '+label+' atomically',async()=>{
 const altered=structuredClone(input);change(altered);
 await assert.rejects(x.attachPlanningScenarioIndicators(inventoryOriginal,altered));
 assert.equal(inventoryOriginal.indicators,undefined);
});
test('absent auxiliary budget is a legitimate pending coverage, not a borrowed 2027 source or zero horizon',async()=>{
 const s=await x.attachPlanningScenarioIndicators(inventoryOriginal,{...input,budget:null});
 assert.equal(value(s,'coverage-days'),null);
 assert.equal(value(s,'coverage-days',f.general),null);
 assert.notEqual(value(s,'gmroi',f.general),null);
});
test('missing or duplicate auxiliary months are not silently completed',async()=>{
 for(const mode of['missing','duplicate']){
  const altered=structuredClone(input);
  if(mode==='missing')altered.budget.rows=altered.budget.rows.filter(r=>r.month!==2);
  else altered.budget.rows.push({...altered.budget.rows.find(r=>r.month===2)});
  const s=await x.attachPlanningScenarioIndicators(inventoryOriginal,altered);
  assert.equal(value(s,'coverage-days'),null);assert.equal(value(s,'coverage-days',f.general),null);
 }
});
test('absent accounting stays unknown, with no substitution by commercial margin',async()=>{
 const s=await x.attachPlanningScenarioIndicators(inventoryOriginal,{...input,accounting:null});
 assert.equal(value(s,'gmroi',f.general),null);assert.notEqual(value(s,'gmroi'),null);
 const modified=run(s,f.action(f.type('BOTIN'),'100'));
 assert.equal(selected(modified,'gmroi',f.general).effective.sensitivity.value,null);
});
test('reference unknown, absent BOTA reference and GUILLERMINA unevaluated states stay differentiated',()=>{
 const bota=selected(base,'variation',f.type('BOTA')).effective;
 assert.equal(bota.value,null);assert.equal(bota.audit.detail.referenceState,'absent');
 const unknown=selected(base,'variation',f.type('GUILLERMINA')).effective;
 assert.equal(unknown.value,null);
 assert.notEqual(unknown.audit.detail.referenceState,'absent');
 const zapato=selected(base,'variation',f.type('ZAPATO'),{kind:'month',month:11}).effective;
 assert.ok(zapato.audit.denominator>0&&zapato.audit.denominator<1);
});
test('unmodified and protection-only operations do not calculate separate financial state',()=>{
 let s=run(base,f.action(f.type('BOTIN'),'100'),'sale');const count=s.indicators.recalculations;
 s=run(s,{kind:'protect',month:12,gender:'MUJER',type:'BOTIN',value:true},'protect');
 assert.equal(s.indicators.recalculations,count);
});
