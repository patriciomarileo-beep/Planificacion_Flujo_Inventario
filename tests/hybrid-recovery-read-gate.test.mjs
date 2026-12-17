import test from 'node:test';
import assert from 'node:assert/strict';
import { forbiddenCalls } from './fixtures/hybrid-normal-sources.mjs';
const {hybridRealConfiguration,createHybridRealPlanService}=await import('../lib/menus/flujo-inventario-gtc/compartido/hybrid-plan-real-service.ts');
const context={brand:'ROCKFORD',className:'CALZADO',year:2026};
const url='http://localhost/api/flujo-inventario-gtc/hybrid-plan?'+new URLSearchParams(context);
const env={HYBRID_REAL_PERSISTENCE_PROJECT_ID:'forus-analitica-test-datalake',HYBRID_REAL_PERSISTENCE_CONTEXTS:JSON.stringify([context]),HYBRID_REAL_PERSISTENCE_READ_MAXIMUM_BYTES_BILLED:'33554432'};
function setup({read=false,write=false}={}){
 const counts={read:0,write:0,authorize:0,current:0};let readAllowed=read,writeAllowed=write;
 const client={kind:'bigquery',async createQueryJob(q){counts.read++;assert.equal(q.maximumBytesBilled,'33554432');return [{async getQueryResults(){return [[],null];}}];},async createJob(){counts.write++;throw Error('A write must never be submitted');},job(){counts.write++;throw Error('A write job must never be inspected');}};
 const config={projectId:env.HYBRID_REAL_PERSISTENCE_PROJECT_ID,maximumBytesBilled:'33554432',readMaximumBytesBilled:'33554432',contexts:[context]};
 const endpoints=createHybridRealPlanService({config,enabled:()=>writeAllowed,readEnabled:()=>readAllowed,origin:'http://localhost',client,
  authorize:async()=>{counts.authorize++;return {user:{email:'synthetic@forus.cl',personId:'synthetic',role:'PLANIFICADOR FINANCIERO',allowedBrands:['ROCKFORD']},status:200};},
  original:async()=>{counts.current++;throw Error('An empty stored context must not load financial sources');}});
 return {counts,endpoints,revokeRead:()=>{readAllowed=false;}};
}

test('public configuration keeps GET and POST disabled by default and read-only needs no write budget',()=>{
 assert.equal(hybridRealConfiguration({}),null);assert.equal(hybridRealConfiguration(env),null);
 const read=hybridRealConfiguration({...env,HYBRID_REAL_PERSISTENCE_READS_ENABLED:'true',HYBRID_REAL_PERSISTENCE_ENABLED:'false'});
 assert(read);assert.equal(read.readMaximumBytesBilled,'33554432');assert.equal(read.maximumBytesBilled,'33554432');
 assert.equal(hybridRealConfiguration({...env,HYBRID_REAL_PERSISTENCE_READS_ENABLED:'true',HYBRID_REAL_PERSISTENCE_READ_MAXIMUM_BYTES_BILLED:''}),null);
 assert.equal(hybridRealConfiguration({...env,HYBRID_REAL_PERSISTENCE_ENABLED:'true'}),null);
});

test('both disabled endpoint methods reject before authentication, body parsing or storage',async()=>{
 const f=setup();
 for(const method of ['GET','POST'])assert.equal((await f.endpoints[method](new Request(url,{method,...(method==='POST'?{body:'not JSON'}:{})}))).status,423);
 assert.deepEqual(f.counts,{read:0,write:0,authorize:0,current:0});
});

test('GET alone reaches the existing recovery while POST stays blocked and revocation is immediate',async()=>{
 const f=setup({read:true});
 const post=()=>f.endpoints.POST(new Request(url,{method:'POST',body:'not JSON'}));
 assert.equal((await post()).status,423);assert.deepEqual(f.counts,{read:0,write:0,authorize:0,current:0});
 const response=await f.endpoints.GET(new Request(url));
 // The storage simulator is empty: 404 demonstrates the real recovery path, not a fabricated saved plan.
 assert.equal(response.status,404);assert.equal((await response.json()).code,'recovery-not-found');
 assert.deepEqual(f.counts,{read:1,write:0,authorize:1,current:0});
 assert.equal((await post()).status,423);assert.deepEqual(f.counts,{read:1,write:0,authorize:1,current:0});
 f.revokeRead();assert.equal((await f.endpoints.GET(new Request(url))).status,423);
 assert.deepEqual(f.counts,{read:1,write:0,authorize:1,current:0});assert.equal(forbiddenCalls(),0);
});
