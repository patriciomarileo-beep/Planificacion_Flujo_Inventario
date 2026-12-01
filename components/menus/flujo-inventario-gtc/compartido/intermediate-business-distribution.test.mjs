import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith('.')&&c.parentURL){const u=new URL(s+'.ts',c.parentURL);if(existsSync(u))return{url:u.href,shortCircuit:true}}throw e}}});
const { distributeIntermediateBusinesses: distribute, selectedIntermediateBusinesses: selected } = await import('./intermediate-business-distribution.ts');
const { ALIGNED_BASE_COMMERCIAL_POLICY, distributeBaseCommercial } = await import('./intermediate-base-planning.ts');
const { INTERMEDIATE_COMMERCIAL_METHOD, OCTOBER_AGGREGATE_REAL_POLICY } = await import('./intermediate-commercial-distribution.ts');
const { inventoryUnits, inventoryMoney } = await import('./inventory-distribution-money.ts');
const { reconcileBusinessAmount, validateBusinessLedger, BUSINESS_QUANTUM_MMCLP } = await import('./intermediate-business-reconciliation.ts');
const read = name => JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8'));
const raw = read('../../../../lib/menus/flujo-inventario-gtc/compartido/monthly-commercial-2026-11-30.fixture.json');
const snapshot = read('./observed-inventory-financial-days.fixture.json').snapshot;
snapshot.commercialReference = read('./coverage-original-response.fixture.json').commercialReference;
const commercial = distributeBaseCommercial(snapshot, raw.totals, { recoverCoverage: true, alignOctoberActual: true });
const captured = { context: { brand: snapshot.brand, className: snapshot.className, year: 2026 }, totals: raw.totals, detail: raw.detail, commercial,
  revisions: { toolbox: raw.totals.cacheVersion, commercial: commercial.revision, snapshot: snapshot.revision } };
const f = (d, m = 11) => d.months.find(r => r.month === m);
const scope = (input, gender='MUJER', type=null) => ({...input.context,collection:'__GTC_ALL__',gender:JSON.stringify(gender),type:type===null?'__GTC_ALL__':JSON.stringify(type)});
const expected = read('./intermediate-business-distribution.fixture.json');
function freeze(value) { if(value&&typeof value==='object'){Object.freeze(value);Object.values(value).forEach(freeze)}return value; }
function synthetic() {
  const point=(month,sales,cost,records,real)=>({month,sales,totalSales:sales,cost:-cost,realCost:real?-cost:null,records,salesRecords:records,realRecords:real?records:0,nullRecords:0,nullCostRecords:0,origins:[real?'REAL':'FORECAST']});
  const context={brand:'EXAMPLE',className:'CALZADO',year:2026},version=JSON.stringify({toolbox:'verified-cut'}),cut='2026-11-30';
  const totals={...context,source:'bigquery',table:raw.totals.table,selectionPolicy:'real-forecast-2026',cacheVersion:version,scenarios:[
    {scenario:'2026E',executionDate:cut,months:[point(10,100,40,2,true)],businessDetails:[]},
    {scenario:'2026FR',executionDate:cut,months:[point(11,100,40,2,false),point(12,100,40,2,false)],businessDetails:[]} ]};
  const detail=structuredClone(totals);
  for(const scenario of detail.scenarios)scenario.businessDetails=['ONLINE','STORE'].map((name,i)=>({name,months:scenario.months.map(p=>{
    const sale=[60,20,70][p.month-10],cost=[10,20,30][p.month-10];return point(p.month,i?100-sale:sale,i?40-cost:cost,1,p.month===10);
  })}));
  const projection={cutoffMonth:9,policy:ALIGNED_BASE_COMMERCIAL_POLICY,aggregateActual:{method:OCTOBER_AGGREGATE_REAL_POLICY,month:10,scenario:'2026E',table:totals.table,revision:version,executionDate:cut,records:2,sales:100,cost:40}};
  const revision=JSON.stringify([INTERMEDIATE_COMMERCIAL_METHOD,context.brand,context.className,2026,'snapshot',version,totals.scenarios.map(s=>[s.scenario,s.executionDate]),projection.policy]);
  const commercial={...context,revision,projection,months:[10,11,12].map(month=>({month,mode:'estimated',status:'available',sales:'100',cost:'40',unassignedSales:'0',unassignedCost:'0',originalSales:100,originalCost:40,quantization:'Existing 9-decimal ledger',referenceYear:2025,scenario:month===10?'2026E':'2026FR',origin:month===10?'REAL':'FORECAST',provenance:'Original captured-shaped test reference',reason:'',allocations:[
    {id:'["MUJER","A"]',gender:'MUJER',type:'A',sales:'30',cost:'12',salesShare:0.3,costShare:0.3},
    {id:'["MUJER","B"]',gender:'MUJER',type:'B',sales:'70',cost:'28',salesShare:0.7,costShare:0.7}]}))};
  return{context,totals,detail,commercial,revisions:{toolbox:version,commercial:revision,snapshot:'snapshot'}};
}

