import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
registerHooks({resolve(s,c,next){try{return next(s,c);}catch(error){if(s.startsWith('.')&&c.parentURL)for(const ext of ['.ts','.tsx']){const u=new URL(s+ext,c.parentURL);if(existsSync(u))return{url:u.href,shortCircuit:true};}throw error;}}});
const {createTbxPresentation}=await import('./planning-tbx-presentation.ts');
const {TBX_TABLES}=await import('./planning-tbx-model.ts');
const {adaptTbxAccountingView,tbxAccountingCommercialMonths,TBX_ACCOUNTING_CONTRACT,TBX_ROYALTY_TABLE,tbxAccountingSnapshotPayload}=await import('./planning-tbx-accounting.ts');
const {attachTbxAccountingSnapshot}=await import('../../../../app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/tbx/accounting-snapshot.ts');
const {captureTbxFinancialOriginals}=await import('./planning-tbx-originals.ts');
const all='__GTC_ALL__',now=Date.now();
const context={brand:'CATERPILLAR',className:'CALZADO',year:2026};
const scope={...context,gender:all,type:all,collection:all};
function bundle(){return {schemaVersion:1,model:'tbx',identity:{model:'tbx',permissionScope:'approved-reader'},context,sourceKey:'unchanged-financial-key',
 checkedAt:new Date(now).toISOString(),fetchedAt:new Date(now).toISOString(),expiresAt:new Date(now+300000).toISOString(),
 tables:{stock:{table:TBX_TABLES.stock,revision:'stock-r1',rows:[]},receipts:{table:TBX_TABLES.receipts,revision:'receipt-r1',rows:[]},commercial:{table:TBX_TABLES.commercial,revision:'commercial-r1',rows:Array.from({length:8},(_,i)=>({ANO:2026,MES:i+1,GENERO_ID:102,GENERO_NAME:'MUJER',TIPO_NAME:'BOTIN',COLECCION_NAME:'INVIERNO-2026',CANAL_NAME:'BRICK & LIFE',source_rows:1,known_sales_rows:1,known_cost_rows:i===7?0:1,known_unit_rows:1,sales_original_unit:'100000000',cost_original_unit:i===7?null:'40000000',units_original:1}))}},
 unitPolicy:'unconfirmed-original-units',stockPolicy:'unconfirmed-snapshot-no-sum',capabilities:{read:true,edit:false,project:false,applyFinancial:false},stats:[]};}
function snapshot(b){const s={source:'bigquery',model:'tbx',contract:TBX_ACCOUNTING_CONTRACT,context:{...b.context},commercialRevision:b.tables.commercial.revision,commercialMonths:tbxAccountingCommercialMonths(b),table:TBX_ROYALTY_TABLE,jobId:'authorized-job',sqlSha256:'approved-sql',extractedAt:new Date(now).toISOString(),rows:Array.from({length:6},(_,i)=>({ANO:'2026',MES:String(i+1),source_rows:'1',known_royalty_rows:'1',null_royalty_rows:'0',zero_royalty_rows:'0',negative_royalty_rows:'0',royalty_original:'10000000'}))};s.cacheVersion=createHash('sha256').update(JSON.stringify(tbxAccountingSnapshotPayload(s))).digest('hex');return s;}
function adapt(b,snapshotChange,selection=scope){b.accountingRoyalty=snapshot(b);snapshotChange?.(b.accountingRoyalty);const original=createTbxPresentation(b,()=>now).read(selection);return {original,view:adaptTbxAccountingView(original,b,()=>now)};}
const cell=(v,m=1)=>v.rows.find(r=>r.id==='accounting-margin').cells[m-1];

