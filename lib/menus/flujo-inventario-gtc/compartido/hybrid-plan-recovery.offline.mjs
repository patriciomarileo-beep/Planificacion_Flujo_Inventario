// Explicit offline integration workload using existing captured sources and a local storage simulator.
// node --max-old-space-size=8192 --expose-gc --test --test-isolation=none lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-recovery.offline.mjs
// The extra heap is for this multi-scenario test process, not application/deployment configuration.
import test from 'node:test';
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {prepared,original,engine,commit,type,gender,general} from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-hybrid-financial-calendar.fixtures.mjs';
const {prepareHybridPlanPersistence:prepare}=await import('./hybrid-plan-persistence.ts');
const {prepareHybridSaveTransaction:transaction}=await import('./hybrid-plan-save-transaction.ts');
const {localBackend}=await import('./hybrid-plan-save.fixtures.mjs');
const {createHybridPlanRecovery:reader,hybridRecoveryResponse,prepareHybridRecoveryQuery,hybridRecoveryOriginalsMatch}=await import('./hybrid-plan-recovery.ts');
const {decodeHybridSaveTransport}=await import('./hybrid-plan-save-transport.ts');
const {financialGraphEqual}=await import('../../../../components/menus/flujo-inventario-gtc/compartido/planning-scenario-financial-integrity.ts');
const {createPlanningEditorEngine}=await import('../../../../components/menus/flujo-inventario-gtc/compartido/planning-scenario-editor-engine.ts');
const {recoverPlanningScenarioSession}=await import('../../../../components/menus/flujo-inventario-gtc/compartido/planning-scenario-recovery.ts');
const {planningSessionOriginalIntact}=await import('../../../../components/menus/flujo-inventario-gtc/compartido/planning-scenario-session.ts');
const {isValidatedFinancialSnapshot,bindRecoveredFinancialSnapshot}=await import('../../../../components/menus/flujo-inventario-gtc/compartido/planning-scenario-financial-validation.ts');
const {freezeScenario}=await import('../../../../components/menus/flujo-inventario-gtc/compartido/planning-scenario-model.ts');
const {EXPERIMENTAL_PLANNING_POLICIES:policies}=await import('../../../../components/menus/flujo-inventario-gtc/compartido/planning-scenario-runtime.ts');
const identity=original.inventory.source.hybridFinancialPreparation.identity;
const metadata={id:'90328723-e3a4-469d-9eea-17445aa3e418',updatedAt:'2026-12-13T14:00:00.000Z',updatedBy:'persistencia.local@forus.cl',identity};
const context={brand:'CATERPILLAR',className:'CALZADO',year:2026};
const expected={general:null,gender:null,type:null},options={projectId:'forus-analitica-test-datalake',maximumBytesBilled:'1000000000'};
const e=engine();assert.equal(commit(e,type,'sales','100').error,null);
assert.equal(e.run({kind:'protect',cell:{key:'protect-margin',scope:type,month:12,field:'margin'},target:type,field:'margin',value:true}).error,null);
assert.equal(e.run({kind:'apply',sources:prepared.session.sources}).error,null);
for(const value of ['100','101']){assert.equal(commit(e,gender,'receipt-assignment',value).error,null);assert.equal(e.run({kind:'apply',sources:prepared.session.sources}).error,null);}
const applied=e.getSession(),plan=prepare(applied,metadata),built=transaction(plan,expected,options),database=localBackend();
await database.backend.submit(built.job,built.fingerprint);
const rows=tables=>['general','gender','type'].flatMap(level=>tables[level].map(row=>({level,rowJson:JSON.stringify(row)})));
const stored=rows(database.state);
const user={email:metadata.updatedBy,personId:'local-only',role:'PLANIFICADOR FINANCIERO',allowedBrands:null};
const now=Date.now(),validity={snapshotCheckedAt:new Date(now-1000).toISOString(),snapshotExpiresAt:new Date(now+60000).toISOString(),catalogExpiresAt:new Date(now+60000).toISOString()};
const req=(id=metadata.id,brand='CATERPILLAR')=>new Request(`http://localhost:3000/recover?year=2026&brand=${brand}&className=CALZADO&id=${id}`);
function deps(overrides={}){
 let calls=0;
 const result={mode:'local-simulation',maximumBytesBilled:options.maximumBytesBilled,policies,now:()=>now,
 authorize:async()=>({user,permissionScope:identity.permissionScope,status:200}),
 backend:{kind:'local-simulation',snapshot:async query=>{calls++;assert.equal(query.params.brand,'CATERPILLAR');return (async function*(){for(const row of stored)yield row;})();}},
 current:async()=>({session:prepared.session,policies,validity}),...overrides};
 return {config:result,get calls(){return calls;}};
}
global.gc?.();
const d=deps(),recovered=await reader(d.config)(req());
global.gc?.();
const cell=(scope,field,month=12)=>({key:JSON.stringify(['post-recovery',scope,field,month]),scope,field,month});
test.beforeEach(t=>console.log('CASE',t.name));
test.afterEach(()=>global.gc?.());
const success=r=>{assert.equal(r.error,null,r.error??'');return r;};
const caseReader=recordRows=>reader(deps({backend:{kind:'local-simulation',snapshot:async()=> (async function*(){for(const row of recordRows)yield row;})()}}).config);

