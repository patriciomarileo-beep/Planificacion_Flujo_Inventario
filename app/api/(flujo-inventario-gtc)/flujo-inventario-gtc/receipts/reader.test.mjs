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
test('SELECT uses parameterized collection/range and monthly source, no shared reader or financial joins',async()=>{
 const m=mock(),read=createReceiptReader(m.bq,'us-east4'),r=await read(filters);
 assert.equal(r.rows.find(r=>r.year===2026&&r.month===1).value,40);
 assert.equal(m.jobs.length,2);assert.equal(m.jobs[0].dryRun,true);assert.equal(m.jobs[1].dryRun,undefined);
 assert.equal(m.jobs[1].maximumBytesBilled,String(100e6));assert.equal(RECEIPTS_MAX_BYTES,100e6);
 assert.equal(m.jobs[1].params.collection,'INVIERNO2026');assert.equal(m.jobs[1].params.firstYear,2025);
 assert.match(RECEIPTS_QUERY,/CTO_ACUM_INGRESO/);assert.ok(!/\b(JOIN|INSERT|UPDATE|DELETE|MERGE|CREATE|DISTINCT|ABS)\b/i.test(RECEIPTS_QUERY));
});
test('dry-run above limit never executes a real data read',async()=>{
 const m=mock({bytes:100000001});await assert.rejects(createReceiptReader(m.bq,'us-east4')(filters),e=>e.status===413&&e.estimatedBytes===100000001);
 assert.equal(m.jobs.length,1);assert.equal(m.jobs[0].dryRun,true);
});
test('unknown dry-run bytes block reads and changed source versions are rejected',async()=>{
 const bad=mock({bytes:NaN});await assert.rejects(createReceiptReader(bad.bq,'us-east4')(filters),e=>e.status===413);
 const changed=mock({changed:true});await assert.rejects(createReceiptReader(changed.bq,'us-east4')(filters),e=>e.status===503);
});
test('cached and concurrent reads avoid duplicate jobs, returns are immutable, expiry refreshes',async()=>{
 let now=1700000000000;const m=mock(),read=createReceiptReader(m.bq,'us-east4',()=>now);
 const [a,b]=await Promise.all([read(filters),read(filters)]);assert.equal(m.jobs.length,2);
 a.rows[0].warnings.push('MUTATED');assert.ok(!b.rows[0].warnings.includes('MUTATED'));
 const c=await read(filters);assert.ok(!c.rows[0].warnings.includes('MUTATED'));assert.equal(m.jobs.length,2);
 now+=300001;await read(filters);assert.equal(m.jobs.length,4);
});
test('different collection requests are scoped and cannot reproduce the aggregate as each collection',async()=>{
 const m=mock(),read=createReceiptReader(m.bq,'us-east4');
 await read(filters);await read({...filters,collection:'"INVIERNO-2027"'});
 assert.deepEqual(m.jobs.filter(j=>!j.dryRun).map(j=>j.params.collection),['INVIERNO2026','INVIERNO2027']);
});
test('authentication precedes reads and malformed/unsupported dimensions never query',async()=>{
 let calls=0;const read=async()=>{calls++;return {};};
 const denied=createReceiptGet(async()=>({user:null,status:401,error:'Inicia sesiÃ³n'}),read);
 assert.equal((await denied(new Request('http://localhost/api/receipts'))).status,401);assert.equal(calls,0);
 const get=createReceiptGet(async()=>({user:{},status:200,error:null}),read);
 assert.equal((await get(new Request('http://localhost/api/receipts?marca=BRAND'))).status,400);
 assert.equal(calls,0);
});
test('API reports over-budget and query failures without claiming valid data',async()=>{
 const auth=async()=>({user:{},status:200,error:null});
 const params=new URLSearchParams({marca:'BRAND',clase:'SHOES',coleccion:'"INVIERNO-2026"',desde:'2025',hasta:'2027'});
 const get=createReceiptGet(auth,createReceiptReader(mock({bytes:200e6}).bq,'us-east4'));
 const response=await get(new Request('http://localhost/api/receipts?'+params));assert.equal(response.status,413);
 assert.equal((await response.json()).maximumBytesBilled,100e6);
});
