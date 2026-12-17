import test from 'node:test';
import assert from 'node:assert/strict';
import './live-reader.fixtures.mjs';
const {createHybridLiveInventoryReader,hybridReadFailureDiagnostic}=await import('./live-reader.ts');
const context={brand:'CATERPILLAR',className:'CALZADO',year:2026},identity={model:'hybrid',permissionScope:'private-scope'};
test('502 diagnostics expose only allowlisted names, system codes and phase',async()=>{
 const secret='token=private credential@example.com SELECT secret';
 const error=Object.assign(new Error(secret,{cause:Object.assign(new TypeError(secret),{code:'ECONNRESET'})}),{code:'EPERM',stack:secret,path:secret});
 const logs=[],reader=createHybridLiveInventoryReader(async()=>{throw error;},Date.now,x=>logs.push(x));
 await assert.rejects(reader.read(context,identity),e=>e.status===502&&e.code==='hybrid-read-error'&&!e.message.includes(secret));
 assert.equal(logs.length,1);assert.equal(logs[0].phase,'read-inventory');
 assert.deepEqual(logs[0].causes,[{name:'Error',code:'EPERM'},{name:'TypeError',code:'ECONNRESET'}]);
 assert(!JSON.stringify(logs).includes(secret));assert(!JSON.stringify(logs).includes(identity.permissionScope));
});
test('arbitrary error names/codes, credentials and circular causes are bounded and sanitized',()=>{
 const error={name:'Bearer credential',code:'secret=value',message:'password',stack:'cookie'};
 error.cause=error;const value=hybridReadFailureDiagnostic(error,'read-inventory');
 assert.equal(value.causes.length,4);assert(value.causes.every(x=>x.name==='Error'&&x.code===null));assert(!JSON.stringify(value).includes('password'));
});
test('permission failures retain their 403 classification and are not reported as 502',async()=>{
 const logs=[],reader=createHybridLiveInventoryReader(async()=>{throw Object.assign(new Error('private'),{code:403});},Date.now,x=>logs.push(x));
 await assert.rejects(reader.read(context,identity),e=>e.status===403&&e.code==='hybrid-permissions');assert.equal(logs.length,0);
});
