import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync } from 'node:fs';
registerHooks({resolve(s,c,next){try{return next(s,c);}catch(error){if(s.startsWith('.')&&c.parentURL)for(const ext of ['.ts','.tsx']){const u=new URL(s+ext,c.parentURL);if(existsSync(u))return{url:u.href,shortCircuit:true};}throw error;}}});
const {normalizeTbxMoney,sumTbxMoney}=await import('./planning-tbx-money.ts');
const {createTbxPresentation}=await import('./planning-tbx-presentation.ts');
const {TBX_TABLES}=await import('./planning-tbx-model.ts');
const {planningFinancialSummary}=await import('./planning-financial-summary-model.ts');
const {financialSummarySubtitle}=await import('./planning-financial-summary-presentation.ts');
const {formatPlanningMoney}=await import('./planning-number-format.ts');
const all='__GTC_ALL__',now=Date.parse('2026-12-07T12:00:00Z');
const context={brand:'CATERPILLAR',className:'CALZADO',year:2026};
const scope={...context,collection:all,gender:'"MUJER"',type:'"BOTIN"'};
const row=(m,s='100000000',c='40000000',extra={})=>({ANO:2026,MES:m,GENERO_ID:102,GENERO_NAME:'MUJER',TIPO_NAME:'BOTIN',COLECCION_NAME:'INVIERNO-2026',CANAL_NAME:'BRICK & LIFE',source_rows:1,known_sales_rows:s===null?0:1,known_cost_rows:c===null?0:1,known_unit_rows:c===null?0:1,sales_original_unit:s,cost_original_unit:c,units_original:c===null?null:'1',...extra});
const receipt=(m,v='20000000',extra={})=>({...row(m),receipts_original_unit:v,known_cost_rows:v===null?0:1,...extra});
function bundle(commercial=[row(1)],receipts=[receipt(1)]){
 return {schemaVersion:1,model:'tbx',identity:{model:'tbx',permissionScope:'test'},context,sourceKey:'financial-r1',
 checkedAt:new Date(now).toISOString(),fetchedAt:new Date(now).toISOString(),expiresAt:new Date(now+300000).toISOString(),
 tables:{stock:{table:TBX_TABLES.stock,revision:'stock-r1',rows:[]},commercial:{table:TBX_TABLES.commercial,revision:'commercial-r1',rows:commercial},receipts:{table:TBX_TABLES.receipts,revision:'receipts-r1',rows:receipts}},
 unitPolicy:'unconfirmed-original-units',stockPolicy:'unconfirmed-snapshot-no-sum',capabilities:{read:true,edit:false,project:false,applyFinancial:false},stats:[]};
}
const view=b=>createTbxPresentation(b,()=>now).read(scope);
const cell=(v,id,m=1)=>v.rows.find(r=>r.id===id).cells[m-1];
const annual=(v,id)=>v.rows.find(r=>r.id===id).periodCells.year;
for(const [raw,exact] of [['1820976655','1820.976655'],['0','0'],['-123.456789123','-0.000123456789123'],['0.000000001','0.000000000000001'],['1e6','1'],['1234567890123456789.123456789','1234567890123.456789123456789']]){
 test('exact single CLP conversion preserves NUMERIC precision: '+raw,()=>{
  const a=normalizeTbxMoney(raw,'source/revision');assert.equal(a.originalAmount,raw);assert.equal(a.normalizedExact,exact);
  assert.equal(a.originalUnit,'unknown');assert.equal(a.assumedUnit,'CLP');assert.equal(a.conversionFactor,'0.000001');assert.equal(a.validation,'conditional-clp');assert.equal(a.provenance,'source/revision');
 });
}
test('declared CLP is distinguished from the experimental unknown-unit assumption',()=>{
 const a=normalizeTbxMoney('1000000','s','CLP');assert.equal(a.value,1);assert.equal(a.validation,'declared-clp');assert.equal(a.assumedUnit,null);
 assert.throws(()=>normalizeTbxMoney('1','s','USD'),/Unidad/);
});
test('normalization rejects an already normalized object rather than dividing twice',()=>{
 const a=normalizeTbxMoney('1000000','s');assert.throws(()=>normalizeTbxMoney(a,'s'),/otra vez/);assert.equal(a.normalizedExact,'1');
});
test('exact aggregation uses original decimals instead of binary floating point display values',()=>{
 const a=sumTbxMoney(['0.1','0.2','0.000000001'].map(v=>normalizeTbxMoney(v,'s')),'total');
 assert.equal(a.originalAmount,'0.300000001');assert.equal(a.normalizedExact,'0.000000300000001');
});
for(const raw of [null,'bad','1.0000000001',NaN,Infinity,Number.MAX_SAFE_INTEGER+1]){
 test('missing or unsafe money cannot become a financial zero: '+String(raw),()=>{
  const a=normalizeTbxMoney(raw,'s');assert.equal(a.value,null);assert.equal(a.financialCompatible,false);
  assert.equal(a.validation,raw===null?'missing':'invalid');
 });
}
test('compatible margin uses the existing commercial formula without requiring stock or receipts',()=>{
 const v=view(bundle([row(1,'1820976655','796463832')],[]));
 assert.equal(cell(v,'opening').value,null);assert.equal(cell(v,'receipts').value,null);
 assert.equal(cell(v,'margin').value,(1820.976655-796.463832)/1820.976655*100);
 assert.match(cell(v,'margin').provenance,/No necesita stock/);
});
test('unknown base, null costs and zero denominator keep monthly margin pending',()=>{
 for(const r of [row(1,'10',null),row(1,'0','0'),row(1,null,'0'),row(1,'-10','1')]){
  assert.equal(cell(view(bundle([r])),'margin').value,null);
 }
});
test('a partial subtotal is visible but cannot fabricate a full-universe margin',()=>{
 const v=view(bundle([row(1),row(1,'5',null)]));assert.equal(cell(v,'sales').value,100.000005);
 assert.equal(cell(v,'cost').availability,'partial');assert.equal(cell(v,'margin').value,null);
});
test('source zero, null and absence have different metadata and labels',()=>{
 const v=view(bundle([row(1,'0','0'),row(2,'5',null)]));
 assert.equal(cell(v,'sales',1).value,0);assert.equal(cell(v,'cost',2).emptyLabel,'Nulo');
 assert.equal(cell(v,'sales',3).emptyLabel,'Sin dato');assert.equal(cell(v,'sales',3).availability,'no-records');
});
test('receipts with the July/August scale problem are not automatically corrected or totaled',()=>{
 const v=view(bundle([row(1)],[receipt(1),receipt(7,'987080833103'),receipt(8,'89167678792')]));
 assert.equal(cell(v,'receipts',7).value,987080.833103);assert.equal(cell(v,'receipts',8).value,89167.678792);
 assert.equal(cell(v,'receipts',7).monetary.validation,'incompatible-scale');assert.equal(cell(v,'receipts',7).financialCompatible,false);
 assert.equal(annual(v,'receipts').value,20);assert.deepEqual(annual(v,'receipts').coverage.months,[1]);
 assert.equal(v.indicator('receipts',{kind:'month',year:2026,month:7}).value,null);
});
test('annual and semester partial sums disclose exactly which months are included',()=>{
 const v=view(bundle([row(1),row(3)])),a=annual(v,'sales');
 assert.equal(a.value,200);assert.equal(a.availability,'partial');assert.deepEqual(a.coverage.months,[1,3]);assert.equal(a.coverage.expectedMonths.length,12);
 assert.match(a.status,/2\/12/);assert.match(a.provenance,/no es total completo/);
});
test('complete semesters are distinguished from incomplete annual aggregates',()=>{
 const v=view(bundle(Array.from({length:6},(_,i)=>row(i+1)))),r=v.rows.find(r=>r.id==='sales');
 assert.equal(r.periodCells[1].value,600);assert.equal(r.periodCells[1].coverage.state,'complete');
 assert.equal(r.periodCells.year.coverage.state,'partial');
});
test('accumulated margins use paired monthly monetary amounts, not average percentages or August sales',()=>{
 const v=view(bundle([row(1,'100000000','20000000'),row(2,'900000000','800000000'),row(8,'500000000',null)]));
 assert.equal(annual(v,'margin').value,18);assert.deepEqual(annual(v,'margin').coverage.months,[1,2]);
 assert.equal(annual(v,'sales').value,1500);assert.equal(annual(v,'cost').value,820);
});
test('recorded zero-sale/zero-cost months participate in a compatible accumulated margin',()=>{
 const v=view(bundle([row(1,'0','0'),row(2)]));assert.deepEqual(annual(v,'margin').coverage.months,[1,2]);assert.equal(annual(v,'margin').value,60);
});
test('channel breakdowns preserve source totals and the same accumulated-margin rule',()=>{
 const v=view(bundle([row(1),row(1,'200000000','150000000',{CANAL_NAME:'ECOMMERCE'})]));
 const r=v.rows.find(r=>r.id==='margin');assert.equal(r.breakdown.length,2);
 assert.equal(r.breakdown[1].periodCells.year.value,25);assert.equal(r.periodCells.year.value,(300-190)/300*100);
});
test('historical sales variation stays pending when the real annual data contract has no reference',()=>{
 const v=view(bundle());assert(cell(v,'sales').value!==null);assert.equal(cell(v,'variation').value,null);
 assert.equal(v.salesComparison({kind:'month',year:2026,month:1}).comparisonValidated,false);
});
test('direct stock and authorized DF do not invent accounting margin, adjustments, DC, GMROI or target',()=>{
 const b=bundle();b.tables.stock.rows=[{ANO:2026,MES:1,STOCK_COST:'100000000',STOCK_UNIT:5}];
 const v=createTbxPresentation(b,()=>now).read({...scope,gender:all,type:all});
 assert.equal(cell(v,'closing').value,100);assert.equal(cell(v,'opening').value,null);
 assert.equal(cell(v,'financial-days').value,75);
 for(const id of ['accounting-margin','adjustments','coverage-days','gmroi','stock-target','gap']){
  assert(v.rows.find(r=>r.id===id).cells.every(c=>c.value===null));assert.equal(annual(v,id).value,null);
 }
});
test('financial summary uses the same partial values and labels commercial margin explicitly at macro level',()=>{
 const b=bundle([row(1),row(8,'5',null)]),ctx={...scope,gender:all,type:all},v=createTbxPresentation(b,()=>now).read(ctx);
 const s=planningFinancialSummary({context:ctx,expectedRevision:b.sourceKey,state:'ready',source:{kind:'historical',context:ctx,revision:b.sourceKey,rows:v.rows,resolvePeriodCell:()=>{throw Error('unexpected fallback')}}});
 assert.equal(s.presentation,'historical');for(const id of ['sales','margin','receipts'])assert.equal(s.indicators.find(r=>r.id===id).value,annual(v,id).value);
 assert.equal(s.indicators[1].sourceRowId,'margin');assert.match(s.indicators[1].title,/comercial/);assert(!s.indicators[1].title.includes('contable'));
 assert.match(s.indicators[0].title,/acumulada/);assert(!s.indicators[0].title.includes('año'));assert.match(financialSummarySubtitle(s.indicators[0],s),/2\/12/);
});
test('shared historical summary still rejects foreign context and revision',()=>{
 const b=bundle(),v=view(b),src={kind:'historical',context:scope,revision:b.sourceKey,rows:v.rows,resolvePeriodCell:()=>null};
 assert.equal(planningFinancialSummary({context:scope,expectedRevision:'r2',state:'ready',source:src}).state,'incompatible');
 assert.equal(planningFinancialSummary({context:{...scope,brand:'KEDS'},expectedRevision:b.sourceKey,state:'ready',source:src}).state,'incompatible');
});
test('normalizing and navigating scope never changes raw originals or scales a cache hit twice',()=>{
 const b=bundle(),before=JSON.stringify(b),p=createTbxPresentation(b,()=>now),a=p.read(scope);
 assert.equal(a,p.read(scope));assert.equal(cell(a,'sales').value,100);p.read({...scope,type:all});p.read({...scope,gender:all,type:all});
 assert.equal(cell(a,'sales').monetary.originalAmount,'100000000');assert.equal(JSON.stringify(b),before);
});
test('renewed validity, different revisions and expired cache hits retain their source guards',()=>{
 const b=bundle(),p=createTbxPresentation(b,()=>now);p.read(scope);
 assert.throws(()=>createTbxPresentation({...b,expiresAt:new Date(now-1).toISOString()},()=>now).read(scope),/vencido/);
 const renewed={...b,checkedAt:new Date(now+1).toISOString(),expiresAt:new Date(now+999999).toISOString()};
 assert.equal(cell(view(renewed),'sales').value,100);
 const changed=bundle([row(1,'200000000')]);changed.sourceKey='r2';assert.equal(cell(view(changed),'sales').value,200);assert.equal(cell(p.read(scope),'sales').value,100);
});
test('0/2 shared formatting changes display only and source/precision remain intact',()=>{
 const a=normalizeTbxMoney('1820976655','s');assert.equal(formatPlanningMoney(a.value,0),'1.821');assert.equal(formatPlanningMoney(a.value,2),'1.820,98');assert.equal(a.normalizedExact,'1820.976655');
});
test('an already cached scope checks original expiry again on every read',()=>{
 const b=bundle();let clock=now;const p=createTbxPresentation(b,()=>clock);const first=p.read(scope);
 assert.equal(cell(first,'sales').value,100);clock=now+300001;assert.throws(()=>p.read(scope),/vencido/);
});

