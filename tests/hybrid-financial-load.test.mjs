import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { contexts, forbiddenCalls } from './fixtures/hybrid-normal-sources.mjs';
const { parseHybridFinancialPolicy, hybridFinancialAllocation, withHybridFinancialRequest, hybridFinancialClient } = await import('../lib/compartido/hybrid-financial-load.ts');
const { createInventoryResponseCache }=await import('../lib/menus/flujo-inventario/compartido/inventory-source-cache.ts');
const { planningModelFetcher,planningFinancialAccessDenied,createReadOnlyFetcher }=await import('../components/menus/flujo-inventario-gtc/compartido/read-only-request.ts');
const { hybridRealConfiguration }=await import('../lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-real-service.ts');
const table='forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_TOTAL_STOCK_TBX';
const sql='SELECT @year AS year FROM `'+table+'` WHERE MARCA=@brand AND CLASE=@className';
const user={email:'synthetic@forus.cl',personId:'synthetic-only',role:'PLANIFICADOR FINANCIERO',allowedBrands:contexts.map(c=>c.brand)};
const authorize=async()=>({user,status:200});
async function policy(patch={}){return {id:'synthetic-shared-query-budget',directory:path.join(await mkdtemp(path.join(tmpdir(),'hybrid-budget-unit-')),'issued'),pool:{estimatedBytes:1000000000,billedBytes:1000000000,queryBytes:50000000},...patch};}
const request=(context=contexts[0],hint=true)=>new Request('https://unit.invalid/api/flujo-inventario-gtc/hybrid-sources?'+new URLSearchParams({marca:context.brand,clase:context.className,anio:'2026'}),{headers:hint?{'x-planning-model':'hybrid'}:{}});
const query=context=>({query:sql,params:{brand:context.brand,className:context.className,year:2026},maximumBytesBilled:'50000000',location:'us-east4'});
function sdk({billed=10485760}={}){
 const calls=[],names=table.split('.');let fail=false;
 const client={async createQueryJob(q){calls.push(q);await new Promise(r=>setTimeout(r,2));if(fail&&!q.dryRun)throw Error('synthetic transient');
   const metadata={statistics:{totalBytesProcessed:'1000',query:{statementType:'SELECT',referencedTables:[{projectId:names[0],datasetId:names[1],tableId:names[2]}]}}};
   return [{id:'synthetic-'+calls.length,metadata,async getQueryResults(){return [[{year:2026,value:null}]];},async getMetadata(){return [{status:{state:'DONE'},statistics:{totalBytesProcessed:'1000',query:{totalBytesBilled:String(billed),cacheHit:false}}}];}}];},query(){throw Error('legacy convenience must not bypass guarded creation');},dataset(){return{table(){return{getMetadata:async()=>[{lastModifiedTime:'1',etag:'synthetic',numRows:'1'}]};}};}};
 return {client,calls,set fail(v){fail=v;}};
}

test('policy is off by default, finite, configurable and independent of real brands',async()=>{
 assert.equal(parseHybridFinancialPolicy(''),null);const p=await policy();assert.deepEqual(parseHybridFinancialPolicy(JSON.stringify(p)),p);
 for(const patch of [{pool:{...p.pool,billedBytes:0}},{pool:{...p.pool,queryBytes:Infinity}},{contexts:[]},{directory:'relative'}])assert.throws(()=>parseHybridFinancialPolicy(JSON.stringify({...p,...patch})));
 assert.equal(hybridRealConfiguration({}),null);
});

test('all fictional contexts share one ledger and reserve no quota before a query',async()=>{
 const p=await policy(),all=await Promise.all(contexts.flatMap(c=>Array.from({length:4},()=>hybridFinancialAllocation(p,{...c,catalog:false}))));
 assert.equal(new Set(all.map(a=>a.file)).size,1);
 const state=JSON.parse(await readFile(all[0].file,'utf8'));assert.equal(state.tickets.length,0);assert.equal(state.hybridContext.reservations,'queries-v1');
});