test('one coordinated snapshot restores every saved scope exactly and retains all application counters',()=>{
 assert.equal(d.calls,1);assert(financialGraphEqual(recovered.archive.checkpoint,applied));
 assert.equal(recovered.archive.checkpoint.applied.version,3);assert.equal(recovered.archive.checkpoint.generation,applied.generation);
 assert.equal(recovered.automatic,false);assert.match(recovered.namespace,/saved/);assert.equal(recovered.sourceState,'same');assert.equal(recovered.editable,true);
 assert.equal(planningSessionOriginalIntact(recovered.archive.checkpoint),true);assert.equal(isValidatedFinancialSnapshot(recovered.archive.checkpoint.applied.financial),true);
 assert(Object.isFrozen(recovered.plan.tables.general));
});
test('same editor resumes the exact saved session; shared reservations, protections, original sources and ledgers survive',()=>{
 const editor=recovered.editor();assert.equal(editor,recovered.editor());assert.equal(editor.getSession(),recovered.archive.checkpoint);
 const scenario=editor.getSession().applied.financial.scenario;
 assert(financialGraphEqual(scenario,applied.applied.financial.scenario));assert(scenario.inventory.receiptPlan.targets.some(x=>x.value==='101'));
 assert(scenario.commercialProtections.some(x=>x.field==='margin'));assert(financialGraphEqual(editor.getSession().original,applied.original));
});
for(const scope of [general,gender,type])test('post-recovery edit and discard from '+scope.kind+' keep the applied save unchanged',()=>{
 const editor=recovered.editor(),before=editor.getSession().applied;
 const field=scope.kind==='general'?'receipt-budget':scope.kind==='gender'?'receipt-assignment':'sales';
 const value=scope.kind==='general'?String(Number(before.financial.scenario.inventory.distribution.months.find(m=>m.month===12).budget)+1):scope.kind==='gender'?'102':'101';
 try { success(editor.run({kind:'commit',cell:cell(scope,field),text:value}));assert(editor.getSession().draft); }
 finally { success(editor.run({kind:'discard'})); }
 assert.equal(editor.getSession().applied,before);assert.equal(editor.getSession().draft,null);
});
let roundTrip=null;
test('edit, Apply, second simulated save and coordinated recovery preserve the NEW applied state',async()=>{
 const editor=recovered.editor();success(editor.run({kind:'commit',cell:cell(type,'sales'),text:'101'}));
 success(editor.run({kind:'apply',sources:applied.sources}));const next=editor.getSession();assert.equal(next.applied.version,4);
 assert.equal(applied.applied.version,3);assert.equal(e.getSession(),applied);
 const ids=next.applied.commercial.operations.map(o=>o.command.id);assert.equal(new Set(ids).size,ids.length);assert(ids.some(id=>id.includes('recovered-')));
 const meta={...metadata,id:'ad239a1d-0341-4ca2-ae9e-3af99235c997',updatedAt:'2026-12-13T14:10:00.000Z'};
 const {validateHybridSaveCheckpoint}=await import('./hybrid-plan-save-coordinator.ts');validateHybridSaveCheckpoint(next,prepared.session,policies);
 const seen=new WeakSet(),stack=[next];let objects=0,properties=0;
 while(stack.length){const value=stack.pop();if(!value||typeof value!=='object'||seen.has(value))continue;seen.add(value);objects++;const keys=Object.keys(value);properties+=keys.length;for(const key of keys)stack.push(value[key]);}
 console.log('RECOVERED_GRAPH_SIZE',JSON.stringify({objects,properties}));
 const packet=prepare(next,meta),second=transaction(packet,recovered.expected,options);await database.backend.submit(second.job,second.fingerprint);
 if(process.env.HYBRID_RECOVERY_BENCH_DIR){
  const {encodeHybridSaveTransport}=await import('./hybrid-plan-save-transport.ts');
  const wire=encodeHybridSaveTransport({version:1,plan:packet,expected:recovered.expected});
  const destination=process.env.HYBRID_RECOVERY_BENCH_DIR;
  writeFileSync(destination+'/roundtrip-wire.gz',wire.body);writeFileSync(destination+'/roundtrip-wire-headers.json',JSON.stringify(wire.headers));
 }

 const latestReader=caseReader(rows(database.state)),again=await latestReader(req(meta.id));
 assert(financialGraphEqual(again.archive.checkpoint,next));assert.equal(again.archive.checkpoint.applied.version,4);
 assert.notEqual(again.namespace,recovered.namespace);assert.equal(again.editor().getSession(),again.archive.checkpoint);
 assert.deepEqual(database.state.general.map(r=>r.ID_GUARDADO),Array(12).fill(meta.id));
 assert(financialGraphEqual(recovered.archive.checkpoint,applied));
 roundTrip={appliedVersion:again.archive.checkpoint.applied.version,archive:packet.sizes,requestBytes:second.requestBytes,objects,properties,counts:Object.fromEntries(['general','gender','type'].map(l=>[l,again.plan.tables[l].length]))};
});
test('historical inputs remain protected after recovery and a rejected edit preserves saved financial values',()=>{
 const editor=recovered.editor(),before=editor.getSession().applied;
 assert(editor.run({kind:'commit',cell:cell(type,'sales',1),text:'999'}).error);assert.equal(editor.getSession().applied,before);
});
test('restoring an edited saved cell uses existing Restore; Discard brings back its saved value',()=>{
 const editor=recovered.editor(),before=editor.getSession().applied;
 success(editor.run({kind:'restore',cell:cell(type,'sales')}));assert(editor.getSession().draft);
 success(editor.run({kind:'discard'}));assert.equal(editor.getSession().applied,before);
});
test('response transport is bounded, compressed and reproduces the three-level packet',async()=>{
 const response=hybridRecoveryResponse(recovered);assert.equal(response.status,200);assert.equal(response.headers.get('x-hybrid-plan-mode'),'saved');
 const length=(await response.clone().arrayBuffer()).byteLength;assert(length<8*1024*1024);
 const request=new Request('http://localhost:3000/transport',{method:'POST',body:response.body,headers:response.headers,duplex:'half'});
 const decoded=await decodeHybridSaveTransport(request);assert(financialGraphEqual(decoded.plan.tables,recovered.plan.tables));
 assert(roundTrip,'The second save and recovery must succeed before reporting a round trip.');
 const result={records:stored.length,counts:Object.fromEntries(['general','gender','type'].map(l=>[l,plan.tables[l].length])),responseBytes:length,
 jsonBytes:plan.sizes.jsonBytes,originalAppliedVersion:applied.applied.version,newAppliedVersion:roundTrip.appliedVersion,newSave:roundTrip,exactRoundTrip:true,publication:'blocked',bigqueryReads:0,bigqueryWrites:0};
 writeFileSync(new URL('../../../../stage4-results.json',import.meta.url),JSON.stringify(result,null,2));console.log('RECOVERY',JSON.stringify(result));
});
test('a detached unverified object cannot bootstrap the shared editor or bypass financial proof validation',()=>{
 const clone=freezeScenario(structuredClone(applied));assert.throws(()=>createPlanningEditorEngine(clone.original,clone.sources,policies,()=>Date.now(),clone));
 assert.throws(()=>bindRecoveredFinancialSnapshot(clone.applied.financial,clone.applied.financial,clone.applied.commercial));
});
test('forged accounting or applied metadata cannot become a registered recovery proof',()=>{
 for(const changed of [
  freezeScenario({...applied,applied:{...applied.applied,version:999}}),
  freezeScenario({...applied,applied:{...applied.applied,financial:{...applied.applied.financial,accounting:[]}}}),
 ])assert.throws(()=>recoverPlanningScenarioSession(changed,policies));
});
for(const [name,mutate] of [
 ['missing General',r=>r.filter(x=>x.level!=='general')],['missing Gender',r=>r.filter(x=>x.level!=='gender')],['missing Type',r=>r.filter(x=>x.level!=='type')],
 ['missing month',r=>r.slice(1)],['duplicate row',r=>[...r,r[0]]],
 ['another save id',r=>r.map((x,i)=>i?x:{...x,rowJson:JSON.stringify({...JSON.parse(x.rowJson),ID_GUARDADO:'ad239a1d-0341-4ca2-ae9e-3af99235c997'})})],
 ['Patricio independently changed General using SAME id',r=>r.map((x,i)=>i?x:{...x,rowJson:JSON.stringify({...JSON.parse(x.rowJson),STOCK_FINAL:123})})],
 ['corrupt detail',r=>r.map((x,i)=>i?x:{...x,rowJson:JSON.stringify({...JSON.parse(x.rowJson),DETALLE_JSON:'broken'})})],
 ['unknown level',r=>[{...r[0],level:'business'}]],
 ['oversized row',r=>[{level:'general',rowJson:' '.repeat(2*1024*1024+65537)}]],
])test(name+' is rejected without altering an already recovered plan',async()=>{
 const before=recovered.archive.checkpoint;await assert.rejects(caseReader(mutate(stored))(req()));assert.equal(recovered.archive.checkpoint,before);assert.equal(recovered.editor().getSession().original,before.original);
});
test('no records means not found; it never creates an empty or zero-valued plan',async()=>{
 await assert.rejects(caseReader([])(req()),e=>e.status===404);
});
for(const [name,config,status] of [
 ['unauthenticated',{authorize:async()=>({user:null,status:401,permissionScope:''})},401],
 ['unauthorized brand',{authorize:async()=>({user:{...user,allowedBrands:['KEDS']},status:200,permissionScope:identity.permissionScope})},403],
 ['different permission scope',{authorize:async()=>({user,status:200,permissionScope:'another-scope'})},403],
 ['public reader blocked',{mode:'blocked'},423],
 ['reader failure',{backend:{kind:'local-simulation',snapshot:async()=>{throw Error('SQL must not leak');}}},503],
 ['failure while streaming',{backend:{kind:'local-simulation',snapshot:async()=> (async function*(){yield stored[0];throw Error('read failed');})()}},503],
])test(name,async()=>{const before=recovered.archive.checkpoint;await assert.rejects(reader(deps(config).config)(req()),e=>e.status===status);assert.equal(recovered.archive.checkpoint,before);});
for(const [name,current,state] of [
 ['changed revision',async()=>({session:{...prepared.session,sources:{...prepared.session.sources,catalogRevision:'new-revision'}},policies,validity}),'changed'],
 ['changed original amount with unchanged revision',async()=>({session:{...prepared.session,original:{...prepared.session.original,version:99}},policies,validity}),'changed'],
 ['unavailable source check',async()=>{throw Error('cached sources unavailable');},'unverifiable'],
])test(name+' preserves the exact stored plan in read-only mode',async()=>{
 const result=await reader(deps({current}).config)(req());assert.equal(result.sourceState,state);assert.equal(result.editable,false);
 assert(financialGraphEqual(result.archive.checkpoint,applied));assert.throws(()=>result.editor());
});
test('an authorized viewer may recover a plan but cannot open its editor',async()=>{
 const result=await reader(deps({authorize:async()=>({user:{...user,role:'EJECUTIVO COMERCIAL'},status:200,permissionScope:identity.permissionScope})}).config)(req());
 assert.equal(result.editable,false);assert(result.reasons.includes('read-only-role'));assert.throws(()=>result.editor());
});
test('only execution metadata changes do not replace or invalidate the saved financial inputs',()=>{
 const s=applied.original,source=s.inventory.source,snapshot=source.snapshot;
 const sources=Object.fromEntries(Object.entries(snapshot.sources).map(([k,v])=>[k,{...v,jobId:'different-job'}]));
 const updated=freezeScenario({...s,inventory:{...s.inventory,source:{...source,snapshot:{...snapshot,sources,checkedAt:'2099-01-01T00:00:00.000Z'}}}});
 assert(hybridRecoveryOriginalsMatch(s,updated));assert.equal(applied.original,s);
});
test('query is a single bounded snapshot of the three active tables, never the General-only version table',()=>{
 const query=prepareHybridRecoveryQuery(context,options.maximumBytesBilled);
 assert.equal((query.query.match(/UNION ALL/g)||[]).length,2);assert(!query.query.includes('_VERSION'));assert(!query.query.includes('@saveId'));
 assert(query.query.includes('FORMAT_TIMESTAMP'));assert.equal(query.params.rowLimit,12001);assert.equal(query.maximumBytesBilled,options.maximumBytesBilled);
 assert.equal(query.useQueryCache,false);assert(!query.query.includes('SELECT *'));assert(!query.query.includes('INSERT'));
});

