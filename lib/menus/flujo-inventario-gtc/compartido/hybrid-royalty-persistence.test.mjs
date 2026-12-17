import test,{before,after,afterEach} from 'node:test';
import assert from 'node:assert/strict';
import {gunzipSync} from 'node:zlib';
const base='../../../../components/menus/flujo-inventario-gtc/compartido/';
const {syntheticMerrellTextSource,now}=await import(base+'planning-hybrid-text.fixtures.mjs');
const {preparePlanningRuntime,EXPERIMENTAL_PLANNING_POLICIES:policies,createPlanningRuntimeRegistry}=await import(base+'planning-scenario-runtime.ts');
const {captureHybridRoyalty,withHybridRoyaltyCheckpoint:attach,validateHybridRoyalty}=await import(base+'hybrid-royalty-snapshot.ts');
const {withHybridGeneralRoyalty}=await import(base+'hybrid-general-royalty.ts');
const {royaltyRow}=await import('../../../../components/menus/flujo-inventario/planificacion/royalty-row.ts');
const {createPlanningEditorEngine}=await import(base+'planning-scenario-editor-engine.ts');
const {recoverPlanningScenarioSession}=await import(base+'planning-scenario-recovery.ts');
const {financialGraphEqual}=await import(base+'planning-scenario-financial-integrity.ts');
const {freezeScenario}=await import(base+'planning-scenario-model.ts');
const {packPlanningEditorReply,unpackPlanningEditorReply}=await import(base+'planning-scenario-editor-wire.ts');
const {prepareHybridPlanPersistence:prepare,restoreHybridPlanPersistence:restore,releaseHybridPlanRecoveryCache:release}=await import('./hybrid-plan-persistence.ts');
const {validateHybridSaveCheckpoint}=await import('./hybrid-plan-save-coordinator.ts');
const {localBackend}=await import('./hybrid-plan-save.fixtures.mjs');
const {createHybridPlanEndpoints}=await import('./hybrid-plan-endpoints.ts');
const {encodeHybridSaveTransport}=await import('./hybrid-plan-save-transport.ts');
const {decodeHybridBrowserRecovery,HYBRID_BROWSER_PROTOCOL,encodeHybridBrowserCheckpoint}=await import('./hybrid-plan-browser.ts');
const {prepareHybridPlanFromGzip}=await import('./hybrid-plan-persistence.ts');
const {planningRuntimeValidity}=await import(base+'planning-scenario-runtime-identity.ts');
let data,prepared,snapshot,saved,packet,serial=0;const oldFetch=globalThis.fetch;
const general={kind:'general'},woman={kind:'gender',gender:'MUJER'},botin={kind:'type',gender:'MUJER',type:'BOTIN'};
const metadata=()=>({id:'54545454-5454-4454-8454-'+String(++serial).padStart(12,'0'),updatedAt:new Date(now).toISOString(),updatedBy:'synthetic.merrell@forus.cl',identity:data.identity});
const expected=()=>({...data.context,identity:data.identity});
const engine=s=>createPlanningEditorEngine(s?.original??prepared.session.original,s?.sources??prepared.session.sources,policies,()=>now,s);
const cell=(scope,field='sales')=>({key:JSON.stringify([scope,field,12]),scope,field,month:12});
function commit(e,scope,field,value){for(const m of [{kind:'commit',cell:cell(scope,field),text:Number(value).toFixed(9)},{kind:'apply',sources:e.getSession().sources}]){const r=e.run(m);assert.equal(r.error,null,r.error);}}
function source(){const t=prepared.session.original.originals.totals;return {...data.context,source:'bigquery',table:t.table,cacheVersion:t.cacheVersion,scenario:'2026E',executionDate:'2026-12-10T14:00:00.000Z',months:Array.from({length:12},(_,i)=>({month:i+1,value:i===5?null:i===6?0:-(i+1)*1.25,records:1,scenario:i<8?'2026E':'2026FR',executionDate:'2026-12-10T14:00:00.000Z',...(i>=8?{derived:true}:{})})).filter(p=>p.month!==8)};}
function row(s,pinned=s.hybridRoyalty,live=source()){
 const months=s.applied.commercial.commerce.months,rows=[{id:'sales',label:'Venta',unit:'MM CLP',kind:'calculated',cells:months.map(m=>({kind:'value',value:m.general.sales,unit:'currency',provenance:'SYNTHETIC'}))}];
 return withHybridGeneralRoyalty({identity:data.identity,scope:general,context:data.context,rows,snapshot:pinned,royalty:live,commercial:prepared.session.original.originals.totals,expectedToolboxVersion:s.original.identity.revisions.toolbox}).find(r=>r.id==='royalty');
}
function recover(p=packet){const r=restore(p,expected()).checkpoint;recoverPlanningScenarioSession(r,policies);return r;}
before(async()=>{globalThis.fetch=()=>{throw Error('MERRELL synthetic Royalty tests forbid network');};data=await syntheticMerrellTextSource();prepared=await preparePlanningRuntime(data.source);snapshot=captureHybridRoyalty(prepared.session,source());const e=engine();commit(e,botin,'sales',e.getSession().applied.commercial.commerce.months[11].groups.find(g=>g.gender==='MUJER'&&g.type==='BOTIN').sales+1);saved=attach(e.getSession(),snapshot);packet=prepare(saved,metadata());});
after(()=>{release();globalThis.fetch=oldFetch;});afterEach(()=>{release();global.gc?.();});

