import test from'node:test';import assert from'node:assert/strict';import fs from'node:fs';import os from'node:os';import path from'node:path';import{createHash}from'node:crypto';
const{createInventoryValidationLedger,inventoryValidationClient,inventoryValidationSplitClient}=await import('./inventory-validation-budget.ts');
const sql='SELECT @value AS value',hash=createHash('sha256').update(JSON.stringify(sql)).digest('hex');
const directory=fs.mkdtempSync(path.join(os.tmpdir(),'f93b3-budget-unit-'));let counter=0;
function setup(patch={}){const file=path.join(directory,String(++counter)+'.json');
 const state={runId:'controlled-budget-test',estimatedLimit:2_000_000_000,billedLimit:2_500_000_000,closed:false,halted:null,
  rules:[{hash,sql,endpoint:'controlled-test-only',maximumBytesBilled:50_000_000,scope:'catalog'}],allowedTables:['p.d.t'],tickets:[],estimates:{},versions:{},epoch:0,audit:[],...patch};
 fs.writeFileSync(file,JSON.stringify(state));return{file,state,ledger:createInventoryValidationLedger(file),read:()=>JSON.parse(fs.readFileSync(file,'utf8'))};}
function client(estimate=1000){const calls=[];return{calls,createQueryJob:async o=>{calls.push(o);return[{id:'actual-mocked-job-'+calls.length,metadata:{statistics:{totalBytesProcessed:String(estimate),query:{statementType:'SELECT',referencedTables:[{projectId:'p',datasetId:'d',tableId:'t'}]}},jobReference:{jobId:'actual-mocked-job-'+calls.length}},
 getQueryResults:async()=>[[{value:7}]],getMetadata:async()=>[{status:{state:'DONE'},statistics:{totalBytesProcessed:String(estimate),query:{totalBytesBilled:'10485760',cacheHit:false}}}]}];},dataset:()=>({table:()=>({getMetadata:async()=>[{lastModifiedTime:'1',etag:'x',numRows:'1'}]})})};}
