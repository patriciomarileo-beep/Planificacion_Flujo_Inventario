import test,{mock} from 'node:test';
import assert from 'node:assert/strict';
import {f,runtimeSource,recorded} from './planning-hybrid-stocks.fixtures.mjs';
const {createPlanningRuntimeRegistry}=await import('./planning-scenario-runtime.ts');
const {currentRuntimeOriginalsMatch}=await import('./planning-current-source-compatibility.ts');
mock.method(Date,'now',()=>f.now);
const p=await runtimeSource(),r=createPlanningRuntimeRegistry(undefined,recorded.identity),entry=await r.prepare('hybrid-diagnostics',p.source);
const incoming=()=>({identity:recorded.identity,context:p.source.input.context,snapshot:structuredClone(p.snapshot),catalog:p.source.indicators.catalog,
 commercial:p.source.input.totals,distribution:p.source.input.commercial,businesses:p.source.input.businesses,
 historyVersion:p.source.inventory.historyVersion,sourceModifiedAt:p.source.inventory.sourceModifiedAt,history:p.source.inventory.history,
 anchor:p.source.inventory.anchor,generalMonths:p.source.generalMonths,budget:p.source.indicators.budget,accounting:p.source.indicators.accounting,reference:p.source.indicators.reference});
test('identical hybrid originals and renewed leases remain compatible without diagnostic warnings',()=>{
 const n=incoming();n.snapshot.checkedAt=new Date(f.now+1000).toISOString();n.snapshot.expiresAt=new Date(f.now+301000).toISOString();let warned=false;
 assert.equal(currentRuntimeOriginalsMatch(entry,n,f.now+1000,()=>warned=true),true);assert.equal(warned,false);
});
test('hybrid diagnostics accept acquisition-only renewal without reporting a financial conflict',()=>{
 const n=incoming();n.snapshot.fetchedAt='2026-01-01T00:00:00Z';let paths;
 assert.equal(currentRuntimeOriginalsMatch(entry,n,f.now,p=>paths=p),true);assert.equal(paths,undefined);
});
test('hybrid diagnostics preserve the financial audit cut and never disclose its value',()=>{
 const n=incoming();n.snapshot.study.coverage.audit.periods[0].year=2023;let paths;
 assert.equal(currentRuntimeOriginalsMatch(entry,n,f.now,p=>paths=p),false);
 assert.deepEqual(paths,['snapshot','snapshot.study.coverage.audit.periods.0.year']);assert(!JSON.stringify(paths).includes('2026'));
});
test('hybrid cannot accept invalid acquisition evidence even when it is excluded from the signature',()=>{
 for(const value of ['not-a-date',new Date(f.now+60001).toISOString()]){
  const n=incoming();n.snapshot.fetchedAt=value;assert.equal(currentRuntimeOriginalsMatch(entry,n,f.now),false);
 }
});
test('hybrid diagnostics identify a changed direct original precisely and retain rejection with the same revision',()=>{
 const n=incoming();n.snapshot.hybridStocks.source.table.rows[0].STOCK_COST='123456789';let paths;
 assert.equal(currentRuntimeOriginalsMatch(entry,n,f.now,p=>paths=p),false);assert(paths.includes('snapshot.hybridStocks.source.table.rows.0.STOCK_COST'));assert(!JSON.stringify(paths).includes('123456789'));
});

const {planningRuntimeOriginalSignature,planningRuntimeSnapshotContent,planningRuntimeValidity}=await import('./planning-scenario-runtime-identity.ts');
const {hybridRecoveryOriginalsMatch}=await import('./planning-hybrid-saved-identity.ts');
const {createPlanningEditorEngine}=await import('./planning-scenario-editor-engine.ts');
const {EXPERIMENTAL_PLANNING_POLICIES:policies,planningRuntimeEntryCurrent}=await import('./planning-scenario-runtime.ts');
const {createHybridPlanClient}=await import('./planning-hybrid-plan-client.ts');
const frames=s=>[s,...(s.hybridReceipts?frames(s.hybridReceipts.base):[]),...(s.hybridStocks?frames(s.hybridStocks.base):[])];
const renewedEvidence=()=>{
 const n=incoming();
 for(const frame of new Set(frames(n.snapshot))){
  frame.fetchedAt=new Date(f.now+500).toISOString();frame.checkedAt=new Date(f.now+1000).toISOString();frame.expiresAt=new Date(f.now+301000).toISOString();
  frame.study.coverage.snapshotTime=frame.fetchedAt;
 }
 return n;
};
const signature=n=>planningRuntimeOriginalSignature({identity:recorded.identity,snapshot:n.snapshot,catalog:n.catalog});

