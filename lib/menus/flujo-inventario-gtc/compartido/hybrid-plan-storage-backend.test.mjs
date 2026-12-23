import test from 'node:test';import assert from 'node:assert/strict';
import {existsSync,readFileSync}from'node:fs';import{registerHooks}from'node:module';
registerHooks({resolve(s,c,n){try{return n(s,c);}catch(e){if(s.startsWith('.')&&c.parentURL){const u=new URL(s+'.ts',c.parentURL);if(existsSync(u))return{url:u.href,shortCircuit:true};}throw e;}}});
const {createHybridPlanStorageBackend}=await import('./hybrid-plan-storage-backend.ts');
const {HYBRID_SAVE_TRANSACTION_SQL:sql,HYBRID_PREVIOUS_SAVE_SQL_HASHES:previousHashes}=await import('./hybrid-plan-save-transaction.ts');
const previousSql=JSON.parse(readFileSync(new URL('../../../../tests/fixtures/hybrid-plan-previous-sql.json',import.meta.url),'utf8'));
const {prepareHybridRecoveryQuery}=await import('./hybrid-plan-recovery.ts');
const {hybridStorageSha,hybridStorageContentHash,hybridStorageRowSql}=await import('./hybrid-plan-storage-identity.ts');
const projectId='forus-analitica-test-datalake',maximumBytesBilled='1000000000',digest='a'.repeat(64),id='hybrid_save_'+'b'.repeat(64);
const context={year:2026,brand:'CATERPILLAR',className:'CALZADO'},savedId='90328723-e3a4-469d-9eea-17445aa3e418';
const receipt={id:savedId,updatedAt:'2026-12-13T14:00:00.000Z',updatedBy:'local@forus.cl',counts:{general:12,gender:60,type:300}};
const job={jobReference:{projectId,location:'us-east4',jobId:id},labels:{hybrid_digest:digest.slice(0,32),hybrid_digest_tail:digest.slice(32)},configuration:{query:{
 query:sql,maximumBytesBilled,useLegacySql:false,parameterMode:'NAMED',useQueryCache:false,queryParameters:Object.entries({year:'2026',brand:'CATERPILLAR',className:'CALZADO',saveId:savedId,savedAt:receipt.updatedAt,author:receipt.updatedBy,rowCount:'372',heads:'{}',rows:'[]',texts:'[]',manifest:'{}',archive:''}).map(([name,value])=>({name,parameterType:{type:'STRING'},parameterValue:{value}}))}}};