test('expired current sources retain the saved plan without authorizing stale editing',async()=>{
 const result=await reader(deps({current:async()=>({session:prepared.session,policies,validity:{...validity,snapshotExpiresAt:new Date(now-1).toISOString()}})}).config)(req());
 assert.equal(result.sourceState,'unverifiable');assert.equal(result.editable,false);assert(financialGraphEqual(result.archive.checkpoint,applied));
});
test('row count and total byte budgets stop streamed reads before activation',async()=>{
 const minimal=JSON.stringify({ID_GUARDADO:metadata.id});
 const backend={kind:'local-simulation',snapshot:async()=> (async function*(){for(let i=0;i<12001;i++)yield {level:'general',rowJson:minimal};})()};
 await assert.rejects(reader(deps({backend}).config)(req()),e=>e.status===413);
 const oversized={kind:'local-simulation',snapshot:async()=> (async function*(){for(let i=0;i<25;i++)yield {level:'general',rowJson:JSON.stringify({...JSON.parse(stored[0].rowJson),DETALLE_JSON:' '.repeat(1024*1024)})};})()};
 await assert.rejects(reader(deps({backend:oversized}).config)(req()),e=>e.status===413);
});

test('version-zero saved plans also resume the same editor without inventing financial applications',async()=>{
 const meta={...metadata,id:'cf239a1d-0341-4ca2-ae9e-3af99235c997'},packet=prepare(prepared.session,meta);
 const result=await caseReader(rows(packet.tables))(req(meta.id));assert.equal(result.archive.checkpoint.applied.version,0);
 assert(financialGraphEqual(result.archive.checkpoint,prepared.session));assert.equal(result.editor().getSession(),result.archive.checkpoint);
});
test('changed current planning policies retain the archive but cannot activate editing',async()=>{
 const result=await reader(deps({current:async()=>({session:prepared.session,policies:{...policies,id:'other-policy'},validity})}).config)(req());
 assert.equal(result.sourceState,'same');assert.equal(result.editable,false);assert(result.reasons.includes('policies-changed'));assert.throws(()=>result.editor());
});

