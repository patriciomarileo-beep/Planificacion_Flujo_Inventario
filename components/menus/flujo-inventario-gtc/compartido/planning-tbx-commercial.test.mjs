import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
registerHooks({resolve(s,c,next){try{return next(s,c);}catch(error){if(s.startsWith('.')&&c.parentURL)for(const ext of ['.ts','.tsx']){const u=new URL(s+ext,c.parentURL);if(existsSync(u))return{url:u.href,shortCircuit:true};}throw error;}}});
const {createTbxCommercialPlan}=await import('./planning-tbx-commercial.ts');
const {createTbxPresentation}=await import('./planning-tbx-presentation.ts');
const {TBX_TABLES,TBX_COMMERCIAL_REFERENCE_CONTRACT}=await import('./planning-tbx-model.ts');
const all='__GTC_ALL__',now=Date.now(),ctx={brand:'CATERPILLAR',className:'CALZADO',year:2026};
const scope={...ctx,gender:all,type:all,collection:all};
const selection=(type='BOTIN',gender='MUJER')=>({...scope,gender:JSON.stringify(gender),type:JSON.stringify(type)});
function row(year,month,type,sales,cost,gender='MUJER'){
 return {ANO:year,MES:month,GENERO_ID:gender==='MUJER'?102:101,GENERO_NAME:gender,TIPO_NAME:type,COLECCION_NAME:'INVIERNO',CANAL_NAME:'BRICK & LIFE',source_rows:1,
 known_sales_rows:sales===null?0:1,known_cost_rows:cost===null?0:1,known_unit_rows:0,sales_original_unit:sales===null?null:String(sales),cost_original_unit:cost===null?null:String(cost),units_original:null};
}
function bundle(){
 const rows=[];
 for(const [type,gender,base] of [['BOTIN','MUJER',100000000],['ZAPATILLA','MUJER',200000000],['BOTIN','HOMBRE',300000000]]){
  for(let month=1;month<=12;month++)rows.push(row(2025,month,type,base,base*.4,gender));
  for(let month=1;month<=8;month++)rows.push(row(2026,month,type,base*1.2,month===8?null:base*.48,gender));
 }
 return {schemaVersion:1,model:'tbx',identity:{model:'tbx',permissionScope:'controlled-test'},context:ctx,sourceKey:'r1',
  checkedAt:new Date(now).toISOString(),expiresAt:new Date(now+300000).toISOString(),fetchedAt:new Date(now).toISOString(),
  commercialReference:{contract:TBX_COMMERCIAL_REFERENCE_CONTRACT,year:2025,revision:'commercial-r1',extraction:'complete-context'},
  tables:Object.fromEntries(Object.entries(TBX_TABLES).map(([id,table])=>[id,{table,revision:id+'-r1',rows:id==='commercial'?rows:[]}])) ,
  unitPolicy:'unconfirmed-original-units',stockPolicy:'unconfirmed-snapshot-no-sum',capabilities:{read:true,edit:false,project:false,applyFinancial:false},stats:[]};
}
const view=(b,context=scope)=>createTbxPresentation(b,()=>now).read(context);
const cell=(v,id,m)=>v.rows.find(r=>r.id===id).cells[m-1];
const close=(a,b)=>assert(Math.abs(a-b)<1e-9,`${a} != ${b}`);

