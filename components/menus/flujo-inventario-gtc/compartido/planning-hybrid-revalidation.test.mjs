import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {existsSync} from 'node:fs';
registerHooks({resolve(s,c,next){try{return next(s,c)}catch(e){if(s.startsWith('.')&&c.parentURL){const u=new URL(s+'.ts',c.parentURL);if(existsSync(u))return{url:u.href,shortCircuit:true};}throw e;}}});
const {capturedSources,context,identity}=await import('./planning-hybrid-inventory-sources.fixtures.mjs');
const {createHybridInventorySourceReader}=await import('../../../../app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/hybrid-sources/reader.ts');
const {createHybridInventorySourceCache,HybridInventoryRequestError}=await import('./planning-hybrid-inventory-cache.ts');
const {HYBRID_INVENTORY_LIVE_CONTRACT}=await import('./planning-hybrid-inventory-sources.ts');
export const instant=Date.parse('2026-12-13T16:00:00Z');
export async function bundle(now=instant){
 const f=capturedSources(),b=await createHybridInventorySourceReader(f.readLedger,f.readText,()=>now).read(context,identity);
 b.contract=HYBRID_INVENTORY_LIVE_CONTRACT;b.verification='bigquery-verified';
 b.checkedAt=new Date(now).toISOString();b.expiresAt=new Date(now+300000).toISOString();
 for(const t of Object.values(b.tables)){t.origin='tbx-reader-v1';t.validity={checkedAt:b.checkedAt,expiresAt:b.expiresAt};}
 return b;
}
export {context,identity};
test('renewal expiry, three consecutive 502s, backoff, request coalescing and recovery retain the original',async()=>{
 let now=instant,calls=0,fail=false;const cache=createHybridInventorySourceCache(identity,async()=>{
  calls++;return fail?Response.json({code:'hybrid-read-error',error:'Temporary read failed'},{status:502}):Response.json(await bundle(now));
 },()=>now);
 const first=await cache.read(context);assert(cache.authorized());await cache.read(context);assert.equal(calls,1);
 fail=true;now+=300001;
 for(const delay of [5000,10000,20000]){
  const before=calls,results=await Promise.allSettled(Array.from({length:8},()=>cache.read(context)));
  assert(results.every(r=>r.status==='rejected'&&r.reason instanceof HybridInventoryRequestError));
  assert.equal(calls,before+1);assert.equal(cache.retryAt(context),now+delay);
  assert.deepEqual(cache.peek(context),first);assert(cache.authorized());
  await assert.rejects(cache.read(context));assert.equal(calls,before+1);now+=delay;
 }
 fail=false;const renewed=await cache.read(context);
 assert.equal(renewed.sourceKey,first.sourceKey);assert.notEqual(renewed.checkedAt,first.checkedAt);
 assert.equal(cache.retryAt(context),0);assert(cache.authorized());assert.equal(calls,5);
});
for(const [status,code,denied]of [[401,'hybrid-authentication',true],[403,'hybrid-permissions',true],[403,'unknown-denial',true],
 [403,'hybrid-read-approval-required',false],[403,'hybrid-context',false],[403,'hybrid-validation',false],[413,'hybrid-budget',false]]){
 test('authorization and read-budget policy '+status+' '+code,async()=>{
  let now=instant,calls=0,fail=false;const b=await bundle();
  const cache=createHybridInventorySourceCache(identity,async()=>{calls++;return Response.json(fail?{code,error:code}:b,{status:fail?status:200});},()=>now);
  await cache.read(context);fail=true;now+=60001;
  await assert.rejects(cache.read(context),e=>e.status===status&&e.code===code&&e.accessDenied===denied);
  assert.equal(cache.authorized(),!denied);assert.equal(cache.peek(context)===null,denied);
  now+=3600000;await assert.rejects(cache.read(context));assert.equal(calls,2,'permission/budget refusals cannot start automatic reads');
 });
}
test('401 HTML responses also revoke access rather than retaining a protected view',async()=>{
 let fail=false;const cache=createHybridInventorySourceCache(identity,async()=>fail?new Response('<html>session ended</html>',{status:401}):Response.json(await bundle()),()=>instant);
 await cache.read(context);fail=true;await assert.rejects(cache.read(context,true));assert.equal(cache.authorized(),false);assert.equal(cache.peek(context),null);
});
test('late responses cannot restore a cleared identity or permissions',async()=>{
 let release;const gate=new Promise(resolve=>release=resolve),b=await bundle();
 const cache=createHybridInventorySourceCache(identity,async()=>{await gate;return Response.json(b);},()=>instant);
 const load=cache.read(context);cache.clear();release();await assert.rejects(load,/identidad/);
 assert.equal(cache.authorized(),false);assert.equal(cache.peek(context),null);
});
test('network failures preserve HTTP error categories and use bounded retries',async()=>{
 let now=instant,fail=false;const cache=createHybridInventorySourceCache(identity,async()=>{if(fail)throw Error('untrusted transport message');return Response.json(await bundle(now));},()=>now);
 await cache.read(context);fail=true;now+=60001;
 await assert.rejects(cache.read(context),e=>e.code==='hybrid-network'&&e.retryable&&!e.message.includes('untrusted'));
 assert.equal(cache.retryAt(context),now+5000);assert(cache.peek(context));
});
test('malformed successful data is not converted into an empty or fresh package',async()=>{
 let fail=false;const b=await bundle(),cache=createHybridInventorySourceCache(identity,async()=>Response.json(fail?{}:b),()=>instant);
 await cache.read(context);fail=true;await assert.rejects(cache.read(context,true),e=>e.status===422&&!e.retryable);
 assert.deepEqual(cache.peek(context),b);
});

test('permission errors from an older module load retain their classification without instanceof',async()=>{
 class PreviousModuleError extends Error{kind='hybrid-inventory-request-error';status=403;code='hybrid-permissions';}
 let fail=false;const cache=createHybridInventorySourceCache(identity,async()=>{if(fail)throw new PreviousModuleError('Permisos revocados.');return Response.json(await bundle());},()=>instant);
 await cache.read(context);fail=true;await assert.rejects(cache.read(context,true),e=>e.accessDenied&&e.status===403);
 assert.equal(cache.authorized(),false);assert.equal(cache.peek(context),null);
});
