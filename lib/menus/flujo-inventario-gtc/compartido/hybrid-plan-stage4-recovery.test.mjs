import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {brotliCompressSync,brotliDecompressSync,gzipSync,constants} from 'node:zlib';
import {syntheticMerrellTextSource,now} from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-hybrid-text.fixtures.mjs';
const component='../../../../components/menus/flujo-inventario-gtc/compartido/';
const {preparePlanningRuntime,EXPERIMENTAL_PLANNING_POLICIES:policies}=await import(component+'planning-scenario-runtime.ts');
const {createPlanningEditorEngine}=await import(component+'planning-scenario-editor-engine.ts');
const {recoverPlanningScenarioSession}=await import(component+'planning-scenario-recovery.ts');
const {financialGraphEqual}=await import(component+'planning-scenario-financial-integrity.ts');
const {createPlanningScenarioSession,createPlanningDraft}=await import(component+'planning-scenario-session.ts');
const {scenarioDraftToken,sessionFreeze}=await import(component+'planning-scenario-session-model.ts');
const {validateFinancialScenarioCandidate}=await import(component+'planning-scenario-financial-validation.ts');
const {freezeScenario}=await import(component+'planning-scenario-model.ts');
const {expandHybridScenarioMetadata}=await import(component+'planning-hybrid-text.ts');
const {applyPlanningScenario}=await import(component+'planning-scenario-operations.ts');
const {beginRecoveryIndicatorCalculation,endRecoveryIndicatorCalculation,canDeferRecoveryIndicatorAction}=await import(component+'planning-scenario-indicators.ts');
const {prepareHybridPlanPersistence:prepare,restoreHybridPlanPersistence:restore,releaseHybridPlanRecoveryCache:release,HYBRID_PLAN_TABLES}=await import('./hybrid-plan-persistence.ts');
const {encodeFinancialArchive}=await import('./hybrid-plan-persistence-codec.ts');
const {decodeFinancialArchiveJson}=await import('./hybrid-plan-archive-json.ts');
const {localBackend}=await import('./hybrid-plan-save.fixtures.mjs');
const {createHybridPlanEndpoints}=await import('./hybrid-plan-endpoints.ts');
const {encodeHybridSaveTransport}=await import('./hybrid-plan-save-transport.ts');
const {decodeHybridBrowserRecovery,HYBRID_BROWSER_PROTOCOL}=await import('./hybrid-plan-browser.ts');
const {planningRuntimeValidity}=await import(component+'planning-scenario-runtime-identity.ts');
const oldFetch=globalThis.fetch;let source,prepared,saved,packet;
const general={kind:'general'},woman={kind:'gender',gender:'MUJER'},botin={kind:'type',gender:'MUJER',type:'BOTIN'};
const engine=()=>createPlanningEditorEngine(prepared.session.original,prepared.session.sources,policies,()=>now);
const cell=(scope=botin,field='sales',month=12)=>({key:JSON.stringify([scope,field,month]),scope,field,month});
const point=(e,scope=botin)=>{const m=e.getSession().applied.commercial.commerce.months[11];return scope.kind==='general'?m.general:scope.kind==='gender'?m.genders.find(g=>g.gender===scope.gender):m.groups.find(g=>g.gender===scope.gender&&g.type===scope.type);};
function commit(e,text,{scope=botin,field='sales',apply=true}={}){assert.equal(e.run({kind:'commit',cell:cell(scope,field),text:String(text)}).error,null);if(apply)assert.equal(e.run({kind:'apply',sources:prepared.session.sources}).error,null);}
const metadata=(id='792d919b-ee0d-4299-83cd-56bafaf9ad81',at=now)=>({id,updatedAt:new Date(at).toISOString(),updatedBy:'synthetic.merrell@forus.cl',identity:source.identity});
const expected=()=>({...source.context,identity:source.identity});
before(async()=>{globalThis.fetch=()=>{throw Error('Synthetic MERRELL stage4 forbids network');};source=await syntheticMerrellTextSource();prepared=await preparePlanningRuntime(source.source);const e=engine();commit(e,point(e).sales+1);saved=e.getSession();packet=prepare(saved,metadata());});
after(()=>{globalThis.fetch=oldFetch;release();});
function verified(plan){const recovered=restore(plan,expected()).checkpoint;recoverPlanningScenarioSession(recovered,policies);return recovered;}
const hash=v=>createHash('sha256').update(v).digest('hex');
/** Change the archive AND its transport checksums. A checksum alone cannot authorize values. */
function alterArchive(plan,change,{gzip=false}={}){
 const result=structuredClone(plan),detail=JSON.parse(result.tables.general[0].DETALLE_JSON),descriptor=detail.hybrid.manifest.archive;
 const parts=result.tables.general.map(r=>JSON.parse(r.DETALLE_JSON).hybrid.chunk).filter(Boolean).sort((a,b)=>a.index-b.index);
 const raw=brotliDecompressSync(Buffer.concat(parts.map(p=>Buffer.from(p.data,'base64'))));
 const state=decodeFinancialArchiveJson(raw);change(state);
 const bytes=Buffer.from(JSON.stringify(encodeFinancialArchive(state))),zip=gzip?gzipSync(bytes):brotliCompressSync(bytes,{params:{[constants.BROTLI_PARAM_QUALITY]:5}});
 const archive={...descriptor,encoding:gzip?'gzip-base64-graph-v1':'brotli-base64-graph-v1',sha256:hash(bytes),compressedSha256:hash(zip),bytes:bytes.length,compressedBytes:zip.length,chunks:Math.ceil(zip.length/1048576)};
 for(const level of ['general','gender','type'])for(const row of result.tables[level]){const d=JSON.parse(row.DETALLE_JSON);d.hybrid.manifest.archive=archive;delete d.hybrid.chunk;if(level==='general'&&row.MES<=archive.chunks){const index=row.MES-1;d.hybrid.chunk={index,data:zip.subarray(index*1048576,(index+1)*1048576).toString('base64')};}row.DETALLE_JSON=JSON.stringify(d);}
 return result;
}