test('312 rows retain signed percentages only at General and leave all detail royalties NULL',()=>{
 assert.deepEqual(Object.fromEntries(Object.entries(packet.tables).map(([k,v])=>[k,v.length])),{general:12,gender:60,type:240});
 const r=row(saved);for(const record of packet.tables.general){assert.equal(record.ROYALTY,r.cells[record.MES-1].value);const ev=JSON.parse(record.DETALLE_JSON).hybrid.evidence.royalty;assert.equal(ev.percent,record.ROYALTY);assert.equal(ev.amountMMCLP,snapshot.source.months.find(p=>p.month===record.MES)?.value??null);}
 for(const record of [...packet.tables.gender,...packet.tables.type]){assert.equal(record.ROYALTY,null);assert.equal(JSON.parse(record.DETALLE_JSON).hybrid.evidence.royalty.amountMMCLP,null);}
 assert.equal(new Set(Object.values(packet.tables).flat().map(r=>r.ID_GUARDADO)).size,1);
});
test('money, null, backed zero, absent periods, REAL/projected and full tooltips survive exactly',()=>{
 const restored=recover();assert(financialGraphEqual(restored,saved));assert.deepEqual(row(restored),row(saved));
 const r=row(restored);assert.equal(r.cells[5].value,null);assert.equal(r.cells[6].value,0);assert.equal(r.cells[7].value,null);assert.equal(r.cells[0].availability,'observed');assert.equal(r.cells[8].availability,'provisional');
 assert.deepEqual(restored.hybridRoyalty.source,snapshot.source);assert(Object.isFrozen(restored.hybridRoyalty.source.months));
});
test('H1/H2/year reuse Patricio weighted sums, with the same included months and no percent averages',()=>{
 const r=row(saved),sales=saved.applied.commercial.commerce.months.map(m=>({month:m.month,value:m.general.sales})),p=royaltyRow({...snapshot.source,months:[...snapshot.source.months]},2026,sales);
 for(const period of [1,2,'year'])assert.equal(r.periodCells[period].value,p.periodCells[period].value);
 assert.equal(r.periodCells[1].coverage.state,'partial');assert.equal(r.periodCells.year.coverage.months.length,10);
});
test('capturing never aliases the mutable external response or copies any financial original',()=>{
 const live=source(),copy=captureHybridRoyalty(prepared.session,live),s=attach(prepared.session,copy);live.months[0].value=9000;assert.equal(s.hybridRoyalty.source.months[0].value,-1.25);
 assert(s.original===prepared.session.original);assert(s.applied===prepared.session.applied);assert(s.sources===prepared.session.sources);
 assert.throws(()=>{s.hybridRoyalty.source.months[0].value=9000;},TypeError);
});
test('a saved source wins over later external money, projected flags and external read errors',()=>{
 const restored=recover(),changed=source();changed.months[0].value=9000;changed.months[0].scenario='2026FR';
 assert.deepEqual(row(restored,restored.hybridRoyalty,changed),row(saved));assert.equal(attach(restored,captureHybridRoyalty(prepared.session,changed)),restored);
});
test('missing old Royalty checkpoints still recover, stay pending and never borrow live external Royalty',()=>{
 const legacy=prepared.session,p=prepare(legacy,metadata()),r=recover(p);assert.equal(r.hybridRoyalty,undefined);assert(financialGraphEqual(r,legacy));
 assert(Object.values(p.tables).flat().every(p=>p.ROYALTY===null));assert(row(r,null).cells.every(c=>c.value===null));assert.equal(JSON.parse(p.tables.general[0].DETALLE_JSON).hybrid.evidence.royalty,undefined);
});
test('new explicitly pending snapshots retain NULL and their original pending provenance',()=>{
 const s=attach(prepared.session,captureHybridRoyalty(prepared.session,null,'Fuente pendiente; no es cero.')),p=prepare(s,metadata()),r=recover(p);
 assert(financialGraphEqual(r,s));assert(Object.values(p.tables).flat().every(r=>r.ROYALTY===null));assert(row(r).cells[0].provenance.includes('Fuente pendiente; no es cero.'));
});
test('context, permission, units, revision, repeated months and invalid monetary values fail closed',()=>{
 for(const delta of [{context:{...snapshot.context,year:2025}},{permissionScope:'denied'},{amountUnit:'CLP'},{columnUnit:'money'},{expectedToolboxVersion:'changed'},{source:{...snapshot.source,months:[snapshot.source.months[0],snapshot.source.months[0]]}},{source:{...snapshot.source,months:[{...snapshot.source.months[0],value:Infinity}]}},{source:{...snapshot.source,months:[{...snapshot.source.months[0],value:undefined}]}}])assert.throws(()=>attach(prepared.session,freezeScenario({...snapshot,...delta})));
 for(const delta of [{brand:'FOREIGN'},{cacheVersion:'changed'},{table:'foreign'}])assert.equal(captureHybridRoyalty(prepared.session,{...source(),...delta}).source,null);
});
test('monthly percentages and evidence cannot be changed independently of the archive',()=>{
 for(const change of [p=>p.tables.general[0].ROYALTY++,p=>{const d=JSON.parse(p.tables.general[0].DETALLE_JSON);d.hybrid.evidence.royalty.amountMMCLP=99;p.tables.general[0].DETALLE_JSON=JSON.stringify(d);},p=>p.tables.gender[0].ROYALTY=0,p=>p.tables.type.pop()]){const p=structuredClone(packet);change(p);assert.throws(()=>recover(p));}
});
test('server accepts its trusted Royalty and rejects client-invented money despite valid archive checksums',()=>{
 const trusted=attach(prepared.session,snapshot);validateHybridSaveCheckpoint(saved,trusted,policies);
 assert.throws(()=>validateHybridSaveCheckpoint(saved,prepared.session,policies),e=>e.status===409&&e.code==='royalty-source');
 const changed=source();changed.months[0].value=-9876;const fake=attach(prepared.session,captureHybridRoyalty(prepared.session,changed));assert.throws(()=>validateHybridSaveCheckpoint(fake,trusted,policies),e=>e.code==='royalty-source');
 validateHybridSaveCheckpoint(saved,prepared.session,policies,{previous:snapshot});
 assert.throws(()=>validateHybridSaveCheckpoint(attach(prepared.session,captureHybridRoyalty(prepared.session,null)),trusted,policies),e=>e.code==='royalty-source');
});
test('editing recovered General changes only the weighted sales denominator, never the archived money',()=>{
 const r=recover(),e=engine(r),oldMargins=r.applied.commercial.commerce.months[11].general.marginPercent;
 commit(e,general,'sales',r.applied.commercial.commerce.months[11].general.sales+1);
 const next=e.getSession();assert(next.hybridRoyalty===r.hybridRoyalty);assert.equal(next.hybridRoyalty.source.months.at(-1).value,snapshot.source.months.at(-1).value);assert(Math.abs(next.applied.commercial.commerce.months[11].general.marginPercent-oldMargins)<1e-8);
 assert.notEqual(row(next).cells[11].value,row(r).cells[11].value);const p=prepare(next,metadata()),again=recover(p);assert(financialGraphEqual(again,next));assert.deepEqual(row(again),row(next));
});
test('Apply, Discard, Restore and branch propagation preserve the same read-only snapshot',()=>{
 const e=engine(recover());for(const scope of [woman,botin,general]){const m=e.getSession().applied.commercial.commerce.months[11],p=scope.kind==='general'?m.general:scope.kind==='gender'?m.genders.find(g=>g.gender==='MUJER'):m.groups.find(g=>g.gender==='MUJER'&&g.type==='BOTIN');commit(e,scope,'sales',p.sales+.1);assert(e.getSession().hybridRoyalty===snapshot||financialGraphEqual(e.getSession().hybridRoyalty,snapshot));}
 const held=e.getSession().applied;assert.equal(e.run({kind:'commit',cell:cell(botin),text:'50.1'}).error,null);assert.equal(e.run({kind:'discard'}).error,null);assert(e.getSession().applied===held);
 assert.equal(e.run({kind:'restore',cell:cell(general)}).error,null);assert.equal(e.run({kind:'apply',sources:e.getSession().sources}).error,null);assert(financialGraphEqual(recover(prepare(e.getSession(),metadata())),e.getSession()));
});
test('bounded browser archive and compact Worker reply include the optional source exactly',async()=>{
 const gzip=await encodeHybridBrowserCheckpoint(saved),decoded=prepareHybridPlanFromGzip(gunzipSync(gzip),Buffer.from(gzip),metadata());assert(financialGraphEqual(decoded.checkpoint,saved));assert.deepEqual(row(decoded.checkpoint),row(saved));
 const reply={session:saved,error:null,canApply:false,processingMs:0};const unpacked=unpackPlanningEditorReply(packPlanningEditorReply(reply,saved.original),saved.original);assert(financialGraphEqual(unpacked.session,saved));
});
test('local three-table save, recover, external update, edit, replace and retry preserve archived Royalty',async()=>{
 const db=localBackend(),user={email:'synthetic.merrell@forus.cl',personId:'synthetic-merrell-royalty',role:'PLANIFICADOR FINANCIERO',allowedBrands:['MERRELL']};let trusted=attach(prepared.session,snapshot),allowed=true;
 const endpoints=createHybridPlanEndpoints({mode:'local-simulation',origin:'http://synthetic.invalid',backend:db.backend,projectId:'synthetic-no-bigquery',maximumBytesBilled:'33554432',now:()=>now,policies,authorize:async()=>({user:allowed?user:null,status:allowed?200:403,permissionScope:data.identity.permissionScope}),original:async()=>({session:trusted,policies,validity:planningRuntimeValidity(data.snapshot,data.catalog)})});
 const url='http://synthetic.invalid/plan?brand=MERRELL&className=CALZADO&year=2026';
 const post=async(p,heads)=>{const wire=encodeHybridSaveTransport({version:1,plan:p,expected:heads});return endpoints.POST(new Request(url,{method:'POST',headers:{...wire.headers,origin:'http://synthetic.invalid','idempotency-key':p.tables.general[0].ID_GUARDADO},body:wire.body}));};
 const first=await post(packet,{general:null,gender:null,type:null});assert.equal(first.status,200,await first.text());
 const changed=source();changed.months[0].value=-999;trusted=attach(prepared.session,captureHybridRoyalty(prepared.session,changed));
 const response=await endpoints.GET(new Request(url,{headers:{'x-hybrid-transport':HYBRID_BROWSER_PROTOCOL}}));assert.equal(response.status,200);const read=await decodeHybridBrowserRecovery(response);freezeScenario(read.checkpoint);recoverPlanningScenarioSession(read.checkpoint,policies);assert(financialGraphEqual(read.checkpoint.hybridRoyalty,snapshot));
 const e=engine(read.checkpoint);commit(e,botin,'margin',45);const next=prepare(e.getSession(),metadata());const second=await post(next,read.packet.expected);assert.equal(second.status,200,await second.text());const retry=await post(next,read.packet.expected);assert.equal(retry.status,200,await retry.text());assert.equal(db.calls,2);
 assert.deepEqual(Object.fromEntries(Object.entries(db.state).map(([k,v])=>[k,v.length])),{general:12,gender:60,type:240});assert.equal(new Set(Object.values(db.state).flat().map(r=>r.ID_GUARDADO)).size,1);
 allowed=false;assert.equal((await post(next,read.packet.expected)).status,403);
});