const options={query:sql,maximumBytesBilled:'50000000',params:{value:7}};
test('normal mode returns the original SDK client without interception',()=>{const c=client();assert.equal(inventoryValidationClient(c,undefined),c);});
test('missing control file fails closed before any SDK call',()=>{assert.throws(()=>inventoryValidationClient(client(),path.join(directory,'absent.json')));});
test('concurrent reservations from separate ledger instances cannot exceed estimate ceiling',async()=>{
 const a=setup({estimatedLimit:100,billedLimit:100}),b=createInventoryValidationLedger(a.file);
 const r=await Promise.allSettled([a.ledger.reserveDry('a',a.state.rules[0],80),b.reserveDry('b',a.state.rules[0],80)]);
 assert.equal(r.filter(x=>x.status==='fulfilled').length,1);assert.equal(a.read().tickets.reduce((n,t)=>n+t.estimate,0),80);
});
test('execution reserves an estimated ticket and its billing cap before data submission',async()=>{
 const s=setup(),c=client(),guard=inventoryValidationClient(c,s.file);const [job]=await guard.createQueryJob(options);const before=s.read();
 assert.equal(c.calls.length,2);assert(c.calls[0].dryRun);assert.equal(before.tickets[0].phase,'running');assert.equal(before.tickets[0].maximum,10*1048576);
 const [rows]=await job.getQueryResults();assert.deepEqual(rows,[{value:7}]);assert(s.read().audit.some(x=>x.event==='query-complete'&&x.billedBytes==='10485760'));
});
test('query convenience API cannot bypass dry run or aggregate reservation',async()=>{
 const s=setup(),c=client();const [rows]=await inventoryValidationClient(c,s.file).query(options);assert.deepEqual(rows,[{value:7}]);assert.equal(c.calls.length,2);assert.equal(s.read().tickets[0].phase,'done');
});
test('paired existing dry run and data job count only one estimated reservation',async()=>{
 const s=setup(),c=client(),g=inventoryValidationClient(c,s.file);await g.createQueryJob({...options,dryRun:true});const [job]=await g.createQueryJob(options);await job.getQueryResults();
 assert.equal(c.calls.length,2);assert.equal(s.read().tickets.length,1);assert(s.read().audit.some(x=>x.event==='dry-cache'));
});
test('repeated data jobs reserve their caps independently even when dry estimate is cached',async()=>{
 const s=setup(),c=client(),g=inventoryValidationClient(c,s.file);for(let i=0;i<2;i++){const[job]=await g.createQueryJob(options);await job.getQueryResults();}
 assert.equal(c.calls.length,3);assert.equal(s.read().tickets.length,2);assert.equal(s.read().tickets.reduce((n,t)=>n+t.maximum,0),20*1048576);
});
test('insufficient billing budget never submits a data query',async()=>{
 const s=setup({billedLimit:100}),c=client();await assert.rejects(inventoryValidationClient(c,s.file).createQueryJob(options),/facturación/);assert.equal(c.calls.length,1);assert(c.calls[0].dryRun);
});
for(const query of ['DELETE FROM `p.d.t` WHERE TRUE','SELECT * FROM `unapproved.d.t`'])test('unapproved SQL is rejected before a dry run: '+query,async()=>{
 const s=setup(),c=client();await assert.rejects(inventoryValidationClient(c,s.file).createQueryJob({...options,query}),/fuera del plan/);assert.equal(c.calls.length,0);
});
test('a dry estimate above its prior reserved ceiling halts without data execution',async()=>{
 const s=setup(),c=client(50_000_001);await assert.rejects(inventoryValidationClient(c,s.file).createQueryJob(options));assert.equal(c.calls.length,1);assert(s.read().halted);
});
test('references outside authorized tables cannot reach data execution',async()=>{
 const s=setup({allowedTables:[]}),c=client();await assert.rejects(inventoryValidationClient(c,s.file).createQueryJob(options));assert.equal(c.calls.length,1);
});
test('metadata revision changes stop the run before another query',async()=>{
 const s=setup();assert(await s.ledger.metadata('p.d.t','1'));assert.equal(await s.ledger.metadata('p.d.t','2'),false);await assert.rejects(s.ledger.validate(options));
});
test('closed runs and oversized configuration do not fall back to an unguarded client',async()=>{
 const s=setup({closed:true}),c=client();await assert.rejects(inventoryValidationClient(c,s.file).query(options));assert.equal(c.calls.length,0);
 assert.throws(()=>setup({estimatedLimit:2_000_000_001}));
});
test('corporate identity parameter values are never written to the audit',async()=>{
 const s=setup(),c=client();await inventoryValidationClient(c,s.file).query({...options,params:{email:'private-identity@forus.cl',value:7}});
 assert(!fs.readFileSync(s.file,'utf8').includes('private-identity@forus.cl'));
});
test('destination tables and arbitrary SDK methods cannot introduce writes',async()=>{
 const s=setup(),c=client(),g=inventoryValidationClient(c,s.file);await assert.rejects(g.createQueryJob({...options,destinationTable:'p.d.t'}));assert.throws(()=>g.createJob({}));assert.equal(c.calls.length,0);
});


