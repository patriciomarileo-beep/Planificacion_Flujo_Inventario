import test from 'node:test';import assert from 'node:assert/strict';import{writeFileSync}from'node:fs';
import {source,h} from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-hybrid-financial-calendar.fixtures.mjs';
const path='../../../../components/menus/flujo-inventario-gtc/compartido/';
const {createIntermediatePlanningAdapter}=await import(path+'intermediate-planning-adapter.ts');
const {preparePlanningRuntime,createPlanningRuntimeRegistry,EXPERIMENTAL_PLANNING_POLICIES:policies}=await import(path+'planning-scenario-runtime.ts');
const {createPlanningRuntimeEditor}=await import(path+'planning-scenario-editor.ts');
const {packPlanningEditorReply}=await import(path+'planning-scenario-editor-wire.ts');
const {createPlanningEditorEngine}=await import(path+'planning-scenario-editor-engine.ts');
const {recoverPlanningScenarioSession}=await import(path+'planning-scenario-recovery.ts');
const {freezeScenario}=await import(path+'planning-scenario-model.ts');
const {financialGraphEqual}=await import(path+'planning-scenario-financial-integrity.ts');
const {createHybridPlanClient,hybridAppliedSaved}=await import(path+'planning-hybrid-plan-client.ts');
const {encodeHybridBrowserCheckpoint,browserArchiveHash,decodeHybridBrowserPacket}=await import('./hybrid-plan-browser.ts');
const {localBackend}=await import('./hybrid-plan-save.fixtures.mjs');
const {createHybridPlanEndpoints}=await import('./hybrid-plan-endpoints.ts');
const dto=JSON.parse(JSON.stringify({...source,adapter:undefined,viewInput:{...h.f.input,finance:{snapshot:h.s,active:true,loading:false,error:null},commercial:{distribution:h.c,source:h.t,loading:false,error:null},projectedReceipts:null,replenishment:h.d,coverageHorizon:h.h}}));
const context=h.f.context,identity=h.s.hybridReceipts.source.identity,now=h.f.now;
const viewInput={...dto.viewInput,now:()=>now},adapter=createIntermediatePlanningAdapter(viewInput);
const input={...dto,viewInput,adapter,input:{...dto.input,readScope:s=>adapter.read(s)}};
const prepared=await preparePlanningRuntime(input);
const user={email:'persistencia.local@forus.cl',personId:'local-only',role:'PLANIFICADOR FINANCIERO',allowedBrands:['CATERPILLAR']};
const validity={snapshotCheckedAt:new Date(now-1000).toISOString(),snapshotExpiresAt:new Date(now+300000).toISOString(),catalogExpiresAt:new Date(now+3600000).toISOString()};
function worker(){let engine,binding,recovered=false;return{onmessage:null,onerror:null,terminate(){},async postMessage(m){
 try{if(m.init){binding=m.binding;const checkpoint=m.init.savedPacket?(await decodeHybridBrowserPacket(m.init.savedPacket)).checkpoint:m.init.checkpoint;const saved=checkpoint?recoverPlanningScenarioSession(freezeScenario(checkpoint),m.init.policies):undefined;
 recovered=!!saved;engine=createPlanningEditorEngine(saved?.original??m.init.original,saved?.sources??m.init.sources,m.init.policies,()=>now,saved);if(saved)queueMicrotask(()=>this.onmessage?.({data:{id:0,binding,ready:true}}));return;}
 if(m.archive){const saved=engine.getSession();if(saved.applied.version!==m.archive.version||saved.draft)throw Error('Applied changed');void encodeHybridBrowserCheckpoint(saved).then(async bytes=>this.onmessage?.({data:{id:m.id,binding,archive:bytes,digest:await browserArchiveHash(bytes),appliedVersion:saved.applied.version}})).catch(error=>this.onmessage?.({data:{id:m.id,binding,error:error.message}}));return;}
 const result=engine.run(m.message);queueMicrotask(()=>this.onmessage?.({data:recovered?{id:m.id,binding,packed:packPlanningEditorReply(result,engine.getSession().original)}:{id:m.id,binding,result}}));
 }catch(error){queueMicrotask(()=>this.onmessage?.({data:{id:m.id,binding,error:error.message}}));}
 }};}