const stockRow=(year,month,amount,extra={})=>({ANO:year,MES:month,MARCA_NAME:'CATERPILLAR',CLASE_NAME:'CALZADO',GENERO_ID:102,GENERO_NAME:'MUJER',TIPO_NAME:'BOTIN',COLECCION_NAME:'INVIERNO-2026',TEMPORADA_COLECCION_NAME:'COLECCION INVIERNO',CANAL_NAME:'BODEGAS',CADENA_NAME:'BODEGAS',CENTRO_COSTO_HOST:'0',TIENDA_NAME:'TODAS LAS BODEGAS',TIENDA_NAME_NO_ESTANDAR:'Todas las Bodegas',STOCK_COST:amount,STOCK_UNIT:'1',...extra});
function stockBundle(rows){const b=bundle();b.tables.stock.rows=rows;return b;}
test('direct monthly stock uses prior December for January and never sums different months',()=>{
 const v=view(stockBundle([stockRow(2025,12,'10000000'),stockRow(2026,1,'20000000'),stockRow(2026,2,'30000000')]));
 assert.equal(cell(v,'opening',1).value,10);assert.equal(cell(v,'closing',1).value,20);
 assert.equal(cell(v,'opening',2).value,20);assert.equal(cell(v,'closing',2).value,30);
 assert.equal(cell(v,'opening',3).value,30);assert.equal(cell(v,'closing',3).value,null);
});
test('stocks preserve signs, original precision, units and the existing display format',()=>{
 const b=stockBundle([stockRow(2026,1,'-1234567.123456789')]),before=JSON.stringify(b),v=view(b),c=cell(v,'closing');
 assert.equal(c.monetary.originalAmount,'-1234567.123456789');assert.equal(c.monetary.normalizedExact,'-1.234567123456789');
 assert.equal(c.negative,true);assert.equal(formatPlanningMoney(c.value,2),'-1,23');assert.equal(JSON.stringify(b),before);
});
test('stock absence, null, invalid money and confirmed zero remain distinct',()=>{
 const v=view(stockBundle([stockRow(2026,1,'0'),stockRow(2026,2,null),stockRow(2026,3,'invalid')]));
 assert.equal(cell(v,'closing',1).value,0);assert.equal(cell(v,'closing',2).value,null);assert.equal(cell(v,'closing',2).emptyLabel,'Nulo');
 assert.equal(cell(v,'closing',3).emptyLabel,'Inválido');assert.equal(cell(v,'closing',4).emptyLabel,'Sin dato');assert.equal(cell(v,'opening',3).value,null);
});
test('null members cannot fabricate a complete stock or a comparable following opening',()=>{
 const v=view(stockBundle([stockRow(2026,1,'5000000'),stockRow(2026,1,null,{TIENDA_NAME:'CD DEVOLUCION'})]));
 assert.equal(cell(v,'closing',1).value,null);assert.equal(cell(v,'opening',2).value,null);
});
test('different warehouse locations sharing host 0 remain separate records with explicit overlap warning',()=>{
 const v=view(stockBundle([stockRow(2026,1,'10000000'),stockRow(2026,1,'-2000000',{TIENDA_NAME:'CD DEVOLUCION',TIENDA_NAME_NO_ESTANDAR:'CD DEVOLUCION'})]));
 assert.equal(cell(v,'closing').value,8);assert.match(cell(v,'closing').provenance,/superposición/);assert.match(cell(v,'closing').provenance,/no son cierres/i);
});
test('repeated complete dimension keys block ambiguous consolidation without deleting or deduplicating originals',()=>{
 const row=stockRow(2026,1,'10000000'),b=stockBundle([row,{...row}]),before=JSON.stringify(b),v=view(b);
 assert.equal(cell(v,'closing').value,null);assert.equal(cell(v,'closing').emptyLabel,'Revisar');assert.equal(JSON.stringify(b),before);
});
test('macro, gender, type and collection stocks are direct sums of their own source rows',()=>{
 const b=stockBundle([stockRow(2026,1,'10000000'),stockRow(2026,1,'20000000',{TIPO_NAME:'ZAPATILLA'}),stockRow(2026,1,'30000000',{GENERO_ID:101,GENERO_NAME:'HOMBRE'}),stockRow(2026,1,'40000000',{COLECCION_NAME:'VERANO-2026'})]);
 const p=createTbxPresentation(b,()=>now);
 assert.equal(cell(p.read({...scope,gender:all,type:all}),'closing').value,100);
 assert.equal(cell(p.read({...scope,type:all}),'closing').value,70);assert.equal(cell(p.read(scope),'closing').value,50);
 assert.equal(cell(p.read({...scope,collection:'"INVIERNO-2026"'}),'closing').value,10);
});
test('September may show the August candidate opening while its own close remains absent',()=>{
 const v=view(stockBundle([stockRow(2026,8,'25000000')]));assert.equal(cell(v,'opening',9).value,25);assert.equal(cell(v,'closing',9).value,null);
});
test('semester and annual stock cells use boundary balances instead of stock sums or last-known fallbacks',()=>{
 const v=view(stockBundle([stockRow(2025,12,'1000000'),stockRow(2026,1,'2000000'),stockRow(2026,6,'3000000'),stockRow(2026,8,'4000000')]));
 assert.equal(v.rows.find(r=>r.id==='opening').periodCells[1].value,1);assert.equal(v.rows.find(r=>r.id==='closing').periodCells[1].value,3);
 assert.equal(v.rows.find(r=>r.id==='opening').periodCells[2].value,3);assert.equal(annual(v,'opening').value,1);assert.equal(annual(v,'closing').value,null);
});
test('stock candidates are shared as conditioned presentation without enabling financial operations or changing flows',()=>{
 const original=bundle(),b=stockBundle([stockRow(2025,12,'1000000'),stockRow(2026,1,'2000000')]),a=view(original),v=view(b);
 for(const id of ['sales','cost','margin','receipts'])assert.deepEqual(v.rows.find(r=>r.id===id),a.rows.find(r=>r.id===id));
 for(const id of ['opening','closing']){assert.equal(cell(v,id).financialCompatible,false);assert.equal(v.indicator(id,{kind:'month',year:2026,month:1}).value,v.rows.find(r=>r.id===id).cells[0].value);}
 assert.equal(cell(v,'adjustments').value,21);assert.equal(v.indicator('adjustments',{kind:'month',year:2026,month:1}).value,v.rows.find(r=>r.id==='adjustments').cells[0].value);
 assert.equal(cell(v,'financial-days').value,1.5);
 assert.equal(cell(v,'gmroi').value,360);
 for(const id of ['coverage-days','stock-target','gap'])assert(v.rows.find(r=>r.id===id).cells.every(c=>c.value===null));
 assert.deepEqual(b.capabilities,{read:true,edit:false,project:false,applyFinancial:false});
});

