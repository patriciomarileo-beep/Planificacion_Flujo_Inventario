import test from 'node:test';
import assert from 'node:assert/strict';
import {createToolboxSalesReader, MAX_SALES_BYTES, MAX_SALES_DETAILS_BYTES, MAX_SALES_CLASSES_BYTES, SALES_QUERY, SALES_DETAILS_QUERY, SALES_CLASSES_QUERY} from './reader.ts';
function fixture(){
 const state={calls:[],bytes:100,now:0,fail:false};
 const client={async createQueryJob(options){
  state.calls.push(options);
  assert.equal(options.maximumBytesBilled,String(options.query === SALES_DETAILS_QUERY ? MAX_SALES_DETAILS_BYTES : options.query === SALES_CLASSES_QUERY ? MAX_SALES_CLASSES_BYTES : MAX_SALES_BYTES));
  if(options.dryRun)return[{metadata:{statistics:{totalBytesProcessed:String(state.bytes)}}}];
  if(state.fail)throw new Error('Failed');
  return[{async getQueryResults(){return [[
   {scenario:'2026_E',month:10,executionDate:{value:'2026-11-01'},sales:123.456789,cost:-60.123456,records:2,salesRecords:2,nullRecords:0,nullCostRecords:0},
   {scenario:'2026_E',month:11,executionDate:'2026-11-01',sales:0,cost:0,records:1,salesRecords:1,nullRecords:0,nullCostRecords:0},
   {scenario:'2026_E',month:12,executionDate:'2026-11-01',sales:9,cost:-5,records:2,salesRecords:2,nullRecords:1,nullCostRecords:1},
   {scenario:'2026_P',month:10,executionDate:'2026-10-01',sales:999,cost:-777,records:2,salesRecords:2,nullRecords:0,nullCostRecords:0},
   {scenario:'2026_E',month:4,executionDate:'2026-11-01',sales:null,cost:-20,records:1,salesRecords:1,nullRecords:1,nullCostRecords:0},
   {scenario:'2026_E',month:5,executionDate:'2026-11-01',sales:100,cost:null,records:1,salesRecords:1,nullRecords:0,nullCostRecords:1},
   {scenario:'2026E',month:1,executionDate:'2026-11-01',sales:321.123456,cost:-25,realCost:-15,records:3,salesRecords:1,nullRecords:0,nullCostRecords:0},
   {scenario:'2026E',month:2,executionDate:'2026-11-01',sales:0,totalSales:100,cost:-25,records:3,salesRecords:0,nullRecords:0,nullCostRecords:0},
   {scenario:'2026E',month:3,executionDate:'2026-11-01',sales:12,cost:-25,realCost:-5,records:3,salesRecords:2,nullRecords:1,nullCostRecords:0},
   {scenario:'2026E',month:4,executionDate:'2026-11-01',sales:0,cost:-25,realCost:0,records:3,salesRecords:1,nullRecords:0,nullCostRecords:0},
   {scenario:'2026E',month:5,executionDate:'2026-11-01',sales:10,cost:null,realCost:-5,records:2,salesRecords:1,nullRecords:0,nullCostRecords:1},
   {scenario:'2026E',month:6,executionDate:'2026-11-01',sales:10,cost:-25,realCost:-5,records:3,salesRecords:2,nullRecords:0,nullCostRecords:1,nullRealCostRecords:1},
   {scenario:'2026_E',month:10,executionDate:'2026-11-01',isTotal:0,businessDetail:'ONLINE',sales:40.123456,cost:-20,records:1,salesRecords:1,nullRecords:0,nullCostRecords:0},
   {scenario:'2026_E',month:10,executionDate:'2026-11-01',isTotal:0,businessDetail:null,sales:83.333333,cost:-40.123456,records:1,salesRecords:1,nullRecords:0,nullCostRecords:0},
   {scenario:'2026E',month:1,executionDate:'2026-11-01',isTotal:0,businessDetail:'ONLINE',sales:321.123456,cost:-15,records:1,salesRecords:1,nullRecords:0,nullCostRecords:0},
   {scenario:'2026E',month:1,executionDate:'2026-11-01',isTotal:0,businessDetail:'ONLY_ESTIMATED',sales:null,totalSales:100,cost:-10,records:1,salesRecords:0,nullRecords:0,nullCostRecords:0},
  ].map(row=>({isTotal:1,businessDetail:null,totalSales:row.sales,nullTotalSalesRecords:row.nullRecords,realRecords:row.scenario==='2026E'?row.salesRecords:0,realCost:row.scenario==='2026E'&&row.salesRecords>0?row.cost:null,nullRealCostRecords:0,...row}))];}}];
 }};
 return {state,read:createToolboxSalesReader(client,'us-east4',()=>state.now)};
}
const filters={brand:'KEDS',className:'CALZADO',year:2026};
test('current 322 MB business scan is allowed without raising the totals cap; oversized detail stays blocked',async()=>{
 const {state,read}=fixture(); state.bytes=322007670;
 await assert.rejects(read(filters),error=>error.status===413);
 assert.equal(state.calls.length,1);
 const result=await read(filters,{includeBusinessDetails:true});
 assert.ok(result.scenarios.some(row=>row.businessDetails.length>0));
 assert.equal(state.calls.at(-1).maximumBytesBilled,String(MAX_SALES_DETAILS_BYTES));
 const oversized=fixture(); oversized.state.bytes=MAX_SALES_DETAILS_BYTES+1;
 await assert.rejects(oversized.read(filters,{includeBusinessDetails:true}),error=>error.status===413);
 assert.equal(oversized.state.calls.length,1);
});
test('query groups monthly SUM by ANO_2, uses selected filters, and selects one latest execution per scenario',()=>{
 assert.match(SALES_QUERY,/IF\(ANO_2 = CONCAT\(CAST\(@year AS STRING\), 'E'\), ORIGEN_DATO = 'REAL', TRUE\) AS salesEligible/);
 assert.match(SALES_QUERY,/SUM\(IF\(salesEligible, VENTA_NETA, NULL\)\) \/ 1000000/);
 assert.match(SALES_QUERY,/COUNTIF\(salesEligible\) AS salesRecords/);
 assert.match(SALES_QUERY,/COUNTIF\(ORIGEN_DATO = 'REAL'\) AS realRecords/);
 assert.match(SALES_QUERY,/SUM\(VENTA_NETA\) \/ 1000000 AS totalSales/);
 assert.match(SALES_QUERY,/SUM\(VENTA_COSTO\) \/ 1000000/);
 assert.match(SALES_QUERY,/COUNTIF\(VENTA_COSTO IS NULL\)/);
 assert.match(SALES_QUERY,/@className != @totalBrand OR COALESCE\(UPPER\(TRIM\(CLASE\)\), ''\) NOT IN \('SERVICIOS', 'UNIFORMES'\)/);
 assert.match(SALES_CLASSES_QUERY,/@className != @totalBrand OR COALESCE\(UPPER\(TRIM\(CLASE\)\), ''\) NOT IN \('SERVICIOS', 'UNIFORMES'\)/);
 assert.match(SALES_QUERY,/GROUP BY ANO_2, MES, FECHA_EJECUCION/);
 assert.ok(!SALES_QUERY.includes('NEGOCIO_DETALLE'));
 assert.ok(!SALES_QUERY.includes('GROUPING SETS'));
 assert.match(SALES_DETAILS_QUERY,/NULLIF\(TRIM\(NEGOCIO_DETALLE\), ''\) AS businessDetail/);
 assert.match(SALES_DETAILS_QUERY,/GROUP BY GROUPING SETS \(\(ANO_2, MES, FECHA_EJECUCION\), \(ANO_2, MES, FECHA_EJECUCION, businessDetail\)\)/);
 assert.match(SALES_DETAILS_QUERY,/GROUPING\(businessDetail\) AS isTotal/);
 assert.match(SALES_QUERY,/PARTITION BY ANO_2/);
 assert.match(SALES_QUERY,/SAFE_CAST\(ANO AS INT64\) = @year/);
 assert.ok(!/\b(INSERT|UPDATE|DELETE|MERGE|CREATE|DROP|ALTER|TRUNCATE)\b/.test(SALES_QUERY));
});

