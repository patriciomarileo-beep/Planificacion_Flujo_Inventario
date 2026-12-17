import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync } from 'node:fs';
const root = new URL('../../', import.meta.url);
registerHooks({resolve(s,c,n){if(s.startsWith('@/'))return{url:new URL(s.slice(2)+'.ts',root).href,shortCircuit:true};try{return n(s,c);}catch(e){if(s.startsWith('.')&&c.parentURL&&existsSync(new URL(s+'.ts',c.parentURL)))return{url:new URL(s+'.ts',c.parentURL).href,shortCircuit:true};throw e;}}});
const { hybridLocalStartup, hybridLocalScope, HYBRID_LOCAL_ROCKFORD_CONTEXT: context, HYBRID_ROCKFORD_PREPARATION_ERROR: error } = await import('./hybrid-local-mode.ts');
const { createHybridLocalGet } = await import('../../app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/local-cache/handler.ts');
const { createReadOnlyFetcher } = await import('../../components/menus/flujo-inventario-gtc/compartido/read-only-request.ts');
const { createHybridPlanEndpoints } = await import('../menus/flujo-inventario-gtc/compartido/hybrid-plan-endpoints.ts');
const user = { email:'synthetic-rockford@forus.cl',personId:'synthetic-only',role:'ADMINISTRADOR',allowedBrands:null };
const url = suffix => new Request('http://localhost/api/flujo-inventario-gtc/local-cache?resource=/api/flujo-inventario-gtc/sales&marca=ROCKFORD&clase=CALZADO&anio=2026'+suffix);
const gateway = (access={user,status:200,error:null}, read=async()=>{throw Error(error);}) => createHybridLocalGet({enabled:()=>true,context,authorize:async()=>access,read,error:()=>error});
async function env(mode,flag,work) {
 const values={NODE_ENV:mode,NEXT_PUBLIC_HYBRID_LOCAL_ROCKFORD_PREPARATION:flag,NEXT_PUBLIC_HYBRID_LOCAL_MERRELL:'false'};
 const before=Object.fromEntries(Object.keys(values).map(k=>[k,process.env[k]]));Object.assign(process.env,values);
 try {await work();} finally {for(const[k,v]of Object.entries(before))if(v===undefined)delete process.env[k];else process.env[k]=v;}
}
test('ROCKFORD preparation takes precedence over the old capture and is impossible in production',()=>{
 assert.equal(hybridLocalStartup('production','true','true'),null);
 assert.equal(hybridLocalStartup('test','true','true'),null);
 assert.equal(hybridLocalStartup('development','false','false'),null);
 assert.equal(hybridLocalStartup('development','true','true').context.brand,'ROCKFORD');
 assert.equal(hybridLocalStartup('development','false','true').context.brand,'MERRELL');
 assert.deepEqual(context,{brand:'ROCKFORD',className:'CALZADO',year:2026});assert(Object.isFrozen(context));
});
test('preparation and frozen/normal scenarios have distinct permission-scoped identities',()=>{
 const a=hybridLocalScope('user-a','local-preparation:ROCKFORD:CALZADO:2026');
 assert.notEqual(a,hybridLocalScope('user-a',null));assert.notEqual(a,hybridLocalScope('user-a','merrell-capture'));
 assert.notEqual(a,hybridLocalScope('user-b','local-preparation:ROCKFORD:CALZADO:2026'));
});
test('all mapped V2 reads go to the authenticated local gate, with cancellation retained',async()=>env('development','true',async()=>{
 const controller=new AbortController();const calls=[];
 const read=createReadOnlyFetcher(async(u,i)=>{calls.push({u,i});return gateway()(new Request('http://localhost'+u));});
 for(const resource of ['inventory-history/options','inventory-history','inventory-accounting-margin','inventory-budget','flujo-inventario-sales','flujo-inventario-version','flujo-inventario-gtc/options','flujo-inventario-gtc/history','flujo-inventario-gtc/hybrid-sources']) {
  const response=await read('/api/'+resource+'?marca=ROCKFORD&clase=CALZADO&anio=2026',{signal:controller.signal});
  assert.equal(response.status,412);assert.match((await response.json()).error,/paquete financiero/);
  assert.equal(new URL(calls.at(-1).u,'http://localhost').pathname,'/api/flujo-inventario-gtc/local-cache');
  assert.equal(calls.at(-1).i.signal,controller.signal);
 }
}));
test('twenty concurrent preparation reads return explicit unavailable, never empty or zero data',async()=>{
 const responses=await Promise.all(Array.from({length:20},()=>gateway()(url(''))));
 for(const response of responses){assert.equal(response.status,412);assert.equal(response.headers.get('X-Inventory-New-Financial-Jobs'),'0');assert.deepEqual(await response.json(),{error});}
});
test('corporate authentication and brand authorization are required before any data operation',async()=>{
 let reads=0;const read=async()=>{reads++;return {};};
 for(const status of [401,403])assert.equal((await gateway({user:null,status,error:'denied'},read)(url(''))).status,status);
 assert.equal((await gateway({user:{...user,allowedBrands:['OTHER-SYNTHETIC']},status:200,error:null},read)(url(''))).status,403);
 assert.equal((await gateway({user:{...user,allowedBrands:['ROCKFORD']},status:200,error:null},read)(url(''))).status,200);
 assert.equal(reads,1);
});
test('other brands, classes and unrelated endpoints cannot reach the preparation reader',async()=>{
 let reads=0;const get=gateway(undefined,async()=>{reads++;return {};});
 for(const [from,to]of [['marca=ROCKFORD','marca=UNAUTHORIZED'],['clase=CALZADO','clase=VESTUARIO']])assert.equal((await get(new Request(url('').url.replace(from,to)))).status,403);
 assert.equal((await get(new Request(url('').url.replace('/sales&','/brand-plan&')))).status,400);
 assert.equal(reads,0);
});
test('production keeps the normal mapping even with the preparation flag retained',async()=>env('production','true',async()=>{
 let target;await createReadOnlyFetcher(async u=>{target=u;return Response.json({});})('/api/inventory-history/options');
 assert.equal(target,'/api/flujo-inventario-gtc/financial-history/options');
}));
test('financial writes and real persistence recovery remain blocked',async()=>env('development','true',async()=>{
 let calls=0;const read=createReadOnlyFetcher(async()=>{calls++;return Response.json({});});
 await assert.rejects(read('/api/inventory-history',{method:'POST'}));await assert.rejects(read('https://example.test/api/inventory-history'));assert.equal(calls,0);
 const endpoint=createHybridPlanEndpoints();assert.equal((await endpoint.POST(new Request('http://localhost',{method:'POST'}))).status,423);
 assert.equal((await endpoint.GET(new Request('http://localhost'))).status,423);
}));
