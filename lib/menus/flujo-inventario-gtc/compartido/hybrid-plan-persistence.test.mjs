import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {original,prepared,engine,commit,type,gender,source} from '../../../../components/menus/flujo-inventario-gtc/compartido/planning-hybrid-financial-calendar.fixtures.mjs';
const {prepareHybridPlanPersistence:prepare,restoreHybridPlanPersistence:restore,HYBRID_PLAN_TABLES,HYBRID_PLAN_LIMITS}=await import('./hybrid-plan-persistence.ts');
const {financialGraphEqual,deeplyImmutableFinancialData}=await import('../../../../components/menus/flujo-inventario-gtc/compartido/planning-scenario-financial-integrity.ts');
const {planningSessionOriginalIntact}=await import('../../../../components/menus/flujo-inventario-gtc/compartido/planning-scenario-session.ts');
const {effectivePlanningRuntimeRows}=await import('../../../../components/menus/flujo-inventario-gtc/compartido/planning-scenario-runtime-presentation.ts');
const {GTC_ALL}=await import('../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog.ts');
const {ANNUAL_PLAN_NUMBERS,createAnnualPlanStore}=await import('../../flujo-inventario/compartido/inventory-annual-plan-store.ts');
const schemas=JSON.parse(readFileSync(new URL('./hybrid-plan-persistence-schema.fixture.json',import.meta.url),'utf8'));
const identity=original.inventory.source.hybridFinancialPreparation.identity;
const metadata={id:'90328723-e3a4-469d-9eea-17445aa3e418',updatedAt:'2026-12-13T14:00:00.000Z',updatedBy:'persistencia.local@forus.cl',identity};
const context={brand:original.identity.brand,className:original.identity.className,year:original.identity.year,identity};
const e=engine();
assert.equal(commit(e,type,'sales','100').error,null);
const protectedCell={key:'protect-margin',scope:type,month:12,field:'margin'};
assert.equal(e.run({kind:'protect',cell:protectedCell,target:type,field:'margin',value:true}).error,null);
assert.equal(e.run({kind:'apply',sources:prepared.session.sources}).error,null);
for(const amount of ['100','101']){
 assert.equal(commit(e,gender,'receipt-assignment',amount).error,null);
 assert.equal(e.run({kind:'apply',sources:prepared.session.sources}).error,null);
}
const session=e.getSession(),packet=prepare(session,metadata);
const flat=Object.values(packet.tables).flat();
const decoded=restore(JSON.parse(JSON.stringify(packet)),context);
const scenario=session.applied.financial.scenario;
const detached=()=>({...packet,tables:Object.fromEntries(Object.entries(packet.tables).map(([k,v])=>[k,[...v]]))});
const change=(level,index,fn)=>{const p=detached(),row={...p.tables[level][index]};fn(row);p.tables[level][index]=row;return p;};
const detailChange=(level,index,fn)=>change(level,index,row=>{const d=JSON.parse(row.DETALLE_JSON);fn(d);row.DETALLE_JSON=JSON.stringify(d);});

test('one immutable applied checkpoint prepares every scope without consulting open views',()=>{
 assert.deepEqual(Object.fromEntries(Object.entries(packet.tables).map(([k,v])=>[k,v.length])),{general:12,gender:60,type:300});
 assert.equal(flat.length,372);assert.equal(session.applied.version,3);assert.equal(session.draft,null);
 assert.equal(e.getSession(),session);assert.equal(planningSessionOriginalIntact(session),true);
 for(const row of flat){assert.equal(row.ID_GUARDADO,metadata.id);assert.equal(row.ACTUALIZADO_EN,metadata.updatedAt);assert.equal(row.ACTUALIZADO_POR,metadata.updatedBy);}
});

test('every prepared column matches the three verified table schemas and nullable modes',()=>{
 for(const [level,rows] of Object.entries(packet.tables)){
  const schema=schemas.tables[level];assert.equal(schema.table,HYBRID_PLAN_TABLES[level]);
  for(const row of rows){
   assert.deepEqual(Object.keys(row).sort(),schema.fields.map(f=>f.name).sort());
   for(const f of schema.fields){const v=row[f.name];if(v===null){assert.equal(f.mode??'NULLABLE','NULLABLE');continue;}
    assert.equal(typeof v,['FLOAT','INTEGER'].includes(f.type)?'number':'string',f.name);
    if(f.type==='INTEGER')assert.equal(Number.isInteger(v),true);if(f.type==='FLOAT')assert.equal(Number.isFinite(v),true);
   }
  }
 }
});

