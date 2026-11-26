import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
let current;
globalThis.__receiptHooks={
 useState(initial){const h=current,i=h.index++;if(!(i in h.slots))h.slots[i]=initial;return[h.slots[i],v=>h.slots[i]=typeof v==='function'?v(h.slots[i]):v];},
 useEffect(effect,deps){const h=current,i=h.index++,prev=h.slots[i];if(!prev||deps.some((v,j)=>!Object.is(v,prev.deps[j]))){prev?.cleanup?.();h.slots[i]={deps};h.effects.push(()=>h.slots[i].cleanup=effect());}},
 revision:()=>current.revision,
 fetch:(url,force)=>{const h=current;return new Promise((resolve,reject)=>h.requests.push({url,force,reject,finish:body=>resolve({ok:true,json:async()=>body})}));},
};
const dataUrl=source=>'data:text/javascript,'+encodeURIComponent(source);
registerHooks({resolve(s,c,n){
 if(c.parentURL?.endsWith('/use-inventory-receipts.ts')||c.parentURL?.endsWith('/use-collection-purchases.ts')){
  if(s==='react')return{url:dataUrl('export const {useState,useEffect}=globalThis.__receiptHooks;'),shortCircuit:true};
  if(s==='./use-planning-cache')return{url:dataUrl('export const usePlanningRevision=globalThis.__receiptHooks.revision;'),shortCircuit:true};
  if(s==='./planning-data-cache')return{url:dataUrl('export const planningFetch=globalThis.__receiptHooks.fetch;'),shortCircuit:true};
 }
 if(s.startsWith('@/'))s=new URL('../../../../'+s.slice(2),import.meta.url).href;
 if((s.startsWith('.')||s.startsWith('file:'))&&!/\.[a-z]+$/i.test(s)){try{return n(s+'.ts',c);}catch{}}
 return n(s,c);
}});
const{useInventoryReceipts}=await import('./use-inventory-receipts.ts');
const{useCollectionPurchases}=await import('./use-collection-purchases.ts');
const settle=()=>new Promise(r=>setImmediate(r));
const body=(brand,className,value)=>({source:'bigquery',brand,className,months:[{year:2026,month:10,value,origin:'COMPRA'}]});
function harness(t,kind='receipts'){const h={slots:[],effects:[],requests:[],revision:'0|0|0',index:0,brand:'ROCKFORD',className:'ACCESORIOS',year:2026,active:true};h.render=(props={})=>{Object.assign(h,props);current=h;h.index=0;h.value=kind==='collections'?useCollectionPurchases(h.active,h.brand,h.className,h.year):useInventoryReceipts(h.active,h.brand,h.className,h.years);h.effects.splice(0).forEach(e=>e());return h.value;};t.after(()=>h.slots.forEach(s=>s?.cleanup?.()));return h;}
test('late receipts from another class never enter the selected filter and reselecting a filter reuses its response',async t=>{
 const h=harness(t);assert.equal(h.render().values['2026-10'].value,null);h.render({className:'CALZADO'});
 h.requests[1].finish(body('ROCKFORD','CALZADO',200));await settle();assert.equal(h.render().values['2026-10'].value,200);
 h.requests[0].finish(body('ROCKFORD','ACCESORIOS',100));await settle();assert.equal(h.render().values['2026-10'].value,200);
 h.render({className:'ACCESORIOS'});h.requests.at(-1).finish(body('ROCKFORD','ACCESORIOS',100));await settle();h.render();
 const count=h.requests.length;assert.equal(h.render({className:'CALZADO'}).values['2026-10'].value,200);assert.equal(h.requests.length,count);
});
test('failed reads stay pending, retry requests fresh data, and a source revision triggers revalidation',async t=>{
 const h=harness(t);h.render();h.requests[0].reject(Error('Drive no disponible'));await settle();assert.equal(h.render().error,'Drive no disponible');assert.equal(h.value.values['2026-10'].value,null);
 h.value.retry();h.render();assert.equal(h.requests[1].force,true);h.requests[1].finish(body('ROCKFORD','ACCESORIOS',0));await settle();assert.equal(h.render().values['2026-10'].value,0);
 assert.equal(h.render({revision:'0|0|1'}).values['2026-10'].value,0);assert.equal(h.value.loading,false);h.requests[2].finish(body('ROCKFORD','ACCESORIOS',300));await settle();assert.equal(h.render().values['2026-10'].value,300);
});

