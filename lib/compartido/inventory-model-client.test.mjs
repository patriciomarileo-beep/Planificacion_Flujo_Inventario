import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
const sdk='data:text/javascript,'+encodeURIComponent(`export class BigQuery {calls=[];estimate=1000;async createQueryJob(options){this.calls.push(structuredClone(options));return [{metadata:{statistics:{totalBytesProcessed:String(this.estimate)}},getQueryResults:async()=>[[]]}];}dataset(){throw Error('No metadata requests are permitted in this unit test');}}`);
const auth='data:text/javascript,'+encodeURIComponent(`export const bigQueryOptions=()=>({projectId:'offline-model-isolation-test'});`);
registerHooks({resolve(s,c,next){
 if(s==='@google-cloud/bigquery')return {url:sdk,shortCircuit:true};
 if(s==='./bigquery-auth'&&c.parentURL?.endsWith('/inventory-bigquery.ts'))return {url:auth,shortCircuit:true};
 if(s.startsWith('@/'))s=new URL('../../'+s.slice(2),import.meta.url).href;
 try{return next(s,c);}catch(e){const u=new URL(s+'.ts',c.parentURL);if(fs.existsSync(u))return{url:u.href,shortCircuit:true};throw e;}
}});
const directory=fs.mkdtempSync(path.join(os.tmpdir(),'f1033-model-unit-')),file=path.join(directory,'spent-tbx.json');
const sql='SELECT @anio AS year',rule={hash:createHash('sha256').update(JSON.stringify(sql)).digest('hex'),sql,endpoint:'tbx:unit-spent',scope:'tbx',parameters:{marca:'CATERPILLAR',clase:'CALZADO',anio:2026},maximumBytesBilled:1000};
const state={runId:'spent-unit-test',estimatedLimit:1000,billedLimit:1000,closed:false,halted:null,rules:[rule],allowedTables:[],tickets:[{id:'spent',fingerprint:'already-used',endpoint:rule.endpoint,phase:'done',estimate:1000,maximum:1000,jobId:'unit-original-job'}],estimates:{},versions:{},epoch:0,audit:[]};
fs.writeFileSync(file,JSON.stringify(state));
// The real current-model entry point must ignore TBX's independent exhausted ledger.
process.env.INVENTORY_VALIDATION_BUDGET_FILE='';process.env.INVENTORY_VALIDATION_TBX_BUDGET_FILE=file;
const{inventoryBigQuery}=await import('./inventory-bigquery.ts');
const{inventoryValidationClient,inventoryValidationSplitClient}=await import('./inventory-validation-budget.ts');
const{createToolboxSalesReader,MAX_SALES_BYTES,MAX_SALES_DETAILS_BYTES}=await import('../../app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/sales/reader.ts');
const{createGtcRequestAuthorizer}=await import('../menus/flujo-inventario-gtc/compartido/access-policy.ts');
const user={allowedBrands:null};
for(const brand of ['KEDS','CATERPILLAR','MERRELL'])test('normal actual entry point accepts authorized '+brand+' independently of the spent TBX plan',async()=>{
 const authorize=createGtcRequestAuthorizer(async()=>({user,status:200,error:null})),a=await authorize(new Request('http://localhost/api/x?marca='+brand));assert.equal(a.user,user);
 const start=inventoryBigQuery.calls.length,read=createToolboxSalesReader(inventoryBigQuery,'us-east4');await read({brand,className:'CALZADO',year:2026},{originEvidence:true});
 const calls=inventoryBigQuery.calls.slice(start);assert.equal(calls.length,2);assert(calls[0].dryRun);assert(!calls[1].dryRun);assert(calls.every(o=>o.params.brand===brand&&o.maximumBytesBilled===String(MAX_SALES_BYTES)));
});
test('normal current reads retain the larger, existing business-detail processing cap',async()=>{
 const start=inventoryBigQuery.calls.length;await createToolboxSalesReader(inventoryBigQuery,'us-east4')({brand:'KEDS',className:'CALZADO',year:2026},{includeBusinessDetails:true});
 assert(inventoryBigQuery.calls.slice(start).every(o=>o.maximumBytesBilled===String(MAX_SALES_DETAILS_BYTES)));
});
test('normal current reader still rejects an oversized estimate before a data job',async()=>{
 const client=new inventoryBigQuery.constructor();client.estimate=MAX_SALES_BYTES+1;await assert.rejects(createToolboxSalesReader(client,'us-east4')({brand:'KEDS',className:'CALZADO',year:2026}),e=>e.status===413);
 assert.equal(client.calls.length,1);assert(client.calls[0].dryRun);
});
test('corporate brand permissions remain enforced before the normal reader',async()=>{
 const start=inventoryBigQuery.calls.length,authorize=createGtcRequestAuthorizer(async()=>({user:{allowedBrands:['CATERPILLAR']},status:200,error:null}));
 assert.equal((await authorize(new Request('http://localhost/api/x?marca=KEDS'))).status,403);assert.equal(inventoryBigQuery.calls.length,start);
});
test('an exhausted TBX allowance blocks TBX without consuming or resetting its reservations',async()=>{
 const client=new inventoryBigQuery.constructor(),guard=inventoryValidationClient(client,file);
 await assert.rejects(guard.createQueryJob({query:sql,params:rule.parameters,maximumBytesBilled:'1000'}),e=>e.reason==='budget');assert.equal(client.calls.length,0);
 const after=JSON.parse(fs.readFileSync(file,'utf8'));assert.deepEqual(after.tickets,state.tickets);assert.equal(after.billedLimit,1000);
 const start=inventoryBigQuery.calls.length;await createToolboxSalesReader(inventoryBigQuery,'us-east4')({brand:'CATERPILLAR',className:'CALZADO',year:2026});assert.equal(inventoryBigQuery.calls.length-start,2);
});
test('selecting or reading the normal current model never preloads any of the TBX tables',()=>{
 assert(inventoryBigQuery.calls.length>0);assert(inventoryBigQuery.calls.every(o=>!['TB_TOTAL_STOCK_TBX','TB_RECEPCION_TBX','TB_VENTA_COSTO_TBX'].some(t=>o.query.includes(t))));
});
test('an explicit future controlled plan remains opt-in and is not silently disabled',async()=>{
 const testFile=path.join(directory,'explicit-plan.json'),s={...state,tickets:[],rules:[{...rule,scope:'context',years:[2026]}]};fs.writeFileSync(testFile,JSON.stringify(s));
 const client=new inventoryBigQuery.constructor(),guard=inventoryValidationSplitClient(client,testFile,'');
 await assert.rejects(guard.createQueryJob({query:sql,params:{brand:'KEDS',className:'CALZADO',year:2026},maximumBytesBilled:'1000'}),e=>e.reason==='context');assert.equal(client.calls.length,0);
});