// F.10.3.1: transport control only; every SDK call below is a local mock.
function tbxSetup(sqlText='-- Approved reader comment\nSELECT @anio AS year',patch={}){
 const r={hash:createHash('sha256').update(JSON.stringify(sqlText)).digest('hex'),sql:sqlText,endpoint:'tbx:controlled-unit',maximumBytesBilled:50_000_000,scope:'tbx',parameters:{marca:'CATERPILLAR',clase:'CALZADO',anio:2026},maximumExecutions:1,estimateMaxAgeMs:1_800_000};
 const s=setup({rules:[r],...patch}),o={query:sqlText,params:{...r.parameters},maximumBytesBilled:'50000000'};return{...s,o};
}
test('TBX allows byte-identical approved SQL with leading comments',async()=>{const s=tbxSetup(),c=client();await inventoryValidationClient(c,s.file).query(s.o);assert.equal(c.calls.length,2);});
test('TBX rejects different Spanish context parameters and extra parameters before any SDK call',async()=>{const s=tbxSetup(),c=client(),g=inventoryValidationClient(c,s.file);for(const params of [{...s.o.params,anio:2025},{...s.o.params,marca:'KEDS'},{...s.o.params,extra:1}])await assert.rejects(g.query({...s.o,params}),/contexto autorizado/);assert.equal(c.calls.length,0);});
test('TBX permits only one data execution even with a different cache flag',async()=>{const s=tbxSetup(),c=client(),g=inventoryValidationClient(c,s.file);await g.query(s.o);await assert.rejects(g.query({...s.o,useQueryCache:false}),/ejecución autorizada/);assert.equal(c.calls.filter(o=>!o.dryRun).length,1);});
test('TBX concurrent data submissions reserve at most one execution',async()=>{const s=tbxSetup(),c=client(),g=inventoryValidationClient(c,s.file);await g.createQueryJob({...s.o,dryRun:true});const results=await Promise.allSettled([g.createQueryJob(s.o),g.createQueryJob(s.o)]);assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal(c.calls.filter(o=>!o.dryRun).length,1);});
test('TBX preflight lease avoids redundant dry runs after a long first data job',async()=>{const s=tbxSetup(),c=client(),g=inventoryValidationClient(c,s.file);await g.createQueryJob({...s.o,dryRun:true});const state=s.read();for(const e of Object.values(state.estimates))e.at-=60_000;fs.writeFileSync(s.file,JSON.stringify(state));await g.query(s.o);assert.equal(c.calls.filter(o=>o.dryRun).length,1);});
test('TBX refuses a second concurrent preflight before reserving more estimated bytes',async()=>{const s=tbxSetup(),a=s.ledger,b=createInventoryValidationLedger(s.file),rule=s.state.rules[0];const results=await Promise.allSettled([a.reserveDry('same',rule,50_000_000),b.reserveDry('same',rule,50_000_000)]);assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal(s.read().tickets.length,1);});
test('TBX-only ledger rejects corporate or catalog SQL before any SDK call',async()=>{const s=tbxSetup(),c=client();await assert.rejects(inventoryValidationClient(c,s.file).query({...s.o,query:'SELECT 1 AS corporate'}),/fuera del plan/);assert.equal(c.calls.length,0);});

test('split client sends TBX and current queries to independent budget ledgers',async()=>{const t=tbxSetup(),a=setup(),c=client(),g=inventoryValidationSplitClient(c,a.file,t.file);await g.query(t.o);assert.equal(a.read().tickets.length,0);assert.equal(t.read().tickets.length,1);await g.query(options);assert.equal(a.read().tickets.length,1);assert.equal(t.read().tickets.length,1);});
test('split client rejects unknown SQL without falling back to the raw SDK',async()=>{const t=tbxSetup(),a=setup(),c=client();await assert.rejects(inventoryValidationSplitClient(c,a.file,t.file).query({...options,query:'SELECT 999 AS unknown'}));assert.equal(c.calls.length,0);});
test('split client requires distinct current and TBX budget files',()=>{const t=tbxSetup(),c=client();assert.throws(()=>inventoryValidationSplitClient(c,t.file,t.file),/independientes/);});
test('original-result capture is opt-in, TBX-only and outside the application',async()=>{const t=tbxSetup(undefined,{captureDirectory:path.join(directory,'captured')}),c=client();await inventoryValidationClient(c,t.file).query(t.o);const audit=t.read().audit.find(a=>a.event==='original-result-captured');assert(audit);assert.deepEqual(JSON.parse(fs.readFileSync(audit.file,'utf8')).rows,[{value:7}]);});