const registry=createPlanningRuntimeRegistry(async()=>prepared,identity,(entry,p,notify,_w,current,retain)=>createPlanningRuntimeEditor(entry,p,notify,worker,current,retain),()=>now,()=>true);
const entry=await registry.prepare('stage6-automatic',input),key=registry.contextKey(context);registry.observe(key,entry.key,validity);
const editor=registry.editor(entry),cell={key:'stage6-botin-sales',scope:{kind:'type',gender:'MUJER',type:'BOTIN'},month:12,field:'sales'};
const database=localBackend(),calls=[],origin='http://localhost:3101';let lose=false,denied=false,liveSession=prepared.session;
const api=createHybridPlanEndpoints({mode:'local-simulation',origin,projectId:'forus-analitica-test-datalake',maximumBytesBilled:'1000000000',now:()=>now,policies,
 authorize:async()=>({user:denied?null:user,permissionScope:identity.permissionScope,status:denied?403:200}),original:async()=>({session:liveSession,validity,policies}),backend:database.backend});
const fetcher=async(url,options={})=>{calls.push({url,method:options.method??'GET',id:options.headers?.['Idempotency-Key']});const req=new Request(new URL(url,origin),{...options,headers:{...options.headers,origin}});const r=await api[options.method??'GET'](req);if(lose&&options.method==='POST'&&r.ok){lose=false;throw TypeError('lost response');}return r;};
const client=createHybridPlanClient(registry,fetcher);
const edit=async(ed,value)=>{ed.text(cell,value,'');assert(await ed.commit(cell));assert(await ed.apply(),ed.snapshot().error);};
test.afterEach(()=>global.gc?.());
test.after(()=>console.log('SIMULATOR_PEAK_RSS_BYTES',process.resourceUsage().maxRSS*1024));
test('Stage 6 Modify Apply Save persists every unopened scope through browser gzip and the Stage 5 coordinator',async()=>{
 await edit(editor,'100');assert.equal(entry.session.applied.version,1);await client.save(entry);
 assert.equal(client.state(key).error,null);assert.equal(client.state(key).confirmation.months.length,12);assert.deepEqual(Object.fromEntries(Object.entries(database.state).map(([k,v])=>[k,v.length])),{general:12,gender:60,type:300});
 assert(calls.some(c=>c.method==='POST'));assert.deepEqual(client.state(key).savedApplied,{version:entry.session.applied.version,publicationId:entry.session.applied.publicationId,publicationDomain:entry.session.applied.publicationDomain});
});
test('Stage 6 repeated saves require explicit confirmation; cancel performs no write',async()=>{
 const before=database.calls;await client.save(entry);assert(client.state(key).replacement);assert.equal(database.calls,before);client.cancel(key);assert.equal(database.calls,before);assert.equal(client.state(key).replacement,null);
});
test('Stage 6 Recover restores the exact applied checkpoint in the SAME editor and keeps automatic state separate',async()=>{
 const automatic=entry.session;await client.recover(entry);assert.equal(client.state(key).error,null);assert(registry.savedSelected(key));
 const saved=registry.saved(key);assert(financialGraphEqual(saved.session,automatic));assert.notEqual(saved,entry);assert.equal(saved.session.applied.version,1);
 const registeredOriginal=saved.session.original;await edit(registry.editor(saved),'101');assert(saved.session.original===registeredOriginal,'Compact replies must retain the registered immutable original');assert.equal(saved.session.applied.version,2);assert(entry.session===automatic,'Automatic checkpoint was modified');
 const applied=saved.session.applied;const ed=registry.editor(saved);ed.text(cell,'102','101');assert(await ed.commit(cell));assert(await ed.discard());assert(financialGraphEqual(saved.session.applied,applied));
 client.original(saved);assert(!registry.savedSelected(key));assert(entry.session===automatic,'Automatic checkpoint was modified');
});
test('Stage 6 explicit confirmed replacement preserves a new edit and all three table keys',async()=>{
 const saved=registry.saved(key);registry.selectSaved(key,true);await client.save(saved);assert(client.state(key).replacement);
 await client.confirm(key);assert.equal(client.state(key).error,null);assert.equal(new Set(Object.values(database.state).flat().map(r=>r.ID_GUARDADO)).size,1);
 await client.recover(saved);assert.equal(registry.saved(key).session.applied.version,2);assert.equal(client.state(key).error,null);
 const recovered=registry.saved(key),ed=registry.editor(recovered);ed.text(cell,'102','101');assert(await ed.commit(cell));assert(await ed.discard());assert(hybridAppliedSaved(recovered.session.applied,client.state(key).savedApplied));assert.equal(Object.keys(client.state(key).savedApplied).length,3);
});
test('Stage 6 repeated recovery reauthorizes and reuses the same verified checkpoint and Worker',async()=>{await client.recover(registry.saved(key));const before=registry.saved(key);await client.recover(before);assert(registry.saved(key)===before,'Identical recovery replaced its Worker');assert.equal(client.state(key).error,null);});

