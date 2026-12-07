import test from'node:test';import assert from'node:assert/strict';
import {capturedBusiness,commerce,f,selected}from'./planning-scenario-business.fixtures.mjs';
const {original:base}=await capturedBusiness(),scope=f.type('BOTIN');
const businessId=selected(base,scope).businesses.find(b=>b.projectionBusiness==='BRICK & LIFE').id;
const action=value=>({kind:'set-business-sales',scope,month:12,businessId,value});
const point=s=>commerce.point(s,scope),token=f.token,ok=f.success;
const draft=domain=>f.draft(commerce.session(base,domain),scope,'draft');
function edit(s,id='edit',field='sales',sc=scope,policy){
 return ok(f.editing.beginPlanningScenarioCellEdit(s,token(s),{id,operationId:id,scope:sc,month:12,
 field,businessId:sc===scope?businessId:undefined,marginPolicy:policy}));
}
function text(s,value){return ok(f.editing.updatePlanningScenarioCellText(s,token(s),value));}
function confirm(s){return ok(f.editing.confirmPlanningScenarioCellEdit(s,token(s)));}
test('Business draft is separate from applied/original; discard recovers the exact applied candidate',()=>{
 const initial=commerce.session(base),s=f.op(f.draft(initial,scope),action('57.04904088246482'),'cell');
 assert.equal(initial.applied.commercial,s.applied.commercial);assert.equal(s.original,base);
 assert.equal(point(s.draft.candidate).sales,84.86666799);
 const next=ok(f.sessions.discardPlanningDraft(s,token(s)));
 assert.equal(next.applied.commercial,base);assert.equal(next.draft,null);
});
test('controlled checkpoint then another Business draft discards only pending changes',()=>{
 const checkpoint=f.checkpoint(f.op(draft('controlled-test'),action('57.04904088246482'),'a'),'checkpoint');
 const s=f.op(f.draft(checkpoint,scope,'other'),action('70'),'b');
 const clean=ok(f.sessions.discardPlanningDraft(s,token(s)));
 assert.equal(clean.applied.commercial,checkpoint.applied.commercial);
 assert.equal(point(clean.applied.commercial).sales,84.86666799);
});
test('blank and incomplete Business input never become accepted financial zeroes',()=>{
 const initial=draft(),s=edit(initial),blank=text(s,'');
 assert.equal(blank.draft.edit.input.kind,'empty');assert.equal(blank.draft.edit.preview,null);
 assert.equal(blank.draft.candidate,initial.draft.candidate);
 assert.equal(f.editing.confirmPlanningScenarioCellEdit(blank,token(blank)).ok,false);
 const partial=text(blank,'1,');assert.equal(partial.draft.edit.input.kind,'incomplete');assert.equal(partial.draft.edit.preview,null);
});
test('Business prefixes use their fixed checkpoint; identical final values produce identical candidates',()=>{
 let direct=edit(draft()),prefix=edit(draft());
 direct=confirm(text(direct,'100'));
 for(const value of['','1','10','100'])prefix=text(prefix,value);
 prefix=confirm(prefix);
 assert.deepEqual(prefix.draft.candidate,direct.draft.candidate);
 assert.equal(direct.draft.operations.length,1);
});
test('Business input retains original FLOAT precision beyond the GT quantum',()=>{
 const s=confirm(text(edit(draft()),'57,04904088246482'));
 assert.equal(selected(s.draft.candidate,scope).businesses.find(b=>b.id===businessId).effective.sales,57.04904088246482);
 assert.equal(s.draft.operations[0].command.action.value,'57.04904088246482');
});
test('confirmed zero is accepted; cancellation preserves candidate and pending operations',()=>{
 const initial=draft(),zero=confirm(text(edit(initial),'0'));
 assert.equal(selected(zero.draft.candidate,scope).businesses.find(b=>b.id===businessId).effective.sales,0);
 const pending=edit(zero,'cancel');const cancelled=ok(f.editing.cancelPlanningScenarioCellEdit(text(pending,'100'),token(text(pending,'100'))));
 assert.equal(cancelled.draft.candidate,zero.draft.candidate);assert.equal(cancelled.draft.operations.length,1);
});
test('aggregate margin editor requires explicit policy and accepts the monetary candidate through the same checkpoint',()=>{
 const initial=f.draft(commerce.session(base),f.gender('MUJER'),'gender');
 assert.equal(f.editing.beginPlanningScenarioCellEdit(initial,token(initial),{id:'margin',operationId:'margin',scope:f.gender('MUJER'),month:12,field:'margin'}).ok,false);
 let s=edit(initial,'margin','margin',f.gender('MUJER'),'sales-weighted-cost-change');
 s=confirm(text(s,'60'));assert.ok(Math.abs(commerce.point(s.draft.candidate,f.gender('MUJER')).marginPercent-60)<1e-8);
});
test('pending Business footprints and protections are exposed by the existing session summary',()=>{
 let s=f.op(draft(),action('57.04904088246482'),'cell');
 s=f.op(s,{kind:'protect-commercial',scope,month:12,businessId,field:'margin',value:true},'lock');
 const status=f.sessions.inspectPlanningScenarioSession(s);
 assert.equal(status.hasChanges,true);assert.equal(status.hasNumericChanges,true);assert.equal(status.hasProtectionChanges,true);
 assert.ok(status.affectedBusinesses.some(p=>p.businessId===businessId));
});
test('stale draft tokens and changed revisions preserve the exact previous session',()=>{
 const initial=draft(),old=token(initial),s=f.op(initial,action('57.04904088246482'),'cell');
 const stale=f.sessions.appendPlanningDraftOperation(s,old,f.command(s,action('70'),'new'),scope);
 assert.equal(stale.ok,false);assert.equal(stale.session,s);
 assert.ok(f.sessions.checkScenarioSessionSources(s,{...s.sources,catalogRevision:'other revision'}).length);
});
test('neither calculated Business results nor controlled evidence can publish a shadow financial session',()=>{
 const s=f.op(draft(),action('57.04904088246482'),'cell'),request=f.controlledRequest(s,'no-publication');
 const r=f.publication.publishPlanningScenarioDraft(s,request);
 assert.equal(r.ok,false);assert.equal(r.session,s);
 assert.ok(f.publication.validatePlanningScenarioPublication(s,request).issues.some(i=>i.code==='financial-pipeline-pending'));
});

test('small Business decimals remain plain confirmed numbers rather than unsupported exponential text',()=>{
 const s=confirm(text(edit(draft()),'0,000000001'));
 assert.equal(s.draft.operations[0].command.action.value,'0.000000001');
 assert.equal(selected(s.draft.candidate,scope).businesses.find(b=>b.id===businessId).effective.sales,1e-9);
});
test('small manual margin decimal is retained without exponential canonicalization',()=>{
 const s=confirm(text(edit(draft(),'tiny-margin','margin'),'0,00000001'));
 assert.equal(s.draft.operations[0].command.action.value,'0.00000001');
 assert.equal(selected(s.draft.candidate,scope).businesses.find(b=>b.id===businessId).effective.marginBasis,1e-8);
});
