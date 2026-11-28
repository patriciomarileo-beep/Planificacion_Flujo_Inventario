import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';import {registerHooks} from 'node:module';
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){const u=new URL(s+'.ts',c.parentURL);if(existsSync(u))return{url:u.href,shortCircuit:true};throw e;}}});
const {createGtcAllocationReader,COMMERCIAL_MAX_BYTES,COMMERCIAL_COMPOSITION_QUERY,commercialMaximumBytes}=await import('./allocation-reader.ts');
const {createGtcHistoryGet}=await import('./handler.ts');
const all='__GTC_ALL__',filters={brand:'BRAND',className:'SHOES',year:2026,collection:all,gender:all,type:all};
function fixture(maximum=100000000){
 const state={time:Date.UTC(2026,10,16),version:Date.UTC(2026,10,15),bytes:179511998,calls:[],metadataCalls:0,change:false};
 const client={dataset(){return{table(){return{async getMetadata(){state.metadataCalls++;return[{lastModifiedTime:String(state.version+(state.change&&state.metadataCalls>1?1:0)),schema:{fields:[...['MARCA','CLASE','COLECCION_ACTUAL','GENERO','TIPO','NEGOCIO'].map(name=>({name,type:'STRING'})),...['ANO','MES'].map(name=>({name,type:'INTEGER'})),{name:'VENTA_NETA',type:'FLOAT'}]}}]}}}}},
 async createQueryJob(options){state.calls.push(options);assert.equal(options.maximumBytesBilled,String(maximum));assert.doesNotMatch(options.query,/\b(INSERT|UPDATE|DELETE|MERGE|CREATE|DROP|ALTER)\b/i);
 if(options.dryRun)return[{metadata:{statistics:{totalBytesProcessed:state.bytes}}}];
 return[{async getQueryResults(){return[[{year:2026,month:1,business:'ECOMMERCE',collection:'INVIERNO-2026',sales:60000000,records:4,invalidSales:0},
 {year:2026,month:1,business:'ECOMMERCE',collection:null,sales:40000000,records:3,invalidSales:0}]]},
 async getMetadata(){return[{statistics:{startTime:state.time,query:{totalBytesBilled:10485760}}}]}}]}};
 return{state,read:createGtcAllocationReader(client,'us-east4',()=>state.time,true)};
}
test('composition refuses the real observed 179.51 MB estimate without executing data or lifting the 100 MB cap',async()=>{
 const h=fixture();assert.equal(COMMERCIAL_MAX_BYTES,100000000);await assert.rejects(h.read(filters),e=>e.status===413&&e.estimatedBytes===179511998);
 await assert.rejects(h.read(filters),e=>e.status===413);assert.equal(h.state.calls.length,1);assert.equal(h.state.calls[0].dryRun,true);
});
test('joint composition reads one scope with all collections including unclassified and no duplicate monetary suppression',async()=>{
 const h=fixture();h.state.bytes=100000000;const [a,b]=await Promise.all([h.read(filters),h.read(filters)]);assert.equal(h.state.calls.length,2);
 assert.equal(a.kind,'commercial-composition');assert.equal(a.rows[0].sales,60);assert.equal(a.rows[1].collection,null);assert.equal(a.rows[1].sales,40);
 assert.deepEqual(h.state.calls[1].params,{brand:'BRAND',className:'SHOES',year:2026});assert.equal(h.state.calls[0].dryRun,true);
 assert.match(COMMERCIAL_COMPOSITION_QUERY,/GROUP BY year, month, business, collection/);assert.doesNotMatch(COMMERCIAL_COMPOSITION_QUERY,/WHERE.*COLECCION|SUM\(DISTINCT|ABS\(/i);
 a.rows[0].sales=0;assert.equal(b.rows[0].sales,60);assert.equal((await h.read(filters)).rows[0].sales,60);
});
test('unknown dry-run estimate blocks reads; changed source version cannot populate the cache',async()=>{
 const h=fixture();h.state.bytes=undefined;await assert.rejects(h.read(filters),e=>e.status===413);assert.equal(h.state.calls.length,1);
 const changed=fixture();changed.state.bytes=10;changed.state.change=true;await assert.rejects(changed.read(filters),e=>e.status===503);
});
test('authenticated existing GET accepts composition only for the complete dimensional scope',async()=>{
 let calls=0;const read=async()=>{calls++;return{kind:'commercial-composition'}};
 const url='http://test/api/flujo-inventario-gtc/history?'+new URLSearchParams({marca:'BRAND',clase:'SHOES',anio:'2026',coleccion:all,genero:all,tipo:all,detalle:'composicion-comercial'});
 const get=createGtcHistoryGet(async()=>({user:{id:'test'},status:200,error:null}),async()=>{throw Error('Wrong reader')},undefined,read);
 assert.equal((await get(new Request(url))).status,200);assert.equal(calls,1);
 assert.equal((await get(new Request(url.replace('coleccion='+all,'coleccion=%22INVIERNO-2026%22')))).status,400);assert.equal(calls,1);
 const denied=createGtcHistoryGet(async()=>({user:null,status:403,error:'Denied'}),read,undefined,read);
 assert.equal((await denied(new Request(url))).status,403);assert.equal(calls,1);
});

test('composition reader itself rejects partial scope before metadata or SQL',async()=>{
 const h=fixture();await assert.rejects(h.read({...filters,collection:'"INVIERNO-2026"'}),e=>e.status===400);
 assert.equal(h.state.metadataCalls,0);assert.equal(h.state.calls.length,0);
});

test('server-only commercial override defaults to 100 MB and never exceeds the authorized 300 MB demo ceiling',()=>{
 assert.equal(commercialMaximumBytes(''),100000000);assert.equal(commercialMaximumBytes('100000000'),100000000);
 assert.equal(commercialMaximumBytes('300000000'),300000000);assert.equal(commercialMaximumBytes('50000000'),50000000);
 for(const raw of ['0','-1','Infinity','NaN','3e8','300000001','9007199254740993','100000000 OR TRUE'])assert.equal(commercialMaximumBytes(raw),100000000);
});
test('demo 300 MB override admits the real estimate with dry run and maximumBytesBilled, still blocks larger and unknown reads',async t=>{
 const previous=process.env.V2_COMMERCIAL_COMPOSITION_MAX_BYTES;process.env.V2_COMMERCIAL_COMPOSITION_MAX_BYTES='300000000';
 t.after(()=>{if(previous===undefined)delete process.env.V2_COMMERCIAL_COMPOSITION_MAX_BYTES;else process.env.V2_COMMERCIAL_COMPOSITION_MAX_BYTES=previous;});
 const h=fixture(300000000);const body=await h.read(filters);assert.equal(h.state.calls.length,2);assert.equal(h.state.calls[0].dryRun,true);
 assert.equal(body.estimatedBytes,179511998);assert.equal(h.state.calls[1].maximumBytesBilled,'300000000');
 const oversized=fixture(300000000);oversized.state.bytes=300000001;await assert.rejects(oversized.read(filters),e=>e.status===413);assert.equal(oversized.state.calls.length,1);
 const unknown=fixture(300000000);unknown.state.bytes=undefined;await assert.rejects(unknown.read(filters),e=>e.status===413);assert.equal(unknown.state.calls.length,1);
 const get=createGtcHistoryGet(async()=>({user:{id:'test'},status:200,error:null}),async()=>{},undefined,oversized.read);
 const response=await get(new Request('http://test/api/flujo-inventario-gtc/history?'+new URLSearchParams({marca:filters.brand,clase:filters.className,anio:'2026',coleccion:all,genero:all,tipo:all,detalle:'composicion-comercial'})));
 assert.equal((await response.json()).maximumBytesBilled,300000000);
});
