import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
const counter = Symbol.for('observed-validation-reuse-test');
globalThis[counter] = 0;
registerHooks({
  resolve(s,c,n){try{return n(s,c);}catch(e){if(s.startsWith('.')&&c.parentURL){const u=new URL(s+'.ts',c.parentURL);if(existsSync(u))return{url:u.href,shortCircuit:true};}throw e;}},
  load(url,c,n){const r=n(url,c);if(!url.endsWith('/observed-inventory-planning.ts'))return r;
    const text=Buffer.from(r.source).toString('utf8'),marker='function validateObservedPlanningContent(s:ObservedPlanningSnapshot):void {';
    assert(text.includes(marker));return {...r,source:text.replace(marker,marker+'globalThis[Symbol.for("observed-validation-reuse-test")]++;')};}
});
const {validateObservedPlanningSnapshot:check,validateImmutableObservedPlanningSnapshot:seal,observedPlanningRevision}=await import('./observed-inventory-planning.ts');
const {planningRuntimeOriginalSignature}=await import('./planning-scenario-runtime-identity.ts');
const {createObservedPlanningCache}=await import('./observed-inventory-client.ts');
const {capturedIntermediateContext}=await import('./intermediate-planning-adapter.fixtures.mjs');
const {createIntermediatePlanningAdapter}=await import('./intermediate-planning-adapter.ts');
const raw=JSON.parse(readFileSync(new URL('./observed-inventory-study.fixture.json',import.meta.url),'utf8')).h42d;
const context={brand:raw.brand,className:raw.className,year:2026},now=Date.parse(raw.fetchedAt)+1000;
const fresh=()=>structuredClone(raw),calls=()=>globalThis[counter];

test('only an explicit scenario capture seals the adapter source; ordinary mutable-source guards remain active',async()=>{
 const f=await capturedIntermediateContext();let time=f.now;
 const adapter=createIntermediatePlanningAdapter({...f.input,now:()=>time});
 const scope={...f.context,collection:f.all,gender:JSON.stringify('MUJER'),type:JSON.stringify('BOTIN')};
 adapter.read(scope);assert(!Object.isFrozen(f.s));
 const start=calls();adapter.captureImmutableOriginal();assert.equal(calls()-start,1);assert(Object.isFrozen(f.s));
 for(let i=0;i<100;i++)adapter.read(scope).indicator('sales',{kind:'month',year:2026,month:12});
 assert.equal(calls()-start,1);time=Date.parse(f.s.expiresAt)+1;assert.throws(()=>adapter.read(scope));
});

