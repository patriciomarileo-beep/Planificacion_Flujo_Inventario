import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as x from './planning-scenario-inventory.fixtures.mjs';
const {original:base,input,businessOriginal,b}=await x.capturedInventory();
const {f,run,flow,near}=x;
const {simulateJointReplenishment}=await import('./intermediate-replenishment.ts');
const {selectedReplenishment}=await import('./intermediate-replenishment-presentation.ts');
const {inventoryUnits,inventoryMoney}=await import('./inventory-distribution-money.ts');

test('unmodified joint distribution is exactly the original existing engine, including budgets, shortfalls and provisional targets',()=>{
  const original=simulateJointReplenishment(input.snapshot,b.input.commercial,input.anchor,{scenario:'base-september',allocationPolicy:'future-coverage',now:input.now});
  assert.deepEqual(base.inventory.distribution,original);
  assert.deepEqual(base.commerce,businessOriginal.commerce);assert.deepEqual(base.businessDistribution,businessOriginal.businessDistribution);
});
test('all projected Type and Gender financial flows equal the original shared engine rather than commercial-only subtotals',()=>{
  for(const t of base.inventory.scopes.filter(t=>t.scope.kind!=='general'))for(const month of [10,11,12]){
    const scope={...b.input.context,collection:'__GTC_ALL__',gender:JSON.stringify(t.scope.gender),type:t.scope.kind==='type'?JSON.stringify(t.scope.type):'__GTC_ALL__'};
    const p=selectedReplenishment(base.inventory.originals.distribution,scope,month);
    for(const key of ['opening','receipts','adjustments','cost','closing'])assert.equal(flow(base,t.scope,month)[key],p[key],t.id+'/'+key+'/'+month);
    assert.equal(flow(base,t.scope,month).partial,p.partial);
  }
});
test('original January–September cells and provenance remain lossless in every GT scope',()=>{
  for(const t of base.inventory.scopes.filter(t=>t.scope.kind!=='general')){
    const view=input.readScope({...b.input.context,collection:'__GTC_ALL__',gender:JSON.stringify(t.scope.gender),type:t.scope.kind==='type'?JSON.stringify(t.scope.type):'__GTC_ALL__'});
    for(let i=0;i<9;i++)for(const key of ['opening','receipts','adjustments','cost','closing']){
      const cell=view.rows.find(r=>r.id===key).cells[i];
      if(key!=='cost')assert.equal(t.months[i][key],cell.value??null);
      else {const records=input.snapshot.study.reconstruction.rows.filter(r=>r.month===i+1&&t.months[i].financialIds.includes(r.groupId));
        const cost=records.length?Number(inventoryMoney(records.reduce((n,r)=>n+inventoryUnits(r.observedCost,9),0n),9)):null;
        assert.equal(t.months[i].cost,cost);}
      assert.deepEqual(t.months[i].originalCells[key],cell);
    }
  }
});
test('general base reproduces original M2 ledger and December closing, preserving source precision',()=>{
  near(flow(base,f.general).closing,3786.324085644025);
  for(const row of base.inventory.general.filter(r=>r.month>9)){
    const mean=base.inventory.source.forecast.months.find(m=>m.month===row.month);
    assert.equal(row.receipts,mean.value);
    assert.equal(row.adjustments,0);
    assert.equal(row.closing,row.opening+row.receipts-row.cost);
  }
  near(Number(base.inventory.distribution.months.reduce((a,m)=>a+inventoryUnits(m.budget,9),0n))/1e9,1344.820741183);
});
test('all ledger minimum/additional grants and residual exactly conserve the shared budget without double counting',()=>{
  for(const m of base.inventory.distribution.months){
    const q=v=>inventoryUnits(v,9),sum=field=>m.rows.filter(r=>r[field]!==null).reduce((s,r)=>s+q(r[field]),0n);
    assert.equal(q(m.budget),q(m.assigned)+q(m.residual));assert.equal(sum('receipts'),q(m.assigned));
    assert.equal(q(m.assigned),q(m.minimumAssigned)+q(m.additionalAssigned));
  }
});
test('bridge explains original and effective general versus compatible GT stock without inventing assignments',()=>{
  for(const scenario of [base,run(base,f.action(f.type('BOTIN'),'100'))])for(const month of [10,11,12]){
    const bridge=x.inventory.scenarioInventoryBridge(scenario,month);
    assert.ok(Math.abs(bridge.floatingResidual)<=bridge.tolerance);
    assert.equal(bridge.budgetResidual,scenario.inventory.distribution.months.find(m=>m.month===month).residual);
    assert.ok(bridge.excluded.length);
  }
});
test('H1 stays exact and stock periods use opening/closing boundary months, never sums of balances',()=>{
  const s=run(base,f.action(f.type('BOTIN'),'100'));
  for(const t of s.inventory.scopes)for(const period of [1,2,'year']){
    const a=x.inventory.selectedScenarioInventory(s,t.scope,{kind:'period',period});
    const b=x.inventory.selectedScenarioInventory(base,t.scope,{kind:'period',period});
    if(period===1)assert.deepEqual(a.fields,b.fields);
    if(period!=='1'){assert.equal(a.fields.closing.value,flow(s,t.scope,period===1?6:12).closing);}
  }
  near(x.inventory.selectedScenarioInventory(s,f.type('BOTIN'),{kind:'period',period:'year'}).fields.closing.value,495.492525458);
  assert.equal(x.inventory.selectedScenarioInventory(s,f.type('GUILLERMINA'),{kind:'period',period:'year'}).fields.receipts.value,null);
});
for(const [label,change] of [
 ['wrong key',i=>i.expectedScenarioKey='other'],['wrong commerce',i=>i.expectedCommercialSourceIdentity='other'],
 ['wrong snapshot revision',i=>i.snapshot.revision='other'],['wrong financial source',i=>i.sourceModifiedAt='2025-01-01T00:00:00Z'],
 ['wrong anchor revision',i=>i.anchor.historyVersion='other'],['changed original M2 amount',i=>i.anchor.months[1].value+=1],
 ['implicit budget policy',i=>delete i.policy],['unsupported budget policy',i=>i.policy='grow-with-sales']
])test('source refuses '+label+' without mutating the commercial original',async()=>{
  const candidate=x.cloneInput(input);change(candidate);
  await assert.rejects(x.attachPlanningScenarioInventory(businessOriginal,candidate));
  assert.equal(businessOriginal.inventory,undefined);
});
test('source inputs, source history and original financial reconstruction remain immutable',async()=>{
  const bytes=JSON.stringify({snapshot:input.snapshot,history:input.history,anchor:input.anchor});
  const s=run(base,f.action(f.type('BOTIN'),'100'));
  assert.equal(JSON.stringify({snapshot:input.snapshot,history:input.history,anchor:input.anchor}),bytes);
  assert.deepEqual(s.inventory.source,base.inventory.source);
});
test('financial indicator contract shares identity, carries both universes and leaves all indicators unavailable',()=>{
  const s=run(base,f.action(f.type('BOTIN'),'100')),feed=x.inventory.scenarioFinancialIndicatorInput(s);
  assert.equal(feed.scenarioKey,s.identity.key);assert.equal(feed.scenarioVersion,s.version);
  assert.equal(feed.effectiveAccountingMargin,null);assert.equal(feed.financialComplete,false);
  const mujer=feed.scopes.find(t=>t.id===JSON.stringify(['MUJER',null])).months[11];
  near(mujer.commercial.cost-mujer.flow.cost,.021460963);
  assert.ok(feed.affected.length);
});
test('inventory integration is opt-in and all productive files and publication protection stay disconnected',()=>{
  assert.equal(businessOriginal.inventory,undefined);
  const old=run(businessOriginal,f.action(f.type('BOTIN'),'100'));
  assert.equal(old.inventory,undefined);
  const publication=readFileSync(new URL('./planning-scenario-publication.ts',import.meta.url),'utf8');
  assert.match(publication,/session.domain === 'shadow'/);
  assert.match(publication,/financial-pipeline-pending/);
});
test('protecting an already edited amount has no inventory simulation; no-op sales keep the same cost fingerprint',()=>{
  let s=run(base,f.action(f.type('BOTIN'),'100'),'sale');const count=s.inventory.recalculations;
  s=run(s,{kind:'protect',month:12,gender:'MUJER',type:'BOTIN',value:true},'protection');
  assert.equal(s.inventory.recalculations,count);
  s=run(s,f.action(f.type('BOTIN'),'100'),'no-change');
  assert.equal(s.inventory.recalculations,count);
});