for(const [tableId,allowed] of [['t@1796610592465',true],['outside@1796610592465',false],['t@unexpected',false]])test('snapshot reference retains exact base-table authorization: '+tableId,async()=>{const s=setup(),c=client(),create=c.createQueryJob;c.createQueryJob=async o=>{const result=await create(o);result[0].metadata.statistics.query.referencedTables[0].tableId=tableId;return result;};const run=inventoryValidationClient(c,s.file).query(options);if(allowed)await run;else await assert.rejects(run);assert.equal(c.calls.filter(o=>!o.dryRun).length,allowed?1:0);});

function delegatedSetup(patch={}){const main=setup({closed:true}),auth=setup({allowedTables:['auth.d.t']}),catalog=setup({rules:[{...main.state.rules[0],hash:createHash('sha256').update(JSON.stringify('SELECT 8 AS catalog')).digest('hex'),sql:'SELECT 8 AS catalog',endpoint:'catalog-only'}],allowedTables:['catalog.d.t']}),tbx=tbxSetup();const p=main.read();p.tickets=[{id:'auth-reservation',endpoint:'delegated:auth',fingerprint:'auth',phase:'running',estimate:auth.state.estimatedLimit,maximum:auth.state.billedLimit},{id:'catalog-reservation',endpoint:'delegated:catalog',fingerprint:'catalog',phase:'running',estimate:catalog.state.estimatedLimit,maximum:catalog.state.billedLimit}];p.estimatedLimit=2_000_000_000;p.billedLimit=2_500_000_000;for(const t of p.tickets){t.estimate=100_000_000;t.maximum=100_000_000;}for(const a of[auth,catalog]){const q=a.read();q.estimatedLimit=100_000_000;q.billedLimit=100_000_000;fs.writeFileSync(a.file,JSON.stringify(q));}p.delegations=[{file:auth.file,ticketId:'auth-reservation'},{file:catalog.file,ticketId:'catalog-reservation'}];Object.assign(p,patch);fs.writeFileSync(main.file,JSON.stringify(p));return{main,auth,catalog,tbx};}
test('shared catalog failure cannot block corporate metadata or consume its reservation',async()=>{const s=delegatedSetup(),c=client(),g=inventoryValidationSplitClient(c,s.main.file,s.tbx.file);const q=s.catalog.read();q.halted='Changed financial source';fs.writeFileSync(s.catalog.file,JSON.stringify(q));await assert.rejects(g.dataset('d',{projectId:'catalog'}).table('t').getMetadata());await g.dataset('d',{projectId:'auth'}).table('t').getMetadata();assert.equal(s.auth.read().halted,null);assert.equal(s.auth.read().tickets.length,0);});
test('delegated child cannot exceed the parent reservation',()=>{const s=delegatedSetup(),q=s.auth.read();q.estimatedLimit=100_000_001;fs.writeFileSync(s.auth.file,JSON.stringify(q));assert.throws(()=>inventoryValidationSplitClient(client(),s.main.file,s.tbx.file),/reserva válida/);});
test('delegation cannot silently increase the aggregate original ceiling',()=>{const s=delegatedSetup(),p=s.main.read();p.tickets.push({...p.tickets[0],id:'overflow',estimate:2_000_000_000,maximum:2_500_000_000});fs.writeFileSync(s.main.file,JSON.stringify(p));assert.throws(()=>inventoryValidationSplitClient(client(),s.main.file,s.tbx.file),/excede/);});
test('financial SQL is still blocked when only delegated dependencies are available',async()=>{const s=delegatedSetup(),c=client(),g=inventoryValidationSplitClient(c,s.main.file,s.tbx.file);await assert.rejects(g.query({...options,query:'SELECT 123 AS financial'}));assert.equal(c.calls.length,0);});