test('concurrent different queries cannot oversubscribe the shared fund; policy changes do not reset it',async()=>{
 const p=await policy({pool:{estimatedBytes:1000000000,billedBytes:60000000,queryBytes:50000000}}),mock=sdk(),client=hybridFinancialClient(mock.client);
 const replies=await Promise.all(Array.from({length:6},(_,i)=>withHybridFinancialRequest(request(contexts[i%3]),async()=>{
  const [job]=await client.createQueryJob({...query(contexts[i%3]),params:{...query(contexts[i%3]).params,operation:i}});await job.getQueryResults();return Response.json({});
 },{policy:()=>p,authorize})));
 assert.equal(replies.filter(r=>r.status===200).length,5);assert.equal(replies.filter(r=>r.status===413).length,1);
 assert.equal(mock.calls.filter(c=>!c.dryRun).length,5);
 const allocation=await hybridFinancialAllocation(p,{...contexts[0],catalog:false}),state=JSON.parse(await readFile(allocation.file,'utf8'));
 assert.equal(state.tickets.filter(t=>t.phase==='done').reduce((n,t)=>n+t.billedBytes,0),5*10485760);
 await assert.rejects(hybridFinancialAllocation({...p,pool:{...p.pool,billedBytes:59000000}},{...contexts[0],catalog:false}));
});

test('concurrent equivalent data reads share their job; existing dry-run and billing accounting remain bounded',async()=>{
 const p=await policy(),mock=sdk(),client=hybridFinancialClient(mock.client);
 const replies=await Promise.all(Array.from({length:6},()=>withHybridFinancialRequest(request(),async()=>{
  const [job]=await client.createQueryJob(query(contexts[0]));await new Promise(r=>setTimeout(r,15));const [rows]=await job.getQueryResults();return Response.json(rows);
 },{policy:()=>p,authorize})));
 assert(replies.every(r=>r.status===200));assert.equal(mock.calls.filter(c=>!c.dryRun).length,1);assert.equal(mock.calls.filter(c=>c.dryRun).length,1);
 const a=await hybridFinancialAllocation(p,{...contexts[0],catalog:false}),state=JSON.parse(await readFile(a.file,'utf8'));
 assert.equal(state.tickets.length,1);assert.equal(state.tickets[0].maximum,10485760);assert(state.audit.some(a=>a.event==='query-complete'));
 assert.equal(forbiddenCalls(),0);
});

test('no policy restores normal readers and their original query limits after corporate authorization',async()=>{
 const raw=sdk(),normal=sdk(),client=hybridFinancialClient(raw.client,normal.client);
 const {hybridFinancialLoadActive,hybridFinancialBudgetActive}=await import('../lib/compartido/hybrid-financial-load.ts');
 const cached=await withHybridFinancialRequest(request(),()=>Promise.resolve(Response.json({source:'cached'})),{policy:()=>null,authorize});
 assert.equal(cached.status,200);assert.equal(normal.calls.length,0);
 let accessChecks=0;const input=query(contexts[0]);
 const response=await withHybridFinancialRequest(request(),async()=>{
  await Promise.resolve();assert.equal(hybridFinancialLoadActive(),false);assert.equal(hybridFinancialBudgetActive(),false);
  const [job]=await client.createQueryJob(input);const [rows]=await job.getQueryResults();return Response.json(rows);
 },{policy:()=>null,authorize:async()=>{accessChecks++;return authorize();}});
 assert.equal(response.status,200);assert.equal(accessChecks,1);assert.equal(raw.calls.length,0);assert.deepEqual(normal.calls,[input]);
});

test('no policy preserves rejection by the previous budget instead of using the unguarded SDK',async()=>{
 const {InventoryValidationBudgetError}=await import('../lib/compartido/inventory-validation-budget.ts');
 const raw=sdk();let checks=0;
 const normal={...raw.client,async createQueryJob(){checks++;throw new InventoryValidationBudgetError('Existing budget exhausted.','budget');}};
 const client=hybridFinancialClient(raw.client,normal);
 const response=await withHybridFinancialRequest(request(),async()=>{await client.createQueryJob(query(contexts[0]));return Response.json({});},{policy:()=>null,authorize});
 assert.equal(response.status,413);assert.equal((await response.json()).error,'Existing budget exhausted.');assert.equal(checks,1);assert.equal(raw.calls.length,0);
});

test('no policy never bypasses corporate denial and malformed policies do not fall back',async()=>{
 let reads=0;const work=async()=>{reads++;return Response.json({});};
 for(const status of [401,403]){
  const response=await withHybridFinancialRequest(request(),work,{policy:()=>null,authorize:async()=>({user:null,status})});assert.equal(response.status,status);
 }
 const invalid=await withHybridFinancialRequest(request(),work,{policy:()=>parseHybridFinancialPolicy('{invalid'),authorize});
 assert.equal(invalid.status,413);assert.equal(reads,0);
});

