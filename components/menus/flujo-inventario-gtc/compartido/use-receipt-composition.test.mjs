import test from 'node:test';import assert from 'node:assert/strict';import{registerHooks}from'node:module';import{existsSync}from'node:fs';
let current;
globalThis.__receiptHooks={
 useState(initial){const h=current,i=h.index++;if(!(i in h.slots))h.slots[i]=typeof initial==='function'?initial():initial;return[h.slots[i],u=>{h.slots[i]=typeof u==='function'?u(h.slots[i]):u}]},
 useRef(initial){const h=current,i=h.index++;return h.slots[i]??={current:initial}},
 useEffect(effect,deps){const h=current,i=h.index++,old=h.slots[i];if(!old||deps.some((v,j)=>!Object.is(v,old.deps[j]))){old?.cleanup?.();h.slots[i]={deps};h.effects.push(()=>{h.slots[i].cleanup=effect()})}},
};
const react='data:text/javascript,'+encodeURIComponent('export const {useState,useRef,useEffect}=globalThis.__receiptHooks');
registerHooks({resolve(s,c,n){if(s==='react'&&c.parentURL?.endsWith('/use-collection-receipts.ts'))return{url:react,shortCircuit:true};try{return n(s,c)}catch(e){const u=new URL(s+'.ts',c.parentURL);if(existsSync(u))return{url:u.href,shortCircuit:true};throw e}}});
const{useReceiptComposition}=await import('./use-collection-receipts.ts');
const {buildReceiptMonths,RECEIPTS_TABLE}=await import('./collection-receipts.ts');
const filters={brand:'BRAND',className:'SHOES',periods:[{year:2025,month:4},{year:2026,month:1}]};
const response=(f=filters,version='v1')=>({source:'bigquery',kind:'receipt-composition',table:RECEIPTS_TABLE,filters:f,rows:[],warnings:[],
 historyVersion:version,sourceModifiedAt:'2026-11-03T15:03:24.372Z',expiresAt:new Date(Date.now()+300000).toISOString()});
const settle=async()=>{for(let i=0;i<12;i++)await Promise.resolve()};
function harness(t){
 const old={fetch:globalThis.fetch,setTimeout:globalThis.setTimeout,clearTimeout:globalThis.clearTimeout};
 const h={slots:[],effects:[],requests:[],timers:new Map(),next:0,filters,cache:new Map()};
 globalThis.setTimeout=(fn,ms)=>{const id=++h.next;h.timers.set(id,{fn,ms});return id};globalThis.clearTimeout=id=>h.timers.delete(id);
 globalThis.fetch=(url,options)=>new Promise(resolve=>h.requests.push({url,options,finish:(body,status=200)=>resolve(Response.json(body,{status}))}));
 h.render=(f=h.filters,version=h.version??'v1')=>{h.version=version;h.filters=f;current=h;h.index=0;h.result=useReceiptComposition(f,h.cache,'0',version);for(const e of h.effects.splice(0))e();return h.result};
 h.flush=ms=>{for(const[id,timer]of[...h.timers])if(timer.ms===ms){h.timers.delete(id);timer.fn()}};
 t.after(()=>{for(const s of h.slots)s?.cleanup?.();Object.assign(globalThis,old)});return h;
}


test('composition reads are GET-only and shared across selected collections with identical V1 references',async t=>{
 const h=harness(t);h.render(null);h.flush(250);assert.equal(h.requests.length,0);
 h.render(filters);h.flush(250);assert.match(h.requests[0].url,/modo=composicion/);assert.ok(!h.requests[0].url.includes('coleccion='));
 assert.equal(h.requests[0].options.method,'GET');h.requests[0].finish(response());await settle();assert.ok(h.render().data);
 for(let i=0;i<4;i++)h.render({...filters});h.flush(250);assert.equal(h.requests.length,1);
});
test('late composition cannot replace another brand or a changed reference period',async t=>{
 const h=harness(t),other={...filters,periods:[{year:2024,month:4}]};
 h.render();h.flush(250);h.render(other);h.flush(250);
 h.requests[1].finish(response(other));await settle();h.requests[0].finish(response());await settle();
 assert.deepEqual(h.render().data.filters.periods,other.periods);assert.equal(h.requests[0].options.signal.aborted,true);
});
test('a history version change rejects stale composition and refresh stays bounded to the same GET',async t=>{
 const h=harness(t);h.render();h.flush(250);h.requests[0].finish(response());await settle();assert.ok(h.render().data);
 h.render(filters,'v2');h.flush(250);h.requests[1].finish(response());await settle();assert.match(h.render().error,/incompatibles/);
 h.result.retry();h.render();h.flush(250);assert.match(h.requests[2].url,/actualizar=1/);
 h.requests[2].finish(response(filters,'v2'));await settle();assert.ok(h.render().data);
});
test('authorization failure clears retained composition and preserves a visible read error',async t=>{
 const h=harness(t);h.cache.set('old',response());h.render();h.flush(250);h.requests[0].finish({error:'Sin autorización'},403);
 await settle();assert.equal(h.cache.size,0);assert.match(h.render().error,/autorización/);
});
