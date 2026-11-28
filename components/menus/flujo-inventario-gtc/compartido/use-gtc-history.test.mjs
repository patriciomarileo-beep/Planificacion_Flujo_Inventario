import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync } from 'node:fs';
let current;
globalThis.__historyHooks={
 useState(initial){const h=current,i=h.index++;if(!(i in h.slots))h.slots[i]=typeof initial==='function'?initial():initial;return[h.slots[i],update=>{h.slots[i]=typeof update==='function'?update(h.slots[i]):update;}];},
 useRef(initial){const h=current,i=h.index++;return h.slots[i]??={current:initial};},
 useEffect(effect,deps){const h=current,i=h.index++,previous=h.slots[i];if(!previous||deps.some((v,j)=>!Object.is(v,previous.deps[j]))){previous?.cleanup?.();h.slots[i]={deps};h.effects.push(()=>{h.slots[i].cleanup=effect();});}},
};
const reactStub='data:text/javascript,'+encodeURIComponent('export const {useState,useRef,useEffect}=globalThis.__historyHooks;');
registerHooks({resolve(s,c,n){if(s==='react'&&c.parentURL?.endsWith('/use-gtc-history.ts'))return{url:reactStub,shortCircuit:true};try{return n(s,c);}catch(e){const u=new URL(s+'.ts',c.parentURL);if(existsSync(u))return{url:u.href,shortCircuit:true};throw e;}}});
const{useGtcHistory}=await import('./use-gtc-history.ts');
const{buildGtcHistoryMonths,gtcHistoryTotals}=await import('./gtc-history-model.ts');
const filters={brand:'CATERPILLAR',className:'CALZADO',collection:'"INVIERNO-2026"',gender:'"HOMBRE"',type:'"BOTIN"',year:2026};
function body(f=filters){const rows=buildGtcHistoryMonths(f,[{year:f.year,month:1,records:1,sales:2e6,cost:1e6,units:10,invalidSales:0,invalidCost:0,invalidUnits:0}]);return{source:'bigquery',filters:f,rows,totals:gtcHistoryTotals(rows),warnings:[],monthsWithRecords:[1],monthsWithoutRecords:Array.from({length:11},(_,i)=>i+2),expiresAt:new Date(Date.now()+60000).toISOString()};}
const settle=async()=>{for(let i=0;i<12;i++)await Promise.resolve();};
function harness(t, retainedCache){
 const old={fetch:globalThis.fetch,setTimeout:globalThis.setTimeout,clearTimeout:globalThis.clearTimeout};
 const h={slots:[],effects:[],index:0,requests:[],timers:new Map(),next:0,filters,active:true};
 globalThis.setTimeout=(fn,ms)=>{const id=++h.next;h.timers.set(id,{fn,ms});return id;};globalThis.clearTimeout=id=>h.timers.delete(id);
 globalThis.fetch=(url,options)=>new Promise(resolve=>h.requests.push({url,options,finish:(data,status=200)=>resolve(Response.json(data,{status}))}));
 h.render=(f=h.filters,active=h.active)=>{h.filters=f;h.active=active;current=h;h.index=0;h.result=useGtcHistory(f,active,retainedCache);for(const effect of h.effects.splice(0))effect();return h.result;};
 h.flush=ms=>{for(const[id,timer]of[...h.timers])if(timer.ms===ms){h.timers.delete(id);timer.fn();}};
 t.after(()=>{for(const slot of h.slots)slot?.cleanup?.();Object.assign(globalThis,old);});return h;
}
test('history queries debounce filter changes, use GET and never include the planned year',async t=>{
 const h=harness(t);h.render();assert.equal(h.requests.length,0);h.flush(250);
 assert.match(h.requests[0].url,/anio=2026/);assert.doesNotMatch(h.requests[0].url,/2027|planYear/);assert.equal(h.requests[0].options.method,'GET');
 h.requests[0].finish(body());await settle();assert.equal(h.render().data.rows[0].sales,2);
 h.render();h.flush(250);assert.equal(h.requests.length,1);
});
test('late historical responses cannot replace the latest reference or leak the previous data',async t=>{
 const h=harness(t);h.render();h.flush(250);const other={...filters,collection:'"INVIERNO-2027"'};
 h.render(other);assert.equal(h.requests[0].options.signal.aborted,true);assert.equal(h.result.data,null);h.flush(250);
 h.requests[1].finish(body(other));await settle();h.requests[0].finish(body());await settle();
 assert.equal(h.render().data.filters.collection,other.collection);
});
test('billing errors remain explicit, retry refreshes only that request, and foreign responses are rejected',async t=>{
 const h=harness(t);h.render();h.flush(250);h.requests[0].finish({error:'Supera el límite autorizado'},413);await settle();
 assert.match(h.render().error,/límite/);assert.equal(h.result.data,null);
 h.result.retry();h.render();h.flush(250);assert.match(h.requests[1].url,/actualizar=1/);
 h.requests[1].finish(body({...filters,gender:'"MUJER"'}));await settle();assert.match(h.render().error,/no coincide/);
 h.render({...filters,year:2025});h.flush(250);assert.doesNotMatch(h.requests[2].url,/actualizar/);
});
test('timeouts and empty catalog selections produce no invented amounts',async t=>{
 const h=harness(t);h.render(null);h.flush(250);assert.equal(h.requests.length,0);
 h.render(filters);h.flush(250);h.flush(25000);assert.equal(h.requests[0].options.signal.aborted,true);
 assert.match(h.render().error,/tiempo/);assert.equal(h.result.data,null);
});

test('root-owned read cache survives view remounts without repeating a valid GET',async t=>{
 const cache=new Map(),h=harness(t,cache);h.render();h.flush(250);h.requests[0].finish(body());await settle();
 const read=h.render().data;
 for(const slot of h.slots)slot?.cleanup?.();h.slots=[];
 h.render();assert.equal(h.render().data.rows[0].sales,2);h.flush(250);
 assert.equal(h.requests.length,1);assert.notEqual(h.result.data,read);
});

test('cache expires with the server snapshot and authorization failures clear retained reads',async t=>{
 const cache=new Map(),h=harness(t,cache);h.render();h.flush(250);h.requests[0].finish(body());await settle();h.render();
 const stored=cache.values().next().value;stored.body.expiresAt=new Date(Date.now()-1).toISOString();
 for(const slot of h.slots)slot?.cleanup?.();h.slots=[];h.render();h.flush(250);
 assert.equal(h.requests.length,2);h.requests[1].finish({error:'Sesión vencida'},401);await settle();
 assert.match(h.render().error,/Sesión/);assert.equal(cache.size,0);
});