test('August keeps observed sales and null source cost while presenting a separate same-context estimate',()=>{
 const b=bundle(),before=JSON.stringify(b),v=view(b),sales=cell(v,'sales',8),cost=cell(v,'cost',8);
 close(sales.value,720);assert.equal(sales.commercialEstimate,undefined);
 close(cost.value,288);assert.equal(cost.monetary.originalAmount,null);assert.equal(cost.commercialEstimate.originalValue,null);
 assert.equal(cost.commercialEstimate.originalState,'not-connected');assert.equal(cost.commercialEstimate.method,'ratio-2025');
 assert.equal(cost.financialCompatible,false);assert.match(cost.provenance,/original nulo/);assert.equal(JSON.stringify(b),before);
});
test('C controls and A stable Types provide sales, costs and commercial margin without inventory',()=>{
 const b=bundle(),plan=createTbxCommercialPlan(b);assert.equal(plan.estimate(selection(),12,'sales').method,'A');
 const v=view(b,selection());close(cell(v,'sales',12).value,120);close(cell(v,'cost',12).value,48);close(cell(v,'margin',12).value,60);
 assert.equal(cell(v,'sales',12).status,'Est.');assert.equal(cell(v,'margin',12).commercialEstimate.method,'margin');
 assert.equal(cell(v,'sales',12).monetary.originalAmount,null);assert.equal(cell(v,'sales',12).financialCompatible,false);
 assert.equal(createTbxCommercialPlan(b).estimate(scope,12,'sales').method,'C');
 for(const id of ['receipts','opening','closing','adjustments','coverage-days','financial-days','gmroi','stock-target','gap'])assert.equal(cell(v,id,12).value,null);
});
test('observed January-July money and August sales retain exact source metadata',()=>{
 const v=view(bundle(),selection());
 for(let m=1;m<=7;m++){assert.equal(cell(v,'sales',m).monetary.originalAmount,'120000000');assert.equal(cell(v,'cost',m).monetary.originalAmount,'48000000');assert.equal(cell(v,'cost',m).commercialEstimate,undefined);}
 assert.equal(cell(v,'sales',8).monetary.originalAmount,'120000000');
});
test('non-null actual costs and future observations cannot be replaced by an estimate',()=>{
 const b=bundle();b.tables.commercial.rows.push(row(2026,12,'BOTIN','777000000','111000000'));
 const august=b.tables.commercial.rows.find(r=>r.ANO===2026&&r.MES===8&&r.TIPO_NAME==='BOTIN'&&r.GENERO_NAME==='MUJER');august.cost_original_unit='123000000';august.known_cost_rows=1;
 const v=view(b,selection());assert.equal(cell(v,'cost',8).value,123);assert.equal(cell(v,'cost',8).commercialEstimate,undefined);
 assert.equal(cell(v,'sales',12).value,777);assert.equal(cell(v,'cost',12).value,111);assert.equal(cell(v,'sales',12).commercialEstimate,undefined);
});
test('SANDALIA is pending even with a complete reference and apparent growth; observed sales stay visible',()=>{
 const b=bundle();for(let m=1;m<=12;m++)b.tables.commercial.rows.push(row(2025,m,'SANDALIA',1000000,400000));
 for(let m=1;m<=8;m++)b.tables.commercial.rows.push(row(2026,m,'SANDALIA',3000000,m===8?null:1200000));
 const v=view(b,selection('SANDALIA'));assert.equal(cell(v,'sales',8).value,3);
 assert.equal(cell(v,'cost',8).value,null);assert.equal(cell(v,'sales',12).value,null);assert.equal(cell(v,'margin',12).value,null);
 assert(createTbxCommercialPlan(b).reconciliation().pendingTypes.some(r=>r.type==='SANDALIA'));
});
test('missing, null or nonpositive prior reference never becomes an invented future zero',()=>{
 for(const kind of ['missing','null','zero','negative']){
  const b=bundle(),rows=b.tables.commercial.rows,index=rows.findIndex(r=>r.ANO===2025&&r.MES===9&&r.TIPO_NAME==='BOTIN'&&r.GENERO_NAME==='MUJER');
  if(kind==='missing')rows.splice(index,1);else {rows[index].sales_original_unit=kind==='null'?null:kind==='zero'?'0':'-1';rows[index].known_sales_rows=kind==='null'?0:1;}
  const v=view(b,selection());assert.equal(cell(v,'sales',9).value,null,kind);assert.equal(cell(v,'cost',9).value,null,kind);
 }
});
test('legacy reference, foreign scopes, collection detail and 2027 do not activate estimates',()=>{
 const b=bundle();delete b.commercialReference;assert.equal(createTbxCommercialPlan(b).active,false);assert.equal(cell(view(b),'cost',8).value,null);
 const p=createTbxCommercialPlan(bundle());for(const c of [{...scope,brand:'KEDS'},{...scope,year:2027},{...scope,collection:'"INVIERNO"'}])assert.equal(p.estimate(c,12,'sales'),null);
});
test('H1 stays observed; H2/year use compatible commercial sums, not an average of margins',()=>{
 const v=view(bundle(),selection()),row=id=>v.rows.find(r=>r.id===id);
 close(row('sales').periodCells[1].value,720);assert.equal(row('sales').periodCells[1].commercialEstimate,undefined);
 close(row('sales').periodCells.year.value,1440);close(row('cost').periodCells.year.value,576);close(row('margin').periodCells.year.value,60);
 assert.match(row('sales').periodCells.year.status,/Est/);assert.equal(row('sales').periodCells.year.coverage.months.length,12);
 assert.match(row('margin').periodCells.year.provenance,/no promedio/);assert.equal(row('receipts').periodCells.year.value,null);
});
test('a future control missing a month has an explicit partial close, without filling unknown references',()=>{
 const b=bundle();b.tables.commercial.rows=b.tables.commercial.rows.filter(r=>!(r.ANO===2025&&r.MES===12));
 const v=view(b),annual=v.rows.find(r=>r.id==='sales').periodCells.year;assert.equal(cell(v,'sales',12).value,null);
 assert.equal(annual.coverage.state,'partial');assert.match(annual.status,/Parcial est/);assert(!annual.coverage.months.includes(12));
});
test('estimates do not fabricate original stock, residues or channels while authorized future variation is available',()=>{
 const v=view(bundle(),selection());for(const id of ['financial-days','gmroi','adjustments'])assert.equal(cell(v,id,8).value,null);
 for(const id of ['sales','cost','margin']){
  const channel=v.rows.find(r=>r.id===id).breakdown[0];assert.equal(channel.cells[11].value,null);
  if(id==='cost')assert.equal(channel.cells[7].value,null);
 }
 assert.equal(cell(v,'variation',8).value,20);assert.equal(cell(v,'variation',12).value,20);
});
test('negative reconciliation differences remain signed conflicts, without clipping stable individual forecasts',()=>{
 const b=bundle();for(const r of b.tables.commercial.rows){
  if(r.GENERO_NAME==='MUJER'){
   const first=r.TIPO_NAME==='BOTIN',base=r.MES>=9?(first?5000000000:1000000000):(first?100000000:900000000);
   r.sales_original_unit=String(r.ANO===2026?base*(first?2:1):base);
   r.cost_original_unit=r.ANO===2026&&r.MES===8?null:String(Number(r.sales_original_unit)*.4);
  }else if(r.ANO===2026){r.sales_original_unit='300000000';r.cost_original_unit=r.MES===8?null:'120000000';}
 }
 const p=createTbxCommercialPlan(b),r=p.reconciliation(),woman=r.genres.find(g=>g.gender==='MUJER'&&g.month===9);
 assert(woman.pendingSales<0);assert(woman.pendingCost<0);assert(r.months.some(m=>m.classMinusGenresSales<0));
 for(const m of r.months){close(m.pendingSales,m.controlSales-m.stableSales);close(m.pendingCost,m.controlCost-m.stableCost);}
 assert.equal(p.reconciliation(),r);assert.equal(p.estimate(selection(),9,'sales').value,10000);
});
test('derived plans remain bundle-local, never transferring a different revision or permission context',()=>{
 const b=bundle(),a=createTbxCommercialPlan(b),changed=structuredClone(b);changed.sourceKey='r2';changed.identity.permissionScope='other';
 for(const r of changed.tables.commercial.rows)if(r.ANO===2026)r.sales_original_unit=String(Number(r.sales_original_unit)*2);
 const c=createTbxCommercialPlan(changed);close(c.estimate(scope,12,'sales').value,a.estimate(scope,12,'sales').value*2);
 assert.equal(a.reconciliation().sourceKey,'r1');assert.equal(c.reconciliation().sourceKey,'r2');
});
test('presentation cache preserves the bundle and continues enforcing expiry on every read',()=>{
 const b=bundle(),before=JSON.stringify(b);let clock=now;const p=createTbxPresentation(b,()=>clock);
 const first=p.read(scope);assert.equal(p.read(scope),first);p.read(selection());assert.equal(JSON.stringify(b),before);
 clock=now+300001;assert.throws(()=>p.read(scope),/vencido/);
});
test('runtime commercial estimates cannot read diagnostic files, current-model reconstructions, M2 or BigQuery',()=>{
 const code=readFileSync(new URL('./planning-tbx-commercial.ts',import.meta.url),'utf8');
 for(const forbidden of ['node:fs','codex-','observed-inventory-planning','intermediate-base-planning','@google-cloud','fetch(','createQueryJob','forecastM2'])assert(!code.includes(forbidden),forbidden);
});