test('complete original and applied financial graphs recover exactly, including applied operations and provenance',()=>{
 assert(financialGraphEqual(decoded.checkpoint,session),'Complete checkpoint changed during round trip');
 assert(deeplyImmutableFinancialData(decoded.checkpoint));assert.equal(decoded.activeSession,false);
 assert.equal(planningSessionOriginalIntact(decoded.checkpoint),false,'Archived data must not become a registered source proof');
 const recovered=decoded.checkpoint.applied.financial.scenario;
 for(const key of ['commerce','inventory','indicators','businessDistribution','commercialProtections','operations'])assert(financialGraphEqual(recovered[key],scenario[key]),key);
 assert(financialGraphEqual(decoded.checkpoint.original,session.original));
 assert(financialGraphEqual(decoded.checkpoint.sources,session.sources));
 assert.equal(recovered.inventory.receiptPlan.targets.some(a=>a.value==='101'),true);
 assert.equal(recovered.operations.some(o=>o.command.action.kind==='protect-commercial'),true);
});

test('General comes directly from its applied financial flow, without summing partial Types',()=>{
 for(const row of packet.tables.general){
  const flow=scenario.inventory.general.find(p=>p.month===row.MES),c=scenario.commerce.months.find(p=>p.month===row.MES).general;
  assert.equal(row.STOCK_INICIAL,flow.opening);assert.equal(row.STOCK_FINAL,flow.closing);
  assert.equal(row.INGRESOS_PREVISTOS,flow.receipts);assert.equal(row.AJUSTES_PREVISTOS,flow.adjustments);
  assert.equal(row.VENTA_NETA,c.sales);assert.equal(row.SALIDAS_COSTO,c.cost);assert.equal(row.MARGEN_PCT,c.marginPercent);
 }
 assert.equal(packet.tables.general[9].INGRESOS_PREVISTOS,1323.965775);
 const types=packet.tables.type.filter(r=>r.MES===10&&r.STOCK_FINAL!==null).reduce((n,r)=>n+r.STOCK_FINAL,0);
 assert.notEqual(packet.tables.general[9].STOCK_FINAL,types);
});

test('all Gender and Type scalar rows match the existing V2 effective presenter',()=>{
 const fields={sales:'VENTA_NETA',margin:'MARGEN_PCT',opening:'STOCK_INICIAL',receipts:'INGRESOS_PREVISTOS',adjustments:'AJUSTES_PREVISTOS',
  cost:'SALIDAS_COSTO',closing:'STOCK_FINAL','financial-days':'DIAS_INVENTARIO','coverage-days':'DIAS_COBERTURA',gmroi:'GMROI',variation:'VARIACION_PCT'};
 for(const member of scenario.inventory.scopes.filter(p=>p.scope.kind!=='general')){
  const scope=member.scope,filters={...source.input.context,collection:GTC_ALL,gender:JSON.stringify(scope.gender),type:scope.kind==='type'?JSON.stringify(scope.type):GTC_ALL};
  const view=source.adapter.read(filters),rows=effectivePlanningRuntimeRows(scenario,scope,view.rows,session.applied.financial.accounting);
  const records=packet.tables[scope.kind].filter(r=>r.GENERO===scope.gender&&(scope.kind!=='type'||r.TIPO===scope.type));
  for(const record of records)for(const [id,col] of Object.entries(fields)){
   const cell=rows.find(r=>r.id===id).cells[record.MES-1],actual=cell.kind==='editable'?cell.props.exactValue??null:cell.value??null;
   assert.equal(record[col],actual,JSON.stringify([scope,record.MES,id]));
  }
 }
});

test('NULL remains distinct from a genuine zero and royalty is never invented',()=>{
 assert(flat.some(r=>r.INGRESOS_PREVISTOS===null));assert(flat.some(r=>r.INGRESOS_PREVISTOS===0));
 assert(flat.some(r=>r.DIAS_COBERTURA===null));assert(flat.every(r=>r.ROYALTY===null));
 const details=packet.tables.general.map(r=>JSON.parse(r.DETALLE_JSON));
 assert.match(details[9].receiptsOrigin,/ESTIMADO POR CONCILIACI/);
 assert.equal(details[9].hybrid.evidence.receipt.origin,'estimated');
 assert.equal(details[0].hybrid.evidence.accountingBasis,'contable');
 assert.equal(JSON.parse(packet.tables.gender[0].DETALLE_JSON).hybrid.evidence.accountingBasis,'comercial');
});

test('the unchanged Patricio General decoder accepts the twelve records and retains its original schema',async()=>{
 let calls=0;const store=createAnnualPlanStore({query:async()=>{calls++;return[packet.tables.general];}});
 const plan=await store.read(context);assert.equal(calls,1);assert.equal(plan.id,metadata.id);assert.equal(plan.months.length,12);
 for(const point of plan.months){const row=packet.tables.general.find(r=>r.MES===point.month);
  for(const [key,col] of Object.entries(ANNUAL_PLAN_NUMBERS))assert.equal(point[key],row[col],key);
  assert(point.receiptsOrigin.length<=500);assert(point.sourceLabel.length<=500);
 }
});

