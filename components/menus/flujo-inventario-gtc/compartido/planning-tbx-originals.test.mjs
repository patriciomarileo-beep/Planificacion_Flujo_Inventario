import test from'node:test';import assert from'node:assert/strict';import{registerHooks}from'node:module';import{existsSync,readFileSync}from'node:fs';
registerHooks({resolve(s,c,next){try{return next(s,c);}catch(error){if(s.startsWith('.')&&c.parentURL){for(const ext of['.ts','.tsx']){const u=new URL(s+ext,c.parentURL);if(existsSync(u))return{url:u.href,shortCircuit:true};}}if(s.startsWith('@/')){const u=new URL('../../../../'+s.slice(2)+'.ts',import.meta.url);if(existsSync(u))return{url:u.href,shortCircuit:true};}throw error;}}});


const {createTbxPresentation}=await import('./planning-tbx-presentation.ts');
const {createPlanningRuntimeRegistry}=await import('./planning-scenario-runtime.ts');
const {captureTbxFinancialOriginals,bindTbxFinancialOriginals}=await import('./planning-tbx-originals.ts');
const {freezeScenario}=await import('./planning-scenario-model.ts');
const {TBX_TABLES,TBX_COMMERCIAL_REFERENCE_CONTRACT}=await import('./planning-tbx-model.ts');
const all='__GTC_ALL__',now=Date.now(),context={brand:'CATERPILLAR',className:'CALZADO',year:2026};
const scope={...context,collection:all,gender:all,type:all},woman={...scope,gender:'"MUJER"'},botin={...woman,type:'"BOTIN"'};
const identity={model:'tbx',permissionScope:'permission-a'};
function bundle(){
 const commercial=[],stock=[],receipts=[];
 for(const [gender,type,base] of [['MUJER','BOTIN',100000000],['MUJER','ZAPATILLA',200000000],['HOMBRE','BOTIN',300000000]]){
  const d={GENERO_ID:gender==='MUJER'?102:101,GENERO_NAME:gender,TIPO_NAME:type,COLECCION_NAME:'INVIERNO'};
  for(const year of [2025,2026])for(let month=1;month<=(year===2025?12:8);month++)commercial.push({...d,ANO:year,MES:month,CANAL_NAME:'BRICK & LIFE',source_rows:1,known_sales_rows:1,known_cost_rows:year===2026&&month===8?0:1,known_unit_rows:0,sales_original_unit:String(base*(year===2026?1.2:1)),cost_original_unit:year===2026&&month===8?null:String(base*(year===2026?.48:.4)),units_original:null});
  for(const [year,months] of [[2025,[12]],[2026,[1,2,3,4,5,6,7,8]]])for(const month of months)stock.push({...d,ANO:year,MES:month,TIENDA_NAME:'A',STOCK_COST:String(base),STOCK_UNIT:1});
  for(let month=1;month<=8;month++)receipts.push({...d,ANO:2026,MES:month,source_rows:1,known_cost_rows:1,known_unit_rows:1,receipts_original_unit:String(base/10),units_original:1});
 }
 return {schemaVersion:1,model:'tbx',identity,context,sourceKey:'r1',checkedAt:new Date(now).toISOString(),fetchedAt:new Date(now).toISOString(),expiresAt:new Date(now+300000).toISOString(),commercialReference:{contract:TBX_COMMERCIAL_REFERENCE_CONTRACT,year:2025,revision:'commercial-r1',extraction:'complete-context'},tables:{commercial:{table:TBX_TABLES.commercial,revision:'commercial-r1',rows:commercial},stock:{table:TBX_TABLES.stock,revision:'stock-r1',rows:stock},receipts:{table:TBX_TABLES.receipts,revision:'receipts-r1',rows:receipts}},unitPolicy:'unconfirmed-original-units',stockPolicy:'unconfirmed-snapshot-no-sum',capabilities:{read:true,edit:false,project:false,applyFinancial:false},stats:[]};
}

