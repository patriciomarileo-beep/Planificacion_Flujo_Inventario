// Synthetic storage records only: 24 sheets / 288 months. Not financial-source evidence.
import test from 'node:test';
import assert from 'node:assert/strict';
import {gzipSync} from 'node:zlib';
import {contexts,forbiddenCalls,sha} from './fixtures/hybrid-normal-sources.mjs';
const load=name=>import('../lib/menus/flujo-inventario-gtc/compartido/'+name+'.ts');
const {prepareHybridSaveTransaction:prepare,expandCompactHybridPlan:expand,HYBRID_SAVE_TRANSACTION_SQL:sql}=await load('hybrid-plan-save-transaction');
const {hybridLocalStorageHeads:heads,hybridStorageColumns}=await load('hybrid-plan-storage-identity');
const {HYBRID_PLAN_TABLES}=await load('hybrid-plan-persistence');
const {localBackend}=await import('../lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-save.fixtures.mjs');
const {ANNUAL_PLAN_NUMBERS}=await import('../lib/menus/flujo-inventario/compartido/inventory-annual-plan-store.ts');
const context={brand:'ROCKFORD',className:'CALZADO',year:2026};contexts.push(context);
const levels=['general','gender','type'],empty={general:null,gender:null,type:null};
const options={projectId:'forus-analitica-test-datalake',maximumBytesBilled:'536870912'};
const firstId='11111111-1111-4111-8111-111111111111',secondId='22222222-2222-4222-8222-222222222222';
function plan(id){
 const raw=Buffer.from(JSON.stringify({notice:'SYNTHETIC storage fixture; not an editable financial scenario'})),archive=gzipSync(raw);
 const scopes=[{kind:'general'},{kind:'gender',gender:'MUJER'},{kind:'gender',gender:'HOMBRE'},...Array.from({length:21},(_,i)=>({kind:'type',gender:i<11?'MUJER':'HOMBRE',type:'TIPO '+(i+1)}))];
 const save={id,updatedAt:'2026-12-21T15:00:00.000Z',updatedBy:'synthetic@unit.invalid',identity:{model:'hybrid',permissionScope:'synthetic-only'}};
 const manifest={format:'hybrid-applied-plan',version:1,context,save,scopes,appliedVersion:1,scenarioVersion:1,archive:{encoding:'gzip-base64-graph-v1',bytes:raw.length,sha256:sha(raw),compressedBytes:archive.length,compressedSha256:sha(archive),chunks:1}};
 const tables={general:[],gender:[],type:[]};
 for(const scope of scopes)for(let month=1;month<=12;month++){
  const detail={phase:'projection',readOnly:false,missing:[],sourceLabel:'Synthetic',salesOrigin:'Synthetic',costOrigin:'Synthetic',marginOrigin:'Synthetic',receiptsOrigin:'Synthetic',hybrid:{manifest,scope,evidence:{flow:{provenance:'Synthetic'},commercial:{provenance:'Synthetic'}},...(scope.kind==='general'&&month===1?{chunk:{index:0,data:archive.toString('base64')}}:{})}};
  tables[scope.kind].push({ANIO:2026,MES:month,MARCA:context.brand,CLASE:context.className,...Object.fromEntries(Object.values(ANNUAL_PLAN_NUMBERS).map(column=>[column,column==='ROYALTY'?null:column==='AJUSTES_PREVISTOS'?0:10])),DETALLE_JSON:JSON.stringify(detail),ID_GUARDADO:id,ACTUALIZADO_EN:save.updatedAt,ACTUALIZADO_POR:save.updatedBy,...(scope.kind!=='general'?{GENERO:scope.gender}:{}),...(scope.kind==='type'?{TIPO:scope.type}:{})});
 }
 return {format:'hybrid-applied-plan',version:1,tables,sizes:{archiveBytes:archive.length,compressedBytes:archive.length,jsonBytes:0,largestDetailBytes:0}};
}
const initial=plan(firstId),replacement=plan(secondId);
const submission=(p,expected=empty)=>prepare(p,expected,options);
const record=r=>({...r,DETALLE_JSON:JSON.parse(r.DETALLE_JSON)});
test.afterEach(()=>assert.equal(forbiddenCalls(),0));