// Stage 4.1: reuse immutable recovery results, never a user's mutable editor.
test('consecutive recoveries reuse the verified archive and retain all 372 records',async()=>{
 const local=deps(),read=reader(local.config),first=await read(req());
 for(let i=0;i<3;i++){
  const next=await read(req());assert.notEqual(next,first);assert.equal(next.archive.checkpoint,first.archive.checkpoint);
  assert.deepEqual(Object.values(next.plan.tables).map(r=>r.length),[12,60,300]);
  assert(financialGraphEqual(next.archive.checkpoint,applied));assert.equal(next.editable,true);
 }
});
test('concurrent recovery performs one read but creates independent editors and drafts',async()=>{
 let reads=0,auth=0;const config=deps({authorize:async()=>{auth++;return{user,status:200,permissionScope:identity.permissionScope};},
  backend:{kind:'local-simulation',snapshot:async()=>{reads++;await new Promise(r=>setTimeout(r,5));return(async function*(){for(const row of stored)yield row;})();}}}).config;
 const read=reader(config),results=await Promise.all(Array.from({length:4},()=>read(req())));assert.equal(reads,1);assert.equal(auth,8);
 const first=results[0].editor(),other=results[1].editor();assert.notEqual(first,other);
 assert.equal(first.getSession().applied,other.getSession().applied);
 success(first.run({kind:'commit',cell:cell(type,'sales'),text:'102'}));
 assert(first.getSession().draft);assert.equal(other.getSession().draft,null);
 assert.equal(other.getSession().applied,results[1].archive.checkpoint.applied);
 success(first.run({kind:'discard'}));assert.equal(other.getSession().draft,null);
});
test('corporate authorization is checked again after a shared read completes',async()=>{
 let auth=0;const local=deps({authorize:async()=>++auth===1?{user,status:200,permissionScope:identity.permissionScope}:{user:null,status:403,permissionScope:''}});
 await assert.rejects(reader(local.config)(req()),e=>e.status===403&&e.code==='recovery-auth');assert.equal(auth,2);
 assert(financialGraphEqual(recovered.archive.checkpoint,applied));
});
test('a different permission scope cannot reuse a warmed financial proof or expose its rows',async()=>{
 const local=deps({authorize:async()=>({user,status:200,permissionScope:identity.permissionScope+'-changed'})});
 await assert.rejects(reader(local.config)(req()),e=>e.status===403);assert(financialGraphEqual(recovered.archive.checkpoint,applied));
});

test('saved Hybrid comparison preserves the stability fix for acquisition times, including nested source snapshots',()=>{
 const s=applied.original;
 const renew=snapshot=>({...snapshot,fetchedAt:'2099-01-01T00:00:00.000Z',
  ...(snapshot.hybridReceipts?{hybridReceipts:{...snapshot.hybridReceipts,base:renew(snapshot.hybridReceipts.base)}}:{}),
  ...(snapshot.hybridStocks?{hybridStocks:{...snapshot.hybridStocks,base:renew(snapshot.hybridStocks.base)}}:{})});
 const updated=freezeScenario({...s,inventory:{...s.inventory,source:{...s.inventory.source,snapshot:renew(s.inventory.source.snapshot)}}});
 assert(hybridRecoveryOriginalsMatch(s,updated));
 const changed=freezeScenario({...s,inventory:{...s.inventory,source:{...s.inventory.source,snapshot:{...s.inventory.source.snapshot,revision:'changed'}}}});
 assert.equal(hybridRecoveryOriginalsMatch(s,changed),false);
});
