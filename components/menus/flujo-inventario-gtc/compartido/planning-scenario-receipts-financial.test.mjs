import test from'node:test';import assert from'node:assert/strict';
import * as x from'./planning-scenario-indicators.fixtures.mjs';
const {applyPlanningScenario}=await import('./planning-scenario-operations.ts');
const {selectedScenarioReceipts:R}=await import('./planning-scenario-receipts-presentation.ts');
const {scenarioInventoryBridge}=await import('./planning-scenario-inventory-periods.ts');
const {calculatePlanningReceiptsFromFinancialDays}=await import('../../flujo-inventario/compartido/planning-financial-days.ts');
const {freezeScenario}=await import('./planning-scenario-model.ts');
const {original:base}=await x.capturedIndicators(),{f,run}=x,scope=f.type('BOTIN'),woman=f.gender('MUJER');
const assign=(sc=scope,value='100',month=12)=>({kind:'set-receipt-assignment',scope:sc,value,month,policy:'preserve-manual',semantics:'total'});
const budget=(value,month=12)=>({kind:'set-receipt-budget',value,month,policy:'preserve-manual'});
const days=(sc,value,month=12)=>({kind:'set-receipts-from-financial-days',scope:sc,value,month,policy:'preserve-manual'});
const reject=(s,action,code)=>{const r=applyPlanningScenario(s,{id:'reject-'+s.version,scenarioKey:s.identity.key,expectedVersion:s.version,action});
 assert.equal(r.ok,false);assert.equal(r.scenario,s);if(code)assert.equal(r.code,code,r.reason);return r;};