test('business details remain separate from monthly totals, retain unnamed groups and use isolated cached objects',async()=>{
 const{read}=fixture();const a=await read(filters,{includeBusinessDetails:true}),b=await read(filters,{includeBusinessDetails:true});
 const total=a.scenarios.find(s=>s.scenario==='2026_E');
 const online=total.businessDetails.find(d=>d.name==='ONLINE');
 const unnamed=total.businessDetails.find(d=>d.name===null);
 assert.equal(total.months[9].sales,123.456789);
 assert.equal(online.months[9].sales,40.123456);
 assert.equal(unnamed.months[9].sales,83.333333);
 assert.ok(Math.abs(online.months[9].sales+unnamed.months[9].sales-total.months[9].sales)<1e-10);
 assert.equal(online.months[0].sales,null);
 assert.equal(a.scenarios.find(s=>s.scenario==='2026E').businessDetails.find(d=>d.name==='ONLY_ESTIMATED').months[0].sales,null);
 online.months[9].sales=-1;
 assert.equal(b.scenarios.find(s=>s.scenario==='2026_E').businessDetails.find(d=>d.name==='ONLINE').months[9].sales,40.123456);
});

test('loading or failing business detail never replaces totals and each query has its own cache',async()=>{
 const{read,state}=fixture();
 const total=await read(filters);
 assert.equal(state.calls[1].query,SALES_QUERY);
 assert.ok(total.scenarios.every(s=>s.businessDetails.length===0));
 state.fail=true;
 await assert.rejects(read(filters,{includeBusinessDetails:true}));
 assert.deepEqual(await read(filters),total);
 state.fail=false;
 const detailed=await read(filters,{includeBusinessDetails:true});
 assert.equal(state.calls.at(-1).query,SALES_DETAILS_QUERY);
 assert.ok(detailed.scenarios.some(s=>s.businessDetails.length>0));
 assert.deepEqual(detailed.scenarios.map(s=>s.months),total.scenarios.map(s=>s.months));
 assert.deepEqual(await read(filters),total);
 const callCount=state.calls.length;
 await read(filters,{includeBusinessDetails:true});await read(filters);
 assert.equal(state.calls.length,callCount);
});
test('scenario sums never mix, incomplete or absent months stay null, concurrent reads and cached data are isolated',async()=>{
 const{state,read}=fixture();
 const[a,b]=await Promise.all([read(filters),read(filters)]);
 assert.equal(state.calls.length,2);
 assert.equal(a.scenarios.length,3);
 assert.equal(a.scenarios[0].months[9].sales,123.456789);
 assert.equal(a.scenarios[0].months[10].sales,0);
 assert.equal(a.scenarios[0].months[11].sales,null);
 assert.equal(a.scenarios[0].months[0].sales,null);
 assert.equal(a.scenarios[1].months[9].sales,999);
 assert.equal(a.scenarios[0].months[9].cost,-60.123456);
 assert.equal(a.scenarios[0].months[10].cost,0);
 assert.equal(a.scenarios[0].months[11].cost,null);
 assert.equal(a.scenarios[0].months[0].cost,null);
 assert.equal(a.scenarios[1].months[9].cost,-777);
 assert.equal(a.scenarios[0].months[3].cost,-20);
 assert.equal(a.scenarios[0].months[3].sales,null);
 assert.equal(a.scenarios[0].months[4].cost,null);
 assert.equal(a.scenarios[0].months[4].sales,100);
 a.scenarios[0].months[9].sales=1;
 assert.equal(b.scenarios[0].months[9].sales,123.456789);
 assert.equal((await read(filters)).scenarios[0].months[9].sales,123.456789);
 assert.deepEqual(state.calls[0].params,{...filters,totalBrand:'__TOTAL_BRAND__'});
 await read({...filters,className:'VESTUARIO'});
 await read({...filters,year:2027});
 assert.equal(state.calls.length,6);
 state.now=300001;await read(filters);assert.equal(state.calls.length,8);
});

