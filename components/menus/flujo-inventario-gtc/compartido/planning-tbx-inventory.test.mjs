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
test('scenario C carries each full closing forward and only replenishes the actual need',()=>{
 const p=plan({augustStock:30});assert.equal(p.state,'available');for(const m of p.months){near(m.closing,20);near(m.gap,0);near(m.adjustments,0);}near(p.months[0].receipts,10);near(p.receiptsTotal,70);
 for(let i=1;i<4;i++)assert.equal(p.months[i].opening,p.months[i-1].closing);
});
test('excess inventory is retained without clipping, negative receipts or target forced equality',()=>{const p=plan();near(p.receiptsTotal,0);near(p.months[0].closing,80);near(p.months[0].gap,-60);near(p.months[3].closing,20);});
test('all four targets use sequential future costs including 2027 and recalculate from the same August stock',()=>{
 for(const days of [30,60,90,120]){const p=plan({augustStock:0,targetDays:days});near(p.months[0].opening,0);near(p.months[3].stockTarget,20*days/30);near(p.receiptsTotal,80+20*days/30);}
});
test('missing, null, negative or duplicated monthly costs block continuity without later automatic recovery',()=>{
 for(const mode of ['absent','null','negative','duplicate']){const c=costs(),at=c.findIndex(c=>c.year===2026&&c.month===10);if(mode==='absent')c.splice(at,1);else if(mode==='duplicate')c.push({...c[at]});else c[at].value=mode==='null'?null:'-20';const p=plan({costs:c});assert.equal(p.receiptsTotal,null);assert(p.months.slice(1).every(m=>m.closing===null));}
});
test('missing target horizon blocks only the compatible prefix, never assumes future demand zero',()=>{const p=plan({costs:costs().filter(c=>c.year===2026)});assert.equal(p.state,'partial');assert.equal(p.months[0].closing,80);assert.equal(p.months[3].closing,null);assert.equal(p.months[3].opening,p.months[2].closing);});
test('unknown, negative or incompatible August stock cannot initialize a future trajectory',()=>{for(const v of [null,-1,NaN])assert(plan({augustStock:v}).months.every(m=>m.receipts===null));assert.equal(plan({blockedReason:'Duplicate stock keys'}).state,'pending');});
test('genuine zero stock and certified observed zero cost are distinct from missing or projected zero',()=>{
 const p=plan({augustStock:0});assert.equal(p.state,'available');near(p.months[0].receipts,40);
 const c=costs();c.find(c=>c.year===2026&&c.month===9).value='0';assert.equal(plan({costs:c}).state,'pending');const z=c.find(c=>c.year===2026&&c.month===9);z.evidence='certified-zero';z.zeroCertificate='Known complete zero';assert.equal(plan({costs:c}).state,'available');
});
test('context, revision and evidence mismatches are not accepted as compatible costs',()=>{for(const field of ['groupId','revision','evidence']){const c=costs();c.find(c=>c.year===2026&&c.month===9)[field]='other';assert.equal(plan({costs:c}).state,'pending');}});
test('unsupported target days and other years never unlock a future trajectory',()=>{for(const d of [0,15,NaN,180])assert.throws(()=>plan({targetDays:d}),/no admitido/);assert.equal(plan({year:2027}).state,'pending');});
test('the presentation defaults to 30, isolates scope and target caches, and restores the exact prior candidate',()=>{
 const p=createTbxPresentation(bundle(),()=>now),a=p.read(botin),other=p.read(botin,120);assert.equal(p.read(botin,30),a);assert.equal(p.read(botin,120),other);assert.notEqual(a,other);assert.notEqual(p.read(woman),a);near(cell(a,'closing',12).value,57.6);near(cell(other,'stock-target',12).value,230.4);
});
test('changing target never changes historical cells, commercial forecasts, original nulls or source capabilities',()=>{
 const b=bundle(),before=JSON.stringify(b),p=createTbxPresentation(b,()=>now),a=p.read(botin,30),v=p.read(botin,120);
 for(const r of a.rows){const next=v.rows.find(s=>s.id===r.id);assert.deepEqual(r.cells.slice(0,8),next.cells.slice(0,8));if(['sales','cost','margin','variation'].includes(r.id))assert.deepEqual(r,next);}
 assert.equal(cell(v,'cost',8).monetary.originalAmount,null);assert.equal(JSON.stringify(b),before);
});
test('future zeros are explicit assumptions and needs, never historical residues or confirmed receipts',()=>{
 const p=createTbxPresentation(bundle(),()=>now),v=p.read(botin);const a=cell(v,'adjustments',9),r=cell(v,'receipts',9);assert.equal(a.value,0);assert.equal(a.calculation,undefined);assert.equal(a.inventoryProjection.kind,'adjustments');assert.match(a.provenance,/0 supuesto/);assert.match(r.provenance,/no recepciones reales/);assert.equal(r.financialCompatible,false);
});
test('no historical or newly received future observation is replaced by projection',()=>{
 const b=bundle(),r={...b.tables.stock.rows[0],MES:9,STOCK_COST:'777000000'};b.tables.stock.rows.push(r);const before=JSON.stringify(b),p=createTbxPresentation(b,()=>now),v=p.read(botin);assert.equal(cell(v,'closing',9).value,777);assert.equal(cell(v,'closing',10).value,null);assert.equal(p.inventoryProjection(botin).state,'pending');assert.equal(JSON.stringify(b),before);
});
test('year and H2 boundaries use December closing, objective, gap and coverage rather than sums or averages',()=>{
 const v=createTbxPresentation(bundle(),()=>now).read(botin,120);
 for(const id of ['closing','coverage-days','stock-target','gap']){const row=v.rows.find(r=>r.id===id);assert.equal(row.periodCells.year.value,cell(v,id,12).value);assert.equal(row.periodCells[2].value,cell(v,id,12).value);}
 assert.equal(v.rows.find(r=>r.id==='stock-target').periodCells[1].value,null);
});
test('projected coverage reuses exactly twelve subsequent costs and remains separate from target days',()=>{
 const v=createTbxPresentation(bundle(),()=>now).read(botin,60),c=cell(v,'coverage-days',12);near(c.value,60);assert.equal(c.coverageDaysBasis.window.length,12);assert.equal(c.coverageDaysBasis.window[0].year,2027);assert.equal(c.coverageDaysBasis.window[0].month,1);assert.equal(c.coverageDaysBasis.window.at(-1).month,12);
});
test('flow totals preserve projected and historical provenance and never certify missing months as complete',()=>{
 const v=createTbxPresentation(bundle(),()=>now).read(botin),r=v.rows.find(r=>r.id==='receipts').periodCells.year,a=v.rows.find(r=>r.id==='adjustments').periodCells.year;
 assert.doesNotMatch(v.rows.find(r=>r.id==='receipts').periodCells[1].status??'',/Mixto/);assert.doesNotMatch(v.rows.find(r=>r.id==='adjustments').periodCells[1].status??'',/Mixto/);assert.equal(r.coverage.months.length,4);assert.equal(r.availability,'partial');assert.match(r.provenance,/no movimientos observados completos/);assert.match(a.provenance,/Ajustes futuros supuestos/);
});
test('incomplete Types and incompatible collections remain pending without borrowing aggregate forecasts',()=>{
 const b=bundle();for(const r of structuredClone(b.tables.commercial.rows).filter(r=>r.TIPO_NAME==='BOTIN'&&r.GENERO_NAME==='MUJER'))b.tables.commercial.rows.push({...r,TIPO_NAME:'SANDALIA'});for(const r of structuredClone(b.tables.stock.rows).filter(r=>r.TIPO_NAME==='BOTIN'&&r.GENERO_NAME==='MUJER'))b.tables.stock.rows.push({...r,TIPO_NAME:'SANDALIA'});
 const p=createTbxPresentation(b,()=>now);assert.equal(p.inventoryProjection({...woman,type:'"SANDALIA"'}).state,'pending');assert.equal(p.inventoryProjection({...botin,collection:'"INVIERNO"'}).state,'pending');
});
test('expiry is checked before reusing a target candidate; revision and permission packages stay isolated',()=>{
 const b=bundle();let clock=now;const p=createTbxPresentation(b,()=>clock),v=p.read(botin,120);clock=now+300001;assert.throws(()=>p.read(botin,120),/vencido/);
 const other=structuredClone(b);other.sourceKey='r2';other.identity.permissionScope='permission-b';assert.notEqual(createTbxPresentation(other,()=>now).read(botin,120),v);
});
test('compatible future DF and commercial GMROI are conditional while manual editing remains disabled',()=>{
 const b=bundle(),v=createTbxPresentation(b,()=>now).read(botin);for(const id of ['gmroi','financial-days'])for(let m=9;m<=12;m++)assert(cell(v,id,m).value>0);assert.equal(cell(createTbxPresentation(b,()=>now).read(scope),'gmroi',12).value,null);assert.equal(b.capabilities.edit,false);assert.equal(b.capabilities.applyFinancial,false);
});
