import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
registerHooks({resolve(s,c,n){try{return n(s,c);}catch(e){if(s.startsWith('.')&&c.parentURL){const u=new URL(s+'.ts',c.parentURL);if(existsSync(u))return{url:u.href,shortCircuit:true};}throw e;}}});
const {financialTextWriter,financialTextReader}=await import('./financial-text-pool.ts');
const {packHybridFinancialTexts,unpackHybridFinancialTexts}=await import('./financial-text-archive.ts');
const {initialHybridScenarioTexts,compactHybridScenarioTexts,expandHybridScenarioMetadata,hybridScenarioMetadataPrefix}=await import('./planning-hybrid-text.ts');
const {encodeFinancialArchive,decodeFinancialArchive}=await import('../../../../lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-persistence-codec.ts');
const {decodeFinancialArchiveJson}=await import('../../../../lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-archive-json.ts');
const hybrid=()=>({mode:'shadow-session',original:{inventory:{source:{hybridFinancialPreparation:{identity:{model:'hybrid',permissionScope:'synthetic-merrell-only'}}}}}});
const revision=JSON.stringify(['MERRELL','CALZADO',2026,{source:'SYNTHETIC ONLY',provenance:'Inventario condicionado, pérdida no observada. '.repeat(80)}]);
for(const text of ['', 'Pendiente', '0', '—', 'áéíóú ñ 💰 \ud800 \udc00', '\\"\n\t\r', revision,
  JSON.stringify(revision),JSON.stringify([revision,revision]),'Revisión '+JSON.stringify([revision,{scenario:revision,version:1}])]){
 test('lossless financial text '+JSON.stringify(text.slice(0,35)),()=>{
  const w=financialTextWriter(),id=w.intern(text);assert.equal(w.intern(text),id);
  const reader=financialTextReader(JSON.parse(JSON.stringify(w.pool)));assert.equal(reader(id),text);assert.equal([...reader.characters(id)].join(''),text);
 });
}
test('nested revisions and almost identical warnings share unescaped documents',()=>{
 const w=financialTextWriter();for(let i=0;i<10;i++)w.intern('Advertencia '+i+' · Revisión '+JSON.stringify([revision,{version:i}]));
 const bytes=Buffer.byteLength(JSON.stringify(w.pool)),raw=Array.from({length:10},(_,i)=>'Advertencia '+i+' · Revisión '+JSON.stringify([revision,{version:i}])).join('');
 assert(bytes<Buffer.byteLength(raw)/3);assert(w.pool.texts.some(parts=>parts.some(p=>p<0)));
});
test('invalid references, cycles and unsupported pool fields fail before expansion',()=>{
 for(const pool of [{pieces:['x'],texts:[[5]]},{pieces:['x'],texts:[[-1]]},{pieces:[],texts:[[-3],[-1]]},{pieces:[1],texts:[]},{pieces:[],texts:[],other:true}])
  assert.throws(()=>financialTextReader(pool));
});
test('unused text definitions cannot hide cycles',()=>assert.throws(()=>financialTextReader({pieces:['okay'],texts:[[0],[-3]]})));
test('depth is bounded even when a shared chain is listed from leaves to parents',()=>{
 const texts=[[0]];for(let i=1;i<302;i++)texts.push([-2*(i-1)-1]);assert.throws(()=>financialTextReader({pieces:['x'],texts}));
});
test('archive wrapper preserves aliases, all text, NULL, zero, undefined, sparse arrays and prototype-like keys',()=>{
 const source=hybrid(),shared={revision,provenance:'Real observado no equivale a proyectado. '.repeat(100),ledger:'0.000000001',pending:null,zero:0};
 const object=Object.create(null);object.__proto__={safe:true};
 Object.assign(source,{a:shared,b:shared,sparse:new Array(3),unknown:undefined,negativeZero:-0,object,literal:{text:0}});source.sparse[2]=undefined;
 const graph=encodeFinancialArchive(source),restored=decodeFinancialArchive(JSON.parse(JSON.stringify(graph)));
 assert.deepEqual(restored,source);assert.equal(restored.a,restored.b);assert.equal(Object.getPrototypeOf(restored.object),null);
 assert.equal(Object.hasOwn(restored.sparse,0),false);assert(Object.is(restored.negativeZero,-0));assert.equal({}.safe,undefined);
 assert.deepEqual(decodeFinancialArchiveJson(Buffer.from(JSON.stringify(graph))),source);
});
test('Actual and TBX never receive the Hybrid archive wrapper',()=>{
 for(const model of ['current','tbx']){const source=hybrid();source.original.inventory.source.hybridFinancialPreparation.identity.model=model;assert.equal(packHybridFinancialTexts(source),source);}
});
test('archive dispatch does not execute untrusted getters',()=>{
 let calls=0;const source={get mode(){calls++;throw Error('must not run');}};
 assert.throws(()=>encodeFinancialArchive(source));assert.equal(calls,0);
});
test('pre-existing graph-v1 payloads remain readable by both decoders',()=>{
 const legacy={version:1,root:['ref',0],nodes:[{kind:'object',entries:[['brand','MERRELL'],['pending',null],['zero',0]]}],strings:[]};
 assert.deepEqual(decodeFinancialArchive(legacy),{brand:'MERRELL',pending:null,zero:0});
 assert.deepEqual(decodeFinancialArchiveJson(Buffer.from(JSON.stringify(legacy))),decodeFinancialArchive(legacy));
});
test('envelope rejects broken references, unknown versions and unused reference objects',()=>{
 for(const mutate of [a=>a.version=2,a=>a.references[0].text=1e9,a=>a.references.push({text:0}),a=>a.extra=true]){
  const a=packHybridFinancialTexts({...hybrid(),revision});mutate(a);assert.throws(()=>unpackHybridFinancialTexts(a));
 }
});
const scenario=()=>({sourceIdentity:'a'.repeat(64),hybridTexts:initialHybridScenarioTexts('a'.repeat(64)),identity:{brand:'MERRELL',className:'CALZADO',year:2026},
 months:[{provenance:revision,value:123.456789123}],originals:{provenance:revision},operations:[{id:'synthetic-operation'}],
 inventory:{source:{hybridFinancialPreparation:{identity:{model:'hybrid'}},revision},originals:{provenance:revision},distribution:{revision,provenance:revision},general:[],scopes:[]}});
