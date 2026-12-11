import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync } from 'node:fs';
registerHooks({resolve(s,c,next){try{return next(s,c);}catch(error){if(s.startsWith('.')&&c.parentURL)for(const ext of ['.ts','.tsx']){const u=new URL(s+ext,c.parentURL);if(existsSync(u))return{url:u.href,shortCircuit:true};}throw error;}}});
const {createTbxPresentation}=await import('./planning-tbx-presentation.ts');
const {TBX_TABLES,TBX_COMMERCIAL_REFERENCE_CONTRACT,validateTbxBundle}=await import('./planning-tbx-model.ts');
const {variationFromSales}=await import('./planning-model.ts');
const all='__GTC_ALL__',now=Date.now(),context={brand:'CATERPILLAR',className:'CALZADO',year:2026},identity={model:'tbx',permissionScope:'test'};
const scope={...context,collection:all,gender:'"MUJER"',type:'"BOTIN"'};
const row=(year,month,sales='100000000',extra={})=>({ANO:year,MES:month,GENERO_ID:102,GENERO_NAME:'MUJER',TIPO_NAME:'BOTIN',COLECCION_NAME:'INVIERNO',CANAL_NAME:'BRICK & LIFE',source_rows:1,known_sales_rows:sales===null?0:1,known_cost_rows:0,known_unit_rows:0,sales_original_unit:sales,cost_original_unit:null,units_original:null,...extra});
function bundle(rows=[row(2026,1),row(2025,1,'80000000')]){return {schemaVersion:1,model:'tbx',identity,context,sourceKey:'original-test',
 checkedAt:new Date(now).toISOString(),fetchedAt:new Date(now).toISOString(),expiresAt:new Date(now+300000).toISOString(),
 commercialReference:{contract:TBX_COMMERCIAL_REFERENCE_CONTRACT,year:2025,revision:'commercial-r1',extraction:'complete-context'},
 tables:{stock:{table:TBX_TABLES.stock,revision:'stock-r1',rows:[]},receipts:{table:TBX_TABLES.receipts,revision:'receipts-r1',rows:[]},commercial:{table:TBX_TABLES.commercial,revision:'commercial-r1',rows}},
 unitPolicy:'unconfirmed-original-units',stockPolicy:'unconfirmed-snapshot-no-sum',capabilities:{read:true,edit:false,project:false,applyFinancial:false},stats:[]};}
const view=(b=bundle(),selection=scope)=>createTbxPresentation(b,()=>now).read(selection);
const cell=(v,m=1)=>v.rows.find(r=>r.id==='variation').cells[m-1];
const period=(v,p)=>v.rows.find(r=>r.id==='variation').periodCells[p];
const full=(count=12)=>Array.from({length:count},(_,i)=>[row(2026,i+1),row(2025,i+1,'80000000')]).flat();