test('genuinely missing M2 references remain pending; they do not borrow the known month or substitute a zero',async()=>{
  const i=x.cloneInput(input);
  i.history=i.history.filter(r=>!(r.year===2024&&r.month===11));
  const {historicalMeanReceiptProjection}=await import('./general-receipt-forecast.ts');
  const {connectEstimatedReceiptAnchor}=await import('./intermediate-receipt-anchor.ts');
  const forecast=historicalMeanReceiptProjection(b.input.context,i.history,{ready:true,historyVersion:i.historyVersion,sourceModifiedAt:i.sourceModifiedAt});
  i.anchor=connectEstimatedReceiptAnchor(i.anchor,forecast);
  const s=await x.attachPlanningScenarioInventory(businessOriginal,i);
  assert.equal(s.inventory.distribution.months[1].budget,null);
  assert.equal(flow(s,f.general,11).receipts,null);
  assert.equal(flow(s,f.general,12).opening,null);
  assert.equal(flow(s,f.type('BOTIN'),11).closing,null);
  assert.notEqual(s.identity.key,base.identity.key);
});
test('missing general September published stock preserves a pending general path without erasing the compatible GT stocks',async()=>{
  const i=x.cloneInput(input);i.history=i.history.filter(r=>r.year!==2026||r.month!==9);
  const s=await x.attachPlanningScenarioInventory(businessOriginal,i);
  assert.equal(flow(s,f.general,10).opening,null);assert.equal(flow(s,f.general).closing,null);
  assert.notEqual(flow(s,f.type('BOTIN')).closing,null);
});
test('a different original scope reader cannot contaminate a valid inventory source',async()=>{
  const i=x.cloneInput(input),reader=i.readScope;
  i.readScope=scope=>({...reader(scope),scope:{...scope,brand:'OTHER'}});
  await assert.rejects(x.attachPlanningScenarioInventory(businessOriginal,i),/otro contexto/);
});

test('general history from another context cannot share a revision and contaminate opening stock',async()=>{
  const i=x.cloneInput(input);i.history.find(r=>r.year===2026&&r.month===9).closing+=1;
  await assert.rejects(x.attachPlanningScenarioInventory(businessOriginal,i),/mismo contexto/);
});
test('duplicate original general history is rejected instead of choosing an arbitrary source record',async()=>{
  const i=x.cloneInput(input);i.history.push({...i.history.find(r=>r.year===2026&&r.month===9)});
  await assert.rejects(x.attachPlanningScenarioInventory(businessOriginal,i),/duplicado/);
});
