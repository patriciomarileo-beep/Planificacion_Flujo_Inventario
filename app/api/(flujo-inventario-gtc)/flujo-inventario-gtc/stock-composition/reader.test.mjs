import test from 'node:test';import assert from 'node:assert/strict';import{existsSync}from'node:fs';import{registerHooks}from'node:module';
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){const u=new URL(s+'.ts',c.parentURL);if(existsSync(u))return{url:u.href,shortCircuit:true};throw e;}}});
const{createStockReader,STOCK_MAX_BYTES,STOCK_QUERY}=await import('./reader.ts');
const{createStockGet}=await import('./handler.ts');
const filters={brand:'BRAND',className:'SHOES',year:2027};
function fake(bytes=100){
 const calls=[],state={modified:'1793718204372',reads:0,schema:true};
 const fields={ANIO:'INTEGER',MES:'INTEGER',MARCA:'STRING',CLASE:'STRING',COLECCION:'STRING',STOCK_FINAL_VNUEVO:'FLOAT',CALCULO_AJUSTE_STOCK:'FLOAT'};
 const client={dataset(){return{table(){return{async getMetadata(){return[{lastModifiedTime:state.modified,schema:{fields:state.schema?Object.entries(fields).map(([name,type])=>({name,type})):[]}}]}}}}},
 async createQueryJob(o){calls.push(o);if(o.dryRun)return[{metadata:{statistics:{totalBytesProcessed:bytes}}}];
 state.reads++;return[{getQueryResults:async()=>[[{year:2025,month:12,collection:'INVIERNO2026',records:1,value:60e6,adjustment:10e6,invalid:0}]],
 getMetadata:async()=>[{statistics:{query:{totalBytesBilled:100}}}]}];}};
 return{client,calls,state};
}
test('authenticated GET validates context before any read and has no unsupported dimensions',async()=>{
 let reads=0;const denied=createStockGet(async()=>({user:null,status:401,error:'Login'}),async()=>{reads++;});
 assert.equal((await denied(new Request('http://local/api?marca=BRAND&clase=SHOES&anio=2027'))).status,401);assert.equal(reads,0);
 const allowed=createStockGet(async()=>({user:{},status:200,error:null}),async()=>{reads++;return{};});
 for(const suffix of['','?marca=BRAND&clase=SHOES&anio=2027&genero=HOMBRE'])assert.equal((await allowed(new Request('http://local/api'+suffix))).status,400);
 assert.equal(reads,0);
});
test('one bounded parameterized December read preserves published amounts and warnings without raw-stock joins',async()=>{
 const f=fake(),read=createStockReader(f.client,'us-east4'),r=await read(filters);
 assert.equal(r.rows[0].value,60);assert.ok(r.rows[0].warnings.length);assert.equal(f.state.reads,1);
 assert.equal(f.calls[0].dryRun,true);assert.equal(f.calls[1].maximumBytesBilled,String(STOCK_MAX_BYTES));
 assert.deepEqual(f.calls[1].params,{brand:'BRAND',className:'SHOES',firstYear:2024,lastYear:2025,month:12});
 assert.ok(!/JOIN|ABS\(|DISTINCT/.test(STOCK_QUERY));
});
test('over-budget or unknown dry runs block the data query without increasing the limit',async()=>{
 for(const bytes of[100000001,undefined]){const f=fake(bytes);if(bytes===undefined)f.client.createQueryJob=async o=>{f.calls.push(o);return[{metadata:{statistics:{}}}];};
 await assert.rejects(createStockReader(f.client,'us-east4')(filters));assert.equal(f.state.reads,0);}
});
test('cache, concurrent requests and source revisions isolate immutable results',async()=>{
 const f=fake(),read=createStockReader(f.client,'us-east4'),[a,b]=await Promise.all([read(filters),read(filters)]);
 assert.equal(f.state.reads,1);a.rows[0].value=999;assert.equal(b.rows[0].value,60);assert.equal((await read(filters)).rows[0].value,60);
 f.state.modified=String(Number(f.state.modified)+1000);await read(filters);assert.equal(f.state.reads,2);
});
test('schema failures prevent any query and source changes during a read reject the result',async()=>{
 const f=fake();f.state.schema=false;await assert.rejects(createStockReader(f.client,'us-east4')(filters));assert.equal(f.calls.length,0);
 const g=fake(),original=g.client.createQueryJob;g.client.createQueryJob=async o=>{const r=await original(o);if(!o.dryRun)g.state.modified=String(Number(g.state.modified)+1);return r;};
 await assert.rejects(createStockReader(g.client,'us-east4')(filters),/cambió/);
});
