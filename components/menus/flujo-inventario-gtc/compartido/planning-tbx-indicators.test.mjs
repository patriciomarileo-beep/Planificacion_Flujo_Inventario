import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync } from 'node:fs';
registerHooks({resolve(s,c,next){try{return next(s,c);}catch(e){if(s.startsWith('.')&&c.parentURL)for(const ext of ['.ts','.tsx']){const u=new URL(s+ext,c.parentURL);if(existsSync(u))return{url:u.href,shortCircuit:true};}throw e;}}});
const {projectTbxInventory}=await import('./planning-tbx-inventory.ts');
const {createTbxPresentation}=await import('./planning-tbx-presentation.ts');
const {TBX_TABLES,TBX_COMMERCIAL_REFERENCE_CONTRACT}=await import('./planning-tbx-model.ts');
const now=Date.now(),all='__GTC_ALL__',context={brand:'CATERPILLAR',className:'CALZADO',year:2026};
const scope={...context,gender:all,type:all,collection:all},woman={...scope,gender:'"MUJER"'},botin={...woman,type:'"BOTIN"'};
const near=(a,b)=>assert(a!==null&&Math.abs(a-b)<1e-7,`${a} != ${b}`);
function costs(value='20'){return [2026,2027].flatMap(year=>Array.from({length:12},(_,i)=>({groupId:'g',year,month:i+1,value,evidence:'projected',revision:'r',provenance:'controlled cost'})));}
const plan=(overrides={})=>projectTbxInventory({year:2026,groupId:'g',revision:'r',targetDays:30,augustStock:100,costs:costs(),...overrides});
function bundle(){
 const commercial=[],stock=[];
 for(const [gender,type,base] of [['MUJER','BOTIN',100000000],['MUJER','ZAPATILLA',200000000],['HOMBRE','BOTIN',300000000]]){
  for(const year of [2025,2026])for(let m=1;m<=(year===2025?12:8);m++)commercial.push({ANO:year,MES:m,GENERO_ID:gender==='MUJER'?102:101,GENERO_NAME:gender,TIPO_NAME:type,COLECCION_NAME:'INVIERNO',CANAL_NAME:'BRICK & LIFE',source_rows:1,known_sales_rows:1,known_cost_rows:m===8&&year===2026?0:1,known_unit_rows:0,sales_original_unit:String(base*(year===2026?1.2:1)),cost_original_unit:m===8&&year===2026?null:String(base*(year===2026?.48:.4)),units_original:null});
  for(let m=1;m<=8;m++)stock.push({ANO:2026,MES:m,GENERO_ID:gender==='MUJER'?102:101,GENERO_NAME:gender,TIPO_NAME:type,COLECCION_NAME:'INVIERNO',TIENDA_NAME:'A',STOCK_COST:String(base),STOCK_UNIT:1});
 }
 return {schemaVersion:1,model:'tbx',identity:{model:'tbx',permissionScope:'permission-a'},context,sourceKey:'r1',checkedAt:new Date(now).toISOString(),fetchedAt:new Date(now).toISOString(),expiresAt:new Date(now+300000).toISOString(),commercialReference:{contract:TBX_COMMERCIAL_REFERENCE_CONTRACT,year:2025,revision:'commercial-r1',extraction:'complete-context'},tables:{commercial:{table:TBX_TABLES.commercial,revision:'commercial-r1',rows:commercial},stock:{table:TBX_TABLES.stock,revision:'stock-r1',rows:stock},receipts:{table:TBX_TABLES.receipts,revision:'receipts-r1',rows:[]}},unitPolicy:'unconfirmed-original-units',stockPolicy:'unconfirmed-snapshot-no-sum',capabilities:{read:true,edit:false,project:false,applyFinancial:false},stats:[]};
}
const cell=(v,id,m)=>v.rows.find(r=>r.id===id).cells[m-1];
const {variationFromSales}=await import('./planning-model.ts');
const {calculateHistoricalFinancialDays}=await import('./historical-days.ts');
const {calculateCommercialGmroi}=await import('./intermediate-commercial-gmroi.ts');
const make=(b=bundle(),s=botin,d=30)=>createTbxPresentation(b,()=>now).read(s,d);
const period=(v,id,p='year')=>v.rows.find(r=>r.id===id).periodCells[p];
const sum=a=>a.reduce((n,v)=>n+v,0);
function reference(b,s,m){return sum(b.tables.commercial.rows.filter(r=>r.ANO===2025&&r.MES===m&&(s.gender===all||JSON.stringify(r.GENERO_NAME)===s.gender)&&(s.type===all||JSON.stringify(r.TIPO_NAME)===s.type)).map(r=>Number(r.sales_original_unit)/1e6));}
function expectedGmroi(v,m){return calculateCommercialGmroi(Array.from({length:m},(_,i)=>({year:2026,month:i+1,margin:cell(v,'sales',i+1).value-cell(v,'cost',i+1).value,closing:cell(v,'closing',i+1).value,issues:[],provenance:'Independent controlled input'})),2026,m);}

