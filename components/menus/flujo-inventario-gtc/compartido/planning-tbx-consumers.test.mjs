import test from'node:test';import assert from'node:assert/strict';import{registerHooks}from'node:module';import{existsSync,readFileSync}from'node:fs';
registerHooks({resolve(s,c,next){try{return next(s,c);}catch(error){if(s.startsWith('.')&&c.parentURL){for(const ext of['.ts','.tsx']){const u=new URL(s+ext,c.parentURL);if(existsSync(u))return{url:u.href,shortCircuit:true};}}if(s.startsWith('@/')){const u=new URL('../../../../'+s.slice(2)+'.ts',import.meta.url);if(existsSync(u))return{url:u.href,shortCircuit:true};}throw error;}}});

const {createTbxPresentation}=await import('./planning-tbx-presentation.ts');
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
const request=(month)=>({kind:'month',year:2026,month});
const near=(a,b)=>assert(Math.abs(a-b)<1e-9,a+' != '+b);
test('shared indicators expose the same lossless conditional cells as every grid row and period',()=>{
 const b=bundle(),before=JSON.stringify(b),p=createTbxPresentation(b,()=>now);
 for(const selected of [scope,woman,botin])for(const days of [30,60,90,120]){
  const v=p.read(selected,days);
  for(const row of v.rows)for(const period of [...Array.from({length:12},(_,i)=>request(i+1)),...[1,2,'year'].map(period=>({kind:'period',year:2026,period}))]){
   const c=period.kind==='month'?row.cells[period.month-1]:row.periodCells[period.period],i=v.indicator(row.id,period);
   const incompatible=c.monetary?.validation==='incompatible-scale';
   assert.equal(i.value,incompatible?null:c.value??null);assert.equal(i.provisional,true);
   assert.equal(i.cell.financialCompatible,c.financialCompatible);assert.equal(i.cell.provenance.includes(c.provenance),true);
   if(!incompatible)assert.equal(i.cell,c);
  }
 }
 assert.equal(JSON.stringify(b),before);assert.equal(b.capabilities.edit,false);assert.equal(b.capabilities.applyFinancial,false);
});
test('type analysis shares stock, DF, coverage and commercial GMROI with the selected objective, without another financial calculation',()=>{
 const p=createTbxPresentation(bundle(),()=>now);
 for(const days of [30,120])for(const month of [1,8,12,'year']){
  const bound=p.forTarget(days),d=prepareTypeAnalysis({scope:woman,catalog:p.catalog,adapter:bound,period:month});assert.equal(d.state,'ready');
  const r=d.rows.find(r=>r.type===botin.type),v=p.read(botin,days),period=month==='year'?{kind:'period',year:2026,period:'year'}:request(month);
  for(const [id,i] of Object.entries(r.indicators))assert.deepEqual(i,v.indicator(id,period));
  assert.deepEqual(r.needs,v.inventoryNeeds(period));assert.equal(r.signals.some(s=>s.id==='pending-stock'),false);
  assert.equal(bound.read(botin),v);assert.equal(bound.types(woman.gender).find(v=>v.scope.type===botin.type),v);
 }
 assert.notEqual(p.forTarget(30).read(botin).indicator('closing',request(12)).value,p.forTarget(120).read(botin).indicator('closing',request(12)).value);
});
test('needs publish only existing target and signed gap; independent projections do not fabricate assignments',()=>{
 const v=createTbxPresentation(bundle(),()=>now).read(botin,120),n=v.inventoryNeeds(request(12));
 near(n.stockTarget.value,v.indicator('stock-target',request(12)).value);near(n.signedGap.value,v.indicator('gap',request(12)).value);assert.equal(n.targetDays,120);
 for(const id of ['minimumNeed','minimumAssigned','additionalAssigned','shortfall']){assert.equal(n[id].value,null);assert.equal(n[id].state,'not-applicable');}
 const excess=bundle();excess.tables.stock.rows.filter(r=>r.ANO===2026&&r.MES===8).forEach(r=>r.STOCK_COST='3000000000');const a=createTbxPresentation(excess,()=>now).read(botin,30).inventoryNeeds(request(12));assert(a.signedGap.value<0);near(a.excess.value,-a.signedGap.value);assert.equal(a.additionalPending.value,0);
 assert.equal(v.inventoryNeeds(request(1)).stockTarget.value,null);assert.equal(v.inventoryNeeds({kind:'period',year:2026,period:1}).stockTarget.value,null);
});
test('missing stocks, scale-incompatible receipts and accounting indicators retain their own pending states',()=>{
 const b=bundle();b.tables.stock.rows=b.tables.stock.rows.filter(r=>!(r.GENERO_NAME==='MUJER'&&r.TIPO_NAME==='BOTIN'&&r.ANO===2026&&r.MES===2));
 const p=createTbxPresentation(b,()=>now),v=p.read(botin);
 assert.equal(v.indicator('closing',request(2)).value,null);assert.equal(v.indicator('receipts',request(7)).value,null);assert.equal(v.indicator('receipts',request(7)).availability,'invalid');
 assert.notEqual(v.indicator('sales',request(2)).value,null);assert.equal(p.read(scope).indicator('gmroi',request(1)).value,null);assert.equal(p.read(scope).indicator('accounting-margin',request(1)).value,null);
});
test('retained consumer views and bound adapters enforce expiry and context without accepting stale values',()=>{
 let clock=now;const p=createTbxPresentation(bundle(),()=>clock),v=p.read(botin),bound=p.forTarget(120);clock+=300001;
 assert.throws(()=>v.indicator('closing',request(1)),/vencido/);assert.throws(()=>v.inventoryNeeds(request(12)),/vencido/);assert.throws(()=>bound.types(woman.gender),/vencido/);
 assert.throws(()=>p.read({...scope,brand:'KEDS'}),/otro contexto/);assert.throws(()=>p.forTarget(45),/no admitido/);
});
test('one model/context objective survives level navigation and alternate models, independent of source revision',()=>{
 const r=createPlanningRuntimeRegistry(undefined,{model:'current',permissionScope:identity.permissionScope});
 r.setInventoryTarget(scope,120,identity);assert.equal(r.inventoryTarget(woman,identity),120);assert.equal(r.inventoryTarget(botin,identity),120);
 assert.equal(r.inventoryTarget(context,{...identity,model:'current'}),30);r.setInventoryTarget(context,60,{...identity,model:'current'});assert.equal(r.inventoryTarget(context,identity),120);
 for(const c of [{...context,brand:'KEDS'},{...context,className:'VESTUARIO'},{...context,year:2025}])assert.equal(r.inventoryTarget(c,identity),30);
 assert.throws(()=>r.inventoryTarget(context,{...identity,permissionScope:'permission-b'}),/permisos/);
 assert.throws(()=>r.setInventoryTarget(context,45,identity),/no admitido/);
 const other=createPlanningRuntimeRegistry(undefined,{...identity,permissionScope:'permission-b'});assert.equal(other.inventoryTarget(context,{...identity,permissionScope:'permission-b'}),30);
});
test('objective changes notify once and never initialize or evaluate the financial editor',()=>{
 let builds=0;const r=createPlanningRuntimeRegistry(async()=>{builds++;throw Error('must not initialize');},{model:'current',permissionScope:identity.permissionScope});let events=0;r.subscribe(()=>events++);
 r.setInventoryTarget(context,30,identity);assert.equal(events,0);r.setInventoryTarget(context,90,identity);r.setInventoryTarget(context,90,identity);assert.equal(events,1);assert.equal(builds,0);assert.equal(r.existingEditor({key:'unused'}),null);
 r.dispose();assert.equal(r.inventoryTarget(context,identity),30);
});
