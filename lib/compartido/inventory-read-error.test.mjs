import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {existsSync} from 'node:fs';
registerHooks({resolve(s,c,next){try{return next(s,c);}catch(e){if(s.startsWith('.')&&c.parentURL){const u=new URL(s+'.ts',c.parentURL);if(existsSync(u))return {url:u.href,shortCircuit:true};}throw e;}}});
const {inventoryReadFailure}=await import('./inventory-read-error.ts');
const {InventoryValidationBudgetError}=await import('./inventory-validation-budget.ts');
const {createTbxGet}=await import('../../app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/tbx/handler.ts');
const fallback='No se pudo leer la fuente.';
for(const[reason,status,code]of [['budget',413,'budget_insufficient'],['context',403,'test_context_not_authorized'],['validation',409,'controlled_test_unavailable']])
test('controlled '+reason+' has a specific public response without SDK or secret details',()=>{
 const r=inventoryReadFailure(new InventoryValidationBudgetError('private-file-and-credentials',reason),fallback);
 assert.equal(r.status,status);assert.equal(r.code,code);assert(!JSON.stringify(r).includes('private-file'));assert(!r.error.includes('permisos'));
});
for(const code of [401,'401',16,'UNAUTHENTICATED','invalid_grant'])test('SDK authentication '+code+' is identified safely',()=>{
 const r=inventoryReadFailure({code,message:'sensitive token'},fallback);assert.equal(r.status,401);assert.equal(r.code,'authentication_required');assert(!r.error.includes('sensitive'));
});
for(const code of [403,'403',7,'PERMISSION_DENIED'])test('SDK permission '+code+' remains distinct from a test restriction',()=>{
 const r=inventoryReadFailure({code},fallback);assert.equal(r.status,403);assert.equal(r.code,'permission_denied');
});
test('invalid ADC grant in a transport response is authentication, not a financial read failure',()=>{
 assert.equal(inventoryReadFailure({response:{status:400,data:{error:'invalid_grant'}}},fallback).code,'authentication_required');
});
test('BigQuery byte-limit rejection is budget, including when the SDK reports 403',()=>{
 assert.equal(inventoryReadFailure({code:403,errors:[{reason:'billingTierLimitExceeded'}]},fallback).code,'budget_insufficient');
});
test('request quota rejection is not reported as missing corporate permissions',()=>{
 const r=inventoryReadFailure({code:403,errors:[{reason:'rateLimitExceeded'}]},fallback);assert.equal(r.status,429);assert.equal(r.code,'read_failed');
});
test('unknown SDK messages and non-error values never leak through the public fallback',()=>{
 for(const value of [new Error('credential=/private/token.json'),{errors:'malformed'},{message:'SELECT private SQL'},null,'secret'])assert.deepEqual(inventoryReadFailure(value,fallback),{status:502,code:'read_failed',error:fallback});
});
test('known application processing limits retain their explicit message and correct category',()=>{
 assert.deepEqual(inventoryReadFailure(Error('ignored'),fallback,{status:413,error:'La lectura supera el límite.'}),{status:413,error:'La lectura supera el límite.',code:'budget_insufficient'});
});
for(const[reason,status,code]of [['budget',413,'budget_insufficient'],['context',403,'test_context_not_authorized']])test('actual TBX handler exposes '+reason+' separately and preserves private/no-store',async()=>{
 const get=createTbxGet(async()=>({user:{},status:200,error:null}),()=> 'test-scope',async()=>{throw new InventoryValidationBudgetError('private detail',reason);},()=>true);
 const response=await get(new Request('http://localhost/api/flujo-inventario-gtc/tbx?marca=CATERPILLAR&clase=CALZADO&anio=2026'));
 assert.equal(response.status,status);assert.equal((await response.json()).code,code);assert.equal(response.headers.get('cache-control'),'private, no-store');
});
test('corporate authorization failures still stop before the TBX reader',async()=>{
 for(const status of [401,403]){let reads=0;const get=createTbxGet(async()=>({user:null,status,error:'Acceso corporativo no disponible.'}),()=> 'test',async()=>{reads++;},()=>true);
 const r=await get(new Request('http://localhost/api/flujo-inventario-gtc/tbx?marca=CATERPILLAR&clase=CALZADO&anio=2026'));assert.equal(r.status,status);assert.equal(reads,0);}
});