test('Royalty binding is context-wide, deduplicated and never changes originals, drafts or financial signatures',async()=>{
 const registry=createPlanningRuntimeRegistry(async()=>prepared,data.identity),context=registry.contextKey(prepared.session.original.identity),entry=await registry.prepare('synthetic-merrell-royalty-binding',data.source);
 registry.observe(context,entry.key,planningRuntimeValidity(data.snapshot,data.catalog));let notices=0;const unsubscribe=registry.subscribe(()=>notices++),session=entry.session;
 registry.bindRoyalty(context,source());assert(entry.hybridRoyalty.source);assert(entry.session===session);assert.equal(notices,1);
 registry.bindRoyalty(context,structuredClone(source()));assert.equal(notices,1);assert(entry.session===session);
 registry.bindRoyalty(context,{...source(),months:[{month:1,value:NaN,records:1}]});assert.equal(entry.hybridRoyalty.source,null);assert(entry.hybridRoyalty.issue.includes('validaciones'));assert(entry.session===session);
 assert.equal(registry.retained(context),entry);assert.equal(registry.get(entry.key),entry);unsubscribe();registry.dispose();
});
test('the existing Worker archives the source and a recovered Worker refuses external replacement',async()=>{
 const previous=globalThis.self,replies=[];globalThis.self={postMessage:value=>replies.push(value)};
 try{
  await import(base+'planning-scenario-editor.worker.ts');const binding='synthetic-merrell-royalty-worker';
  await self.onmessage({data:{id:0,binding,now,init:{original:prepared.session.original,sources:prepared.session.sources,policies}}});
  await self.onmessage({data:{id:1,binding,archive:{version:0,royalty:snapshot}}});let response=replies.at(-1);assert.equal(response.error,undefined);let archived=prepareHybridPlanFromGzip(gunzipSync(response.archive),Buffer.from(response.archive),metadata()).checkpoint;assert(financialGraphEqual(archived.hybridRoyalty,snapshot));
  await self.onmessage({data:{id:0,binding,now,init:{checkpoint:archived,policies}}});const changed=source();changed.months[0].value=999;
  await self.onmessage({data:{id:2,binding,archive:{version:0,royalty:captureHybridRoyalty(prepared.session,changed)}}});response=replies.at(-1);assert.equal(response.error,undefined);archived=prepareHybridPlanFromGzip(gunzipSync(response.archive),Buffer.from(response.archive),metadata()).checkpoint;assert(financialGraphEqual(archived.hybridRoyalty,snapshot));
 }finally{globalThis.self=previous;}
});
test('the existing Save controller sends context-wide live Royalty, but saved and legacy plans stay pinned',async()=>{
 const {createHybridPlanClient}=await import(base+'planning-hybrid-plan-client.ts');const oldNow=Date.now;Date.now=()=>now;
 try{for(const mode of ['automatic','saved','legacy']){
  const changed=source();changed.months[0].value=999;const external=captureHybridRoyalty(prepared.session,changed),captured=[];
  const session=mode==='legacy'?prepared.session:mode==='saved'?saved:prepared.session;
  const entry={session,hybridRoyalty:mode==='automatic'?snapshot:external,binding:{identity:data.identity,context:'synthetic-merrell-context',source:'synthetic-merrell-source'},validity:planningRuntimeValidity(data.snapshot,data.catalog),...(mode!=='automatic'?{saved:{editable:true,ready:true,authorized:true}}:{})};
  const registry={contextKey:()=>entry.binding.context,existingEditor:()=>null,editor:()=>({archive:async(version,royalty)=>{captured.push(royalty);return{bytes:new Uint8Array([1]),digest:'synthetic',version};}})};
  const client=createHybridPlanClient(registry,async(_url,init)=>init?.method==='POST'?Response.json({error:'Simulated storage remains blocked.'},{status:423}):Response.json({},{status:404}));
  await client.save(entry);assert.equal(captured.length,1);assert(financialGraphEqual(captured[0],mode==='legacy'?captureHybridRoyalty(prepared.session,null):snapshot));assert.equal(client.state(entry.binding.context).error,'Simulated storage remains blocked.');
 }}finally{Date.now=oldNow;}
});


test('existing model and detail presentation paths remain untouched and never acquire distributed royalties',()=>{
 const rows=[{id:'sales',label:'Venta',kind:'calculated',cells:[]}];
 for(const identity of [{...data.identity,model:'current'},{...data.identity,model:'tbx'}])assert.equal(withHybridGeneralRoyalty({identity,scope:general,context:data.context,rows,royalty:source(),commercial:prepared.session.original.originals.totals}),rows);
 for(const scope of [woman,botin])assert.equal(withHybridGeneralRoyalty({identity:data.identity,scope,context:data.context,rows,royalty:source(),commercial:prepared.session.original.originals.totals}),rows);
});
