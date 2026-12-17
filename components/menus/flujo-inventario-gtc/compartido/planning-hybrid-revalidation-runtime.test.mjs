import test,{mock} from 'node:test';
import assert from 'node:assert/strict';
import {f,recorded,runtimeSource} from './planning-hybrid-stocks.fixtures.mjs';
const {createPlanningRuntimeRegistry,preparePlanningRuntime,planningRuntimeContextKey,planningRuntimeEntryCurrent,planningRuntimeEntryReadable,EXPERIMENTAL_PLANNING_POLICIES}=await import('./planning-scenario-runtime.ts');
const {createPlanningEditorEngine}=await import('./planning-scenario-editor-engine.ts');
const {planningRuntimeValidity}=await import('./planning-scenario-runtime-identity.ts');
mock.method(Date,'now',()=>f.now);
const p=await runtimeSource(),prepared=await preparePlanningRuntime(p.source);
const context=planningRuntimeContextKey(f.context,recorded.identity);
test('120 fast/slow navigation transitions retain exact applied and draft across expiry, repeated faults and recovery',async()=>{
 let access=true,builds=0;
 const registry=createPlanningRuntimeRegistry(async()=>{builds++;return prepared;},recorded.identity,undefined,undefined,()=>access);
 const entry=await registry.prepare('stable',p.source);registry.observe(context,entry.key,planningRuntimeValidity(p.snapshot,p.source.indicators.catalog));
 const engine=createPlanningEditorEngine(entry.session.original,entry.session.sources,EXPERIMENTAL_PLANNING_POLICIES);
 const cell={key:'stable-BOTIN12',scope:{kind:'type',gender:'MUJER',type:'BOTIN'},month:12,field:'sales'};
 let reply=engine.run({kind:'commit',cell,text:'100'});assert.equal(reply.error,null);
 reply=engine.run({kind:'apply',sources:entry.session.sources});assert.equal(reply.error,null);
 reply=engine.run({kind:'commit',cell,text:'101'});assert.equal(reply.error,null);entry.session=reply.session;
 const session=entry.session,applied=session.applied,draft=session.draft;assert(draft);
 const navigation=[['__GTC_ALL__','__GTC_ALL__'],['"MUJER"','__GTC_ALL__'],['"MUJER"','"BOTIN"'],['"MUJER"','__GTC_ALL__'],['__GTC_ALL__','__GTC_ALL__']];
 for(let cycle=0;cycle<24;cycle++){
  const now=f.now+cycle*60000;
  if(cycle%4===0)registry.observe(context,entry.key,{snapshotCheckedAt:new Date(now).toISOString(),snapshotExpiresAt:new Date(now+300000).toISOString(),catalogExpiresAt:new Date(now+3600000).toISOString()});
  else registry.suspend(context,'Transient complementary 502');
  for(const [gender,type] of navigation){
   assert(planningRuntimeEntryReadable(entry,recorded.identity,access,now));
   if(gender!=='__GTC_ALL__')assert(registry.read(entry,{...f.context,collection:'__GTC_ALL__',gender,type},true).rows.length);
   assert.equal(entry.session,session);assert.equal(entry.session.applied,applied);assert.equal(entry.session.draft,draft);
  }
 }
 assert.equal(builds,1);assert.equal(planningRuntimeEntryCurrent(entry),false);
 assert(planningRuntimeEntryReadable(entry,recorded.identity,access,Date.parse(entry.validity.snapshotExpiresAt)+1));
 access=false;assert.equal(planningRuntimeEntryReadable(entry,recorded.identity,access),false);
 assert.throws(()=>registry.read(entry,{...f.context,collection:'__GTC_ALL__',gender:'"MUJER"',type:'"BOTIN"'}),/autorizaci/);
 for(const identity of [{...recorded.identity,model:'current'},{...recorded.identity,model:'tbx'},{...recorded.identity,permissionScope:'other'}])
  assert.equal(planningRuntimeEntryReadable(entry,identity,true),false);
 assert.equal(entry.session,session);registry.dispose();
});


const {createPlanningRuntimeEditor}=await import('./planning-scenario-editor.ts');
for(const kind of ['commit','apply'])test('Hybrid defers an in-flight '+kind+' reply through transient failure, then resumes only the identical sources',async()=>{
 let fresh=true,authorized=true,worker;const entry={...prepared,key:'deferred',binding:{identity:recorded.identity,context,source:'deferred'}};
 const transport=()=>{let evaluator,binding;worker={onmessage:null,onerror:null,reply:null,terminate(){},postMessage(m){
  if(m.init){binding=m.binding;evaluator=createPlanningEditorEngine(m.init.original,m.init.sources,m.init.policies);return;}
  this.reply={data:{id:m.id,binding,result:evaluator.run(m.message)}};
 }};return worker;};
 const editor=createPlanningRuntimeEditor(entry,EXPERIMENTAL_PLANNING_POLICIES,()=>{},transport,()=>fresh&&authorized,()=>authorized);
 const cell={key:'deferred-sales',scope:{kind:'type',gender:'MUJER',type:'BOTIN'},month:12,field:'sales'};
 editor.text(cell,'100','0');let operation=editor.commit(cell);worker.onmessage(worker.reply);
 assert(await operation);
 if(kind==='apply')operation=editor.apply();else{editor.text(cell,'101','100');operation=editor.commit(cell);}
 const session=entry.session,applied=session.applied,draft=session.draft;fresh=false;
 worker.onmessage(worker.reply);assert.equal(entry.session,session);assert.equal(entry.session.applied,applied);assert.equal(entry.session.draft,draft);
 assert.equal(editor.snapshot().canApply,false);assert.match(editor.snapshot().phase,/suspendida/);
 editor.resume();assert.equal(entry.session,session);
 fresh=true;editor.resume();assert(await operation);
 assert.equal(editor.snapshot().error,null);assert.equal(entry.session.applied.version,kind==='apply'?1:0);
 authorized=false;assert.equal(editor.snapshot().canApply,false);editor.dispose();
});
test('revoked access rejects an in-flight reply and never replaces the prior checkpoints',async()=>{
 let authorized=true,worker;const entry={...prepared,key:'revoked',binding:{identity:recorded.identity,context,source:'revoked'}};
 const transport=()=>{let evaluator,binding;worker={onmessage:null,onerror:null,terminate(){},postMessage(m){
  if(m.init){binding=m.binding;evaluator=createPlanningEditorEngine(m.init.original,m.init.sources,m.init.policies);return;}
  this.reply={data:{id:m.id,binding,result:evaluator.run(m.message)}};
 }};return worker;};
 const editor=createPlanningRuntimeEditor(entry,EXPERIMENTAL_PLANNING_POLICIES,()=>{},transport,()=>authorized,()=>authorized);
 const cell={key:'revoked-sales',scope:{kind:'type',gender:'MUJER',type:'BOTIN'},month:12,field:'sales'};
 editor.text(cell,'100','0');const operation=editor.commit(cell),session=entry.session;
 authorized=false;worker.onmessage(worker.reply);assert.equal(await operation,false);assert.equal(entry.session,session);assert.equal(editor.snapshot().canApply,false);editor.dispose();
});