test('original reader contracts match every F.7.2A matrix value: 25 GT × 4 businesses × 3 months',()=>{
  const before=structuredClone(captured),result=distribute(freeze(structuredClone(captured)));
  assert.equal(result.state,'partial');assert.equal(result.months.length,3);
  assert.equal(expected.testOnly,true);assert.equal(expected.rows.length,300);
  for(const [month,gender,type,business,sales,cost,margin] of expected.rows){
    const row=f(result,month).rows.find(r=>r.gender===gender&&r.type===type&&r.business===business);
    assert.ok(row);assert.equal(row.sales,sales);assert.equal(row.cost,cost);assert.equal(row.margin,margin);
    assert.equal(row.provisional,true);assert.match(row.provenance,/no son movimientos GT\/Negocio observados/);
  }
  for(const [month,count]of[[10,19],[11,19],[12,20]]){
    const frame=f(result,month);assert.equal(frame.rows.length,100);assert.equal(frame.universe.allGT.length,25);assert.equal(frame.universe.includedSalesGT.length,count);
    for(const column of frame.columnsReconciliation){assert.equal(column.sales.state,'reconciled');assert.equal(column.cost.state,'reconciled');}
    for(const row of frame.rowsReconciliation){if(frame.universe.includedSalesGT.includes(row.id)){assert.equal(row.sales.state,'reconciled');assert.equal(row.cost.state,'reconciled')}}
  }
  assert.deepEqual(captured,before);
});
test('proportions vary by month and sales/cost use independent original business shares',()=>{
  const input=synthetic(),result=distribute(input);
  assert.equal(result.state,'ready');
  assert.deepEqual([10,11,12].map(m=>f(result,m).rows.find(r=>r.type==='A'&&r.business==='ONLINE').sales),[18,6,21]);
  assert.deepEqual([10,11,12].map(m=>f(result,m).rows.find(r=>r.type==='A'&&r.business==='ONLINE').cost),[3,6,9]);
  assert.equal(f(result).rows[0].margin,0); // ONLINE at month 11: 6 sale and 6 cost.
});
test('Gender is the compatible sum of Types from one existing matrix; selectors do not allocate or mutate',()=>{
  const input=structuredClone(captured),result=freeze(distribute(input)),before=structuredClone(result);
  for(const month of[10,11,12])for(const gender of [...new Set(f(result,month).rows.map(r=>r.gender))]){
    const summary=selected(result,scope(input,gender),month);
    for(const b of summary.businesses){const rows=f(result,month).rows.filter(r=>r.gender===gender&&r.business===b.business);const money=key=>rows.some(r=>r[key]!==null)?rows.reduce((n,r)=>n+(r[key]??0),0):null;assert.equal(b.sales,money('sales'));assert.equal(b.cost,money('cost'));}
  }
  assert.equal(selected(result,scope(input,'MUJER'),11).businesses.every(r=>r.partial),true);
  assert.equal(selected(result,scope(input,'MUJER','BOTIN'),11).businesses.every(r=>!r.partial),true);
  assert.equal(selected(result,scope(input,'MUJER','BOTIN'),11).state,'available');
  assert.equal(selected(result,scope(input,'MUJER'),11).state,'partial');
  assert.deepEqual(result,before);
  assert.equal(selected(result,{...scope(input),year:2027},11),null);
  assert.equal(selected(result,{...scope(input),collection:'"ANY"'},11),null);
  assert.equal(selected(result,scope(input),9),null);
});
test('unknown groups remain null; SLIP ON December retains commercial availability despite missing financial trajectory',()=>{
  const result=distribute(captured);
  assert.ok(f(result,10).rows.filter(r=>r.gender==='MUJER'&&r.type==='SLIP ON').every(r=>r.sales===null&&r.cost===null));
  assert.ok(f(result,12).rows.filter(r=>r.gender==='MUJER'&&r.type==='SLIP ON').every(r=>r.sales!==null&&r.cost!==null&&r.margin<0));
  assert.ok(result.months.flatMap(m=>m.rows).filter(r=>r.type==='GUILLERMINA').every(r=>r.sales===null&&r.cost===null&&r.margin===null));
});
for(const field of['sales','cost'])test(`${field} remains independent when the other GT component is pending with a source-declared residual`,()=>{
  const input=synthetic(),month=f(input.commercial),other=field==='sales'?'cost':'sales',g=month.allocations[0],old=g[other];
  g[other]=null;month[other==='sales'?'unassignedSales':'unassignedCost']=old;
  const result=distribute(input),row=f(result).rows.find(r=>r.type==='A'&&r.business==='ONLINE');
  assert.notEqual(row[field],null);assert.equal(row[other],null);assert.equal(row.margin,null);
  assert.equal(f(result).columnsReconciliation.every(c=>c[other].state==='partial'),true);
  assert.equal(f(result).rows.find(r=>r.type==='B'&&r.business==='ONLINE')[other],14);
  const gender=selected(result,scope(input),11);assert.ok(gender.businesses.every(r=>r.margin===null&&/Universos/.test(r.reasons.margin)));
});
test('a missing GT amount without compatible declared residual blocks that component rather than normalizing',()=>{
  const input=synthetic();f(input.commercial).allocations[0].cost=null;
  const result=f(distribute(input));assert.ok(result.rows.every(r=>r.sales!==null&&r.cost===null));assert.match(result.reason,/no concilian/);
});
test('backed GT zero stays zero; zero-sale commercial margin is not calculable',()=>{
  const input=synthetic(),m=f(input.commercial);m.allocations[0].sales='0';m.allocations[1].sales='100';
  const result=f(distribute(input));for(const r of result.rows.filter(r=>r.type==='A')){assert.equal(r.sales,0);assert.equal(r.margin,null);assert.equal(r.availability.sales,'available');assert.equal(r.availability.margin,'not-calculable')}
});
test('a backed zero total and zero businesses retain known zeros without inventing a percentage',()=>{
  const input=synthetic(),month=11;for(const response of[input.totals,input.detail]){const s=response.scenarios.find(r=>r.scenario==='2026FR');s.months.find(r=>r.month===month).sales=0;for(const b of s.businessDetails)b.months.find(r=>r.month===month).sales=0;}
  const m=f(input.commercial);m.originalSales=0;m.sales='0';m.allocations.forEach(r=>r.sales='0');
  const result=f(distribute(input));assert.ok(result.rows.every(r=>r.sales===0&&r.salesShare===null&&r.margin===null));
});
test('all unknown is pending, including reconciliation, rather than a published zero',()=>{
  const input=synthetic(),m=f(input.commercial);m.allocations.forEach(r=>{r.sales=null;r.cost=null});m.unassignedSales=m.sales;m.unassignedCost=m.cost;
  const result=f(distribute(input));assert.equal(result.state,'pending');assert.ok(result.rows.every(r=>r.sales===null&&r.cost===null));assert.equal(result.reconciliation.sales.actual,null);
});
for(const field of['sales','cost'])test(`negative ${field} movements remain signed and require an approved policy`,()=>{
  const input=synthetic(),m=f(input.commercial);m.allocations[0][field]='-1';m.allocations[1][field]=field==='sales'?'101':'41';
  const before=structuredClone(input),result=f(distribute(input));assert.ok(result.rows.every(r=>r[field]===null));assert.match(result.reason,/firmad/);assert.deepEqual(input,before);
});
test('negative business net is not turned into a positive weight',()=>{
  const input=synthetic(),s=input.detail.scenarios.find(r=>r.scenario==='2026FR');s.businessDetails[0].months.find(r=>r.month===11).sales=-10;s.businessDetails[1].months.find(r=>r.month===11).sales=110;
  const result=f(distribute(input));assert.ok(result.rows.every(r=>r.sales===null&&r.cost!==null));assert.match(result.reason,/firmad/);
});
test('a new business requires no historical GT/business references under Method A',()=>{
  const input=synthetic();input.detail.scenarios.forEach(s=>s.businessDetails[0].name='NEW BUSINESS');
  const result=distribute(input);assert.equal(result.state,'ready');assert.ok(f(result).rows.some(r=>r.business==='NEW BUSINESS'&&r.sales!==null));
});
test('single existing alias is retained; simultaneous equivalent business names are rejected',()=>{
  const input=synthetic();input.detail.scenarios.forEach(s=>s.businessDetails[0].name='BRICK & LIFE');
  assert.equal(distribute(input).state,'ready');input.detail.scenarios.forEach(s=>s.businessDetails[1].name='BRICK & MORTAR');
  const result=distribute(input);assert.equal(result.state,'incompatible');assert.match(result.reason,/ambiguas/);
});
for(const [name,mutate]of Object.entries({brand:i=>i.detail.brand='OTHER',year:i=>i.context.year=2027,expectedToolbox:i=>i.revisions.toolbox='other',expectedGT:i=>i.revisions.commercial='other',expectedSnapshot:i=>i.revisions.snapshot='other',cut:i=>i.detail.scenarios[1].executionDate='2026-11-29',duplicateScenario:i=>i.detail.scenarios.push(structuredClone(i.detail.scenarios[1]))}))test(`incompatible ${name} is not published`,()=>{
  const input=synthetic();mutate(input);const result=distribute(input);assert.ok(result.state==='incompatible'||result.months.every(m=>m.state==='pending'));assert.equal(result.months.flatMap(m=>m.rows).some(r=>r.sales!==null||r.cost!==null),false);
});
for(const [name,mutate]of Object.entries({className:i=>i.detail.className='OTHER',missingDetail:i=>i.detail=null,missingGT:i=>i.commercial=null,missingTotals:i=>i.totals=null,emptyBrand:i=>i.context.brand='',duplicateBusiness:i=>i.detail.scenarios[1].businessDetails.push(structuredClone(i.detail.scenarios[1].businessDetails[0])),invalidMonth:i=>i.commercial.months[0].month=13,missingPolicy:i=>delete i.detail.selectionPolicy,invalidRecords:i=>i.detail.scenarios[1].businessDetails[0].months[0].records+=1}))test(`invalid source ${name} cannot produce retained values`,()=>{
  const input=synthetic();mutate(input);const result=distribute(input);assert.ok(result.state==='incompatible'||result.state==='pending'||f(result).state==='pending');
  if(result.state==='incompatible')assert.deepEqual(result.months,[]);
  else assert.ok(f(result).rows.every(r=>r.sales===null&&r.cost===null));
});
test('declared residuals stay residuals and do not change any other known GT amount',()=>{
  const input=synthetic(),base=distribute(input),m=f(input.commercial);m.unassignedCost=m.allocations[0].cost;m.allocations[0].cost=null;
  const result=distribute(input);for(const row of f(result).rows.filter(r=>r.type==='B'))assert.equal(row.cost,f(base).rows.find(r=>r.type===row.type&&r.business===row.business).cost);
  assert.equal(f(result).source.unassignedCost,'12');assert.equal(f(result).reconciliation.cost.state,'partial');
});
for(const [name,mutate]of Object.entries({duplicateGT:i=>f(i.commercial).allocations.push(structuredClone(f(i.commercial).allocations[0])),badClassification:i=>f(i.commercial).allocations[0].id='OTHER',missingGT:i=>f(i.commercial).allocations.pop(),duplicateMonth:i=>i.commercial.months.push(structuredClone(f(i.commercial))),scenario:i=>f(i.commercial).scenario='2026_E',origin:i=>f(i.commercial).origin='REAL'}))test(`invalid ${name} stays pending`,()=>{
  const input=synthetic();mutate(input);const result=distribute(input);assert.ok(result.state==='incompatible'||f(result).state==='pending');
});
for(const value of[NaN,Infinity,-Infinity,undefined,'not-money'])test(`invalid GT amount ${String(value)} blocks the affected component only`,()=>{
  const input=synthetic();f(input.commercial).allocations[0].sales=value;
  const result=f(distribute(input));assert.ok(result.rows.every(r=>r.sales===null&&r.cost!==null));
});
test('one-peso/material discrepancies cannot be hidden inside the quantum policy',()=>{
  const input=synthetic();f(input.commercial).allocations[0].sales='30.000001';
  assert.ok(f(distribute(input)).rows.every(r=>r.sales===null&&r.cost!==null));
  const next=synthetic();next.detail.scenarios[1].businessDetails[0].months[0].sales+=0.000001;
  assert.equal(f(distribute(next)).state,'pending');
  assert.throws(()=>validateBusinessLedger(100,'100.000000001','0',['100.000000001']),/quantum/);
  assert.equal(BUSINESS_QUANTUM_MMCLP,1e-9);
});
test('existing representation and quantum envelopes have explicit, bounded reconciliation',()=>{
  assert.equal(reconcileBusinessAmount(1,1+32*Number.EPSILON,2).state,'reconciled');
  assert.equal(reconcileBusinessAmount(1,1+33*Number.EPSILON,2).state,'pending');
  assert.equal(reconcileBusinessAmount(1,1.000001,25,0.5e-9).state,'pending');
  assert.throws(()=>validateBusinessLedger(1,'1','0',['0.999999999']),/no concilian/);
  assert.equal(validateBusinessLedger(1.0000000004,'1','0',['1']).quantumDelta,Math.abs(1-1.0000000004));
});
test('deterministic output for reordered source arrays, without mutating original contracts',()=>{
  const a=synthetic(),b=structuredClone(a);b.totals.scenarios.reverse();b.detail.scenarios.reverse();b.commercial.months.reverse();
  b.detail.scenarios.forEach(s=>{s.months.reverse();s.businessDetails.reverse();s.businessDetails.forEach(r=>r.months.reverse())});b.commercial.months.forEach(m=>m.allocations.reverse());
  assert.deepEqual(distribute(a),distribute(b));
});
for(const state of['loading','error'])test(`${state} does not leak retained numeric results`,()=>{
  const result=distribute({...captured,state,error:state==='error'?'Original source failure':null});assert.equal(result.state,state);assert.deepEqual(result.months,[]);
});
test('engine has no direct UI/readers or historical financial formulas',()=>{
  const source=readFileSync(new URL('./intermediate-business-distribution.ts',import.meta.url),'utf8');
  assert.doesNotMatch(source,/fetch\(|BigQuery|simulateJointReplenishment|\.tsx['"]/);
  for(const file of['intermediate-planning-adapter.ts','intermediate-planning-sheet.tsx','observed-inventory-presentation.ts','monthly-planning-grid.tsx'])assert.doesNotMatch(readFileSync(new URL(file,import.meta.url),'utf8'),/intermediate-business-distribution/);
  assert.ok(distribute(captured).months.every(m=>m.month>=10&&m.month<=12));
});
