import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {registerHooks} from 'node:module';
const root=new URL('../../../../',import.meta.url);
registerHooks({resolve(s,c,next){try{return next(s,c)}catch(e){const u=s.startsWith('@/')?new URL(s.slice(2)+'.ts',root):s.startsWith('.')&&c.parentURL?new URL(s+'.ts',c.parentURL):null;if(u&&existsSync(u))return{url:u.href,shortCircuit:true};throw e;}}});
const {f,capture,source,stocks,q,money}=await import('./planning-hybrid-stocks.fixtures.mjs');
const {deriveHybridReceiptSnapshot}=await import('./planning-hybrid-receipts.ts');
const {deriveHybridStockSnapshot}=await import('./planning-hybrid-stocks.ts');
const {hybridInventoryAvailability,hybridInventoryContextSupported,hybridInventorySourceKey,validateHybridInventorySources}=await import('./planning-hybrid-inventory-sources.ts');
const {hybridPilotPolicy}=await import('./planning-hybrid-compatibility.ts');
const {buildObservedPlanningSnapshot}=await import('../../../../app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/history/observed-reader.ts');
const {capturedSources,context:pilot,identity,receipt}=await import('./planning-hybrid-inventory-sources.fixtures.mjs');
const {createHybridInventorySourceReader}=await import('../../../../app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/hybrid-sources/reader.ts');
const audit=JSON.parse(readFileSync(new URL('./planning-hybrid-contexts.fixture.json',import.meta.url),'utf8'));
// Controlled originals test generalization only; never label renamed fixtures as real brand finance.
function controlled(context){
 const b=structuredClone(f.s);b.brand=context.brand;b.className=context.className;
 for(const x of [b.study.input.context,b.study.reconstruction.context,b.study.input.composition.context]){x.brand=b.brand;x.className=b.className;}
 const s=source(),stock=stocks();for(const v of [s,stock]){v.context={...context};Object.assign(v.table.capture.parameters,{marca:b.brand,clase:b.className});}
 for(const r of stock.table.rows){r.MARCA_NAME=b.brand;r.CLASE_NAME=b.className;}
 return{b,s,stock,history:structuredClone(capture.c.input.history)};
}
function bundleFromAudit(a){return{context:a.context,tables:{stock:{revisionState:'unchanged-in-record',rows:a.stockRows},receipts:{revisionState:'unchanged-in-record',rows:a.receiptRows}}};}
function checkContinuity(s){for(const r of s.study.reconstruction.rows){
 assert.equal(q(r.opening,9)+q(r.receipts,9)+q(r.adjustments,9)-q(r.observedCost,9),q(r.closing,9));
 if(r.month>1)assert.equal(r.opening,s.study.reconstruction.rows.find(p=>p.groupId===r.groupId&&p.month===r.month-1).closing);
}}
test('2026 contexts and effective cache identities are dynamic, including brand, class and permissions',()=>{
 const contexts=[pilot,...audit.contexts.map(a=>a.context)];assert(contexts.every(hybridInventoryContextSupported));
 const keys=contexts.map(c=>hybridInventorySourceKey(identity,c));assert.equal(new Set(keys).size,3);
 assert.notEqual(keys[1],hybridInventorySourceKey({...identity,permissionScope:'other'},contexts[1]));
 for(const c of [{...pilot,year:2025},{...pilot,year:2027},{...pilot,brand:'__ALL__'},{...pilot,className:''}])assert(!hybridInventoryContextSupported(c));
 for(const model of ['current','tbx'])assert.throws(()=>hybridInventorySourceKey({...identity,model},pilot));
});
test('approved exceptions and 11 CLP materiality are restricted to CATERPILLAR/CALZADO/2026',()=>{
 for(const a of audit.contexts)for(let m=1;m<=12;m++)assert.deepEqual(hybridPilotPolicy(a.context,m),{originalOnly:false,scale:false,materialityClp:0});
 assert.equal(hybridPilotPolicy({...pilot,className:'VESTUARIO'},1).materialityClp,0);
 for(const m of [1,2,5])assert.equal(hybridPilotPolicy(pilot,m).materialityClp,11);
 for(const m of [4,7,8,9])assert(hybridPilotPolicy(pilot,m).originalOnly);
});
for(const a of audit.contexts){
 test(a.context.brand+' saved audits distinguish real monthly coverage, nulls, zeroes and possible scale',()=>{
  const b=bundleFromAudit(a),old=structuredClone(a),controls=new Map();
  for(const r of a.original.financial.filter(r=>r.year===2026))controls.set(r.month,(controls.get(r.month)??0)+r.receipts);
  for(let m=1;m<=12;m++){
   const v=hybridInventoryAvailability(b,'receipts',2026,m,{},controls.get(m));
   if(m<=8){assert(v.sourceRows>0);assert.equal(v.money.nulls,0);}else assert.equal(v.state,'absent');
   assert.equal(hybridInventoryAvailability(b,'stock',2026,m).state,m<=8?'available':'absent');
  }
  assert.equal(hybridInventoryAvailability(b,'stock',2025,12).state,'available');
  assert.equal(hybridInventoryAvailability(b,'receipts',2026,7,{},controls.get(7)).state,'possible-scale');
  assert.equal(hybridInventoryAvailability(b,'receipts',2026,8,{},controls.get(8)).state,a.context.brand==='KEDS'?'available':'possible-scale');
  assert.deepEqual(a,old);
 });
 test(a.context.brand+' real Original audit constraints remain enforced; no clipping of negative historical weights',()=>{
  const b=buildObservedPlanningSnapshot(a.original,Date.parse(a.original.fetchedAt)+1000);
  assert.equal(b.study.reconstruction.status,'invalid-input');assert(b.study.reconstruction.issues.some(i=>i.code==='invalid-composition'&&i.message.includes('Negative net historical weight')));
  const s=source();s.context={...a.context};s.table.rows=a.receiptRows;
  assert.throws(()=>deriveHybridReceiptSnapshot(b,s,Date.parse(b.checkedAt),[]));
 });
 test(a.context.brand+' audit aggregates cannot impersonate a complete original reader capture by location',async()=>{
  const captured=capturedSources(),b=await createHybridInventorySourceReader(captured.readLedger,captured.readText).read(pilot,identity);
  b.context={...a.context};for(const t of Object.values(b.tables))Object.assign(t.capture.parameters,{marca:a.context.brand,clase:a.context.className});
  b.tables.stock.rows=a.stockRows;b.tables.receipts.rows=a.receiptRows;
  assert.throws(()=>validateHybridInventorySources(b,a.context,identity),/contrato/);
 });
 test(a.context.brand+' controlled original preparation accepts compatible direct months dynamically and keeps original commercial inputs',()=>{
  const {b,s,stock,history}=controlled(a.context),before=structuredClone(b);
  // Remove the context-specific trial restrictions without changing any tested formula or budget.
  const months=[4,7,8,9],perType=b.study.reconstruction.rows.filter(r=>months.includes(r.month));
  s.table.rows=perType.map(r=>receipt(r.month,{GENERO_NAME:r.gender,TIPO_NAME:r.type,receipts_original_unit:money(q(r.receipts,9),3)}));
  const n=deriveHybridReceiptSnapshot(b,s,f.now,history);for(const m of months)assert(n.hybridReceipts.decisions.find(d=>d.month===m).accepted);
  const p=deriveHybridStockSnapshot(n,stock,f.now);checkContinuity(p);
  for(const k of ['commercial','commercialBusinesses','commercialReference','sources'])assert.deepEqual(p[k],b[k]);
  assert.deepEqual(b,before);assert(p.hybridStocks.decisions.some(d=>d.direct!==null));
 });
 test(a.context.brand+' does not inherit even a 1 CLP positive materiality allowance',()=>{
  const {b,s,history}=controlled(a.context),month=b.study.input.months[0];
  s.table.rows=[receipt(1,{GENERO_NAME:'MUJER',TIPO_NAME:'BOTIN',receipts_original_unit:money(q(month.receipts,9)+q('1',3),3)})];
  const n=deriveHybridReceiptSnapshot(b,s,f.now,history),d=n.hybridReceipts.decisions[0];assert(!d.accepted);assert(!d.materialityAccepted);
  assert.deepEqual(n.study.reconstruction.rows.filter(r=>r.month===1),b.study.reconstruction.rows.filter(r=>r.month===1));
 });
}
test('a backed zero receipt differs from absent, null, partial and malformed financial evidence',()=>{
 const {b,s,history}=controlled({brand:'KEDS',className:'CALZADO',year:2026});
 s.table.rows=[receipt(1,{receipts_original_unit:'0',zero_cost_rows:1}),receipt(2,{receipts_original_unit:null,known_cost_rows:0,null_cost_rows:1}),
  receipt(3,{source_rows:2,known_cost_rows:1,null_cost_rows:1,receipts_original_unit:'100'}),receipt(4,{source_rows:'bad'})];
 const n=deriveHybridReceiptSnapshot(b,s,f.now,history),d=n.hybridReceipts.decisions;
 assert(d[0].accepted);assert(d[0].backedZero);assert.equal(d[0].direct[JSON.stringify(['MUJER','BOTIN'])],'0');
 assert.equal(d[1].availability,'null');assert(!d[1].accepted);assert.equal(d[2].availability,'partial');assert(!d[2].accepted);
 assert.equal(d[3].availability,'incompatible');assert(!d[3].accepted);assert.equal(d[4].availability,'absent');assert(!d[4].backedZero);checkContinuity(n);
});
test('receipt capture parameters must match the effective original context and 2026 historical scope',()=>{
 for(const [k,v]of Object.entries({marca:'CATERPILLAR',clase:'VESTUARIO',anio:2027,primer_anio:2025})){
  const {b,s,history}=controlled({brand:'KEDS',className:'CALZADO',year:2026});s.table.capture.parameters[k]=v;
  assert.throws(()=>deriveHybridReceiptSnapshot(b,s,f.now,history),/Origen/);
 }
});
test('a compatible new September closing is discovered from data; future forecast months stay outside the historical frame',()=>{
 const {b,s,stock,history}=controlled({brand:'KEDS',className:'CALZADO',year:2026}),n=deriveHybridReceiptSnapshot(b,s,f.now,history);
 const r=stock.table.rows.find(r=>Number(r.ANO)===2026&&Number(r.MES)===8&&r.GENERO_NAME==='MUJER'&&r.TIPO_NAME==='BOTIN');
 stock.table.rows.push({...r,MES:9},{...r,MES:10});
 const p=deriveHybridStockSnapshot(n,stock,f.now),d=p.hybridStocks.decisions.find(d=>d.year===2026&&d.month===9&&d.groupId===JSON.stringify(['MUJER','BOTIN']));
 assert.notEqual(d.direct,null);assert.equal(p.study.reconstruction.rows.find(r=>r.month===9&&r.groupId===d.groupId).closing,d.direct);
 assert(!p.hybridStocks.decisions.some(d=>d.year===2026&&d.month===10));checkContinuity(p);
});
test('stock null, backed zero and unclassified evidence retain separate decisions without invented groups',()=>{
 const {b,s,stock,history}=controlled({brand:'KEDS',className:'CALZADO',year:2026}),n=deriveHybridReceiptSnapshot(b,s,f.now,history);
 const r=stock.table.rows.find(r=>Number(r.ANO)===2026&&Number(r.MES)===1&&r.GENERO_NAME==='MUJER'&&r.TIPO_NAME==='BOTIN');
 r.STOCK_COST='0';const r2=stock.table.rows.find(r=>Number(r.ANO)===2026&&Number(r.MES)===2&&r.GENERO_NAME==='MUJER'&&r.TIPO_NAME==='BOTIN');r2.STOCK_COST=null;
 stock.table.rows.push({...r,TIPO_NAME:'UNKNOWN',STOCK_COST:'10'});
 const p=deriveHybridStockSnapshot(n,stock,f.now),id=JSON.stringify(['MUJER','BOTIN']),d=p.hybridStocks.decisions;
 assert.equal(d.find(d=>d.year===2026&&d.month===1&&d.groupId===id).backedZero,true);
 assert.equal(d.find(d=>d.year===2026&&d.month===2&&d.groupId===id).availability,'null');
 assert.equal(d.find(d=>d.groupId===JSON.stringify(['MUJER','UNKNOWN'])).availability,'incompatible');
 assert(!p.study.input.composition.groups.some(g=>g.type==='UNKNOWN'));checkContinuity(p);
});