test('no policy does not inherit an enclosing context policy and restores the caller scope',async()=>{
 const {hybridFinancialLoadActive}=await import('../lib/compartido/hybrid-financial-load.ts');
 const p=await policy(),raw=sdk(),normal=sdk(),client=hybridFinancialClient(raw.client,normal.client);
 const response=await withHybridFinancialRequest(request(),async()=>{
  assert.equal(hybridFinancialLoadActive(),true);
  const inner=await withHybridFinancialRequest(request(contexts[1]),async()=>{assert.equal(hybridFinancialLoadActive(),false);await client.createQueryJob(query(contexts[1]));return Response.json({});},{policy:()=>null,authorize});
  assert.equal(inner.status,200);assert.equal(hybridFinancialLoadActive(),true);return Response.json({});
 },{policy:()=>p,authorize});
 assert.equal(response.status,200);assert.equal(raw.calls.length,0);assert.equal(normal.calls.length,1);
});

test('configured context policies continue to prohibit writes and unsupported SDK methods',async()=>{
 const p=await policy(),mock=sdk(),client=hybridFinancialClient(mock.client);
 for(const invoke of [()=>client.createJob({}),()=>client.request({})]){
  const response=await withHybridFinancialRequest(request(),async()=>{invoke();return Response.json({});},{policy:()=>p,authorize});assert.equal(response.status,403);
 }
 assert.equal(mock.calls.length,0);
});

test('individual limits, context mismatch and missing corporate access reject before SQL',async()=>{
 const p=await policy(),mock=sdk(),client=hybridFinancialClient(mock.client);
 for(const [options,status]of [[{...query(contexts[0]),maximumBytesBilled:'50000001'},413],[query(contexts[1]),403]]){
  const r=await withHybridFinancialRequest(request(),async()=>{await client.createQueryJob(options);return Response.json({});},{policy:()=>p,authorize});assert.equal(r.status,status);
 }
 const denied=await withHybridFinancialRequest(request(),async()=>{throw Error('must not run');},{policy:()=>p,authorize:async()=>({user:null,status:403})});assert.equal(denied.status,403);assert.equal(mock.calls.length,0);
});

test('an exhausted pool does not stop compatible cache hits',async()=>{
 const p=await policy({pool:{estimatedBytes:1000000000,billedBytes:50000000,queryBytes:50000000}}),mock=sdk(),client=hybridFinancialClient(mock.client);let rejected=0;
 for(let i=0;i<5;i++){
  const response=await withHybridFinancialRequest(request(),async()=>{const [job]=await client.createQueryJob({...query(contexts[0]),params:{...query(contexts[0]).params,operation:i}});await job.getQueryResults();return Response.json({});},{policy:()=>p,authorize});if(response.status===413)rejected++;
 }
 assert.equal(rejected,1);
 const response=await withHybridFinancialRequest(request(contexts[1]),async()=>Response.json({cached:true}),{policy:()=>p,authorize});assert.equal(response.status,200);
});

test('source-specific caches update Toolbox alone and coalesce equivalent loads',async()=>{
 let versions={history:'h1',toolbox:'t1'},counts={history:0,toolbox:0};
 const versionsFor=async sources=>Object.fromEntries(sources.map(s=>[s,versions[s]]));
 const history=createInventoryResponseCache(versionsFor,['history']),toolbox=createInventoryResponseCache(versionsFor,['toolbox']);
 const load=source=>async()=>{counts[source]++;await new Promise(r=>setTimeout(r,3));return Response.json({source:'bigquery',value:null});};
 await Promise.all([history('context',load('history')),toolbox('context',load('toolbox'))]);versions.toolbox='t2';
 await Promise.all([history('context',load('history')),...Array.from({length:6},()=>toolbox('context',load('toolbox')))]);
 assert.deepEqual(counts,{history:1,toolbox:2});
});

test('Current requests and fetchers keep their existing behavior; only Hybrid carries the routing hint',async()=>{
 const f=async(_u,i)=>Response.json({hint:new Headers(i?.headers).get('x-planning-model')});
 assert.strictEqual(planningModelFetcher(f,'current'),f);assert.equal((await(await planningModelFetcher(f,'hybrid')('/api/test')).json()).hint,'hybrid');
 let auth=0;const r=await withHybridFinancialRequest(request(contexts[0],false),async()=>Response.json({same:true}),{authorize:async()=>{auth++;throw Error();}});assert.equal(r.status,200);assert.equal(auth,0);
});

test('budget refusals do not revoke corporate access; actual revocations still do',()=>{
 assert.equal(planningFinancialAccessDenied('hybrid',403,'hybrid-context'),false);
 assert.equal(planningFinancialAccessDenied('hybrid',403,'permission_denied'),true);
 assert.equal(planningFinancialAccessDenied('hybrid',401,'hybrid-budget'),true);
 assert.equal(planningFinancialAccessDenied('current',403,'hybrid-context'),true);
});

