import test from 'node:test';import assert from 'node:assert/strict';import{registerHooks}from'node:module';import{existsSync}from'node:fs';
let current;
globalThis.__allocationHooks={
 useState(initial){const h=current,i=h.index++;if(!(i in h.slots))h.slots[i]=typeof initial==='function'?initial():initial;return[h.slots[i],u=>{h.slots[i]=typeof u==='function'?u(h.slots[i]):u}]},
 useRef(initial){const h=current,i=h.index++;return h.slots[i]??={current:initial}},
 useEffect(effect,deps){const h=current,i=h.index++,old=h.slots[i];if(!old||deps.some((v,j)=>!Object.is(v,old.deps[j]))){old?.cleanup?.();h.slots[i]={deps};h.effects.push(()=>{h.slots[i].cleanup=effect()})}},
};
const react='data:text/javascript,'+encodeURIComponent('export const {useState,useRef,useEffect}=globalThis.__allocationHooks');
registerHooks({resolve(s,c,n){if(s==='react'&&c.parentURL?.endsWith('/use-allocation-reference.ts'))return{url:react,shortCircuit:true};try{return n(s,c)}catch(e){const u=new URL(s+'.ts',c.parentURL);if(existsSync(u))return{url:u.href,shortCircuit:true};throw e}}});
const{useAllocationReference,useCommercialComposition}=await import('./use-allocation-reference.ts');
const filters={brand:'CATERPILLAR',className:'CALZADO',collection:'"INVIERNO-2026"',gender:'"HOMBRE"',type:'"BOTIN"',year:2026};
const response=(f=filters)=>({source:'bigquery',kind:'participaciones',filters:f,points:[],table:'test.source',sourceModifiedAt:'2026-11-11T18:09:58.575Z',expiresAt:new Date(Date.now()+300000).toISOString()});
const settle=async()=>{for(let i=0;i<12;i++)await Promise.resolve()};
function harness(t){
 const old={fetch:globalThis.fetch,setTimeout:globalThis.setTimeout,clearTimeout:globalThis.clearTimeout};
 const h={slots:[],effects:[],requests:[],timers:new Map(),next:0,filters,cache:new Map()};
 globalThis.setTimeout=(fn,ms)=>{const id=++h.next;h.timers.set(id,{fn,ms});return id};globalThis.clearTimeout=id=>h.timers.delete(id);
 globalThis.fetch=(url,options)=>new Promise(resolve=>h.requests.push({url,options,finish:(body,status=200)=>resolve(Response.json(body,{status}))}));
 h.render=(f=h.filters)=>{h.filters=f;current=h;h.index=0;h.result=h.composition?useCommercialComposition(f,h.cache,h.revision??'0'):useAllocationReference(f,h.cache);for(const e of h.effects.splice(0))e();return h.result};
 h.flush=ms=>{for(const[id,timer]of[...h.timers])if(timer.ms===ms){h.timers.delete(id);timer.fn()}};
 t.after(()=>{for(const s of h.slots)s?.cleanup?.();Object.assign(globalThis,old)});return h;
}

test('business proposals use the same GET with explicit detail and debounce rapid reference changes',async t=>{
 const h=harness(t);h.render();assert.equal(h.requests.length,0);h.flush(250);
 assert.match(h.requests[0].url,/detalle=participaciones/);assert.match(h.requests[0].url,/anio=2026/);assert.equal(h.requests[0].options.method,'GET');
 h.requests[0].finish(response());await settle();assert.ok(h.render().data);h.render();h.flush(250);assert.equal(h.requests.length,1);
});

test('stale proposals cannot replace another scope, even if an aborted request completes late',async t=>{
 const h=harness(t),other={...filters,gender:'"MUJER"'};h.render();h.flush(250);h.render(other);assert.equal(h.requests[0].options.signal.aborted,true);assert.equal(h.result.data,null);h.flush(250);
 h.requests[1].finish(response(other));await settle();h.requests[0].finish(response());await settle();assert.equal(h.render().data.filters.gender,other.gender);
});

test('navigation reuses retained allocation reads; financial edits do not appear in request dependencies',async t=>{
 const h=harness(t);h.render();h.flush(250);h.requests[0].finish(response());await settle();h.render();
 for(const s of h.slots)s?.cleanup?.();h.slots=[];h.render();assert.ok(h.render().data);h.flush(250);assert.equal(h.requests.length,1);
});

test('billing errors, authorization failures, retries and timeouts preserve local scenario independence',async t=>{
 const h=harness(t);h.render(null);h.flush(250);assert.equal(h.requests.length,0);h.render(filters);h.flush(250);
 h.requests[0].finish({error:'Supera 250 MB'},413);await settle();assert.match(h.render().error,/250/);assert.equal(h.result.data,null);
 h.result.retry();h.render();h.flush(250);assert.match(h.requests[1].url,/actualizar=1/);h.requests[1].finish(response({...filters,year:2025}));await settle();assert.match(h.render().error,/incompatibles/);
 h.render({...filters,year:2025});h.flush(250);assert.doesNotMatch(h.requests[2].url,/actualizar/);h.flush(25000);assert.match(h.render().error,/tiempo/);
});

test('joint commercial composition is scope-wide GET, versioned cache, explicit failure and stale-response safe',async t=>{
 const h=harness(t);h.composition=true;const f={...filters,collection:'__GTC_ALL__',gender:'__GTC_ALL__',type:'__GTC_ALL__'};
 const body=filters=>({...response(filters),kind:'commercial-composition',table:'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_TBX_VENTA_TRX_INV_ERP_CL',rows:[]});
 h.render(f);h.flush(250);assert.match(h.requests[0].url,/detalle=composicion-comercial/);assert.equal(h.requests[0].options.method,'GET');
 h.requests[0].finish(body(f));await settle();assert.ok(h.render().data);h.render({...f});h.flush(250);assert.equal(h.requests.length,1);
 h.revision='new';h.render(f);h.flush(250);assert.equal(h.requests.length,2);
 const other={...f,brand:'OTHER'};h.render(other);h.flush(250);h.requests[1].finish(body(f));h.requests[2].finish(body(other));await settle();assert.equal(h.render().data.filters.brand,'OTHER');
 h.result.retry();h.render();h.flush(250);h.requests[3].finish({error:'100 MB limit'},413);await settle();assert.match(h.render().error,/100 MB/);assert.equal(h.render().data,null);
});
