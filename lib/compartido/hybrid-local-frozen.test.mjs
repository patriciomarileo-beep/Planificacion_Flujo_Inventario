import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { localFixture, user, sha } from './hybrid-local-cache.fixtures.mjs';
const { createHybridLocalCache } = await import('./hybrid-local-cache.ts');
const { hybridFrozenMode, HYBRID_FROZEN_LABEL, hybridLocalScope } = await import('./hybrid-local-mode.ts');
const { accessScope } = await import('./company-policy.ts');
const { createHybridPlanEndpoints } = await import('../menus/flujo-inventario-gtc/compartido/hybrid-plan-endpoints.ts');
const params = () => new URLSearchParams({ marca: 'MERRELL', clase: 'CALZADO', anio: '2026' });
const resource = s => '/api/flujo-inventario-gtc/' + s;
async function fixture() {
 const f = await localFixture();
 const bytes = JSON.stringify({context:f.manifest.context,tables:[...f.tables].map(([table,m])=>({...m,table,fields:m.schema.fields}))});
 const name = '.cache/frozen-metadata.json';await writeFile(path.join(f.dir,name),bytes);
 f.manifest.frozenMetadata={path:name,sha256:sha(bytes)};await f.repin();return f;
}
const make = (f,frozen=true) => createHybridLocalCache({root:f.dir,manifestPath:f.manifestPath,manifestHash:f.manifestHash,frozen,metadata:f.metadata,now:()=>f.clock.value});
test('frozen mode is explicit, development only and correctly labelled',()=>{
 assert.equal(hybridFrozenMode('development','true','true'),true);
 for(const mode of ['production','test'])assert.equal(hybridFrozenMode(mode,'true','true'),false);
 assert.equal(hybridFrozenMode('development','false','true'),false);
 assert.equal(hybridFrozenMode('development','true','false'),false);
 assert.equal(HYBRID_FROZEN_LABEL,'Prueba local \u2014 captura MERRELL del 15/12/2026, no vigente');
});
test('frozen readers need neither current source revisions nor a BigQuery client',async()=>{
 const f=await fixture();try{
  const c=createHybridLocalCache({root:f.dir,manifestPath:f.manifestPath,manifestHash:f.manifestHash,frozen:true,now:()=>f.clock.value});
  for(const m of f.tables.values())m.etag='changed after acquisition';
  await c.verify(user);await c.read(resource('sales'),params(),user);
  await c.read(resource('history'),new URLSearchParams({...Object.fromEntries(params()),detalle:'inventario-observado-2026',coleccion:'__GTC_ALL__',genero:'__GTC_ALL__',tipo:'__GTC_ALL__'}),user);
  await c.read(resource('hybrid-sources'),params(),user);f.clock.value+=360000;
  await c.read(resource('hybrid-sources'),params(),user);
  assert.equal(c.counters.metadataReads,0);assert.equal(f.counts.metadata,0);assert.equal(f.counts.sql,0);
 }finally{await f.close();}
});
test('normal freshness still rejects current revisions and frozen permission identities cannot alias it',async()=>{
 const f=await fixture();try{
  const frozen=make(f),normal=make(f,false);
  const a=await frozen.read(resource('hybrid-sources'),params(),user),b=await normal.read(resource('hybrid-sources'),params(),user);
  assert.equal(a.identity.permissionScope,sha(hybridLocalScope(accessScope(user),frozen.datasetIdentity)));assert.notEqual(a.identity.permissionScope,b.identity.permissionScope);assert.notEqual(frozen.datasetIdentity,normal.datasetIdentity);
  for(const m of f.tables.values())m.etag='new-real-revision';
  await assert.rejects(normal.verify(user),/revisi|esquema/);await frozen.verify(user);
  await assert.rejects(frozen.verify({...user,allowedBrands:[]}),/acceso/);
 }finally{await f.close();}
});
for(const artifact of ['capture','native','metadata'])test('frozen '+artifact+' corruption blocks reuse after a successful load',async()=>{
 const f=await fixture();try{const c=make(f);await c.verify(user);
 const proof=artifact==='capture'?f.manifest.capture:artifact==='native'?f.manifest.native[0]:f.manifest.frozenMetadata;
 await writeFile(path.join(f.dir,proof.path),'{}');await assert.rejects(c.verify(user),/integridad/);assert.equal(f.counts.sql,0);
 }finally{await f.close();}
});
test('mixed metadata revisions are rejected even when the metadata container is rehashed',async()=>{
 const f=await fixture();try{
  const proof=f.manifest.frozenMetadata,file=path.join(f.dir,proof.path),body=JSON.parse(await readFile(file,'utf8'));
  body.tables[0].etag='mixed';const bytes=JSON.stringify(body);await writeFile(file,bytes);proof.sha256=sha(bytes);await f.repin();
  await assert.rejects(make(f).verify(user),/revisiones/);assert.equal(f.counts.sql,0);
 }finally{await f.close();}
});
test('incomplete capture cannot be accepted as a frozen dataset',async()=>{
 const f=await fixture();try{delete f.manifest.frozenMetadata;await f.repin();await assert.rejects(make(f).verify(user),/captura congelada/);}finally{await f.close();}
});
test('real saving and recovery remain blocked without installing any backend',async()=>{
 const endpoints=createHybridPlanEndpoints();for(const method of ['GET','POST']){const r=await endpoints[method](new Request('http://localhost/api/flujo-inventario-gtc/hybrid-plan',{method}));assert.equal(r.status,423);}
});

test('frozen navigation excludes obsolete branches outside the captured financial reference window',async()=>{
 const f=await fixture();try{
 const file=path.join(f.dir,f.manifest.capture.path),data=JSON.parse(await readFile(file,'utf8')),raw=data.body.raw.find(r=>r.original.id==='catalog');
 raw.original.rows.push({className:'CALZADO',collection:'SYNTHETIC LEGACY',gender:'NINA',type:'BOTA',years:[2023]});raw.metrics.rows++;raw.metrics.originalHash=sha(JSON.stringify(raw.original));
 const bytes=JSON.stringify(data);await writeFile(file,bytes);f.manifest.capture.sha256=sha(bytes);await f.repin();
 const frozen=await make(f).read(resource('options'),params(),user),normal=await make(f,false).read(resource('options'),params(),user);
 assert.equal(frozen.combinations.length,20);assert.equal(normal.combinations.length,21);assert.equal(f.counts.sql,0);
 }finally{await f.close();}
});
