import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {existsSync,readFileSync} from 'node:fs';
registerHooks({resolve(s,c,next){try{return next(s,c);}catch(e){if(s.startsWith('.')&&c.parentURL)for(const ext of ['.ts','.tsx']){const u=new URL(s+ext,c.parentURL);if(existsSync(u))return{url:u.href,shortCircuit:true};}throw e;}}});
const {createTbxPresentation}=await import('./planning-tbx-presentation.ts');
const {createTbxCommercialPlan}=await import('./planning-tbx-commercial.ts');
const {TBX_TABLES,TBX_COMMERCIAL_REFERENCE_CONTRACT}=await import('./planning-tbx-model.ts');
const {calculatePlanningCoverageDays}=await import('../../flujo-inventario/compartido/planning-coverage-days.ts');
const all='__GTC_ALL__',now=Date.now(),context={brand:'CATERPILLAR',className:'CALZADO',year:2026};
const scope={...context,gender:all,type:all,collection:all},typeScope={...scope,gender:'"MUJER"',type:'"BOTIN"'};
function commercial(year,month,type,sales,cost,gender='MUJER') {return {ANO:year,MES:month,GENERO_ID:gender==='MUJER'?102:101,GENERO_NAME:gender,TIPO_NAME:type,COLECCION_NAME:'INVIERNO',CANAL_NAME:'BRICK & LIFE',source_rows:1,
 known_sales_rows:sales===null?0:1,known_cost_rows:cost===null?0:1,known_unit_rows:0,sales_original_unit:sales===null?null:String(sales),cost_original_unit:cost===null?null:String(cost),units_original:null};}
function bundle(){
 const commercialRows=[],stocks=[];
 for(const [type,gender,base] of [['BOTIN','MUJER',100000000],['ZAPATILLA','MUJER',200000000],['BOTIN','HOMBRE',300000000]]){
  for(let m=1;m<=12;m++)commercialRows.push(commercial(2025,m,type,base,base*.4,gender));
  for(let m=1;m<=8;m++){commercialRows.push(commercial(2026,m,type,base*1.2,m===8?null:base*.48,gender));stocks.push({ANO:2026,MES:m,GENERO_ID:gender==='MUJER'?102:101,GENERO_NAME:gender,TIPO_NAME:type,COLECCION_NAME:'INVIERNO',TIENDA_NAME:'A',STOCK_COST:String(base),STOCK_UNIT:1});}
 }
 return {schemaVersion:1,model:'tbx',identity:{model:'tbx',permissionScope:'test-a'},context,sourceKey:'r1',checkedAt:new Date(now).toISOString(),fetchedAt:new Date(now).toISOString(),expiresAt:new Date(now+300000).toISOString(),
 commercialReference:{contract:TBX_COMMERCIAL_REFERENCE_CONTRACT,year:2025,revision:'commercial-r1',extraction:'complete-context'},
 tables:{commercial:{table:TBX_TABLES.commercial,revision:'commercial-r1',rows:commercialRows},stock:{table:TBX_TABLES.stock,revision:'stock-r1',rows:stocks},receipts:{table:TBX_TABLES.receipts,revision:'receipts-r1',rows:[]}},
 unitPolicy:'unconfirmed-original-units',stockPolicy:'unconfirmed-snapshot-no-sum',capabilities:{read:true,edit:false,project:false,applyFinancial:false},stats:[]};
}
const view=(b=bundle(),s=typeScope)=>createTbxPresentation(b,()=>now).read(s),cell=(v,id,m=1)=>v.rows.find(r=>r.id===id).cells[m-1];
const near=(a,b)=>assert(a!==null&&Math.abs(a-b)<1e-9,`${a} != ${b}`);