function setup(){
 const calls=[],state={job:structuredClone(job),status:'DONE',rows:[{...receipt,counts:JSON.stringify(receipt.counts)}],readRows:[{level:'general',rowJson:'{"zero":0,"pending":null}'}],error:null,createError:null,lookupError:null,repeatPage:false};
 const handle={getMetadata:async()=>{calls.push('metadata');if(state.lookupError)throw state.lookupError;return[{...state.job,status:{state:state.status},configuration:{query:{...state.job.configuration.query}},...state.meta}];},
 getQueryResults:async options=>{calls.push(['result',options]);return[state.rows,null];}};
 const client={kind:'local-simulation',createJob:async request=>{calls.push('submit');state.job=request;if(state.createError)throw state.createError;return[handle];},
 createQueryJob:async query=>{calls.push(['read',query]);if(state.error)throw state.error;return[{getMetadata:handle.getMetadata,getQueryResults:async options=>{
  calls.push(['page',options]);if(state.pageError)throw state.pageError;
  const index=Number(options.pageToken??0),size=options.maxResults;return[state.readRows.slice(index,index+size),state.repeatPage?{pageToken:'0'}:index+size<state.readRows.length?{pageToken:String(index+size)}:null];}}];},
 job:(value,options)=>{calls.push(['lookup',value,options]);return handle;}};
 const backend=createHybridPlanStorageBackend({mode:'local-simulation',projectId,maximumBytesBilled,client});
 return{backend,client,calls,state,handle};
}
test('real storage cannot be activated by a backend call in blocked mode',async()=>{
 const s=setup(),blocked=createHybridPlanStorageBackend({mode:'blocked',projectId,maximumBytesBilled,client:s.client});
 for(const call of [()=>blocked.submit(job,digest),()=>blocked.lookup(id),()=>blocked.snapshot(prepareHybridRecoveryQuery(context,maximumBytesBilled))])await assert.rejects(call(),e=>e.status===423);
 assert.deepEqual(s.calls,[]);
});
test('one successful SDK-shaped submission verifies job identity, fingerprint and all three counts',async()=>{
 const s=setup();assert.deepEqual(await s.backend.submit(job,digest),receipt);assert.equal(s.calls.filter(c=>c==='submit').length,1);
});
test('a pending durable job is not read as a missing job or submitted again',async()=>{
 const s=setup();s.state.status='RUNNING';assert.deepEqual(await s.backend.lookup(id),{fingerprint:digest,pending:true});
 assert.equal(s.calls.some(c=>c==='submit'),false);assert.equal(s.calls.some(c=>Array.isArray(c)&&c[0]==='result'),false);
});
test('lost response is recovered through metadata and results under the same job id',async()=>{
 const s=setup();s.state.createError=Error('response lost after commit');await assert.rejects(s.backend.submit(job,digest),e=>e.status===503);
 s.state.createError=null;assert.deepEqual(await s.backend.lookup(id),{fingerprint:digest,receipt});assert.equal(s.calls.filter(c=>c==='submit').length,1);
});
test('job-not-found is the only lookup error interpreted as no prior submission',async()=>{
 const s=setup();s.state.lookupError={code:404};assert.equal(await s.backend.lookup(id),null);
 s.state.lookupError={code:403,message:'secret access token'};await assert.rejects(s.backend.lookup(id),e=>e.status===403&&!e.message.includes('secret'));
});
for(const [name,change]of [
 ['other project',j=>{j.jobReference.projectId='other-project';}],['other location',j=>{j.jobReference.location='US';}],
 ['other SQL',j=>{j.configuration.query.query='DELETE FROM other';}],['higher budget',j=>{j.configuration.query.maximumBytesBilled='2000000000';}],
 ['wrong digest',j=>{j.labels.hybrid_digest='0'.repeat(32);}],['unexpected destination table',j=>{j.configuration.query.destinationTable={projectId:'other-project'};}],['unexpected job mode',j=>{j.configuration.copy={};}],['duplicate parameters',j=>{j.configuration.query.queryParameters.push(j.configuration.query.queryParameters[0]);}]
])test(name+' is rejected before submitting a job',async()=>{const s=setup(),j=structuredClone(job);change(j);await assert.rejects(s.backend.submit(j,digest),e=>e.status===400);assert.equal(s.calls.length,0);});
test('SDK transaction conflict remains a controlled conflict without resubmission',async()=>{
 const s=setup();s.state.createError=Error('HYBRID_SAVE_CONTENT_CONFLICT: private SQL');await assert.rejects(s.backend.submit(job,digest),e=>e.status===409&&!e.message.includes('private'));
 assert.equal(s.calls.filter(c=>c==='submit').length,1);
});
test('malformed or incomplete commit receipt stays unconfirmed',async()=>{
 for(const rows of [[],[receipt,receipt],[{...receipt,counts:{general:12,gender:0,type:300}}]]){const s=setup();s.state.rows=rows;await assert.rejects(s.backend.submit(job,digest),e=>e.status===503);assert.equal(s.calls.filter(c=>c==='submit').length,1);}
});
test('a completed receipt from a different author cannot be accepted',async()=>{
 const s=setup();s.state.rows=[{...receipt,updatedBy:'another@forus.cl'}];await assert.rejects(s.backend.submit(job,digest),e=>e.code==='storage-receipt-unconfirmed');
});
test('one snapshot job is paginated with bounded pages and no duplicate query',async()=>{
 const s=setup();s.state.readRows=Array.from({length:288},(_,n)=>({level:'general',rowJson:JSON.stringify({n})}));
 const stream=await s.backend.snapshot(prepareHybridRecoveryQuery(context,maximumBytesBilled));const rows=[];for await(const r of stream)rows.push(r);
 assert.equal(rows.length,288);assert.equal(s.calls.filter(c=>Array.isArray(c)&&c[0]==='read').length,1);
 assert.deepEqual(s.calls.filter(c=>Array.isArray(c)&&c[0]==='page').map(c=>c[1].pageToken),[undefined,'128','256']);
 assert(s.calls.filter(c=>Array.isArray(c)&&c[0]==='page').every(c=>c[1].autoPaginate===false&&c[1].maxResults===128));
});
test('SQL rejects excessive bytes before returning the large record body',()=>{
 const q=prepareHybridRecoveryQuery(context,maximumBytesBilled);assert.match(q.query,/SUM\(BYTE_LENGTH\(rowJson\)\) OVER/);assert.match(q.query,/AS oversized/);
 assert.equal((q.query.match(/UNION ALL/g)||[]).length,2);assert(!q.query.includes('_VERSION'));
});
test('oversized record and repeated page token are failures, never empty data',async()=>{
 const s=setup();s.state.readRows=[{level:'general',rowJson:null,oversized:true}];const stream=await s.backend.snapshot(prepareHybridRecoveryQuery(context,maximumBytesBilled));
 await assert.rejects(async()=>{for await(const r of stream)void r;},e=>e.status===413);
 s.state.readRows=[];s.state.repeatPage=true;const repeated=await s.backend.snapshot(prepareHybridRecoveryQuery(context,maximumBytesBilled));
 await assert.rejects(async()=>{for await(const r of repeated)void r;},e=>e.code==='storage-pagination');
});
for(const [name,error,status]of [['missing table',{code:404},503],['denied',{code:403},403],['budget',{errors:[{reason:'billingTierLimitExceeded'}]},413],['quota',{code:403,errors:[{reason:'rateLimitExceeded'}]},429]])
 test('snapshot '+name+' does not become absence or trigger a retry',async()=>{const s=setup();s.state.error=error;await assert.rejects(s.backend.snapshot(prepareHybridRecoveryQuery(context,maximumBytesBilled)),e=>e.status===status);assert.equal(s.calls.length,1);});
