import test from'node:test';import assert from'node:assert/strict';import{registerHooks}from'node:module';import{existsSync,readFileSync}from'node:fs';
registerHooks({resolve(s,c,next){try{return next(s,c);}catch(error){if(s.startsWith('.')&&c.parentURL){for(const ext of['.ts','.tsx']){const u=new URL(s+ext,c.parentURL);if(existsSync(u))return{url:u.href,shortCircuit:true};}}if(s.startsWith('@/')){const u=new URL('../../../../'+s.slice(2)+'.ts',import.meta.url);if(existsSync(u))return{url:u.href,shortCircuit:true};}throw error;}}});


const {createPlanningRuntimeRegistry}=await import('./planning-scenario-runtime.ts');
const {prepareTypeAnalysis}=await import('./intermediate-type-analysis-model.ts');
const {TBX_TABLES,TBX_COMMERCIAL_REFERENCE_CONTRACT}=await import('./planning-tbx-model.ts');
const all='__GTC_ALL__',now=Date.now(),context={brand:'CATERPILLAR',className:'CALZADO',year:2026};
const scope={...context,collection:all,gender:all,type:all},woman={...scope,gender:'"MUJER"'},botin={...woman,type:'"BOTIN"'};
const identity={model:'tbx',permissionScope:'permission-a'};
function bundle(){
 const commercial=[],stock=[],receipts=[];
 for(const [gender,type,base] of [['MUJER','BOTIN',100000000],['MUJER','ZAPATILLA',200000000],['HOMBRE','BOTIN',300000000]]){
  const d={GENERO_ID:gender==='MUJER'?102:101,GENERO_NAME:gender,TIPO_NAME:type,COLECCION_NAME:'INVIERNO'};
  for(const year of [2025,2026])for(let month=1;month<=(year===2025?12:8);month++)commercial.push({...d,ANO:year,MES:month,CANAL_NAME:'BRICK & LIFE',source_rows:1,known_sales_rows:1,known_cost_rows:year===2026&&month===8?0:1,known_unit_rows:0,sales_original_unit:String(base*(year===2026?1.2:1)),cost_original_unit:year===2026&&month===8?null:String(base*(year===2026?.48:.4)),units_original:null});
  for(const [year,months] of [[2025,[12]],[2026,[1,2,3,4,5,6,7,8]]])for(const month of months)stock.push({...d,ANO:year,MES:month,TIENDA_NAME:'A',STOCK_COST:String(base),STOCK_UNIT:1});
  for(let month=1;month<=8;month++)receipts.push({...d,ANO:2026,MES:month,source_rows:1,known_cost_rows:1,known_unit_rows:1,receipts_original_unit:String(base/10),units_original:1});
 }
 return {schemaVersion:1,model:'tbx',identity,context,sourceKey:'r1',checkedAt:new Date(now).toISOString(),fetchedAt:new Date(now).toISOString(),expiresAt:new Date(now+300000).toISOString(),commercialReference:{contract:TBX_COMMERCIAL_REFERENCE_CONTRACT,year:2025,revision:'commercial-r1',extraction:'complete-context'},tables:{commercial:{table:TBX_TABLES.commercial,revision:'commercial-r1',rows:commercial},stock:{table:TBX_TABLES.stock,revision:'stock-r1',rows:stock},receipts:{table:TBX_TABLES.receipts,revision:'receipts-r1',rows:receipts}},unitPolicy:'unconfirmed-original-units',stockPolicy:'unconfirmed-snapshot-no-sum',capabilities:{read:true,edit:false,project:false,applyFinancial:false},stats:[]};
}

