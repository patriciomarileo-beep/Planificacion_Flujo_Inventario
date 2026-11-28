import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks}from'node:module';import{existsSync}from'node:fs';
registerHooks({resolve(s,c,n){try{return n(s,c);}catch(e){const u=new URL(s+'.ts',c.parentURL);if(existsSync(u))return{url:u.href,shortCircuit:true};throw e;}}});
const{createGtcHistoryGet}=await import('./handler.ts');const{GtcHistoryReadError}=await import('./reader.ts');
const url='http://localhost/api/flujo-inventario-gtc/history?'+new URLSearchParams({marca:'CATERPILLAR',clase:'CALZADO',coleccion:'"INVIERNO-2026"',genero:'"HOMBRE"',tipo:'"BOTIN"',anio:'2026'});
test('corporate authorization runs before validation or history reads',async()=>{
 let reads=0;const get=createGtcHistoryGet(async()=>({user:null,status:401,error:'Sin sesión'}),async()=>{reads++;});
 assert.equal((await get(new Request(url))).status,401);assert.equal(reads,0);
});
test('invalid filters return 400, valid refresh stays scoped, billing failures stay explicit',async()=>{
 const authorize=async()=>({user:{email:'fixture@example.test'},status:200,error:null});let calls=0;
 const get=createGtcHistoryGet(authorize,async(filters,refresh)=>{calls++;assert.equal(filters.year,2026);assert.equal(refresh,true);throw new GtcHistoryReadError('Límite excedido',413,300000000);});
 assert.equal((await get(new Request('http://localhost/api/flujo-inventario-gtc/history'))).status,400);
 const response=await get(new Request(url+'&actualizar=1'));assert.equal(response.status,413);assert.equal(calls,1);
 assert.equal(response.headers.get('Cache-Control'),'private, no-store');assert.equal((await response.json()).estimatedBytes,300000000);
});
