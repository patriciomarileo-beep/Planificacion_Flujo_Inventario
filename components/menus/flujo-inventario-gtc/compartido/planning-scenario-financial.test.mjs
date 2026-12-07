import {createHash}from'node:crypto';
import {scenarioCanonical}from'./planning-scenario-model.ts';
const hash=v=>createHash('sha256').update(scenarioCanonical(v)).digest('hex');
const same=(a,b)=>assert.equal(hash(a),hash(b));
import test from'node:test';import assert from'node:assert/strict';
import * as t from'./planning-scenario-financial.fixtures.mjs';
const {x,f,publication:pub,views,policies,request,apply,draft,session,income,budget,freezeScenario,corruptCandidate}=t;
const {original:base}=await x.capturedIndicators(),scope=f.type('BOTIN'),woman=f.gender('MUJER');
const pending=f.op(draft(session(base)),f.action(scope,'100'),'botin100');
const checked=pub.validatePlanningScenarioPublication(pending,request(pending)),applied=apply(pending);
test('captured complete candidate applies financially without controlled-test evidence',()=>{
 assert.equal(checked.canPublish,true);assert.equal(applied.applied.publicationDomain,'financial-memory');
 assert.equal(applied.domain,'shadow');assert.equal(applied.applied.version,1);assert.equal(applied.draft,null);
 assert.equal(applied.applied.commercial,pending.draft.candidate);assert.equal(applied.original,base);
 assert.ok(applied.applied.financial);assert.equal(checked.financial.checks.periods,93);assert.equal(checked.financial.checks.indicators,2790);
});
test('captured Type-to-macro sales costs and stocks belong to the same candidate',()=>{
 const s=applied.applied.financial.scenario;
 assert.equal(x.flow.flow(s).cost,44.830726516);assert.equal(x.flow.flow(s).closing,495.492525458);
 x.near(x.flow.flow(s,woman).closing,856.391790603);x.near(x.flow.flow(s,f.general).closing,3775.056630306337);
 for(const sc of[scope,woman,f.general]){
 const view=views.selectedPlanningFinancialScope(applied.applied.financial,sc,{kind:'month',month:12});
 assert.equal(view.scenarioVersion,s.version);assert.equal(view.scenarioKey,s.identity.key);assert.equal(view.financialEvaluated,true);}
});
test('explicit accounting policy matches original-accounting GMROI sensitivity',()=>{
 const s=applied.applied.financial.scenario;assert.equal(t.gmroi(s).value,2.232001563987329);assert.match(t.gmroi(s).provenance,/Supuesto provisional/);
 same(s.indicators.source.accounting,base.indicators.source.accounting);
 const a=applied.applied.financial.accounting.find(v=>v.period.kind==='month'&&v.period.month===12);
 assert.equal(a.originalAmount,base.indicators.source.accounting.months.find(v=>v.month===12).value);
 assert.equal(a.percent,a.originalAmount/a.effectiveSales*100);
 assert.equal(views.selectedPlanningFinancialScope(applied.applied.financial,scope,{kind:'month',month:12}).accounting,null);
});
test('accounting block policy does not silently select hold-original',()=>{
 const v=pub.validatePlanningScenarioPublication(pending,request(pending,'block',policies('block-effective-change')));
 assert.equal(v.canPublish,false);assert.equal(v.issues[0].code,'financial-policy-pending');
});
test('financial view does not overwrite operation checkpoints or original indicator cells',()=>{
 assert.equal(t.gmroi(pending.draft.candidate).value,null);assert.equal(t.gmroi(base).value,2.231625389257431);
 assert.equal(t.gmroi(applied.applied.commercial).value,null);
 assert.equal(views.appliedPlanningFinancialSnapshot(applied,{scenarioKey:base.identity.key,appliedVersion:1}),applied.applied.financial);
 assert.throws(()=>views.appliedPlanningFinancialSnapshot(applied,{scenarioKey:base.identity.key,appliedVersion:0}));
 assert.throws(()=>views.selectedPlanningFinancialScope(structuredClone(applied.applied.financial),scope,{kind:'month',month:12}));
});
test('legitimate original GT gaps and December targets do not block an independent BOTIN change',()=>{
 const snap=applied.applied.financial;assert.ok(snap.pending.some(v=>v.path.includes('GUILLERMINA')));
 assert.ok(snap.pending.some(v=>v.path.includes('SLIP ON')));assert.ok(snap.pending.some(v=>v.path.includes('stock-target')));
 assert.equal(x.flow.flow(snap.scenario,f.type('SLIP ON')).closing,null);
 x.near(x.flow.flow(snap.scenario,woman).commercialMinusFinancialCost,.021460963);
});
test('captured income attribution applies without increasing General stock or budget',()=>{
 const s=apply(f.op(draft(session(base)),income(),'income'));
 assert.equal(x.flow.flow(s.applied.financial.scenario).closing,606.759980796);
 assert.equal(x.flow.flow(s.applied.financial.scenario,f.general).closing,x.flow.flow(base,f.general).closing);
 assert.equal(s.applied.financial.scenario.inventory.distribution.months.find(m=>m.month===12).residual,'387.713305916');
});
test('gender pending reserve remains separate from received income and can be applied',()=>{
 const s=apply(f.op(draft(session(base),woman),income(woman),'reserve')),m=s.applied.financial.scenario.inventory.distribution.months.find(m=>m.month===12);
 assert.equal(m.assigned,'0');assert.equal(m.reservedResidual,'100');
 assert.ok(s.applied.financial.pending.some(v=>v.state==='derived-pending'&&v.path.includes('gender-reservation')));
});
test('financial-days Type operation participates in a calculated financial application',()=>{
 const s=apply(f.op(draft(session(base)),{kind:'set-receipts-from-financial-days',scope,month:12,value:'200',policy:'preserve-manual'},'df'));
 x.near(x.value(s.applied.financial.scenario,'financial-days'),200,1e-8);
});
test('MUJER DF inverse stays rejected with incompatible cohorts',()=>{
 const s=draft(session(base),woman),r=f.sessions.appendPlanningDraftOperation(s,f.token(s),f.command(s,
 {kind:'set-receipts-from-financial-days',scope:woman,month:12,value:'200',policy:'preserve-manual'},'df'),woman);
 t.preserveResult(s,r,'financial-days-universe');
});
test('business cell application retains independent other business amounts',()=>{
 const line=base.businessDistribution.scopes.find(s=>s.id===JSON.stringify(['MUJER','BOTIN'])).lines.find(l=>l.label==='BRICK & LIFE');
 const original=line.months.find(m=>m.month===12).value.sales;
 const s=apply(f.op(draft(session(base)),{kind:'set-business-sales',scope,businessId:line.id,month:12,value:String(original+10)},'brick'));
 const after=s.applied.financial.scenario.businessDistribution.scopes.find(s=>s.id===JSON.stringify(['MUJER','BOTIN']));
 for(const l of after.lines)if(l.id!==line.id)same(l.months,base.businessDistribution.scopes.find(s=>s.id===after.id).lines.find(b=>b.id===l.id).months);
 x.near(x.flow.flow(s.applied.financial.scenario).cost,37.685657141);
});
test('discard after financial application retains the complete applied snapshot exactly',()=>{
 const next=f.op(draft(applied,f.type('ZAPATILLA'),'zap'),f.action(f.type('ZAPATILLA'),'600'),'zap600');
 const discarded=f.success(f.sessions.discardPlanningDraft(next,f.token(next)));
 assert.equal(discarded.applied,applied.applied);assert.equal(discarded.applied.financial,applied.applied.financial);
 assert.equal(discarded.applied.commercial,applied.applied.commercial);
});
test('second financial application starts from the last accepted version',()=>{
 const next=f.op(draft(applied,scope,'next'),income(),'income'),second=apply(next,'second');
 assert.equal(second.applied.version,2);assert.equal(second.applied.financial.baseAppliedVersion,1);
 assert.equal(x.flow.flow(second.applied.financial.scenario).receipts,100);
 x.near(x.flow.flow(second.applied.financial.scenario).closing,595.492525458);
});
test('restoration after financial application recomputes and applies original results',()=>{
 const next=f.op(draft(applied,scope,'restore'),{kind:'restore-operation',operationId:'botin100'},'restore'),restored=apply(next,'restore-apply');
 same(restored.applied.financial.scenario.indicators.points,base.indicators.points);
 same(restored.applied.financial.scenario.commerce.months,base.commerce.months);
 for(const sc of[scope,woman,f.general])same(x.flow.flow(restored.applied.financial.scenario,sc),x.flow.flow(base,sc));
});
test('restored baseline preserves monthly and accumulated indicators in three levels',()=>{
 const next=f.op(draft(applied,scope,'baseline'),{kind:'restore-all'},'original'),s=apply(next,'baseline');
 for(const sc of[scope,woman,f.general])for(const period of[{kind:'month',month:11},{kind:'month',month:12},{kind:'period',period:1},{kind:'period',period:2},{kind:'period',period:'year'}]){
 const view=views.selectedPlanningFinancialScope(s.applied.financial,sc,period);
 same(view.indicators,base.indicators.points.filter(p=>p.scope.kind===sc.kind&&p.key===JSON.stringify([sc.kind==='general'?'general':JSON.stringify([sc.gender,sc.kind==='type'?sc.type:null]),p.id,period.kind,period.kind==='month'?period.month:period.period])));}
});
test('controlled evidence cannot authorize a real financial application',()=>{
 assert.equal(pub.validatePlanningScenarioPublication(pending,{id:'no-policy',token:f.token(pending)}).canPublish,false);
 t.preserveResult(pending,pub.publishPlanningScenarioDraft(pending,{...request(pending),evidence:f.controlledRequest(pending).evidence}),'financial-test-evidence');
 const s=f.op(draft(x.commerce.session(base,'controlled-test')),f.action(scope,'100'),'botin100');
 t.preserveResult(s,pub.publishPlanningScenarioDraft(s,request(s)),'financial-domain');
});
test('protected income versus insufficient budget keeps prior draft and applied intact',()=>{
 let s=f.op(draft(applied,scope,'receipts'),income(),'income');s=f.op(s,{kind:'protect-receipts',month:12,scope,value:true},'lock');
 const r=f.sessions.appendPlanningDraftOperation(s,f.token(s),f.command(s,budget('50'),'budget'),scope);
 t.preserveResult(s,r,'receipt-budget-conflict');assert.equal(r.session.applied,applied.applied);
});
test('explicit zero income stays a manual assignment',()=>{
 const s=apply(f.op(draft(session(base)),income(scope,'0'),'zero'));
 assert.equal(s.applied.financial.scenario.inventory.receiptPlan.targets[0].value,'0');
});
test('profile cannot silently replace a distribution policy',()=>{
 const p=policies();p.commercial.distribution=['effective-shares'];
 const s=f.op(draft(session(base),f.general),f.action(f.general,'2100',11,'original-shares'),'macro');
 t.preserveResult(s,pub.publishPlanningScenarioDraft(s,request(s,'mismatch',p)),'operation-policy');
});
for(const [name,change]of Object.entries({
 sales:s=>s.months[11].general.effective+=1,cost:s=>s.commerce.months[11].groups[0].cost+=1,
 businesses:s=>s.businessDistribution.scopes[0].lines[0].months[11].value.sales=1,
 allocation:s=>s.inventory.distribution.months[2].assigned='1',budget:s=>s.inventory.distribution.months[2].budget='9999',
 stock:s=>s.inventory.general[11].closing+=1,flow:s=>s.inventory.scopes[0].months[11].closing+=1,
 indicators:s=>s.indicators.points[0].value=12345,accumulatedOriginal:s=>s.commerce.originals.periods[0].sales=1,
 history:s=>s.inventory.source.history[0].closing=1,auxiliary:s=>s.indicators.source.budget.rows[0].costCandidate=1,
 originalSource:s=>s.originals.totals.year=2027,fingerprint:s=>s.inventory.costFingerprint='pretend-current',
 protection:s=>s.months[11].groups[0].protected=!s.months[11].groups[0].protected,operations:s=>s.operations[0].active=false,
 missingCommercial:s=>delete s.commerce,missingInventory:s=>delete s.inventory,missingBusinesses:s=>delete s.businessDistribution,
 missingIndicators:s=>delete s.indicators,classification:s=>s.indicators.points[0].classification='preexisting-pending',
 context:s=>s.identity.brand='OTHER',revision:s=>s.identity.revisions.toolbox='OTHER'
}))test('synthetic manipulated result rejected atomically: '+name,()=>{
 const s=corruptCandidate(pending,change);t.preserveResult(s,pub.publishPlanningScenarioDraft(s,request(s)),'financial-stale');});
