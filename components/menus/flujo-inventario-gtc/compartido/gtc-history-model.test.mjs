import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync } from 'node:fs';
registerHooks({resolve(specifier,context,next){try{return next(specifier,context);}catch(e){const url=new URL(specifier+'.ts',context.parentURL);if(existsSync(url))return{url:url.href,shortCircuit:true};throw e;}}});
const { parseGtcHistoryFilters: parse, gtcHistoryParams, gtcHistoryQueryParams, buildGtcHistoryMonths: months, gtcHistoryTotals: totals } = await import('./gtc-history-model.ts');
const { GTC_ALL, gtcValue } = await import('../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog.ts');
const filters = { brand:'CATERPILLAR',className:'CALZADO',year:2026,collection:gtcValue('INVIERNO-2026'),gender:gtcValue('HOMBRE'),type:gtcValue('BOTIN') };
const point=(month,sales,cost,units=1,overrides={})=>({year:2026,month,records:2,sales,cost,units,invalidSales:0,invalidCost:0,invalidUnits:0,...overrides});

test('filters preserve independent movement year and distinguish Todos, NULL and real category strings',()=>{
 assert.deepEqual(parse(gtcHistoryParams(filters)),filters);
 assert.equal(parse(gtcHistoryParams({...filters,collection:gtcValue('INVIERNO-2027')})).year,2026);
 for(const collection of [GTC_ALL,gtcValue(null),gtcValue('NO CLASIFICADO'),gtcValue(GTC_ALL)]){
  const f=parse(gtcHistoryParams({...filters,collection}));assert.equal(f.collection,collection);
  assert.equal(gtcHistoryQueryParams(f).allCollections,collection===GTC_ALL);
 }
 for(const change of [{year:0},{className:'__OTHER__'},{brand:'__ALL__'},{gender:'HOMBRE'},{type:'42'},{collection:'""'}])assert.equal(parse(gtcHistoryParams({...filters,...change})),null);
 const injection="X' OR TRUE --";
 assert.equal(gtcHistoryQueryParams(parse(gtcHistoryParams({...filters,collection:gtcValue(injection)}))).collection,injection);
});
test('missing months are not zero; recorded zeros have a noncalculable margin',()=>{
 const rows=months(filters,[point(1,0,0,0)]);
 assert.equal(rows[0].present,true);assert.equal(rows[0].sales,0);assert.equal(rows[0].marginStatus,'not-calculable');
 assert.equal(rows[1].records,0);assert.equal(rows[1].present,false);
 for(const field of ['sales','cost','units','margin'])assert.equal(rows[1][field],null);
 assert.equal(totals(months(filters,[])).sales,null);
});
test('monetary scaling occurs once, signed values remain intact and margin uses aggregated amounts',()=>{
 const rows=months(filters,[point(1,2e6,.5e6,3),point(2,8e6,4.5e6,5),point(3,-1e6,-.4e6,-1)]);
 assert.equal(rows[0].sales,2);assert.equal(rows[0].cost,.5);assert.equal(rows[0].units,3);assert.equal(rows[0].margin,75);
 assert.equal(rows[2].sales,-1);assert.equal(rows[2].cost,-.4);
 assert.equal(totals(rows).margin,(9-4.6)/9*100);
});
test('null and invalid measures stay pending; duplicate diagnostics never deduplicate amounts',()=>{
 const rows=months(filters,[point(9,2e6,1e6,20),point(8,3e6,null,1,{invalidCost:1}),point(7,Infinity,1,1,{invalidSales:1})]);
 assert.equal(rows[8].sales,2);assert.equal(rows[8].records,2);assert.match(rows[8].warnings.join(' '),/repetidos/);
 assert.equal(rows[7].cost,null);assert.equal(rows[7].marginStatus,'pending');assert.equal(rows[6].sales,null);
 assert.equal(totals(rows).cost,null);
 assert.throws(()=>months(filters,[point(1,1,1),point(1,1,1)]),/Duplicate/);
 assert.throws(()=>months(filters,[point(1,1,1,1,{year:2027})]),/Invalid/);
});