test('stage4 recovers the exact applied checkpoint with 26 scopes and 312 records',()=>{release();const r=verified(packet);assert(financialGraphEqual(r,saved));assert.equal(r.applied.commercial.inventory.scopes.length,26);assert.equal(Object.values(packet.tables).reduce((n,r)=>n+r.length,0),312);assert.equal(r.applied.commercial.operations.length,1);});

test('hot recovery reuses a verified immutable value but still validates each monthly row',()=>{const a=verified(packet),b=verified(structuredClone(packet));assert.equal(a,b);const bad=structuredClone(packet);bad.tables.type[0].VENTA_NETA=42;assert.throws(()=>verified(bad));assert.equal(verified(packet),a);});

test('a final protection keeps the last indicator calculation version and full journal',()=>{const e=engine();commit(e,point(e).sales+1);const before=e.getSession().applied.commercial.indicators.points;assert.equal(e.run({kind:'protect',cell:cell(botin,'margin'),target:botin,field:'margin',value:true}).error,null);assert.equal(e.run({kind:'apply',sources:prepared.session.sources}).error,null);release();const r=verified(prepare(e.getSession(),metadata()));assert(financialGraphEqual(r,e.getSession()));assert(financialGraphEqual(before,r.applied.commercial.indicators.points));assert.equal(r.applied.commercial.operations.length,2);});

test('receipt reservations, repeated assignments and subsequent restore/discard remain exact',()=>{const e=engine();commit(e,100,{scope:woman,field:'receipt-assignment'});commit(e,101,{scope:woman,field:'receipt-assignment'});commit(e,point(e).sales+1);assert.equal(e.run({kind:'restore',cell:cell()}).error,null);assert.equal(e.run({kind:'apply',sources:prepared.session.sources}).error,null);const saved=e.getSession();release();const r=verified(prepare(saved,metadata()));assert(financialGraphEqual(r,saved));const resumed=createPlanningEditorEngine(r.original,r.sources,policies,()=>now,r);const applied=resumed.getSession().applied;commit(resumed,102,{scope:woman,field:'receipt-assignment',apply:false});assert.equal(resumed.run({kind:'discard'}).error,null);assert.equal(resumed.getSession().applied,applied);});

test('restoring a whole month resets indicators without resetting the operation journal',()=>{const e=engine();commit(e,point(e).sales+1);commit(e,point(e,woman).sales+2,{scope:woman});assert.equal(e.run({kind:'restore-month',cell:cell()}).error,null);assert.equal(e.run({kind:'apply',sources:prepared.session.sources}).error,null);release();const r=verified(prepare(e.getSession(),metadata()));assert(financialGraphEqual(r,e.getSession()));assert.equal(r.applied.commercial.operations.length,3);});

test('margin and cost changes recover exact commercial ledgers',()=>{for(const field of ['cost','margin']){const e=engine();commit(e,field==='margin'?45:point(e).cost+1,{field});release();const r=verified(prepare(e.getSession(),metadata()));assert(financialGraphEqual(r,e.getSession()));}});

test('old gzip archives and unchanged graph-v1 payloads are still recoverable',()=>{release();const old=alterArchive(packet,()=>{},{gzip:true});assert(financialGraphEqual(verified(old),saved));});

test('a transport checksum cannot approve a forged operation result',()=>{const bad=alterArchive(packet,s=>{s.applied.commercial.operations[0].affected[0].id='synthetic-forged-scope';});release();assert.throws(()=>verified(bad));assert(financialGraphEqual(verified(packet),saved));});

