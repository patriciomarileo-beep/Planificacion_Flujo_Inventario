import test from 'node:test';import assert from 'node:assert/strict';
import{context,identity,simulatedSdk,base}from'./live-reader.fixtures.mjs';
const local=await import('../tbx/reader.ts'),foreign=await import('../tbx/reader.ts?retained-module-generation');
const foreignSources=await import('./reader.ts?retained-source-generation');
const foreignBudgets=await import('../../../../../lib/compartido/inventory-validation-budget.ts?retained-budget-generation');
const{createHybridLiveInventoryReader}=await import('./live-reader.ts');
const{createHybridInventoryGet}=await import('./handler.ts');
const{createHybridInventorySourceCache}=await import(new URL('planning-hybrid-inventory-cache.ts',base));
const url='http://localhost/api/flujo-inventario-gtc/hybrid-sources?modelo=hybrid&marca=CATERPILLAR&clase=CALZADO&anio=2026';
const http=read=>createHybridInventoryGet(async()=>({user:{},status:200,error:null}),()=>identity.permissionScope,read,()=>true);
const adapter=read=>createHybridLiveInventoryReader(read);
const legacyReaderError=(status)=>new(class TbxReadError extends Error{constructor(){super('Retained reader error');this.status=status;}})();
const legacySourceError=(status,code)=>new(class HybridInventorySourceError extends Error{constructor(){super('Retained sanitized source failure');this.status=status;this.code=code;}})();

