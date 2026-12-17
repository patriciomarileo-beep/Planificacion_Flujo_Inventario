import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {registerHooks} from 'node:module';
registerHooks({resolve(s,c,n){try{return n(s,c);}catch(e){if(s.startsWith('.')&&c.parentURL){const u=new URL(s+'.ts',c.parentURL);if(existsSync(u))return{url:u.href,shortCircuit:true};}throw e;}}});
const {encodeFinancialArchive,decodeFinancialArchive}=await import('./hybrid-plan-persistence-codec.ts');
const roundTrip=value=>decodeFinancialArchive(JSON.parse(JSON.stringify(encodeFinancialArchive(value))));
test('graph round trip preserves undefined, negative zero, sparse arrays and shared references',()=>{
 const shared={ledger:'1.234567891',pending:null,zero:0},value={a:shared,b:shared,optional:undefined,negativeZero:-0,array:new Array(3)};
 value.array[2]=undefined;const restored=roundTrip(value);assert.deepEqual(restored,value);assert.equal(restored.a,restored.b);
 assert.equal(Object.hasOwn(restored,'optional'),true);assert.equal(Object.is(restored.negativeZero,-0),true);
 assert.equal(Object.hasOwn(restored.array,0),false);assert.equal(restored.array.length,3);
});
test('long identical source identities are stored once without losing text',()=>{
 const text='financial-source-'.repeat(1000),encoded=encodeFinancialArchive([text,text,{text}]);
 assert.equal(encoded.strings.length,1);assert.deepEqual(decodeFinancialArchive(encoded),[text,text,{text}]);
});
test('null prototypes and own prototype-like keys restore as data without polluting objects',()=>{
 const value=Object.create(null);value.__proto__={polluted:true};value.constructor='ledger';
 const restored=roundTrip(value);assert.equal(Object.getPrototypeOf(restored),null);assert.deepEqual(restored,value);assert.equal({}.polluted,undefined);
});
for(const [name,value] of [['NaN',NaN],['infinity',Infinity],['function',()=>0],['symbol',Symbol()],['Date',new Date()],['Map',new Map()],['BigInt',1n]])
 test(name+' is rejected instead of silently converting financial data',()=>assert.throws(()=>encodeFinancialArchive(value)));
test('accessors, hidden properties and symbolic keys are rejected',()=>{
 for(const value of [Object.defineProperty({},'secret',{value:1}),{get value(){throw Error('must not execute');}},{[Symbol('x')]:1}])assert.throws(()=>encodeFinancialArchive(value));
});
test('cycles and unsupported array properties are rejected',()=>{
 const cycle={};cycle.next=cycle;assert.throws(()=>encodeFinancialArchive(cycle));
 const array=[];array.extra=1;assert.throws(()=>encodeFinancialArchive(array));
});
test('unknown codec versions, missing references and duplicate keys are rejected',()=>{
 const graph=encodeFinancialArchive({value:1});
 assert.throws(()=>decodeFinancialArchive({...graph,version:2}));
 assert.throws(()=>decodeFinancialArchive({...graph,root:['ref',100]}));
 const duplicate=structuredClone(graph);duplicate.nodes[0].entries.push(['value',2]);assert.throws(()=>decodeFinancialArchive(duplicate));
});
test('unreachable objects, circular references and invalid array indexes are rejected',()=>{
 const graph=encodeFinancialArchive({value:1});const extra=structuredClone(graph);extra.nodes.push({kind:'object',entries:[]});assert.throws(()=>decodeFinancialArchive(extra));
 const cycle=structuredClone(graph);cycle.nodes[0].entries.push(['loop',['ref',0]]);assert.throws(()=>decodeFinancialArchive(cycle));
 const array=encodeFinancialArchive([1]);array.nodes[0].entries[0][0]='length';assert.throws(()=>decodeFinancialArchive(array));
});
test('depth has an explicit bound before recursive work can overflow',()=>{
 const root={};let node=root;for(let n=0;n<302;n++){node.next={};node=node.next;}assert.throws(()=>encodeFinancialArchive(root));
});

test('recovery object capacity is still bounded before allocating decoder nodes',()=>{
 assert.throws(()=>decodeFinancialArchive({version:1,root:null,nodes:new Array(350001),strings:[]}));
});
