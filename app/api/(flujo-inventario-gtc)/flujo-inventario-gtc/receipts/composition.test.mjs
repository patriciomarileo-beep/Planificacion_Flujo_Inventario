import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {registerHooks} from 'node:module';
registerHooks({resolve(s,c,n){try{return n(s,c);}catch(e){const u=new URL(s+'.ts',c.parentURL);if(s.startsWith('.')&&existsSync(u))return {url:u.href,shortCircuit:true};throw e;}}});
const {createReceiptReader,RECEIPTS_MAX_BYTES,RECEIPTS_QUERY}=await import('./reader.ts');
const {createReceiptGet}=await import('./handler.ts');
const filters={brand:'BRAND',className:'SHOES',collection:'"INVIERNO-2026"',firstYear:2025,lastYear:2027};
function mock({bytes=1000,rows,changed=false,fail=false}={}) {
 let jobs=[],meta=0;
 const schema={fields:Object.entries({ANIO:'INTEGER',MES:'INTEGER',MARCA:'STRING',CLASE:'STRING',COLECCION:'STRING',CTO_ACUM_INGRESO:'FLOAT'}).map(([name,type])=>({name,type}))};
 return {jobs,bq:{dataset:()=>({table:()=>({getMetadata:async()=>[{schema,lastModifiedTime:String(1700000000000+(changed&&meta++>0?100:0))}]})}),
 createQueryJob:async options=>{
 jobs.push(options);if(fail)throw new Error('timeout');
 return [{metadata:{statistics:{totalBytesProcessed:String(bytes)}},getQueryResults:async()=>[rows??[
 {year:2026,month:1,collection:options.params.collection,records:1,value:40e6,invalid:0,negative:0}]],
 getMetadata:async()=>[{statistics:{query:{totalBytesBilled:10000000}}}]}];}}};
}
const {createReceiptCompositionReader,RECEIPT_COMPOSITION_QUERY}=await import('./reader.ts');
const {receiptCompositionParams}=await import('../../../../../components/menus/flujo-inventario-gtc/compartido/receipt-distribution.ts');
const compositionFilters={brand:'BRAND',className:'SHOES',periods:[{year:2025,month:4},{year:2026,month:1}]};
const raw=[{year:2025,month:4,collection:'INVIERNO2025',records:1,value:571e6,invalid:0,negative:0},
 {year:2026,month:1,collection:null,records:1,value:40e6,invalid:0,negative:0}];
test('composition GET reads all collections only in the exact parameterized V1 periods, with dry run and 100 MB cap',async()=>{
 const m=mock({rows:raw}),read=createReceiptCompositionReader(m.bq,'us-east4'),body=await read(compositionFilters);
 assert.equal(body.kind,'receipt-composition');assert.equal(body.rows.length,2);assert.equal(body.rows[1].collection,null);
 assert.equal(body.rows[0].value,571);assert.ok(body.historyVersion);assert.equal(m.jobs.length,2);
 assert.equal(m.jobs[0].dryRun,true);assert.equal(m.jobs[1].maximumBytesBilled,'100000000');
 assert.deepEqual(m.jobs[1].params.periodKeys,['2025-04','2026-01']);
 assert.ok(!m.jobs[1].query.includes('@collection'));assert.match(RECEIPT_COMPOSITION_QUERY,/GROUP BY ANIO, MES, COLECCION/);
 assert.ok(!/\b(JOIN|INSERT|UPDATE|DELETE|MERGE|CREATE|ABS)\b/i.test(RECEIPT_COMPOSITION_QUERY));
});
test('composition rejects over-budget reads and schema/source changes without widening limits',async()=>{
 const m=mock({bytes:100000001,rows:raw});await assert.rejects(createReceiptCompositionReader(m.bq,'us-east4')(compositionFilters),e=>e.status===413);
 assert.equal(m.jobs.length,1);
 const unknown=mock({bytes:NaN,rows:raw});await assert.rejects(createReceiptCompositionReader(unknown.bq,'us-east4')(compositionFilters),e=>e.status===413);
 const changed=mock({rows:raw,changed:true});await assert.rejects(createReceiptCompositionReader(changed.bq,'us-east4')(compositionFilters),e=>e.status===503);
});
test('composition caches and coalesces reads, separates scopes, and explicitly refreshes',async()=>{
 const m=mock({rows:raw}),read=createReceiptCompositionReader(m.bq,'us-east4');
 const [a,b]=await Promise.all([read(compositionFilters),read(compositionFilters)]);
 assert.equal(m.jobs.length,2);a.rows[0].value=999;assert.equal(b.rows[0].value,571);
 assert.equal((await read(compositionFilters)).rows[0].value,571);
 await read(compositionFilters,true);assert.equal(m.jobs.length,4);
});
test('composition transport authenticates before reading and leaves the previous collection contract intact',async()=>{
 let reads=0;
 const denied=createReceiptGet(async()=>({user:null,status:403,error:'No access'}),async()=>{throw Error('legacy called')},async()=>{reads++;throw Error('not reached')});
 const request=new Request('http://local/api/flujo-inventario-gtc/receipts?'+receiptCompositionParams(compositionFilters));
 assert.equal((await denied(request)).status,403);assert.equal(reads,0);
 const m=mock({rows:raw}),get=createReceiptGet(async()=>({user:{},status:200,error:null}),async()=>{throw Error('legacy called')},createReceiptCompositionReader(m.bq,'us-east4'));
 const response=await get(request);assert.equal(response.status,200);assert.equal((await response.json()).kind,'receipt-composition');
 const params=receiptCompositionParams(compositionFilters);params.set('genero','HOMBRE');
 assert.equal((await get(new Request('http://local/?'+params))).status,400);assert.equal(m.jobs.length,2);
});
test('unexpected periods are rejected rather than silently assigned',async()=>{
 const m=mock({rows:[{...raw[0],year:2024}]});
 await assert.rejects(createReceiptCompositionReader(m.bq,'us-east4')(compositionFilters),e=>e.status===502);
});