test('direct same-source variation reuses the existing formula with no stock, cost, receipts or adjustment requirements',()=>{
 const v=view();assert.equal(cell(v).value,variationFromSales(80,100));assert.equal(cell(v).value,25);
 assert.equal(cell(v).availability,'provisional');assert.equal(cell(v).unit,'percent');assert.match(cell(v).provenance,/referencia 2025/);
 assert.match(cell(v).tooltipExplanation,/Venta 2026: 100 MM CLP; referencia 2025: 80 MM CLP/);
 for(const id of ['cost','margin','opening','closing','adjustments','gmroi'])assert.equal(v.rows.find(r=>r.id===id).cells[0].value,null);
});
test('legacy annual bundles remain readable without falsely certifying a historical reference',()=>{
 const b=bundle([row(2026,1)]);delete b.commercialReference;assert.equal(validateTbxBundle(b,context,identity,now),b);
 const c=cell(view(b));assert.equal(c.value,null);assert.match(c.provenance,/lectura autorizada independiente/);
});
test('unmarked previous-year rows cannot bypass the reference contract',()=>{
 const b=bundle();delete b.commercialReference;assert.throws(()=>validateTbxBundle(b,context,identity,now),/fuera del contexto/);
 assert.equal(cell(view(b)).value,null);
});
for(const [field,value] of [['year',2024],['revision','another-revision'],['contract','foreign-contract'],['extraction','partial-context']])test('incompatible reference '+field+' is rejected and never calculated',()=>{
 const b=bundle();b.commercialReference[field]=value;assert.throws(()=>validateTbxBundle(b,context,identity,now),/Referencia comercial/);assert.equal(cell(view(b)).value,null);
});
test('contract admits only selected/prior commercial years and keeps original stock/receipt date restrictions',()=>{
 assert(validateTbxBundle(bundle(),context,identity,now));
 const b=bundle([row(2024,1)]);assert.throws(()=>validateTbxBundle(b,context,identity,now),/fuera del contexto/);
 const c=bundle();c.tables.receipts.rows=[{...row(2025,1),receipts_original_unit:'5'}];assert.throws(()=>validateTbxBundle(c,context,identity,now),/fuera del contexto/);
});
test('each scope sums its own sales including unattributed parent amounts without distributing from another level',()=>{
 const rows=[row(2026,1),row(2025,1,'80000000'),row(2026,1,'50000000',{TIPO_NAME:'ZAPATILLA'}),row(2025,1,'10000000',{TIPO_NAME:'ZAPATILLA'}),
 row(2026,1,'10000000',{GENERO_ID:null,GENERO_NAME:null,TIPO_NAME:null}),row(2025,1,'5000000',{GENERO_ID:null,GENERO_NAME:null,TIPO_NAME:null})];
 const b=bundle(rows);assert.equal(cell(view(b)).value,25);assert.equal(cell(view(b,{...scope,type:all})).value,variationFromSales(90,150));
 assert.equal(cell(view(b,{...scope,gender:all,type:all})).value,variationFromSales(95,160));
});
for(const year of [2025,2026])for(const kind of ['absent','null','partial','invalid'])test(year+' '+kind+' sales keep monthly variation pending',()=>{
 const rows=[row(2026,1),row(2025,1,'80000000')],index=year===2026?0:1;
 if(kind==='absent')rows.splice(index,1);if(kind==='null')rows[index]=row(year,1,null);
 if(kind==='partial')rows[index]={...rows[index],source_rows:2,known_sales_rows:1};
 if(kind==='invalid')rows[index]={...rows[index],sales_original_unit:'not-an-amount'};
 assert.equal(cell(view(bundle(rows))).value,null);
});
for(const reference of ['0','-1000000'])test('nonpositive monthly reference '+reference+' is not a denominator',()=>assert.equal(cell(view(bundle([row(2026,1),row(2025,1,reference)]))).value,null));
test('confirmed zero current sales yields minus one hundred while negative current sales stays pending',()=>{
 assert.equal(cell(view(bundle([row(2026,1,'0'),row(2025,1)]))).value,-100);
 assert.equal(cell(view(bundle([row(2026,1,'-1'),row(2025,1)]))).value,null);
});
test('August variation is calculable when its sales are complete despite all costs being null',()=>{
 const v=view(bundle([row(2026,8),row(2025,8,'50000000')]));assert.equal(cell(v,8).value,100);
 assert.equal(v.rows.find(r=>r.id==='margin').cells[7].value,null);assert.equal(v.rows.find(r=>r.id==='gmroi').cells[7].value,null);
});
test('H1 is the relation of original monetary sums, not the mean of monthly percentages',()=>{
 const rows=Array.from({length:6},(_,i)=>[row(2026,i+1,i===0?'200000000':'900000000'),row(2025,i+1,i===0?'100000000':'1000000000')]).flat();
 const v=view(bundle(rows)),p=period(v,1);assert.equal(p.value,variationFromSales(5100,4700));assert.notEqual(p.value,(100-10*5)/6);
 assert.deepEqual(p.coverage.expectedMonths,[1,2,3,4,5,6]);assert.match(p.provenance,/no promedio de porcentajes/);
});
test('an observed zero reference remains part of complete period sums without fabricating a monthly ratio',()=>{
 const rows=full(6);rows.find(r=>r.ANO===2025&&r.MES===1).sales_original_unit='0';const v=view(bundle(rows));
 assert.equal(cell(v).value,null);assert.equal(period(v,1).value,variationFromSales(400,600));
});
test('H2 and annual stay pending for incomplete current or reference periods instead of comparing unmatched sums',()=>{
 const v=view(bundle(full(8)));assert.equal(period(v,1).value,25);assert.equal(period(v,2).value,null);assert.equal(period(v,'year').value,null);
 const b=bundle(full());b.tables.commercial.rows=b.tables.commercial.rows.filter(r=>!(r.ANO===2025&&r.MES===3));
 assert.equal(period(view(b),1).value,null);assert.equal(period(view(b),'year').value,null);
});
test('complete H2 and annual reuse the existing ratio on each complete pair of periods',()=>{
 const v=view(bundle(full()));assert.equal(period(v,2).value,25);assert.equal(period(v,'year').value,25);
});
test('whole-period zero or negative reference totals stay pending',()=>{
 for(const amount of ['0','-1000000']){
 const rows=full(6).map(r=>r.ANO===2025?{...r,sales_original_unit:amount}:r);assert.equal(period(view(bundle(rows)),1).value,null);}
});
test('comparison metadata exposes the same original numerator, reference, monetary difference and source as the row',()=>{
 const v=view(),c=v.salesComparison({kind:'month',year:2026,month:1});
 assert.equal(c.referenceYear,2025);assert.equal(c.comparisonValidated,true);assert.equal(c.comparableSales.value,100);assert.equal(c.referenceSales.value,80);
 assert.equal(c.difference.value,20);assert.equal(c.variation.value,cell(v).value);assert.equal(c.referenceSource.table,TBX_TABLES.commercial);
 const p=view(bundle(full(6))).salesComparison({kind:'semester',year:2026,period:1});assert.equal(p.comparisonValidated,true);assert.equal(p.referenceSales.value,480);
});
test('reference-only dimensions never leak into current catalog, channel breakdowns or ordinary current-year financial rows',()=>{
 const b=bundle([row(2026,1),row(2025,1,'80000000'),row(2025,1,'7000000',{GENERO_NAME:'OLD ONLY',TIPO_NAME:'OLD TYPE',CANAL_NAME:'OLD CHANNEL'})]);
 const adapter=createTbxPresentation(b,()=>now),v=adapter.read(scope);assert(!adapter.catalog.combinations.some(c=>c.gender==='OLD ONLY'));
 assert(!v.rows.find(r=>r.id==='sales').breakdown.some(c=>c.label==='OLD CHANNEL'));assert.equal(v.rows.find(r=>r.id==='sales').cells[0].value,100);
});
test('presentation leaves originals immutable, caches the same scope and preserves expired-data protection and read-only capabilities',()=>{
 const b=bundle(),before=JSON.stringify(b);let clock=now;const a=createTbxPresentation(b,()=>clock);assert.equal(a.read(scope),a.read(scope));assert.equal(JSON.stringify(b),before);
 clock=now+300001;assert.throws(()=>a.read(scope),/vencido/);assert.equal(b.capabilities.edit,false);assert.equal(b.capabilities.project,false);
});
