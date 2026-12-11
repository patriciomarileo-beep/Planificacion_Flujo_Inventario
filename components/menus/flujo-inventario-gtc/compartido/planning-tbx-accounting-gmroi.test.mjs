import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
registerHooks({resolve(s,c,next){try{return next(s,c);}catch(e){if(s.startsWith('.')&&c.parentURL)for(const ext of ['.ts','.tsx']){const u=new URL(s+ext,c.parentURL);if(existsSync(u))return{url:u.href,shortCircuit:true};}throw e;}}});
const {createTbxPresentation}=await import('./planning-tbx-presentation.ts');
const {TBX_TABLES}=await import('./planning-tbx-model.ts');
const {adaptTbxAccountingView,tbxAccountingCommercialMonths,TBX_ACCOUNTING_CONTRACT,TBX_ROYALTY_TABLE,tbxAccountingSnapshotPayload}=await import('./planning-tbx-accounting.ts');
const {generalAccountingGmroi}=await import('./general-historical-ratios.ts');
const all='__GTC_ALL__',now=Date.now(),context={brand:'CATERPILLAR',className:'CALZADO',year:2026};
const scope={...context,collection:all,gender:all,type:all};
function bundle(){
 const stock=Array.from({length:6},(_,i)=>({ANO:2026,MES:i+1,GENERO_ID:102,GENERO_NAME:'MUJER',TIPO_NAME:'BOTIN',COLECCION_NAME:'INVIERNO-2026',STOCK_COST:String([1000,600,800,1100,900,700][i]*1e6),STOCK_UNIT:'1'}));
 const commercial=Array.from({length:8},(_,i)=>({ANO:2026,MES:i+1,GENERO_ID:102,GENERO_NAME:'MUJER',TIPO_NAME:'BOTIN',COLECCION_NAME:'INVIERNO-2026',CANAL_NAME:'BRICK & LIFE',source_rows:1,known_sales_rows:1,known_cost_rows:i===7?0:1,known_unit_rows:1,sales_original_unit:String((i+1)*100e6),cost_original_unit:i===7?null:String((40+i*10)*1e6),units_original:1}));
 return {schemaVersion:1,model:'tbx',identity:{model:'tbx',permissionScope:'test'},context:{...context},sourceKey:'kept-key',checkedAt:new Date(now).toISOString(),fetchedAt:new Date(now).toISOString(),expiresAt:new Date(now+300000).toISOString(),tables:{stock:{table:TBX_TABLES.stock,revision:'stock-r1',rows:stock},receipts:{table:TBX_TABLES.receipts,revision:'receipt-r1',rows:[]},commercial:{table:TBX_TABLES.commercial,revision:'commercial-r1',rows:commercial}},unitPolicy:'unconfirmed-original-units',stockPolicy:'unconfirmed-snapshot-no-sum',capabilities:{read:true,edit:false,project:false,applyFinancial:false},stats:[]};
}
function attach(b){const s={source:'bigquery',model:'tbx',contract:TBX_ACCOUNTING_CONTRACT,context:{...b.context},commercialRevision:b.tables.commercial.revision,commercialMonths:tbxAccountingCommercialMonths(b),table:TBX_ROYALTY_TABLE,jobId:'approved-job',sqlSha256:'approved-sql',extractedAt:new Date(now).toISOString(),rows:Array.from({length:6},(_,i)=>({ANO:2026,MES:i+1,source_rows:1,known_royalty_rows:1,null_royalty_rows:0,zero_royalty_rows:0,negative_royalty_rows:0,royalty_original:String((i+1)*10e6)}))};s.cacheVersion=createHash('sha256').update(JSON.stringify(tbxAccountingSnapshotPayload(s))).digest('hex');b.accountingRoyalty=s;return b;}
const row=(v,id)=>v.rows.find(r=>r.id===id),gmroi=(v,m=1)=>row(v,'gmroi').cells[m-1];
function run(b=attach(bundle()),changeView){const base=createTbxPresentation(b,()=>now).read(scope);changeView?.(base);const view=adaptTbxAccountingView(base,b,()=>now);return {b,base,view};}
const near=(a,b)=>assert(Math.abs(a-b)<1e-12,`${a} != ${b}`);

test('accounting GMROI reuses accumulated accounting profit and average closing stock',()=>{
 const {view}=run();near(gmroi(view).value,0.6);near(gmroi(view,2).value,1.35);
 assert.equal(gmroi(view,2).accountingGmroiBasis.cumulativeMargin,180);assert.equal(gmroi(view,2).accountingGmroiBasis.annualizedMargin,1080);
 assert.equal(gmroi(view,2).accountingGmroiBasis.averageStock,800);assert.match(gmroi(view).provenance,/GMROI contable/);assert.match(gmroi(view).provenance,/TOTAL_STOCK_TBX/);
 assert.equal(gmroi(view).availability,'provisional');assert.match(gmroi(view).provenance,/aditividad/);
});

test('numerical and availability parity with the unchanged Current V2 accounting calculator',()=>{
 const {view}=run(),a=row(view,'accounting-margin'),closing=row(view,'closing'),sales=row(view,'sales');
 // Controlled test contract only; no Toolbox response is fabricated in production.
 const control={...context,source:'bigquery',table:'parity-fixture-only',scenario:'2026E',executionDate:'2026-12-09',months:a.cells.map((c,i)=>({month:i+1,value:c.accountingBasis?.amount.value??null,records:c.accountingBasis?1:0}))};
 const rows=closing.cells.map((c,i)=>({year:2026,month:i+1,closing:c.value??null,sales:sales.cells[i].value??null}));
 for(let month=1;month<=12;month++){
  const reference=generalAccountingGmroi(rows,control,2026,month),actual=gmroi(view,month);
  if(reference.value===null)assert.equal(actual.value,null);else near(actual.value,reference.value);
 }
});