const near=(a,b,tol=1e-9)=>assert.ok(a!==null&&b!==null&&Math.abs(a-b)<=tol,a+' vs '+b);
const candidate=run(base,assign(),'income');
test('manual income candidate updates the existing inventory and indicator chains with one version',()=>{
 assert.equal(candidate.inventory.recalculations,base.inventory.recalculations+1);
 for(const id of['financial-days','coverage-days','gmroi']){
  const before=x.selected(base,id).effective,after=x.selected(candidate,id);
  assert.notEqual(after.effective.value,before.value);assert.notEqual(after.effective.value,null);
  assert.equal(after.scenarioVersion,candidate.version);assert.equal(after.scenarioKey,candidate.identity.key);
 }
 assert.equal(x.value(candidate,'variation'),x.value(base,'variation'));
 assert.equal(candidate.indicators.recalculations,base.indicators.recalculations+1);
});
test('cash attribution leaves General values unchanged while Type/Gender ratios use higher stocks',()=>{
 for(const id of['financial-days','coverage-days','gmroi','variation'])
  assert.equal(x.selected(candidate,id,f.general).effective.value,x.selected(base,id,f.general).effective.value);
 assert.notEqual(x.selected(candidate,'financial-days',woman).effective.value,x.selected(base,'financial-days',woman).effective.value);
 assert.equal(x.flow.flow(candidate).closing,606.759980796);
 assert.equal(x.flow.flow(candidate,f.general).closing,x.flow.flow(base,f.general).closing);
});
test('manual budget affects General stock and preserves accounting policy pending/sensitivity',()=>{
 const s=run(base,budget('700'),'budget');
 assert.notEqual(x.flow.flow(s,f.general).closing,x.flow.flow(base,f.general).closing);
 assert.equal(x.selected(s,'gmroi',f.general).effective.value,null);
 assert.equal(x.selected(s,'gmroi',f.general).effective.classification,'pending-policy');
 assert.notEqual(x.selected(s,'financial-days',f.general).effective.value,x.selected(base,'financial-days',f.general).effective.value);
});
test('income does not alter future cost inputs; coverage changes through numerator only',()=>{
 const before=x.selected(base,'coverage-days').effective,after=x.selected(candidate,'coverage-days').effective;
 assert.equal(before.audit.denominator,after.audit.denominator);assert.equal(after.audit.numerator,606.759980796);
 assert.deepEqual(candidate.indicators.source.horizon,base.indicators.source.horizon);
 assert.equal(x.selected(candidate,'stock-target').effective.value,null);assert.equal(x.selected(candidate,'stock-gap').effective.value,null);
});
test('general/GT bridge accounts for attribution change without forcing stocks to sum',()=>{
 const a=scenarioInventoryBridge(base,12),b=scenarioInventoryBridge(candidate,12);
 near(b.difference.receipts,a.difference.receipts-100);
 near(b.difference.closing,a.difference.closing-100);
 near(b.floatingResidual,0);assert.equal(b.budgetResidual,'387.713305916');
});
test('partial financial cohort still excludes commercial-only SLIP ON and pending GUILLERMINA',()=>{
 const flow=x.flow.flow(candidate,woman);
 near(flow.commercialMinusFinancialCost,.021460963);
 assert.ok(flow.excluded.some(p=>p.id===JSON.stringify(['MUJER','SLIP ON'])));
 assert.equal(x.flow.flow(candidate,f.type('GUILLERMINA')).closing,null);
 assert.equal(x.flow.flow(candidate,f.type('SLIP ON')).closing,null);
});
for(const sc of[scope,f.general])
test('DF inverse delegates to compatible receipt operation and reaches existing indicator '+sc.kind,()=>{
 const target=x.selected(base,'financial-days',sc).effective.value+30;
 const s=run(base,days(sc,String(target)),'df-'+sc.kind);
 near(x.selected(s,'financial-days',sc).effective.value,target,1e-8);
 const view=R(s,sc,{kind:'month',month:12});assert.equal(view.derivation.targetDays,target);
 assert.ok(view.derivation.formula.includes('calculatePlanningReceiptsFromFinancialDays'));
 if(sc.kind==='general')assert.notEqual(view.budget.manual,null);
 else {assert.notEqual(view.assignment.target,null);assert.equal(view.budget.manual,null);assert.equal(view.budget.effective,'487.713305916');}
});
test('DF inverse uses published historical precision of the same indicator, not an enlarged tolerance',()=>{
 const p=x.selected(base,'financial-days').effective,target=p.value+100/p.audit.denominator;
 const s=run(base,days(scope,String(target)),'df-100');
 assert.equal(x.flow.flow(s).receipts,100);assert.equal(x.flow.flow(s).closing,606.759980796);
 near(s.inventory.receiptPlan.derivations[0].dailyCost,p.audit.denominator,1e-14);
});
test('DF target below zero-income minimum or over fixed Type budget is rejected',()=>{
 reject(base,days(scope,'0'),'financial-days-target');
 reject(base,days(scope,'1000'),'receipt-budget-conflict');
});
test('DF inverse for changing/partial Gender cohorts stays blocked rather than inventing a subtotal inverse',()=>{
 reject(base,days(woman,'200'),'financial-days-universe');
});
test('synthetic missing denominator, wrong cohort and invalid days are controlled rejections',()=>{
 for(const mutation of['denominator','cohort']){
  const copy=structuredClone(base),p=copy.indicators.points.find(p=>p.id==='financial-days'&&p.scope.kind==='type'&&p.scope.gender==='MUJER'&&p.scope.type==='BOTIN'&&p.period.kind==='month'&&p.period.month===12);
  if(mutation==='denominator')p.audit.denominator=0;else p.audit.ids=['different cohort'];
  reject(freezeScenario(copy),days(scope,'200'),'financial-days-universe');
 }
 for(const value of['-1','Infinity','NaN',''])reject(base,days(scope,value),'financial-days-target');
});
test('financial-days editor uses checkpoints; field is an indirect income objective, never direct stock',()=>{
 const draft=f.draft(x.commerce.session(base),scope,'df-draft');
 let s=f.success(f.editing.beginPlanningScenarioCellEdit(draft,f.token(draft),{id:'df',operationId:'df',field:'financial-days-target',scope,month:12,receiptPolicy:'preserve-manual'}));
 for(const value of['','1','10','200'])s=f.success(f.editing.updatePlanningScenarioCellText(s,f.token(s),value));
 s=f.success(f.editing.confirmPlanningScenarioCellEdit(s,f.token(s)));
 near(x.selected(s.draft.candidate,'financial-days').effective.value,200,1e-8);
 assert.equal(s.draft.operations.length,1);assert.equal(draft.applied.commercial,base);
});
test('November receipt budget carries to December and retrospective stock averages; restoration reverses it',()=>{
 const s=run(base,budget('700',11),'nov');
 assert.equal(x.flow.flow(s,f.general,12).opening,x.flow.flow(s,f.general,11).closing);
 assert.notEqual(x.selected(s,'financial-days',f.general).effective.value,x.selected(base,'financial-days',f.general).effective.value);
 const restored=run(s,{kind:'restore-operation',operationId:'nov'},'restore');
 for(const sc of[scope,woman,f.general])for(const id of['financial-days','coverage-days','gmroi','variation'])
  assert.deepEqual(x.selected(restored,id,sc).effective,x.selected(base,id,sc).effective);
});
test('commercial edits plus protected receipts recalculate with coherent stocks and indicators',()=>{
 let s=run(base,x.f.action(scope,'100'),'sales');
 s=run(s,assign(),'receipts');s=run(s,{kind:'protect-receipts',scope,month:12,value:true},'lock');
 s=run(s,x.commerce.margin(scope,'60'),'margin');
 assert.equal(x.flow.flow(s).receipts,100);assert.equal(x.flow.flow(s).cost,40);
 assert.equal(x.flow.flow(s).identity.state,'reconciled');assert.equal(x.flow.flow(s).continuity.state,'continuous');
 assert.notEqual(x.value(s,'gmroi'),null);assert.equal(R(s,scope,{kind:'month',month:12}).budget.effective,'487.713305916');
});
test('manual receipt protection has no extra numeric simulation and cannot enable financial publication',()=>{
 const s=run(candidate,{kind:'protect-receipts',scope,month:12,value:true},'lock');
 assert.equal(s.inventory.recalculations,candidate.inventory.recalculations);
 const draft=f.op(f.draft(x.commerce.session(base),scope,'pub'),assign(),'income');
 const r=f.publication.publishPlanningScenarioDraft(draft,f.controlledRequest(draft));
 assert.equal(r.ok,false);assert.equal(r.session,draft);
});