test('auxiliary 2027 derives growth from the complete effective 2026 close and 2025 reference',()=>{
 const b=bundle(),p=createTbxPresentation(b,()=>now),h=p.auxiliaryCommercialHorizon(typeScope);
 assert.equal(h.state,'available');near(h.growthFactor,1.2);near(h.referenceSales2025,1200);near(h.closingSales2026,1440);
 assert.equal(h.months.length,12);for(const m of h.months){near(m.sales,144);near(m.cost,57.6);near(m.margin,60);assert.equal(m.year,2027);}
 assert.equal(h.months[0].baseCostBasis,'observed');assert.equal(h.months[7].baseCostBasis,'estimated');assert.equal(h.months[11].baseSalesBasis,'estimated');
 assert.match(h.provenance,/supuesto provisional/);assert.match(h.provenance,/no alimenta este horizonte/);
});
test('coverage excludes the closing month and uses exactly the following twelve monthly costs',()=>{
 const c=cell(view(),'coverage-days',8),b=c.coverageDaysBasis;
 near(b.futureCost,4*48+8*57.6);near(c.value,100/((4*48+8*57.6)/360));
 assert.equal(b.window.length,12);assert.deepEqual(b.window[0],{year:2026,month:9,cost:48,basis:'estimated'});assert.equal(b.window.at(-1).year,2027);assert.equal(b.window.at(-1).month,8);
 assert(!b.window.some(p=>p.year===2026&&p.month===8));assert.match(c.status,/Est.*Cond/);assert.match(c.provenance,/360/);
});
test('the existing coverage calculator produces the exact same ratio over the published window',()=>{
 const c=cell(view(),'coverage-days',1),b=c.coverageDaysBasis;
 const rows=[{year:2026,month:1,cost:999999,closing:100},...b.window.map(p=>({...p,closing:null}))];
 assert.equal(c.value,calculatePlanningCoverageDays(rows,2026,1).value);assert.equal(b.window[0].month,2);assert.equal(b.window.at(-1).year,2027);assert.equal(b.window.at(-1).month,1);
});
test('August estimated cost participates in the authorized mixed indicators without replacing its original null',()=>{
 const b=bundle(),before=JSON.stringify(b),v=view(b),cost=cell(v,'cost',8),dc=cell(v,'coverage-days',1);
 assert.equal(cost.monetary.originalAmount,null);assert.equal(cost.commercialEstimate.originalValue,null);near(cost.value,48);
 assert(dc.coverageDaysBasis.window.some(p=>p.year===2026&&p.month===8&&p.cost===48&&p.basis==='estimated'));
 assert(cell(v,'financial-days',8).value>0);assert(cell(v,'gmroi',8).value>0);assert.equal(cell(v,'financial-days',8).indicatorBasis.kind,'mixed');assert.equal(cell(v,'gmroi',8).indicatorBasis.kind,'mixed');assert.equal(cell(v,'adjustments',8).value,null);assert.equal(JSON.stringify(b),before);
});
test('H1 uses June and H2/year use the authorized projected December close',()=>{
 const v=view(),row=v.rows.find(r=>r.id==='coverage-days');assert.equal(row.periodCells[1].value,row.cells[5].value);
 const average=row.cells.slice(0,6).reduce((n,c)=>n+c.value,0)/6;assert.notEqual(row.periodCells[1].value,average);
 assert.match(row.periodCells[1].provenance,/junio/);assert.equal(row.periodCells[2].value,row.cells[11].value);assert.equal(row.periodCells.year.value,row.cells[11].value);assert(row.cells[11].value>0);
});
test('September-December use the authorized conditional scenario without changing source observations',()=>{
 const b=bundle(),before=JSON.stringify(b),v=view(b);for(let m=9;m<=12;m++){assert(cell(v,'coverage-days',m).value>=0);assert(cell(v,'closing',m).value>=0);assert(cell(v,'receipts',m).inventoryProjection);assert(cell(v,'stock-target',m).value>=0);}assert.equal(JSON.stringify(b),before);
});
test('a newly present September stock does not widen the authorized coverage period automatically',()=>{
 const b=bundle();b.tables.stock.rows.push({...b.tables.stock.rows[0],MES:9,STOCK_COST:'123000000'});const v=view(b);assert.equal(cell(v,'closing',9).value,123);assert.equal(cell(v,'coverage-days',9).value,null);
});
test('SANDALIA stays pending despite a complete prior series and observed stocks',()=>{
 const b=bundle();for(const r of structuredClone(b.tables.commercial.rows).filter(r=>r.TIPO_NAME==='BOTIN'&&r.GENERO_NAME==='MUJER'))b.tables.commercial.rows.push({...r,TIPO_NAME:'SANDALIA'});
 for(const r of structuredClone(b.tables.stock.rows).filter(r=>r.TIPO_NAME==='BOTIN'&&r.GENERO_NAME==='MUJER'))b.tables.stock.rows.push({...r,TIPO_NAME:'SANDALIA'});
 const s={...typeScope,type:'"SANDALIA"'},p=createTbxPresentation(b,()=>now),h=p.auxiliaryCommercialHorizon(s);assert.equal(h.growthFactor,null);assert.equal(h.state,'pending');assert(h.months.every(m=>m.sales===null&&m.cost===null));assert.equal(cell(p.read(s),'coverage-days',8).value,null);
});
test('missing historical sales or missing reference contract cannot fabricate a full annual growth factor',()=>{
 for(const mode of ['reference-contract','past-sale']){const b=bundle();if(mode==='reference-contract')delete b.commercialReference;else b.tables.commercial.rows=b.tables.commercial.rows.filter(r=>!(r.ANO===2025&&r.MES===3));
  const p=createTbxPresentation(b,()=>now),h=p.auxiliaryCommercialHorizon(scope);assert.equal(h.growthFactor,null);assert(h.months.every(m=>m.cost===null));assert.equal(cell(p.read(scope),'coverage-days',1).value,null);
 }
});
test('a null observed cost remains null, and every affected incomplete forward window stays pending',()=>{
 const b=bundle(),r=b.tables.commercial.rows.find(r=>r.ANO===2026&&r.MES===2&&r.TIPO_NAME==='BOTIN'&&r.GENERO_NAME==='MUJER');r.cost_original_unit=null;r.known_cost_rows=0;
 const p=createTbxPresentation(b,()=>now),h=p.auxiliaryCommercialHorizon(typeScope);assert.equal(h.months[1].cost,null);const v=p.read(typeScope);
 for(let m=1;m<=8;m++){assert.equal(cell(v,'coverage-days',m).value,null);assert(cell(v,'coverage-days',m).coverageDaysBasis.missingMonths.length>0);}assert.equal(cell(v,'cost',2).value,null);
});
test('negative source costs are preserved rather than clipped, but cannot certify a coverage window',()=>{
 const b=bundle();const r=b.tables.commercial.rows.find(r=>r.ANO===2026&&r.MES===2&&r.TIPO_NAME==='BOTIN'&&r.GENERO_NAME==='MUJER');r.cost_original_unit='-1000000';
 const v=view(b);assert.equal(cell(v,'cost',2).value,-1);assert.equal(cell(v,'coverage-days',1).value,null);assert.equal(createTbxPresentation(b,()=>now).auxiliaryCommercialHorizon(typeScope).months[1].cost,null);
});
test('a recorded zero closing is a genuine zero coverage when all forward costs are compatible',()=>{
 const b=bundle(),r=b.tables.stock.rows.find(r=>r.MES===8&&r.TIPO_NAME==='BOTIN'&&r.GENERO_NAME==='MUJER');r.STOCK_COST='0';const v=view(b);assert.equal(cell(v,'closing',8).value,0);assert.equal(cell(v,'coverage-days',8).value,0);
});
test('negative, null or repeated stock keys do not authorize coverage and their originals remain unchanged',()=>{
 for(const kind of ['negative','null','duplicate']){const b=bundle(),r=b.tables.stock.rows.find(r=>r.MES===8&&r.TIPO_NAME==='BOTIN'&&r.GENERO_NAME==='MUJER');if(kind==='duplicate')b.tables.stock.rows.push({...r});else r.STOCK_COST=kind==='null'?null:'-1000000';const before=JSON.stringify(b);
  const v=view(b);assert.equal(cell(v,'coverage-days',8).value,null);if(kind==='negative')assert.equal(cell(v,'closing',8).value,-1);assert.equal(JSON.stringify(b),before);
 }
});
test('confirmed zero monthly costs stay zero, while a zero twelve-month denominator stays not calculable',()=>{
 const b=bundle();for(const r of b.tables.commercial.rows){r.cost_original_unit='0';r.known_cost_rows=1;}
 const p=createTbxPresentation(b,()=>now),h=p.auxiliaryCommercialHorizon(typeScope);assert(h.months.every(m=>m.cost===0));const c=cell(p.read(typeScope),'coverage-days',8);assert.equal(c.value,null);assert.equal(c.availability,'not-calculable');assert.equal(c.emptyLabel,'Pend.');
});
test('receipts and adjustment completeness do not gate the independent cost/stock coverage inputs',()=>{
 const b=bundle(),v=view(b);assert.equal(cell(v,'receipts',1).value,null);assert.equal(cell(v,'adjustments',1).value,null);assert(cell(v,'coverage-days',1).value>0);
});
test('each financial level uses its own stock and own cost horizon, without averaging Type coverage',()=>{
 const b=bundle();for(const r of b.tables.stock.rows)if(r.GENERO_NAME==='HOMBRE')r.STOCK_COST='900000000';
 const p=createTbxPresentation(b,()=>now),general=p.read(scope),woman=p.read({...scope,gender:'"MUJER"'}),type=p.read(typeScope);
 for(const v of [general,woman,type]){const c=cell(v,'coverage-days',8);near(c.value,c.coverageDaysBasis.stock/(c.coverageDaysBasis.futureCost/360));}
 assert.notEqual(cell(general,'coverage-days',8).value,cell(woman,'coverage-days',8).value);
});
test('horizon and scope caches retain expiry, context and revision isolation',()=>{
 const b=bundle();let clock=now;const p=createTbxPresentation(b,()=>clock),h=p.auxiliaryCommercialHorizon(typeScope);assert.equal(p.auxiliaryCommercialHorizon(typeScope),h);
 assert.notEqual(p.auxiliaryCommercialHorizon(scope),h);assert.throws(()=>p.auxiliaryCommercialHorizon({...scope,brand:'KEDS'}),/otro contexto/);assert.throws(()=>p.auxiliaryCommercialHorizon({...scope,year:2027}),/otro contexto/);
 const other=structuredClone(b);other.sourceKey='other-revision';other.identity.permissionScope='other-permissions';const second=createTbxPresentation(other,()=>now).auxiliaryCommercialHorizon(typeScope);assert.notEqual(second,h);assert.equal(second.sourceKey,'other-revision');
 clock=now+300001;assert.throws(()=>p.auxiliaryCommercialHorizon(typeScope),/vencido/);
});
test('a validity-only renewal retains identical financial horizon and coverage values',()=>{
 const b=bundle(),a=createTbxPresentation(b,()=>now),renewed={...b,checkedAt:new Date(now+1).toISOString(),expiresAt:new Date(now+900000).toISOString()},c=createTbxPresentation(renewed,()=>now+1);
 assert.deepEqual(a.auxiliaryCommercialHorizon(typeScope).months,c.auxiliaryCommercialHorizon(typeScope).months);assert.equal(cell(a.read(typeScope),'coverage-days',8).value,cell(c.read(typeScope),'coverage-days',8).value);
});
test('a mismatched collection remains pending rather than borrowing another selection horizon',()=>{
 const p=createTbxPresentation(bundle(),()=>now),s={...scope,collection:'"INVIERNO"'};assert.equal(p.auxiliaryCommercialHorizon(s).state,'pending');assert.equal(cell(p.read(s),'coverage-days',8).value,null);
});
test('duplicate base months and zero prior annual sales cannot produce a compatible forecast',()=>{
 const b=bundle(),p=createTbxCommercialPlan(b),base=Array.from({length:12},(_,i)=>({month:i+1,sales:120,cost:48,salesCompatible:true,costCompatible:true,salesBasis:'observed',costBasis:'observed'}));
 const dup=[...base.slice(0,11),base[0]];assert.equal(p.horizon(typeScope,dup).growthFactor,null);
 for(const r of b.tables.commercial.rows)if(r.ANO===2025)r.sales_original_unit='0';assert.equal(createTbxCommercialPlan(b).horizon(scope,base).growthFactor,null);
});
test('source bundles and editing flags stay intact while future targets are conditional',()=>{
 const b=bundle(),before=JSON.stringify(b),p=createTbxPresentation(b,()=>now);p.auxiliaryCommercialHorizon(scope);const v=p.read(typeScope);
 for(const id of ['stock-target','gap']){assert(v.rows.find(r=>r.id===id).cells.slice(0,8).every(c=>c.value===null));assert(v.rows.find(r=>r.id===id).cells.slice(8).every(c=>c.inventoryProjection));}assert.equal(JSON.stringify(b),before);assert.equal(b.capabilities.edit,false);assert.equal(b.capabilities.applyFinancial,false);
});
test('production horizon does not reference saved diagnostic files, BigQuery clients, M2 or current reconstruction',()=>{
 const code=readFileSync(new URL('./planning-tbx-commercial.ts',import.meta.url),'utf8');for(const forbidden of ['node:fs','codex-','createQueryJob','observed-inventory-planning','intermediate-base-planning','forecastM2'])assert(!code.includes(forbidden),forbidden);
});
