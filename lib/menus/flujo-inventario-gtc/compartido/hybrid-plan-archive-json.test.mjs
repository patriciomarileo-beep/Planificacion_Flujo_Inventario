import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {registerHooks} from 'node:module';
registerHooks({resolve(s,c,n){try{return n(s,c);}catch(e){if(s.startsWith('.')&&c.parentURL){const u=new URL(s+'.ts',c.parentURL);if(existsSync(u))return{url:u.href,shortCircuit:true};}throw e;}}});
const {encodeFinancialArchive,decodeFinancialArchive}=await import('./hybrid-plan-persistence-codec.ts');
const {decodeFinancialArchiveJson}=await import('./hybrid-plan-archive-json.ts');
const {deeplyImmutableFinancialData}=await import('../../../../components/menus/flujo-inventario-gtc/compartido/planning-scenario-financial-integrity.ts');
const {freezeScenario}=await import('../../../../components/menus/flujo-inventario-gtc/compartido/planning-scenario-model.ts');
const read=value=>decodeFinancialArchiveJson(Buffer.from(JSON.stringify(value)));
const roundTrip=value=>read(encodeFinancialArchive(value));
for(const [name,value]of [
 ['null',null],['false',false],['zero',0],['negative zero',-0],['undefined',undefined],
 ['escaped strings','é𝄞\\ \" \n \t \b \u0000'],['lone surrogate','\ud800'],
 ['numeric precision',[Number.MIN_VALUE,Number.MAX_VALUE,1.234567891234567,-1234.56]],
])test('direct byte recovery matches v1 codec: '+name,()=>{
 const graph=encodeFinancialArchive(value);assert.deepEqual(read(graph),decodeFinancialArchive(graph));assert.deepEqual(roundTrip(value),value);
});
test('aliases, sparse holes, undefined properties, null prototypes and prototype-like keys survive exactly',()=>{
 const a=Object.create(null);a.__proto__={value:1};a.constructor='original';
 const sparse=new Array(5);sparse[2]=undefined;sparse[4]=-0;
 const shared={long:'source-revision-'.repeat(100)};const input={a,sparse,first:shared,second:shared};
 const output=roundTrip(input);assert.deepEqual(output,input);assert.equal(output.first,output.second);
 assert.equal(Object.hasOwn(output.sparse,0),false);assert.equal(Object.hasOwn(output.sparse,2),true);
 assert.equal(Object.getPrototypeOf(output.a),null);assert.equal({}.value,undefined);
 const object=JSON.parse('{"__proto__":{"polluted":true}}');assert.deepEqual(roundTrip(object),object);assert.equal({}.polluted,undefined);
});
test('field order, whitespace and forward references do not change the v1 meaning',()=>{
 const graph=encodeFinancialArchive([{a:'long-string-'.repeat(10)},null]);
 const shuffled={strings:graph.strings,nodes:graph.nodes.map(n=>({...('length'in n?{length:n.length}:{}),entries:n.entries,kind:n.kind})),root:graph.root,version:1};
 assert.deepEqual(decodeFinancialArchiveJson(Buffer.from(JSON.stringify(shuffled,null,2))),decodeFinancialArchive(graph));
});
test('bounded randomized v1 graphs match the old decoder including shared references',()=>{
 let seed=753;const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed;};
 for(let n=0;n<200;n++){
  const shared={n,text:'revision-'+String(rand()).repeat(6)},a=new Array(rand()%12);for(let i=0;i<a.length;i++)if(rand()%3)a[i]=rand()%2?shared:undefined;
  const value={shared,alias:shared,a,zero:n%2?-0:0,pending:null,unicode:'MUJER / BOTÍN 𝄞',number:(rand()-2147483648)/1000000};
  assert.deepEqual(roundTrip(value),decodeFinancialArchive(encodeFinancialArchive(value)));assert.equal(roundTrip(value).alias.n,n);
 }
});
for(const [name,mutate]of [
 ['unknown version',g=>({...g,version:2})],['extra header',g=>({...g,extra:1})],['missing header',g=>{delete g.strings;return g;}],
 ['missing reference',g=>({...g,root:['ref',100]})],['missing string',g=>({...g,root:['string',100]})],
 ['negative reference',g=>({...g,root:['ref',-1]})],['fractional reference',g=>({...g,root:['ref',0.5]})],
 ['invalid atom',g=>({...g,root:['wat',0]})],['long undefined atom',g=>({...g,root:['undefined',0]})],
 ['duplicate entries',g=>{g.nodes[0].entries.push(['value',2]);return g;}],
 ['unreachable node',g=>{g.nodes.push({kind:'object',entries:[]});return g;}],
 ['cyclic node',g=>{g.nodes[0].entries.push(['self',['ref',0]]);return g;}],
 ['bad node kind',g=>{g.nodes[0].kind='date';return g;}],['extra node field',g=>{g.nodes[0].extra=true;return g;}],
 ['object with length',g=>{g.nodes[0].length=1;return g;}],['non-string dictionary',g=>{g.strings=[null];return g;}],
])test('malformed archive remains rejected: '+name,()=>assert.throws(()=>read(mutate(encodeFinancialArchive({value:1})))));
for(const key of ['length','-1','1','01','__proto__'])test('invalid array property is rejected: '+key,()=>{
 const g=encodeFinancialArchive([1]);g.nodes[0].entries[0][0]=key;assert.throws(()=>read(g));
});
for(const text of ['{}','[]','{"version":1,"version":1,"root":null,"nodes":[],"strings":[]}',
 '{"version":1,"root":01,"nodes":[],"strings":[]}','{"version":1,"root":1e400,"nodes":[],"strings":[]}',
 '{"version":1,"root":"bad\nstring","nodes":[],"strings":[]}',
 '{"version":1,"root":null,"nodes":[],"strings":[],}',
 '{"version":1,"root":null,"nodes":[],"strings":[]} trailing'])test('invalid JSON is rejected '+JSON.stringify(text),()=>assert.throws(()=>decodeFinancialArchiveJson(Buffer.from(text))));