test('content hashing preserves raw database representation and ignores row ordering only',()=>{
 const a=hybridStorageSha('{"amount":1.0}'),b=hybridStorageSha('{"amount":1}');assert.notEqual(a,b);
 assert.equal(hybridStorageContentHash([a,b]),hybridStorageContentHash([b,a]));assert.notEqual(hybridStorageContentHash([a,b]),hybridStorageContentHash([a]));
 assert(hybridStorageRowSql('general').includes("FORMAT_TIMESTAMP('%Y-%m-%dT%H:%M:%E3SZ'"));
 assert(sql.includes('HYBRID_SAVE_CONTENT_CONFLICT'));assert(sql.includes('row_hash'));
});

test('an extra destination on a snapshot cannot turn recovery into an export job',async()=>{
 const s=setup(),q=prepareHybridRecoveryQuery(context,maximumBytesBilled);q.destination='other-project.other.table';
 await assert.rejects(s.backend.snapshot(q),e=>e.status===400);assert.equal(s.calls.length,0);
});

for(const [name,mutate]of [
 ['different saved id',r=>{r.id='be239a1d-0341-4ca2-ae9e-3af99235c997';}],
 ['different timestamp',r=>{r.updatedAt='2026-12-13T14:01:00.000Z';}],
 ['different row count',r=>{r.counts={general:12,gender:72,type:300};}],
])test('durable lookup rejects a receipt with '+name,async()=>{
 const s=setup(),r=structuredClone(receipt);mutate(r);s.state.rows=[r];
 await assert.rejects(s.backend.lookup(id),e=>e.code==='storage-receipt-unconfirmed');assert.equal(s.calls.some(c=>c==='submit'),false);
});

