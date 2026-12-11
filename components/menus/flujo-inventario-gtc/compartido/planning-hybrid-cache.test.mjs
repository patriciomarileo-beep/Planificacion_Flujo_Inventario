import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync,readdirSync} from 'node:fs';
import {registerHooks} from 'node:module';
registerHooks({resolve(s,c,next){try{return next(s,c)}catch(error){if(s.startsWith('.')&&c.parentURL){const url=new URL(s+'.ts',c.parentURL);if(existsSync(url))return {url:url.href,shortCircuit:true};}throw error;}}});
const {createPlanningDataCache,createPlanningOriginalResponses}=await import('./planning-data-cache.ts');
const {planningModelKey}=await import('./planning-data-model.ts');
const identity=model=>({model,permissionScope:'cache-test-permissions'});
const url='/api/inventory-history?anio=2026&clase=CALZADO&marca=CATERPILLAR';
const versions=n=>({history:'h'+n,toolbox:'t1'});
const original=(n=1,value=100)=>({source:'bigquery',cacheVersion:JSON.stringify(versions(n)),rows:[{receipts:value}]});
function setup(){
 const state={raw:original(),current:versions(1),hybrid:versions(1),fail:null,rawStatus:200,reads:0,checks:{current:0,hybrid:0}};
 const originals=createPlanningOriginalResponses(async()=>{state.reads++;return Response.json(structuredClone(state.raw),{status:state.rawStatus});},identity('current').permissionScope);
 const caches=Object.fromEntries(['current','hybrid'].map(model=>[model,createPlanningDataCache(async path=>{
  assert.equal(path,'/api/flujo-inventario-version');state.checks[model]++;
  return state.fail===model?Response.json({error:'metadata unavailable'},{status:503}):Response.json({versions:state[model]});
 },identity(model),originals)]));
 return {...caches,state,originals};
}
test('actual and hybrid keep independent effective data while reusing only compatible immutable originals',async()=>{
 const {current,hybrid,state}=setup();await current.poll();const a=await current.read(url),b=await hybrid.read(url);
 assert.notEqual(current,hybrid);assert.equal(state.reads,1);assert.equal(state.checks.hybrid,1);
 assert.notEqual(planningModelKey(current.identity,url),planningModelKey(hybrid.identity,url));
 a.rows[0].receipts=200;b.rows[0].receipts=300;
 assert.equal((await current.read(url)).rows[0].receipts,100);assert.equal((await hybrid.read(url)).rows[0].receipts,100);
});
test('identical original requests coalesce across models without sharing mutable effective entries',async()=>{
 let release,reads=0;const gate=new Promise(resolve=>release=resolve);
 const shared=createPlanningOriginalResponses(async()=>{reads++;await gate;return Response.json(original());},identity('current').permissionScope);
 const meta=async()=>Response.json({versions:versions(1)});
 const a=createPlanningDataCache(meta,identity('current'),shared),b=createPlanningDataCache(meta,identity('hybrid'),shared);
 await Promise.all([a.poll(),b.poll()]);const first=a.read(url),second=b.read(url);release();
 const [x,y]=await Promise.all([first,second]);assert.equal(reads,1);assert.notEqual(x,y);x.rows.length=0;assert.equal(y.rows.length,1);
});
test('hybrid-only source revision invalidates neither actual data nor actual subscribers',async()=>{
 const {current,hybrid,state}=setup();await current.poll();await current.read(url);await hybrid.read(url);
 let notices=0;const stop=current.subscribe(()=>notices++);
 state.raw=original(2,500);state.hybrid=versions(2);await hybrid.poll();
 assert.equal(current.revision('history'),'0');assert.equal(hybrid.revision('history'),'1');
 assert.equal(current.isCurrent(original().cacheVersion,'history'),true);assert.equal(hybrid.isCurrent(original().cacheVersion,'history'),false);
 assert.equal((await hybrid.read(url)).rows[0].receipts,500);assert.equal((await current.read(url)).rows[0].receipts,100);
 assert.equal(notices,0);stop();
});
test('actual-only revalidation leaves a hybrid snapshot and its revisions intact',async()=>{
 const {current,hybrid,state}=setup();await current.poll();await current.read(url);await hybrid.read(url);
 state.raw=original(2,250);state.current=versions(2);await current.poll();
 assert.equal((await current.read(url)).rows[0].receipts,250);assert.equal((await hybrid.read(url)).rows[0].receipts,100);
 assert.equal(hybrid.revision('all'),'0|0');
});
test('forced hybrid refresh cannot replace actual effective data even under an incorrectly unchanged source revision',async()=>{
 const {current,hybrid,state}=setup();await current.poll();await current.read(url);await hybrid.read(url);
 state.raw=original(1,999);await hybrid.read(url,true);
 assert.equal((await hybrid.read(url)).rows[0].receipts,999);assert.equal((await current.read(url)).rows[0].receipts,100);
 assert.equal(current.revision('all'),'0|0');
});
test('a late hybrid original is rejected after its own revalidation without touching actual',async()=>{
 let release,started;const gate=new Promise(r=>release=r),start=new Promise(r=>started=r);
 let raw=original(),revision=versions(1),delay=false,reads=0;
 const shared=createPlanningOriginalResponses(async()=>{reads++;const body=structuredClone(raw);if(delay){delay=false;started();await gate;}return Response.json(body);},identity('current').permissionScope);
 const metadata=async()=>Response.json({versions:revision});
 const current=createPlanningDataCache(metadata,identity('current'),shared),hybrid=createPlanningDataCache(metadata,identity('hybrid'),shared);
 await current.poll();await current.read(url);await hybrid.read(url);
 delay=true;const pending=hybrid.read(url,true);await start;revision=versions(2);raw=original(2,222);await hybrid.poll();release();
 assert.equal((await pending).rows[0].receipts,222);assert.equal((await current.read(url)).rows[0].receipts,100);assert.equal(reads,3);
});
test('hybrid metadata errors and recovery do not alter actual error state or revisions',async()=>{
 const {current,hybrid,state}=setup();await current.poll();await current.read(url);await hybrid.read(url);
 state.fail='hybrid';await hybrid.poll();assert.equal(hybrid.versionError(),'metadata unavailable');assert.equal(current.versionError(),null);
 assert.equal((await current.read(url)).rows[0].receipts,100);state.fail=null;await hybrid.poll();
 assert.equal(hybrid.versionError(),null);assert.equal(current.revision('all'),'0|0');
});
test('a new hybrid cache cannot borrow originals when its own metadata validation fails',async()=>{
 const {current,hybrid,state}=setup();await current.poll();await current.read(url);state.fail='hybrid';
 await assert.rejects(hybrid.read(url),/metadata unavailable/);assert.equal(state.reads,1);assert.equal(current.versionError(),null);
});
test('a rejected hybrid authorization clears only its own effective data',async()=>{
 const {current,hybrid,state}=setup();await current.poll();await current.read(url);await hybrid.read(url);
 state.rawStatus=403;state.raw={error:'permission denied'};
 await assert.rejects(hybrid.read(url,true),/permission denied/);
 assert.equal(current.revision('all'),'0|0');assert.equal((await current.read(url)).rows[0].receipts,100);
 assert.equal(hybrid.revision('all'),'1|1');
});
test('original sharing rejects foreign permissions and all TBX identities before making a request',async()=>{
 const {originals,state}=setup();
 await assert.rejects(originals.read(url,{...identity('hybrid'),permissionScope:'other'},versions(1)),/permisos/);
 await assert.rejects(originals.read(url,identity('tbx'),versions(1)),/TBX/);
 await assert.rejects(originals.read('/api/flujo-inventario-gtc/tbx',identity('hybrid'),versions(1)),/contrato/);
 assert.equal(state.reads,0);
});
test('unknown or partial financial revisions cannot authorize reuse of an original body',async()=>{
 let reads=0;const shared=createPlanningOriginalResponses(async()=>{reads++;return Response.json({source:'bigquery',cacheVersion:'{}',rows:[reads]});},identity('current').permissionScope);
 await shared.read(url,identity('current'),{});await shared.read(url,identity('hybrid'),{});assert.equal(reads,2);
});
test('a saved original with an expired lease cannot be reused under unchanged financial revisions',async()=>{
 let reads=0;const shared=createPlanningOriginalResponses(async()=>{reads++;return Response.json({...original(),expiresAt:new Date(0).toISOString()});},identity('current').permissionScope);
 await shared.read(url,identity('current'),versions(1));await shared.read(url,identity('hybrid'),versions(1));assert.equal(reads,2);
});
test('raw originals are partitioned by URL, source revisions and opaque permission lifetime',async()=>{
 const {current,hybrid,state}=setup();await current.poll();await current.read(url);await hybrid.read(url.replace('2026','2025'));assert.equal(state.reads,2);
 let reads=0;const other=createPlanningOriginalResponses(async()=>{reads++;return Response.json(original());},'other');
 await other.read(url,{model:'current',permissionScope:'other'},versions(1));assert.equal(reads,1);
});
test('the real client consumers use the selected cache, including preloads, with no singleton reader bypass',()=>{
 const base=new URL('../',import.meta.url),files=[];
 const walk=dir=>{for(const item of readdirSync(dir,{withFileTypes:true})){const p=new URL(item.name+(item.isDirectory()?'/':''),dir);if(item.isDirectory())walk(p);else if(/\.tsx?$/.test(item.name))files.push(p);}};
 walk(base);
 const permitted=new Set(['planning-data-cache.ts','planning-data-cache-context.ts','planning-preload.ts']);
 for(const file of files){if(permitted.has(file.pathname.split('/').at(-1)))continue;
  const source=readFileSync(file,'utf8');assert(!/import\s*\{[^}]*\b(?:planningFetch|planningDataCache)\b[^}]*\}\s*from\s*['"][^'"]*planning-data-cache['"]/.test(source),'Global cache bypass: '+file.pathname);
 }
 const root=readFileSync(new URL('../flujo-inventario-gtc.tsx',import.meta.url),'utf8');
 assert.match(root,/preloadInventoryEntry\(planningDataCache.read/);assert.match(root,/projectionHistoricalYears,planningDataCache.read/);
 const provider=readFileSync(new URL('./planning-scenario-runtime-provider.tsx',import.meta.url),'utf8');
 assert.match(provider,/dataCache:createPlanningDataCache\(undefined,identity,originals\)/);
 assert.match(provider,/<PlanningDataCacheContext.Provider value=\{dataCache\}>/);
});
test('the actual React cache context binds data and revision identity to the selected model',async()=>{
 const {createElement}=await import('react'),{renderToString}=await import('react-dom/server');
 const {PlanningDataCacheContext,usePlanningDataCache}=await import('./planning-data-cache-context.ts');
 const {usePlanningRevision}=await import('./use-planning-cache.ts');
 const {current,hybrid}=setup();
 function Probe(){const cache=usePlanningDataCache();return createElement('output',null,JSON.stringify({model:cache.identity.model,revision:usePlanningRevision('all')}));}
 const render=cache=>renderToString(createElement(PlanningDataCacheContext.Provider,{value:cache},createElement(Probe)));
 assert.match(render(current),/current/);assert(!render(current).includes('hybrid'));assert.match(render(hybrid),/hybrid/);
 assert.notEqual(render(current),render(hybrid));
});