test('collection requests respect the selected year and ignore a late response from the previous year',async t=>{
 const h=harness(t,'collections');assert.equal(h.render().loading,true);assert.match(h.requests[0].url,/anio=2026/);h.render({year:2027});assert.match(h.requests[1].url,/anio=2027/);
 h.requests[1].finish({source:'bigquery',brand:'ROCKFORD',className:'ACCESORIOS',year:2027,collections:[{collection:'VERANO 2027',classes:[]}]});await settle();assert.equal(h.render().response.year,2027);
 h.requests[0].finish({source:'bigquery',brand:'ROCKFORD',className:'ACCESORIOS',year:2026,collections:[{collection:'VERANO 2026',classes:[]}]});await settle();assert.equal(h.render().response.collections[0].collection,'VERANO 2027');
 h.render({revision:'1'});assert.equal(h.value.response.year,2027);assert.equal(h.value.loading,false);
});

test('receipts retain the last successful values during failed background refreshes and manual retries',async t=>{
 const h=harness(t);h.render();h.requests[0].finish(body('ROCKFORD','ACCESORIOS',123.456));await settle();h.render();
 h.render({revision:'1'});assert.equal(h.value.values['2026-10'].value,123.456);assert.equal(h.value.loading,false);
 h.requests.at(-1).reject(Error('Error temporal'));await settle();h.render();assert.equal(h.value.values['2026-10'].value,123.456);assert.equal(h.value.error,'Error temporal');
 h.value.retry();h.render();assert.equal(h.value.values['2026-10'].value,123.456);assert.equal(h.value.loading,false);assert.equal(h.requests.at(-1).force,true);
 h.requests.at(-1).finish(body('ROCKFORD','ACCESORIOS',234.567));await settle();assert.equal(h.render().values['2026-10'].value,234.567);
 assert.equal(h.render({brand:'CATERPILLAR'}).values['2026-10'].value,null);
});

test('the receipt hook exposes the selected class breakdown without making a second request',async t=>{
 const h=harness(t);h.render({brand:'CATERPILLAR',className:'__TOTAL_BRAND__'});
 const received={source:'bigquery',brand:'CATERPILLAR',className:'__TOTAL_BRAND__',months:[{year:2026,month:12,value:802.38313,origin:'COMPRA'}],
  classes:[{className:'CALZADO',months:[{year:2026,month:12,value:792.913776,origin:'COMPRA'}]},{className:'ACCESORIOS',months:[{year:2026,month:12,value:9.469354,origin:'COMPRA'}]}]};
 h.requests[0].finish(received);await settle();
 assert.deepEqual(h.render().response,received);assert.equal(h.requests.length,1);
 assert.equal(h.render({brand:'OTRA'}).response,null);
});

test('switching future year ranges ignores late receipts, reuses matching reads and never shows another year',async t=>{
 const h=harness(t);h.render({years:[2027,2028]});h.render({years:[2029,2030]});
 assert.equal(new URL(h.requests[1].url,'http://local').searchParams.get('anios'),'2029,2030');
 const response=(years,value)=>({source:'bigquery',brand:h.brand,className:h.className,years,months:[{year:years[1],month:12,value,origin:'COMPRA'}]});
 h.requests[1].finish(response([2029,2030],2030.123));await settle();assert.equal(h.render().values['2030-12'].value,2030.123);
 h.requests[0].finish(response([2027,2028],999));await settle();assert.equal(h.render().values['2028-12'],undefined);
 h.render({years:[2027,2028]});h.requests.at(-1).finish(response([2027,2028],2028.123));await settle();h.render();
 const count=h.requests.length;assert.equal(h.render({years:[2030,2029]}).values['2030-12'].value,2030.123);assert.equal(h.requests.length,count);
});
