// Metadata and access fixtures only. The shared fixture rejects all actual network / SDK calls.
import test from 'node:test';
import assert from 'node:assert/strict';
import { forbiddenCalls } from './fixtures/hybrid-normal-sources.mjs';
import { classifySavedPlan, createSavedPlanDirectory, HYBRID_PLAN_DIRECTORY_SQL } from '../lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-directory.ts';
import { createHybridRealPlanService, hybridRealConfiguration } from '../lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-real-service.ts';
import { savedPlanGroups, confirmSavedPlanNavigation } from '../components/menus/flujo-inventario-gtc/compartido/planning-saved-plans.ts';

const id='12345678-1234-1234-1234-123456789abc';
const row=(extra={})=>({brand:'MARCA SINTÉTICA',className:'CALZADO',year:2026,id,author:'another-synthetic@forus.cl',savedAt:'2026-12-17T12:00:00Z',sheets:24,generals:1,genders:2,types:21,invalid_sheets:0,orphan_types:0,ids:1,authors:1,dates:1,missing_metadata:0,...extra});
const request=()=>new Request('https://local.test/api/flujo-inventario-gtc/hybrid-plans');
function fixture(){
  const state={revision:'one',queries:[],metadata:0,allowed:['MARCA SINTÉTICA'],denied:false,changedDuringQuery:false};
  const user=()=>({email:'synthetic@forus.cl',personId:'test',role:'EJECUTIVO COMERCIAL',allowedBrands:state.allowed});
  const client={dataset(){return {table(){return {async getMetadata(){state.metadata++;return [{lastModifiedTime:state.revision,etag:'test',numRows:'12'}];}};}};},
    async query(options){state.queries.push(options);if(state.changedDuringQuery)state.revision='after';await Promise.resolve();return [[row()]];}};
  const authorize=async()=>({user:state.denied?null:user(),status:state.denied?403:200});
  const read=createSavedPlanDirectory({client,authorize,enabled:()=>true,maximumBytesBilled:'33554432'});
  return {state,client,authorize,read};
}
test.afterEach(()=>assert.equal(forbiddenCalls(),0));
test('directory SQL projects only metadata of the three current tables and counts hierarchical keys',()=>{
  assert.equal((HYBRID_PLAN_DIRECTORY_SQL.match(/FROM `forus-/g)??[]).length,3);
  assert.doesNotMatch(HYBRID_PLAN_DIRECTORY_SQL,/DETALLE_JSON|VENTA_NETA|SALIDAS_COSTO|ROYALTY|ANUAL_VERSION|SELECT\s+\*|\/\s*12/i);
  assert.match(HYBRID_PLAN_DIRECTORY_SQL,/GROUP BY context_key,level,GENERO,TIPO/);
  assert.match(HYBRID_PLAN_DIRECTORY_SQL,/parent.GENERO IS NULL AND child.GENERO IS NULL/);
});
test('classification distinguishes general-only, candidates and mixed or incomplete contexts without certifying a Hybrid',()=>{
  assert.equal(classifySavedPlan(row()).state,'candidate');
  assert.equal(classifySavedPlan(row({sheets:1,genders:0,types:0})).state,'general-only');
  for(const patch of [{invalid_sheets:1},{orphan_types:1},{generals:0},{ids:2,id:null},{authors:2},{dates:2},{missing_metadata:1},{genders:0},{types:0},{brand:'__ALL__'}])assert.equal(classifySavedPlan(row(patch)).state,'incompatible',JSON.stringify(patch));
});
test('current corporate read permissions include plans from another author, never require the write role',async()=>{
  const f=fixture(),r=await f.read(request());assert.equal(r.status,200);
  const body=await r.json();assert.equal(body.items[0].author,'another-synthetic@forus.cl');
  assert.deepEqual(f.state.queries[0].params,{allBrands:false,brands:['MARCA SINTÉTICA']});
  assert.equal(f.state.queries[0].maximumBytesBilled,'33554432');
});
test('closed gate and denied permissions execute no SQL or metadata calls',async()=>{
  const f=fixture();const closed=createSavedPlanDirectory({...f,enabled:()=>false,maximumBytesBilled:'33554432'});
  assert.equal((await closed(request())).status,423);f.state.denied=true;
  assert.equal((await f.read(request())).status,403);assert.equal(f.state.queries.length,0);assert.equal(f.state.metadata,0);
});
test('equivalent concurrent requests share one query; compatible revisions reuse it and changed revisions invalidate it',async()=>{
  const f=fixture();const results=await Promise.all([f.read(request()),f.read(request())]);assert.deepEqual(results.map(r=>r.status),[200,200]);
  assert.equal(f.state.queries.length,1);await f.read(request());assert.equal(f.state.queries.length,1);
  f.state.revision='two';await f.read(request());assert.equal(f.state.queries.length,2);
  f.state.denied=true;assert.equal((await f.read(request())).status,403);assert.equal(f.state.queries.length,2);
});
test('permissions and revisions changing during a load fail closed; a failed read is not an empty listing',async()=>{
  const f=fixture();f.state.changedDuringQuery=true;assert.equal((await f.read(request())).status,503);
  assert.equal(f.state.queries.length,1);
  const g=fixture();g.client.query=async()=>{g.state.denied=true;return [[row()]];};assert.equal((await g.read(request())).status,403);
});
test('search and year filtering are local, preserve plan records and accept accents',()=>{
  const plans=[classifySavedPlan(row()),classifySavedPlan(row({className:'VESTUARIO',year:2025}))],before=JSON.stringify(plans);
  assert.equal(savedPlanGroups(plans,'sintetica calzado','2026')[0].plans.length,1);
  assert.equal(savedPlanGroups(plans,'vestuario','2026').length,0);assert.equal(savedPlanGroups(plans,'','')[0].plans.length,2);
  assert.equal(JSON.stringify(plans),before);
});
test('navigation confirmation never discards a draft or applied changes implicitly',()=>{
  let calls=0;assert.throws(()=>confirmSavedPlanNavigation(true,true,()=>{calls++;return true;}),/Aplica o descarta/);
  assert.equal(calls,0);assert.equal(confirmSavedPlanNavigation(false,true,()=>false),false);
  assert.equal(confirmSavedPlanNavigation(false,true,()=>true),true);assert.equal(confirmSavedPlanNavigation(false,false,()=>{throw Error('unnecessary confirmation');}),true);
});
test('general read configuration needs no pilot context, while writes still require approved pilot configuration',()=>{
  const env={NODE_ENV:'development',HYBRID_REAL_PERSISTENCE_READS_ENABLED:'true',HYBRID_REAL_PERSISTENCE_PROJECT_ID:'synthetic-project',HYBRID_REAL_PERSISTENCE_READ_MAXIMUM_BYTES_BILLED:'33554432'};
  assert.deepEqual(hybridRealConfiguration(env).contexts,[]);
  assert.equal(hybridRealConfiguration({...env,HYBRID_REAL_PERSISTENCE_ENABLED:'true'}),null);
});
test('actual service composition permits authorized GET outside the pilot but never extends POST or reads another unauthorized brand',async()=>{
  const calls=[];let user={email:'synthetic@forus.cl',personId:'test',role:'PLANIFICADOR FINANCIERO',allowedBrands:['MARCA SINTETICA']};
  const service=createHybridRealPlanService({config:{projectId:'synthetic-project',maximumBytesBilled:'536870912',readMaximumBytesBilled:'33554432',contexts:[{brand:'PILOTO SINTETICO',className:'CALZADO',year:2026}]},
    enabled:()=>true,readEnabled:()=>true,origin:'https://local.test',authorize:async()=>({user,status:200}),
    client:{kind:'bigquery',async createQueryJob(q){calls.push(q);return [{async getQueryResults(){return [[],null];}}];},createJob(){throw Error('WRITE FORBIDDEN');},job(){throw Error('JOB FORBIDDEN');}},
    original:async()=>{throw Error('CURRENT FINANCIAL SOURCES FORBIDDEN');}});
  const url='https://local.test/api/flujo-inventario-gtc/hybrid-plan?brand=MARCA+SINTETICA&className=VESTUARIO&year=2026&intent=browse';
  assert.equal((await service.GET(new Request(url))).status,404);assert.equal(calls.length,1);
  assert.equal((await service.POST(new Request(url,{method:'POST',headers:{origin:'https://local.test'}}))).status,403);assert.equal(calls.length,1);
  user={...user,allowedBrands:[]};assert.equal((await service.GET(new Request(url))).status,403);assert.equal(calls.length,1);
});
