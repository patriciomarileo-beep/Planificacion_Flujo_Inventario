import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync}from'node:fs';
import {capturedBusiness,syntheticBusiness,zeroDecember,shiftBusiness,commerce,f,businesses,selected,allChecks}from'./planning-scenario-business.fixtures.mjs';
const real=await capturedBusiness(),base=real.original;
const {selectedIntermediateBusinesses}=await import('./intermediate-business-distribution.ts');
const {observedPlanningHistory}=await import('./observed-inventory-planning.ts');
const {v2CommercialBusinessValues}=await import('../../../../lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales-v2.ts');
const {attributeBusinessProportions}=await import('./intermediate-business-proportions.ts');
const scopeFilter=scope=>({...real.input.context,collection:'__GTC_ALL__',gender:scope.kind==='general'?'__GTC_ALL__':JSON.stringify(scope.gender),
  type:scope.kind==='type'?JSON.stringify(scope.type):'__GTC_ALL__'});
const scopes=base.businessDistribution.scopes.filter(s=>s.id!=='general').map(s=>s.type===null?f.gender(s.gender):f.type(s.type,s.gender));

test('shared kernel preserves null, backed zero and full original floating-point products',()=>{
  assert.deepEqual(attributeBusinessProportions(null,10,[0.1,0.9]),[null,null]);
  assert.deepEqual(attributeBusinessProportions(0,0,[null,null]),[0,0]);
  assert.deepEqual(attributeBusinessProportions(100,200,[0.1234567890123456,0.8765432109876544]),[100*0.1234567890123456,100*0.8765432109876544]);
});
test('unmodified original matrix retains all 300 F.7.2A golden values exactly after the shared-kernel extraction',()=>{
  const expected=JSON.parse(readFileSync(new URL('./intermediate-business-distribution.fixture.json',import.meta.url),'utf8'));
  assert.equal(expected.rows.length,300);
  for(const[month,gender,type,business,sales,cost,margin]of expected.rows){
    const row=base.businessDistribution.originalMatrix.months.find(m=>m.month===month).rows.find(r=>r.gender===gender&&r.type===type&&r.business===business);
    assert.equal(row.sales,sales);assert.equal(row.cost,cost);assert.equal(row.margin,margin);
  }
});
test('all Type and Gender projected disclosures retain the original F.7.2 monetary results and margins',()=>{
  for(const scope of scopes)for(const month of[10,11,12]){
    const original=selectedIntermediateBusinesses(base.businessDistribution.originalMatrix,scopeFilter(scope),month);
    const rows=selected(base,scope,month);
    for(const row of rows.businesses.filter(b=>b.projectionMapped)){
      const expected=original.businesses.find(b=>b.business===row.projectionBusiness);
      assert.equal(row.effective.sales,expected?.sales??null);assert.equal(row.effective.cost,expected?.cost??null);assert.equal(row.effective.margin,expected?.margin??null);
    }
  }
});
test('all observed January–September business values reuse the original historical reader, including negative values and pending records',()=>{
  let negative=0;
  for(const scope of scopes)for(const b of selected(base,scope,1).businesses){
    const history=observedPlanningHistory(real.snapshot,scopeFilter(scope),b.originalName);
    for(let month=1;month<=9;month++){
      const actual=selected(base,scope,month).businesses.find(r=>r.id===b.id).effective,expected=history.rows[month-1];
      assert.equal(actual.sales,expected.sales);assert.equal(actual.cost,expected.cost);assert.equal(actual.margin,expected.margin);
      if(actual.sales<0||actual.cost<0)negative++;
      assert.equal(actual.source,'observed');
    }
  }
  assert.ok(negative>0,'Captured observed records include signed net movements; they must not be clipped.');
});
test('general disclosures retain official original values, source names and independent costs',()=>{
  const official=v2CommercialBusinessValues(real.input.totals,real.input.businesses);
  for(const month of[1,9,10,11,12])for(const b of selected(base,f.general,month).businesses){
    assert.equal(b.effective.sales,official.sales.find(r=>r.businessDetail===b.originalName).months['2026-'+month].value);
    assert.equal(b.effective.cost,official.costs.find(r=>r.businessDetail===b.originalName).months['2026-'+month].value);
    assert.equal(b.effective.source,'official');
  }
});
test('H1 is exactly unchanged after projected edits; complete H2/year use monetary margins and incomplete originals stay pending',()=>{
  const s=commerce.run(base,f.action(f.type('BOTIN'),'100'));
  for(const scope of[f.general,...scopes])for(const period of[1,2,'year']){
    const a=businesses.selectedScenarioBusinesses(base,scope,{kind:'period',period}),b=businesses.selectedScenarioBusinesses(s,scope,{kind:'period',period});
    for(const row of b.businesses){
      const prior=a.businesses.find(r=>r.id===row.id);
      if(period===1)assert.deepEqual(row.effective,prior.effective);
      if(row.effective.sales!==null&&row.effective.cost!==null&&row.effective.margin!==null&&scope.kind!=='general'&&scope.type==='BOTIN'&&period!==1&&row.effective.source==='effective')
        assert.equal(row.effective.margin,(1-row.effective.cost/row.effective.sales)*100);
      if(prior.effective.sales===null)assert.equal(row.effective.sales,null);
      if(prior.effective.cost===null)assert.equal(row.effective.cost,null);
    }
  }
  assert.ok(businesses.selectedScenarioBusinesses(s,f.general,{kind:'period',period:'year'}).businesses.every(b=>b.effective.cost!==null));
});
test('shared BRICK label/order retains original historical name and keys',()=>{
  for(const scope of[f.general,f.gender('MUJER'),f.type('BOTIN')]){
    const rows=selected(base,scope).businesses;
    assert.deepEqual(rows.map(r=>r.label),['BRICK & LIFE','ECOMMERCE','MARKETPLACE','WHOLESALE']);
    const brick=rows[0];assert.equal(brick.id,JSON.stringify(brick.originalName));
    if(scope.kind!=='general')assert.equal(brick.originalName,'BRICK & MORTAR');
  }
});
for(const field of['sales','cost'])test('synthetic zero share stays a backed zero for '+field,async()=>{
  const {original:s}=await syntheticBusiness(input=>shiftBusiness(input,field,false));
  const b=commerce.run(s,f.action(f.type('BOTIN'),'100'));
  const row=selected(b).businesses.find(r=>r.originalShares[field]===0);
  assert.ok(row);assert.equal(row.effective[field],0);allChecks(b);
});
test('synthetic zero denominator cannot create uniform shares for a new positive scenario amount',async()=>{
  const {original:s}=await syntheticBusiness(zeroDecember);
  let b=commerce.run(s,commerce.margin(f.type('BOTIN'),'50'));
  b=commerce.run(b,f.action(f.type('BOTIN'),'100'));
  assert.ok(selected(b).businesses.every(r=>r.effective.sales===null&&r.effective.cost===null));
  assert.ok(selected(b,f.general).businesses.every(r=>r.effective.sales===null));
  assert.ok(selected(b).businesses.every(r=>r.effective.reason.includes('participación')||r.effective.reason.includes('denominador')));
});
for(const field of['sales','cost'])test('synthetic signed future business '+field+' remains pending instead of normalizing signs',async()=>{
  const {original:s}=await syntheticBusiness(input=>shiftBusiness(input,field,true));
  const b=commerce.run(s,f.action(f.type('BOTIN'),'100'));
  assert.ok(selected(b).businesses.every(r=>r.effective[field]===null));
  const other=field==='sales'?'cost':'sales';
  assert.ok(selected(b).businesses.some(r=>r.effective[other]!==null));
});
test('new or unknown businesses are dynamic and retained rather than hardcoded away',async()=>{
  const {original:s}=await syntheticBusiness(input=>{
    const scenario=input.businesses.scenarios.find(s=>s.scenario==='2026FR'),first=scenario.businessDetails[0],extra=structuredClone(first);
    extra.name='NEW BUSINESS TEST';
    for(const p of extra.months)if(p.month!==12){p.sales=0;p.totalSales=0;p.cost=0;p.realCost=null;p.records=0;p.salesRecords=0;p.realRecords=0;p.nullRecords=0;p.nullCostRecords=0;}
    const target=first.months.find(m=>m.month===12);target.sales=0;target.totalSales=0;target.cost=0;target.records=0;target.salesRecords=0;target.realRecords=0;
    scenario.businessDetails.push(extra);
  });
  const b=commerce.run(s,f.action(f.type('BOTIN'),'100'));
  assert.ok(selected(b).businesses.some(r=>r.label==='NEW BUSINESS TEST'&&r.effective.sales>0));allChecks(b);
});
test('source setup rejects context, source identity, historical revision and missing official detail',async()=>{
  await assert.rejects(()=>real.businessInput&&import('./planning-scenario-business-source.ts').then(m=>m.attachPlanningScenarioBusinesses(real.commercialOriginal,{...real.businessInput,expectedScenarioKey:'other'})));
  const bad=structuredClone(real.snapshot);bad.revision='wrong';
  const {attachPlanningScenarioBusinesses}=await import('./planning-scenario-business-source.ts');
  await assert.rejects(()=>attachPlanningScenarioBusinesses(real.commercialOriginal,{...real.businessInput,snapshot:bad}));
  await assert.rejects(()=>attachPlanningScenarioBusinesses(real.commercialOriginal,{...real.businessInput,expectedCommercialSourceIdentity:'other'}));
  const missing=structuredClone(real.commercialOriginal);missing.originals.businesses=null;
  await assert.rejects(()=>attachPlanningScenarioBusinesses(missing,real.businessInput));
});
test('original material mismatch or duplicates never gain valid coefficients in the shadow path',async()=>{
  for(const mutate of[
    input=>{input.businesses.scenarios.find(s=>s.scenario==='2026FR').businessDetails[0].months.find(m=>m.month===12).sales+=1;},
    input=>{const d=input.businesses.scenarios.find(s=>s.scenario==='2026FR').businessDetails;d.push(structuredClone(d[0]));}
  ]){
    let prepared;try {prepared=await syntheticBusiness(mutate);}catch(error){assert.match(error.message,/Negocio|comercial|original|incomp|fuente|contexto|revisi|duplic/i);continue;}
    assert.ok(selected(prepared.original).businesses.every(r=>r.effective.sales===null||r.effective.cost===null));
  }
});
test('source assembly and scenario edits never mutate caller originals or historical evidence',()=>{
  const raw=JSON.stringify(real.input.businesses),snap=JSON.stringify(real.snapshot),original=JSON.stringify(base);
  const s=commerce.run(base,f.action(f.type('BOTIN'),'100'));
  commerce.run(s,{kind:'restore-all'});
  assert.equal(JSON.stringify(real.input.businesses),raw);assert.equal(JSON.stringify(real.snapshot),snap);assert.equal(JSON.stringify(base),original);
});

test('synthetic backed zero GT can use valid general shares while its declared original residual remains fixed',async()=>{
  const {original:s}=await syntheticBusiness(input=>{
    const m=input.commercial.months.find(m=>m.month===12),g=m.allocations.find(g=>g.gender==='MUJER'&&g.type==='BOTIN');
    m.unassignedSales=g.sales;m.unassignedCost=g.cost;g.sales='0';g.cost='0';
  });
  const declared=s.businessDistribution.originalMatrix.months.find(m=>m.month===12).source;
  let b=commerce.run(s,commerce.margin(f.type('BOTIN'),'50'));
  b=commerce.run(b,f.action(f.type('BOTIN'),'100'));
  allChecks(b);
  assert.ok(selected(b).businesses.every(row=>row.effective.sales!==null&&row.effective.cost!==null));
  assert.equal(b.businessDistribution.originalMatrix.months.find(m=>m.month===12).source.unassignedSales,declared.unassignedSales);
  assert.equal(b.commerce.months[11].unassignedSales,s.commerce.months[11].unassignedSales);
});