test('controlled local startup can use normal readers explicitly, without enabling capture mode in production',async()=>{
 const {hybridLocalNormalReads}=await import('../lib/compartido/hybrid-local-mode.ts');
 assert.equal(hybridLocalNormalReads('production','true'),false);assert.equal(hybridLocalNormalReads('development','true'),true);
 const before={NODE_ENV:process.env.NODE_ENV,NEXT_PUBLIC_HYBRID_LOCAL_ROCKFORD_PREPARATION:process.env.NEXT_PUBLIC_HYBRID_LOCAL_ROCKFORD_PREPARATION,NEXT_PUBLIC_HYBRID_LOCAL_NORMAL_READS:process.env.NEXT_PUBLIC_HYBRID_LOCAL_NORMAL_READS};
 try{
  process.env.NODE_ENV='development';process.env.NEXT_PUBLIC_HYBRID_LOCAL_ROCKFORD_PREPARATION='true';process.env.NEXT_PUBLIC_HYBRID_LOCAL_NORMAL_READS='true';
  let url;const read=createReadOnlyFetcher(async input=>{url=String(input);return Response.json({});});
  await read('/api/flujo-inventario-sales?marca=FAKE&clase=CLASS&anio=2026');assert.match(url,/^\/api\/flujo-inventario-gtc\/sales\?/);assert(!url.includes('local-cache'));
 }finally{for(const[k,v]of Object.entries(before))if(v===undefined)delete process.env[k];else process.env[k]=v;}
});

test('real persistence configuration rejects every context outside the approved pilot',()=>{
 const env={HYBRID_REAL_PERSISTENCE_ENABLED:'true',HYBRID_REAL_PERSISTENCE_PROJECT_ID:'forus-analitica-test-datalake',HYBRID_REAL_PERSISTENCE_MAXIMUM_BYTES_BILLED:'33554432',HYBRID_REAL_PERSISTENCE_READ_MAXIMUM_BYTES_BILLED:'33554432',HYBRID_REAL_PERSISTENCE_CONTEXTS:JSON.stringify([contexts[0]])};
 assert.equal(hybridRealConfiguration(env),null);
});

test('losing an issued context ledger never restores spent credit',async()=>{
 const p=await policy(),ctx={...contexts[0],catalog:false},allocation=await hybridFinancialAllocation(p,ctx);
 const {unlink}=await import('node:fs/promises');await unlink(allocation.file);
 await assert.rejects(hybridFinancialAllocation(p,ctx),/fondo emitido/);
});