test('existing accounting row uses sales minus total cost minus royalty, without inventing another engine',()=>{
 const b=bundle(),{view}=adapt(b),c=cell(view);assert.equal(c.value,50);assert.equal(c.accountingBasis.amount.originalAmount,'50000000');
 assert.equal(c.accountingBasis.amount.normalizedExact,'50');assert.equal(c.accountingBasis.royalty.originalAmount,'10000000');assert.equal(c.availability,'provisional');
 assert.match(c.provenance,/ROYALTY_TBX/);assert.match(c.provenance,/compatibilidad monetaria/);assert.match(c.provenance,/authorized-job/);
});
test('July through December remain pending instead of using projected values or zero royalties',()=>{
 const {view}=adapt(bundle());for(let m=7;m<=12;m++){assert.equal(cell(view,m).value,null);assert.match(cell(view,m).provenance,/sin registros/);}
});
test('explicit zero royalty remains usable, unlike a missing month',()=>{
 const {view}=adapt(bundle(),s=>{s.rows[0].royalty_original='0';s.rows[0].zero_royalty_rows='1';});assert.equal(cell(view).value,60);assert.equal(cell(view,7).value,null);
});
test('negative original royalty preserves its sign',()=>{
 const {view}=adapt(bundle(),s=>{s.rows[0].royalty_original='-10000000';s.rows[0].negative_royalty_rows='1';});assert.equal(cell(view).value,70);assert.equal(cell(view).accountingBasis.royalty.originalAmount,'-10000000');
});
for(const mode of ['null','partial'])test(mode+' royalty cannot fabricate an accounting margin',()=>{
 const {view}=adapt(bundle(),s=>{if(mode==='null'){s.rows[0].royalty_original=null;s.rows[0].known_royalty_rows='0';s.rows[0].null_royalty_rows='1';}else{s.rows[0].source_rows='2';s.rows[0].null_royalty_rows='1';}});assert.equal(cell(view).value,null);
});
test('H1 uses the ratio of monetary sums; H2 and annual require all months',()=>{
 const b=bundle();b.tables.commercial.rows[1].sales_original_unit='900000000';b.tables.commercial.rows[1].cost_original_unit='800000000';
 const {view}=adapt(b);const row=view.rows.find(r=>r.id==='accounting-margin');assert.equal(row.periodCells[1].value,340/1400*100);
 assert.notEqual(row.periodCells[1].value,(50*5+10)/6);assert.equal(row.periodCells[2].value,null);assert.equal(row.periodCells.year.value,null);
});
test('General overlay leaves unrelated rows unchanged and GMROI pending without stock',()=>{
 const b=bundle(),{original,view}=adapt(b);for(const row of original.rows)if(!['accounting-margin','gmroi'].includes(row.id))assert.equal(view.rows.find(r=>r.id===row.id),row);
 assert.equal(view.indicator('gmroi',{kind:'month',year:2026,month:1}).value,original.indicator('gmroi',{kind:'month',year:2026,month:1}).value);
 assert.equal(view.indicator('accounting-margin',{kind:'month',year:2026,month:1}).value,50);
});
for(const selection of [{...scope,gender:'"MUJER"'},{...scope,gender:'"MUJER"',type:'"BOTIN"'}])test('Gender and Type retain their original view unchanged: '+selection.type,()=>{
 const {original,view}=adapt(bundle(),undefined,selection);assert.equal(view,original);
});
for(const key of ['year','brand','className'])test('snapshot of a different context does not supply a margin: '+key,()=>{
 const {view}=adapt(bundle(),s=>{s.context[key]=key==='year'?2025:'OTHER';});assert.equal(cell(view).value,null);
});
test('financial content changes are detected even if a revision is incorrectly retained',()=>{
 const b=bundle();b.accountingRoyalty=snapshot(b);b.tables.commercial.rows[0].sales_original_unit='200000000';
 const original=createTbxPresentation(b,()=>now).read(scope),view=adaptTbxAccountingView(original,b,()=>now);assert.equal(cell(view).value,null);
});
test('another commercial revision cannot reuse the snapshot',()=>{
 const b=bundle();b.accountingRoyalty=snapshot(b);b.tables.commercial.revision='changed';const view=createTbxPresentation(b,()=>now).read(scope);
 assert.equal(cell(adaptTbxAccountingView(view,b,()=>now)).value,null);
});
test('original expiry blocks the supplemental margin',()=>{
 const b=bundle(),{view}=adapt(b);const expired=adaptTbxAccountingView(view,{...b,expiresAt:new Date(now-1).toISOString()},()=>now);assert.equal(cell(expired).value,null);
});
test('renewing only the lease preserves inputs and accounting amounts',()=>{
 const b=bundle(),{view}=adapt(b);const renewed=adaptTbxAccountingView(view,{...b,checkedAt:new Date(now+1).toISOString(),expiresAt:new Date(now+600000).toISOString()},()=>now);
 assert.equal(cell(view).value,cell(renewed).value);assert.equal(b.sourceKey,'unchanged-financial-key');
});
test('snapshot attachment is read-only and preserves the financial identity',async()=>{
 const b=bundle(),s=snapshot(b);let reads=0;const saved=await attachTbxAccountingSnapshot(b,{get:async()=>{reads++;return {version:s.cacheVersion,body:s};}});
 assert.equal(reads,1);assert.equal(saved.tables,b.tables);assert.equal(saved.sourceKey,b.sourceKey);assert.equal(saved.identity,b.identity);
 const before=await captureTbxFinancialOriginals(b,()=>now),after=await captureTbxFinancialOriginals(saved,()=>now);assert.equal(before.source.financialIdentity,after.source.financialIdentity);
});
test('missing or corrupted cache never blocks the existing TBX package',async()=>{
 const b=bundle();assert.equal(await attachTbxAccountingSnapshot(b,{get:async()=>undefined}),b);
 const s=snapshot(b);s.rows[0].royalty_original='999999999';assert.equal(await attachTbxAccountingSnapshot(b,{get:async()=>({version:s.cacheVersion,body:s})}),b);
 assert.equal(await attachTbxAccountingSnapshot(b,{get:async()=>{throw Error('disk');}}),b);
});
test('a duplicate royalty month is rejected, never double counted',()=>{
 const {view}=adapt(bundle(),s=>s.rows.push({...s.rows[0]}));assert.equal(cell(view).value,null);
});

test('attaching the read-only royalty after a session exists preserves its applied and draft objects',async()=>{
 const {createPlanningRuntimeRegistry}=await import('./planning-scenario-runtime.ts');
 const b=bundle(),registry=createPlanningRuntimeRegistry(undefined,{model:'current',permissionScope:b.identity.permissionScope},undefined,()=>now);
 const first=await registry.prepareTbxOriginals(b),entry=registry.prepareTbxEditor(first,30);
 const applied=entry.session.applied,draft=entry.session.draft;
 const s=snapshot(b),renewed={...b,accountingRoyalty:s,checkedAt:new Date(now+1).toISOString(),expiresAt:new Date(now+600000).toISOString()};
 const next=await registry.prepareTbxOriginals(renewed);assert.equal(next,first);
 assert.equal(registry.prepareTbxEditor(next,30),entry);assert.equal(entry.session.applied,applied);assert.equal(entry.session.draft,draft);
 registry.dispose();
});
