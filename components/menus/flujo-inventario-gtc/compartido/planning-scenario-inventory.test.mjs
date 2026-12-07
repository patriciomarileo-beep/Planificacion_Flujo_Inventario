import test from 'node:test';
import assert from 'node:assert/strict';
import * as x from './planning-scenario-inventory.fixtures.mjs';
const {f,commerce,run,flow,near,selected}=x;
const {original:base}=await x.capturedInventory();

test('captured BOTIN sale 100 reuses fixed M2, keeps margin and produces the analytical closing without forced allocation',()=>{
  const s=run(base,f.action(f.type('BOTIN'),'100'),'BOTIN');
  const p=flow(s);
  assert.equal(p.opening,540.323251974);assert.equal(p.receipts,0);assert.equal(p.adjustments,0);
  assert.equal(p.cost,44.830726516);near(p.closing,495.492525458);
  assert.equal(p.identity.state,'reconciled');assert.equal(p.continuity.state,'continuous');
  near(flow(s,f.gender('MUJER')).closing,856.391790603);
  near(flow(s,f.general).closing,base.inventory.general.find(r=>r.month===12).closing-11.267455338);
  x.budgets(s);
  assert.deepEqual(s.inventory.changedFinancialGT.map(g=>[g.id,g.month]),[[JSON.stringify(['MUJER','BOTIN']),12]]);
});
test('MUJER December commercial cost gap is exactly excluded SLIP ON, not a stock arithmetic error',()=>{
  const p=flow(base,f.gender('MUJER'));
  assert.equal(p.cost,293.682725566);assert.equal(p.commercialCost,293.704186529);
  near(p.commercialMinusFinancialCost,.021460963);
  assert.ok(p.excluded.some(e=>e.id===JSON.stringify(['MUJER','SLIP ON'])&&e.commercialCost===.021460963));
  assert.equal(p.partial,true);assert.equal(p.identity.state,'reconciled');
  const s=run(base,f.action(f.type('BOTIN'),'100'));
  near(flow(s,f.gender('MUJER')).commercialMinusFinancialCost,.021460963);
});
test('November edit carries closing into December and keeps observed months untouched',()=>{
  const s=run(base,f.action(f.type('BOTIN'),'100',11),'November');
  assert.equal(flow(s,f.type('BOTIN'),11).closing,flow(s).opening);
  for(const a of s.inventory.scopes)assert.deepEqual(a.months.slice(0,9),base.inventory.scopes.find(b=>b.id===a.id).months.slice(0,9));
  x.budgets(s);
});
test('December demand can legitimately change November additional receipts through the existing future coverage policy',()=>{
  const s=run(base,f.action(f.type('BOTIN'),'1400'),'high-December');
  const previous=flow(s,f.type('BOTIN'),11);
  assert.ok(previous.receipts>0);
  assert.equal(flow(s).opening,previous.closing);
  assert.ok(s.inventory.changedFinancialGT.some(g=>g.id===JSON.stringify(['MUJER','BOTIN'])&&g.month===11));
  assert.equal(s.months.find(m=>m.month===11).groups.find(g=>g.id===JSON.stringify(['MUJER','BOTIN'])).delta,'0');
  x.budgets(s);
});
test('extreme captured-context demand respects insufficient budget, shortfall and infeasible rather than clamped stocks',()=>{
  const s=run(base,f.action(f.type('BOTIN'),'10000'),'extreme');
  x.budgets(s);
  assert.ok(s.inventory.distribution.months.some(m=>Number(m.shortfall)>0));
  assert.ok(s.inventory.distribution.months.some(m=>m.rows.some(r=>r.state==='infeasible'&&r.closing===null&&Number(r.candidateClosing)<0)));
  assert.equal(s.inventory.general.find(r=>r.month===12).receipts,base.inventory.general.find(r=>r.month===12).receipts);
  assert.ok(s.inventory.general.find(r=>r.month===12).closing<0);
});
test('joint shortfall has indirect effects on other Types without direct commercial modifications',()=>{
  const s=run(base,f.action(f.type('BOTIN'),'10000'),'shared-budget');
  const indirect=s.inventory.changedFinancialGT.filter(g=>!g.commercialDirect);
  assert.ok(indirect.some(g=>g.id!==JSON.stringify(['MUJER','BOTIN'])));
  for(const a of s.commerce.months)for(const p of a.groups.filter(g=>g.id!==JSON.stringify(['MUJER','BOTIN'])))
    assert.equal(p.costLedger,base.commerce.months.find(m=>m.month===a.month).groups.find(g=>g.id===p.id).costLedger);
  x.budgets(s);
});
for(const policy of ['original-shares','effective-shares','protect-specific'])
for(const scope of [f.gender('MUJER'),f.general])
test('same global flow follows explicit commercial policy '+policy+' / '+scope.kind,()=>{
  let s=run(base,f.action(f.type('BOTIN'),'100'),'type');
  if(policy==='protect-specific')s=run(s,{kind:'protect',month:12,gender:'MUJER',type:'BOTIN',value:true},'protect');
  s=run(s,f.action(scope,scope.kind==='general'?'2400':'800',12,policy),'macro');
  if(policy==='protect-specific')assert.equal(s.commerce.months[11].groups.find(g=>g.id===JSON.stringify(['MUJER','BOTIN'])).sales,100);
  x.budgets(s);
  for(const g of s.inventory.scopes)for(const p of g.months)if(p.closing!==null&&p.cost!==null)assert.equal(p.identity.state,'reconciled');
});
for(const value of ['50','0','100'])
test('Type margin '+value+' updates effective costs and flow; zero derived costs retain explicit manual evidence',()=>{
  const s=run(base,commerce.margin(f.type('BOTIN'),value),'margin');
  assert.equal(s.commerce.months[11].groups.find(g=>g.id===JSON.stringify(['MUJER','BOTIN'])).sales,74.86666799);
  assert.notEqual(flow(s).closing,null);x.budgets(s);
  if(value==='100'){assert.equal(flow(s).cost,0);assert.match(s.inventory.engineCommercialInput.months[11].allocations.find(g=>g.id===JSON.stringify(['MUJER','BOTIN'])).costEvidence.reference,/no observación BigQuery/);}
});
test('reduced sale and explicit zero keep valid zero distinct from pending',()=>{
  for(const value of ['30','0']){
    const s=run(base,f.action(f.type('BOTIN'),value));
    assert.ok(flow(s).closing>flow(base).closing);
    if(value==='0'){assert.equal(flow(s).cost,0);assert.equal(flow(s).availability,'available');}
    x.budgets(s);
  }
});
test('consecutive November and December edits remain deterministic and continuous',()=>{
  const make=()=>run(run(base,f.action(f.type('BOTIN'),'100',11),'Nov'),f.action(f.type('BOTIN'),'120'),'Dec');
  const a=make(),b=make();assert.deepEqual(a,b);
  assert.equal(flow(a,f.type('BOTIN'),11).closing,flow(a).opening);
  assert.equal(a.inventory.recalculations,2);x.budgets(a);
});
test('discard recovers exactly a controlled applied checkpoint, including all inventory and Business dependencies',()=>{
  let session=f.draft(commerce.session(base,'controlled-test'),f.type('BOTIN'));
  session=f.op(session,f.action(f.type('BOTIN'),'100'));session=f.checkpoint(session);
  const applied=session.applied;
  session=f.op(f.draft(session,f.type('ZAPATILLA'),'ZAP'),f.action(f.type('ZAPATILLA'),'600'));
  assert.notDeepEqual(session.draft.candidate.inventory,applied.commercial.inventory);
  session=f.success(f.sessions.discardPlanningDraft(session,f.token(session)));
  assert.equal(session.applied,applied);assert.equal(session.draft,null);
  assert.equal(flow(session.applied.commercial).closing,495.492525458);
});
test('restoring one operation preserves independent edits; restoring all recovers exact originals',()=>{
  let s=run(base,f.action(f.type('BOTIN'),'100'),'BOTIN');
  s=run(s,f.action(f.type('ZAPATILLA'),'600'),'ZAP');
  s=run(s,{kind:'restore-operation',operationId:'BOTIN'},'restore-BOTIN');
  assert.equal(s.commerce.months[11].groups.find(g=>g.id===JSON.stringify(['MUJER','BOTIN'])).sales,74.86666799);
  assert.equal(s.commerce.months[11].groups.find(g=>g.id===JSON.stringify(['MUJER','ZAPATILLA'])).sales,600);
  s=run(s,{kind:'restore-all'},'all');
  assert.deepEqual(s.inventory.scopes,base.inventory.scopes);
  assert.deepEqual(s.inventory.distribution,base.inventory.distribution);
});
test('pending commercial/financial trajectories are not made whole by new inventory results',()=>{
  assert.equal(flow(base,f.type('GUILLERMINA')).closing,null);
  assert.equal(flow(base,f.type('SLIP ON')).closing,null);
  const s=run(base,f.action(f.type('SLIP ON'),'0.02'),'SLIP');
  assert.notEqual(s.commerce.months[11].groups.find(g=>g.id===JSON.stringify(['MUJER','SLIP ON'])).cost,null);
  assert.equal(flow(s,f.type('SLIP ON')).closing,null);
  commerce.reject(base,f.action(f.type('GUILLERMINA'),'10'));
});
test('budget is fixed per month, not transferred from unused October amounts to an insufficient month',()=>{
  const s=run(base,f.action(f.type('BOTIN'),'10000'),'stress');x.budgets(s);
  assert.equal(s.inventory.distribution.months[1].budget,base.inventory.distribution.months[1].budget);
  assert.ok(Number(s.inventory.distribution.months[0].residual)>0);
});
test('all effective inventory still cannot authorize real financial publication',()=>{
  let session=f.draft(commerce.session(base),f.type('BOTIN'));
  session=f.op(session,f.action(f.type('BOTIN'),'100'));
  const validation=f.publication.validatePlanningScenarioPublication(session,{id:'blocked',token:f.token(session)});
  assert.equal(validation.canPublish,false);assert.ok(validation.issues.some(i=>i.code==='financial-pipeline-pending'));
  assert.equal(session.draft.candidate.derived.inventory,null);
  assert.equal(x.inventory.scenarioFinancialIndicatorInput(session.draft.candidate).indicators,'pending-recalculation');
});
test('stale operations and unsupported inventory edits preserve the complete previous scenario atomically',()=>{
  const s=run(base,f.action(f.type('BOTIN'),'100'));
  for(const action of [{kind:'set-receipts',month:12,value:'999'},{kind:'set-closing',month:12,value:'1'}])commerce.reject(s,action,'action');
  assert.equal(base.inventory.recalculations,0);
});
test('no HTTP, original mutations or extra simulations on display-only reads',()=>{
  const before=JSON.stringify(base),old=globalThis.fetch;let calls=0;
  globalThis.fetch=()=>{calls++;throw Error('No HTTP allowed');};
  try{
    const s=run(base,f.action(f.type('BOTIN'),'100'));
    const inv=JSON.stringify(s.inventory);
    for(let i=0;i<5;i++){selected(s);x.inventory.scenarioInventoryBridge(s,12);x.inventory.scenarioFinancialIndicatorInput(s);}
    assert.equal(JSON.stringify(s.inventory),inv);assert.equal(calls,0);
  }finally{globalThis.fetch=old;}
  assert.equal(JSON.stringify(base),before);
});