test('effective metadata is compact, original evidence and every financial value remain unchanged',()=>{
 const s=scenario(),next=compactHybridScenarioTexts(s);
 assert.deepEqual(expandHybridScenarioMetadata(next,next.originals),s.originals);assert.equal(next.inventory.source,s.inventory.source);assert.equal(next.operations,s.operations);
 assert.equal(next.inventory.distribution.revision,revision);assert.equal(next.months[0].value,s.months[0].value);
 assert(next.months[0].provenance.length<150);assert.deepEqual(expandHybridScenarioMetadata(next,next.months),s.months);
});
test('successive metadata normalization does not retain previous dictionaries or concatenate references',()=>{
 let s=scenario();for(let i=0;i<10;i++){s=compactHybridScenarioTexts(s);assert.equal(s.hybridTexts.pool.texts.length,compactHybridScenarioTexts(s).hybridTexts.pool.texts.length);
  const plain=expandHybridScenarioMetadata(s,s.months);assert.equal(plain[0].provenance,revision);}
});
test('concatenation restores the complete original tooltip and warning',()=>{
 let s=compactHybridScenarioTexts(scenario());s.months[0].warning='Nuevo supuesto. '+s.months[0].provenance;s=compactHybridScenarioTexts(s);
 assert.equal(expandHybridScenarioMetadata(s,s.months)[0].warning,'Nuevo supuesto. '+revision);
});
test('legacy scenarios without the opt-in representation are untouched',()=>{const s=scenario();delete s.hybridTexts;assert.equal(compactHybridScenarioTexts(s),s);assert.equal(expandHybridScenarioMetadata(s,s.months),s.months);});
test('a mutable outer reference never reuses stale text validation or expansion',()=>{
 const s=compactHybridScenarioTexts(scenario());expandHybridScenarioMetadata(s,s.months);
 s.hybridTexts.pool.pieces[0]='Changed metadata';const changed=expandHybridScenarioMetadata(s,s.months);
 assert.notEqual(changed[0].provenance,revision);
});
test('cross-model use and invalid text references are rejected',()=>{
 const s=scenario();s.inventory.source.hybridFinancialPreparation.identity.model='tbx';assert.throws(()=>compactHybridScenarioTexts(s));
 const t=scenario();t.months[0].provenance='[[hybrid-text-v1:'+t.sourceIdentity+':999]]';assert.throws(()=>compactHybridScenarioTexts(t));
});

test('exponential text programs are rejected from their measured size before allocating the expansion',()=>{
 const texts=[[0]];for(let i=1;i<40;i++)texts.push([-2*(i-1)-1,-2*(i-1)-1]);
 assert.throws(()=>financialTextReader({pieces:['x'],texts}));
});
test('sparse text dictionaries are invalid, including unused holes',()=>assert.throws(()=>financialTextReader({pieces:new Array(1),texts:[]})));

test('bounded text cache evicts expansions without losing warnings or imposing a cumulative navigation limit',()=>{
 const w=financialTextWriter(),values=Array.from({length:20},(_,i)=>'Advertencia '+i+' ñ 💰 '+('source-'+i).repeat(30)),ids=values.map(s=>w.intern(s));
 const r=financialTextReader(w.pool,64);for(let round=0;round<3;round++)ids.forEach((id,i)=>{assert.equal(r(id),values[i]);assert.equal(r.byteLength(id),Buffer.byteLength(values[i],'utf8'));});
 assert.throws(()=>financialTextReader(w.pool,17*1024*1024));
});
test('UTF-8 bounds preserve surrogate pairs split across fragments and repeated JSON quoting',()=>{
 const pool={pieces:['\ud83d','\udcb0'],texts:[[0,1],[-2],[-4],[-6]]},r=financialTextReader(pool,0);
 let value='💰';for(let id=0;id<4;id++){assert.equal(r(id),value);assert.equal(r.byteLength(id),Buffer.byteLength(value,'utf8'));value=JSON.stringify(value);}
});

test('bounded prefixes exactly match full tooltips without materializing their complete revisions',()=>{
 const values=[revision,JSON.stringify(JSON.stringify(revision)),('á 💰\n\t\\'+revision).repeat(100)];
 const w=financialTextWriter(),ids=values.map(text=>w.intern(text)),namespace='a'.repeat(64),s={hybridTexts:{version:1,namespace,pool:w.pool}};
 for(let i=0;i<ids.length;i++)for(const limit of [0,1,50,499,500,501,1000]){
  const text='Antes [[hybrid-text-v1:'+namespace+':'+ids[i]+']] después';
  assert.equal(hybridScenarioMetadataPrefix(s,text,limit),('Antes '+values[i]+' después').slice(0,limit));
 }
});
test('streamed JSON quoting preserves controls and split surrogate pairs at every nesting level',()=>{
 const pool={pieces:['\ud83d','\udcb0','\n\r\t\b\f\u0000"\\\ud800'],texts:[[0,1,2],[-2],[-4],[-6]]},r=financialTextReader(pool,0);
 let expected=pool.pieces.join('');for(let id=0;id<4;id++){assert.equal([...r.characters(id)].join(''),expected);expected=JSON.stringify(expected);}
});
