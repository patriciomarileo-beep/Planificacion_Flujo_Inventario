import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {capturedIndicators} from './planning-scenario-indicators.fixtures.mjs';
import {capturedScenarioInput} from './planning-scenario.fixtures.mjs';
import {runtimeSource,recorded} from './planning-hybrid-stocks.fixtures.mjs';
const {preparePlanningRuntime,createPlanningRuntimeRegistry,planningRuntimeContextKey,EXPERIMENTAL_PLANNING_POLICIES}=await import('./planning-scenario-runtime.ts');
const {planningRuntimeOriginalSignature,planningRuntimeValidity,planningRuntimeSnapshotContent}=await import('./planning-scenario-runtime-identity.ts');
const {currentRuntimeOriginalsMatch}=await import('./planning-current-source-compatibility.ts');
const {createPlanningEditorEngine}=await import('./planning-scenario-editor-engine.ts');
const {createIntermediatePlanningAdapter}=await import('./intermediate-planning-adapter.ts');
const {CURRENT_PLANNING_MODEL}=await import('./planning-data-model.ts');
const captured=await capturedIndicators(),x=captured.c,prior=await capturedScenarioInput(),hybrid=await runtimeSource();
const viewInput={...x.context.input,commercial:{distribution:prior.commercial,loading:false,error:null},replenishment:x.original.inventory.distribution,coverageHorizon:captured.original.indicators.source.horizon};
const adapter=createIntermediatePlanningAdapter(viewInput);
const currentSource={input:{...prior,readScope:s=>adapter.read(s)},adapter,viewInput,inventory:{...x.input},indicators:{...captured.input},generalMonths:x.original.inventory.general.map(m=>({month:m.month,sales:m.sales,cost:m.cost}))};
const fixtures=[{model:'current',identity:CURRENT_PLANNING_MODEL,source:currentSource},{model:'hybrid',identity:recorded.identity,source:hybrid.source}];
const hash=s=>createHash('sha256').update(s).digest('hex');
const framePaths=[[],['hybridReceipts','base'],['hybridStocks','base'],['hybridStocks','base','hybridReceipts','base']];
const at=(snapshot,path)=>path.reduce((value,key)=>value[key],snapshot);
const replaceJobs=s=>{for(const path of framePaths){let frame;try{frame=at(s,path);}catch{continue;}if(frame)for(const source of Object.values(frame.sources))source.jobId='another-execution';}return s;};
const payload=(f)=>{const p=f.source;return {identity:f.identity,context:p.input.context,snapshot:structuredClone(p.inventory.snapshot),catalog:p.indicators.catalog,
 commercial:p.input.totals,distribution:p.input.commercial,businesses:p.input.businesses??null,historyVersion:p.inventory.historyVersion,sourceModifiedAt:p.inventory.sourceModifiedAt,
 history:p.inventory.history,anchor:p.inventory.anchor,generalMonths:p.generalMonths,budget:p.indicators.budget,accounting:p.indicators.accounting,reference:p.indicators.reference};};
