import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {existsSync} from 'node:fs';
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){const url=new URL(s+'.ts',c.parentURL);if(existsSync(url))return{url:url.href,shortCircuit:true};throw e}}});
const {createGtcAllocationReader,ALLOCATION_QUERY}=await import('./allocation-reader.ts');
const {createGtcHistoryGet}=await import('./handler.ts');
const {HISTORY_MAX_BYTES}=await import('./reader.ts');
const filters={brand:'CATERPILLAR',className:'CALZADO',collection:'"INVIERNO-2026"',gender:'"HOMBRE"',type:'"BOTIN"',year:2026};
function fixture(){
 const state={calls:[],bytes:221231494,now:Date.UTC(2026,10,13),modified:Date.UTC(2026,10,11),schema:true,change:false};
 const client={dataset(){return{table(){return{async getMetadata(){return[{lastModifiedTime:String(state.modified),schema:{fields:state.schema?['MARCA','CLASE','COLECCION_ACTUAL','GENERO','TIPO','NEGOCIO'].map(name=>({name,type:'STRING'})).concat(['ANO','MES'].map(name=>({name,type:'INTEGER'})),[{name:'VENTA_NETA',type:'FLOAT'}]):[]}}]}}}}},
  async createQueryJob(options){state.calls.push(options);assert.equal(options.maximumBytesBilled,String(HISTORY_MAX_BYTES));assert.equal(options.params.brand,'CATERPILLAR');
   assert.doesNotMatch(options.query,/\b(INSERT|UPDATE|DELETE|MERGE|CREATE|DROP|ALTER)\b|SUM\(DISTINCT|ABS\(/i);
   if(options.dryRun)return[{metadata:{statistics:{totalBytesProcessed:String(state.bytes)}}}];
   return[{async getQueryResults(){if(state.change)state.modified++;return[[{year:2026,month:3,business:'ECOMMERCE',selected:true,sales:25e6,records:5,invalidSales:0},{year:2026,month:3,business:'ECOMMERCE',selected:false,sales:75e6,records:15,invalidSales:0}]]},async getMetadata(){return[{statistics:{startTime:String(state.now),query:{totalBytesBilled:'222298112'}}}]}}];
  }};
 return{state,read:createGtcAllocationReader(client,'us-east4',()=>state.now)};
}

test('one bounded dry run and read provide disjoint numerator/denominator groups without channels or monetary deduplication',async()=>{
 const h=fixture(),body=await h.read(filters);assert.equal(h.state.calls.length,2);assert.equal(h.state.calls[0].dryRun,true);
 assert.equal(body.kind,'participaciones');assert.equal(body.points.find(p=>p.month===3).share,.25);
 assert.equal(h.state.calls[1].params.collection,'INVIERNO-2026');assert.equal(h.state.calls[1].params.allCollections,false);
 assert.match(ALLOCATION_QUERY,/GROUP BY year, month, business, selected/);assert.doesNotMatch(ALLOCATION_QUERY,/\bCANAL\b|\bCOSTO\b|\bUNIDADES\b/);
});

test('over-budget reads stop after dry run, cache denial briefly and retain the 250 MB ceiling',async()=>{
 const h=fixture();h.state.bytes=HISTORY_MAX_BYTES+1;
 await assert.rejects(h.read(filters),e=>e.status===413);await assert.rejects(h.read(filters),e=>e.status===413);
 assert.equal(h.state.calls.length,1);h.state.bytes=221231494;await h.read(filters,true);assert.equal(h.state.calls.length,3);
});

test('metadata, source consistency and detached caches protect each filtered request',async()=>{
 const h=fixture();const[a,b]=await Promise.all([h.read(filters),h.read(filters)]);assert.equal(h.state.calls.length,2);
 a.points[0].share=999;assert.notEqual(b.points[0].share,999);assert.notEqual((await h.read(filters)).points[0].share,999);
 h.state.now+=61000;h.state.modified++;await h.read(filters);assert.equal(h.state.calls.length,4);
 const corrupt=fixture();corrupt.state.schema=false;await assert.rejects(corrupt.read(filters),e=>e.status===502);assert.equal(corrupt.state.calls.length,0);
 const changed=fixture();changed.state.change=true;await assert.rejects(changed.read(filters),e=>e.status===503);
});

test('participations reuse the authenticated GET and never fall through to another detail or history consumer',async()=>{
 let count=0;const request=new Request('http://localhost/api/flujo-inventario-gtc/history?marca=CATERPILLAR&clase=CALZADO&anio=2026&coleccion=%22INVIERNO-2026%22&genero=%22HOMBRE%22&tipo=%22BOTIN%22&detalle=participaciones');
 const denied=createGtcHistoryGet(async()=>({user:null,status:401,error:'No autorizado'}),async()=>{assert.fail()},async()=>{assert.fail()});
 assert.equal((await denied(request)).status,401);
 const get=createGtcHistoryGet(async()=>({user:{},status:200,error:null}),async()=>{assert.fail('Legacy history must not be called')},async f=>{count++;assert.deepEqual(f,filters);return{kind:'participaciones'}});
 assert.equal((await get(request)).status,200);assert.equal(count,1);
 const invalid=new Request(request.url.replace('participaciones','otro'));assert.equal((await get(invalid)).status,400);assert.equal(count,1);
});