test('one complete content proof serves repeated immutable reads without changing values or provenance',()=>{
 const s=fresh(),before=JSON.stringify(s),start=calls();assert.equal(seal(s,context,now),s);
 for(let i=0;i<1000;i++)assert.equal(check(s,context,now),s);
 assert.equal(calls()-start,1);assert.equal(JSON.stringify(s),before);
 assert(Object.isFrozen(s));assert(Object.isFrozen(s.study.reconstruction.rows[0]));assert(Object.isFrozen(s.sources.commercial));
});
test('mutable input is fully checked again and same-revision corruption is rejected',()=>{
 const s=fresh(),start=calls();check(s,context,now);check(s,context,now);assert.equal(calls()-start,2);
 s.study.reconstruction.rows[0].closing='1';assert.throws(()=>check(s,context,now));assert.equal(calls()-start,3);
});
test('a frozen root with mutable descendants cannot retain a proof',()=>{
 const s=fresh();Object.freeze(s);check(s,context,now);s.study.reconstruction.rows[0].observedCost='1';assert.throws(()=>check(s,context,now));
});
test('immutable originals reject attempted deep mutation and replacement',()=>{
 const s=seal(fresh(),context,now);assert.throws(()=>{s.study.reconstruction.rows[0].closing='1';},TypeError);
 assert.throws(()=>{s.study.reconstruction.rows=[];},TypeError);assert.throws(()=>{s.sources.commercial.version='changed';},TypeError);
 assert.equal(check(s,context,now),s);
});
test('new content under an incorrectly unchanged revision receives a full check',()=>{
 const s=seal(fresh(),context,now);
 for(const change of [x=>x.study.reconstruction.rows[0].closing='1',x=>x.study.reconstruction.rows[0].observedCost='1',x=>x.study.reconstruction.rows.pop(),x=>x.study.reconstruction.controls[0].receipts='1']){
  const copy=structuredClone(s);change(copy);assert.equal(copy.revision,s.revision);assert.throws(()=>seal(copy,context,now));
 }
});
test('a financially valid new value under the same revision never returns the previously validated content',()=>{
 const original=seal(fresh(),context,now),changed=structuredClone(original),start=calls();
 changed.commercial[0].sales+=1;
 const result=seal(changed,context,now);
 assert.equal(calls()-start,1);assert.equal(result,changed);assert.notEqual(result,original);
 assert.equal(changed.revision,original.revision);assert.notEqual(changed.commercial[0].sales,original.commercial[0].sales);
});
test('expiry and future freshness timestamps are rejected even with a reusable content proof',()=>{
 const s=seal(fresh(),context,now),start=calls();assert.throws(()=>check(s,context,Date.parse(s.expiresAt)+1));assert.equal(calls(),start);
 const invalid={...s,checkedAt:new Date(now+61000).toISOString()};assert.throws(()=>seal(invalid,context,now));
});
test('renewing only validity preserves financial identity and checks the new immutable root once',()=>{
 const s=seal(fresh(),context,now),checked=now+2000,renewed={...s,checkedAt:new Date(checked).toISOString(),expiresAt:new Date(checked+300000).toISOString()};
 const catalog={source:'bigquery',table:'catalog',brand:s.brand,sourceModifiedAt:'revision',combinations:[],years:[2026]};
 const signature=x=>planningRuntimeOriginalSignature({snapshot:x,catalog});assert.equal(signature(s),signature(renewed));
 const start=calls();seal(renewed,context,checked);for(let i=0;i<20;i++)check(renewed,context,checked);assert.equal(calls()-start,1);
 assert.equal(s.checkedAt,raw.checkedAt);assert.notEqual(renewed.checkedAt,s.checkedAt);
});
test('context checks remain active after content validation',()=>{
 const s=seal(fresh(),context,now);for(const change of [{brand:'OTHER'},{className:'OTHER'},{year:2027}])assert.throws(()=>check(s,{...context,...change},now));
});
test('source revisions and relevant provenance cannot borrow the previous proof',()=>{
 const s=seal(fresh(),context,now),changed=structuredClone(s);changed.sources.financial.version='2026-11-01T00:00:00Z';changed.revision=observedPlanningRevision(changed.sources);
 assert.throws(()=>seal(changed,context,now));
 const provenance=structuredClone(s),start=calls();provenance.study.technical={...provenance.study.technical,diagnostic:'new provenance'};seal(provenance,context,now);assert.equal(calls()-start,1);assert.notDeepEqual(provenance.study.technical,s.study.technical);
});
test('Maps, Dates, accessors and mutable containers never receive reusable plain-data proofs',()=>{
 for(const extra of [new Map([['value',1]]),new Date(now)]){
  const s=fresh();s.diagnostic=extra;const start=calls();seal(s,context,now);check(s,context,now);assert.equal(calls()-start,2);assert(!Object.isFrozen(s));
 }
 const s=fresh();Object.defineProperty(s,'diagnostic',{get:()=>1,enumerable:true});const start=calls();seal(s,context,now);check(s,context,now);assert.equal(calls()-start,2);
});
test('permission namespaces keep independent readers and a TBX identity cannot use the current-model reader',async()=>{
 let reads=0;const fetcher=async()=>{reads++;return new Response(JSON.stringify(raw),{status:200});},scope={...context,collection:'__GTC_ALL__',gender:'__GTC_ALL__',type:'__GTC_ALL__'};
 const a=createObservedPlanningCache(fetcher,()=>now,{model:'current',permissionScope:'permission-a'}),b=createObservedPlanningCache(fetcher,()=>now,{model:'current',permissionScope:'permission-b'});
 const start=calls(),first=seal(await a.read(scope),context,now),second=seal(await b.read(scope),context,now);
 assert.notEqual(first,second);assert.equal(reads,2);assert.equal(check(first,context,now),first);assert(calls()-start>=2);
 const tbx=createObservedPlanningCache(fetcher,()=>now,{model:'tbx',permissionScope:'permission-a'});await assert.rejects(tbx.read(scope),/TBX/);assert.equal(reads,2);
});
