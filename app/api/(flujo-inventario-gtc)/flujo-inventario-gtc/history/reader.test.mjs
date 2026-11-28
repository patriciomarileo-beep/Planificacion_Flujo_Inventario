import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync } from 'node:fs';
registerHooks({resolve(specifier,context,next){try{return next(specifier,context);}catch(e){const url=new URL(specifier+'.ts',context.parentURL);if(existsSync(url))return{url:url.href,shortCircuit:true};throw e;}}});
const {createGtcHistoryReader,HISTORY_MAX_BYTES,HISTORY_QUERY}=await import('./reader.ts');
const filters={brand:'CATERPILLAR',className:'CALZADO',collection:'"INVIERNO-2026"',gender:'"HOMBRE"',type:'"BOTIN"',year:2026};
function fixture(bytes=222992210){
 const state={calls:[],modified:Date.UTC(2026,10,11),time:Date.UTC(2026,10,13),schema:true,bytes};
 const client={dataset(){return{table(){return{async getMetadata(){return[{lastModifiedTime:String(state.modified),schema:{fields:state.schema?['MARCA','CLASE','COLECCION_ACTUAL','GENERO','TIPO'].map(name=>({name,type:'STRING'})).concat(['ANO','MES'].map(name=>({name,type:'INTEGER'})),['VENTA_NETA','COSTO','UNIDADES'].map(name=>({name,type:'FLOAT'}))):[]}}];}};}};},
 async createQueryJob(options){state.calls.push(options);assert.equal(options.maximumBytesBilled,String(HISTORY_MAX_BYTES));assert.doesNotMatch(options.query,/\b(INSERT|UPDATE|DELETE|MERGE|CREATE|DROP|ALTER|TRUNCATE)\b|SUM\(DISTINCT|ABS\(/i);
  if(options.dryRun)return[{metadata:{statistics:{totalBytesProcessed:String(state.bytes)}}}];
  return[{async getQueryResults(){return[[{year:2026,month:9,records:2,sales:2e6,cost:1e6,units:20,invalidSales:0,invalidCost:0,invalidUnits:0}]];},async getMetadata(){return[{statistics:{startTime:String(state.time),query:{totalBytesBilled:'223346688'}}}];}}];
 }};
 return{state,read:createGtcHistoryReader(client,'us-east4',()=>state.time)};
}
test('one grouped dry run and one read return twelve months and preserve source records',async()=>{
 const h=fixture();const body=await h.read(filters);assert.equal(h.state.calls.length,2);assert.equal(h.state.calls[0].dryRun,true);assert.equal(body.rows.length,12);
 assert.equal(body.rows[8].records,2);assert.equal(body.rows[8].sales,2);assert.equal(body.rows[0].sales,null);assert.equal(body.rows[8].margin,50);
 assert.equal(h.state.calls[1].params.collection,'INVIERNO-2026');assert.equal(h.state.calls[1].params.year,2026);
 assert.deepEqual(h.state.calls[1].types,{collection:'STRING',gender:'STRING',type:'STRING'});assert.match(HISTORY_QUERY,/GROUP BY ANO, MES/);
});
test('over-limit reads stop after dry run and repeated blocked requests reuse the short error cache',async()=>{
 const h=fixture(HISTORY_MAX_BYTES+1);await assert.rejects(h.read(filters),e=>e.status===413&&e.estimatedBytes===HISTORY_MAX_BYTES+1);
 await assert.rejects(h.read(filters),e=>e.status===413);assert.equal(h.state.calls.length,1);
 h.state.bytes=HISTORY_MAX_BYTES;await h.read(filters,true);assert.equal(h.state.calls.length,3);
});
test('concurrent requests share one read; caller mutations, filters and source revisions remain isolated',async()=>{
 const h=fixture();const[a,b]=await Promise.all([h.read(filters),h.read(filters)]);assert.equal(h.state.calls.length,2);a.rows[8].sales=999;assert.equal(b.rows[8].sales,2);
 assert.equal((await h.read(filters)).rows[8].sales,2);assert.equal(h.state.calls.length,2);
 await h.read({...filters,gender:'null'});assert.equal(h.state.calls.length,4);
 h.state.modified+=1;h.state.time+=61000;await h.read(filters);assert.equal(h.state.calls.length,6);
});
test('schema failures never execute SQL',async()=>{
 const h=fixture();h.state.schema=false;await assert.rejects(h.read(filters),e=>e.status===502);assert.equal(h.state.calls.length,0);
});