test('completed TBX result is retrieved by its original job ID without a second SQL job',async()=>{const s=tbxSetup(),c=client();let retrieved=0;c.job=id=>({id,getMetadata:async()=>[{status:{state:'DONE'},configuration:{query:{query:s.o.query,queryParameters:Object.entries(s.o.params).map(([name,value])=>({name,parameterValue:{value:String(value)}}))}},statistics:{totalBytesProcessed:'1000',query:{totalBytesBilled:'10485760'}}}],getQueryResults:async()=>{retrieved++;return[[{value:7}]];}});const g=inventoryValidationClient(c,s.file);await g.query(s.o);await g.query(s.o);assert.equal(c.calls.filter(o=>!o.dryRun).length,1);assert.equal(retrieved,1);assert.equal(s.read().tickets.length,1);assert(s.read().audit.some(a=>a.event==='completed-job-result-reused'));});
test('a completed job for another context is rejected without creating another SQL job',async()=>{const s=tbxSetup(),c=client();c.job=id=>({id,getMetadata:async()=>[{status:{state:'DONE'},configuration:{query:{query:s.o.query,queryParameters:[]}}}]});const g=inventoryValidationClient(c,s.file);await g.query(s.o);await assert.rejects(g.query(s.o),/contexto autorizados/);assert.equal(c.calls.filter(o=>!o.dryRun).length,1);});

// Resume requires identical, freshly checked source revisions, not merely an old dry run.
const checkTable=g=>g.dataset('d',{projectId:'p'}).table('t').getMetadata();
const ageEstimates=s=>{const state=s.read();for(const e of Object.values(state.estimates))e.at=1;fs.writeFileSync(s.file,JSON.stringify(state));};
test('unchanged verified TBX metadata reuses an old estimate without reserving it twice',async()=>{
 const s=tbxSetup(),c=client(),g=inventoryValidationClient(c,s.file);
 await checkTable(g);await g.createQueryJob({...s.o,dryRun:true});ageEstimates(s);await checkTable(g);
 await g.query(s.o);assert.equal(c.calls.filter(o=>o.dryRun).length,1);assert.equal(s.read().tickets.length,1);
});
test('an expired TBX estimate without verified metadata cannot be reused',async()=>{
 const s=tbxSetup(),c=client(),g=inventoryValidationClient(c,s.file);
 await g.createQueryJob({...s.o,dryRun:true});ageEstimates(s);await g.query(s.o);
 assert.equal(c.calls.filter(o=>o.dryRun).length,2);
});
test('a genuine table revision change blocks resume before creating a data job',async()=>{
 const s=tbxSetup(),c=client(),g=inventoryValidationClient(c,s.file);
 await checkTable(g);await g.createQueryJob({...s.o,dryRun:true});ageEstimates(s);
 c.dataset=()=>({table:()=>({getMetadata:async()=>[{lastModifiedTime:'2',etag:'changed',numRows:'2'}]})});
 await assert.rejects(checkTable(g),/fuente/);await assert.rejects(g.query(s.o));assert.equal(c.calls.filter(o=>!o.dryRun).length,0);
});
async function capturedSetup(){
 const s=tbxSetup(undefined,{captureDirectory:path.join(directory,'captured-'+counter)}),c=client(),g=inventoryValidationClient(c,s.file);
 await checkTable(g);await g.query(s.o);ageEstimates(s);return{s,c};
}
test('a verified saved real result survives a new client without another SQL job',async()=>{
 const{s,c}=await capturedSetup(),g=inventoryValidationClient(c,s.file);await checkTable(g);
 assert.deepEqual(await g.query(s.o),[[{value:7}]]);assert.equal(c.calls.length,2);assert.equal(s.read().tickets.length,1);
 assert(s.read().audit.some(a=>a.event==='captured-result-reused'));
});
test('tampering with saved originals fails closed and never silently repeats SQL',async()=>{
 const{s,c}=await capturedSetup(),a=s.read().audit.find(a=>a.event==='original-result-captured');fs.appendFileSync(a.file,' ');
 const g=inventoryValidationClient(c,s.file);await checkTable(g);await assert.rejects(g.query(s.o),/guardada/);assert.equal(c.calls.length,2);
});
test('a closed allowance cannot serve saved data as if it were still authorized',async()=>{
 const{s,c}=await capturedSetup(),state=s.read();state.closed=true;fs.writeFileSync(s.file,JSON.stringify(state));
 await assert.rejects(inventoryValidationClient(c,s.file).query(s.o),/cerrada/);assert.equal(c.calls.length,2);
});
test('saved originals do not bypass context validation or increase the allowed execution count',async()=>{
 const{s,c}=await capturedSetup(),g=inventoryValidationClient(c,s.file);await checkTable(g);
 await assert.rejects(g.query({...s.o,params:{...s.o.params,anio:2025}}),/contexto/);
 await assert.rejects(g.query({...s.o,useQueryCache:false}),/ejecuci/);assert.equal(c.calls.length,3);
});