test('retained module constructor differs, but disabled authorization remains HTTP 403 through the real Hybrid handler',async()=>{
 assert.notEqual(local.TbxReadError,foreign.TbxReadError);const sdk=simulatedSdk(),reader=foreign.createTbxReader(sdk,'us-east4',{allowDataReads:()=>false});
 const response=await http(adapter(reader.readInventory).read)(new Request(url));
 assert.equal(response.status,403);const body=await response.json();assert.equal(body.code,'hybrid-read-approval-required');assert.match(body.error,/autorizacion/);assert.equal(sdk.calls.length,0);
});
for(const status of [403,409,413,422,502])for(const generation of ['tagged-foreign','legacy-untagged'])test(generation+' reader error preserves denial status '+status,async()=>{
 const error=generation==='legacy-untagged'?legacyReaderError(status):new foreign.TbxReadError('Known safe reader message',status);
 assert.equal(error instanceof local.TbxReadError,false);
 const response=await http(adapter(async()=>{throw error;}).read)(new Request(url));const body=await response.json();
 assert.equal(response.status,status);assert.equal(body.code,status===403?'hybrid-read-approval-required':status===413?'hybrid-budget':'hybrid-source-incompatible');
 assert.equal('tables'in body,false);assert.equal('rows'in body,false);
});
for(const reason of ['budget','context','validation'])test('retained budget error preserves independent '+reason+' refusal',async()=>{
 const error=new foreignBudgets.InventoryValidationBudgetError('Internal sensitive evidence',reason);
 const response=await http(adapter(async()=>{throw error;}).read)(new Request(url)),body=await response.json();
 assert.equal(response.status,reason==='budget'?413:403);assert.equal(body.code,'hybrid-'+reason);assert(!body.error.includes('sensitive'));
});
for(const generation of ['tagged-foreign','legacy-untagged'])test('HTTP handler preserves an already classified '+generation+' Hybrid error',async()=>{
 const error=generation==='tagged-foreign'?new foreignSources.HybridInventorySourceError('Safe authorization pending',403,'hybrid-read-approval-required'):legacySourceError(403,'hybrid-read-approval-required');
 const direct=await http(async()=>{throw error;})(new Request(url));assert.equal(direct.status,403);assert.equal((await direct.json()).code,'hybrid-read-approval-required');
 const throughAdapter=await http(adapter(async()=>{throw error;}).read)(new Request(url));assert.equal(throughAdapter.status,403);assert.equal((await throughAdapter.json()).code,'hybrid-read-approval-required');
});
for(const error of [Object.assign(Error('secret text'),{status:403}),{kind:'tbx-read-error-v1',status:403,message:'secret text'},
 Object.assign(Error('secret text'),{kind:'tbx-read-error-v1',status:200}),Object.assign(Error('secret text'),{name:'InventoryValidationBudgetError',reason:'unknown'}),
 Object.assign(Error('secret text'),{kind:'hybrid-inventory-source-error-v1',status:200,code:'hybrid-read-approval-required'})])test('unrelated or malformed error cannot turn a read failure into an accepted/empty result '+JSON.stringify(error),async()=>{
 const response=await http(adapter(async()=>{throw error;}).read)(new Request(url)),body=await response.json();
 assert.equal(response.status,502);assert.equal(body.code,'hybrid-read-error');assert(!body.error.includes('secret'));assert.equal('tables'in body,false);
});
for(const [code,status,classification]of [[401,401,'hybrid-authentication'],[403,403,'hybrid-permissions'],[500,502,'hybrid-read-error']])test('actual SDK error '+code+' stays a sanitized failure',async()=>{
 const response=await http(adapter(async()=>{throw Object.assign(Error('secret credential'),{code});}).read)(new Request(url)),body=await response.json();
 assert.equal(response.status,status);assert.equal(body.code,classification);assert(!body.error.includes('secret'));
});
test('fresh valid cache is usable without enabling reads; no cache still returns 403, never an empty package',async()=>{
 let allowed=true;const now=Date.now(),sdk=simulatedSdk(),reader=foreign.createTbxReader(sdk,'us-east4',{allowDataReads:()=>allowed,now:()=>now});
 const get=http(createHybridLiveInventoryReader(reader.readInventory,()=>now).read);const first=await get(new Request(url));assert.equal(first.status,200);const b=await first.json();
 const count=sdk.calls.length;allowed=false;const cached=await get(new Request(url));assert.equal(cached.status,200);assert.equal((await cached.json()).sourceKey,b.sourceKey);assert.equal(sdk.calls.length,count);
 const missing=await get(new Request(url.replace('CATERPILLAR','KEDS')));assert.equal(missing.status,403);assert.equal((await missing.json()).code,'hybrid-read-approval-required');assert.equal(sdk.calls.length,count);
});
for(const age of [31000,300001])test('cache requiring revalidation after '+age+'ms rejects with 403 when reads remain disabled, without another SDK call',async()=>{
 let allowed=true,clock=Date.now();const sdk=simulatedSdk(),reader=foreign.createTbxReader(sdk,'us-east4',{allowDataReads:()=>allowed,now:()=>clock});
 const get=http(createHybridLiveInventoryReader(reader.readInventory,()=>clock).read);assert.equal((await get(new Request(url))).status,200);
 const count=sdk.calls.length;allowed=false;clock+=age;const response=await get(new Request(url));assert.equal(response.status,403);assert.equal((await response.json()).code,'hybrid-read-approval-required');assert.equal(sdk.calls.length,count);
});
test('a real read failure on refresh remains HTTP 502 and retains the prior cached package',async()=>{
 const now=Date.now(),sdk=simulatedSdk(),reader=foreign.createTbxReader(sdk,'us-east4',{allowDataReads:()=>true,now:()=>now});
 const get=http(createHybridLiveInventoryReader(reader.readInventory,()=>now).read),statuses=[];
 const cache=createHybridInventorySourceCache(identity,async path=>{const response=await get(new Request('http://localhost'+path));statuses.push(response.status);return response;},()=>now);
 await cache.read(context);const before=cache.peek(context);sdk.state.metadataError=Object.assign(Error('credential details'),{code:500});
 await assert.rejects(cache.read(context,true),/No se pudieron leer/);assert.deepEqual(statuses,[200,502]);assert.deepEqual(cache.peek(context),before);
});