test('depth and aggregate sparse array capacity remain bounded',()=>{
 const g={version:1,root:['ref',0],strings:[],nodes:[]};for(let i=0;i<302;i++)g.nodes.push({kind:'object',entries:i<301?[['next',['ref',i+1]]]:[]});
 assert.throws(()=>read(g));
 assert.throws(()=>read({version:1,root:['ref',0],strings:[],nodes:[{kind:'array',length:3000000,entries:[['0',['ref',1]]]},{kind:'array',length:1,entries:[]}]}));
});
test('immutable recovery proof is reused only for frozen plain graphs and never trusts a frozen outer reference alone',()=>{
 const saved=freezeScenario({rows:[{value:0},{value:null}]});
 assert(Object.isFrozen(saved.rows[0])&&deeplyImmutableFinancialData(saved,true));
 for(const unsafe of [{get item(){throw Error('getter');}}, {nested:new Map()}, Object.defineProperty({},'hidden',{value:{}}), {[Symbol()]:1}])
   assert.equal(deeplyImmutableFinancialData(freezeScenario(unsafe),true),false);
 const mutable={value:1},unsafe=Object.freeze({mutable});assert.equal(deeplyImmutableFinancialData(unsafe,true),false);mutable.value=2;
 assert.equal(deeplyImmutableFinancialData(unsafe,true),false);
 Object.freeze(mutable);assert.equal(deeplyImmutableFinancialData(unsafe,true),true);assert.equal(deeplyImmutableFinancialData(unsafe,true),true);
 for(const value of [Object.freeze(new Date()),Object.freeze(new Map()),Object.freeze({get unsafe(){throw Error('no getter reads');}})])assert.equal(deeplyImmutableFinancialData(value,true),false);
 const child={},root={child,mutable:{value:1}};Object.freeze(child);Object.freeze(root);
 assert.equal(deeplyImmutableFinancialData(root,true),false);root.mutable.value=3;assert.equal(deeplyImmutableFinancialData(root,true),false);
});
