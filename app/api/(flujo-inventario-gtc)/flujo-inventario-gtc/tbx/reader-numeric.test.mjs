import test from'node:test';import assert from'node:assert/strict';import{createRequire,registerHooks}from'node:module';import{existsSync}from'node:fs';
registerHooks({resolve(s,c,next){try{return next(s,c);}catch(e){if(s.startsWith('.')&&c.parentURL){const u=new URL(s+'.ts',c.parentURL);if(existsSync(u))return{url:u.href,shortCircuit:true};}throw e;}}});
const require=createRequire(import.meta.url),sdkRequire=createRequire(require.resolve('@google-cloud/bigquery')),Big=sdkRequire('big.js');
const{tbxWireRows}=await import('./reader.ts');
test('real SDK decimal class preserves NUMERIC precision without Number conversion',()=>{const input='12345678901234567890.123456789';assert.equal(tbxWireRows([{amount:new Big(input)}])[0].amount,input);});
test('SDK decimals preserve confirmed zero and null as different values',()=>{assert.deepEqual(tbxWireRows([{zero:new Big('0'),missing:null,tiny:new Big('0.000000001')}]),[{zero:'0',missing:null,tiny:'0.000000001'}]);});
test('unsupported objects and non-finite numbers are rejected instead of serialized as zero or null',()=>{assert.throws(()=>tbxWireRows([{invalid:{}}]));assert.throws(()=>tbxWireRows([{invalid:NaN}]));});