test('ANOE sales require REAL records, preserve confirmed zero and do not affect cost completeness',async()=>{
 const{read}=fixture();const result=await read(filters);
 const real=result.scenarios.find(s=>s.scenario==='2026E').months;
 assert.equal(real[0].sales,321.123456);
 assert.equal(real[0].salesRecords,1);
 assert.equal(real[0].records,3);
 assert.equal(real[1].sales,null);
 assert.equal(real[1].totalSales,100);
 assert.equal(real[1].realRecords,0);
 assert.equal(real[2].sales,null);
 assert.equal(real[2].totalSales,null);
 assert.equal(real[3].sales,0);
 assert.equal(real[3].realRecords,1);
 assert.ok(real.slice(0,4).every(m=>m.cost===-25));
});

test('REAL costs exclude other origins, preserve zero and reject missing or incomplete REAL amounts independently of total costs',async()=>{
 const{read}=fixture();const result=await read(filters);
 const real=result.scenarios.find(s=>s.scenario==='2026E').months;
 assert.equal(real[0].realCost,-15);
 assert.equal(real[0].cost,-25);
 assert.equal(real[1].realCost,null);
 assert.equal(real[2].realCost,-5); // A missing sale does not discard a valid REAL cost.
 assert.equal(real[3].realCost,0);
 assert.equal(real[4].cost,null);
 assert.equal(real[4].realCost,-5); // A missing non-REAL cost cannot invalidate actuals.
 assert.equal(real[5].realCost,null); // Partial REAL sums must not look complete.
 for(const query of [SALES_QUERY,SALES_DETAILS_QUERY]){
   assert.match(query,/SUM\(IF\(ORIGEN_DATO = 'REAL', VENTA_COSTO, NULL\)\) \/ 1000000 AS realCost/);
   assert.match(query,/COUNTIF\(ORIGEN_DATO = 'REAL' AND VENTA_COSTO IS NULL\) AS nullRealCostRecords/);
 }
 const detailed=await read(filters,{includeBusinessDetails:true});
 const groups=detailed.scenarios.find(s=>s.scenario==='2026E').businessDetails;
 assert.equal(groups.find(g=>g.name==='ONLINE').months[0].realCost,-15);
 assert.equal(groups.find(g=>g.name==='ONLY_ESTIMATED').months[0].realCost,null);
});
test('over-limit and unknown dry-run estimates do not submit a real query',async()=>{
 for(const bytes of [NaN,MAX_SALES_BYTES+1]){const{state,read}=fixture();state.bytes=bytes;
  await assert.rejects(read(filters),error=>error.status===413);assert.equal(state.calls.length,1);}
});
test('failures remain retryable and Total marca is a parameter, never interpolated SQL',async()=>{
 const{state,read}=fixture();state.fail=true;await assert.rejects(read(filters));state.fail=false;
 await read({...filters,className:'__TOTAL_BRAND__'});
 assert.equal(state.calls.at(-1).params.className,'__TOTAL_BRAND__');
 assert.equal(state.calls.at(-1).query,SALES_CLASSES_QUERY);
});
test('explicit refresh bypasses the five-minute cache and replaces it for later reads',async()=>{
 const{state,read}=fixture();await read(filters);assert.equal(state.calls.length,2);
 await read(filters);assert.equal(state.calls.length,2);
 await read(filters,{force:true});assert.equal(state.calls.length,4);
 await read(filters);assert.equal(state.calls.length,4);
});

