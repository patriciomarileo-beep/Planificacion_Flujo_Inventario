import test from'node:test';import assert from'node:assert/strict';import{registerHooks}from'node:module';import{existsSync,readFileSync}from'node:fs';
registerHooks({resolve(s,c,next){try{return next(s,c);}catch(error){if(s.startsWith('.')&&c.parentURL){for(const ext of['.ts','.tsx']){const u=new URL(s+ext,c.parentURL);if(existsSync(u))return{url:u.href,shortCircuit:true};}}if(s.startsWith('@/')){const u=new URL('../../../../'+s.slice(2)+'.ts',import.meta.url);if(existsSync(u))return{url:u.href,shortCircuit:true};}throw error;}}});
const {TBX_QUERIES,TBX_COLUMNS}=await import('../../../../app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/tbx/queries.ts');
const {createTbxReader,tbxParameters}=await import('../../../../app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/tbx/reader.ts');
const {createTbxGet}=await import('../../../../app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/tbx/handler.ts');
const {createPlanningRuntimeRegistry}=await import('./planning-scenario-runtime.ts');
const {createTbxPresentation,tbxCatalog}=await import('./planning-tbx-presentation.ts');
const {TBX_TABLES,TBX_MAXIMUM_BYTES,TBX_COMMERCIAL_REFERENCE_CONTRACT,parseTbxContext,validateTbxBundle,tbxLocalEnabled}=await import('./planning-tbx-model.ts');
const ctx={brand:'CATERPILLAR',className:'CALZADO',year:2026},scope={...ctx,collection:'__GTC_ALL__',gender:'"MUJER"',type:'"BOTIN"'},permission='opaque-test-scope';
const identity={model:'tbx',permissionScope:permission},current={...identity,model:'current'},now=Date.now();
const row=(month,extra={})=>({ANO:2026,MES:month,GENERO_ID:102,GENERO_NAME:'MUJER',TIPO_NAME:'BOTIN',COLECCION_NAME:'INVIERNO-2026',source_rows:1,known_sales_rows:1,known_cost_rows:1,known_unit_rows:1,...extra});
const data={
 stock:[row(1,{TIENDA_NAME:'A',STOCK_COST:'100000',STOCK_UNIT:'10'}),row(1,{TIENDA_NAME:'B',STOCK_COST:'200000',STOCK_UNIT:'20'}),row(3,{TIPO_NAME:'GUILLERMINA',STOCK_COST:'1',STOCK_UNIT:'1'})],
 receipts:[row(1,{source_rows:1,known_cost_rows:1,known_unit_rows:1,receipts_original_unit:'300000',units_original:'30'}),row(7,{source_rows:1,known_cost_rows:1,known_unit_rows:1,receipts_original_unit:'123456789.123',units_original:'10'})],
 commercial:[row(1,{CANAL_NAME:'BRICK & LIFE',source_rows:1,known_sales_rows:1,known_cost_rows:1,sales_original_unit:'1000000',cost_original_unit:'400000',units_original:'10'}),
 row(1,{CANAL_NAME:'CANAL SIN MAPEO',source_rows:1,known_sales_rows:1,known_cost_rows:0,sales_original_unit:'50',cost_original_unit:null,units_original:null}),
 row(2,{CANAL_NAME:'BRICK & LIFE',source_rows:1,known_sales_rows:1,known_cost_rows:1,sales_original_unit:'0',cost_original_unit:'0',units_original:'0'}),
 row(8,{CANAL_NAME:'BRICK & LIFE',source_rows:1,known_sales_rows:1,known_cost_rows:0,sales_original_unit:'100',cost_original_unit:null,units_original:null}),
 row(1,{GENERO_NAME:null,TIPO_NAME:null,CANAL_NAME:null,source_rows:1,known_sales_rows:1,known_cost_rows:1,sales_original_unit:'30',cost_original_unit:'15',units_original:'1'})],
};
function mockClient(options={}){const calls=[],state={revision:'r1',...options};return{calls,state,
 dataset(_dataset,_options){return{table(name){const id=Object.keys(TBX_TABLES).find(id=>TBX_TABLES[id].endsWith(name));assert(id);return{async getMetadata(){calls.push({kind:'metadata',id});if(state.metadataError)throw Error('metadata offline');return[{lastModifiedTime:state.revision,schema:{fields:TBX_COLUMNS[id].filter(c=>c!==state.missingColumn).map(name=>({name,type:'STRING'}))},type:'TABLE'}];}};}};},
 async createQueryJob(request){const id=Object.keys(TBX_TABLES).find(id=>request.query.includes(TBX_TABLES[id]));assert(id);assert.equal(request.query,TBX_QUERIES[id]);assert.equal(request.maximumBytesBilled,String(TBX_MAXIMUM_BYTES[id]));
  calls.push({kind:request.dryRun?'dry':'data',id,request});if(state.pause)await state.pause;
  if(state.queryError)throw Error('query failure');
  if(request.dryRun)return[{metadata:{statistics:{totalBytesProcessed:String(state.estimated??100)}}}];
  if(state.changeAfterData)state.revision='r2';
  return[{id:'test-'+id,async getQueryResults(){return[structuredClone(data[id])];},async getMetadata(){return[{statistics:{totalBytesProcessed:'100',query:{totalBytesBilled:'10485760',cacheHit:false}}}];}}];
 }};}