test('delegated corporate access remains usable without a TBX allowance or an active financial child',async()=>{
 const s=delegatedSetup(),c=client(),q=s.catalog.read();q.halted='financial source changed';fs.writeFileSync(s.catalog.file,JSON.stringify(q));
 const g=inventoryValidationSplitClient(c,s.main.file,'');await g.dataset('d',{projectId:'auth'}).table('t').getMetadata();
 assert.equal(s.auth.read().halted,null);await assert.rejects(g.dataset('d',{projectId:'catalog'}).table('t').getMetadata());
});


test('signed SQL with repeated CR/CRLF comments is inspected canonically while its exact original text stays mandatory',async()=>{
 const text='-- Approved comment\r\r\n\r\r\nSELECT @anio AS year',s=tbxSetup(text);
 const proof=await s.ledger.validate(s.o);assert.equal(proof.rule.sql,text);
 await assert.rejects(s.ledger.validate({...s.o,query:text.replaceAll('\r','')}),/fuera del plan/);
});
test('newline inspection cannot authorize a signed write statement hidden after comments',async()=>{
 const s=tbxSetup('-- Comment\r\r\nDELETE FROM `p.d.t` WHERE TRUE');
 await assert.rejects(s.ledger.validate(s.o),/fuera del plan/);
});

