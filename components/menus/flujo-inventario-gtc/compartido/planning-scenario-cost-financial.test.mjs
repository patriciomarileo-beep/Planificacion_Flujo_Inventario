import test from'node:test';import assert from'node:assert/strict';
import * as t from'./planning-scenario-cost.fixtures.mjs';
const {f,x,run,cost,businessCost,point,same,near,protect,protectSlip,apply,draft,session,request}=t;
const{original:base}=await t.captured(),scope=f.type('BOTIN'),woman=f.gender('MUJER'),general=f.general;
const pending=f.op(draft(session(base)),cost(),'cost'),applied=apply(pending);
test('Type direct cost is applicable as one complete financial snapshot without controlled evidence',()=>{
 assert.equal(applied.applied.publicationDomain,'financial-memory');assert.equal(applied.draft,null);
 const s=applied.applied.financial.scenario;assert.equal(point(s).costLedger,'40');assert.equal(x.flow.flow(s).closing,500.323251974);
 same(applied.original,base);assert.equal(point(s).sales,point(base).sales);
});
test('existing financial indicators react to new costs stocks and their future dependencies',()=>{
 const s=applied.applied.financial.scenario;
 for(const id of['financial-days','coverage-days','gmroi'])assert.notEqual(x.value(s,id),x.value(base,id));
 assert.equal(x.value(s,'variation'),x.value(base,'variation'));
 assert.notEqual(x.value(s,'coverage-days',scope,10),x.value(base,'coverage-days',scope,10));
});
test('effective budget is fixed and retained while costs and financial allocations are recalculated',()=>{
 const s=applied.applied.financial.scenario;
 assert.deepEqual(s.inventory.distribution.months.map(m=>m.budget),base.inventory.distribution.months.map(m=>m.budget));
 same(s.inventory.source.anchor,base.inventory.source.anchor);
 for(const m of s.inventory.distribution.months)near(Number(m.budget),Number(m.assigned)+Number(m.residual));
});
test('direct business cost feeds the financial chain and preserves source precision',()=>{
 const draftCost=f.op(draft(session(base)),businessCost(base),'business'),s=apply(draftCost).applied.financial.scenario;
 near(point(s).cost,34.167840607506776);assert.equal(point(s).costLedger,'34.167840608');
 assert.equal(t.cell(s).cost,20);assert.equal(x.flow.flow(s).cost,34.167840608);
 same(s.months,base.months);
});
for(const sc of[woman,general])test('aggregate cost with pending SLIP ON explicitly held is financially applicable: '+sc.kind,()=>{
 let s=draft(session(base),sc);
 s=f.op(s,{kind:'protect-commercial',scope:f.type('SLIP ON'),month:12,field:'cost',value:true},'lock');
 s=f.op(s,cost(sc,sc.kind==='general'?'900':'300'),'cost');
 const accepted=apply(s).applied.financial.scenario;
 assert.equal(point(accepted,sc).costLedger,sc.kind==='general'?'900':'300');
 assert.equal(x.flow.flow(accepted,f.type('SLIP ON')).closing,null);
 same(accepted.months,base.months);
});
test('aggregate cost that changes an incomplete financial group is rejected without partial publication',()=>{
 const s=f.op(draft(session(base),woman),cost(woman,'300'),'cost');
 t.prior.preserveResult(s,t.publication.publishPlanningScenarioDraft(s,request(s)),'financial-identity');
});
test('November cost updates its closing and December opening with the existing continuity contract',()=>{
 const s=apply(f.op(draft(session(base)),cost(scope,'60',11),'nov')).applied.financial.scenario;
 assert.equal(x.flow.flow(s,scope,11).closing,x.flow.flow(s,scope,12).opening);
 assert.notEqual(x.flow.flow(s,scope,12).closing,x.flow.flow(base,scope,12).closing);
 same(s.inventory.scopes.find(s=>s.id===JSON.stringify(['MUJER','BOTIN'])).months.filter(p=>p.month<=9),
 base.inventory.scopes.find(s=>s.id===JSON.stringify(['MUJER','BOTIN'])).months.filter(p=>p.month<=9));
});
test('zero direct cost applies and remains an explicit manual zero',()=>{
 const s=apply(f.op(draft(session(base)),cost(scope,'0'),'zero')).applied.financial.scenario;
 assert.equal(point(s).cost,0);assert.equal(x.flow.flow(s).closing,540.323251974);assert.equal(point(s).marginPercent,100);
});
test('H discard restores the exact previous complete snapshot and prior direct costs',()=>{
 const next=f.op(draft(applied),businessCost(applied.applied.commercial),'new');
 const discard=f.success(f.sessions.discardPlanningDraft(next,f.token(next)));
 assert.equal(discard.applied,applied.applied);assert.equal(discard.applied.financial,applied.applied.financial);
 assert.equal(point(discard.applied.commercial).costLedger,'40');
});
test('restoring an applied cost in a new draft can itself be applied atomically',()=>{
 const next=f.op(draft(applied),{kind:'restore-operation',operationId:'cost'},'restore');
 const restored=apply(next,'restored').applied.financial.scenario;
 same(restored.commerce.months,base.commerce.months);same(restored.indicators.points,base.indicators.points);
});
function edit(s,options={}){
 return f.success(f.editing.beginPlanningScenarioCellEdit(s,f.token(s),{id:'cell',operationId:'cell',field:'cost',scope,month:12,costPolicy:'sales-weighted-cost-change',...options}));
}
const text=(s,value)=>f.success(f.editing.updatePlanningScenarioCellText(s,f.token(s),value));
const confirm=s=>f.success(f.editing.confirmPlanningScenarioCellEdit(s,f.token(s)));
test('cost editor empty/incomplete text never changes the financial candidate',()=>{
 const initial=draft(session(base)),empty=text(edit(initial),'');
 assert.equal(empty.draft.edit.preview,null);assert.equal(empty.draft.candidate,base);
 assert.equal(f.editing.confirmPlanningScenarioCellEdit(empty,f.token(empty)).ok,false);
 assert.equal(text(empty,'1,').draft.edit.preview,null);
});
test('cost editor checkpoint previews are independent of keyboard prefixes and comma/dot formatting',()=>{
 const direct=confirm(text(edit(draft(session(base))),'40'));
 let prefixes=edit(draft(session(base)));for(const v of['','4','40'])prefixes=text(prefixes,v);prefixes=confirm(prefixes);
 same(prefixes.draft.candidate,direct.draft.candidate);
 const comma=confirm(text(edit(draft(session(base))),'40,25'));
 assert.equal(point(comma.draft.candidate).costLedger,'40.25');
});
test('business editor records original business id and precision; cancel recovers checkpoint',()=>{
 const initial=draft(session(base)),s=edit(initial,{businessId:t.brick(base).id});
 assert.equal(s.draft.edit.initialText,String(t.cell(base).cost));
 const updated=text(s,'20'),cancel=f.success(f.editing.cancelPlanningScenarioCellEdit(updated,f.token(updated)));
 assert.equal(cancel.draft.candidate,base);assert.equal(cancel.draft.operations.length,0);
 const accepted=confirm(updated);assert.equal(accepted.draft.operations[0].command.action.kind,'set-business-cost');
 assert.equal(accepted.draft.operations[0].command.action.businessId,t.brick(base).id);
});
test('a zero confirmed through the cost editor is distinct from empty input',()=>{
 const s=confirm(text(edit(draft(session(base))),'0'));
 assert.equal(point(s.draft.candidate).cost,0);assert.equal(s.draft.operations.length,1);
});
test('cost editor requires the explicit aggregate policy and follows source/context versions',()=>{
 const s=draft(session(base));
 assert.equal(f.editing.beginPlanningScenarioCellEdit(s,f.token(s),{id:'x',operationId:'x',field:'cost',scope,month:12}).ok,false);
 const changed=text(edit(s),'40');
 assert.equal(f.editing.confirmPlanningScenarioCellEdit(changed,f.token(s)).ok,false);
});
test('unconfirmed cost text cannot be financially applied',()=>{
 const s=text(edit(draft(session(base))),'40');
 t.prior.preserveResult(s,t.publication.publishPlanningScenarioDraft(s,request(s)),'financial-draft');
});
test('manual cost does not require raising M2 after a prior explicit receipt budget',()=>{
 let s=f.op(draft(session(base)),t.prior.budget('700'),'budget');
 s=f.op(s,cost(),'cost');const accepted=apply(s).applied.financial.scenario;
 assert.equal(accepted.inventory.distribution.months[2].budget,'700');assert.equal(accepted.inventory.source.anchor.months.find(m=>m.month===12).value,base.inventory.source.anchor.months.find(m=>m.month===12).value);
});
test('protected manual income remains fixed after direct cost recalc',()=>{
 let s=f.op(draft(session(base)),t.prior.income(),'income');
 s=f.op(s,{kind:'protect-receipts',month:12,scope,value:true},'lock');s=f.op(s,cost(),'cost');
 const accepted=apply(s).applied.financial.scenario;assert.equal(x.flow.flow(accepted).receipts,100);assert.equal(x.flow.flow(accepted).closing,600.323251974);
});
test('financially infeasible stress cost is not applied merely because a commercial result exists',()=>{
 const s=f.op(draft(session(base)),cost(scope,'4000',11),'stress');
 const r=t.publication.publishPlanningScenarioDraft(s,request(s));t.prior.preserveResult(s,r);
 assert.ok(['financial-shortfall','financial-infeasible','financial-identity'].includes(r.code));
});
test('recosting and applying produces no HTTP requests',()=>{
 const prior=globalThis.fetch;let calls=0;globalThis.fetch=()=>{calls++;throw Error('HTTP forbidden');};
 try{const s=f.op(draft(session(base)),cost(),'cost');assert.equal(t.publication.publishPlanningScenarioDraft(s,request(s)).ok,true);assert.equal(calls,0);}
 finally{globalThis.fetch=prior;}
});

test('explicit direct cost loss remains a compatible financial scenario when stock and budget support it',()=>{
 const s=apply(f.op(draft(session(base)),cost(scope,'80'),'loss')).applied.financial.scenario;
 assert.equal(point(s).costLedger,'80');assert.ok(point(s).marginPercent<0);
 assert.equal(x.flow.flow(s).closing,460.323251974);
 same(s.inventory.source.anchor,base.inventory.source.anchor);
});

test('restoring the current cost assumption after two applied overrides recovers its underlying compatible base',()=>{
 let s=f.op(draft(applied),cost(scope,'45'),'another');s=apply(s,'second');
 const pending=f.op(draft(s),{kind:'restore-cost',scope,month:12},'reset-cost');
 const reset=apply(pending,'reset').applied.financial.scenario;
 same(reset.commerce.months,base.commerce.months);same(reset.indicators.points,base.indicators.points);
});