test('text checkpoints produce identical inventory and do not accept empty input',()=>{
  const outputs=[];
  for(const path of [['100'],['','1','10','100']]){
    let session=f.draft(commerce.session(base),f.type('BOTIN'));
    session=f.success(f.editing.beginPlanningScenarioCellEdit(session,f.token(session),{id:'edit',operationId:'confirmed',scope:f.type('BOTIN'),month:12}));
    for(const text of path)session=f.success(f.editing.updatePlanningScenarioCellText(session,f.token(session),text));
    session=f.success(f.editing.confirmPlanningScenarioCellEdit(session,f.token(session)));outputs.push(session.draft.candidate);
  }
  assert.deepEqual(outputs[0].inventory.scopes,outputs[1].inventory.scopes);
  assert.deepEqual(outputs[0].inventory.distribution,outputs[1].inventory.distribution);
});
test('an explicit zero-cost scenario can change sales without unnecessary inventory allocation or stale commercial indicator input',()=>{
  let s=run(base,commerce.margin(f.type('BOTIN'),'100'),'zero-cost');
  const count=s.inventory.recalculations,opening=flow(s).opening,closing=flow(s).closing;
  s=run(s,f.action(f.type('BOTIN'),'150'),'new-sale');
  assert.equal(s.inventory.recalculations,count);
  assert.equal(flow(s).opening,opening);assert.equal(flow(s).closing,closing);
  assert.equal(selected(s).commercial.effective.sales,150);
  const feed=x.inventory.scenarioFinancialIndicatorInput(s);
  assert.equal(feed.scopes.find(t=>t.id===JSON.stringify(['MUJER','BOTIN'])).months[11].commercial.sales,150);
});
test('bridge distinguishes real residual from grants to financially excluded infeasible groups',()=>{
  const s=run(base,f.action(f.type('BOTIN'),'10000'),'stress-bridge');
  const bridge=x.inventory.scenarioInventoryBridge(s,12);
  assert.ok(Number(bridge.assignedToExcludedGT)>0);
  near(Number(bridge.assignedToCompatibleGT)+Number(bridge.assignedToExcludedGT),Number(bridge.totalAssigned));
});