// Temporary meeting authorization: every client below is simulated.
const hybridTables=['forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_TOTAL_STOCK_TBX','forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_RECEPCION_TBX'];
function hybridSetup(patch={}){
 const rules=hybridTables.map((table,i)=>{const sql='SELECT @anio AS year FROM '+String.fromCharCode(96)+table+String.fromCharCode(96);return{hash:createHash('sha256').update(JSON.stringify(sql)).digest('hex'),sql,endpoint:i?'tbx:receipts':'tbx:stock',maximumBytesBilled:i?10_485_760:389_021_696,scope:'tbx',parameters:i?{marca:'CATERPILLAR',clase:'CALZADO',primer_anio:2026,anio:2026}:{marca:'CATERPILLAR',clase:'CALZADO',anio:2026,anio_anterior:2025},maximumExecutions:1,estimateMaxAgeMs:1_800_000};});
 const s=setup({estimatedLimit:5_000_000_000,billedLimit:5_000_000_000,hybridRevalidation:{model:'hybrid',brand:'CATERPILLAR',className:'CALZADO',year:2026,maximumBytesBilled:5_000_000_000},rules,allowedTables:hybridTables,...patch});
 return{...s,o:{query:rules[0].sql,params:rules[0].parameters,maximumBytesBilled:String(rules[0].maximumBytesBilled)}};
}
test('temporary Hybrid ceiling preserves historical reservations and per-query caps',()=>{
 const tickets=[{id:'previous',endpoint:'tbx:stock',fingerprint:'old',phase:'done',estimate:388_686_192,maximum:389_021_696,jobId:'old'}],s=hybridSetup({tickets});
 assert.deepEqual(s.read().tickets,tickets);assert.equal(s.read().rules[0].maximumBytesBilled,389_021_696);assert.equal(s.read().rules[1].maximumBytesBilled,10_485_760);
});
test('five billion allowance never applies to ordinary Actual or TBX budgets',()=>{
 assert.throws(()=>setup({billedLimit:5_000_000_000}));assert.throws(()=>tbxSetup(undefined,{billedLimit:5_000_000_000}));
 for(const patch of [{model:'tbx'},{brand:'KEDS'},{year:2025},{maximumBytesBilled:5_000_000_001}])assert.throws(()=>hybridSetup({hybridRevalidation:{model:'hybrid',brand:'CATERPILLAR',className:'CALZADO',year:2026,maximumBytesBilled:5_000_000_000,...patch}}));
 assert.throws(()=>hybridSetup({billedLimit:5_000_000_001}));
});
test('Hybrid authorization still rejects other contexts and larger individual caps',async()=>{
 const s=hybridSetup();await assert.rejects(s.ledger.validate({...s.o,params:{...s.o.params,marca:'KEDS'}}),/contexto/);
 await assert.rejects(s.ledger.validate({...s.o,maximumBytesBilled:'389021697'}));assert.equal(s.read().tickets.length,0);
});
test('Hybrid revalidation invalidates completed-result reuse for an older revision',async()=>{
 const s=hybridSetup();await s.ledger.metadata(hybridTables[0],'one');
 const p=await s.ledger.validate(s.o),v={bytes:1000,tables:[hybridTables[0]],metadata:{},jobId:'estimate',at:Date.now(),epoch:0};
 const id=await s.ledger.reserveExecution(p.fingerprint,v,389_021_696,p.rule.endpoint);await s.ledger.complete(id,'done',{statistics:{totalBytesProcessed:'1000',query:{totalBytesBilled:'389021696'}}});
 assert(await s.ledger.completed(p.fingerprint));assert(await s.ledger.metadata(hybridTables[0],'two'));assert.equal(await s.ledger.completed(p.fingerprint),null);
 assert.equal(s.read().halted,null);assert.equal(s.read().tickets[0].maximum,389_021_696);
 const second=await s.ledger.reserveExecution(p.fingerprint,v,389_021_696,p.rule.endpoint);assert.notEqual(id,second);
 await assert.rejects(s.ledger.reserveExecution(p.fingerprint,v,389_021_696,p.rule.endpoint),/concurrente/);
});
test('separate Hybrid ledger instances cannot reserve duplicate data jobs in the same revision',async()=>{
 const s=hybridSetup(),b=createInventoryValidationLedger(s.file),p=await s.ledger.validate(s.o),v={bytes:1000};
 const result=await Promise.allSettled([s.ledger.reserveExecution(p.fingerprint,v,389_021_696,p.rule.endpoint),b.reserveExecution(p.fingerprint,v,389_021_696,p.rule.endpoint)]);
 assert.equal(result.filter(r=>r.status==='fulfilled').length,1);assert.equal(s.read().tickets.length,1);
});
test('Hybrid revalidations remain bounded by accumulated prior billing reservations',async()=>{
 const s=hybridSetup({tickets:[{id:'spent',endpoint:'previous',fingerprint:'previous',phase:'done',estimate:4_800_000_000,maximum:4_800_000_000}]}),p=await s.ledger.validate(s.o);
 await assert.rejects(s.ledger.reserveExecution(p.fingerprint,{bytes:1000},389_021_696,p.rule.endpoint),/facturaci/);
 assert.equal(s.read().tickets.reduce((n,t)=>n+t.maximum,0),4_800_000_000);
});
test('unchanged Hybrid saved data replays without SQL and changed revisions get fresh simulated data',async()=>{
 const s=hybridSetup({captureDirectory:path.join(directory,'hybrid-cache-'+counter)}),c=client(),raw=c.createQueryJob;let revision='one';
 c.dataset=()=>({table:()=>({getMetadata:async()=>[{lastModifiedTime:revision,etag:revision,numRows:'1'}]})});
 c.createQueryJob=async o=>{const result=await raw(o);result[0].metadata.statistics.query.referencedTables=[{projectId:'forus-analitica-test-datalake',datasetId:'silver',tableId:'ft_cl_planificacion_TB_TOTAL_STOCK_TBX'}];return result;};
 const g=inventoryValidationClient(c,s.file),metadata=()=>g.dataset('silver',{projectId:'forus-analitica-test-datalake'}).table('ft_cl_planificacion_TB_TOTAL_STOCK_TBX').getMetadata();
 await metadata();await g.query(s.o);await metadata();await g.query(s.o);assert.equal(c.calls.length,2);
 revision='two';await metadata();await g.query(s.o);assert.equal(c.calls.length,4);await metadata();await g.query(s.o);assert.equal(c.calls.length,4);
 assert.equal(s.read().tickets.filter(t=>t.phase==='done').length,2);assert.equal(s.read().halted,null);
});