function residueBundle(stocks,commercial=[row(1,'100000000','5000000')],receipts=[receipt(1,'20000000')]){const b=bundle(commercial,receipts);b.tables.stock.rows=stocks;return b;}
test('calculated residue uses the four direct monthly values with exact original arithmetic and explicit provenance',()=>{
 const v=view(residueBundle([stockRow(2025,12,'10000000'),stockRow(2026,1,'24000000')])),c=cell(v,'adjustments');
 assert.equal(c.value,-1);assert.equal(c.calculation.originalUnitResult,'-1000000');assert.equal(c.calculation.normalizedExact,'-1');
 assert.equal(c.status,'Cond.');assert.match(c.provenance,/no un movimiento ni un ajuste observado/);assert.equal(c.financialCompatible,false);
 assert.equal(v.rows.find(r=>r.id==='adjustments').label,'Ajuste calculado (residuo)');assert.equal(v.rows.find(r=>r.id==='adjustments').displayLabel,'Ajuste calculado (residuo)');
});
test('confirmed zero components produce a numeric zero residue rather than a missing cell',()=>{
 const v=view(residueBundle([stockRow(2025,12,'0'),stockRow(2026,1,'0')],[row(1,'0','0')],[receipt(1,'0')]));
 assert.equal(cell(v,'adjustments').value,0);assert.equal(cell(v,'adjustments').availability,'provisional');
});
test('missing or null receipts and missing or null costs never become zero residual inputs',()=>{
 const stocks=[stockRow(2025,12,'10000000'),stockRow(2026,1,'24000000')];
 for(const [costs,income] of [[[row(1)],[]],[[row(1)],[receipt(1,null)]],[[],[receipt(1)]],[[row(1,'1',null)],[receipt(1)]]]){
  assert.equal(cell(view(residueBundle(stocks,costs,income)),'adjustments').value,null);
 }
});
test('partial known subtotals cannot authorize a monthly residue',()=>{
 const b=residueBundle([stockRow(2025,12,'1'),stockRow(2026,1,'2')],[row(1,'1','1',{source_rows:2,known_cost_rows:1})],[receipt(1,'1')]);
 assert.equal(cell(view(b),'adjustments').value,null);
});
test('July and August receipts with incompatible scale block residues even with complete stocks and costs',()=>{
 for(const month of [7,8]){const v=view(residueBundle([stockRow(2026,month-1,'1'),stockRow(2026,month,'2')],[row(month,'1','1')],[receipt(month,'1')]));
  assert.equal(cell(v,'adjustments',month).value,null);assert.match(cell(v,'adjustments',month).provenance,/Escala/);}
});
test('missing prior stock, null stock and repeated stock dimensions block the residual',()=>{
 const a=stockRow(2026,1,'24000000');
 for(const stocks of [[a],[stockRow(2025,12,null),a],[stockRow(2025,12,'10000000'),a,{...a}]])assert.equal(cell(view(residueBundle(stocks)),'adjustments').value,null);
});
test('a parent residue is computed from its own aggregates and is not a sum of incomplete child residuals',()=>{
 const stocks=[stockRow(2025,12,'10000000'),stockRow(2026,1,'20000000'),stockRow(2025,12,'30000000',{TIPO_NAME:'ZAPATILLA'}),stockRow(2026,1,'40000000',{TIPO_NAME:'ZAPATILLA'}),stockRow(2025,12,'50000000',{GENERO_NAME:'HOMBRE',GENERO_ID:101}),stockRow(2026,1,'60000000',{GENERO_NAME:'HOMBRE',GENERO_ID:101})];
 const b=residueBundle(stocks,[row(1,'1','2000000'),row(1,'1','3000000',{TIPO_NAME:'ZAPATILLA'}),row(1,'1','4000000',{GENERO_NAME:'HOMBRE',GENERO_ID:101})],[receipt(1,'5000000'),receipt(1,'6000000',{GENERO_NAME:'HOMBRE',GENERO_ID:101})]);
 const p=createTbxPresentation(b,()=>now);
 assert.equal(cell(p.read(scope),'adjustments').value,7);assert.equal(cell(p.read({...scope,type:'"ZAPATILLA"'}),'adjustments').value,null);
 assert.equal(cell(p.read({...scope,type:all}),'adjustments').value,20);assert.equal(cell(p.read({...scope,gender:all,type:all}),'adjustments').value,28);
});
test('residual precision survives cancellation of large source amounts without binary-float subtraction',()=>{
 const amount='123456789012345.123456789',b=residueBundle([stockRow(2025,12,amount),stockRow(2026,1,amount)],[row(1,'1','0.2')],[receipt(1,'0.1')]);
 const c=cell(view(b),'adjustments');assert.equal(c.calculation.originalUnitResult,'0.1');assert.equal(c.calculation.normalizedExact,'0.0000001');assert.equal(c.value,0.0000001);
});
test('partial residual accumulations identify included months, preserve zero totals and never claim complete adjustments',()=>{
 const v=view(residueBundle([stockRow(2025,12,'10000000'),stockRow(2026,1,'12000000'),stockRow(2026,2,'13000000'),stockRow(2026,3,'16000000')],[row(1,'1','1000000'),row(3,'1','1000000')],[receipt(1,'5000000'),receipt(3,'2000000')]));
 assert.equal(cell(v,'adjustments').value,-2);assert.equal(cell(v,'adjustments',2).value,null);assert.equal(cell(v,'adjustments',3).value,2);
 const a=annual(v,'adjustments');assert.equal(a.value,0);assert.deepEqual(a.coverage.months,[1,3]);assert.equal(a.coverage.state,'partial');assert.match(a.status,/2\/12/);assert.match(a.provenance,/no representa los ajustes completos/);assert.match(a.provenance,/Ene, Mar/);
});
test('complete residual semesters remain conditioned while the annual residual is partial',()=>{
 const stocks=[stockRow(2025,12,'0'),...Array.from({length:6},(_,i)=>stockRow(2026,i+1,String((i+1)*10000000)))];
 const v=view(residueBundle(stocks,Array.from({length:6},(_,i)=>row(i+1,'1','1000000')),Array.from({length:6},(_,i)=>receipt(i+1,'5000000'))));
 const h=v.rows.find(r=>r.id==='adjustments').periodCells[1];assert.equal(h.value,36);assert.equal(h.status,'Cond. 6/6');assert.equal(annual(v,'adjustments').coverage.state,'partial');assert.equal(annual(v,'adjustments').value,36);
});
test('residual calculations preserve raw inputs, existing rows, pending ratios and read-only capabilities',()=>{
 const b=residueBundle([stockRow(2025,12,'10000000'),stockRow(2026,1,'24000000')]),before=JSON.stringify(b),p=createTbxPresentation(b,()=>now),v=p.read(scope);
 assert.equal(v,p.read(scope));assert.equal(JSON.stringify(b),before);assert.equal(v.indicator('adjustments',{kind:'month',year:2026,month:1}).value,v.rows.find(r=>r.id==='adjustments').cells[0].value);
 assert.equal(cell(v,'financial-days').value,144);
 assert.equal(cell(v,'gmroi').value,47.5);
 for(const id of ['coverage-days','stock-target','gap'])assert.equal(cell(v,id).value,null);
 assert.deepEqual(b.capabilities,{read:true,edit:false,project:false,applyFinancial:false});assert.equal(cell(v,'closing').value,24);assert.equal(cell(v,'receipts').value,20);assert.equal(cell(v,'cost').value,5);
 assert.equal(formatPlanningMoney(cell(v,'adjustments').value,0),'-1');assert.equal(formatPlanningMoney(cell(v,'adjustments').value,2),'-1,00');
});