test('Stage 6 a lost HTTP response retries the same request id without a second commit',async()=>{
 const saved=registry.saved(key);await client.save(saved);const before=database.calls;lose=true;await client.confirm(key);assert(client.state(key).error);assert.equal(database.calls,before+1);
 const id=calls.filter(c=>c.method==='POST').at(-1).id;await client.save(saved);assert.equal(client.state(key).error,null);assert.equal(database.calls,before+1);assert.equal(calls.filter(c=>c.method==='POST').at(-1).id,id);
});
test('Stage 6 pending modifications cannot be saved or replaced by recovery',async()=>{
 const saved=registry.saved(key),ed=registry.editor(saved),before=saved.session.applied;ed.text(cell,'103','101');assert(await ed.commit(cell));
 const writes=database.calls;await client.save(saved);assert.match(client.state(key).error,/Aplica o descarta/);await client.recover(saved);assert(financialGraphEqual(saved.session.applied,before));assert(saved.session.draft);assert.equal(database.calls,writes);assert(await ed.discard());
});
test('Stage 6 authorization errors retain the applied scenario and do not mean empty storage',async()=>{
 const saved=registry.saved(key),before=saved.session;denied=true;await client.recover(saved);assert(client.state(key).error);assert(saved.session===before,'Retained checkpoint was replaced');denied=false;
});
test('Stage 6 saved plans survive expiry and resume only after compatible revalidation',async()=>{
 await client.recover(registry.saved(key));const saved=registry.saved(key),before=saved.session;
 const {planningRuntimeEntryCurrent,planningRuntimeEntryReadable}=await import(path+'planning-scenario-runtime.ts');
 registry.suspend(key,'Consecutive transient 502');assert(!planningRuntimeEntryCurrent(saved));assert(planningRuntimeEntryReadable(saved,identity,true));assert(saved.session===before,'Retained checkpoint was replaced');
 registry.observe(key,entry.key,validity);assert(planningRuntimeEntryCurrent(saved));assert(saved.session===before,'Retained checkpoint was replaced');
 const ed=registry.editor(saved);ed.text(cell,'104','101');const commit=ed.commit(cell);registry.suspend(key,'502 while evaluation in flight');await new Promise(r=>setImmediate(r));
 assert(financialGraphEqual(saved.session.applied,before.applied));registry.observe(key,entry.key,validity);assert(await commit);assert(saved.session.draft);assert(await ed.discard());assert(financialGraphEqual(saved.session.applied,before.applied));
});
test('Stage 6 changed financial originals keep the exact saved checkpoint read-only',async()=>{
 const before=registry.saved(key).session;const base=prepared.session.original,inv=base.inventory;liveSession={...prepared.session,original:{...base,inventory:{...inv,scopes:inv.scopes.map((scope,i)=>i?scope:{...scope,months:scope.months.map((m,j)=>j?m:{...m,closing:m.closing+1})})}}};
 await client.recover(registry.saved(key));const saved=registry.saved(key);assert.equal(client.state(key).error,null);assert.equal(saved.saved.packet.recovery.sourceState,'changed');assert(!saved.saved.editable);assert(financialGraphEqual(saved.session.applied,before.applied));assert(financialGraphEqual(saved.session.original,before.original));
 liveSession=prepared.session;await client.recover(saved);assert(registry.saved(key).saved.editable);
});
test('Stage 6 a recovered Hybrid cannot register in Current or TBX registries',async()=>{
 const saved=registry.saved(key);for(const model of ['current','tbx']){const other=createPlanningRuntimeRegistry(undefined,{...identity,model});await assert.rejects(other.installSaved(saved.session,saved.saved.packet));assert.equal(other.stats().entries,0);}
});
test('Stage 6 the public endpoint is still closed before all I/O',async()=>{
 const blocked=createHybridPlanEndpoints();for(const method of ['GET','POST'])assert.equal((await blocked[method](new Request(origin+'/plan',{method}))).status,423);
});
test('Stage 6 fixtures for isolated Next are captured data, not a production source',async()=>{
 if(process.env.HYBRID_STAGE6_ARTIFACT_DIR){const out=process.env.HYBRID_STAGE6_ARTIFACT_DIR;writeFileSync(out+'/source.json',JSON.stringify(dto));writeFileSync(out+'/identity.json',JSON.stringify({identity,now,user,context}));
 const {capturedSources}=await import(path+'planning-hybrid-inventory-sources.fixtures.mjs');const {createHybridInventorySourceReader}=await import('../../../../app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/hybrid-sources/reader.ts');const f=capturedSources();const bundle=await createHybridInventorySourceReader(f.readLedger,f.readText,()=>now).read(context,identity);writeFileSync(out+'/bundle.json',JSON.stringify(bundle));}
});