// Windows-only Hybrid ledger regression: retry local replacement, never a query.
test('Hybrid retries a transient Windows rename once without duplicating the ledger change',{skip:process.platform!=='win32'},async()=>{
 const s=hybridSetup(),rename=fs.promises.rename;let attempts=0;
 fs.promises.rename=async(from,to)=>{if(to===s.file&&++attempts<3)throw Object.assign(Error('local sharing conflict'),{code:'EPERM',syscall:'rename'});return rename(from,to);};
 try{await s.ledger.note({event:'single-local-change'});}finally{fs.promises.rename=rename;}
 assert.equal(attempts,3);assert.equal(s.read().audit.filter(x=>x.event==='single-local-change').length,1);assert.equal(s.read().tickets.length,0);assert(!fs.existsSync(s.file+'.lock'));
});
test('Hybrid keeps its exclusive ledger lock while replacement is retried',{skip:process.platform!=='win32'},async()=>{
 const s=hybridSetup(),other=createInventoryValidationLedger(s.file),rename=fs.promises.rename;let attempts=0;
 fs.promises.rename=async(from,to)=>{if(to===s.file&&++attempts===1)throw Object.assign(Error('local sharing conflict'),{code:'EBUSY'});return rename(from,to);};
 try{await Promise.all([s.ledger.note({event:'first-change'}),other.note({event:'second-change'})]);}finally{fs.promises.rename=rename;}
 assert.equal(s.read().audit.length,2);assert.deepEqual(new Set(s.read().audit.map(a=>a.event)),new Set(['first-change','second-change']));assert.equal(s.read().tickets.length,0);
});
test('persistent Hybrid file errors remain errors and preserve prior state',{skip:process.platform!=='win32'},async()=>{
 const s=hybridSetup(),before=s.read(),rename=fs.promises.rename;let attempts=0;
 fs.promises.rename=async(from,to)=>{if(to===s.file){attempts++;throw Object.assign(Error('persistent local permission failure'),{code:'EACCES'});}return rename(from,to);};
 try{await assert.rejects(s.ledger.note({event:'must-not-commit'}),{code:'EACCES'});}finally{fs.promises.rename=rename;}
 assert.equal(attempts,8);assert.deepEqual(s.read(),before);assert(!fs.existsSync(s.file+'.lock'));await s.ledger.note({event:'recovered'});assert.equal(s.read().audit.length,1);
});
test('ordinary Actual and TBX ledger failure handling is unchanged',{skip:process.platform!=='win32'},async()=>{
 for(const s of [setup(),tbxSetup()]){
  const rename=fs.promises.rename;let attempts=0;
  fs.promises.rename=async(from,to)=>{if(to===s.file){attempts++;throw Object.assign(Error('ordinary error'),{code:'EPERM'});}return rename(from,to);};
  try{await assert.rejects(s.ledger.note({event:'unchanged-policy'}),{code:'EPERM'});}finally{fs.promises.rename=rename;}
  assert.equal(attempts,1);assert.equal(s.read().audit.length,0);
 }
});
