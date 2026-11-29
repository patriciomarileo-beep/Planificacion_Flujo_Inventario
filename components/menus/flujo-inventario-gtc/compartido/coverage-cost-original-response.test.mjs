import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
registerHooks({ resolve(s,c,n) { try { return n(s,c); } catch(e) {
  if (s.startsWith('.') && c.parentURL) { const u = new URL(s + '.ts', c.parentURL); if (existsSync(u)) return {url:u.href,shortCircuit:true}; } throw e;
} } });
const {costOnlyCoverageReference:select,auxiliaryCoverageCosts}=await import('./coverage-cost-horizon.ts');
const {connectIntermediateCoverageRows,intermediateCoverageDays}=await import('./planning-coverage-adapter.ts');
const {inventoryUnits:q,inventoryMoney:money,quantizeInventorySource:quant}=await import('./inventory-distribution-money.ts');
const {validateObservedPlanningSnapshot,observedPlanningHistory}=await import('./observed-inventory-planning.ts');
const {distributeBaseCommercial,baseReceiptAnchor}=await import('./intermediate-base-planning.ts');
const {historicalMeanReceiptProjection}=await import('./general-receipt-forecast.ts');
const {connectEstimatedReceiptAnchor}=await import('./intermediate-receipt-anchor.ts');
const {simulateJointReplenishment}=await import('./intermediate-replenishment.ts');
const {intermediatePlanningRows}=await import('./intermediate-planning-rows.ts');
const {connectReplenishmentRows}=await import('./intermediate-replenishment-presentation.ts');
const {connectIntermediateCommercialGmroi}=await import('./intermediate-commercial-gmroi.ts');
const {connectIntermediateVariationRows}=await import('./intermediate-sales-variation.ts');
const {createObservedPlanningCache}=await import('./observed-inventory-client.ts');
const {createGtcHistoryGet}=await import('../../../../app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/history/handler.ts');
const read=n=>JSON.parse(readFileSync(new URL(n,import.meta.url),'utf8'));
const all='__GTC_ALL__',uq=v=>q(quant(v,9).value,9),near=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,a+' != '+b);
function captured(){
  const evidence=read('coverage-original-response.fixture.json');
  const s=read('observed-inventory-financial-days.fixture.json').snapshot;
  assert.equal(s.sources.commercial.version,evidence.commercialReference.version);
  assert.deepEqual(s.study.coverage.audit,evidence.audit);
  s.commercialReference=evidence.commercialReference;
  const scope={brand:s.brand,className:s.className,year:2026,collection:all,gender:JSON.stringify('MUJER'),type:all};
  validateObservedPlanningSnapshot(s,scope,Date.parse(s.checkedAt));
  return {s,scope,now:Date.parse(s.checkedAt),f:read('general-receipt-forecast.fixture.json')};
}
function flow(input=captured()){
  const {s,scope,now,f}=input;
  const history=Object.values(f.histories).flatMap(h=>h.rows.map(r=>({...r,source:h.source,margin:0})));
  const source={ready:true,historyVersion:JSON.parse(f.histories['2026'].cacheVersion).history,sourceModifiedAt:s.sources.financial.version};
  const mean=historicalMeanReceiptProjection(scope,history,source);
  const anchor=baseReceiptAnchor(s,connectEstimatedReceiptAnchor({brand:s.brand,className:s.className,year:2026,source:'effective-v2-general-plan',unit:'MMCLP',ready:true,id:'original',historyVersion:source.historyVersion,sourceModifiedAt:source.sourceModifiedAt,
    months:[10,11,12].map(month=>({month,kind:'pending',value:null,origin:'Pending',reason:'Pending'}))},mean));
  const c=distributeBaseCommercial(s,f.commercial['2026'],{recoverCoverage:true,alignOctoberActual:true});
  const d=simulateJointReplenishment(s,c,anchor,{scenario:'base-september',allocationPolicy:'future-coverage',now});
  const h=auxiliaryCoverageCosts(s,c,f.budget,now);
  return {...input,c,d,h};
}
function rowsFor(f,type='MUJER'){
  const scope={...f.scope,type:type==='MUJER'?all:JSON.stringify(type)};
  const initial=intermediatePlanningRows(scope,observedPlanningHistory(f.s,scope),'ready',null,{snapshot:f.s,active:true,loading:false,error:null},{distribution:f.c,loading:false,error:null});
  const base=connectReplenishmentRows(initial,scope,f.d,{snapshot:f.s,commercial:f.c,now:f.now});
  const variation=connectIntermediateVariationRows(base,scope,f.s,f.c,f.now);
  const before=connectIntermediateCommercialGmroi(variation,f.s,f.c,f.d,scope,f.now);
  return {scope,before,after:connectIntermediateCoverageRows(before,f.s,f.c,f.d,scope,f.h,f.now)};
}
function only2024(){
  const f=captured();f.s.commercialReference.rows=f.s.commercialReference.rows.filter(r=>r.year===2024);
  return f;
}
function alignAudit(s){
  const rows=s.commercialReference.rows.filter(r=>r.year===2024&&r.month===4),a=s.study.coverage.audit.periods.find(r=>r.year===2024&&r.month===4);
  a.primaryCost=a.businessCost=money(rows.reduce((n,r)=>n+uq(r.cost),0n),9);
  a.primaryRecords=a.businessRecords=rows.reduce((n,r)=>n+r.records,0);
}
test('original response retains 90/76 Collection-GT rows, 2/5 negative costs and all record counts',()=>{
  const {s}=captured();
  for(const [year,count,negative,records]of[[2024,90,2,2395],[2025,76,5,2914]]){
    const rows=s.commercialReference.rows.filter(r=>r.year===year&&r.month===4);
    assert.equal(rows.length,count);assert.equal(rows.filter(r=>r.cost<0).length,negative);assert.equal(rows.reduce((n,r)=>n+r.records,0),records);
    assert.ok(rows.every(r=>r.collection!==null));
  }
});
test('original 2024 signed Collections reconcile exactly to 21 nonnegative GT nets and the original audit',()=>{
  const {s}=captured(),before=JSON.stringify(s),selected=select(s,4),rows=s.commercialReference.rows.filter(r=>r.year===2024&&r.month===4);
  assert.equal(selected.year,2024);assert.equal(selected.weights.length,21);
  const signed=rows.reduce((n,r)=>n+uq(r.cost),0n),grouped=selected.weights.reduce((n,g)=>n+g.cost,0n);
  assert.equal(grouped,signed);assert.equal(money(grouped,9),'919.014739417');assert.ok(selected.weights.every(g=>g.cost>=0n));
  assert.ok(rows.reduce((n,r)=>n+(uq(r.cost)<0n?-uq(r.cost):uq(r.cost)),0n)>grouped);
  for(const g of selected.weights)assert.equal(g.cost,rows.filter(r=>JSON.stringify([r.gender,r.type])===g.id).reduce((n,r)=>n+uq(r.cost),0n));
  assert.equal(JSON.stringify(s),before);
});
test('all original 2025 Collections also form a valid alternate reference with 19 GT nets',()=>{
  const {s}=captured();s.commercialReference.rows=s.commercialReference.rows.filter(r=>r.year===2025);
  const result=select(s,4);assert.equal(result.year,2025);assert.equal(result.weights.length,19);assert.equal(money(result.weights.reduce((n,g)=>n+g.cost,0n),9),'973.362513988');
});
test('actual negative Collection rows remain present in accepted positive GT nets',()=>{
  const {s}=captured(),selected=select(s,4);
  assert.equal(money(selected.weights.find(g=>g.id===JSON.stringify(['HOMBRE','SANDALIA'])).cost,9),'0.375987551');
  assert.equal(money(selected.weights.find(g=>g.id===JSON.stringify(['UNISEX','ZAPATILLA'])).cost,9),'24.555100239');
  assert.equal(s.commercialReference.rows.filter(r=>r.year===2024&&r.month===4&&r.cost<0).length,2);
});
test('a genuinely negative GT net is rejected even when parent cost and audits are valid',()=>{
  const {s}=only2024(),own=s.commercialReference.rows.filter(r=>r.year===2024&&r.month===4&&r.gender==='MUJER'&&r.type==='ZAPATO');
  for(const r of own)r.cost=-1;alignAudit(s);
  assert.ok(Number(s.study.coverage.audit.periods.find(r=>r.year===2024&&r.month===4).primaryCost)>0);
  assert.equal(select(s,4),null);
});
test('a genuinely zero GT net remains zero without disappearing; a zero whole denominator is rejected',()=>{
  const {s}=only2024();
  for(const r of s.commercialReference.rows.filter(r=>r.month===4&&r.gender==='MUJER'&&r.type==='ZAPATO'))r.cost=0;alignAudit(s);
  assert.equal(select(s,4).weights.find(g=>g.id===JSON.stringify(['MUJER','ZAPATO'])).cost,0n);
  for(const r of s.commercialReference.rows.filter(r=>r.month===4))r.cost=0;alignAudit(s);assert.equal(select(s,4),null);
});
for(const [name,mutate]of[
 ['null',r=>{r.cost=null}],['NaN',r=>{r.cost=NaN}],['infinite',r=>{r.cost=Infinity}],['invalid counter',r=>{r.invalidCost=1}],
 ['missing GT',r=>{r.type=null}],['missing records',r=>{r.records=0}],['fractional records',r=>{r.records=1.5}],
])test('original raw '+name+' is rejected before grouping without dropping the row',()=>{
  const {s}=only2024();mutate(s.commercialReference.rows.find(r=>r.month===4));assert.equal(select(s,4),null);
});
test('duplicate original Collection-GT business keys are rejected',()=>{
  const {s}=only2024();s.commercialReference.rows.push({...s.commercialReference.rows.find(r=>r.month===4)});assert.equal(select(s,4),null);
});
for(const [name,mutate]of[
 ['reference revision',s=>{s.commercialReference.version='other'}],['source table',s=>{s.commercialReference.table='other'}],
 ['reference scope',s=>{s.commercialReference.scope='conditional'}],['missing extraction proof',s=>{s.commercialReference.auditedPeriods=s.commercialReference.auditedPeriods.filter(r=>!(r.year===2024&&r.month===4))}],
 ['audit state',s=>{s.study.coverage.audit.periods.find(r=>r.year===2024&&r.month===4).state='failed'}],
 ['record reconciliation',s=>{s.study.coverage.audit.periods.find(r=>r.year===2024&&r.month===4).primaryRecords++}],
 ['cost reconciliation',s=>{s.study.coverage.audit.periods.find(r=>r.year===2024&&r.month===4).primaryCost='900'}],
])test('original '+name+' incompatibility remains rejected',()=>{const {s}=only2024();mutate(s);assert.equal(select(s,4),null);});
test('original-response auxiliary apportionment exactly conserves the existing quantum and keeps unknown groups pending',()=>{
  const f=flow(),m=f.h.frames[3];
  assert.equal(m.referenceYear,2024);assert.equal(m.method,'cost-only-reference');assert.equal(m.cost,'1073.807039');assert.equal(m.assigned,m.cost);assert.equal(m.residual,'0');
  assert.equal(m.allocations.reduce((n,g)=>n+(g.cost===null?0n:q(g.cost,9)),0n),q(m.cost,9));
  assert.equal(m.allocations.find(g=>g.id===JSON.stringify(['MUJER','BOTIN'])).cost,'168.890913422');
  const six=['BOTA','BOTIN','SANDALIA','ZAPATILLA C/CANA','ZAPATILLA','ZAPATO'];
  assert.equal(money(m.allocations.filter(g=>six.some(t=>g.id===JSON.stringify(['MUJER',t]))).reduce((n,g)=>n+q(g.cost,9),0n),9),'343.884601804');
  for(const id of [ ['MUJER','GUILLERMINA'],['NINO','ZAPATILLA'],['UNISEX','BOTA'],['UNISEX','ZAPATO'] ])assert.equal(m.allocations.find(g=>g.id===JSON.stringify(id)).cost,null);
});
const expected={
 MUJER:[268.2850690246511,275.08267122236674,259.83645758433136,224.59777564235006,190.33014634206415,163.5449008101397,168.73378390164882,148.4680766471948,168.82473183322563,137.55521028613967,122.81757429906598,90.31944991879504],
 BOTIN:[301.4535880745763,317.27366266977526,298.8182424018302,253.2010341618451,201.21841706971543,151.44951249323776,154.4011781658065,137.82683554242314,174.13514387093085,157.1592864641354,150.11399947427103,140.11878033626076],
 BOTA:[266.5846310904887,277.45353899531244,277.2362780833616,259.59459294191515,227.01104487741364,186.54631605981768,142.7087429477247,34.478650571296576,0,18.146691410422385,8.008647757989129,0]
};
for(const type of ['MUJER','BOTIN','BOTA'])test('original reader response reaches all twelve coverage cells and period columns: '+type,()=>{
  const f=flow(),{scope,before,after}=rowsFor(f,type),r=after.find(r=>r.id==='coverage-days');
  r.cells.forEach((c,i)=>near(c.value,expected[type][i]));
  assert.equal(r.periodCells[1].value,r.cells[5].value);assert.equal(r.periodCells[2].value,r.cells[11].value);assert.equal(r.periodCells.year.value,r.cells[11].value);
  before.forEach((r,i)=>{if(r.id!=='coverage-days')assert.equal(after[i],r)});
  if(type==='MUJER'){assert.match(r.unit,/Parcial 6\/8/);assert.ok(intermediateCoverageDays(f.s,f.c,f.d,scope,f.h,f.now).ids.includes(JSON.stringify(['MUJER','ZAPATO'])));assert.equal(after.find(r=>r.id==='gmroi').cells[5].value,before.find(r=>r.id==='gmroi').cells[5].value);}
});
test('normal response JSON contract passes through the real HTTP handler, cache, distribution and financial cells without queries',async()=>{
  const f=captured();let reads=0;
  const handler=createGtcHistoryGet(async()=>({user:{testOnly:true},status:200,error:null}),async()=>{throw Error('Unexpected reader')},undefined,undefined,undefined,async()=>{reads++;return structuredClone(f.s)});
  const cache=createObservedPlanningCache(async(input,init)=>{assert.equal(init?.method??'GET','GET');return handler(new Request('http://localhost'+String(input)));},()=>f.now);
  const decoded=await cache.read(f.scope);
  assert.equal(decoded.commercialReference.rows.filter(r=>r.year===2024&&r.month===4).length,90);
  assert.equal(decoded.commercialReference.rows.filter(r=>r.year===2025&&r.month===4).length,76);
  assert.equal(decoded.commercialReference.rows.filter(r=>r.year===2024&&r.month===4&&r.cost<0).length,2);
  const pipeline=flow({...f,s:decoded}),before=JSON.stringify({s:pipeline.s,c:pipeline.c,d:pipeline.d});
  for(const type of ['MUJER','BOTIN','BOTA']){
    const scope={...f.scope,type:type==='MUJER'?all:JSON.stringify(type)};
    const same=await cache.read(scope);assert.deepEqual(same,decoded);
    const r=rowsFor(pipeline,type).after.find(r=>r.id==='coverage-days');
    assert.ok(r.cells.every(c=>c.value!==null));near(r.cells[11].value,expected[type][11]);
  }
  assert.equal(reads,1);assert.equal(JSON.stringify({s:pipeline.s,c:pipeline.c,d:pipeline.d}),before);
});