test('September-December variation uses own TBX projected sales and direct same-month prior sales at each level',()=>{
 const b=bundle();for(const s of [scope,woman,botin]){const v=make(b,s);for(let m=9;m<=12;m++){near(cell(v,'variation',m).value,variationFromSales(reference(b,s,m),cell(v,'sales',m).value));assert.equal(cell(v,'variation',m).indicatorBasis.kind,'projected');assert.equal(cell(v,'variation',m).financialCompatible,false);}}
});
test('H2 and annual variation divide compatible sales sums rather than average monthly percentages',()=>{
 const b=bundle();b.tables.commercial.rows.find(r=>r.ANO===2025&&r.MES===1&&r.GENERO_NAME==='MUJER'&&r.TIPO_NAME==='BOTIN').sales_original_unit='500000000';const v=make(b,scope);
 for(const [p,months] of [[2,[7,8,9,10,11,12]],['year',Array.from({length:12},(_,i)=>i+1)]]){near(period(v,'variation',p).value,variationFromSales(sum(months.map(m=>reference(b,scope,m))),sum(months.map(m=>cell(v,'sales',m).value))));assert.equal(period(v,'variation',p).indicatorBasis.kind,'mixed');}
 const avg=sum(v.rows.find(r=>r.id==='variation').cells.map(c=>c.value))/12;assert(Math.abs(period(v,'variation').value-avg)>1);
});
test('missing, null or partial historical references never become zero or compatible period totals',()=>{
 for(const mode of ['missing','null','partial']){const b=bundle(),i=b.tables.commercial.rows.findIndex(r=>r.ANO===2025&&r.MES===12&&r.GENERO_NAME==='MUJER'&&r.TIPO_NAME==='BOTIN');if(mode==='missing')b.tables.commercial.rows.splice(i,1);else{b.tables.commercial.rows[i].sales_original_unit=null;b.tables.commercial.rows[i].known_sales_rows=0;if(mode==='partial'){b.tables.commercial.rows[i].sales_original_unit='100000000';b.tables.commercial.rows[i].known_sales_rows=1;b.tables.commercial.rows[i].source_rows=2;}}
  const v=make(b);assert.equal(cell(v,'variation',12).value,null);assert.equal(period(v,'variation',2).value,null);assert.equal(period(v,'variation').value,null);}
});
test('a recorded zero current future sale yields -100, while a nonpositive prior denominator stays pending',()=>{
 for(const previous of ['100000000','0','-1000000']){const b=bundle();b.tables.commercial.rows.push({...b.tables.commercial.rows.find(r=>r.ANO===2026&&r.MES===1&&r.GENERO_NAME==='MUJER'&&r.TIPO_NAME==='BOTIN'),MES:9,sales_original_unit:'0'});b.tables.commercial.rows.find(r=>r.ANO===2025&&r.MES===9&&r.GENERO_NAME==='MUJER'&&r.TIPO_NAME==='BOTIN').sales_original_unit=previous;const v=make(b);assert.equal(cell(v,'variation',9).value,previous==='100000000'?-100:null);}
});
test('August DF uses observed closing and the complete effective cost prefix without replacing the original null',()=>{
 const b=bundle(),before=JSON.stringify(b),v=make(b),c=cell(v,'financial-days',8);near(c.value,calculateHistoricalFinancialDays(cell(v,'closing',8).value,sum(v.rows.find(r=>r.id==='cost').cells.slice(0,8).map(c=>c.value)),8));assert.equal(c.indicatorBasis.kind,'mixed');assert.deepEqual(c.indicatorBasis.estimatedMonths,[8]);assert.equal(cell(v,'cost',8).monetary.originalAmount,null);assert.equal(JSON.stringify(b),before);
});
test('future DF independently reuses each selected stock and complete January cost prefix',()=>{
 const b=bundle();for(const s of [scope,woman,botin])for(const d of [30,60,90,120]){const v=make(b,s,d);for(let m=9;m<=12;m++){near(cell(v,'financial-days',m).value,calculateHistoricalFinancialDays(cell(v,'closing',m).value,sum(v.rows.find(r=>r.id==='cost').cells.slice(0,m).map(c=>c.value)),m));assert.equal(cell(v,'financial-days',m).indicatorBasis.kind,'projected');}}
});
test('August and future commercial GMROI use accumulated monetary margin and the mean of final stocks',()=>{
 for(const s of [woman,botin]){const v=make(bundle(),s);for(let m=8;m<=12;m++){const e=expectedGmroi(v,m),c=cell(v,'gmroi',m);near(c.value,e.value);near(c.commercialGmroiBasis.averageStock,e.averageStock);near(c.commercialGmroiBasis.annualizedMargin,e.annualizedMargin);assert.equal(c.indicatorBasis.kind,m===8?'mixed':'projected');}}
});
test('H2/year use December DF and GMROI, while H1 retains June and never averages monthly ratios',()=>{
 const v=make();for(const id of ['financial-days','gmroi']){near(period(v,id,1).value,cell(v,id,6).value);near(period(v,id,2).value,cell(v,id,12).value);near(period(v,id).value,cell(v,id,12).value);const average=sum(v.rows.find(r=>r.id===id).cells.map(c=>c.value))/12;assert(Math.abs(period(v,id).value-average)>1e-5);}
});
test('all objectives recalculate future DF/GMROI and leave sales variation, observed values and source data intact',()=>{
 const b=bundle(),before=JSON.stringify(b),p=createTbxPresentation(b,()=>now),a=p.read(botin,30),z=p.read(botin,120);
 assert.notEqual(cell(a,'financial-days',12).value,cell(z,'financial-days',12).value);assert.notEqual(cell(a,'gmroi',12).value,cell(z,'gmroi',12).value);
 for(const id of ['variation','sales','cost','margin'])assert.deepEqual(a.rows.find(r=>r.id===id),z.rows.find(r=>r.id===id));for(const id of ['financial-days','gmroi'])assert.deepEqual(a.rows.find(r=>r.id===id).cells.slice(0,8),z.rows.find(r=>r.id===id).cells.slice(0,8));assert.equal(p.read(botin,30),a);assert.equal(JSON.stringify(b),before);
});
test('accounting margin and general accounting GMROI remain pending at every objective',()=>{
 const b=bundle();for(const d of [30,60,90,120]){const v=make(b,scope,d);for(const id of ['accounting-margin','gmroi']){assert(v.rows.find(r=>r.id===id).cells.every(c=>c.value===null));assert.equal(period(v,id).value,null);}}
});
test('missing historical cost blocks the cumulative DF and GMROI without blocking independent future variation',()=>{
 const b=bundle(),r=b.tables.commercial.rows.find(r=>r.ANO===2026&&r.MES===2&&r.GENERO_NAME==='MUJER'&&r.TIPO_NAME==='BOTIN');r.cost_original_unit=null;r.known_cost_rows=0;const v=make(b);
 for(let m=8;m<=12;m++)for(const id of ['financial-days','gmroi'])assert.equal(cell(v,id,m).value,null);assert(cell(v,'variation',9).value!==null);assert.equal(period(v,'financial-days').value,null);assert.equal(period(v,'gmroi').value,null);
});
test('missing one past closing blocks GMROI but does not erase compatible DF or variation',()=>{
 const b=bundle(),r=b.tables.stock.rows.find(r=>r.MES===2&&r.GENERO_NAME==='MUJER'&&r.TIPO_NAME==='BOTIN');r.STOCK_COST=null;const v=make(b);for(let m=8;m<=12;m++){assert.equal(cell(v,'gmroi',m).value,null);assert(cell(v,'financial-days',m).value!==null);}assert(cell(v,'variation',9).value!==null);
});
test('no receipts or observed adjustments are required to compute own commercial and stock indicators',()=>{
 const b=bundle();assert.equal(b.tables.receipts.rows.length,0);const v=make(b);assert.equal(cell(v,'receipts',1).value,null);assert.equal(cell(v,'adjustments',1).value,null);assert(cell(v,'gmroi',8).value!==null);assert(cell(v,'financial-days',8).value!==null);
});
test('zero stock is not a fabricated absence: DF may be zero while a zero average leaves GMROI pending',()=>{
 const b=bundle();for(const r of b.tables.stock.rows)r.STOCK_COST='0';const v=make(b);assert.equal(cell(v,'financial-days',8).value,0);assert.equal(cell(v,'gmroi',8).value,null);assert.equal(cell(v,'gmroi',8).commercialGmroiBasis.averageStock,0);
});
test('a zero accumulated cost denominator stays not calculable rather than zero DF',()=>{
 const b=bundle();for(const r of b.tables.commercial.rows){r.cost_original_unit='0';r.known_cost_rows=1;}const v=make(b);assert.equal(cell(v,'financial-days',8).value,null);assert.equal(cell(v,'financial-days',8).availability,'not-calculable');
});
test('negative observed margins retain their sign and are not clipped to match a forecast',()=>{
 const b=bundle(),r=b.tables.commercial.rows.find(r=>r.ANO===2026&&r.MES===1&&r.GENERO_NAME==='MUJER'&&r.TIPO_NAME==='BOTIN');r.cost_original_unit='5000000000';const v=make(b);assert(cell(v,'gmroi',8).value<0);near(cell(v,'gmroi',8).value,expectedGmroi(v,8).value);assert.equal(cell(v,'cost',1).value,5000);
});
test('previous-year cost absence cannot block an otherwise known future sales variation',()=>{
 const b=bundle(),r=b.tables.commercial.rows.find(r=>r.ANO===2025&&r.MES===9&&r.GENERO_NAME==='MUJER'&&r.TIPO_NAME==='BOTIN');r.cost_original_unit=null;r.known_cost_rows=0;b.tables.commercial.rows.push({...b.tables.commercial.rows.find(r=>r.ANO===2026&&r.MES===1&&r.GENERO_NAME==='MUJER'&&r.TIPO_NAME==='BOTIN'),MES:9,cost_original_unit:null,known_cost_rows:0});const v=make(b);near(cell(v,'variation',9).value,20);assert.equal(cell(v,'cost',9).value,null);assert.equal(cell(v,'financial-days',9).value,null);assert.equal(cell(v,'gmroi',9).value,null);
});
test('December 2025 opening reference never enters the GMROI mean of closing stocks',()=>{
 const b=bundle(),v=make(b);b.tables.stock.rows.push({...b.tables.stock.rows.find(r=>r.GENERO_NAME==='MUJER'&&r.TIPO_NAME==='BOTIN'),ANO:2025,MES:12,STOCK_COST:'9000000000000'});near(cell(make(b),'gmroi',8).value,cell(v,'gmroi',8).value);
});
test('unbacked Types stay pending and never borrow another context projection',()=>{
 const b=bundle();for(const r of structuredClone(b.tables.commercial.rows).filter(r=>r.GENERO_NAME==='MUJER'&&r.TIPO_NAME==='BOTIN'))b.tables.commercial.rows.push({...r,TIPO_NAME:'SANDALIA'});for(const r of structuredClone(b.tables.stock.rows).filter(r=>r.GENERO_NAME==='MUJER'&&r.TIPO_NAME==='BOTIN'))b.tables.stock.rows.push({...r,TIPO_NAME:'SANDALIA'});const v=make(b,{...woman,type:'"SANDALIA"'});for(let m=9;m<=12;m++)for(const id of ['variation','financial-days','gmroi'])assert.equal(cell(v,id,m).value,null);
});
test('cached indicators retain expiry, revision, permissions and read-only safeguards',()=>{
 const b=bundle();let clock=now;const p=createTbxPresentation(b,()=>clock),v=p.read(botin,120);assert.equal(p.read(botin,120),v);clock=now+300001;assert.throws(()=>p.read(botin,120),/vencido/);const c=structuredClone(b);c.sourceKey='new-revision';c.identity.permissionScope='other-permissions';assert.notEqual(createTbxPresentation(c,()=>now).read(botin,120),v);assert.throws(()=>p.read({...botin,brand:'KEDS'}),/otro contexto/);assert.equal(b.capabilities.edit,false);assert.equal(b.capabilities.applyFinancial,false);
});