test('old head contracts without a content proof cannot authorize replacement',async()=>{
 const {validateHybridSaveHeads}=await import('./hybrid-plan-save-transaction.ts');
 const head={id:savedId,updatedAt:receipt.updatedAt,count:12};
 assert.throws(()=>validateHybridSaveHeads({general:head,gender:null,type:null}),e=>e.code==='heads');
 assert.doesNotThrow(()=>validateHybridSaveHeads({general:{...head,contentHash:'c'.repeat(64)},gender:null,type:null}));
});

test('each of the three table content proofs detects an amount change with identical heads',async()=>{
 const {hybridLocalStorageHeads}=await import('./hybrid-plan-storage-identity.ts');
 const row={ANIO:2026,MES:1,MARCA:'CATERPILLAR',CLASE:'CALZADO',VENTA:100,STOCK_FINAL:10,DETALLE_JSON:'{}',ID_GUARDADO:savedId,ACTUALIZADO_EN:receipt.updatedAt,ACTUALIZADO_POR:receipt.updatedBy};
 const tables={general:[row],gender:[{...row,GENERO:'MUJER'}],type:[{...row,GENERO:'MUJER',TIPO:'BOTIN'}]};
 const before=hybridLocalStorageHeads(tables);
 for(const level of ['general','gender','type']){
  const changed=structuredClone(tables);changed[level][0].STOCK_FINAL+=0.01;const after=hybridLocalStorageHeads(changed);
  assert.notEqual(after[level].contentHash,before[level].contentHash);
  for(const key of ['id','count','updatedAt'])assert.equal(after[level][key],before[level][key]);
  for(const other of ['general','gender','type'].filter(x=>x!==level))assert.deepEqual(after[other],before[other]);
 }
});

test('compact job metadata confirms the same complete receipt without financial query parameters',async()=>{
 const s=setup(),hash=hybridStorageSha(JSON.stringify([receipt.id,receipt.updatedAt,receipt.updatedBy,372]));
 s.state.job.labels={...s.state.job.labels,hybrid_receipt:hash.slice(0,32),hybrid_receipt_tail:hash.slice(32)};
 delete s.state.job.configuration.query.queryParameters;
 assert.deepEqual(await s.backend.lookup(id),{fingerprint:digest,receipt});
 for(const [field,value]of [['id','be239a1d-0341-4ca2-ae9e-3af99235c997'],['updatedAt','2026-12-13T14:01:00.000Z'],['updatedBy','other@forus.cl'],['counts',{general:12,gender:72,type:300}]]){
  s.state.rows=[{...receipt,[field]:value}];
  await assert.rejects(s.backend.lookup(id),e=>e.code==='storage-receipt-unconfirmed');
 }
 assert.equal(s.calls.some(c=>c==='submit'),false);
});

test('the prior transaction can still be followed after deployment without submitting it again',async()=>{
 for(const historical of Object.values(previousSql)){
  const s=setup();s.state.job.configuration.query.query=historical;
  assert(previousHashes.includes(hybridStorageSha(historical)));
  assert.notEqual(sql,historical);assert.deepEqual(await s.backend.lookup(id),{fingerprint:digest,receipt});
  assert.equal(s.calls.some(c=>c==='submit'),false);
  s.state.job.configuration.query.query=historical+' -- unexpected change';
  await assert.rejects(s.backend.lookup(id),e=>e.code==='storage-job');
 }
});

test('an inconsistent compact receipt is rejected before any job submission',async()=>{
 const s=setup(),changed=structuredClone(job);changed.labels.hybrid_receipt='a'.repeat(32);changed.labels.hybrid_receipt_tail='b'.repeat(32);
 await assert.rejects(s.backend.submit(changed,digest),e=>e.code==='storage-job');assert.equal(s.calls.length,0);
});