async function lifecycleSource(){if(!registry.saved(key)){await client.save(entry);assert.equal(client.state(key).error,null);await client.recover(entry);assert.equal(client.state(key).error,null);}return registry.saved(key);}
test('Stage 6 StrictMode cleanup allows a subsequent saved-plan recovery',async()=>{
 const source=await lifecycleSource(),r=createPlanningRuntimeRegistry(async()=>prepared,identity,(entry,p,notify,_w,current,retain)=>createPlanningRuntimeEditor(entry,p,notify,worker,current,retain),()=>now,()=>true);
 r.dispose();const automatic=await r.prepare('strictmode-original',input),context=r.contextKey(h.f.context);r.observe(context,automatic.key,validity);
 const restored=await r.installSaved(source.session,source.saved.packet);r.selectSaved(context,true);
 assert(financialGraphEqual(restored.session.applied,source.session.applied));assert.equal(restored.saved.ready,true);r.dispose();
});
test('Stage 6 disposing an initializing recovery cancels its Worker before installation',async()=>{
 const source=await lifecycleSource();let reject;const r=createPlanningRuntimeRegistry(undefined,identity,()=>({ready:new Promise((_,no)=>{reject=no;}),dispose(){reject(Error('closed initialization'));}}),()=>now,()=>true);
 const pending=r.installSaved(source.session,source.saved.packet);r.dispose();await assert.rejects(pending,/closed initialization/);assert.equal(r.stats().entries,0);assert.equal(r.saved(key),null);
});