test('TODAS reads totals and class baselines in one bounded query without mixing class rows into totals', async () => {
 const calls=[];
 const row=(className,isTotal,sales)=>({className,isTotal,scenario:'2027_E',month:1,executionDate:'2026-11-01',sales,cost:-sales*.6,
   totalSales:sales,realCost:null,records:1,salesRecords:1,realRecords:0,nullRecords:0,nullCostRecords:0,nullTotalSalesRecords:0});
 const read=createToolboxSalesReader({async createQueryJob(options){calls.push(options);
   if(options.dryRun)return[{metadata:{statistics:{totalBytesProcessed:'280000000'}}}];
   return[{async getQueryResults(){return [[row(null,1,300),row('CALZADO',0,100),row('VESTUARIO',0,200)]];}}];
 }},'us-east4');
 const result=await read({...filters,year:2027,className:'__TOTAL_BRAND__'});
 assert.equal(calls.length,2);assert.equal(calls[1].query,SALES_CLASSES_QUERY);
 assert.equal(calls[1].maximumBytesBilled,String(MAX_SALES_CLASSES_BYTES));
 assert.match(SALES_CLASSES_QUERY,/GROUPING\(className\) AS isTotal/);
 assert.ok(!SALES_CLASSES_QUERY.includes('NEGOCIO_DETALLE'));
 assert.equal(result.scenarios[0].months[0].sales,300);
 assert.equal(result.classes.find(group=>group.className==='CALZADO').scenarios[0].months[0].sales,100);
 assert.equal(result.classes.find(group=>group.className==='VESTUARIO').scenarios[0].months[0].sales,200);
 assert.equal(result.classes[0].scenarios[0].months[1].sales,null);
 result.classes[0].scenarios[0].months[0].sales=-1;
 assert.equal((await read({...filters,year:2027,className:'__TOTAL_BRAND__'})).classes[0].scenarios[0].months[0].sales,100);
 assert.equal(calls.length,2);
});