test('direct DF reuses the existing formula without requiring prior opening, receipts or adjustments',()=>{
 const v=view(residueBundle([stockRow(2026,1,'100000000')],[row(1,'1','10000000')],[])),c=cell(v,'financial-days');
 assert.equal(c.value,300);assert.equal(c.dayDecimals,2);assert.equal(c.status,'Cond.');assert.equal(cell(v,'opening').value,null);assert.equal(cell(v,'receipts').value,null);assert.equal(cell(v,'adjustments').value,null);
 assert.match(c.provenance,/No requiere ingresos ni ajustes/);assert.equal(c.financialDaysBasis.commercialDays,30);
});
test('DF accumulates original cost decimals before the existing financial formula',()=>{
 const v=view(residueBundle([stockRow(2026,2,'1')],[row(1,'1','0.1'),row(2,'1','0.2')],[])),c=cell(v,'financial-days',2);
 assert.equal(c.financialDaysBasis.cumulativeCostExact,'0.0000003');assert.equal(c.value,200);assert.equal(c.financialDaysBasis.commercialDays,60);
});
test('an absent or null accumulated cost blocks DF and is never skipped or filled with zero',()=>{
 const stocks=[stockRow(2026,2,'100000000')];
 for(const costs of [[row(2,'1','10000000')],[row(1,'1',null),row(2,'1','10000000')]]){
  const c=cell(view(residueBundle(stocks,costs,[])),'financial-days',2);assert.equal(c.value,null);assert.deepEqual(c.financialDaysBasis.missingCostMonths,[1]);}
});
test('partial cost subtotals cannot authorize DF even when they contain a number',()=>{
 const c=cell(view(residueBundle([stockRow(2026,1,'100000000')],[row(1,'1','10000000',{source_rows:2,known_cost_rows:1})],[])),'financial-days');assert.equal(c.value,null);
});
test('DF requires a compatible selected closing but not a reconstructed inventory trajectory',()=>{
 const costs=[row(1,'1','10000000'),row(2,'1','10000000')];
 const v=view(residueBundle([stockRow(2026,2,'100000000')],costs,[]));assert.equal(cell(v,'financial-days',1).value,null);assert.equal(cell(v,'financial-days',2).value,300);
 const r=stockRow(2026,1,'100000000');for(const stocks of [[{...r,STOCK_COST:null}],[r,{...r}]])assert.equal(cell(view(residueBundle(stocks,costs,[])),'financial-days').value,null);
});
test('zero denominator stays pending while a recorded zero stock with valid cost has numeric DF zero',()=>{
 const stock=[stockRow(2026,1,'0')];assert.equal(cell(view(residueBundle(stock,[row(1,'0','0')],[])),'financial-days').value,null);
 assert.equal(cell(view(residueBundle(stock,[row(1,'1','10000000')],[])),'financial-days').value,0);
});
test('missing receipts and July scale incompatibility do not block DF with valid stock and complete costs',()=>{
 const costs=Array.from({length:7},(_,i)=>row(i+1,'1','10000000'));
 const v=view(residueBundle([stockRow(2026,4,'100000000'),stockRow(2026,7,'100000000')],costs,[receipt(7,'123456789000')]));
 assert.equal(cell(v,'financial-days',4).value,300);assert.equal(cell(v,'financial-days',7).value,300);assert.equal(cell(v,'adjustments',7).value,null);
});
test('macro, gender and type DF use their own stock/cost aggregates instead of averaging Type ratios',()=>{
 const stocks=[stockRow(2026,1,'100000000'),stockRow(2026,1,'200000000',{TIPO_NAME:'ZAPATILLA'}),stockRow(2026,1,'700000000',{GENERO_ID:101,GENERO_NAME:'HOMBRE'})];
 const costs=[row(1,'1','10000000'),row(1,'1','90000000',{TIPO_NAME:'ZAPATILLA'}),row(1,'1','100000000',{GENERO_ID:101,GENERO_NAME:'HOMBRE'})];
 const p=createTbxPresentation(residueBundle(stocks,costs,[]),()=>now);
 assert.equal(cell(p.read(scope),'financial-days').value,300);assert.equal(cell(p.read({...scope,type:all}),'financial-days').value,90);assert.equal(cell(p.read({...scope,gender:all,type:all}),'financial-days').value,150);
});
test('DF semester and annual totals are period-end ratios with January-to-close costs, never averages',()=>{
 const costs=Array.from({length:12},(_,i)=>row(i+1,'1',String((i+1)*10000000))),stocks=Array.from({length:12},(_,i)=>stockRow(2026,i+1,String((i+1)*10000000)));
 const v=view(residueBundle(stocks,costs,[])),r=v.rows.find(r=>r.id==='financial-days');
 assert.equal(r.periodCells[1].value,cell(v,'financial-days',6).value);assert.equal(r.periodCells[2].value,cell(v,'financial-days',12).value);assert.equal(r.periodCells.year.value,r.periodCells[2].value);
 assert.equal(r.periodCells[2].financialDaysBasis.commercialDays,360);assert.equal(r.periodCells[2].financialDaysBasis.cumulativeCostExact,'780');
 assert.notEqual(r.periodCells.year.value,r.cells.reduce((n,c)=>n+c.value,0)/12);assert.match(r.periodCells[2].provenance,/enero–diciembre/);
});
test('DF never substitutes the last available month for a missing June or December closing',()=>{
 const costs=Array.from({length:12},(_,i)=>row(i+1,'1','10000000')),v=view(residueBundle([stockRow(2026,5,'100000000'),stockRow(2026,7,'100000000')],costs,[])),r=v.rows.find(r=>r.id==='financial-days');
 assert.equal(r.periodCells[1].value,null);assert.equal(r.periodCells[2].value,null);assert.equal(r.periodCells.year.value,null);
});
test('DF retains read-only boundaries, cache reuse, source immutability and pending future ratios',()=>{
 const b=residueBundle([stockRow(2026,1,'100000000')],[row(1,'1','10000000')],[]),before=JSON.stringify(b),p=createTbxPresentation(b,()=>now),v=p.read(scope);
 assert.equal(p.read(scope),v);assert.equal(JSON.stringify(b),before);assert.equal(v.indicator('financial-days',{kind:'month',year:2026,month:1}).value,v.rows.find(r=>r.id==='financial-days').cells[0].value);
 assert.equal(cell(v,'coverage-days').value,null);assert(cell(v,'gmroi').value<0);assert.deepEqual(b.capabilities,{read:true,edit:false,project:false,applyFinancial:false});
});

