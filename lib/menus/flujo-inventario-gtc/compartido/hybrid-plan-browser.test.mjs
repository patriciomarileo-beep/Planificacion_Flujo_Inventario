import test from'node:test';import assert from'node:assert/strict';import{existsSync}from'node:fs';import{registerHooks}from'node:module';
registerHooks({resolve(s,c,n){try{return n(s,c);}catch(e){if(s.startsWith('.')&&c.parentURL){const u=new URL(s+'.ts',c.parentURL);if(existsSync(u))return{url:u.href,shortCircuit:true};}throw e;}}});
const {encodeHybridBrowserCheckpoint,boundedBrowserBytes,browserByteStream,browserArchiveHash,decodeHybridBrowserRecovery,HYBRID_BROWSER_MEDIA}=await import('./hybrid-plan-browser.ts');
const {decodeFinancialArchiveJson}=await import('./hybrid-plan-archive-json.ts');
test('browser transport reuses lossless graph v1 and decodes without Node Buffer',async()=>{
 const shared={money:123.456789012,nullCost:null,zero:0,negative:-1};const source={draft:null,a:shared,b:shared,unknown:undefined,negativeZero:-0,label:'Proyección · MUJER'};
 const gzip=await encodeHybridBrowserCheckpoint(source);const bytes=await boundedBrowserBytes(browserByteStream(gzip).pipeThrough(new DecompressionStream('gzip')),100000);
 const native=globalThis.Buffer;let value;try{globalThis.Buffer=undefined;value=decodeFinancialArchiveJson(bytes);}finally{globalThis.Buffer=native;}
 assert.deepEqual(value,source);assert.equal(value.a,value.b);assert(Object.hasOwn(value,'unknown'));assert(Object.is(value.negativeZero,-0));assert.equal((await browserArchiveHash(gzip)).length,64);
});
test('browser archive rejects a draft before producing a request',async()=>{await assert.rejects(encodeHybridBrowserCheckpoint({draft:{operations:[1]}}),/Aplica o descarta/);});
test('browser reader cancels an oversized stream rather than activating a truncated plan',async()=>{let cancelled=false;const stream=new ReadableStream({start(c){c.enqueue(new Uint8Array(17));},cancel(){cancelled=true;}});await assert.rejects(boundedBrowserBytes(stream,16),/tamaño/);assert(cancelled);});
test('browser response digest failure is not interpreted as an empty plan',async()=>{const data=new Uint8Array([1,2]);await assert.rejects(decodeHybridBrowserRecovery(new Response(data,{headers:{'Content-Type':HYBRID_BROWSER_MEDIA,'X-Hybrid-Content-SHA256':'0'.repeat(64)}})),/incompleta o modificada/);});
test('old or unknown response encoding does not enter the live registry',async()=>{await assert.rejects(decodeHybridBrowserRecovery(Response.json({plan:null})),/incompatible/);});

async function recoveryResponse(value,editable=true,mutate=()=>{}){
 const zip=await encodeHybridBrowserCheckpoint(value),raw=await boundedBrowserBytes(browserByteStream(zip).pipeThrough(new DecompressionStream('gzip')),100000);
 const metadata={id:'90328723-e3a4-469d-9eea-17445aa3e418',updatedAt:'2026-12-13T14:00:00.000Z',updatedBy:'test@forus.cl',identity:{model:'hybrid',permissionScope:'local-only'}};
 const context={year:2026,brand:'CATERPILLAR',className:'CALZADO'},scopes=[{kind:'general'},{kind:'gender',gender:'MUJER'},{kind:'type',gender:'MUJER',type:'BOTIN'}];
 const archive={encoding:'gzip-base64-graph-v1',bytes:raw.length,sha256:await browserArchiveHash(raw),compressedBytes:zip.length,compressedSha256:await browserArchiveHash(zip),chunks:1};
 const manifest={save:metadata,context,scopes,archive},tables={general:[],gender:[],type:[]},expected={};
 for(const scope of scopes){const level=scope.kind;for(let month=1;month<=12;month++)tables[level].push({ID_GUARDADO:metadata.id,ACTUALIZADO_EN:metadata.updatedAt,ACTUALIZADO_POR:metadata.updatedBy,MARCA:context.brand,CLASE:context.className,ANIO:context.year,MES:month,...(scope.gender?{GENERO:scope.gender}:{}),...(scope.type?{TIPO:scope.type}:{}),DETALLE_JSON:JSON.stringify({hybrid:{manifest,...(level==='general'&&month===1?{chunk:{index:0,data:Buffer.from(zip).toString('base64')}}:{})}})});expected[level]={id:metadata.id,updatedAt:metadata.updatedAt,count:12,contentHash:'a'.repeat(64)};}
 const packet={version:1,plan:{tables},expected,recovery:{metadata,editable,sourceState:editable?'same':'changed',reasons:editable?[]:['sources-changed']}};mutate(packet);
 const body=await boundedBrowserBytes(browserByteStream(new TextEncoder().encode(JSON.stringify(packet))).pipeThrough(new CompressionStream('gzip')),100000);
 return new Response(body,{headers:{'Content-Type':HYBRID_BROWSER_MEDIA,'X-Hybrid-Content-SHA256':await browserArchiveHash(body)}});
}
const checkpointProof=result=>({...JSON.parse(result.packet.plan.tables.general[0].DETALLE_JSON).hybrid.manifest.archive,checkpoint:result.checkpoint});
test('identical verified recovery reuses the graph but honors the fresh read-only verdict',async()=>{
 const value={draft:null,amount:123.123456789,zero:0,unknown:null},first=await decodeHybridBrowserRecovery(await recoveryResponse(value));
 const next=await decodeHybridBrowserRecovery(await recoveryResponse(value,false),checkpointProof(first));
 assert.equal(next.checkpoint,first.checkpoint);assert.equal(next.packet.recovery.editable,false);assert.deepEqual(next.checkpoint,value);
});
test('a changed archive cannot reuse a previously verified financial graph',async()=>{
 const first=await decodeHybridBrowserRecovery(await recoveryResponse({draft:null,amount:1}));
 const next=await decodeHybridBrowserRecovery(await recoveryResponse({draft:null,amount:2}),checkpointProof(first));
 assert.notEqual(next.checkpoint,first.checkpoint);assert.equal(next.checkpoint.amount,2);
});
test('an identical archive still rejects mixed save identifiers and incomplete levels',async()=>{
 const value={draft:null,amount:1},first=await decodeHybridBrowserRecovery(await recoveryResponse(value)),proof=checkpointProof(first);
 await assert.rejects(decodeHybridBrowserRecovery(await recoveryResponse(value,true,p=>{p.plan.tables.type[0].ID_GUARDADO='mixed';}),proof),/mezclados/);
 await assert.rejects(decodeHybridBrowserRecovery(await recoveryResponse(value,true,p=>{p.plan.tables.gender.pop();}),proof),/incompleto/);
});

