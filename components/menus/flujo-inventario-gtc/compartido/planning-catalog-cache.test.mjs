import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
registerHooks({resolve(s,c,next){try{return next(s,c)}catch(error){if(s.startsWith('.')&&c.parentURL){const url=new URL(s+'.ts',c.parentURL);if(existsSync(url))return{url:url.href,shortCircuit:true};}throw error;}}});
const { createPlanningDataCache, planningSources } = await import('./planning-data-cache.ts');
const catalogUrl='/api/inventory-history/options';
const reply=body=>({ok:true,status:200,json:async()=>body});
const catalog=versions=>({source:'bigquery',cacheVersion:JSON.stringify(versions),brands:[versions.toolbox],combinations:[{brand:versions.toolbox,className:'CALZADO',year:2026}]});

test('the mounted V2 catalog subscribes to both revisions without invalidating historical finance on Toolbox-only changes',()=>{
 const source=readFileSync(new URL('../flujo-inventario-gtc.tsx',import.meta.url),'utf8');
 assert.match(source,/const catalogSourceRevision = usePlanningRevision\('all'\)/);
 assert.match(source,/catalogRevision === catalogSourceRevision/);
 assert.match(source,/setCatalogRevision\(catalogSourceRevision\)/);
 assert.match(source,/\[catalog, catalogRevision, catalogSourceRevision, tbxSelected,planningFetch\]/);
 assert.match(source,/const historyRevision = usePlanningRevision\('history'\)/);
 assert.match(source,/sourceRevision=\{historyRevision\}/);
});

test('V2 catalog tracks both source revisions; financial history retains its independent source policy',()=>{
 assert.deepEqual(planningSources(catalogUrl),['history','toolbox']);
 assert.deepEqual(planningSources(catalogUrl+'?marca=CATERPILLAR'),['history','toolbox']);
 assert.deepEqual(planningSources('/api/inventory-history?anio=2026'),['history']);
 assert.deepEqual(planningSources('/api/inventory-brand-plan?anio=2026'),['history','toolbox']);
});
for(const source of ['history','toolbox'])test('changing only '+source+' invalidates and reloads catalog without changing its contract',async()=>{
 let versions={history:'h1',toolbox:'t1'},calls=[];
 const cache=createPlanningDataCache(async url=>{calls.push(url);return reply(url.startsWith('/api/flujo-inventario-version')?{versions:{...versions}}:catalog(versions));});
 const first=await cache.read(catalogUrl);assert.deepEqual(await cache.read(catalogUrl),first);assert.equal(calls.length,1);
 versions={...versions,[source]:source+'2'};await cache.poll();const next=await cache.read(catalogUrl);
 assert.equal(next.cacheVersion,JSON.stringify(versions));assert.equal(calls.filter(u=>u===catalogUrl).length,2);
 assert.deepEqual(await cache.read(catalogUrl),next);assert.equal(calls.filter(u=>u===catalogUrl).length,2);
});
test('a late catalog from the previous Toolbox revision cannot replace the current catalog',async()=>{
 let versions={history:'h1',toolbox:'t1'},release,started,calls=0;
 const pendingStarted=new Promise(r=>started=r);
 const cache=createPlanningDataCache(async url=>{
  if(url.startsWith('/api/flujo-inventario-version'))return reply({versions:{...versions}});
  calls++;const body=catalog({...versions});
  if(calls===1){started();await new Promise(r=>release=r);}return reply(body);
 });
 await cache.poll();const request=cache.read(catalogUrl);await pendingStarted;
 versions={history:'h1',toolbox:'t2'};await cache.poll();release();
 const result=await request;assert.equal(calls,2);assert.equal(result.cacheVersion,JSON.stringify(versions));assert.deepEqual(result.brands,['t2']);assert.deepEqual(await cache.read(catalogUrl),result);
});
test('concurrent catalog reads still share one existing request and preserve cached input immutability',async()=>{
 const body=catalog({history:'h1',toolbox:'t1'}),before=structuredClone(body);let calls=0;
 const cache=createPlanningDataCache(async()=>{calls++;await Promise.resolve();return reply(body);});
 const [a,b]=await Promise.all([cache.read(catalogUrl),cache.read(catalogUrl)]);assert.equal(calls,1);assert.deepEqual(a,b);a.brands.push('LOCAL');assert.deepEqual(body,before);assert.deepEqual(await cache.read(catalogUrl),before);assert.equal(calls,1);
});