test('Hybrid coverage acquisition dates are excluded in every nested frame without changing provenance or financial arrays',()=>{
 const n=renewedEvidence(),stamp=n.snapshot.study.coverage.snapshotTime,sourceStamp=p.snapshot.study.coverage.snapshotTime;
 const projected=planningRuntimeSnapshotContent(n.snapshot,true);
 assert.equal(signature(n),signature(incoming()));
 assert.equal(currentRuntimeOriginalsMatch(entry,n,f.now+1000),true);
 assert.equal(n.snapshot.study.coverage.snapshotTime,stamp);assert.equal(p.snapshot.study.coverage.snapshotTime,sourceStamp);
 assert.equal(projected.study.coverage.cells,n.snapshot.study.coverage.cells);
 assert.equal(projected.study.coverage.audit,n.snapshot.study.coverage.audit);
 assert.equal(planningRuntimeSnapshotContent(n.snapshot,false).study,n.snapshot.study);
 assert.notEqual(JSON.stringify(planningRuntimeSnapshotContent(n.snapshot,false)),JSON.stringify(planningRuntimeSnapshotContent(p.snapshot,false)));
});

test('invalid, future or unbound coverage dates and changed audit content are not hidden',()=>{
 const original=signature(incoming());
 for(const alter of [
  n=>{n.snapshot.study.coverage.snapshotTime='invalid-date';},
  n=>{n.snapshot.study.coverage.snapshotTime=new Date(f.now+601000).toISOString();},
  n=>{n.snapshot.study.coverage.sourceRevision='unverified-source-revision';},
  n=>{n.snapshot.study.coverage.cells[0].records++;},
 ]){
  const n=renewedEvidence();alter(n);assert.notEqual(signature(n),original);assert.equal(currentRuntimeOriginalsMatch(entry,n,f.now+1000),false);
 }
});

test('the existing server save/recovery comparator accepts acquisition-only renewal but rejects real amount changes',()=>{
 const original=entry.session.original,n=renewedEvidence();
 const other={...original,inventory:{...original.inventory,source:{...original.inventory.source,snapshot:n.snapshot}}};
 assert.equal(hybridRecoveryOriginalsMatch(original,other),true);
 n.snapshot.hybridStocks.source.table.rows[0].STOCK_COST='987654321';
 assert.equal(hybridRecoveryOriginalsMatch(original,other),false);
});

test('a blocked applied scenario regains save compatibility without replacing its original, applied state or operations',async()=>{
 const engine=createPlanningEditorEngine(entry.session.original,entry.session.sources,policies,()=>f.now);
 let reply=engine.run({kind:'commit',cell:{key:'coverage-clock-sale',scope:{kind:'type',gender:'MUJER',type:'BOTIN'},month:12,field:'sales'},text:'100'});
 assert.equal(reply.error,null);reply=engine.run({kind:'apply',sources:entry.session.sources});assert.equal(reply.error,null);entry.session=reply.session;
 const context=r.contextKey(entry.session.original.identity),n=renewedEvidence(),session=entry.session,applied=session.applied,original=session.original;
 r.observe(context,entry.key,planningRuntimeValidity(p.snapshot,n.catalog));
 r.observe(context,'previous-key-including-acquisition-time',planningRuntimeValidity(n.snapshot,n.catalog));
 assert(entry.sourceConflict);assert.equal(planningRuntimeEntryCurrent(entry,f.now+1000),false);
 assert.equal(currentRuntimeOriginalsMatch(entry,n,f.now+1000),true);
 const result=r.observe(context,entry.key,planningRuntimeValidity(n.snapshot,n.catalog));
 assert.equal(result.error,null);assert.equal(entry.sourceConflict,null);assert.equal(planningRuntimeEntryCurrent(entry,f.now+1000),true);
 assert.equal(entry.session,session);assert.equal(entry.session.original,original);assert.equal(entry.session.applied,applied);assert.equal(entry.session.draft,null);
 let inspections=0;
 const client=createHybridPlanClient(r,async(_url,options)=>{
  inspections++;assert.notEqual(options?.method,'POST');return Response.json({exists:true,metadata:{id:'90328723-e3a4-469d-9eea-17445aa3e418'},expected:{general:null,gender:null,type:null},simulated:true});
 });
 await client.save(entry);assert.equal(client.state(context).error,null);assert.equal(inspections,1);assert(client.state(context).replacement);
 assert.equal(entry.session,session);assert.equal(entry.session.applied,applied);
});

test('diagnostics neither replace originals nor modify the applied checkpoint or pending state',()=>{
 const original=entry.session,checkpoint=entry.session.applied,n=incoming();n.snapshot.hybridStocks.source.table.recordedRevision='changed';
 assert.equal(currentRuntimeOriginalsMatch(entry,n,f.now,()=>{}),false);assert.equal(entry.session,original);assert.equal(entry.session.applied,checkpoint);assert.equal(entry.session.draft,null);
 r.dispose();
});
