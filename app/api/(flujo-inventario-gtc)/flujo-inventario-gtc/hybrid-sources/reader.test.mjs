import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {registerHooks} from 'node:module';
registerHooks({resolve(s,c,next){try{return next(s,c)}catch(error){if(s.startsWith('.')&&c.parentURL){const u=new URL(s+'.ts',c.parentURL);if(existsSync(u))return {url:u.href,shortCircuit:true};}throw error;}}});
const {createHybridInventorySourceReader}=await import('./reader.ts');
const {createHybridInventoryGet}=await import('./handler.ts');
const {capturedSources,context,identity,stock,receipt,digest}=await import('../../../../../components/menus/flujo-inventario-gtc/compartido/planning-hybrid-inventory-sources.fixtures.mjs');
const make=f=>createHybridInventorySourceReader(f.readLedger,f.readText,()=>f.at+1000);
const req=(suffix='')=>new Request('http://localhost/api/flujo-inventario-gtc/hybrid-sources?modelo=hybrid&marca=CATERPILLAR&clase=CALZADO&anio=2026'+suffix);
test('only two completed original readers are replayed, without changing signs, precision, dimensions or the ledger',async()=>{
 const f=capturedSources(),before=structuredClone(f.state),calls=[];
 const reader=createHybridInventorySourceReader(f.readLedger,async file=>{calls.push(file);return f.readText(file);});
 const result=await reader.read(context,identity);
 assert.deepEqual(Object.keys(result.tables),['stock','receipts']);assert.deepEqual(calls.sort(),['captured-receipts.json','captured-stock.json']);
 assert.deepEqual(result.tables.stock.rows,f.rows.stock);assert.deepEqual(result.tables.receipts.rows,f.rows.receipts);
 assert.equal(result.tables.stock.rows[1].STOCK_COST,'-7.000000001');assert.equal(result.tables.stock.rows.length,3);
 assert.equal(result.financialReplacement,false);assert.equal(result.verification,'saved-results-not-live');assert.deepEqual(f.state,before);
});
test('the original SQL and parameters certify December 2025 only for the stock opening dependency',async()=>{
 const f=capturedSources(),r=await make(f).read(context,identity);
 assert.equal(r.tables.stock.capture.parameters.anio_anterior,2025);assert.equal(r.tables.receipts.capture.parameters.primer_anio,2026);
 assert.equal(r.tables.stock.rows[0].ANO,2025);assert(!r.tables.receipts.rows.some(row=>row.ANO===2025));
});
test('Current, TBX, other permissions namespaces and unsupported contexts cannot launch this reader',async()=>{
 const f=capturedSources();let reads=0;const reader=createHybridInventorySourceReader(async()=>{reads++;return f.readLedger();},f.readText);
 for(const model of ['current','tbx'])await assert.rejects(reader.read(context,{...identity,model}),/reservadas/);
 for(const change of [{brand:'__ALL__'},{className:'__ALL__'},{year:2025},{year:2027}])await assert.rejects(reader.read({...context,...change},identity),/reservadas/);
 assert.equal(reads,0);
});
test('closed or exhausted allowances still permit only immutable completed snapshots and do not reserve a budget',async()=>{
 const f=capturedSources();assert(f.state.closed);const before=structuredClone(f.state);
 const result=await make(f).read(context,identity);assert.equal(result.tables.receipts.rows.length,3);assert.deepEqual(f.state,before);
});
test('concurrent loads coalesce and mutations of caller responses cannot modify a cached original',async()=>{
 const f=capturedSources();let reads=0;const reader=createHybridInventorySourceReader(f.readLedger,async file=>{reads++;await Promise.resolve();return f.readText(file);});
 const values=await Promise.all(Array.from({length:6},()=>reader.read(context,identity)));assert.equal(reads,2);
 values[0].tables.stock.rows[0].STOCK_COST='999';assert.notEqual(values[1].tables.stock.rows[0].STOCK_COST,'999');
 assert.notEqual((await reader.read(context,identity)).tables.stock.rows[0].STOCK_COST,'999');assert.equal(reads,2);
});
test('a checksum mismatch has no retry, no replacement and no BigQuery fallback',async()=>{
 const f=capturedSources();f.files.set('captured-stock.json',f.files.get('captured-stock.json')+' ');
 await assert.rejects(make(f).read(context,identity),/captura original cambió/);
 assert.equal(f.state.tickets.length,2);assert.equal(f.state.audit.length,8);
});
test('missing originals, altered SQL, mismatched parameters and absent completion proof remain unavailable',async()=>{
 for(const change of [f=>f.files.delete('captured-stock.json'),f=>f.state.rules[0].sql+=' -- changed',
  f=>f.state.rules[0].parameters.marca='KEDS',f=>f.state.audit=f.state.audit.filter(a=>a.event!=='query-complete'),
  f=>f.state.tickets[0].phase='running']){
  const f=capturedSources();change(f);await assert.rejects(make(f).read(context,identity));
 }
});
test('captured rows from another context cannot be accepted even with a matching capture digest',async()=>{
 for(const rows of [[stock(1,{MARCA_NAME:'KEDS'})],[stock(11,{ANO:2025})],[stock(1,{ANO:2027})]]){
  const f=capturedSources();f.replaceRows('stock',rows);await assert.rejects(make(f).read(context,identity),/Marca|contexto/);
 }
 const f=capturedSources();f.replaceRows('receipts',[receipt(12,{ANO:2025})]);await assert.rejects(make(f).read(context,identity),/contexto/);
});
test('renewing recorded metadata timestamps alone preserves financial data identity and the source capture date',async()=>{
 const f=capturedSources(),reader=make(f),first=await reader.read(context,identity);
 for(const [table,version]of Object.entries(f.state.versions))f.state.audit.push({event:'table-metadata',table,version,at:f.at+500});
 const next=await reader.read(context,identity);assert.equal(next.sourceKey,first.sourceKey);
 assert.notEqual(next.tables.stock.capture.sourceCheckedAt,first.tables.stock.capture.sourceCheckedAt);
 assert.equal(next.tables.stock.capture.capturedAt,first.tables.stock.capture.capturedAt);
});
test('a revision discrepancy is exposed separately from original values and cannot silently certify compatibility',async()=>{
 const f=capturedSources(),reader=make(f),first=await reader.read(context,identity),table=first.tables.stock.table;
 f.state.versions[table]='different-revision';f.state.audit.push({event:'table-metadata',table,version:'different-revision',at:f.at+500});
 const next=await reader.read(context,identity);assert.notEqual(next.sourceKey,first.sourceKey);
 assert.equal(next.tables.stock.revisionState,'conflict-in-record');assert.deepEqual(next.tables.stock.rows,first.tables.stock.rows);
 assert.equal(first.tables.stock.revisionState,'unchanged-in-record');
});
test('a source change during snapshot preparation rejects the obsolete response atomically',async()=>{
 const f=capturedSources();let reads=0;
 const reader=createHybridInventorySourceReader(f.readLedger,async file=>{
  const value=await f.readText(file);if(++reads===1)f.state.versions[Object.keys(f.state.versions)[0]]='changed';return value;
 });
 await assert.rejects(reader.read(context,identity),/obsoleta/);
});
test('server cache keys preserve independent opaque permission contexts',async()=>{
 const f=capturedSources(),reader=make(f),a=await reader.read(context,identity),b=await reader.read(context,{...identity,permissionScope:'another-scope'});
 assert.notEqual(a.sourceKey,b.sourceKey);assert.notEqual(a.identity.permissionScope,b.identity.permissionScope);
 b.tables.stock.rows.length=0;assert.equal((await reader.read(context,identity)).tables.stock.rows.length,3);
});

