import test from'node:test';import assert from'node:assert/strict';
import * as x from'./planning-scenario-inventory.fixtures.mjs';
const {selectedScenarioReceipts:R}=await import('./planning-scenario-receipts-presentation.ts');
const {original:base}=await x.capturedInventory(),{f,commerce}=x,scope=f.type('BOTIN');
const action=(value='100',month=12)=>({kind:'set-receipt-assignment',scope,value,month,semantics:'total',policy:'preserve-manual'});
const ok=f.success,token=f.token,flow=s=>x.flow(s);
const session=(origin=scope,domain='shadow')=>f.draft(commerce.session(base,domain),origin,'draft');
function begin(s,field='receipt-assignment',sc=scope){
 return ok(f.editing.beginPlanningScenarioCellEdit(s,token(s),{id:'cell',operationId:'cell',scope:sc,month:12,field,receiptPolicy:'preserve-manual'}));
}
const text=(s,value)=>ok(f.editing.updatePlanningScenarioCellText(s,token(s),value));
const confirm=s=>ok(f.editing.confirmPlanningScenarioCellEdit(s,token(s)));
test('financial draft is separate from original/applied and discards to the exact checkpoint',()=>{
 const initial=session(),s=f.op(initial,action(),'income');
 assert.equal(flow(s.draft.candidate).receipts,100);assert.equal(s.applied.commercial,base);assert.equal(s.original,base);
 const clean=ok(f.sessions.discardPlanningDraft(s,token(s)));assert.equal(clean.applied.commercial,base);assert.equal(clean.draft,null);
});
test('controlled applied checkpoint survives a discarded subsequent financial draft',()=>{
 const checkpoint=f.checkpoint(f.op(session(scope,'controlled-test'),action(),'first'),'checkpoint');
 const pending=f.op(f.draft(checkpoint,scope,'next'),action('25'),'new');
 const discarded=ok(f.sessions.discardPlanningDraft(pending,token(pending)));
 assert.equal(discarded.applied.commercial,checkpoint.applied.commercial);assert.equal(flow(discarded.applied.commercial).receipts,100);
});
test('text empty/incomplete never reserves money or accepts a manual financial zero',()=>{
 const initial=session(),blank=text(begin(initial),'');
 assert.equal(blank.draft.edit.input.kind,'empty');assert.equal(blank.draft.edit.preview,null);
 assert.equal(blank.draft.candidate,base);assert.equal(f.editing.confirmPlanningScenarioCellEdit(blank,token(blank)).ok,false);
 const partial=text(blank,'1,');assert.equal(partial.draft.edit.preview,null);assert.equal(partial.draft.operations.length,0);
});
test('income previews always start from the same checkpoint regardless of key prefixes',()=>{
 let direct=confirm(text(begin(session()),'100')),prefix=begin(session());
 for(const value of['','1','10','100'])prefix=text(prefix,value);
 prefix=confirm(prefix);assert.deepEqual(prefix.draft.candidate,direct.draft.candidate);
 assert.equal(prefix.draft.operations.length,1);assert.equal(flow(prefix.draft.candidate).receipts,100);
});
test('confirmed zero and cancelled input are different from absent assignment',()=>{
 const zero=confirm(text(begin(session()),'0'));
 assert.equal(R(zero.draft.candidate,scope,{kind:'month',month:12}).assignment.target.value,'0');
 const initial=session(),editing=text(begin(initial),'100');
 const cancelled=ok(f.editing.cancelPlanningScenarioCellEdit(editing,token(editing)));
 assert.equal(cancelled.draft.candidate,base);assert.equal(cancelled.draft.operations.length,0);
});
test('budget editor is explicit General scope, same candidate, and does not mutate M2 originals',()=>{
 let s=begin(session(f.general),'receipt-budget',f.general);s=confirm(text(s,'700'));
 assert.equal(R(s.draft.candidate,f.general,{kind:'month',month:12}).budget.effective,'700');
 assert.equal(s.applied.commercial.inventory.source.anchor,base.inventory.source.anchor);
 const wrong=f.editing.beginPlanningScenarioCellEdit(session(),token(session()),{id:'x',operationId:'x',scope,month:12,field:'receipt-budget',receiptPolicy:'preserve-manual'});
 assert.equal(wrong.ok,false);
});
test('gender financial editor exposes target and pending reservation instead of invented Type income',()=>{
 const sc=f.gender('MUJER'),s=confirm(text(begin(session(sc),'receipt-assignment',sc),'100'));
 const r=R(s.draft.candidate,sc,{kind:'month',month:12});
 assert.equal(r.assignment.target.value,'100');assert.equal(r.global.reservedWithinUnassigned,'100');assert.equal(r.assignment.knownAssigned,'0');
});
test('financial editor requires an explicit policy; historical periods remain protected',()=>{
 const s=session(),common={id:'x',operationId:'x',scope,field:'receipt-assignment',month:12};
 assert.equal(f.editing.beginPlanningScenarioCellEdit(s,token(s),common).ok,false);
 assert.equal(f.editing.beginPlanningScenarioCellEdit(s,token(s),{...common,receiptPolicy:'preserve-manual',month:10}).ok,false);
});
test('session summary includes financial effects and protection independently from commercial effects',()=>{
 let s=f.op(session(),action(),'income');
 const status=f.sessions.inspectPlanningScenarioSession(s);assert.equal(status.hasNumericChanges,true);assert.equal(status.hasChanges,true);
 assert.ok(status.affectedReceipts.some(p=>p.scope===JSON.stringify(['MUJER','BOTIN'])));
 s=f.op(s,{kind:'protect-receipts',scope,month:12,value:true},'lock');
 assert.equal(f.sessions.inspectPlanningScenarioSession(s).hasProtectionChanges,true);
 assert.deepEqual(s.draft.candidate.commerce,base.commerce);
});
test('stale tokens, source conflicts and incompatible budget keep the exact previous session',()=>{
 const initial=session(),stale=token(initial),s=f.op(initial,action(),'income');
 const r=f.sessions.appendPlanningDraftOperation(s,stale,f.command(s,action('25'),'late'),scope);
 assert.equal(r.ok,false);assert.equal(r.session,s);
 const conflict=f.sessions.appendPlanningDraftOperation(s,token(s),f.command(s,{kind:'set-receipt-budget',month:12,value:'50',policy:'preserve-manual'},'small'),scope);
 assert.equal(conflict.ok,false);assert.equal(conflict.session,s);
 assert.ok(f.sessions.checkScenarioSessionSources(s,{...s.sources,sourceIdentity:'other data'}).length);
});
test('controlled evidence cannot bypass the financial publication gate of a shadow session',()=>{
 const s=f.op(session(),action(),'income'),request=f.controlledRequest(s,'cannot-publish');
 const result=f.publication.publishPlanningScenarioDraft(s,request);
 assert.equal(result.ok,false);assert.equal(result.session,s);
 assert.ok(f.publication.validatePlanningScenarioPublication(s,request).issues.some(p=>p.code==='financial-pipeline-pending'));
});