test('direct commercial GMROI uses the existing annualization and closing-stock average without receipts or adjustments',()=>{
 const v=view(residueBundle([stockRow(2026,1,'200000000')],[row(1,'100000000','40000000')],[])),c=cell(v,'gmroi');
 assert.equal(c.value,3.6);assert.equal(c.commercialGmroiBasis.cumulativeMargin,60);assert.equal(c.commercialGmroiBasis.annualizedMargin,720);assert.equal(c.commercialGmroiBasis.averageStock,200);
 assert.equal(c.ratioDecimals,'display');assert.equal(c.status,'Cond.');assert.match(c.provenance,/No promedia GMROI/);assert.equal(v.rows.find(r=>r.id==='gmroi').label,'GMROI comercial');
 assert.equal(cell(v,'opening').value,null);assert.equal(cell(v,'receipts').value,null);assert.equal(cell(v,'adjustments').value,null);
});
test('general accounting GMROI stays pending even when a commercial ratio could be computed',()=>{
 const p=createTbxPresentation(residueBundle([stockRow(2026,1,'200000000')],[row(1,'100000000','40000000')],[]),()=>now),v=p.read({...scope,gender:all,type:all}),r=v.rows.find(r=>r.id==='gmroi');
 assert(r.cells.every(c=>c.value===null));assert.equal(r.periodCells[1].value,null);assert.equal(r.periodCells.year.value,null);assert.equal(r.label,'GMROI contable');assert.match(r.cells[0].provenance,/no contienen margen contable/);
});
test('commercial GMROI requires every accumulated closing, unlike DF which only requires the selected closing',()=>{
 const v=view(residueBundle([stockRow(2026,2,'100000000')],[row(1,'100000000','10000000'),row(2,'100000000','10000000')],[]));
 assert.equal(cell(v,'gmroi',2).value,null);assert.deepEqual(cell(v,'gmroi',2).commercialGmroiBasis.missingStock,[1]);assert.equal(cell(v,'financial-days',2).value,300);
});
test('missing, null or partial sales/costs keep all affected accumulated GMROI periods pending',()=>{
 const stocks=[stockRow(2026,1,'100000000'),stockRow(2026,2,'100000000')];
 for(const costs of [[row(2)],[row(1,null,'1'),row(2)],[row(1,'1',null),row(2)],[row(1,'1','1',{source_rows:2,known_sales_rows:1}),row(2)],[row(1,'1','1',{source_rows:2,known_cost_rows:1}),row(2)]]){
  const c=cell(view(residueBundle(stocks,costs,[])),'gmroi',2);assert.equal(c.value,null);assert.deepEqual(c.commercialGmroiBasis.missingMargin,[1]);}
});
test('negative, null or duplicate stock observations cannot authorize GMROI and are never changed into zero',()=>{
 const a=stockRow(2026,1,'100000000');for(const stocks of [[{...a,STOCK_COST:null}],[{...a,STOCK_COST:'-100000000'}],[a,{...a}]])assert.equal(cell(view(residueBundle(stocks)),'gmroi').value,null);
});
test('a zero stock average stays pending while confirmed zero sales/costs yield GMROI zero with a positive stock average',()=>{
 assert.equal(cell(view(residueBundle([stockRow(2026,1,'0')])),'gmroi').value,null);
 const v=view(residueBundle([stockRow(2026,1,'100000000')],[row(1,'0','0')],[]));assert.equal(cell(v,'gmroi').value,0);assert.equal(cell(v,'margin').value,null);
});
test('negative commercial margin preserves its sign and yields the existing negative GMROI result',()=>{
 const c=cell(view(residueBundle([stockRow(2026,1,'100000000')],[row(1,'10000000','20000000')],[])),'gmroi');assert.equal(c.value,-1.2);assert.equal(c.negative,true);
});
test('GMROI annualizes cumulative monetary margin and averages stocks, never monthly GMROI values',()=>{
 const v=view(residueBundle([stockRow(2026,1,'100000000'),stockRow(2026,2,'900000000')],[row(1,'100000000','50000000'),row(2,'100000000','90000000')],[]));
 assert.equal(cell(v,'gmroi',1).value,6);assert.equal(cell(v,'gmroi',2).value,0.72);assert.equal(cell(v,'gmroi',2).commercialGmroiBasis.averageStock,500);assert.equal(cell(v,'gmroi',2).commercialGmroiBasis.annualizedMargin,360);
 assert.notEqual(cell(v,'gmroi',2).value,(6+0.72)/2);
});
test('gender and type ratios use their own direct aggregates without averaging Type ratios',()=>{
 const stocks=[stockRow(2026,1,'100000000'),stockRow(2026,1,'900000000',{TIPO_NAME:'ZAPATILLA'})],costs=[row(1,'100000000','50000000'),row(1,'100000000','90000000',{TIPO_NAME:'ZAPATILLA'})];
 const p=createTbxPresentation(residueBundle(stocks,costs,[]),()=>now);assert.equal(cell(p.read(scope),'gmroi').value,6);assert.equal(cell(p.read({...scope,type:all}),'gmroi').value,0.72);assert.equal(cell(p.read({...scope,gender:all,type:all}),'gmroi').value,null);
});
test('monetary margin retains original decimal precision before reusing the GMROI formula',()=>{
 const v=view(residueBundle([stockRow(2026,1,'1')],[row(1,'123456789012345.123456789','123456789012345.023456789')],[]));
 assert.equal(cell(v,'gmroi').commercialGmroiBasis.cumulativeMargin,0.0000001);assert.equal(cell(v,'gmroi').value,1.2);
});
test('GMROI June and December period totals reuse the accumulated close rather than monthly averages or last-known values',()=>{
 const stocks=Array.from({length:12},(_,i)=>stockRow(2026,i+1,String((i+1)*100000000))),costs=Array.from({length:12},(_,i)=>row(i+1,'100000000','90000000'));
 const v=view(residueBundle(stocks,costs,[])),r=v.rows.find(r=>r.id==='gmroi');assert.equal(r.periodCells[1].value,cell(v,'gmroi',6).value);assert.equal(r.periodCells[2].value,cell(v,'gmroi',12).value);assert.equal(r.periodCells.year.value,r.periodCells[2].value);
 assert.notEqual(r.periodCells[1].value,r.cells.slice(0,6).reduce((n,c)=>n+c.value,0)/6);
 const missing=view(residueBundle(stocks.slice(0,7),costs.slice(0,7),[]));assert.equal(annual(missing,'gmroi').value,null);assert.equal(missing.rows.find(r=>r.id==='gmroi').periodCells[2].value,null);
});
test('GMROI does not require receipts or adjustments and receipt scale incompatibility does not affect its own inputs',()=>{
 const stocks=Array.from({length:7},(_,i)=>stockRow(2026,i+1,'100000000')),costs=Array.from({length:7},(_,i)=>row(i+1,'100000000','90000000'));
 const v=view(residueBundle(stocks,costs,[receipt(7,'123456789000')]));assert.equal(cell(v,'gmroi',7).value,1.2);assert.equal(cell(v,'adjustments',7).value,null);
});
test('a cost hole blocks later GMROI even if later stocks and sales exist',()=>{
 const stocks=Array.from({length:12},(_,i)=>stockRow(2026,i+1,'100000000')),costs=Array.from({length:12},(_,i)=>row(i+1,'100000000',i===7?null:'90000000'));
 const v=view(residueBundle(stocks,costs,[]));assert(cell(v,'gmroi',7).value!==null);assert.equal(cell(v,'gmroi',8).value,null);assert.equal(cell(v,'gmroi',12).value,null);assert.equal(annual(v,'gmroi').value,null);
});
test('commercial GMROI keeps originals immutable, reuses cached views, preserves pending coverage and never enables editing',()=>{
 const b=residueBundle([stockRow(2026,1,'100000000')],[row(1,'100000000','90000000')],[]),before=JSON.stringify(b),p=createTbxPresentation(b,()=>now),v=p.read(scope);
 assert.equal(p.read(scope),v);assert.equal(JSON.stringify(b),before);assert.equal(v.indicator('gmroi',{kind:'month',year:2026,month:1}).value,v.rows.find(r=>r.id==='gmroi').cells[0].value);assert.equal(cell(v,'coverage-days').value,null);assert.deepEqual(b.capabilities,{read:true,edit:false,project:false,applyFinancial:false});
});