test('one saved ledger resolves the correct completed captures and caches for each 2026 brand/class',async()=>{
 const first=capturedSources(),second=capturedSources(),other={brand:'ROCKFORD',className:'VESTUARIO',year:2026};
 const renamed=new Map();
 for(const id of ['stock','receipts']){
  const rule=second.state.rules.find(r=>r.endpoint==='tbx:'+id);Object.assign(rule.parameters,{marca:other.brand,clase:other.className});
  const ticket=second.state.tickets.find(t=>t.endpoint==='tbx:'+id),oldId=ticket.id;ticket.id='rockford-'+oldId;ticket.jobId='rockford-'+ticket.jobId;ticket.fingerprint=digest([rule.sql,rule.parameters]);
  for(const a of second.state.audit){
   if(a.event==='validate-sql'&&a.endpoint==='tbx:'+id){a.params={...rule.parameters};a.fingerprint=ticket.fingerprint;}
   if(a.id===oldId){a.id=ticket.id;a.jobId=ticket.jobId;}
   if(a.event==='original-result-captured'&&a.id===ticket.id){
    const original=JSON.parse(second.files.get(a.file));original.jobId=ticket.jobId;
    if(id==='stock')for(const r of original.rows){r.MARCA_NAME=other.brand;r.CLASE_NAME=other.className;}
    const body=JSON.stringify(original);a.file='rockford-'+a.file;a.sha256=digest(body);renamed.set(a.file,body);
   }
  }
 }
 const state={...first.state,rules:[...first.state.rules,...second.state.rules],tickets:[...first.state.tickets,...second.state.tickets],audit:[...first.state.audit,...second.state.audit]};
 const files=new Map([...first.files,...renamed]);let calls=0;
 const reader=createHybridInventorySourceReader(async()=>structuredClone(state),async p=>{calls++;return files.get(p);},()=>first.at+1000);
 const [a,b]=await Promise.all([reader.read(context,identity),reader.read(other,identity)]);
 assert.equal(calls,4);assert.equal(a.tables.stock.rows[0].MARCA_NAME,context.brand);assert.equal(b.tables.stock.rows[0].MARCA_NAME,other.brand);
 assert.notEqual(a.sourceKey,b.sourceKey);await reader.read(context,identity);await reader.read(other,identity);assert.equal(calls,4);
 assert.deepEqual(first.state.tickets.map(t=>t.jobId),['job-stock','job-receipts']);
});