const registry=(clock=()=>now,permissionScope=identity.permissionScope)=>createPlanningRuntimeRegistry(undefined,{model:'current',permissionScope},undefined,clock);
const req=month=>({kind:'month',year:2026,month});
test('direct originals retain immutable raw rows, null cost, signs, units, source revisions and unclassified history',async()=>{
 const b=bundle();b.tables.stock.rows.push({...b.tables.stock.rows[0],GENERO_NAME:null,TIPO_NAME:null,STOCK_COST:'-12345'});
 const before=JSON.stringify(b),r=registry(),e=await r.prepareTbxOriginals(b);
 assert.deepEqual(e.source.direct,b);assert.equal(e.source.revisions.commercial,b.tables.commercial.revision);assert.equal(e.source.identity.model,'tbx');
 assert.equal(e.source.unattributedRowIndices.stock.length,1);assert.equal(e.source.direct.tables.commercial.rows.find(r=>r.ANO===2026&&r.MES===8).cost_original_unit,null);
 assert.equal(Object.isFrozen(e.source.direct.tables.stock.rows.at(-1)),true);assert.throws(()=>e.source.direct.tables.stock.rows[0].STOCK_COST='7',TypeError);
 assert.equal(JSON.stringify(b),before);assert.equal(e.source.historical.capabilities.compatibleClosing,false);assert.equal(e.source.historical.capabilities.completeAdjustments,false);
 assert.deepEqual(e.source.capabilities,{read:true,prepareOriginals:true,edit:false,applyFinancial:false});
});
test('prepared originals exactly reproduce all rows, periods and original provenance at three levels and every target',async()=>{
 const b=bundle(),before=JSON.stringify(b),e=await registry().prepareTbxOriginals(b),presentation=createTbxPresentation(b,()=>now);
 for(const selection of [scope,woman,botin])for(const days of [30,60,90,120]){
  const p=e.read(selection,days),v=presentation.read(selection,days);assert.deepEqual(p.rows,v.rows);assert.equal(p.targetDays,days);assert.equal(p.months.length,12);
  for(const row of v.rows)for(let i=0;i<12;i++){assert.deepEqual(p.months[i].cells[row.id],row.cells[i]);const financialInput=p.months[i].inputs[row.id];assert.equal(financialInput.value,row.cells[i].monetary?.validation==='incompatible-scale'?null:row.cells[i].value??null);}
  assert.deepEqual(p.inventoryProjection,presentation.inventoryProjection(selection,days));assert.deepEqual(p.commercialHorizon,presentation.auxiliaryCommercialHorizon(selection,days));assert.deepEqual(p.reconciliation,presentation.commercialReconciliation());
  assert.equal(p.editable,false);assert.equal(p.interlevelState,'independent-unreconciled');assert.equal(p.accountingState,'pending-independent-component');
 }
 assert.equal(JSON.stringify(b),before);
});
test('history, nulls, incompatible scale, residue, estimates, projected needs and zero assumptions remain distinct',async()=>{
 const e=await registry().prepareTbxOriginals(bundle()),p=e.read(botin,120);
 assert.equal(p.months[0].inputs.sales.basis,'observed');assert.equal(p.months[0].inputs.adjustments.basis,'calculated');
 assert.equal(p.months[6].inputs.receipts.basis,'incompatible');assert.equal(p.months[6].inputs.receipts.value,null);assert.notEqual(p.months[6].cells.receipts.value,null);
 assert.equal(p.months[7].inputs.sales.basis,'observed');assert.equal(p.months[7].inputs.cost.basis,'estimated');assert.equal(p.months[7].cells.cost.monetary.originalAmount,null);
 assert.equal(p.months[8].inputs.sales.basis,'projected');assert.equal(p.months[8].inputs.receipts.basis,'projected');assert.equal(p.months[8].inputs.adjustments.basis,'assumed');assert.equal(p.months[8].inputs.adjustments.value,0);
 assert.equal(e.read(scope,30).months[0].inputs['accounting-margin'].value,null);assert.notEqual(p.months[0].inputs.sales.value,null);
});
test('a Worker-transferable packet contains actual prepared data, not adapters, fabricated snapshots or sessions',async()=>{
 const e=await registry().prepareTbxOriginals(bundle()),packet=e.packet([scope,woman,botin],90),clone=structuredClone(packet);
 assert.deepEqual(clone,packet);assert.equal(clone.scopes[2].planningScope.kind,'type');assert.equal(clone.scopes[2].planningScope.type,'BOTIN');assert.equal(clone.scopes[2].targetDays,90);
 assert.equal('snapshot' in clone.source,false);assert.equal('commercial' in clone.source,false);assert.equal('session' in e,false);assert.equal('draft' in e,false);
 assert.equal(clone.scopes[2].commercialHorizon.year,2027);assert(Object.isFrozen(packet.scopes[2].months[0].cells.sales));
});
test('renewing freshness, job stats and row order reuses financial identity, prepared scopes and the same presentation',async()=>{
 let clock=now;const r=registry(()=>clock),b=bundle(),first=await r.prepareTbxOriginals(b),original=first.source,p=first.read(botin,120),view=first.presentation.read(botin,120);
 clock+=300001;assert.throws(()=>first.read(botin,120),/vencidos/);
 const renewed=structuredClone(b);renewed.checkedAt=new Date(clock).toISOString();renewed.fetchedAt=renewed.checkedAt;renewed.expiresAt=new Date(clock+300000).toISOString();renewed.stats=[{id:'stock',jobId:'a-new-job',estimatedBytes:2,processedBytes:3,billedBytes:4,cacheHit:false}];Object.values(renewed.tables).forEach(t=>t.rows.reverse());
 const second=await r.prepareTbxOriginals(renewed);assert.equal(second,first);assert.equal(second.source,original);assert.equal(second.read(botin,120),p);assert.equal(second.presentation.read(botin,120),view);assert.equal(second.validity().checkedAt,renewed.checkedAt);
 assert.equal(second.packet([botin],120).validity.expiresAt,renewed.expiresAt);
});
test('financial mutation with the same incorrect revision is detected; the previous immutable original remains intact',async()=>{
 const b=bundle(),r=registry(),old=await r.prepareTbxOriginals(b),p=old.read(botin,30),value=p.months[0].inputs.sales.value;
 b.tables.commercial.rows.find(r=>r.ANO===2026&&r.MES===1&&r.GENERO_NAME==='MUJER'&&r.TIPO_NAME==='BOTIN').sales_original_unit='999000000';
 const next=await r.prepareTbxOriginals(b);assert.notEqual(next.source.financialIdentity,old.source.financialIdentity);assert.equal(p.months[0].inputs.sales.value,value);assert.throws(()=>old.read(botin,30),/cambiaron/);assert.equal(next.read(botin,30).months[0].inputs.sales.value,999);
});
test('a real financial revision changes identity independently of equal monetary values',async()=>{
 const b=bundle(),r=registry(),a=await r.prepareTbxOriginals(b),other=structuredClone(b);other.tables.stock.revision='stock-r2';const z=await r.prepareTbxOriginals(other);
 assert.notEqual(z.source.financialIdentity,a.source.financialIdentity);assert.deepEqual(z.read(botin,30).rows.map(r=>r.cells.map(c=>c.value)),createTbxPresentation(b,()=>now).read(botin,30).rows.map(r=>r.cells.map(c=>c.value)));
 assert.throws(()=>a.presentation.read(botin,30),/cambiaron/);
});
test('immutable sources coalesce and repeated scope reads do not recapture originals or initialize an editor',async()=>{
 const b=freezeScenario(bundle()),r=registry(),entries=await Promise.all([r.prepareTbxOriginals(b),r.prepareTbxOriginals(b),r.prepareTbxOriginals(b)]);
 assert(entries.every(e=>e===entries[0]));const e=entries[0],p=e.read(botin,30);for(let i=0;i<20;i++)assert.equal(e.read(botin,30),p);
 assert.equal(r.financialOriginalStats().captures,1);assert.equal(e.stats().preparedScopes,1);assert.equal(r.stats().attempts,0);assert.equal(r.inspect().length,0);
});
test('a shallow frozen source with mutable rows never hides a changed financial amount',async()=>{
 const b=Object.freeze(bundle()),r=registry(),a=await r.prepareTbxOriginals(b);b.tables.stock.rows[0].STOCK_COST='123';const z=await r.prepareTbxOriginals(b);assert.notEqual(a.source.financialIdentity,z.source.financialIdentity);
});
test('model, permission, brand, class and year boundaries remain independent',async()=>{
 const r=registry(),b=bundle(),a=await r.prepareTbxOriginals(b);
 await assert.rejects(r.prepareTbxOriginals({...b,identity:{...identity,model:'current'}}),/modelo/);
 await assert.rejects(r.prepareTbxOriginals({...b,identity:{...identity,permissionScope:'permission-b'}}),/permisos/);
 assert.throws(()=>a.read({...scope,brand:'KEDS'},30),/otro contexto/);assert.throws(()=>a.read({...scope,className:'VESTUARIO'},30),/otro contexto/);assert.throws(()=>a.read({...scope,year:2025},30),/otro contexto/);
 const other=registry(()=>now,'permission-b'),otherBundle={...bundle(),identity:{...identity,permissionScope:'permission-b'}};const z=await other.prepareTbxOriginals(otherBundle);assert.notEqual(a.source.financialIdentity,z.source.financialIdentity);
 const keds=structuredClone(b);keds.context.brand='KEDS';const k=await r.prepareTbxOriginals(keds);assert.notEqual(k.source.financialIdentity,a.source.financialIdentity);assert.doesNotThrow(()=>a.read(botin,30));
});
test('newer preparation wins and invalidation rejects late work without creating a financial session',async()=>{
 const r=registry(),a=bundle(),b=bundle();b.tables.stock.revision='later';const first=r.prepareTbxOriginals(a),second=r.prepareTbxOriginals(b);
 await assert.rejects(first,/obsoleta/);const current=await second;assert.equal(current.source.revisions.stock,'later');
 const pending=r.prepareTbxOriginals(bundle());r.invalidateHistorical(identity);await assert.rejects(pending,/obsoleta/);assert.throws(()=>current.read(botin,30),/invalidados/);assert.equal(r.stats().entries,0);
});
test('expiry, disposal and stale validity block retained data operations but preserve inspectable original data',async()=>{
 let clock=now;const r=registry(()=>clock),e=await r.prepareTbxOriginals(bundle()),p=e.read(botin,30);clock+=300001;assert.throws(()=>e.packet([botin],30),/vencidos/);assert.equal(p.months[0].inputs.sales.value,120);
 const fresh=bundle();fresh.checkedAt=new Date(clock).toISOString();fresh.expiresAt=new Date(clock+300000).toISOString();assert.equal(await r.prepareTbxOriginals(fresh),e);
 const stale=bundle();await assert.rejects(r.prepareTbxOriginals(stale),/vencidos|obsoleta/);r.dispose();assert.throws(()=>e.presentation.read(botin,30),/cerrado/);assert.equal(p.months[0].inputs.sales.value,120);
});
test('the boundary preserves every signed future balance and never allocates pending Types',async()=>{
 const e=await registry().prepareTbxOriginals(bundle()),p=e.read(scope,120),reconciliation=p.reconciliation;
 assert.deepEqual(reconciliation,e.presentation.commercialReconciliation());assert.equal(p.interlevelState,'independent-unreconciled');
 assert(e.selections().some(s=>s.type===botin.type));const old=e.read(botin,30),next=e.read(botin,120);assert.notEqual(old.key,next.key);assert.equal(old.sourceIdentity,next.sourceIdentity);
 assert.deepEqual(old.months.slice(0,8),next.months.slice(0,8));
});

test('loading other authorized contexts never evicts or invalidates a retained financial original',async()=>{
 const r=registry(),first=await r.prepareTbxOriginals(freezeScenario(bundle())),original=first.read(botin,120);
 for(let i=0;i<14;i++){const b=bundle();b.context={...b.context,brand:'CONTROLLED BRAND '+i};await r.prepareTbxOriginals(b);}
 assert.equal(first.read(botin,120),original);assert.equal(r.financialOriginalStats().contexts,15);
});
