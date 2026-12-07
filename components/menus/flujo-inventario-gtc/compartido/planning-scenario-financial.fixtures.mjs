import assert from'node:assert/strict';
import * as x from'./planning-scenario-indicators.fixtures.mjs';
export {x};export const {f}=x;
export const publication=await import('./planning-scenario-publication.ts');
export const validation=await import('./planning-scenario-financial-validation.ts');
export const views=await import('./planning-scenario-financial.ts');
export const {freezeScenario}=await import('./planning-scenario-model.ts');
export function policies(accounting='hold-original-external-amount'){
 return {id:'provisional-evaluation-v1',version:1,provisional:true,
 commercial:{distribution:['original-shares','effective-shares','protect-specific'],protection:'respect-explicit'},
 margins:{distribution:['sales-weighted-cost-change','protect-specific-margins']},
 receipts:{commercialBudget:'fixed-unless-explicit-budget-operation',assignment:'monthly-total',gender:'needs-with-reserved-pending',
 protection:'respect-explicit',policies:['preserve-manual','redistribute-unprotected']},
 accounting,incompatibility:'reject-atomically',pending:'preserve-backed-independent'};
}
export const request=(s,id='financial-'+s.applied.version,p=policies())=>({id,token:f.token(s),policies:p,currentSources:s.sources});
export const apply=(s,id,p)=>f.success(publication.publishPlanningScenarioDraft(s,request(s,id,p)));
export const draft=(s,scope=f.type('BOTIN'),id='draft')=>f.draft(s,scope,id);
export const session=base=>x.commerce.session(base);
export const income=(scope=f.type('BOTIN'),value='100',month=12)=>({kind:'set-receipt-assignment',scope,value,month,semantics:'total',policy:'preserve-manual'});
export const budget=(value,month=12)=>({kind:'set-receipt-budget',value,month,policy:'preserve-manual'});
export const preserveResult=(s,r,code)=>{assert.equal(r.ok,false);assert.equal(r.session,s);if(code)assert.equal(r.code,code,r.reason);return r;};
export function corruptCandidate(s,change){const candidate=structuredClone(s.draft.candidate);change(candidate);
 return freezeScenario({...s,draft:{...s.draft,candidate}});}
export const gmroi=s=>s.indicators.points.find(p=>p.scope.kind==='general'&&p.id==='gmroi'&&p.period.kind==='month'&&p.period.month===12);