const make=async(b=bundle(),clock=()=>now)=>{const r=createPlanningRuntimeRegistry(undefined,{model:'current',permissionScope:identity.permissionScope},undefined,clock);return {r,e:await r.prepareTbxOriginals(b)};};
const c=(v,id,m)=>v.rows.find(r=>r.id===id).cells[m-1];
test('working projections preserve every historical cell, H1, original record and original financial identity',async()=>{
 const b=bundle(),before=JSON.stringify(b),{e}=await make(b),source=e.source;
 for(const days of [30,60,90,120])for(const s of [scope,woman,botin]){const o=e.presentation.read(s,days),v=e.workingPresentation().read(s,days);for(const r of v.rows){const original=o.rows.find(x=>x.id===r.id);assert.deepEqual(r.cells.slice(0,8),original.cells.slice(0,8));assert.deepEqual(r.periodCells[1],original.periodCells[1]);assert(r.cells.every(c=>c.kind==='value'));}}
 assert.equal(e.source,source);assert.equal(JSON.stringify(b),before);assert.equal(e.source.capabilities.edit,false);assert.equal(e.source.capabilities.applyFinancial,false);
});
test('one cached plan serves all scopes and visual reads without recapturing originals or creating drafts',async()=>{
 const {r,e}=await make(),p=e.futurePlan(90),a=e.workingPresentation();for(let i=0;i<10;i++){assert.equal(e.futurePlan(90),p);assert.equal(e.workingPresentation(),a);assert.equal(a.read(botin,90),a.read(botin,90));}assert.equal(r.financialOriginalStats().captures,1);assert.equal(r.stats().entries,0);assert.equal(r.pendingEditor(),null);
});
test('General C stays the control; Gender values are Type A subtotals with C preserved independently',async()=>{
 const {e}=await make(),p=e.futurePlan(90);assert.equal(p.publishable,true);const a=e.workingPresentation(),g=a.read(scope,90),w=a.read(woman,90),types=a.types(woman.gender,90);
 for(let m=9;m<=12;m++){assert.equal(c(g,'sales',m).value,c(e.presentation.read(scope,90),'sales',m).value);assert(Math.abs(c(w,'sales',m).value-types.reduce((n,t)=>n+(c(t,'sales',m).value??0),0))<1e-8);assert(Math.abs(c(w,'receipts',m).value-types.reduce((n,t)=>n+(c(t,'receipts',m).value??0),0))<1e-8);}
 assert.deepEqual(p.references,e.presentation.commercialReconciliation());
});
test('partial cohorts do not manufacture comparable future variation, DF or GMROI',async()=>{
 const b=bundle();for(const table of Object.values(b.tables)){const extra=table.rows.filter(r=>r.GENERO_NAME==='MUJER'&&r.TIPO_NAME==='BOTIN').map(r=>({...r,TIPO_NAME:'SANDALIA'}));table.rows.push(...extra);}
 const {e}=await make(b),w=e.workingPresentation().read(woman,90);for(const id of ['variation','financial-days','gmroi'])for(let m=9;m<=12;m++)assert.equal(c(w,id,m).value,null);
 assert.notEqual(c(w,'sales',9).value,null);assert.equal(c(w,'sales',9).availability,'partial');assert.equal(c(w,'sales',1).value,c(e.presentation.read(woman,90),'sales',1).value);
 const absent=e.workingPresentation().read({...woman,type:'"SANDALIA"'},90);for(const id of ['sales','cost','receipts','closing'])assert.equal(c(absent,id,9).value,null);
});
test('analysis, inventory needs and financial grid read the same funded values and selected goal',async()=>{
 const {e}=await make(),a=e.workingPresentation(),d=prepareTypeAnalysis({scope:woman,catalog:a.catalog,adapter:a.forTarget(90),period:12});assert.equal(d.state,'ready');const row=d.rows.find(r=>r.type===botin.type),v=a.read(botin,90);for(const [id,i] of Object.entries(row.indicators))assert.equal(i?.value??null,c(v,id,12)?.value??null);assert.equal(row.needs.targetDays,90);assert.equal(row.needs.minimumAssigned.state,'available');
});
test('expiry and changed sources protect retained funded views and cached plans',async()=>{
 let clock=now;const {r,e}=await make(bundle(),()=>clock),p=e.futurePlan(90),a=e.workingPresentation();clock+=300001;assert.throws(()=>e.futurePlan(90),/vencidos/);assert.throws(()=>a.read(botin,90),/vencidos/);assert.equal(p.sourceIdentity,e.source.financialIdentity);r.dispose();assert.throws(()=>e.futurePlan(120),/cerrado/);
});