test('a valid new context with no approved complete capture stays unavailable without issuing any query',async()=>{
 const f=capturedSources();await assert.rejects(make(f).read({...context,brand:'KEDS'},identity),e=>e.status===424&&e.message.includes('captura original'));
 let called=0;const get=createHybridInventoryGet(async()=>({user:{},status:200,error:null}),()=>identity.permissionScope,async(...args)=>{called++;return make(f).read(...args);},()=>true);
 const response=await get(new Request(req().url.replace('CATERPILLAR','KEDS')));assert.equal(response.status,424);assert.equal(called,1);
});
test('the route authorizes the existing corporate and brand scope before accessing any saved record',async()=>{
 let reads=0;const get=createHybridInventoryGet(async()=>({user:null,status:403,error:'forbidden'}),()=>identity.permissionScope,async()=>{reads++;},()=>true);
 const result=await get(req());assert.equal(result.status,403);assert.equal(reads,0);assert.equal(result.headers.get('cache-control'),'private, no-store');
});
test('the route rejects other models, unsupported contexts, extra dimensions and duplicate parameters without reading sources',async()=>{
 const f=capturedSources();let reads=0;const get=createHybridInventoryGet(async()=>({user:{},status:200,error:null}),()=>identity.permissionScope,
  async(...args)=>{reads++;return make(f).read(...args);},()=>true);
 for(const request of [new Request(req().url.replace('modelo=hybrid','modelo=current')),new Request(req().url.replace('modelo=hybrid','modelo=tbx')),
  new Request(req().url.replace('CATERPILLAR','__ALL__')),req('&genero=MUJER'),req('&modelo=hybrid')])assert.equal((await get(request)).status,400);
 assert.equal(reads,0);const result=await get(req());assert.equal(result.status,200);assert.equal((await result.json()).identity.model,'hybrid');assert.equal(reads,1);
});
test('production-disabled access and absent files never activate another reader or expose storage paths',async()=>{
 const disabled=createHybridInventoryGet(async()=>({user:{},status:200,error:null}),()=>identity.permissionScope,async()=>{throw Error('should not read');},()=>false);
 assert.equal((await disabled(req())).status,404);
 const error=createHybridInventoryGet(async()=>({user:{},status:200,error:null}),()=>identity.permissionScope,async()=>{throw Error('C:/private/ledger.json');},()=>true);
 const result=await error(req());assert.equal(result.status,424);assert(!(await result.text()).includes('private/ledger'));
 const route=readFileSync(new URL('./route.ts',import.meta.url),'utf8'),reader=readFileSync(new URL('./reader.ts',import.meta.url),'utf8');
 assert(!/new BigQuery|createQueryJob|\.query\(|getMetadata\(/.test(route+reader));
});
