import test from 'node:test';import assert from 'node:assert/strict';import{registerHooks}from'node:module';import{existsSync}from'node:fs';
let current;
globalThis.__receiptHooks={
 useState(initial){const h=current,i=h.index++;if(!(i in h.slots))h.slots[i]=typeof initial==='function'?initial():initial;return[h.slots[i],u=>{h.slots[i]=typeof u==='function'?u(h.slots[i]):u}]},
 useRef(initial){const h=current,i=h.index++;return h.slots[i]??={current:initial}},
 useEffect(effect,deps){const h=current,i=h.index++,old=h.slots[i];if(!old||deps.some((v,j)=>!Object.is(v,old.deps[j]))){old?.cleanup?.();h.slots[i]={deps};h.effects.push(()=>{h.slots[i].cleanup=effect()})}},
};
const react='data:text/javascript,'+encodeURIComponent('export const {useState,useRef,useEffect}=globalThis.__receiptHooks');
registerHooks({resolve(s,c,n){if(s==='react'&&c.parentURL?.endsWith('/use-collection-receipts.ts'))return{url:react,shortCircuit:true};try{return n(s,c)}catch(e){const u=new URL(s+'.ts',c.parentURL);if(existsSync(u))return{url:u.href,shortCircuit:true};throw e}}});
const{useCollectionReceipts}=await import('./use-collection-receipts.ts');
const {buildReceiptMonths,RECEIPTS_TABLE}=await import('./collection-receipts.ts');
const filters={brand:'BRAND',className:'SHOES',collection:'"INVIERNO-2026"',firstYear:2025,lastYear:2027};
const response=(f=filters)=>({source:'bigquery',table:RECEIPTS_TABLE,filters:f,rows:buildReceiptMonths(f,[]),warnings:[],sourceModifiedAt:'2026-11-11T18:09:58.575Z',expiresAt:new Date(Date.now()+300000).toISOString()});
const settle=async()=>{for(let i=0;i<12;i++)await Promise.resolve()};
function harness(t){
 const old={fetch:globalThis.fetch,setTimeout:globalThis.setTimeout,clearTimeout:globalThis.clearTimeout};
 const h={slots:[],effects:[],requests:[],timers:new Map(),next:0,filters,cache:new Map()};
 globalThis.setTimeout=(fn,ms)=>{const id=++h.next;h.timers.set(id,{fn,ms});return id};globalThis.clearTimeout=id=>h.timers.delete(id);
 globalThis.fetch=(url,options)=>new Promise(resolve=>h.requests.push({url,options,finish:(body,status=200)=>resolve(Response.json(body,{status}))}));
 h.render=(f=h.filters)=>{h.filters=f;current=h;h.index=0;h.result=useCollectionReceipts(f,h.cache);for(const e of h.effects.splice(0))e();return h.result};
 h.flush=ms=>{for(const[id,timer]of[...h.timers])if(timer.ms===ms){h.timers.delete(id);timer.fn()}};
 t.after(()=>{for(const s of h.slots)s?.cleanup?.();Object.assign(globalThis,old)});return h;
}


test('receipts query only on a collection selection and reuse retained cache across edits/navigation',async t=>{
 const h=harness(t);h.render(null);h.flush(250);assert.equal(h.requests.length,0);
 h.render(filters);h.flush(250);assert.match(h.requests[0].url,/gtc\/receipts/);assert.match(h.requests[0].url,/desde=2025/);
 assert.equal(h.requests[0].options.method,'GET');h.requests[0].finish(response());await settle();assert.ok(h.render().data);
 for(let i=0;i<3;i++)h.render();h.flush(250);assert.equal(h.requests.length,1);
 for(const s of h.slots)s?.cleanup?.();h.slots=[];h.render();assert.ok(h.render().data);h.flush(250);assert.equal(h.requests.length,1);
});
test('a late financial response cannot overwrite a changed collection or its assumptions',async t=>{
 const h=harness(t),other={...filters,collection:'"INVIERNO-2025"'};h.render();h.flush(250);h.render(other);
 assert.equal(h.requests[0].options.signal.aborted,true);assert.equal(h.result.data,null);h.flush(250);
 h.requests[1].finish(response(other));await settle();h.requests[0].finish(response());await settle();assert.equal(h.render().data.filters.collection,other.collection);
});
test('errors, invalid identities, retry and timeouts are visible without synthetic receipts',async t=>{
 const h=harness(t);h.render();h.flush(250);h.requests[0].finish({error:'Supera 100 MB'},413);await settle();assert.match(h.render().error,/100/);
 h.result.retry();h.render();h.flush(250);h.requests[1].finish(response({...filters,collection:'"OTHER"'}));await settle();assert.match(h.render().error,/incompatibles/);
 h.result.retry();h.render();h.flush(250);h.flush(25000);assert.match(h.render().error,/tiempo/);assert.equal(h.result.data,null);
});
test('authorization failures discard cached reads and aggregate mode never queries this source',async t=>{
 const h=harness(t);h.cache.set('old',response());h.render();h.flush(250);h.requests[0].finish({error:'Inicia sesión'},401);await settle();assert.equal(h.cache.size,0);
 assert.match(h.render().error,/Inicia/);h.render(null);h.flush(250);assert.equal(h.requests.length,1);
});