test('saving pins the captured applied version when a newer application occurs during archive transport',async()=>{
 const {createHybridPlanClient,hybridAppliedSaved}=await import('../../../../components/menus/flujo-inventario-gtc/compartido/planning-hybrid-plan-client.ts');
 const context={year:2026,brand:'CATERPILLAR',className:'CALZADO'},clock=Date.now(),expiry=new Date(clock+3600000).toISOString();
 const captured={version:1,publicationId:'publication-1',publicationDomain:'financial-memory'},entry={binding:{identity:{model:'hybrid',permissionScope:'test'}},validity:{snapshotCheckedAt:new Date(clock-1000).toISOString(),snapshotExpiresAt:expiry,catalogExpiresAt:expiry},session:{key:'synthetic-session',hybridRoyalty:{syntheticArchiveAuthority:true},draft:null,applied:captured,original:{identity:context,commerce:{originals:{generalReference:{}}},inventory:{source:{snapshot:{sources:{}}},originals:{scopes:[{scope:{kind:'gender'}},{scope:{kind:'type'}}]}},indicators:{source:{}}}}};
 let begin,finish;const started=new Promise(r=>{begin=r;}),archive=new Promise(r=>{finish=r;}),editor={snapshot:()=>({pending:false}),archive:()=>{begin();return archive;}},registry={contextKey:()=> 'context',existingEditor:()=>editor,editor:()=>editor};
 const months=Array.from({length:12},(_,i)=>({year:2026,month:i+1,phase:'projection',missing:[],salesOrigin:'Test',receiptsOrigin:'Test',...Object.fromEntries(['opening','sales','margin','receipts','adjustments','cost','closing','previousYearSales','variation','inventoryDays','coverageDays','gmroi'].map(k=>[k,null]))}));
 let posts=0;const fetcher=async(_url,options)=>{
  if(_url.includes('intent=originals'))return Response.json({token:crypto.randomUUID(),fingerprint:options.headers['X-Hybrid-Original-Fingerprint'],capturedAt:expiry,registeredAt:expiry});
  if(options.method!=='POST')return Response.json({error:'Not found'},{status:404});posts++;const id=options.headers['Idempotency-Key'];return Response.json({id,counts:{general:12,gender:12,type:12},simulated:true,plan:{...context,id,updatedAt:new Date(clock).toISOString(),updatedBy:'test@forus.cl',months}});};
 const client=createHybridPlanClient(registry,fetcher);await client.registerOriginal(entry);assert(client.originalState(entry).descriptor);
 const saving=client.save(entry);await started;entry.session.applied={version:2,publicationId:'publication-2',publicationDomain:'financial-memory'};finish({version:1,digest:'test',bytes:new Uint8Array([1])});await saving;
 assert.equal(client.state('context').error,null);assert.equal(posts,1);assert.equal(client.state('context').savedApplied.version,1);assert(!hybridAppliedSaved(entry.session.applied,client.state('context').savedApplied));
});
