import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {registerHooks} from 'node:module';
registerHooks({resolve(s,c,next){try{return next(s,c)}catch(error){if(s.startsWith('.')&&c.parentURL){const u=new URL(s+'.ts',c.parentURL);if(existsSync(u))return {url:u.href,shortCircuit:true};}throw error;}}});
const {capturedSources,context,identity,receipt}=await import('./planning-hybrid-inventory-sources.fixtures.mjs');
const {createHybridInventorySourceReader}=await import('../../../../app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/hybrid-sources/reader.ts');
const {hybridInventoryAvailability,validateHybridInventorySources,hybridInventorySourceKey}=await import('./planning-hybrid-inventory-sources.ts');
const {createHybridInventorySourceCache}=await import('./planning-hybrid-inventory-cache.ts');
const {createPlanningDataCache}=await import('./planning-data-cache.ts');
const {createReadOnlyFetcher}=await import('./read-only-request.ts');
async function bundle(f=capturedSources()){return createHybridInventorySourceReader(f.readLedger,f.readText).read(context,identity);}
test('available, absent, all-null, partial and certified zero remain distinct without inventing any amount',async()=>{
 const f=capturedSources();f.replaceRows('receipts',[
  receipt(1,{receipts_original_unit:'0',zero_cost_rows:1}),
  receipt(2,{receipts_original_unit:null,known_cost_rows:0,null_cost_rows:1}),
  receipt(3,{source_rows:2,known_cost_rows:1,null_cost_rows:1,known_unit_rows:2,units_original:'4'}),receipt(7),receipt(8),
 ]);
 const b=await bundle(f),rows=b.tables.receipts.rows,before=structuredClone(rows);
 const january=hybridInventoryAvailability(b,'receipts',2026,1);assert.equal(january.state,'available');assert.equal(january.money.zeros,1);
 assert.equal(hybridInventoryAvailability(b,'receipts',2026,2).state,'null');
 assert.equal(hybridInventoryAvailability(b,'receipts',2026,3).state,'partial');
 assert.equal(hybridInventoryAvailability(b,'receipts',2026,4).state,'absent');
 assert.equal(hybridInventoryAvailability(b,'receipts',2026,7).state,'possible-scale');assert.equal(hybridInventoryAvailability(b,'receipts',2026,8).state,'possible-scale');
 assert.deepEqual(rows,before);assert.equal(rows[1].receipts_original_unit,null);
});
test('stock availability preserves duplicate original rows and every negative sign without SUM or consolidation',async()=>{
 const b=await bundle(),a=hybridInventoryAvailability(b,'stock',2026,1,{gender:'MUJER',type:'BOTIN'});
 assert.equal(a.rawRows,2);assert.equal(a.sourceRows,2);assert.equal(a.money.negative,2);
 assert.equal(hybridInventoryAvailability(b,'stock',2025,12).rawRows,1);
 assert(a.issues.some(x=>x.includes('superposiciones')));assert(!('value' in a));
});
test('the source monthly scopes distinguish general, Gender, Type and missing records without distribution',async()=>{
 const f=capturedSources();f.replaceRows('receipts',[receipt(1),receipt(1,{GENERO_NAME:'HOMBRE',TIPO_NAME:'ZAPATILLA'}),receipt(2,{TIPO_NAME:null})]);
 const b=await bundle(f);
 assert.equal(hybridInventoryAvailability(b,'receipts',2026,1).sourceRows,2);
 assert.equal(hybridInventoryAvailability(b,'receipts',2026,1,{gender:'MUJER'}).sourceRows,1);
 assert.equal(hybridInventoryAvailability(b,'receipts',2026,2,{gender:'MUJER'}).state,'available');
 assert.equal(hybridInventoryAvailability(b,'receipts',2026,2,{gender:'MUJER',type:'BOTIN'}).state,'absent');
 assert.throws(()=>hybridInventoryAvailability(b,'stock',2025,11),/Período/);
 assert.throws(()=>hybridInventoryAvailability(b,'receipts',2025,12),/Período/);
 assert.throws(()=>hybridInventoryAvailability(b,'receipts',2026,1,{type:'BOTIN'}),/granularidad/);
});
test('invalid original amounts and revision discrepancies remain incompatible instead of being corrected',async()=>{
 const f=capturedSources();f.replaceRows('receipts',[receipt(1,{receipts_original_unit:'not-money'})]);
 const b=await bundle(f);assert.equal(hybridInventoryAvailability(b,'receipts',2026,1).state,'incompatible');
 assert.equal(b.tables.receipts.rows[0].receipts_original_unit,'not-money');
 b.tables.stock.recordedRevision='new';b.tables.stock.revisionState='conflict-in-record';
 assert.equal(hybridInventoryAvailability(b,'stock',2026,1).state,'incompatible');
});
test('unsafe quality counts and missing columns cannot certify complete source coverage',async()=>{
 const f=capturedSources();f.replaceRows('receipts',[receipt(1,{source_rows:2,known_cost_rows:1,null_cost_rows:0})]);
 await assert.rejects(bundle(f),/Conteos/);
 const b=await bundle();delete b.tables.stock.rows[0].CENTRO_COSTO_HOST;
 assert.throws(()=>validateHybridInventorySources(b,context,identity),/contrato/);
});
test('Hybrid data identity cannot alias Current, TBX, another context or another permission scope',async()=>{
 const b=await bundle();
 for(const model of ['current','tbx']){
  assert.throws(()=>createHybridInventorySourceCache({...identity,model}),/exclusivamente/);
  assert.throws(()=>hybridInventorySourceKey({...identity,model},context),/reservadas/);
  assert.throws(()=>validateHybridInventorySources({...b,model},context,identity),/incompatibles/);
 }
 assert.throws(()=>validateHybridInventorySources(b,context,{...identity,permissionScope:'other'}),/incompatibles/);
 assert.throws(()=>validateHybridInventorySources({...b,financialReplacement:true},context,identity),/incompatibles/);
 assert.throws(()=>validateHybridInventorySources({...b,tables:{...b.tables,commercial:{}}},context,identity),/incompatibles/);
});
test('the auxiliary cache issues one full-context GET and reuses it while navigating Gender and Type',async()=>{
 const b=await bundle();let calls=0;
 const cache=createHybridInventorySourceCache(identity,async(path,options)=>{
  calls++;const p=new URL(path,'http://localhost').searchParams;assert.equal(p.get('modelo'),'hybrid');assert.equal(p.get('marca'),'CATERPILLAR');assert(!p.has('genero'));assert(!p.has('tipo'));assert.equal(options.cache,'no-store');return Response.json(b);
 });
 const [a,second]=await Promise.all([cache.read(context),cache.read(context)]);assert.equal(calls,1);
 a.tables.stock.rows[0].STOCK_COST='999';assert.notEqual(second.tables.stock.rows[0].STOCK_COST,'999');
 assert.notEqual(cache.peek(context).tables.stock.rows[0].STOCK_COST,'999');await cache.read(context);assert.equal(calls,1);
 for(const change of [{brand:'KEDS'},{year:2025},{year:2027}])await assert.rejects(cache.read({...context,...change}),/reservadas/);
 assert.equal(calls,1);
});
test('late responses from a disposed permission identity cannot resurrect the auxiliary cache',async()=>{
 const b=await bundle();let release;const gate=new Promise(r=>release=r);
 const cache=createHybridInventorySourceCache(identity,async()=>{await gate;return Response.json(b);});
 const request=cache.read(context);cache.clear();release();await assert.rejects(request,/identidad/);assert.equal(cache.peek(context),null);
});
test('a failed auxiliary refresh preserves its prior original and does not invalidate current financial source caches',async()=>{
 const b=await bundle();let fail=false;
 const auxiliary=createHybridInventorySourceCache(identity,async()=>Response.json(fail?{error:'capture unavailable'}:b,{status:fail?424:200}));
 const current=createPlanningDataCache(async()=>Response.json({source:'bigquery',cacheVersion:'{"history":"h1"}',rows:[1]}));
 await current.read('/api/inventory-history?anio=2026');await auxiliary.read(context);const original=auxiliary.peek(context);fail=true;
 await assert.rejects(auxiliary.read(context,true),/capture unavailable/);assert.deepEqual(auxiliary.peek(context),original);
 assert.equal(current.revision('history'),'0');assert.deepEqual((await current.read('/api/inventory-history?anio=2026')).rows,[1]);
});
test('the existing read-only gate permits only GET for this extra source endpoint',async()=>{
 let calls=0;const fetcher=createReadOnlyFetcher(async()=>{calls++;return Response.json({});});
 await fetcher('/api/flujo-inventario-gtc/hybrid-sources?modelo=hybrid');assert.equal(calls,1);
 await assert.rejects(fetcher('/api/flujo-inventario-gtc/hybrid-sources',{method:'POST'}),/solo admite GET/);
 await assert.rejects(fetcher('https://external.invalid/api/flujo-inventario-gtc/hybrid-sources'),/autorizados/);assert.equal(calls,1);
});
test('the integration exposes complementary sources only to Hybrid and connects historical receipts without connecting stock or TBX editing',()=>{
 const provider=readFileSync(new URL('./planning-scenario-runtime-provider.tsx',import.meta.url),'utf8');
 assert.match(provider,/hybrid:\{\.\.\.create\(hybrid\),inventorySources:createHybridInventorySourceCache\(hybrid\)\}/);
 assert.match(provider,/hybridInventorySources=selectedModel==='hybrid'\?resources.hybrid.inventorySources:null/);
 const root=readFileSync(new URL('../flujo-inventario-gtc.tsx',import.meta.url),'utf8');
 assert.match(root,/usePlanningHybridInventory\(scenarioRuntime\?\.selectedModel==='hybrid'/);
 for(const file of ['planning-scenario-editor-engine.ts','planning-tbx-workspace.tsx']){
  const source=readFileSync(new URL('./'+file,import.meta.url),'utf8');assert(!source.includes('hybridInventorySources'),file+' must not consume supplementary inventory yet');
 }
});
