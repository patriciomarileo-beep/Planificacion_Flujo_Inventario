import test from'node:test';import assert from'node:assert/strict';import{readFileSync,mkdtempSync,writeFileSync}from'node:fs';import{tmpdir}from'node:os';import{join}from'node:path';
import{context,identity,rows,simulatedSdk,TBX_TABLES,TBX_MAXIMUM_BYTES,TBX_QUERIES,base}from'./live-reader.fixtures.mjs';
const{createTbxReader}=await import('../tbx/reader.ts');
const{createTbxReaderServices}=await import('../tbx/service.ts');
const{createHybridLiveInventoryReader,hybridRowContentHash}=await import('./live-reader.ts');
const{createHybridInventoryGet}=await import('./handler.ts');
const{createHybridInventorySourceCache}=await import(new URL('planning-hybrid-inventory-cache.ts',base));
const{validateHybridInventorySources,hybridInventoryAvailability}=await import(new URL('planning-hybrid-inventory-sources.ts',base));
const now=Date.now();
function setup(sdk=simulatedSdk(),clock=()=>now,allowed=()=>true){const reader=createTbxReader(sdk,'us-east4',{allowDataReads:allowed,now:clock});return{sdk,reader,live:createHybridLiveInventoryReader(reader.readInventory,clock)};}
test('Hybrid invokes exactly the two existing parametrized readers, preserving December opening and all quality counts',async()=>{
 const{sdk,live}=setup();const b=await live.read(context,identity);
 assert.deepEqual(Object.keys(b.tables),['stock','receipts']);assert.equal(b.verification,'bigquery-verified');
 assert.deepEqual(sdk.calls.filter(c=>c.kind!=='metadata').map(c=>[c.kind,c.id]),[['dry','stock'],['dry','receipts'],['data','stock'],['data','receipts']]);
 for(const c of sdk.calls.filter(c=>c.request)){assert.equal(c.request.maximumBytesBilled,String(TBX_MAXIMUM_BYTES[c.id]));assert.equal(c.request.params.marca,context.brand);assert.equal(c.request.params.clase,context.className);assert.equal(c.request.params.anio,2026);}
 assert.equal(b.tables.stock.capture.parameters.anio_anterior,2025);assert.equal(b.tables.receipts.capture.parameters.primer_anio,2026);
 assert.equal(hybridRowContentHash(b.tables.stock.rows),hybridRowContentHash(rows.stock));assert.equal(b.tables.stock.rows.length,rows.stock.length);
 assert(sdk.calls.every(c=>c.id!=='commercial'));assert.equal(b.tables.stock.execution.billedBytes,10485760);
});
test('unapproved Hybrid reads cause zero metadata calls, dry runs or SQL even with the selector active',async()=>{
 const{sdk,live}=setup(simulatedSdk(),()=>now,()=>false);await assert.rejects(live.read(context,identity),e=>e.status===403&&e.code==='hybrid-read-approval-required');assert.equal(sdk.calls.length,0);
});
test('2026 brand/class parametrization stays independent; other years never reach even metadata',async()=>{
 const{sdk,live}=setup(),values=[];
 for(const c of [context,{brand:'KEDS',className:'CALZADO',year:2026},{brand:'ROCKFORD',className:'VESTUARIO',year:2026}]){
  const b=await live.read(c,identity);assert.deepEqual(b.context,c);assert.equal(b.tables.stock.capture.parameters.marca,c.brand);assert.equal(b.tables.stock.capture.parameters.clase,c.className);values.push(b.sourceKey);
 }
 assert.equal(new Set(values).size,3);const calls=sdk.calls.length;
 for(const year of [2025,2027])await assert.rejects(live.read({...context,year},identity),/reservadas/);assert.equal(sdk.calls.length,calls);
});
test('multiple consumers coalesce; navigation reuses the complete immutable parent package',async()=>{
 const{sdk,live}=setup();const values=await Promise.all(Array.from({length:6},()=>live.read(context,identity)));assert.equal(sdk.calls.filter(c=>c.kind==='data').length,2);
 values[0].tables.stock.rows[0].STOCK_COST='999';assert.notEqual(values[1].tables.stock.rows[0].STOCK_COST,'999');
 const count=sdk.calls.length;await live.read(context,identity);assert.equal(sdk.calls.length,count);
});
test('metadata-only renewal keeps financial identity and uses zero additional data queries',async()=>{
 let clock=now;const{sdk,live}=setup(simulatedSdk(),()=>clock);const a=await live.read(context,identity);clock+=31000;const b=await live.read(context,identity);
 assert.equal(a.sourceKey,b.sourceKey);assert.notEqual(a.checkedAt,b.checkedAt);assert.equal(sdk.calls.filter(c=>c.kind==='data').length,2);assert.equal(sdk.calls.filter(c=>c.kind==='metadata').length,6);
});
test('new job IDs and acquisition dates preserve content identity and keep original acquisition evidence',async()=>{
 const a=await setup().live.read(context,identity),b=await setup(simulatedSdk({generation:2}),()=>now+1000).live.read(context,identity);
 assert.equal(a.sourceKey,b.sourceKey);assert.notEqual(a.tables.stock.capture.jobId,b.tables.stock.capture.jobId);assert.notEqual(a.tables.stock.capture.capturedAt,b.tables.stock.capture.capturedAt);
});
test('row ordering is canonical only in the Hybrid view; no originals, duplicate records or signs are discarded',async()=>{
 const reversed={stock:structuredClone(rows.stock).reverse(),receipts:structuredClone(rows.receipts).reverse()},original=structuredClone(reversed);
 const a=await setup().live.read(context,identity),b=await setup(simulatedSdk({rows:reversed})).live.read(context,identity);
 assert.equal(a.sourceKey,b.sourceKey);assert.deepEqual(a.tables.stock.rows,b.tables.stock.rows);assert.deepEqual(reversed,original);
 assert.equal(hybridRowContentHash([...rows.stock,rows.stock[0]])===hybridRowContentHash(rows.stock),false);
});
test('real content, revisions, context and permissions still change the source identity',async()=>{
 const first=await setup().live.read(context,identity),altered=structuredClone(rows);altered.stock[0].STOCK_COST='123';
 for(const live of [setup(simulatedSdk({rows:altered})).live,setup(simulatedSdk({revision:'revision-2'})).live])assert.notEqual((await live.read(context,identity)).sourceKey,first.sourceKey);
 const p=await setup().live.read(context,{...identity,permissionScope:'other'});assert.notEqual(p.sourceKey,first.sourceKey);
});
test('a source revision changing during extraction rejects the whole result and never retries automatically',async()=>{
 const{sdk,live}=setup(simulatedSdk({changedDuringRead:true}));await assert.rejects(live.read(context,identity),e=>e.status===409);assert.equal(sdk.calls.filter(c=>c.kind==='data').length,2);
});
test('a preflight exceeding its individual ceiling stops before any data job',async()=>{
 const{sdk,live}=setup(simulatedSdk({estimate:999999999}));await assert.rejects(live.read(context,identity),e=>e.status===413&&e.code==='hybrid-budget');
 assert.equal(sdk.calls.filter(c=>c.kind==='dry').length,1);assert.equal(sdk.calls.filter(c=>c.kind==='data').length,0);
});
for(const [code,status,expected]of [[401,401,'hybrid-authentication'],[403,403,'hybrid-permissions'],[500,502,'hybrid-read-error']])test('SDK error '+code+' remains an error, never an absent month',async()=>{
 const{live}=setup(simulatedSdk({metadataError:Object.assign(Error('secret credential text'),{code})}));
 await assert.rejects(live.read(context,identity),e=>e.status===status&&e.code===expected&&!e.message.includes('secret'));
});
test('a successful empty extraction and a recorded zero remain distinct from a read error',async()=>{
 const b=await setup(simulatedSdk({rows:{stock:[],receipts:[]}})).live.read(context,identity);assert.equal(hybridInventoryAvailability(b,'receipts',2026,1).state,'absent');
 const zero=structuredClone(rows.receipts[0]);Object.assign(zero,{MES:1,source_rows:1,known_cost_rows:1,null_cost_rows:0,receipts_original_unit:'0',zero_cost_rows:1});
 const a=await setup(simulatedSdk({rows:{stock:[],receipts:[zero]}})).live.read(context,identity);assert(hybridInventoryAvailability(a,'receipts',2026,1).backedZero);
});
test('source lease expiry and obsolete cache responses remain blocked',async()=>{
 const b=await setup().live.read(context,identity);assert.throws(()=>validateHybridInventorySources(b,context,identity,now+300001),/vencida/);
 let release;const gate=new Promise(r=>release=r);const cache=createHybridInventorySourceCache(identity,async()=>{await gate;return Response.json(b);},()=>now);
 const pending=cache.read(context);cache.clear();release();await assert.rejects(pending,/identidad/);assert.equal(cache.peek(context),null);
});
test('failed refresh preserves prior values but returns the error instead of publishing empty fallback data',async()=>{
 const b=await setup().live.read(context,identity);let fail=false;
 const cache=createHybridInventorySourceCache(identity,async()=>Response.json(fail?{error:'Permisos insuficientes'}:b,{status:fail?502:200}),()=>now);
 await cache.read(context);const before=cache.peek(context);fail=true;await assert.rejects(cache.read(context,true),/Permisos/);assert.deepEqual(cache.peek(context),before);
});
test('client revalidation renews a live lease with metadata instead of letting the complement expire after five minutes',async()=>{
 let clock=now;const{sdk,live}=setup(simulatedSdk(),()=>clock);let http=0;
 const cache=createHybridInventorySourceCache(identity,async()=>{http++;return Response.json(await live.read(context,identity));},()=>clock);
 const first=await cache.read(context);
 for(let i=1;i<=12;i++){clock=now+i*30000;const current=await cache.read(context);assert(Date.parse(current.expiresAt)>clock);assert.equal(current.sourceKey,first.sourceKey);}
 assert.equal(http,7);assert.equal(sdk.calls.filter(c=>c.kind==='data').length,2);assert.equal(sdk.calls.filter(c=>c.kind==='dry').length,2);
});
test('live route still authenticates before readers and exposes budget errors with their own code',async()=>{
 let calls=0;const url=new Request('http://localhost/api/flujo-inventario-gtc/hybrid-sources?modelo=hybrid&marca=CATERPILLAR&clase=CALZADO&anio=2026');
 const denied=createHybridInventoryGet(async()=>({user:null,status:403,error:'denied'}),()=>identity.permissionScope,async()=>{calls++;},()=>true);
 assert.equal((await denied(url)).status,403);assert.equal(calls,0);
 const get=createHybridInventoryGet(async()=>({user:{},status:200,error:null}),()=>identity.permissionScope,setup(simulatedSdk(),()=>now,()=>false).live.read,()=>true);
 const response=await get(url);assert.equal(response.status,403);assert.equal((await response.json()).code,'hybrid-read-approval-required');
});
test('normal Hybrid route has no dependency on audits, saved result paths or the TBX allowance',()=>{
 const code=readFileSync(new URL('./route.ts',import.meta.url),'utf8');assert(code.includes('createHybridLiveInventoryReader'));assert(!/readFile|VALIDATION_TBX_BUDGET_FILE|createHybridInventorySourceReader/.test(code));
});
test('shared service serializes concurrent Hybrid/TBX contexts and reuses only matching original responses',async()=>{
 const keys=['INVENTORY_VALIDATION_HYBRID_BUDGET_FILE','INVENTORY_VALIDATION_TBX_BUDGET_FILE','INVENTORY_VALIDATION_BUDGET_FILE','V2_HYBRID_INVENTORY_DATA_READS_ENABLED','V2_TBX_DATA_READS_ENABLED'];
 const saved=Object.fromEntries(keys.map(k=>[k,process.env[k]])),dir=mkdtempSync(join(tmpdir(),'hybrid-services-test-'));
 try{
  for(const model of ['HYBRID','TBX']){const file=join(dir,model+'.json');writeFileSync(file,JSON.stringify({runId:'simulated-'+model,estimatedLimit:100,billedLimit:100,closed:false,halted:null,tickets:[],rules:[],allowedTables:[],estimates:{},versions:{},epoch:0,audit:[]}));process.env['INVENTORY_VALIDATION_'+model+'_BUDGET_FILE']=file;}
  delete process.env.INVENTORY_VALIDATION_BUDGET_FILE;process.env.V2_HYBRID_INVENTORY_DATA_READS_ENABLED='true';process.env.V2_TBX_DATA_READS_ENABLED='true';
  const sdk=simulatedSdk(),service=createTbxReaderServices((_client,location,options)=>createTbxReader(sdk,location,{...options,now:()=>now}));
  const [hybrid,tbx]=await Promise.all([service.readInventory(context,identity.permissionScope),service.read(context,identity.permissionScope)]);
  assert.equal(sdk.calls.filter(c=>c.kind==='data').length,3);assert.equal(hybrid.tables.commercial,undefined);assert(tbx.tables.commercial);assert.equal(tbx.model,'tbx');
  hybrid.tables.stock.rows[0].STOCK_COST='changed';assert.notEqual(tbx.tables.stock.rows[0].STOCK_COST,'changed');
  await service.readInventory(context,identity.permissionScope);assert.equal(sdk.calls.filter(c=>c.kind==='data').length,3);
  process.env.V2_HYBRID_INVENTORY_DATA_READS_ENABLED='false';await assert.rejects(service.readInventory({...context,brand:'KEDS'},identity.permissionScope),/autorización/);
  assert((await service.read(context,identity.permissionScope)).tables.commercial);assert.equal(sdk.calls.filter(c=>c.kind==='data').length,3);
  process.env.INVENTORY_VALIDATION_HYBRID_BUDGET_FILE=process.env.INVENTORY_VALIDATION_TBX_BUDGET_FILE;
  assert.throws(()=>service.get('hybrid'),/independiente/);
 }finally{for(const k of keys)if(saved[k]===undefined)delete process.env[k];else process.env[k]=saved[k];}
});