test('production cannot initialize an empty ephemeral budget pool',async()=>{
 const p=await policy(),previous=process.env.NODE_ENV;process.env.NODE_ENV='production';
 try{await assert.rejects(hybridFinancialAllocation(p,{...contexts[0],catalog:false}),/durable autorizado/);}
 finally{if(previous===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=previous;}
});


test('confirmed cache-hit billing releases only the unused reservation across contexts',async()=>{
 const p=await policy({pool:{estimatedBytes:1000000000,billedBytes:50000000,queryBytes:50000000}}),mock=sdk({billed:0}),client=hybridFinancialClient(mock.client);
 for(let i=0;i<8;i++){
  const c=contexts[i%3];const response=await withHybridFinancialRequest(request(c),async()=>{const [job]=await client.createQueryJob({...query(c),params:{...query(c).params,operation:i}});await job.getQueryResults();return Response.json({});},{policy:()=>p,authorize});assert.equal(response.status,200);
 }
 const a=await hybridFinancialAllocation(p,{...contexts[0],catalog:false}),state=JSON.parse(await readFile(a.file,'utf8'));
 assert.equal(state.tickets.length,8);assert(state.tickets.every(t=>t.phase==='done'&&t.billedBytes===0&&t.maximum===10485760));
 assert.equal(state.audit.filter(a=>a.event==='query-complete').at(-1).billed,0);
});

test('unverifiable billing retains the full reservation and never retries a data job',async()=>{
 const p=await policy(),mock=sdk({billed:null}),client=hybridFinancialClient(mock.client);
 const response=await withHybridFinancialRequest(request(),async()=>{const [job]=await client.createQueryJob(query(contexts[0]));await job.getQueryResults();return Response.json({});},{policy:()=>p,authorize});
 assert.equal(response.status,413);assert.equal(mock.calls.filter(c=>!c.dryRun).length,1);
 const a=await hybridFinancialAllocation(p,{...contexts[0],catalog:false}),state=JSON.parse(await readFile(a.file,'utf8'));
 assert.equal(state.tickets[0].phase,'failed');assert.equal(state.tickets[0].maximum,10485760);assert.equal(state.tickets[0].billedBytes,undefined);
});

test('previous non-pool ledgers retain their conservative accounting unchanged',async()=>{
 const {createInventoryValidationLedger}=await import('../lib/compartido/inventory-validation-budget.ts');
 const p=await policy(),a=await hybridFinancialAllocation(p,{...contexts[0],catalog:false}),state=JSON.parse(await readFile(a.file,'utf8'));
 delete state.hybridContext.reservations;state.hybridContext.pool=false;
 state.tickets=[{id:'previous',fingerprint:'previous',endpoint:'previous',phase:'running',estimate:1000,maximum:20971520}];
 const file=path.join(p.directory,'previous-ledger.json');await writeFile(file,JSON.stringify(state));
 await createInventoryValidationLedger(file).complete('previous','previous-job',{statistics:{totalBytesProcessed:'1000',query:{totalBytesBilled:'0'}}});
 const saved=JSON.parse(await readFile(file,'utf8'));assert.equal(saved.tickets[0].billedBytes,undefined);assert.equal(saved.audit.at(-1).billed,20971520);
});

test('normal financial requests never depend on or consume the optional complementary fund',async()=>{
 const raw=sdk(),normal=sdk(),client=hybridFinancialClient(raw.client,normal.client);let policies=0;
 for(const resource of ['sales','history','budget','accounting-margin','financial-history','options']){
  const url=new URL(request().url);url.pathname='/api/flujo-inventario-gtc/'+resource;
  const response=await withHybridFinancialRequest(new Request(url,{headers:{'x-planning-model':'hybrid'}}),async()=>{await client.createQueryJob(query(contexts[0]));return Response.json({});},{policy:()=>{policies++;throw Error('Must not load this policy');},authorize});assert.equal(response.status,200);
 }
 assert.equal(policies,0);assert.equal(raw.calls.length,0);assert.equal(normal.calls.length,6);
});

test('source-specific caps and the two-table scope reject before any SDK query',async()=>{
 const p=await policy(),mock=sdk(),client=hybridFinancialClient(mock.client);
 const cases=[{query:query(contexts[0]).query.replace('TB_TOTAL_STOCK_TBX','TB_RECEPCION_TBX'),maximumBytesBilled:'10485761',status:413},
  {query:query(contexts[0]).query.replace('TB_TOTAL_STOCK_TBX','TB_PLAN_FLUJO_INVENTARIO'),maximumBytesBilled:'50000000',status:403}];
 for(const c of cases){const response=await withHybridFinancialRequest(request(),async()=>{await client.createQueryJob({...query(contexts[0]),query:c.query,maximumBytesBilled:c.maximumBytesBilled});return Response.json({});},{policy:()=>p,authorize});assert.equal(response.status,c.status);}
 for(const year of [2025,2027]){const response=await withHybridFinancialRequest(request(),async()=>{await client.createQueryJob({...query(contexts[0]),params:{...query(contexts[0]).params,year}});return Response.json({});},{policy:()=>p,authorize});assert.equal(response.status,403);}
 assert.equal(mock.calls.length,0);
});

test('a global fund follows real corporate brand authorization rather than a manual budget list',async()=>{
 const {createGtcRequestAuthorizer}=await import('../lib/menus/flujo-inventario-gtc/compartido/access-policy.ts');
 const p=await policy(),mock=sdk(),client=hybridFinancialClient(mock.client);
 const restricted=createGtcRequestAuthorizer(async()=>({user:{...user,allowedBrands:[contexts[0].brand]},status:200,error:null}));
 const denied=await withHybridFinancialRequest(request(contexts[1]),async()=>{throw Error('Corporate denial must precede reads');},{policy:()=>p,authorize:restricted});assert.equal(denied.status,403);
 const unrestricted=createGtcRequestAuthorizer(async()=>({user:{...user,allowedBrands:null},status:200,error:null}));
 for(const c of contexts){const response=await withHybridFinancialRequest(request(c),async()=>{const [job]=await client.createQueryJob(query(c));await job.getQueryResults();return Response.json({});},{policy:()=>p,authorize:unrestricted});assert.equal(response.status,200);}
 assert.equal(mock.calls.filter(c=>!c.dryRun).length,3);assert.equal(p.contexts,undefined);assert.equal(forbiddenCalls(),0);
});