test('the V1-style three-table transaction groups checks and avoids a full-plan equality branch',()=>{
 assert.equal((sql.match(/ASSERT /g)||[]).length,1);assert(!sql.includes('EXCEPT DISTINCT'));assert(!sql.includes('DECLARE reused'));
 assert.doesNotMatch(sql,/CREATE TEMP TABLE|DELETE FROM|INSERT INTO/);
 assert.equal((sql.match(/FROM `forus-analitica-test-datalake\.silver\.ft_cl_planificacion_TB_FLUJO_INVENTARIO_ANUAL[^`]*` AS t WHERE/g)||[]).length,6);
 assert(sql.includes('HYBRID_SAVE_CONTENT_CONFLICT'));assert(sql.includes('HYBRID_LEGACY_PLAN_PROTECTED'));
 assert.equal((sql.match(/MERGE INTO /g)||[]).length,3);assert.equal((sql.match(/THEN DELETE/g)||[]).length,3);
});

test('SDK polling requests compact metadata and keeps legacy receipt verification available',async()=>{
 const {createHybridBigQueryStorageClient}=await import('./hybrid-plan-bigquery.ts');
 const requests=[],hash=hybridStorageSha(JSON.stringify([receipt.id,receipt.updatedAt,receipt.updatedBy,372]));
 let legacy=false;
 const client=createHybridBigQueryStorageClient({gate:{mode:'bigquery',realEnabled:()=>true},projectId,client:{job:()=>({
  async getMetadata(options){requests.push(options.fields);const source={jobReference:job.jobReference,status:{state:'DONE'},configuration:{labels:{...job.labels,...(!legacy?{hybrid_receipt:hash.slice(0,32),hybrid_receipt_tail:hash.slice(32)}:{})},query:{query:sql}}};
   if(options.fields.includes('queryParameters'))source.configuration.query.queryParameters=job.configuration.query.queryParameters;
   return[source];},getQueryResults:async()=>[[{...receipt,counts:JSON.stringify(receipt.counts)}],null],
 })}});
 const backend=createHybridPlanStorageBackend({mode:'bigquery',realEnabled:()=>true,projectId,maximumBytesBilled,client});
 assert.deepEqual(await backend.lookup(id),{fingerprint:digest,receipt});
 assert.equal(requests.length,1);assert(!requests[0].includes('queryParameters'));
 legacy=true;assert.deepEqual(await backend.lookup(id),{fingerprint:digest,receipt});
 assert.equal(requests.length,3);assert(requests[2].includes('queryParameters'));
});

test('a concurrent same-ID SDK admission verifies the existing job with one create attempt',async()=>{
 const s=setup();s.state.createError={code:409};
 assert.deepEqual(await s.backend.submit(job,digest),receipt);assert.equal(s.calls.filter(c=>c==='submit').length,1);
 const later=setup();later.state.createError={code:409};
 later.state.meta={configuration:{query:structuredClone(job.configuration.query)}};
 const retry=structuredClone(job);
 retry.configuration.query.queryParameters.find(p=>p.name==='savedAt').parameterValue.value='2026-12-15T14:00:00.000Z';
 assert.deepEqual(await later.backend.submit(retry,digest),receipt);
 const other=setup();other.state.createError={code:409};other.state.meta={labels:{hybrid_digest:'c'.repeat(32),hybrid_digest_tail:'d'.repeat(32)}};
 await assert.rejects(other.backend.submit(job,digest),e=>e.code==='id-reused');assert.equal(other.calls.filter(c=>c==='submit').length,1);
 const pending=setup();pending.state.createError={code:409};pending.state.status='RUNNING';
 await assert.rejects(pending.backend.submit(job,digest),e=>e.code==='save-pending');assert.equal(pending.calls.filter(c=>c==='submit').length,1);
});