const makeReader=(client,clock=()=>now,allowed=()=>true)=>createTbxReader(client,'us-east4',{now:clock,allowDataReads:allowed});
let bundlePromise;const bundle=()=>bundlePromise??=makeReader(mockClient()).read(ctx,permission);
const request=(extra='')=>new Request('http://localhost/api/flujo-inventario-gtc/tbx?marca=CATERPILLAR&clase=CALZADO&anio=2026'+extra);

test('local selector is disabled by default and cannot activate production without the existing test restriction',()=>{
 assert.equal(tbxLocalEnabled('development',undefined,undefined),false);assert.equal(tbxLocalEnabled('development','lectura',undefined),true);
 assert.equal(tbxLocalEnabled('production','lectura',undefined),false);assert.equal(tbxLocalEnabled('production','lectura','true'),true);
});
test('only three authorized tables are referenced and raw stock SQL never aggregates snapshots',()=>{
 assert.equal(Object.keys(TBX_QUERIES).length,3);for(const[id,sql]of Object.entries(TBX_QUERIES)){
 assert.deepEqual([...sql.matchAll(/`([^`]+\.[^`]+\.[^`]+)`/g)].map(m=>m[1]),[TBX_TABLES[id]]);assert(!/SELECT\s+\*/i.test(sql));}
 assert(!/\bSUM\s*\(/i.test(TBX_QUERIES.stock));assert(!TBX_QUERIES.commercial.includes('JOIN'));
});
test('invalid, aggregate and future editable contexts are rejected by the endpoint parser',()=>{
 for(const params of['marca=x&clase=y&anio=2027','marca=__ALL__&clase=x&anio=2026','marca=x&clase=&anio=2026','marca=x&clase=y&anio=2026.5'])assert.equal(parseTbxContext(new URLSearchParams(params)),null);
 assert.deepEqual(parseTbxContext(new URLSearchParams('marca=caterpillar&clase=calzado&anio=2026')),ctx);
});
test('unauthorized requests never inspect cache, metadata or data and remain private/no-store',async()=>{
 let reads=0;const get=createTbxGet(async()=>({user:null,status:403,error:'forbidden'}),()=>permission,async()=>{reads++;},()=>true);
 const result=await get(request());assert.equal(result.status,403);assert.equal(reads,0);assert.equal(result.headers.get('cache-control'),'private, no-store');
});
test('disabled local endpoint and scope/granularity parameters cannot launch a read',async()=>{
 let reads=0;const build=enabled=>createTbxGet(async()=>({user:{},status:200,error:null}),()=>permission,async()=>{reads++;},()=>enabled);
 assert.equal((await build(false)(request())).status,404);assert.equal((await build(true)(request('&genero=MUJER'))).status,400);assert.equal(reads,0);
});
test('real-read gate blocks all BigQuery activity even when the selector is enabled',async()=>{
 const client=mockClient(),reader=makeReader(client,()=>now,()=>false);await assert.rejects(reader.read(ctx,permission),/pendiente de autorización/);assert.equal(client.calls.length,0);
});
test('all three preflights precede any data job and limits and query parameters are preserved',async()=>{
 const client=mockClient(),reader=makeReader(client);const b=await reader.read(ctx,permission);
 assert.deepEqual(client.calls.filter(c=>c.kind!=='metadata').map(c=>c.kind),['dry','dry','dry','data','data','data']);
 assert(client.calls.filter(c=>c.kind==='data').every(c=>c.request.params.marca===ctx.brand&&c.request.params.anio===2026));
 assert.equal(b.tables.stock.rows.length,data.stock.length);assert.equal(b.stats.length,3);assert.equal(b.stats[0].billedBytes,10485760);
 assert.equal(b.capabilities.edit,false);assert.equal(b.capabilities.project,false);
});
test('one over-budget preflight blocks the complete package before data jobs',async()=>{
 const client=mockClient({estimated:2_000_000_000}),reader=makeReader(client);await assert.rejects(reader.read(ctx,permission),/presupuesto/);
 assert.equal(client.calls.filter(c=>c.kind==='dry').length,1);assert.equal(client.calls.filter(c=>c.kind==='data').length,0);
});
test('a required column missing in metadata blocks all dry runs and data',async()=>{
 const client=mockClient({missingColumn:'TIPO_NAME'});await assert.rejects(makeReader(client).read(ctx,permission),/Esquema/);assert(!client.calls.some(c=>c.kind==='dry'||c.kind==='data'));
});
test('concurrent parent consumers share one complete server read',async()=>{
 const client=mockClient(),reader=makeReader(client);const results=await Promise.all(Array.from({length:5},()=>reader.read(ctx,permission)));
 assert.equal(reader.counters.dataJobs,3);assert.equal(reader.counters.dryRuns,3);assert.deepEqual(results[0],results[4]);assert.notEqual(results[0],results[4]);
});
test('return navigation uses cached server originals without additional metadata or SQL',async()=>{
 const client=mockClient(),reader=makeReader(client);const original=await reader.read(ctx,permission),count=client.calls.length;
 original.tables.receipts.rows[0].receipts_original_unit='manual';const next=await reader.read(ctx,permission);
 assert.equal(client.calls.length,count);assert.equal(next.tables.receipts.rows[0].receipts_original_unit,'300000');
});
test('same financial revisions renew validity with metadata only',async()=>{
 let clock=now;const client=mockClient(),reader=makeReader(client,()=>clock);const a=await reader.read(ctx,permission);clock+=31000;
 const b=await reader.read(ctx,permission);assert.equal(a.sourceKey,b.sourceKey);assert.notEqual(a.checkedAt,b.checkedAt);assert.equal(reader.counters.dataJobs,3);assert.equal(reader.counters.dryRuns,3);assert.equal(reader.counters.metadataReads,9);
});
test('changed source revisions refresh the full parent package and retain the previous response immutable',async()=>{
 const client=mockClient(),reader=makeReader(client);const a=await reader.read(ctx,permission);client.state.revision='r2';const b=await reader.read(ctx,permission,true);
 assert.notEqual(a.sourceKey,b.sourceKey);assert.equal(reader.counters.dataJobs,6);assert.notEqual(a.tables.stock.revision,b.tables.stock.revision);
});
test('source change during extraction publishes no bundle and can be retried',async()=>{
 const client=mockClient({changeAfterData:true}),reader=makeReader(client);await assert.rejects(reader.read(ctx,permission),/cambiaron/);
 client.state.changeAfterData=false;const b=await reader.read(ctx,permission);assert(b.sourceKey);assert.equal(reader.counters.dataJobs,6);
});
test('failed source query leaves no partial cache and retries the full package',async()=>{
 const client=mockClient({queryError:true}),reader=makeReader(client);await assert.rejects(reader.read(ctx,permission));client.state.queryError=false;
 assert((await reader.read(ctx,permission)).tables.stock);assert.equal(reader.counters.dataJobs,3);
});
test('different permission scopes do not share the server original package',async()=>{
 const client=mockClient(),reader=makeReader(client),a=await reader.read(ctx,permission),b=await reader.read(ctx,'different-permissions');
 assert.notEqual(a.sourceKey,b.sourceKey);assert.equal(reader.counters.dataJobs,6);assert.equal(b.identity.permissionScope,'different-permissions');
});
for(const field of['model','context','permission','expiry','table','capabilities','period'])test('client rejects TBX package with incompatible '+field,async()=>{
 const b=structuredClone(await bundle());if(field==='model')b.model='current';if(field==='context')b.context.brand='KEDS';if(field==='permission')b.identity.permissionScope='foreign';
 if(field==='expiry')b.expiresAt=new Date(now-1).toISOString();if(field==='table')b.tables.stock.table='foreign';if(field==='capabilities')b.capabilities.edit=true;if(field==='period')b.tables.stock.rows[0].ANO=2027;
 assert.throws(()=>validateTbxBundle(b,ctx,identity,now));
});
test('one registry isolates and coalesces read-only TBX packages independently of financial sessions',async()=>{
 const registry=createPlanningRuntimeRegistry(undefined,current);let calls=0;const load=async()=>{calls++;await Promise.resolve();return structuredClone(await bundle());};
 const [a,b]=await Promise.all([registry.readHistorical(ctx,identity,load),registry.readHistorical(ctx,identity,load)]);assert.equal(a,b);assert.equal(calls,1);assert(Object.isFrozen(a.tables.stock.rows));
 assert.equal(registry.stats().entries,0);assert.equal(registry.historicalStats().entries,1);assert.equal(await registry.readHistorical(ctx,identity,load),a);assert.equal(calls,1);
});
test('a stale read-only response after permission invalidation never enters the original registry',async()=>{
 const registry=createPlanningRuntimeRegistry(undefined,current);let release;const pause=new Promise(r=>release=r);
 const request=registry.readHistorical(ctx,identity,async()=>{await pause;return structuredClone(await bundle());});registry.invalidateHistorical(identity);release();
 await assert.rejects(request,/obsoleta/);assert.equal(registry.historicalStats().entries,0);
});
test('read-only cache never adopts another model or permission namespace',async()=>{
 const registry=createPlanningRuntimeRegistry(undefined,current);
 await assert.rejects(registry.readHistorical(ctx,{...identity,permissionScope:'other'},()=>bundle()),/permisos/);
 await assert.rejects(registry.readHistorical(ctx,current,()=>bundle()),/modelo/);
});
test('conditional money retains original audit amounts and all channels',async()=>{
 const b=await bundle(),view=createTbxPresentation(b,()=>now).read(scope),sales=view.rows.find(r=>r.id==='sales'),receipts=view.rows.find(r=>r.id==='receipts');
 assert.equal(sales.cells[0].value,1.00005);assert.equal(receipts.cells[6].value,123.456789123);assert.equal(sales.breakdown.length,2);
 assert(sales.breakdown.some(r=>r.label==='CANAL SIN MAPEO'));assert.match(sales.cells[0].valueUnitLabel,/hipótesis/);
 assert.match(receipts.cells[6].provenance,/escala/);assert.equal(receipts.cells[6].warning,undefined);assert.match(receipts.cells[6].tooltipExplanation,/escala/);
});
test('manual-zero distinction is preserved between source zero, source null and absent records',async()=>{
 const v=createTbxPresentation(await bundle(),()=>now).read(scope);
 const sales=v.rows.find(r=>r.id==='sales'),cost=v.rows.find(r=>r.id==='cost');
 assert.equal(sales.cells[1].value,0);assert.equal(sales.cells[2].value,null);assert.equal(sales.cells[2].availability,'no-records');
 assert.equal(cost.cells[7].value,null);assert.equal(cost.cells[7].emptyLabel,'Nulo');assert.equal(cost.cells[0].availability,'partial');
});
test('stock candidates preserve individual originals and do not fabricate adjustments, margins or indicators',async()=>{
 const b=await bundle(),v=createTbxPresentation(b,()=>now).read(scope);for(const id of['adjustments','margin','gmroi','financial-days','coverage-days','stock-target','gap'])
 assert(v.rows.find(r=>r.id===id).cells.every(c=>c.value===null));
 assert.equal(v.rows.find(r=>r.id==='closing').cells[0].value,0.3);assert.equal(v.rows.find(r=>r.id==='opening').cells[0].value,null);
 assert.equal(v.indicator('closing',{kind:'month',year:2026,month:1}).value,v.rows.find(r=>r.id==='closing').cells[0].value);
 assert.equal(b.tables.stock.rows[0].STOCK_COST,'100000');assert.equal(b.tables.stock.rows[1].STOCK_COST,'200000');
});
test('unattributed groups remain part of parent raw totals without cross-table joins',async()=>{
 const p=createTbxPresentation(await bundle(),()=>now),general=p.read({...scope,gender:'__GTC_ALL__',type:'__GTC_ALL__'});
 assert.equal(general.rows.find(r=>r.id==='sales').cells[0].value,1.00008);assert.equal(p.read(scope).rows.find(r=>r.id==='sales').cells[0].value,1.00005);
});
test('catalog includes stock-only Types and absence of reception stays pending',async()=>{
 const b=await bundle();assert(tbxCatalog(b).combinations.some(r=>r.type==='GUILLERMINA'));const p=createTbxPresentation(b,()=>now),g=p.read({...scope,type:'"GUILLERMINA"'});
 assert(g.rows.find(r=>r.id==='receipts').cells.every(c=>c.value===null));assert.equal(p.types('"MUJER"').length,2);
});
test('incomplete annual periods do not turn partial years into complete totals',async()=>{
 const rows=createTbxPresentation(await bundle(),()=>now).read(scope).rows;for(const id of['sales','cost','receipts']){const c=rows.find(r=>r.id===id).periodCells.year;assert.equal(c.coverage.state,'partial');assert.match(c.status,/Parcial/);assert(c.value!==null)};
});
test('conditional flows are available while references and inventory needs remain pending',async()=>{
 const v=createTbxPresentation(await bundle(),()=>now).read(scope),period={kind:'month',year:2026,month:1};
 assert.equal(v.indicator('sales',period).value,1.00005);assert.equal(v.salesComparison(period).comparisonValidated,false);assert.equal(v.inventoryNeeds(period).stockTarget.value,null);
});
test('presentation is deterministic, immutable and rejects expired and foreign contexts',async()=>{
 const b=await bundle(),before=JSON.stringify(b),p=createTbxPresentation(b,()=>now);assert.equal(p.read(scope),p.read(scope));assert.equal(JSON.stringify(b),before);
 assert.throws(()=>p.read({...scope,brand:'KEDS'}),/otro contexto/);assert.throws(()=>createTbxPresentation(b,()=>Date.parse(b.expiresAt)+1).read(scope),/vencido/);
});
test('production reader and UI never import captured evidence or invent current-model snapshots',()=>{
 for(const file of['planning-tbx-presentation.ts','planning-tbx-workspace.tsx','use-planning-tbx.ts']){
 const code=readFileSync(new URL(file,import.meta.url),'utf8');assert(!/\.fixture|readFileSync|buildObservedPlanningSnapshot|localStorage|createPlanningEditorEngine/.test(code));}
});

test('disposing the provider rejects a late historical response and clears read-only originals',async()=>{
 const registry=createPlanningRuntimeRegistry(undefined,current);let release;const wait=new Promise(r=>release=r);
 const pending=registry.readHistorical(ctx,identity,async()=>{await wait;return structuredClone(await bundle());});registry.dispose();release();
 await assert.rejects(pending,/obsoleta/);assert.equal(registry.historicalStats().entries,0);
});
test('quality counts and missing metric columns cannot silently become valid zeroes',async()=>{
 for(const kind of ['count','column']){const b=structuredClone(await bundle());if(kind==='count')b.tables.receipts.rows[0].known_cost_rows=999;else delete b.tables.receipts.rows[0].receipts_original_unit;
 assert.throws(()=>validateTbxBundle(b,ctx,identity,now));}
});


test('reference extraction requires its own explicit reader option and never expands receipts or stock',async()=>{
 const client=mockClient(),reader=createTbxReader(client,'us-east4',{now:()=>now,allowDataReads:()=>true,allowCommercialReferenceReads:()=>true});
 const b=await reader.read(ctx,permission);assert.equal(b.commercialReference.year,2025);assert.equal(b.commercialReference.revision,b.tables.commercial.revision);
 for(const c of client.calls.filter(c=>c.request))assert.equal(c.request.params.primer_anio,c.id==='commercial'?2025:c.id==='receipts'?2026:undefined);
 assert.equal(tbxParameters('commercial',ctx).primer_anio,2026);assert.equal(tbxParameters('commercial',ctx,true).primer_anio,2025);
 assert.equal(tbxParameters('receipts',ctx,true).primer_anio,2026);assert.equal(tbxParameters('stock',ctx,true).anio_anterior,2025);
});
test('selected-year and authorized reference server caches cannot certify each other even with identical table revisions',async()=>{
 let approved=false;const client=mockClient(),reader=createTbxReader(client,'us-east4',{now:()=>now,allowDataReads:()=>true,allowCommercialReferenceReads:()=>approved});
 const legacy=await reader.read(ctx,permission);assert.equal(legacy.commercialReference,undefined);approved=true;
 const pair=await reader.read(ctx,permission);assert(pair.commercialReference);assert.notEqual(pair.sourceKey,legacy.sourceKey);assert.equal(reader.counters.dataJobs,6);
 approved=false;const again=await reader.read(ctx,permission);assert.equal(again.sourceKey,legacy.sourceKey);assert.equal(reader.counters.dataJobs,6);
});
test('client historical contract namespaces isolate legacy and reference packages and preserve same-contract coalescing',async()=>{
 const registry=createPlanningRuntimeRegistry(undefined,current),b=structuredClone(await bundle());let legacyLoads=0,referenceLoads=0;
 const legacy=()=>{legacyLoads++;return Promise.resolve({...b,sourceKey:'legacy'})},pair=()=>{referenceLoads++;return Promise.resolve({...b,sourceKey:'with-reference'})};
 await registry.readHistorical(ctx,identity,legacy,false,'selected-year');
 const results=await Promise.all([registry.readHistorical(ctx,identity,pair,false,TBX_COMMERCIAL_REFERENCE_CONTRACT),registry.readHistorical(ctx,identity,pair,false,TBX_COMMERCIAL_REFERENCE_CONTRACT)]);
 assert.equal(results[0].sourceKey,'with-reference');assert.equal(results[1],results[0]);assert.equal(legacyLoads,1);assert.equal(referenceLoads,1);
 assert.equal((await registry.readHistorical(ctx,identity,legacy,false,'selected-year')).sourceKey,'legacy');assert.equal(legacyLoads,1);assert.equal(registry.stats().entries,0);
});
test('production reference extraction remains disabled by default and unavailable as an arbitrary client query parameter',()=>{
 const route=readFileSync(new URL('../../../../app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/tbx/route.ts',import.meta.url),'utf8');
 assert(route.includes('tbxReaderServices.read(context,permissionScope,refresh)'));
 const service=readFileSync(new URL('../../../../app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/tbx/service.ts',import.meta.url),'utf8');
 assert(service.includes("model==='tbx'&&process.env.V2_TBX_REFERENCE_DATA_READS_ENABLED==='true'"));
 assert(readFileSync(new URL('../../../../.env.example',import.meta.url),'utf8').includes('V2_TBX_REFERENCE_DATA_READS_ENABLED=false'));
});