test('H1 is the June close, never the average of monthly GMROI; H2 and annual remain pending',()=>{
 const {view}=run(),r=row(view,'gmroi');assert.equal(r.periodCells[1].value,gmroi(view,6).value);
 assert.notEqual(r.periodCells[1].value,r.cells.slice(0,6).reduce((s,c)=>s+c.value,0)/6);
 assert.equal(r.periodCells[2].value,null);assert.equal(r.periodCells.year.value,null);
 assert.match(r.periodCells[1].provenance,/cierre de junio/);
 for(let m=7;m<=12;m++)assert.equal(gmroi(view,m).value,null);
});

test('January average excludes the previous December closing and every opening stock',()=>{
 const b=bundle();b.tables.stock.rows.push({...b.tables.stock.rows[0],ANO:2025,MES:12,STOCK_COST:'9999999999999'});
 const {view}=run(attach(b));assert.equal(gmroi(view).accountingGmroiBasis.averageStock,1000);near(gmroi(view).value,0.6);
});

test('missing February royalty blocks the cumulative result from February, never becomes zero',()=>{
 const b=attach(bundle());b.accountingRoyalty.rows=b.accountingRoyalty.rows.filter(r=>r.MES!==2);const {view}=run(b);
 near(gmroi(view).value,0.6);for(let month=2;month<=6;month++)assert.equal(gmroi(view,month).value,null);
});

test('null February cost blocks accounting GMROI despite later valid costs',()=>{
 const b=bundle();b.tables.commercial.rows[1].cost_original_unit=null;b.tables.commercial.rows[1].known_cost_rows=0;
 const {view}=run(attach(b));assert.equal(gmroi(view,2).value,null);assert.equal(gmroi(view,6).value,null);
});

for(const problem of ['missing','null','duplicate','negative'])test('incompatible closing blocks the accumulated result: '+problem,()=>{
 const b=bundle(),r=b.tables.stock.rows[1];
 if(problem==='missing')b.tables.stock.rows.splice(1,1);
 else if(problem==='null')r.STOCK_COST=null;
 else if(problem==='duplicate')b.tables.stock.rows.push({...r});
 else r.STOCK_COST='-1000000';
 const {view}=run(attach(b));near(gmroi(view).value,0.6);assert.equal(gmroi(view,2).value,null);assert.equal(gmroi(view,6).value,null);
});

test('zero average stock is not calculable rather than infinite or a fabricated zero ratio',()=>{
 const b=bundle();for(const s of b.tables.stock.rows)s.STOCK_COST='0';const {view}=run(attach(b));
 assert.equal(gmroi(view).value,null);assert.equal(gmroi(view).availability,'not-calculable');
});

test('a negative accounting amount remains a negative GMROI',()=>{
 const b=attach(bundle());b.accountingRoyalty.rows[0].royalty_original='70000000';const {view}=run(b);near(gmroi(view).value,-0.12);
});

test('zero sales retain Current V2 availability protections',()=>{
 const b=bundle();b.tables.commercial.rows[0].sales_original_unit='0';const {view}=run(attach(b));assert.equal(gmroi(view).value,null);assert.equal(gmroi(view,6).value,null);
});

test('receipts and adjustments are not prerequisites for accounting GMROI',()=>{
 const {view}=run();assert.equal(row(view,'receipts').cells[0].value,null);assert.notEqual(gmroi(view).value,null);
});

test('a projected or edited closing cannot stand in for the direct historical stock',()=>{
 const {view}=run(undefined,base=>{row(base,'closing').cells[0]={...row(base,'closing').cells[0],inventoryProjection:{kind:'closing'}};});
 assert.equal(gmroi(view).value,null);
});

test('an expired original or a changed commercial revision keeps GMROI pending',()=>{
 const b=attach(bundle()),{base}=run(b);const expired=adaptTbxAccountingView(base,{...b,expiresAt:new Date(now-1).toISOString()},()=>now);
 assert.equal(gmroi(expired).value,null);
 b.tables.commercial.revision='changed';assert.equal(gmroi(adaptTbxAccountingView(base,b,()=>now)).value,null);
});

test('unrelated financial rows and all original input records are preserved',()=>{
 const b=attach(bundle()),before=JSON.stringify(b),{base,view}=run(b);
 for(const r of base.rows)if(!['accounting-margin','gmroi'].includes(r.id))assert.equal(view.rows.find(x=>x.id===r.id),r);
 assert.equal(JSON.stringify(b),before);assert.equal(view.indicator('gmroi',{kind:'month',year:2026,month:1}).value,gmroi(view).value);
});

for(const selection of [{...scope,gender:'"MUJER"'},{...scope,gender:'"MUJER"',type:'"BOTIN"'}])test('the lower-level commercial GMROI is unchanged: '+selection.type,()=>{
 const b=attach(bundle()),base=createTbxPresentation(b,()=>now).read(selection);
 assert.equal(adaptTbxAccountingView(base,b,()=>now),base);
});

test('a closing from another stock revision cannot be paired with the accounting amounts',()=>{
 const b=attach(bundle()),base=createTbxPresentation(b,()=>now).read(scope);b.tables.stock.revision='new-stock-revision';
 const view=adaptTbxAccountingView(base,b,()=>now);assert.equal(gmroi(view).value,null);assert.notEqual(row(view,'accounting-margin').cells[0].value,null);
});