for(const [name,alter] of [
 ['duplicated month',()=>{const p=detached();p.tables.general[0]=p.tables.general[1];return p;}],
 ['missing General month',()=>{const p=detached();p.tables.general.pop();return p;}],
 ['missing Gender level',()=>{const p=detached();p.tables.gender=[];return p;}],
 ['missing Type month',()=>{const p=detached();p.tables.type.pop();return p;}],
 ['foreign save id',()=>change('type',0,r=>{r.ID_GUARDADO='other';})],
 ['foreign author',()=>change('gender',0,r=>{r.ACTUALIZADO_POR='other@forus.cl';})],
 ['foreign context',()=>change('type',0,r=>{r.MARCA='KEDS';})],
 ['foreign dimension',()=>change('type',0,r=>{r.TIPO='OTHER';})],
 ['extra column',()=>change('general',0,r=>{r.EXTRA=1;})],
 ['missing required column',()=>change('general',0,r=>{delete r.ROYALTY;})],
 ['undefined metric',()=>change('general',0,r=>{r.VENTA_NETA=undefined;})],
 ['NaN metric',()=>change('general',0,r=>{r.STOCK_FINAL=NaN;})],
 ['malformed detail',()=>change('general',0,r=>{r.DETALLE_JSON='{';})],
 ['unknown detail version',()=>detailChange('general',0,d=>{d.hybrid.manifest.version=2;})],
 ['mixed applied versions',()=>detailChange('type',0,d=>{d.hybrid.manifest.appliedVersion++;})],
 ['missing archive fragment',()=>detailChange('general',0,d=>{delete d.hybrid.chunk;})],
 ['changed archive fragment',()=>detailChange('general',0,d=>{const s=d.hybrid.chunk.data;d.hybrid.chunk.data=(s[0]==='A'?'B':'A')+s.slice(1);})],
 ['oversized detail',()=>change('type',0,r=>{r.DETALLE_JSON=' '.repeat(HYBRID_PLAN_LIMITS.detailBytes+1);})],
 ['oversized uncompressed archive descriptor',()=>detailChange('general',0,d=>{d.hybrid.manifest.archive.bytes=HYBRID_PLAN_LIMITS.archiveBytes+1;})]
])test(name+' is rejected without replacing the valid applied checkpoint',()=>{
 assert.throws(()=>restore(alter(),context));assert.equal(e.getSession(),session);
});

test('scalar amounts cannot diverge from the archived scenario even if all metadata is intact',()=>{
 assert.throws(()=>restore(change('general',0,r=>{r.VENTA_NETA+=1;}),context),/no reproducen/);
});

for(const identity of [{model:'current',permissionScope:context.identity.permissionScope},{model:'tbx',permissionScope:context.identity.permissionScope},
 {model:'hybrid',permissionScope:'other'}])test('cross-model or permission context '+JSON.stringify(identity)+' cannot restore',()=>{
 assert.throws(()=>restore(packet,{...context,identity}));
});
for(const [name,change] of [['id',m=>{m.id='invalid';}],['date',m=>{m.updatedAt='invalid';}],['author',m=>{m.updatedBy='';}],['model',m=>{m.identity={model:'tbx',permissionScope:'other'};}]])
 test('invalid save '+name+' is rejected before serialization',()=>{const m={...metadata};change(m);assert.throws(()=>prepare(session,m));});

test('mutable, pending and controlled-test sessions cannot be persisted as applied finance',()=>{
 const mutable={...session};assert.throws(()=>prepare(mutable,metadata));
 const pending=engine();assert.equal(commit(pending,type,'sales','101').error,null);assert.throws(()=>prepare(pending.getSession(),metadata),/pendientes/);
 assert.throws(()=>prepare(Object.freeze({...session,domain:'controlled-test'}),metadata));
});

test('JSON and archive sizes are measured and remain within explicit bounds',()=>{
 assert(packet.sizes.archiveBytes<=HYBRID_PLAN_LIMITS.archiveBytes);assert(packet.sizes.compressedBytes<=HYBRID_PLAN_LIMITS.compressedBytes);
 assert(packet.sizes.largestDetailBytes<=HYBRID_PLAN_LIMITS.detailBytes);assert(packet.sizes.jsonBytes<=HYBRID_PLAN_LIMITS.packageBytes);
 assert.equal(packet.sizes.jsonBytes,Buffer.byteLength(JSON.stringify(packet.tables)));
 assert.equal(packet.tables.general.filter(r=>JSON.parse(r.DETALLE_JSON).hybrid.chunk).length,Math.ceil(packet.sizes.compressedBytes/(1024*1024)));
});

test('an original version-zero checkpoint also restores exactly without inventing manual operations',()=>{
 const p=prepare(prepared.session,{...metadata,id:'4f0b4040-dad9-4500-b99e-1797ab74b546'});
 const r=restore(p,context);assert(financialGraphEqual(r.checkpoint,prepared.session));
 assert.equal(r.checkpoint.applied.version,0);assert.equal(r.checkpoint.original.operations.length,0);
 assert.equal(p.tables.general[9].INGRESOS_PREVISTOS,1323.965775);
});

test('unexpected metadata cannot carry credentials or unversioned extension fields',()=>{
 assert.throws(()=>prepare(session,{...metadata,password:'must not persist'}));
 assert.throws(()=>restore(detailChange('general',0,d=>{d.hybrid.extra='unknown';}),context));
});
