import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync } from 'node:fs';
registerHooks({resolve(s,c,n){try{return n(s,c);}catch(e){if(s.startsWith('.')){const u=new URL(s+'.ts',c.parentURL);if(existsSync(u))return{url:u.href,shortCircuit:true};}throw e;}}});
const {intermediatePlanningRows:build}=await import('./intermediate-planning-rows.ts');
const {buildGtcHistoryMonths,gtcHistoryTotals}=await import('./gtc-history-model.ts');
const scope={brand:'CATERPILLAR',className:'CALZADO',year:2026,collection:'__GTC_ALL__',gender:'"MUJER"',type:'__GTC_ALL__'};
function fixture(filters=scope,raw=Array.from({length:12},(_,i)=>({year:2026,month:i+1,records:1,sales:200e6,cost:60e6,units:10,invalidSales:0,invalidCost:0,invalidUnits:0}))){
 const rows=buildGtcHistoryMonths(filters,raw);return{source:'bigquery',table:'verified-test-commercial',filters,rows,sourceModifiedAt:'2026-11-11T00:00:00Z',
 snapshotTime:'2026-11-20T00:00:00Z',fetchedAt:'2026-11-20T00:00:00Z',expiresAt:'2099-01-01T00:00:00Z',
 totals:gtcHistoryTotals(rows),monthsWithRecords:rows.filter(r=>r.present).map(r=>r.month),monthsWithoutRecords:rows.filter(r=>!r.present).map(r=>r.month),warnings:['Source coverage warning'],estimatedBytes:0,billedBytes:0};
}
const row=(rows,id)=>rows.find(r=>r.id===id);
test('one grid contract contains eleven concepts, twelve months and three periods',()=>{
 const rows=build(scope,fixture(),'ready');assert.equal(rows.length,11);
 for(const r of rows){assert.equal(r.cells.length,12);assert.equal(Object.keys(r.periodCells).length,3);assert.ok(r.cells.every(c=>c.kind==='value'));}
 assert.equal(row(rows,'sales').label,'Venta neta observada');
});
test('commercial values use the existing observed contract, without multiplying shares',()=>{
 const rows=build(scope,fixture(),'ready');
 assert.equal(row(rows,'sales').cells[0].value,200);assert.equal(row(rows,'cost').cells[0].value,60);
 assert.equal(row(rows,'margin').cells[0].value,70);assert.equal(row(rows,'sales').cells[0].availability,'observed');
});
test('financial concepts remain unconnected for every month and total',()=>{
 const rows=build(scope,fixture(),'ready');for(const id of ['variation','opening','receipts','adjustments','closing','financial-days','coverage-days','gmroi']){
  const r=row(rows,id);for(const c of [...r.cells,...Object.values(r.periodCells)]){assert.equal(c.value,null);assert.equal(c.emptyLabel,'—');assert.equal(c.availability,'not-connected');}
 }
});
test('registered zero remains numeric and absence of rows is a different state',()=>{
 const data=fixture();data.rows[0]={...data.rows[0],sales:0};
 const rows=build(scope,data,'ready');assert.equal(row(rows,'sales').cells[0].value,0);assert.match(row(rows,'sales').cells[0].provenance,/cero registrado/);
 const absent=build(scope,fixture(scope,[]),'ready');assert.equal(row(absent,'sales').cells[0].availability,'no-records');assert.equal(row(absent,'sales').cells[0].value,null);
});
test('errors and loading never claim absence of records or reuse old values',()=>{
 for(const state of ['error','loading']){const rows=build(scope,fixture(),state,'reader failure');assert.equal(row(rows,'sales').cells[0].value,null);assert.equal(row(rows,'sales').cells[0].availability,state==='error'?'source-error':'loading');}
});
test('foreign context responses are rejected and cannot leak commercial amounts',()=>{
 const rows=build({...scope,type:'"BOTIN"'},fixture(),'ready');assert.equal(row(rows,'sales').cells[0].value,null);assert.equal(row(rows,'sales').cells[0].availability,'source-error');
});
test('full-period totals reuse the established semester and annual rules',()=>{
 const rows=build(scope,fixture(),'ready');assert.equal(row(rows,'sales').periodCells[1].value,1200);
 assert.equal(row(rows,'sales').periodCells[2].value,1200);assert.equal(row(rows,'sales').periodCells.year.value,2400);
 assert.equal(row(rows,'margin').periodCells.year.value,70);
});
test('missing a month prevents a complete H1 or annual total while preserving H2',()=>{
 const data=fixture();data.rows[2]={...data.rows[2],present:false,records:0,sales:null,cost:null,margin:null};
 const rows=build(scope,data,'ready');for(const p of [1,'year']){assert.equal(row(rows,'sales').periodCells[p].value,null);assert.equal(row(rows,'sales').periodCells[p].emptyLabel,'Parcial');}
 assert.equal(row(rows,'sales').periodCells[2].value,1200);
});
test('aggregate margin is weighted from amounts, not an average of monthly percentages',()=>{
 const data=fixture();data.rows=data.rows.map((r,i)=>({...r,sales:i===0?100:i===1?900:0,cost:i<2?90:0,margin:i===0?10:i===1?90:null}));
 const rows=build(scope,data,'ready');assert.equal(row(rows,'margin').periodCells.year.value,82);
});
test('one invalid commercial measure does not hide another valid observed measure',()=>{
 const data=fixture();data.rows[0]={...data.rows[0],sales:null,margin:null,marginStatus:'pending'};
 const rows=build(scope,data,'ready');assert.equal(row(rows,'sales').cells[0].availability,'invalid');assert.equal(row(rows,'cost').cells[0].value,60);
});
test('negative observations remain visible and quality warnings retain provenance',()=>{
 const data=fixture();data.rows[8]={...data.rows[8],cost:-4};
 const rows=build(scope,data,'ready');const c=row(rows,'cost').cells[8];assert.equal(c.value,-4);assert.equal(c.negative,true);assert.match(c.provenance,/registros repetidos/);
});
test('KEDS with no rows has neutral financial states and no borrowed CATERPILLAR figures',()=>{
 const keds={...scope,brand:'KEDS'};const rows=build(keds,fixture(keds,[]),'ready');
 assert.ok(row(rows,'sales').cells.every(c=>c.value===null&&c.availability==='no-records'));
 assert.ok(row(rows,'closing').cells.every(c=>c.value===null&&c.availability==='not-connected'));
});

test('invalid amounts with existing records never label totals as absent records',()=>{
 const data=fixture();data.rows=data.rows.map(r=>({...r,sales:null,cost:null,margin:null,marginStatus:'pending'}));
 const rows=build(scope,data,'ready');assert.equal(row(rows,'sales').periodCells.year.availability,'invalid');
 assert.equal(row(rows,'cost').periodCells[1].availability,'invalid');
});