test('grouped SQL checks retain the complete input, compare-and-swap and post-write protections',()=>{
 assert.equal((sql.match(/ASSERT /g)||[]).length,1);
 assert(!sql.includes('JSON_VALUE_ARRAY(@texts)'));
 const {job,compact}=submission(plan(firstId));
 const texts=job.configuration.query.queryParameters.find(p=>p.name==='texts');
 assert.deepEqual(texts.parameterType,{type:'ARRAY',arrayType:{type:'STRING'}});
 assert.deepEqual(texts.parameterValue.arrayValues.map(v=>v.value),compact.texts);
 assert.equal((sql.match(/@texts\[OFFSET/g)||[]).length,21);
 for(const reason of ['HYBRID_SAVE_CONFLICT','HYBRID_SAVE_CONTENT_CONFLICT','HYBRID_LEGACY_PLAN_PROTECTED','HYBRID_SAVE_INCOMPATIBLE','HYBRID_SAVE_INCOMPLETE','HYBRID_SAVE_INVALID'])assert(sql.includes(reason));
 assert(!sql.includes('EXCEPT DISTINCT'));assert(!sql.includes('IF NOT reused'));
 assert.match(sql,/BEGIN TRANSACTION;[\s\S]*COMMIT TRANSACTION;/);assert.match(sql,/EXCEPTION WHEN ERROR THEN\nROLLBACK TRANSACTION;\nRAISE;/);
 assert.doesNotMatch(sql,/DELETE FROM |INSERT INTO |CREATE TEMP|\bTRUNCATE\b/);
 assert.equal((sql.match(/MERGE INTO /g)||[]).length,3);
 for(const level of levels){
  const table='`'+HYBRID_PLAN_TABLES[level]+'`';
  const start=sql.indexOf('MERGE INTO '+table+'\nUSING (');
  assert(start>sql.indexOf('HYBRID_SAVE_CONFLICT')&&start<sql.indexOf('SET (saved_counts, saved_hashes)'));
  const insert=sql.slice(start,sql.indexOf(';',start));
  assert(insert.includes("AS incoming\nON FALSE\nWHEN NOT MATCHED BY SOURCE AND ANIO = @year AND MARCA = @brand AND CLASE = @className THEN DELETE\nWHEN NOT MATCHED BY TARGET THEN INSERT ("+hybridStorageColumns(level).join(', ')+")\nVALUES (@year, month_number, @brand, @className,"));
  assert.equal((insert.match(/\bWHEN\b/g)||[]).length,2);
  assert(insert.includes("FROM UNNEST(JSON_QUERY_ARRAY(@rows)) AS j WHERE JSON_VALUE(j, '$.level') = '"+level+"'"));
  assert.equal(insert.includes("JSON_VALUE(j, '$.gender')"),level!=='general');
  assert.equal(insert.includes("JSON_VALUE(j, '$.type')"),level==='type');
  assert.equal(insert.includes('@archive'),level==='general');
  assert.deepEqual([...insert.matchAll(/numbers\[(\d+)\]/g)].map(m=>Number(m[1])),Object.keys(ANNUAL_PLAN_NUMBERS).map((_,i)=>i));
 }
 assert.match(sql,/SET \(saved_counts, saved_hashes\)[\s\S]*n IS DISTINCT FROM n_requested[\s\S]*MAX\(largest\)[\s\S]*COMMIT TRANSACTION;[\s\S]*saved_hashes AS hashes/);
});

test('a new job creates all 24 sheets / 288 records with NULL and zero preserved',async()=>{
 const s=localBackend(),j=submission(initial),expanded=expand(j.compact),receipt=await s.backend.submit(j.job,j.fingerprint);
 assert.deepEqual(receipt.counts,{general:12,gender:24,type:252});
 for(const level of levels){assert.deepEqual(s.state[level].map(record),expanded[level].map(record));assert(s.state[level].every(r=>r.ID_GUARDADO===firstId&&r.ROYALTY===null&&r.AJUSTES_PREVISTOS===0));}
 assert.equal(j.job.configuration.query.maximumBytesBilled,options.maximumBytesBilled);
});

test('confirmed replacement updates the three levels and retries reuse the same durable job',async()=>{
 const s=localBackend(initial.tables),j=submission(replacement,heads(s.state));
 const first=await s.backend.submit(j.job,j.fingerprint),retry=await s.backend.submit(j.job,j.fingerprint);
 assert.deepEqual(retry,first);for(const level of levels)assert(s.state[level].every(r=>r.ID_GUARDADO===secondId));
 await assert.rejects(s.backend.submit(j.job,'different-content'),e=>e.code==='id-reused');
});

test('two independent jobs using stale heads cannot both replace the same plan',async()=>{
 const s=localBackend(initial.tables),expected=heads(s.state),a=submission(replacement,expected),b=submission(plan('33333333-3333-4333-8333-333333333333'),expected);
 const results=await Promise.allSettled([s.backend.submit(a.job,a.fingerprint),s.backend.submit(b.job,b.fingerprint)]);
 assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal(results.find(r=>r.status==='rejected').reason.status,409);
 for(const level of levels)assert(s.state[level].every(r=>r.ID_GUARDADO===secondId));
});

test('same-ID/date/count monetary changes in any table are still rejected by the content proof',async()=>{
 for(const level of levels){const s=localBackend(initial.tables),expected=heads(s.state);s.state[level][0].STOCK_FINAL+=0.001;const before=structuredClone(s.state),j=submission(replacement,expected);
  await assert.rejects(s.backend.submit(j.job,j.fingerprint),e=>e.status===409);assert.deepEqual(s.state,before);}
});

test('mixed saves, partial plans and incomplete monthly sheets remain protected',async()=>{
 const bad=[t=>{t.gender=[];},t=>{t.type[0].ID_GUARDADO=secondId;},t=>{t.type[0].MES=2;},t=>{t.general[0].ACTUALIZADO_POR='different@unit.invalid';}];
 for(const mutate of bad){const tables=structuredClone(initial.tables);mutate(tables);const s=localBackend(tables),before=structuredClone(s.state),j=submission(replacement,heads(s.state));
  await assert.rejects(s.backend.submit(j.job,j.fingerprint),e=>e.status===409);assert.deepEqual(s.state,before);}
});

test('legacy or non-Hybrid records in any level cannot be overwritten',async()=>{
 for(const level of levels){const tables=structuredClone(initial.tables);tables[level][0].DETALLE_JSON='{"phase":"projection"}';const s=localBackend(tables),j=submission(replacement,heads(s.state));
  await assert.rejects(s.backend.submit(j.job,j.fingerprint),e=>e.code==='legacy-protected');assert.deepEqual(s.state,tables);}
});

test('failures at any write stage roll the three tables back together',async()=>{
 for(const stage of ['general-delete','general-insert','gender-delete','gender-insert','type-delete','type-insert','commit']){
  const s=localBackend(initial.tables),before=structuredClone(s.state),j=submission(replacement,heads(s.state));s.fail(stage);
  await assert.rejects(s.backend.submit(j.job,j.fingerprint));assert.deepEqual(s.state,before);
 }
});

test('a lost committed response is resolved by the same job without another submission',async()=>{
 const s=localBackend(initial.tables),j=submission(replacement,heads(s.state));s.lostResponse();await assert.rejects(s.backend.submit(j.job,j.fingerprint));
 assert.equal((await s.backend.lookup(j.job.jobReference.jobId)).receipt.id,secondId);assert.equal(s.calls,1);
});