test('a forged indicator audit with recalculated hashes is rejected',()=>{const bad=alterArchive(packet,s=>{s.applied.financial.scenario.indicators.points[0].audit.ids=['synthetic-forged-universe'];});release();assert.throws(()=>verified(bad));});

test('a forged financial proof, protected ledger or original-source binding is rejected',()=>{for(const change of [s=>{s.applied.financial.checks.replayedOperations++;},s=>{s.applied.commercial.commerce.months[11].groups[0].costLedger='999999';},s=>{s.sources.sourceIdentity='synthetic-changed-source';}]){release();const bad=alterArchive(packet,change);assert.throws(()=>verified(bad));}});

test('corrupt chunks, incomplete levels, duplicate months and mixed save ids are rejected',()=>{for(const change of [p=>{const d=JSON.parse(p.tables.general[0].DETALLE_JSON);d.hybrid.chunk.data=(d.hybrid.chunk.data[0]==='A'?'B':'A')+d.hybrid.chunk.data.slice(1);p.tables.general[0].DETALLE_JSON=JSON.stringify(d);},p=>{p.tables.type.pop();},p=>{p.tables.gender.push(structuredClone(p.tables.gender[0]));},p=>{p.tables.general[0].ID_GUARDADO='dddddddd-dddd-4ddd-8ddd-dddddddddddd';}]){const bad=structuredClone(packet);change(bad);release();assert.throws(()=>verified(bad));}});

test('foreign permission scopes and missing applied components fail closed',()=>{assert.throws(()=>restore(packet,{...expected(),identity:{...source.identity,permissionScope:'synthetic-denied'}}));release();const bad=alterArchive(packet,s=>{delete s.applied.financial;});assert.throws(()=>verified(bad));});

test('a client object cannot enable deferred calculations and invalid DF inverse actions stay rejected',()=>{const original=prepared.session.original,command={id:'synthetic-stage4-capability',scenarioKey:original.identity.key,expectedVersion:0,action:{kind:'set-sales',month:12,scope:botin,value:String(point(engine()).sales+1)}};const fake=applyPlanningScenario(original,command,true,{});assert.equal(fake.ok,false);assert.equal(fake.scenario,original);assert.equal(canDeferRecoveryIndicatorAction({kind:'future-unknown'}),false);const df={kind:'set-receipts-from-financial-days',month:12,scope:botin,value:'-1',policy:'preserve-manual'};assert.equal(canDeferRecoveryIndicatorAction(df),true);const token=beginRecoveryIndicatorCalculation(original);try{const bad=applyPlanningScenario(original,{...command,action:df},true,token);assert.equal(bad.ok,false);assert.equal(bad.scenario,original);}finally{endRecoveryIndicatorCalculation(token);}});

test('unchanged-source/permission checks still preserve the previous applied and pending draft',()=>{const e=engine();commit(e,point(e).sales+1,{apply:false});const pending=e.getSession();assert(e.run({kind:'apply',sources:{...pending.sources,revisions:{...pending.sources.revisions,toolbox:'synthetic-changed'}}}).error);assert.equal(e.getSession(),pending);assert.equal(e.run({kind:'discard'}).error,null);});

