import test from 'node:test';import assert from 'node:assert/strict';import{registerHooks}from'node:module';
registerHooks({resolve(s,c,n){if(s.startsWith('.')&&!/\.[a-z]+$/i.test(s)){try{return n(s+'.ts',c);}catch{}}return n(s,c);}});
const{createCollectionPurchasesReader,createBatchCollectionPurchasesReader,MAX_COLLECTION_PURCHASE_BYTES}=await import('./reader.ts');
const{parseCollectionPurchaseFilters}=await import('../../../../../lib/menus/flujo-inventario/reporteria/inventory-collection-purchases.ts');
const filters={brand:'ROCKFORD',className:'__TOTAL_BRAND__',year:2027};
function fixture(){const state={bytes:100,calls:[],rows:[{collection:'VERANO 2027',className:'CALZADO',month:7,purchase:'60.123456789',invalidRecords:0},{collection:'VERANO 2027',className:'VESTUARIO',month:7,purchase:100,invalidRecords:0},{collection:'INVIERNO 2027',className:'CALZADO',month:1,purchase:20,invalidRecords:0}]};const read=createCollectionPurchasesReader({async createQueryJob(options){state.calls.push(options);return options.dryRun?[{metadata:{statistics:{totalBytesProcessed:String(state.bytes)}}}]:[{async getQueryResults(){return[state.rows];}}];}},'us-east4');return{state,read};}
test('collection purchases isolate year, brand, class and collection without collapsing classes or mixing CTO',async()=>{
 const{state,read}=fixture();const r=await read(filters);assert.equal(r.collections.length,2);
 const summer=r.collections.find(c=>c.collection==='VERANO 2027');assert.equal(summer.classes.length,2);assert.equal(summer.classes[0].months[6].value,60.123456789);assert.equal(summer.classes[0].months[0].value,0);
 const q=state.calls[1];assert.deepEqual(q.params,{...filters,totalBrand:'__TOTAL_BRAND__'});assert.match(q.query,/ANIO = @year/);assert.match(q.query,/GROUP BY collection, className, month/);assert.match(q.query,/REPLACE\(TRIM\(COMPRA\)/);assert.ok(!q.query.includes('CTO_ACUM_INGRESO'));assert.equal(q.useQueryCache,false);
 assert.match(q.query,/@className != @totalBrand OR UPPER\(TRIM\(CLASE\)\) NOT IN \('SERVICIOS', 'UNIFORMES'\)/);
 r.collections[0].classes[0].months[6].value=999;assert.equal((await read(filters)).collections[0].classes[0].months[6].value,60.123456789);
});
test('invalid source amounts and duplicate aggregates remain pending; no records produce no fabricated collection',async()=>{
 const{state,read}=fixture();state.rows[0].invalidRecords=1;assert.equal((await read(filters)).collections[0].classes[0].months[6].value,null);
 state.rows[0].invalidRecords=0;state.rows.push({...state.rows[0]});assert.equal((await read(filters)).collections[0].classes[0].months[6].value,null);
 state.rows=[];assert.deepEqual((await read(filters)).collections,[]);
});
test('invalid filters and unsafe scan estimates are rejected before an actual read',async()=>{
 assert.deepEqual(parseCollectionPurchaseFilters(new URLSearchParams('marca=rockford&clase=CALZADO&anio=2027')),{brand:'ROCKFORD',className:'CALZADO',year:2027});
 for(const p of ['marca=ROCKFORD&clase=CALZADO','marca=__ALL_BRANDS__&clase=CALZADO&anio=2027','marca=ROCKFORD&clase=CALZADO&anio=nan'])assert.equal(parseCollectionPurchaseFilters(new URLSearchParams(p)),null);
 for(const bytes of[MAX_COLLECTION_PURCHASE_BYTES+1,NaN]){const{state,read}=fixture();state.bytes=bytes;await assert.rejects(read(filters),e=>e.status===413);assert.equal(state.calls.length,1);}
});
test('a single bounded query returns each requested brand separately, including brands without source rows',async()=>{
 const rows=[{brand:'A',collection:'VERANO 2027',className:'CALZADO',month:7,purchase:10,invalidRecords:0},
  {brand:'B',collection:'VERANO 2027',className:'CALZADO',month:7,purchase:20,invalidRecords:0}];
 const calls=[];const read=createBatchCollectionPurchasesReader({async createQueryJob(options){calls.push(options);return options.dryRun
  ?[{metadata:{statistics:{totalBytesProcessed:'100'}}}]:[{async getQueryResults(){return[rows];}}];}},'us-east4');
 const result=await read({brands:['A','B','C'],className:'__TOTAL_BRAND__',year:2027});
 assert.equal(calls.length,2);assert.deepEqual(calls[1].params.brands,['A','B','C']);
 assert.match(calls[1].query,/IN UNNEST\(@brands\)/);assert.match(calls[1].query,/GROUP BY brand, collection, className, month/);
 assert.match(calls[1].query,/NOT IN \('SERVICIOS', 'UNIFORMES'\)/);
 assert.equal(result.responses[0].collections[0].classes[0].months[6].value,10);
 assert.equal(result.responses[1].collections[0].classes[0].months[6].value,20);
 assert.deepEqual(result.responses[2].collections,[]);
});
