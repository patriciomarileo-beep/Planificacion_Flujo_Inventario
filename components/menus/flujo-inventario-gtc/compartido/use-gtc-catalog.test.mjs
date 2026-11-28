import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

let current;
globalThis.__gtcCatalogHooks = {
  useState(initial) { const h=current,i=h.index++; if(!(i in h.slots))h.slots[i]=typeof initial==='function'?initial():initial; return [h.slots[i],update=>{h.slots[i]=typeof update==='function'?update(h.slots[i]):update;}]; },
  useRef(initial) { const i=current.index++;return current.slots[i]??={current:initial}; },
  useEffect(effect,deps) { const h=current,i=h.index++,previous=h.slots[i];if(!previous||deps.some((v,j)=>!Object.is(v,previous.deps[j]))){previous?.cleanup?.();h.slots[i]={deps};h.effects.push(()=>{h.slots[i].cleanup=effect();});} },
};
const reactStub='data:text/javascript,'+encodeURIComponent('export const {useState,useRef,useEffect}=globalThis.__gtcCatalogHooks;');
registerHooks({resolve(specifier,context,next){
  if(specifier==='react'&&context.parentURL?.endsWith('/use-gtc-catalog.ts'))return {url:reactStub,shortCircuit:true};
  if(specifier.startsWith('.')&&!/\.[a-z]+$/i.test(specifier)){try{return next(specifier+'.ts',context);}catch{}}
  return next(specifier,context);
}});
const {useGtcCatalog}=await import('./use-gtc-catalog.ts');
const settle=()=>new Promise(resolve=>setImmediate(resolve));
const body=brand=>({source:'bigquery',brand,combinations:[{brand,className:'CLASS',collection:'A',gender:'X',type:'ONE',years:[2026]}],
  years:[2026],expiresAt:new Date(Date.now()+900000).toISOString()});
function harness(t){
  const original={fetch:globalThis.fetch,window:globalThis.window,document:globalThis.document};
  const h={index:0,slots:[],effects:[],requests:[],props:{active:true,brand:'FIRST'},timers:new Map(),timer:0};
  globalThis.window={setTimeout(fn){const id=++h.timer;h.timers.set(id,fn);return id;},clearTimeout(id){h.timers.delete(id);},
    setInterval(){return ++h.timer;},clearInterval(){},addEventListener(){},removeEventListener(){}};
  globalThis.document={visibilityState:'visible'};
  globalThis.fetch=(url,options)=>new Promise(resolve=>h.requests.push({url,options,finish:(value,status=200)=>resolve(Response.json(value,{status}))}));
  h.render=(props={})=>{Object.assign(h.props,props);current=h;h.index=0;h.value=useGtcCatalog(h.props.active,h.props.brand);for(const effect of h.effects.splice(0))effect();return h.value;};
  t.after(()=>{for(const slot of h.slots)slot?.cleanup?.();Object.assign(globalThis,original);});
  return h;
}
test('catalog reads use GET without planned-year filtering and reuse a fresh browser cache',async t=>{
  const h=harness(t);assert.equal(h.render().loading,true);
  assert.match(h.requests[0].url,/marca=FIRST/);assert.doesNotMatch(h.requests[0].url,/anio|year/);
  assert.equal(h.requests[0].options.method,'GET');
  h.requests[0].finish(body('FIRST'));await settle();assert.equal(h.render().catalog.brand,'FIRST');
  h.render({active:false});h.render({active:true});h.render();assert.equal(h.requests.length,1);
});
test('old brand responses cannot override a more recent selection',async t=>{
  const h=harness(t);h.render();h.render({brand:'SECOND'});
  assert.equal(h.requests[0].options.signal.aborted,true);
  h.requests[1].finish(body('SECOND'));await settle();
  h.requests[0].finish(body('FIRST'));await settle();
  assert.equal(h.render().catalog.brand,'SECOND');assert.equal(h.value.error,null);
});
test('cost failures display an actionable error and retry without inventing catalog entries',async t=>{
  const h=harness(t);h.render();h.requests[0].finish({error:'Límite autorizado excedido'},413);await settle();
  assert.match(h.render().error,/Límite/);assert.equal(h.value.catalog,null);
  h.value.retry();h.render();h.requests[1].finish(body('FIRST'));await settle();
  assert.equal(h.render().error,null);assert.equal(h.value.catalog.combinations.length,1);
});
test('timeouts abort the request and leave an explicit error',async t=>{
  const h=harness(t);h.render();[...h.timers.values()][0]();
  assert.equal(h.requests[0].options.signal.aborted,true);
  assert.match(h.render().error,/tiempo de espera/);
});
test('invalid responses are rejected instead of showing foreign categories',async t=>{
  const h=harness(t);h.render();h.requests[0].finish(body('WRONG'));await settle();
  assert.match(h.render().error,/no corresponde/);assert.equal(h.value.catalog,null);
});