const signature=value=>hash(planningRuntimeOriginalSignature(value));
const legacySignature=value=>hash(JSON.stringify({...value,snapshot:{...value.snapshot,checkedAt:undefined,expiresAt:undefined}}));
const cell={key:'BOTIN-sales-12-job-revalidation',scope:{kind:'type',gender:'MUJER',type:'BOTIN'},field:'sales',month:12};
for(const f of fixtures){
 const prepared=await preparePlanningRuntime(f.source),now=f.source.inventory.now,initial=payload(f),key=signature(initial),legacyKey=legacySignature(initial);
 const setup=async(oldKey=false)=>{let builds=0;const registry=createPlanningRuntimeRegistry(async()=>{builds++;return prepared;},f.identity),index=oldKey?legacyKey:key;
  const entry=await registry.prepare(index,f.source),context=planningRuntimeContextKey(f.source.input.context,f.identity);registry.observe(context,index,planningRuntimeValidity(initial.snapshot,initial.catalog));return{registry,entry,context,builds:()=>builds};};
 test(f.model+': all execution IDs change without changing financial signature or provenance',()=>{
  const n=payload(f),oldJob=n.snapshot.sources.financial.jobId;replaceJobs(n.snapshot);assert.equal(signature(n),key);assert.equal(n.snapshot.sources.financial.jobId,'another-execution');assert.equal(f.source.inventory.snapshot.sources.financial.jobId,oldJob);
  assert.notEqual(JSON.stringify(n.snapshot),JSON.stringify(initial.snapshot));
 });
 test(f.model+': execution byte counters stay in evidence but never alter financial identity',async()=>{
  const {registry,entry}=await setup(),n=payload(f);replaceJobs(n.snapshot);
  for(const path of framePaths){let frame;try{frame=at(n.snapshot,path);}catch{continue;}if(frame)for(const s of Object.values(frame.sources))Object.assign(s,{estimatedBytes:123,detailEstimatedBytes:456,processedBytes:0,billedBytes:0});}
  assert.equal(signature(n),key);assert.equal(currentRuntimeOriginalsMatch(entry,n,now),true);assert.equal(n.snapshot.sources.financial.estimatedBytes,123);registry.dispose();
 });
 if(f.model==='hybrid')for(const path of framePaths.slice(1))test('hybrid: nested original '+path.join('.')+' ignores only its reader job ID',()=>{
  const n=payload(f);at(n.snapshot,path).sources.financial.jobId='nested-execution';assert.equal(signature(n),key);
 });
 for(const state of ['original','applied','draft'])for(const legacy of [false,true])test(f.model+': '+state+' session survives job-only refresh'+(legacy?' with its existing legacy key':''),async()=>{
  const {registry,entry,context,builds}=await setup(legacy);
  if(state!=='original'){
   const engine=createPlanningEditorEngine(entry.session.original,entry.session.sources,EXPERIMENTAL_PLANNING_POLICIES);let result=engine.run({kind:'commit',cell,text:'100'});assert.equal(result.error,null);
   if(state==='applied')result=engine.run({kind:'apply',sources:entry.session.sources});assert.equal(result.error,null);entry.session=result.session;
  }
  const session=entry.session,original=session.original,applied=session.applied,draft=session.draft,provenance=JSON.stringify(original.inventory.source.snapshot.sources),n=payload(f);replaceJobs(n.snapshot);
  assert.equal(currentRuntimeOriginalsMatch(entry,n,now),true);assert.equal(signature(n),key);
  const bound=registry.observe(context,entry.key,planningRuntimeValidity(n.snapshot,n.catalog));assert.equal(bound.error,null);assert.equal(bound.entry,entry);assert.equal(registry.retained(context),entry);assert.equal(builds(),1);
  assert.equal(entry.session,session);assert.equal(entry.session.original,original);assert.equal(entry.session.applied,applied);assert.equal(entry.session.draft,draft);assert.equal(JSON.stringify(original.inventory.source.snapshot.sources),provenance);
  assert.equal(entry.session.applied.version,state==='applied'?1:0);assert.equal(!!entry.session.draft,state==='draft');registry.dispose();
 });
 if(f.model==='hybrid')for(const state of ['original','applied','draft'])test('hybrid: '+state+' survives valid acquisition-only changes in every nested original',async()=>{
  const {registry,entry,context,builds}=await setup(),n=payload(f);
  if(state!=='original'){
   const engine=createPlanningEditorEngine(entry.session.original,entry.session.sources,EXPERIMENTAL_PLANNING_POLICIES);
   let reply=engine.run({kind:'commit',cell,text:'100'});assert.equal(reply.error,null);
   if(state==='applied')reply=engine.run({kind:'apply',sources:entry.session.sources});
   assert.equal(reply.error,null);entry.session=reply.session;
  }
  const session=entry.session,applied=session.applied,draft=session.draft;
  for(const path of framePaths){
   const snapshot=at(n.snapshot,path);snapshot.fetchedAt=new Date(Date.parse(snapshot.fetchedAt)+1).toISOString();
   snapshot.checkedAt=new Date(now+1000).toISOString();snapshot.expiresAt=new Date(now+300000).toISOString();
  }
  const {validateObservedPlanningSnapshot}=await import('./observed-inventory-planning.ts');
  validateObservedPlanningSnapshot(n.snapshot,n.context,now+1000);
  assert.equal(signature(n),key);assert(currentRuntimeOriginalsMatch(entry,n,now+1000));
  const observed=registry.observe(context,key,planningRuntimeValidity(n.snapshot,n.catalog));
  assert.equal(observed.error,null);assert.equal(observed.entry.session,session);assert.equal(entry.session.applied,applied);assert.equal(entry.session.draft,draft);assert.equal(builds(),1);
  registry.dispose();
 });
 const changes={amount:n=>{n.snapshot.commercial[0].sales+=1;},revision:n=>{n.snapshot.sources.financial.version='2026-12-01T00:00:00Z';},snapshotRevision:n=>{n.snapshot.revision+=' changed';},table:n=>{n.snapshot.sources.financial.table+=' other';},context:n=>{n.context={...n.context,className:'OTHER'};},permissions:n=>{n.identity={...n.identity,permissionScope:'other'};},model:n=>{n.identity={...n.identity,model:f.model==='current'?'hybrid':'current'};},acquisitionCut:n=>{n.snapshot.fetchedAt='2026-01-01T00:00:00Z';},unrelatedJobField:n=>{n.snapshot.commercial[0].jobId='not-reader-metadata';}};
 if(f.model==='hybrid'){
  delete changes.acquisitionCut;
  changes.financialCut=n=>{n.snapshot.study.coverage.audit.periods[0].year=2023;};
  changes.nestedAmount=n=>{at(n.snapshot,framePaths[3]).commercial[0].sales+=1;};
  changes.directStock=n=>{n.snapshot.hybridStocks.source.table.rows[0].STOCK_COST='123456789';};
  changes.captureResult=n=>{n.snapshot.hybridStocks.source.table.capture.resultHash='changed';};
 }
 for(const [name,mutate]of Object.entries(changes))test(f.model+': job-only exception never authorizes '+name,async()=>{
  const {registry,entry,context}=await setup(),n=payload(f),session=entry.session;replaceJobs(n.snapshot);mutate(n);
  assert.notEqual(signature(n),key);assert.equal(currentRuntimeOriginalsMatch(entry,n,now),false);const observed=registry.observe(context,signature(n),planningRuntimeValidity(n.snapshot,n.catalog));assert.match(observed.error,/revisiones cambiaron/);assert.equal(entry.session,session);registry.dispose();
 });
 test(f.model+': expired or older revalidation stays blocked despite identical job-free content',async()=>{
  const {registry,entry}=await setup();for(const dates of [{expiresAt:new Date(now-1).toISOString()},{checkedAt:new Date(now-1000).toISOString()}]){const n=payload(f);replaceJobs(n.snapshot);Object.assign(n.snapshot,dates);assert.equal(currentRuntimeOriginalsMatch(entry,n,now),false);}registry.dispose();
 });
 test(f.model+': snapshot projection shares financial arrays and never rewrites original evidence',()=>{
  const raw=f.source.inventory.snapshot,oldJob=raw.sources.financial.jobId,content=planningRuntimeSnapshotContent(raw);assert.equal(content.commercial,raw.commercial);assert.equal(content.study,raw.study);assert.equal(raw.sources.financial.jobId,oldJob);assert(!('jobId' in content.sources.financial));
 });
}