for(const [name,mutate]of Object.entries({provisional:p=>p.provisional=false,accounting:p=>p.accounting='invent',
 protection:p=>p.commercial.protection='overwrite',receipts:p=>p.receipts.assignment='additional',
 margin:p=>p.margins.distribution=['unknown'],duplicate:p=>p.commercial.distribution.push('original-shares'),pending:p=>p.pending='zeros'
}))test('explicit invalid profile rejected: '+name,()=>{const p=policies();mutate(p);
 t.preserveResult(pending,pub.publishPlanningScenarioDraft(pending,request(pending,'bad',p)),'financial-policy');});
test('changed sources and stale draft versions reject without rebasing',()=>{
 for(const token of[{...f.token(pending),draftVersion:0},{...f.token(pending),appliedVersion:99},
 {...f.token(pending),sources:{...pending.sources,catalogRevision:'new-catalog'}},
 {...f.token(pending),sources:{...pending.sources,revisions:{...pending.sources.revisions,toolbox:'new'}}},
 {...f.token(pending),sessionKey:'other'}])t.preserveResult(pending,pub.publishPlanningScenarioDraft(pending,{...request(pending),token}));
});
test('applied version and registered originals cannot be replaced by caller declarations',()=>{
 const s=freezeScenario({...pending,original:structuredClone(base)});
 t.preserveResult(s,pub.publishPlanningScenarioDraft(s,request(s)),'financial-original');
 const changed=freezeScenario({...pending,applied:{...pending.applied,version:99},draft:{...pending.draft,baseAppliedVersion:99}});
 t.preserveResult(changed,pub.publishPlanningScenarioDraft(changed,request(changed)),'financial-applied');
});
test('idempotence is exact and publication ids cannot replace another draft',()=>{
 assert.equal(f.success(pub.publishPlanningScenarioDraft(applied,applied.applied.publicationRequest)),applied);
 const s=f.op(draft(applied),income(),'new');
 t.preserveResult(s,pub.publishPlanningScenarioDraft(s,request(s,applied.applied.publicationId)),'publication-id-reused');
});
test('unconfirmed input cannot be applied with an earlier valid candidate',()=>{
 const editing=f.success(f.editing.beginPlanningScenarioCellEdit(pending,f.token(pending),{id:'edit',operationId:'edit',scope,month:12}));
 t.preserveResult(editing,pub.publishPlanningScenarioDraft(editing,request(editing)),'financial-draft');
});
test('validation is deterministic and does not mutate candidate or applied versions',()=>{
 same(pub.validatePlanningScenarioPublication(pending,request(pending)),checked);
 assert.equal(pending.applied.version,0);assert.equal(pending.draft.operations.length,1);
});