test('Guardar -> Recuperar -> Editar -> Aplicar -> Guardar uses the same three-table local transaction',async()=>{
 let clock=now,allowed=true;const db=localBackend(),user={email:'synthetic.merrell@forus.cl',personId:'synthetic-merrell-stage4',role:'PLANIFICADOR FINANCIERO',allowedBrands:['MERRELL']};
 const endpoints=createHybridPlanEndpoints({mode:'local-simulation',origin:'http://synthetic.invalid',backend:db.backend,projectId:'synthetic-no-bigquery',maximumBytesBilled:'33554432',now:()=>clock,policies,authorize:async()=>({user:allowed?user:null,status:allowed?200:403,permissionScope:source.identity.permissionScope}),original:async()=>({session:prepared.session,policies,validity:planningRuntimeValidity(source.snapshot,source.catalog)})});
 const url='http://synthetic.invalid/plan?brand=MERRELL&className=CALZADO&year=2026';
 const post=async(plan,heads)=>{const wire=encodeHybridSaveTransport({version:1,plan,expected:heads});const id=plan.tables.general[0].ID_GUARDADO;return endpoints.POST(new Request(url,{method:'POST',headers:{...wire.headers,origin:'http://synthetic.invalid','idempotency-key':id},body:wire.body}));};
 const first=await post(packet,{general:null,gender:null,type:null});assert.equal(first.status,200,await first.text());assert.equal(db.calls,1);assert.deepEqual(Object.fromEntries(Object.entries(db.state).map(([k,v])=>[k,v.length])),{general:12,gender:60,type:240});
 const response=await endpoints.GET(new Request(url,{headers:{'x-hybrid-transport':HYBRID_BROWSER_PROTOCOL}}));assert.equal(response.status,200);
 const read=await decodeHybridBrowserRecovery(response);freezeScenario(read.checkpoint);recoverPlanningScenarioSession(read.checkpoint,policies);assert(financialGraphEqual(read.checkpoint,saved));
 const resumed=createPlanningEditorEngine(read.checkpoint.original,read.checkpoint.sources,policies,()=>clock,read.checkpoint);commit(resumed,point(resumed).sales+2);clock+=1000;
 const next=prepare(resumed.getSession(),metadata('60ee964e-ea27-406a-bc7a-0a1b6893c98e',clock));const second=await post(next,read.packet.expected);assert.equal(second.status,200,await second.text());assert.equal(db.calls,2);assert.equal(new Set(Object.values(db.state).flat().map(r=>r.ID_GUARDADO)).size,1);
 const reread=restore({format:'hybrid-applied-plan',version:1,tables:db.state,sizes:next.sizes},expected()).checkpoint;recoverPlanningScenarioSession(reread,policies);assert(financialGraphEqual(reread,resumed.getSession()));
 const held=structuredClone(db.state);allowed=false;const denied=await endpoints.GET(new Request(url,{headers:{'x-hybrid-transport':HYBRID_BROWSER_PROTOCOL}}));assert.equal(denied.status,403);assert.deepEqual(db.state,held);
 assert.equal(Object.keys(HYBRID_PLAN_TABLES).sort().join(','),'gender,general,type');assert(!Object.values(HYBRID_PLAN_TABLES).some(t=>t.endsWith('_VERSION')));
});

test('a valid DF inverse operation retains required indicator checks and exact recovery',()=>{
 const e=engine(),p=prepared.session.original.indicators.points.find(p=>p.scope.kind==='general'&&p.id==='financial-days'&&p.period.kind==='month'&&p.period.month===12);
 commit(e,p.value,{scope:general,field:'financial-days-target'});const saved=e.getSession();assert.equal(saved.applied.commercial.operations[0].command.action.kind,'set-receipts-from-financial-days');release();assert(financialGraphEqual(verified(prepare(saved,metadata())),saved));
});

test('concurrent simulated reads share only immutable recovery data and keep separate editors',async()=>{
 const {createHybridPlanRecovery}=await import('./hybrid-plan-recovery.ts');const db=localBackend(packet.tables);let reads=0;
 const user={email:'synthetic.merrell@forus.cl',personId:'stage4-only',role:'PLANIFICADOR FINANCIERO',allowedBrands:['MERRELL']};
 const read=createHybridPlanRecovery({mode:'local-simulation',maximumBytesBilled:'33554432',now:()=>now,policies,backend:{...db.backend,snapshot:async query=>{reads++;return db.backend.snapshot(query);}},authorize:async request=>({user:request.headers.has('x-synthetic-denied')?null:user,status:request.headers.has('x-synthetic-denied')?403:200,permissionScope:source.identity.permissionScope}),current:async()=>({session:prepared.session,policies,validity:planningRuntimeValidity(source.snapshot,source.catalog)})});
 const url='http://synthetic.invalid/plan?brand=MERRELL&className=CALZADO&year=2026';release();const [a,b]=await Promise.all([read(new Request(url)),read(new Request(url))]);assert.equal(reads,1);assert.equal(a.archive.checkpoint,b.archive.checkpoint);assert(a.editable&&b.editable);const first=a.editor(),second=b.editor();assert.notEqual(first,second);const held=second.getSession();commit(first,point(first).sales+1,{apply:false});assert.equal(second.getSession(),held);assert.equal(first.run({kind:'discard'}).error,null);
 await assert.rejects(()=>read(new Request(url,{headers:{'x-synthetic-denied':'1'}})),e=>e.status===403);assert.equal(reads,1);
});


test('a legacy literal-metadata archive recovers its complete applied journal and remains editable',()=>{
 const original=prepared.session.original,{hybridTexts:_dictionary,...plain}=expandHybridScenarioMetadata(original,original),legacy=freezeScenario(plain);
 const e=createPlanningEditorEngine(legacy,prepared.session.sources,policies,()=>now);commit(e,point(e).sales+1);commit(e,point(e,woman).sales+2,{scope:woman});
 const state=e.getSession(),plan=prepare(state,metadata());release();const restored=verified(plan);assert(financialGraphEqual(restored,state));assert.equal(restored.applied.commercial.hybridTexts,undefined);
 const resumed=createPlanningEditorEngine(restored.original,restored.sources,policies,()=>now,restored);commit(resumed,point(resumed).sales+1);assert.equal(resumed.getSession().applied.version,3);
});
