import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
registerHooks({ resolve(s,c,n) { try { return n(s,c); } catch(e) { if(s.startsWith('.')&&c.parentURL){const u=new URL(s+'.ts',c.parentURL);if(existsSync(u))return{url:u.href,shortCircuit:true};}throw e;} } });
const { reconstruct2026Segment: run, openingSegmentWeights, forecastSegmentWeights, classifyReceiptCandidate, is2026SegmentReconstruction: enabled, DEFAULT_RECONSTRUCTION_OPTIONS: defaults, COMPLETE_RECONSTRUCTION_OPTIONS: complete, equivalentCollectionReference, equivalentSegmentVariation } = await import('./segment-reconstruction-2026.ts');
const { createSegmentReconstructionReader, SEGMENT_READS, buildSegmentReceipts } = await import('../../../../app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/history/segment-reader.ts');
const { createGtcHistoryGet } = await import('../../../../app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/history/handler.ts');
const all='__GTC_ALL__';
const scope={brand:'BRAND',className:'CLASS',year:2026,collection:'"INVIERNO-2026"',gender:'"HOMBRE"',type:'"BOTIN"'};
const commercial=(year,month,collection,gender,type,cost,sales=cost*2)=>({year,month,collection,gender,type,cost,sales,units:2,records:1,invalidSales:0,invalidCost:0,invalidUnits:0});
function fixture() {
 const commercialRows=[2024,2025].flatMap(year=>[3,4,5,6,7,8,10,11,12].flatMap(month=>[
 commercial(year,month,'INVIERNO-'+year,'HOMBRE','BOTIN',60),commercial(year,month,'INVIERNO-'+year,'MUJER','BOTIN',40)]));
 return {source:'bigquery',kind:'reconstruction-2026',schemaVersion:2,brand:'BRAND',className:'CLASS',year:2026,sources:{receipts:{table:'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_REPORTE_ACUMULATIVO',version:'2026-11-18T00:00:00Z'},commercial:{table:'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_TBX_VENTA_TRX_INV_ERP_CL',version:'2026-11-18T00:00:00Z'}},errors:{},fetchedAt:'2026-11-18T00:00:00Z',expiresAt:'2099-01-01T00:00:00Z',
 commercial:[...commercialRows,...Array.from({length:9},(_,i)=>[commercial(2026,i+1,'INVIERNO-2026','HOMBRE','BOTIN',10),commercial(2026,i+1,'INVIERNO-2026','MUJER','BOTIN',5)]).flat()],
 financial:[{year:2025,month:12,collection:'INVIERNO2026',closing:100},...Array.from({length:12},(_,i)=>({year:2026,month:i+1,collection:'INVIERNO2026',opening:i===0?100:90,closing:i<9?90:0,receipts:i<9?20:0,cost:i<9?15:0,adjustments:i<9?-15:0,sales:30}))],
 original:[{year:2025,month:12,collection:'INVIERNO2026',closing:100,records:1,invalid:0,invalidDates:0,dates:['01-12-2025']},...Array.from({length:9},(_,i)=>({year:2026,month:i+1,collection:'INVIERNO2026',closing:90,records:1,invalid:0,invalidDates:0,dates:['01-01-2026']}))],
 receipts:[...[2024,2025].flatMap(year=>[10,11,12].map(month=>({year,month,collection:'INVIERNO '+year,total:40,records:1,candidate:{},pending:0,eligibleRecords:1,conversionRows:0}))),...Array.from({length:9},(_,i)=>({month:i+1,collection:'INVIERNO 2026',total:20,candidate:{'"HOMBRE"':12,'"MUJER"':6},pending:2,records:2,eligibleRecords:1,conversionRows:1}))],
 toolbox:[10,11,12].map(month=>({month,scenario:month===10?'2026E':'2026FR',origin:month===10?'REAL':'FORECAST',execution:'2026-11-18',latestExecution:'2026-11-18',records:2,sales:100,cost:50,invalid:0})),
 plan:Array.from({length:12},(_,i)=>i+1).map(month=>({month,receipts:40,id:'saved-plan',version:'2026-11-10',opening:100,closing:90,sales:100,cost:50,adjustments:0}))};
}
test('activation matrix is exact and independent of pilot labels',()=>{
 for(const year of [2024,2025,2026,2027,2028])for(const collection of [all,scope.collection])for(const gender of [all,scope.gender])for(const type of [all,scope.type])
 assert.equal(enabled({...scope,year,collection,gender,type}),year===2026&&collection!==all&&gender!==all&&type!==all);
 assert.equal(enabled({...scope,className:'__TOTAL_BRAND__'}),false);
});
test('prior reference wins; opening allocations and residual conserve the collection',()=>{
 const result=run(fixture(),scope);assert.equal(result.initial,60);assert.equal(result.share,.6);assert.match(result.reference.reference,/2025/);
 assert.equal(result.allocations.reduce((s,r)=>s+r.amount,0)+result.openingPending,100);
});
test('historical costs and signed movements are direct, never scaled to financial costs',()=>{
 const d=fixture();d.commercial.find(r=>r.year===2026&&r.month===2&&r.gender==='HOMBRE').cost=-3;
 const r=run(d,scope);assert.equal(r.months[1].cost,-3);assert.equal(r.months[0].financialCostDifference,0);
 d.financial[0].cost=999;assert.equal(run(d,scope).months[0].cost,10);
});
test('operational balances carry without truncation; financial adjustment remains unassigned',()=>{
 const d=fixture(),r=run(d,scope);assert.equal(r.months[0].operational,62);assert.equal(r.months[1].opening,62);assert.equal(r.months[1].operational,64);
 assert.equal(r.months[0].closing,null);assert.equal(r.months[1].closing,null);assert.equal(r.months[1].days,null);assert.equal(r.months[0].completeSegmentsTotal,null);
 assert.equal(r.months[0].financial.adjustments,-15);
});
test('negative balances remain visible; no fake receipts or adjustments',()=>{
 const d=fixture();d.commercial.find(r=>r.year===2026&&r.month===1&&r.gender==='HOMBRE').cost=200;
 const r=run(d,scope);assert.equal(r.months[0].partial,-128);assert.equal(r.months[1].opening,-128);assert.equal(r.months[0].closing,null);
});
test('missing receipts are not observed zero and omissions accumulate',()=>{
 const d=fixture();d.receipts=[];const r=run(d,scope);assert.equal(r.months[0].assignedReceipts,null);assert.equal(r.months[0].operational,null);
 assert.equal(r.months[0].partial,50);assert.match(r.months[1].missing.join(' '),/mes 1/);assert.equal(r.months[1].opening,50);
});
test('financial zero requires explicit assumption and a compatible published period',()=>{
 const d=fixture();d.receipts=[];d.financial.forEach(r=>r.receipts=0);
 assert.equal(run(d,scope).months[0].assignedReceipts,null);
 const r=run(d,scope,{...defaults,allowFinancialZero:true});assert.equal(r.months[0].assignedReceipts,0);assert.match(r.months[0].receiptsOrigin,/supuesto/);
});
test('candidate genre stays an explicit assumption; pending receivings conserve totals',()=>{
 const d=fixture(),r=run(d,scope,{...defaults,receiptMethod:'candidate'});
 assert.equal(r.months[0].candidateGender,12);assert.equal(r.months[0].assignedReceipts,12);assert.equal(r.months[0].receiptPending,2);
 assert.equal(r.months[0].receiptDifference,0);assert.equal(r.months[0].operational,null);assert.match(r.months[0].receiptsOrigin,/NO CERTIFICADO/);
});
test('TC controls convert exactly once and reject incompatible or negative components',()=>{
 const base={HOMBRE:60,MUJER:40,NINO:0,NINA:0,OTROS:0,UNISEX:0};
 let c=classifyReceiptCandidate(100000,100,1000,base);assert.equal(c.eligible,true);assert.equal(c.converted,true);assert.equal(c.values.HOMBRE,.06);
 c=classifyReceiptCandidate(100,100,1000,base);assert.equal(c.converted,false);assert.equal(c.values.HOMBRE,.00006);
 assert.equal(classifyReceiptCandidate(100000,100,1000,{...base,MUJER:41}).eligible,false);
 assert.equal(classifyReceiptCandidate(-100,100,1000,{...base,HOMBRE:-60}).pending,-.0001);
 assert.equal(classifyReceiptCandidate(null,100,1000,base).pending,null);
});
test('receipt groups preserve every record and pending amount without duplicate expansion',()=>{
 const raw=[{month:1,collection:'INVIERNO 2026',pesos:100000,other:100,tc:1000,hombre:60,mujer:40,nino:0,nina:0,otros:0,unisex:0},
 {month:1,collection:'INVIERNO2026',pesos:50000,other:50,tc:1000,hombre:51,mujer:0,nino:0,nina:0,otros:0,unisex:0}];
 const r=buildSegmentReceipts(raw)[0];assert.equal(r.records,2);assert.equal(r.eligibleRecords,1);assert.ok(Math.abs(r.total-.15)<1e-12);assert.equal(r.pending,.05);
 assert.ok(Math.abs(Object.values(r.candidate).reduce((s,v)=>s+v,0)+r.pending-r.total)<1e-12);
});
test('no reference, invalid denominator, negatives or warned period remain protected',()=>{
 let d=fixture();d.commercial=d.commercial.filter(r=>r.year===2026);
 assert.equal(run(d,scope).initial,null);assert.equal(run(d,scope,{...defaults,retrospective:true}).reference.retrospective,true);
 for(const cost of [0,-5,NaN]){d=fixture();d.commercial.filter(r=>r.year<2026).forEach(r=>r.cost=cost);assert.equal(openingSegmentWeights(d,scope,defaults).valid,false);}
 d=fixture();assert.match(forecastSegmentWeights(d,12,false).reference,/2024/);
});
test('reference controls are local; frame mapping preserves old and future cohort ages',()=>{
 const d=fixture();d.commercial.push(commercial(2025,10,'VERANO-2023','HOMBRE','BOTIN',5),commercial(2025,10,'INVIERNO-2027','HOMBRE','BOTIN',2));
 const w=forecastSegmentWeights(d,10,false);assert.ok(w.weights.some(r=>r.collection==='VERANO2024'));assert.ok(w.weights.some(r=>r.collection==='INVIERNO2028'));
 assert.ok(Math.abs(w.weights.reduce((s,r)=>s+r.share,0)-1)<1e-10);
});
test('October uses REAL; November and December use FR, independently of stored commercial values',()=>{
 const d=fixture();d.toolbox.push({month:10,scenario:'2026_E',origin:'VENTAS_PRESUPUESTO',execution:'2026-11-18',latestExecution:'2026-11-18',records:1,sales:99999,cost:99999,invalid:0});
 const r=run(d,scope);assert.equal(r.months[9].aggregateSales,100);assert.equal(r.months[9].sales,60);assert.equal(r.months[9].cost,30);
 assert.match(r.months[9].origin,/REAL TOOLBOX AGREGADO/);assert.match(r.months[10].origin,/FORECAST 2026FR/);assert.match(r.months[11].receiptsOrigin,/Referencia histórica mensual.*2024/);
 assert.equal(r.months[9].publishedValid,false);
});
test('signed projected references retain negative shares only after explicit selection',()=>{
 const d=fixture();for(const year of [2024,2025])d.commercial.push(commercial(year,10,'VERANO-'+(year-2),'UNISEX','BOTIN',-2));
 assert.equal(forecastSegmentWeights(d,10,false).valid,false);
 const w=forecastSegmentWeights(d,10,true);assert.ok(w.weights.some(r=>r.share<0));assert.ok(Math.abs(w.weights.reduce((s,r)=>s+r.share,0)-1)<1e-10);
});
test('scope mismatch rejects instead of borrowing another year or brand',()=>{
 assert.throws(()=>run(fixture(),{...scope,brand:'OTHER'}));assert.throws(()=>run(fixture(),{...scope,year:2027}));
});
test('a complete path carries closures and original financial-day formula only with complete inputs',()=>{
 const d=fixture();d.financial.forEach(r=>r.adjustments=0);
 assert.equal(run(d,scope).months[0].closing,null);
 const r=run(d,scope,{...defaults,acceptZeroAdjustment:true});assert.equal(r.months[0].closing,62);assert.equal(r.months[1].opening,r.months[0].closing);assert.equal(r.months[0].days,62/(10/30));
 assert.equal(r.months[0].financialDifference,90-r.months[0].completeSegmentsTotal);
});
test('model does not mutate any source data or saved plan',()=>{
 const d=fixture(),before=JSON.stringify(d);run(d,scope);run(d,scope,{...defaults,receiptMethod:'candidate'});assert.equal(JSON.stringify(d),before);
});
test('existing GET authorizes first and never calls reconstruction outside exact scope',async()=>{
 let calls=0;const denied=createGtcHistoryGet(async()=>({user:null,status:401,error:'Denied'}),async()=>{},undefined,undefined,async()=>{calls++;return{};});
 const params=new URLSearchParams({marca:scope.brand,clase:scope.className,anio:'2026',coleccion:scope.collection,genero:scope.gender,tipo:scope.type,detalle:'reconstruccion-2026'});
 assert.equal((await denied(new Request('http://test/?'+params))).status,401);assert.equal(calls,0);
 const get=createGtcHistoryGet(async()=>({user:{},status:200,error:null}),async()=>{},undefined,undefined,async()=>{calls++;return{};});
 for(const[k,v]of [['anio','2027'],['coleccion',all],['genero',all],['tipo',all]]){const p=new URLSearchParams(params);p.set(k,v);assert.equal((await get(new Request('http://test/?'+p))).status,400);}
 assert.equal(calls,0);assert.equal((await get(new Request('http://test/?'+params))).status,200);assert.equal(calls,1);
});
test('reader applies dry run, per-source caps, no writes, cache and scope isolation',async()=>{
 const requests=[],tables=[];
 const client={dataset(){return{table(name){tables.push(name);const spec=SEGMENT_READS.find(r=>name==='ft_cl_planificacion_'+r.table);return{async getMetadata(){return[{lastModifiedTime:'1794420598575',schema:{fields:spec.required.map(name=>({name,type:'STRING'}))}}]}};}}},
 async createQueryJob(o){requests.push(o);assert.match(o.query,/^(SELECT|WITH) /);assert.doesNotMatch(o.query,/\b(INSERT|UPDATE|DELETE|MERGE|CREATE|DROP|ALTER)\b|TB_STOCK_DISP/);
 assert.equal(o.params.brand,'BRAND');assert.ok([100000000,250000000,300000000].includes(Number(o.maximumBytesBilled)));
 return[o.dryRun?{metadata:{statistics:{totalBytesProcessed:'100'}}}:{id:'job',async getQueryResults(){return[[]]},async getMetadata(){return[{statistics:{totalBytesProcessed:'100',query:{totalBytesBilled:'100'}}}]}}];}};
 const reader=createSegmentReconstructionReader(client,'us-east4',()=>1000);const r=await reader(scope);assert.equal(r.source,'bigquery');assert.equal(requests.length,12);
 await reader({...scope,gender:'"MUJER"'});assert.equal(requests.length,12);
 await assert.rejects(reader({...scope,year:2027}));assert.equal(requests.length,12);
});
test('original aggregate subtree stays mounted; new requests exist only inside conditional branch',()=>{
 const root=readFileSync(new URL('../flujo-inventario-gtc.tsx',import.meta.url),'utf8');
 assert.match(root,/<SegmentReconstruction2026 active=\{reconstructSegment\}/);assert.match(root,/data-gtc-aggregate hidden=\{isCommercialDetail && !reconstructSegment\}/);
 const panel=readFileSync(new URL('./segment-reconstruction-2026-panel.tsx',import.meta.url),'utf8');assert.doesNotMatch(panel,/<MonthlyPlanningGrid|<table/);assert.doesNotMatch(panel,/onSave|method: ['"]POST|localStorage/);
});

test('unclassified identities remain independently traceable in opening and receipt residuals',()=>{const d=fixture();d.commercial.filter(r=>r.year<2026&&r.gender==='MUJER').forEach(r=>r.type=null);const r=run(d,scope);assert.equal(r.openingAssigned,60);assert.equal(r.openingPending,40);assert.equal(r.months[0].receiptPending,8);assert.equal(r.months[0].receiptDifference,0);const c=run(d,scope,{...defaults,receiptMethod:'candidate'});assert.equal(c.months[0].receiptPending,8);assert.equal(c.months[0].receiptDifference,0);});

test('absent commercial forecast does not erase independently available receipt projections',()=>{const d=fixture();d.commercial.filter(r=>r.year<2026&&r.month>=10).forEach(r=>r.collection='VERANO-'+r.year);const r=run(d,scope);assert.equal(r.months[9].futureCollectionCost,null);assert.equal(r.months[9].cost,null);assert.equal(r.months[9].receiptTotal,40);assert.equal(r.months[9].cost,null);});

const { adaptSegmentPlanningRows: adapt } = await import('./segment-planning-adapter.ts');
const rowIds = ['sales','variation','margin','opening','receipts','adjustments','cost','closing','financial-days','coverage-days','gmroi'];
const originalRows = () => rowIds.map(id => ({ id, label: id, unit: id, kind:'editable', emphasis:id==='sales'?'sales':id==='closing'?'closing':undefined,
 groupStart:id==='sales'?'commercial':id==='opening'?'inventory':undefined,cells:[], references:'original reference',breakdown:[],disclosure:{expanded:true,onToggle(){},label:'original'} }));
test('adapter preserves eleven original rows and their three commercial disclosures without aggregate references',()=>{
 const base=originalRows(),before=base.map(r=>({...r})),r=run(fixture(),scope);
 const rows=adapt(base,{result:r,data:fixture(),simulation:true});
 assert.deepEqual(rows.map(r=>r.id),rowIds);
 assert.deepEqual(rows.map(({id,label,unit,emphasis,groupStart})=>({id,label,unit,emphasis,groupStart})),base.map(({id,label,unit,emphasis,groupStart})=>({id,label,unit,emphasis,groupStart})));
 assert.ok(rows.every(r=>r.cells.length===12&&!r.references));
 assert.deepEqual(rows.filter(r=>r.disclosure).map(r=>r.id),['sales','margin','cost']);
 assert.deepEqual(base,before);
});
test('adapter shows complete operating balances explicitly and keeps incomplete partials out of closing',()=>{
 const d=fixture(),r=run(d,scope),rows=adapt(originalRows(),{result:r,data:d,simulation:true});
 const closing=rows.find(r=>r.id==='closing');assert.equal(closing.cells[0].value,62);assert.equal(closing.cells[0].status,undefined);
 assert.equal(closing.cells[0].emptyLabel,'Pendiente');assert.match(closing.cells[0].provenance,/Saldo operativo estimado antes de ajustes: 62 MM\$/);
 assert.match(closing.cells[0].provenance,/no acredita conciliaci/);
 assert.equal(rows.find(r=>r.id==='adjustments').cells[0].value,null);assert.equal(rows.find(r=>r.id==='cost').cells[0].value,10);
 assert.equal(rows.find(r=>r.id==='opening').cells[1].value,62);
 assert.equal(rows.find(r=>r.id==='variation').cells[0].value,null);
 for(const id of ['financial-days','coverage-days','gmroi'])assert.equal(rows.find(r=>r.id===id).periodCells.year.value,null);
});
test('adapter totals use boundary stocks and aggregate margins; complete closure never uses partial balance',()=>{
 const d=fixture();d.financial.forEach(r=>r.adjustments=0);
 const r=run(d,scope,{...defaults,acceptZeroAdjustment:true}),rows=adapt(originalRows(),{result:r,data:d,simulation:true});
 assert.equal(rows.find(r=>r.id==='closing').cells[0].value,62);
 assert.equal(rows.find(r=>r.id==='closing').periodCells[1].value,r.months[5].closing);
 assert.equal(rows.find(r=>r.id==='opening').periodCells.year.value,r.initial);
 assert.equal(rows.find(r=>r.id==='margin').periodCells[1].value,50);
 assert.equal(rows.find(r=>r.id==='financial-days').cells[0].value,null); // A complete simulation is not a certified financial reconciliation.
});
test('adapter does not inherit aggregate values while loading, on failure or in identified mode',()=>{
 const base=originalRows(),blank=adapt(base,{result:null,data:null,simulation:true,message:'Error de lectura'});
 assert.ok(blank.every(r=>r.cells.every(c=>c.value===null)&&r.periodCells.year.value===null));
 assert.ok(blank.every(r=>r.cells[0].provenance==='Error de lectura'));
 const d=fixture(),r=run(d,scope),identified=adapt(base,{result:r,data:d,simulation:false});
 for(const id of ['opening','receipts','closing','adjustments'])assert.ok(identified.find(r=>r.id===id).cells.every(c=>c.value===null));
 assert.equal(identified.find(r=>r.id==='cost').cells[0].value,10);assert.equal(identified.find(r=>r.id==='cost').cells[9].value,null);
});


test('observed business detail preserves signed net totals and protects ambiguous aliases',()=>{
 const d=fixture();
 d.commercialBusinesses=d.commercial.flatMap(r=>[{...r,business:'BRICK & MORTAR',sales:r.sales*.6,cost:r.cost*.6},{...r,business:'ECOMMERCE',sales:r.sales*.4,cost:r.cost*.4}]);
 let m=run(d,scope).months[0];assert.equal(m.businesses.length,2);assert.equal(m.businesses[0].name,'BRICK & LIFE');
 assert.equal(m.businessSalesDifference,0);assert.equal(m.businessCostDifference,0);
 const male=d.commercialBusinesses.filter(r=>r.year===2026&&r.month===1&&r.gender==='HOMBRE');
 male[0].business='BRICK & LIFE';male[1].business='BRICK & MORTAR';male[0].cost=-3;male[1].cost=13;
 m=run(d,scope).months[0];assert.equal(m.businessCostDifference,0);assert.ok(m.businesses.every(b=>b.classificationPending));assert.ok(m.businesses.some(b=>b.cost===-3));
});
test('forecast business mix uses only the matching segment and preserves total after explicit sign option',()=>{
 const d=fixture();d.commercialBusinesses=d.commercial.map(r=>({...r,business:r.gender==='HOMBRE'?'WHOLESALE':'ECOMMERCE'}));
 const m=run(d,scope).months[9];assert.equal(m.businesses.length,1);assert.equal(m.businesses[0].name,'WHOLESALE');
 assert.equal(m.businesses[0].sales,m.sales);assert.equal(m.businesses[0].cost,m.cost);assert.match(m.businesses[0].origin,/ESTIMADO/);
});
test('missing business coverage never borrows brand totals and retains a functional disclosure',()=>{
 const d=fixture(),r=run(d,scope),rows=adapt(originalRows(),{result:r,data:d,simulation:true});
 for(const id of ['sales','margin','cost']){const row=rows.find(r=>r.id===id);assert.ok(row.disclosure);assert.equal(row.breakdown.length,0);assert.match(row.breakdownNote,/Sin desglose/);}
});
test('variation uses the approved equivalent collection and preserves quality exclusions',()=>{
 const d=fixture();d.commercial.push(commercial(2025,1,'INVIERNO-2025','HOMBRE','BOTIN',5,15));
 d.commercial.push(commercial(2025,1,'INVIERNO-2026','HOMBRE','BOTIN',100,9000));
 const r=run(d,scope);assert.equal(r.months[0].variation,(20/15-1)*100);
 assert.equal(r.months[0].variationReferenceSales,15);assert.equal(r.months[0].referenceSales,9000); // The independent legacy reference is not repurposed.
 assert.equal(r.months[11].variationReferenceSales,null);assert.ok(r.months[11].variationReferenceObservedSales>0);
 assert.match(r.months[11].variationOrigin,/incidencias/);
});

test('local assumptions affect only the selected segment and keep scenario differences visible',()=>{
 const d=fixture(),copy=JSON.stringify(d),base=run(d,scope);
 const edited=run(d,scope,{...defaults,local:{opening:65,months:{1:{receipts:14,cost:999},10:{sales:80,cost:25}}}});
 assert.equal(edited.initial,65);assert.equal(edited.openingDifference,-5);
 assert.equal(edited.months[0].cost,10);assert.equal(edited.months[0].operational,69);assert.equal(edited.months[0].receiptDifference,-2);
 assert.equal(edited.months[1].opening,69);assert.equal(edited.months[9].sales,80);assert.equal(edited.months[9].cost,25);
 assert.equal(run(d,{...scope,gender:'"MUJER"'}).initial,40);assert.equal(JSON.stringify(d),copy);assert.equal(run(d,scope).initial,base.initial);
});
test('null local input remains pending and its partial carry is visibly qualified',()=>{
 const d=fixture(),r=run(d,scope,{...defaults,local:{months:{1:{receipts:null}}}});
 assert.equal(r.months[0].operational,null);assert.equal(r.months[0].partial,50);assert.equal(r.months[1].openingState,'partial-carry');
 const rows=adapt(originalRows(),{result:r,data:d,simulation:true});assert.equal(rows.find(r=>r.id==='closing').cells[0].value,null);
 assert.match(rows.find(r=>r.id==='opening').cells[1].provenance,/ARRASTRE PARCIAL/);assert.equal(rows.find(r=>r.id==='opening').cells[1].status,undefined);
});

test('a signed commercial projection does not certify a negative receipt allocation',()=>{
 const d=fixture();
 for(const r of d.commercial.filter(r=>r.year<2026&&r.month===10)){r.cost=-r.cost;r.sales=-r.sales;}
 for(const year of [2024,2025])d.commercial.push(commercial(year,10,'VERANO-'+year,'HOMBRE','BOTIN',300,600));
 const m=run(d,scope,{...defaults,signedFlows:true,futurePlanMode:'saved'}).months[9];
 assert.ok(m.sales<0);assert.ok(m.cost<0);assert.equal(m.assignedReceipts,null);assert.equal(m.operational,null);
 assert.match(m.receiptsOrigin,/negativo/);
});

test('over-budget business detail never executes and preserves bounded totals without raising caps',async()=>{
 const seen=[];
 const client={dataset(){return{table(name){return{async getMetadata(){const specs=SEGMENT_READS.filter(s=>'ft_cl_planificacion_'+s.table===name);
 return[{lastModifiedTime:'1794420598575',schema:{fields:[...new Set(specs.flatMap(s=>s.required))].map(name=>({name,type:'STRING'}))}}];}};}}},
 async createQueryJob(o){
   const detail=o.query.includes('NEGOCIO_DETALLE')||o.query.includes('CAST(NULL AS FLOAT64) units');
   const estimate=detail?400000000:100;seen.push(o);
   if(o.dryRun)return[{metadata:{statistics:{totalBytesProcessed:String(estimate)}}}];
   assert.ok(estimate<=Number(o.maximumBytesBilled),'No over-budget data job may execute');
   return[{id:'safe',async getQueryResults(){return[[]]},async getMetadata(){return[{statistics:{totalBytesProcessed:'100',query:{totalBytesBilled:'100'}}}]}}];
 }};
 const read=createSegmentReconstructionReader(client,'us-east4',()=>1000),r=await read(scope);
 assert.deepEqual(r.errors,{});assert.ok(r.notices.toolboxBusiness);assert.ok(r.notices.commercialBusiness);
 assert.deepEqual(r.commercialBusinesses,[]);assert.ok(seen.some(o=>o.dryRun&&o.query.includes('NEGOCIO_DETALLE')));
 assert.ok(seen.filter(o=>!o.dryRun).every(o=>!o.query.includes('NEGOCIO_DETALLE')&&!o.query.includes('CAST(NULL AS FLOAT64) units')));
 const n=seen.length;await read(scope);assert.equal(seen.length,n,'Valid totals and explicit detail notices reuse the cache');
});

test('complete planning scenario allocates signed financial adjustments with nonnegative opening shares and carries their effect',()=>{
 const d=fixture(),before=JSON.stringify(d),r=run(d,scope,complete),other=run(d,{...scope,gender:'"MUJER"'},complete);
 assert.equal(r.months[0].adjustmentsAttributed,-9);assert.equal(other.months[0].adjustmentsAttributed,-6);
 assert.equal(r.months[0].closing,53);assert.equal(r.months[1].opening,53);
 for(let i=0;i<12;i++){
  const m=r.months[i],w=other.months[i];
  assert.equal(m.adjustmentsAttributed+w.adjustmentsAttributed+m.adjustmentPending,m.adjustmentTotal);
  assert.ok(Math.abs(m.adjustmentDifference)<1e-10);
  assert.equal(m.closing,m.opening+m.assignedReceipts+m.adjustmentsAttributed-m.cost);
  if(i)assert.equal(m.opening,r.months[i-1].closing);
 }
 assert.equal(JSON.stringify(d),before);
});
test('financial adjustment and source cost difference remain independent',()=>{
 const d=fixture(),base=run(d,scope,complete);d.financial.find(r=>r.year===2026&&r.month===1).cost=30;
 const m=run(d,scope,complete).months[0];assert.equal(m.financialCostDifference,-15);
 assert.equal(m.adjustmentsAttributed,base.months[0].adjustmentsAttributed);assert.equal(m.closing,base.months[0].closing);
 assert.match(m.adjustmentOrigin,/NO MOVIMIENTO/);
});
test('unidentified adjustment share remains explicit and conserves the collection',()=>{
 const d=fixture();d.commercial.filter(r=>r.year<2026&&r.gender==='MUJER').forEach(r=>r.type=null);
 const m=run(d,scope,complete).months[0];assert.equal(m.adjustmentAssignedTotal,-9);assert.equal(m.adjustmentPending,-6);
 assert.equal(m.adjustmentAssignedTotal+m.adjustmentPending+m.adjustmentDifference,m.adjustmentTotal);
 assert.equal(m.closing,53); // A different segment's residual is not invented as this segment's stock.
});
test('negative modeled closures are preserved, warned and passed to the unchanged financial-day formula',()=>{
 const d=fixture();d.financial.find(r=>r.year===2026&&r.month===1).adjustments=-300;
 const m=run(d,scope,complete).months[0];assert.equal(m.closing,-118);assert.ok(m.diagnostics.some(x=>x.includes('negativo')));
 assert.ok(m.diagnostics.some(x=>x.includes('extraordinario')));assert.equal(m.days,-118/(10/30));
});
test('missing financial adjustment blocks full stock without inventing a zero; unverified future zero never supplies it',()=>{
 const d=fixture();d.plan=[];const r=run(d,scope,{...complete,futureAdjustmentMethod:'pending'});assert.equal(r.months[9].adjustmentTotal,null);
 assert.equal(r.months[9].closing,null);assert.equal(r.months[10].closing,null);assert.match(r.months[10].missing.join(' '),/mes 10/);
 const rows=adapt(originalRows(),{result:r,data:d,simulation:true});assert.equal(rows.find(x=>x.id==='closing').cells[9].value,null);
});
test('positive projected mix records negative historical components and preserves positive total without changing observed returns',()=>{
 const d=fixture();
 for(const year of [2024,2025])d.commercial.push(commercial(year,10,'VERANO-'+year,'UNISEX','SANDALIA',-5,-10));
 const copy=JSON.stringify(d),f=forecastSegmentWeights(d,10,false,true);
 assert.equal(f.valid,true);assert.equal(f.treatment.negativeCost,-5);assert.equal(f.treatment.positiveCost,100);assert.equal(f.treatment.netCost,95);
 assert.equal(f.weights.find(r=>r.gender==='UNISEX').share,0);assert.equal(f.weights.reduce((s,w)=>s+w.share,0),1);
 assert.equal(forecastSegmentWeights(d,10,false).valid,false);
 const r=run(d,scope,complete);assert.equal(r.months[9].sales,60);assert.equal(r.months[9].cost,30);assert.equal(JSON.stringify(d),copy);
 d.commercial.find(r=>r.year===2026&&r.month===1&&r.gender==='HOMBRE').cost=-3;
 assert.equal(run(d,scope,complete).months[0].cost,-3);
});
test('return-dominated future mix is rejected even in positive mode and does not fabricate a forecast',()=>{
 const d=fixture();for(const year of [2024,2025])d.commercial.push(commercial(year,10,'VERANO-'+year,'UNISEX','SANDALIA',-200));
 assert.equal(forecastSegmentWeights(d,10,false,true).valid,false);assert.equal(run(d,scope,complete).months[9].cost,null);
});
test('estimated financial days require full stock and complete cumulative costs, not physical certification',()=>{
 const d=fixture(),r=run(d,scope,complete),rows=adapt(originalRows(),{result:r,data:d,simulation:true});
 assert.equal(r.months[0].days,159);assert.equal(rows.find(x=>x.id==='financial-days').cells[0].value,159);
 assert.match(rows.find(x=>x.id==='financial-days').cells[0].provenance,/ESTIMADOS/);
 d.commercial.filter(r=>r.year===2026&&r.month===1).forEach(r=>r.cost=0);
 assert.equal(run(d,scope,complete).months[0].days,null);
});
test('compact segment adapter keeps provenance out of visible cell status lines and uses complete scenario boundaries',()=>{
 const d=fixture(),r=run(d,scope,complete),rows=adapt(originalRows(),{result:r,data:d,simulation:true,local:{draft:()=>undefined,edit(){},restore(){}}});
 assert.ok(rows.every(r=>r.cells.every(c=>c.kind==='editable'?!c.props.status:!c.status)));
 assert.equal(rows.find(x=>x.id==='closing').periodCells[1].value,r.months[5].closing);
 assert.equal(rows.find(x=>x.id==='opening').periodCells[2].value,r.months[6].opening);
 assert.equal(rows.find(x=>x.id==='closing').periodCells.year.value,r.months[11].closing);
 assert.equal(rows.find(x=>x.id==='financial-days').periodCells.year.value,r.months[11].days);
 assert.equal(rows.find(x=>x.id==='variation').cells[0].emptyLabel,'No comparable');
 assert.match(rows.find(x=>x.id==='closing').cells[0].provenance,/apertura \+ ingresos \+ ajustes - costo/);
 for(const id of ['coverage-days','gmroi'])assert.ok(rows.find(r=>r.id===id).cells.every(c=>c.value===null));
});
test('local edits show explicit aggregate model deviations and do not reweight another segment adjustment',()=>{
 const d=fixture(),base=run(d,scope,complete);
 const r=run(d,scope,{...complete,local:{opening:65,months:{1:{receipts:14},10:{cost:35}}}});
 assert.equal(r.months[0].closing,60);assert.equal(r.months[0].modelledCollectionClosing,97);
 assert.equal(r.months[0].adjustmentsAttributed,base.months[0].adjustmentsAttributed);
 assert.equal(r.months[9].modelledCollectionClosing-base.months[9].modelledCollectionClosing,2); // +5 opening +2 receipt -5 future cost.
 const other=run(d,{...scope,gender:'"MUJER"'},complete);assert.equal(other.initial,40);assert.equal(other.months[0].adjustmentsAttributed,-6);
});

test('an incomplete candidate gender receipt is not promoted to a complete stock by the full scenario',()=>{
 const r=run(fixture(),scope,{...complete,receiptMethod:'candidate'});
 assert.equal(r.months[0].assignedReceipts,12);assert.equal(r.months[0].receiptPending,2);
 assert.equal(r.months[0].closing,null);assert.equal(r.months[0].days,null);
});

test('equivalent mapping normalizes only winter/summer of the planned year and rejects special or old collections',()=>{
 for(const name of ['INVIERNO-2026',' invierno 2026 ','INVIERNO2026'])assert.equal(equivalentCollectionReference(name,2026),'INVIERNO-2025');
 assert.equal(equivalentCollectionReference('VERANO-2026',2026),'VERANO-2025');
 for(const name of ['COLEGIO-2026','FUTURAS','INVIERNO-2025','VERANO-2027','OTRAS',null])assert.equal(equivalentCollectionReference(name,2026),null);
 assert.equal(equivalentCollectionReference('INVIERNO-2027',2027),'INVIERNO-2026'); // Utility only; the 2027 engine never calls it.
});
test('reference preserves segment identity, month, commercial signs and zero/missing distinctions',()=>{
 const d=fixture();d.commercial.push(commercial(2025,1,'INVIERNO2025','HOMBRE','BOTIN',5,8));
 d.commercial.push(commercial(2025,1,'INVIERNO2025','MUJER','BOTIN',5,999));
 d.commercial.push(commercial(2025,1,'INVIERNO2025','HOMBRE','ZAPATILLA',5,999));
 d.commercial.push(commercial(2025,1,'VERANO2025','HOMBRE','BOTIN',5,999));
 const ref=()=>equivalentSegmentVariation(d,scope,1,-2,'REAL COMERCIAL');
 let x=ref();assert.equal(x.referenceSales,8);assert.equal(x.variation,-125);assert.equal(x.records,1);
 const r=d.commercial.find(r=>r.year===2025&&r.month===1&&r.gender==='HOMBRE'&&r.type==='BOTIN'&&r.collection==='INVIERNO2025');
 r.sales=0;x=ref();assert.equal(x.observedSales,0);assert.equal(x.referenceSales,null);assert.equal(x.variation,null);assert.match(x.provenance,/igual a cero/);
 r.sales=-8;x=ref();assert.equal(x.observedSales,-8);assert.equal(x.referenceSales,null);assert.match(x.provenance,/negativa conservada/);
 r.sales=8;r.invalidSales=1;assert.equal(ref().referenceSales,null);
 d.commercial=d.commercial.filter(v=>v!==r);x=ref();assert.equal(x.observedSales,null);assert.equal(x.records,0);assert.match(x.provenance,/Sin registros/);
 assert.equal(equivalentSegmentVariation(d,{...scope,brand:'OTHER'},3,20,'REAL').referenceSales,null);
 assert.equal(equivalentSegmentVariation(d,{...scope,year:2027},3,20,'REAL').referenceSales,null);
});
test('observed zero numerator is a valid negative one hundred percent and current unknown stays unknown',()=>{
 const d=fixture();d.commercial.push(commercial(2025,1,'INVIERNO-2025','HOMBRE','BOTIN',2,8));
 assert.equal(equivalentSegmentVariation(d,scope,1,0,'REAL COMERCIAL').variation,-100);
 assert.equal(equivalentSegmentVariation(d,scope,1,null,'PENDIENTE').variation,null);
});
test('summer reference uses the same genre/type and month from summer of the previous year',()=>{
 const d=fixture(),sc={...scope,collection:'"VERANO-2026"'};
 d.commercial.push(commercial(2025,2,'VERANO-2025','HOMBRE','BOTIN',2,80));
 const r=equivalentSegmentVariation(d,sc,2,88.0000008,'REAL COMERCIAL');
 assert.equal(r.collection,'VERANO-2025');assert.equal(r.referenceSales,80);assert.equal(r.variation,(88.0000008/80-1)*100);
 assert.match(r.provenance,/2\/2026/);assert.match(r.provenance,/2\/2025/);
});
test('period variations aggregate both sales series before division; any invalid reference blocks the full period',()=>{
 const d=fixture(),r=run(d,scope,complete);
 r.months.forEach((m,i)=>{m.sales=(i+1)*7;m.variationReferenceSales=(i+3)*13;m.variation=(m.sales/m.variationReferenceSales-1)*100;});
 let rows=adapt(originalRows(),{result:r,data:d,simulation:true});
 const calc=ms=>(ms.reduce((s,m)=>s+m.sales,0)/ms.reduce((s,m)=>s+m.variationReferenceSales,0)-1)*100;
 const v=rows.find(x=>x.id==='variation');
 assert.equal(v.periodCells[1].value,calc(r.months.slice(0,6)));assert.equal(v.periodCells[2].value,calc(r.months.slice(6)));
 assert.equal(v.periodCells.year.value,calc(r.months));assert.notEqual(v.periodCells[1].value,r.months.slice(0,6).reduce((s,m)=>s+m.variation,0)/6);
 r.months[9].variationReferenceSales=null;
 rows=adapt(originalRows(),{result:r,data:d,simulation:true});
 assert.equal(rows.find(x=>x.id==='variation').periodCells[2].value,null);
 assert.equal(rows.find(x=>x.id==='variation').periodCells.year.value,null);
 assert.equal(rows.find(x=>x.id==='variation').periodCells.year.emptyLabel,'No comparable');
});
test('future comparisons identify estimated numerators and expose unrounded amounts and equivalent metadata',()=>{
 const d=fixture(),r=run(d,scope,complete),rows=adapt(originalRows(),{result:r,data:d,simulation:true});
 const variation=rows.find(x=>x.id==='variation');
 assert.match(variation.cells[9].provenance,/REAL TOOLBOX AGREGADO.*ESTIMADO/);
 assert.match(variation.cells[10].provenance,/FORECAST 2026FR/);
 for(const text of ['INVIERNO-2026','INVIERNO-2025','HOMBRE','BOTIN','venta actual sin redondear','venta hist'])assert.ok(variation.cells[9].provenance.includes(text));
});

const {allocationWarnings}=await import('./gtc-allocation-model.ts');
function reviewedFixture(gender='HOMBRE'){
 const data=fixture();data.brand='CATERPILLAR';data.className='CALZADO';
 data.sources.commercial.version='2026-11-11T18:09:58.575Z';
 for(const row of data.commercial.filter(r=>r.year===2025&&r.month===12)){
  row.records=row.gender==='HOMBRE'?91:123;
 }
 return {data,scope:{...scope,brand:data.brand,className:data.className,gender:JSON.stringify(gender)}};
}
test('H15.9 review authorizes only the two matching segment/version aggregates and retains the general warning',()=>{
 for(const gender of ['MUJER','HOMBRE']){
  const {data,scope:sc}=reviewedFixture(gender),before=JSON.stringify(data);
  const r=equivalentSegmentVariation(data,sc,12,50,'FORECAST 2026FR / ESTIMADO');
  assert.equal(r.quality.status,'usable-with-warning');assert.ok(r.referenceSales>0);assert.ok(r.quality.warnings.length);
  assert.match(r.provenance,/H15.9/);assert.match(r.provenance,/incidencias/);assert.match(r.provenance,/sin repeticiones/);
  assert.match(r.provenance,/2026-11-11T18:09:58.575Z/);
  assert.match(r.provenance,/No implica fuente transaccional completamente certificada/);
  assert.equal(r.variation,(50/r.referenceSales-1)*100);assert.equal(JSON.stringify(data),before);
  const months=run(data,sc,complete).months;assert.equal(months[11].variationQuality.status,'usable-with-warning');
 }
});
test('a review never crosses brand, class, collection, genre, type, period or source version',()=>{
 const {data,scope:sc}=reviewedFixture();
 for(const patch of [{brand:'OTHER'},{className:'OTHER'},{collection:'"VERANO-2026"'},{gender:'"UNISEX"'},{type:'"ZAPATILLA"'}]){
  const d=structuredClone(data),target={...sc,...patch};d.brand=target.brand;d.className=target.className;
  for(const row of d.commercial.filter(r=>r.year===2025&&r.month===12)){
   if(patch.collection)row.collection='VERANO-2025';if(patch.gender)row.gender='UNISEX';if(patch.type)row.type='ZAPATILLA';
  }
  assert.equal(equivalentSegmentVariation(d,target,12,50,'FORECAST').referenceSales,null);
 }
 const newer=structuredClone(data);newer.sources.commercial.version='2026-11-12T00:00:00Z';
 const stale=equivalentSegmentVariation(newer,sc,12,50,'FORECAST');assert.equal(stale.quality.status,'indeterminate');assert.match(stale.provenance,/versi.n comercial cambi/);
 assert.equal(stale.referenceSales,null);
 const noVersion=structuredClone(data);delete noVersion.sources.commercial.version;assert.equal(equivalentSegmentVariation(noVersion,sc,12,50,'FORECAST').referenceSales,null);
 const wrongTable=structuredClone(data);wrongTable.sources.commercial.table='other';assert.equal(equivalentSegmentVariation(wrongTable,sc,12,50,'FORECAST').referenceSales,null);
});
test('specific aggregate inconsistencies override the historical review without deduplicating or rescaling',()=>{
 const {data,scope:sc}=reviewedFixture();
 let d=structuredClone(data);const r=d.commercial.find(r=>r.year===2025&&r.month===12&&r.gender==='HOMBRE');
 d.commercial.push({...r});let v=equivalentSegmentVariation(d,sc,12,50,'FORECAST');
 assert.equal(v.quality.status,'inconsistent');assert.equal(v.observedSales,240);assert.equal(v.referenceSales,null);
 d=structuredClone(data);d.commercial.find(r=>r.year===2025&&r.month===12&&r.gender==='HOMBRE').records=90;
 v=equivalentSegmentVariation(d,sc,12,50,'FORECAST');assert.equal(v.quality.status,'inconsistent');assert.match(v.provenance,/cobertura de registros/);
 d=structuredClone(data);d.errors.commercial='Failed read';assert.equal(equivalentSegmentVariation(d,sc,12,50,'FORECAST').quality.status,'indeterminate');
});
test('independent business detail must reconcile its scoped sales, rows and version before any reference is usable',()=>{
 const {data,scope:sc}=reviewedFixture();
 const r=data.commercial.find(r=>r.year===2025&&r.month===12&&r.gender==='HOMBRE');
 data.commercialBusinesses=[{...r,business:'ECOMMERCE'}];data.sources.commercialBusiness={...data.sources.commercial};
 assert.equal(equivalentSegmentVariation(data,sc,12,50,'FORECAST').quality.status,'usable-with-warning');
 data.commercialBusinesses[0].sales+=1;
 assert.equal(equivalentSegmentVariation(data,sc,12,50,'FORECAST').quality.status,'inconsistent');
 data.commercialBusinesses[0].sales=r.sales;data.sources.commercialBusiness.version='2026-11-12T00:00:00Z';
 assert.equal(equivalentSegmentVariation(data,sc,12,50,'FORECAST').quality.status,'indeterminate');
});
test('zero, negative, absent and nonfinite references remain unusable even for reviewed scopes',()=>{
 for(const sales of [0,-2,NaN,Infinity,null]){
  const {data,scope:sc}=reviewedFixture();data.commercial.find(r=>r.year===2025&&r.month===12&&r.gender==='HOMBRE').sales=sales;
  const v=equivalentSegmentVariation(data,sc,12,50,'FORECAST');assert.equal(v.referenceSales,null);assert.equal(v.variation,null);
 }
 const {data,scope:sc}=reviewedFixture();data.commercial=data.commercial.filter(r=>!(r.year===2025&&r.month===12));
 assert.equal(equivalentSegmentVariation(data,sc,12,50,'FORECAST').quality.status,'indeterminate');
});
test('reviewed scopes calculate December, H2 and annual from source amounts, not a whitelist of prices or expected percentages',()=>{
 const {data,scope:sc}=reviewedFixture(),d=structuredClone(data);
 for(let month=1;month<=12;month++){
  d.commercial=d.commercial.filter(r=>!(r.year===2025&&r.month===month&&r.gender==='HOMBRE'));
  d.commercial.push({...commercial(2025,month,'INVIERNO-2025','HOMBRE','BOTIN',10,month*13),records:month===12?91:1});
 }
 const result=run(d,sc,complete),rows=adapt(originalRows(),{result,data:d,simulation:true});
 const v=rows.find(r=>r.id==='variation');
 assert.equal(result.months[11].variation,(result.months[11].sales/156-1)*100);
 const calc=ms=>(ms.reduce((s,m)=>s+m.sales,0)/ms.reduce((s,m)=>s+m.variationReferenceSales,0)-1)*100;
 assert.equal(v.periodCells[1].value,calc(result.months.slice(0,6)));
 assert.equal(v.periodCells[2].value,calc(result.months.slice(6)));assert.equal(v.periodCells.year.value,calc(result.months));
});
test('general warnings and usable ordinary months keep their previous behavior',()=>{
 for(const [year,month] of [[2025,12],[2026,9],[2022,5]])assert.deepEqual(allocationWarnings(year,month),
 ['Período con incidencias de registros repetidos. No se corrigen ni deduplican importes; excluido de la propuesta automática.']);
 assert.deepEqual(allocationWarnings(2025,11),[]);
 const {data,scope:sc}=reviewedFixture();const reference=data.commercial.find(r=>r.year===2025&&r.month===11&&r.gender==='HOMBRE');
 const r=equivalentSegmentVariation(data,sc,11,50,'REAL');
 assert.equal(r.quality.status,'usable');assert.equal(r.referenceSales,reference.sales);assert.equal(r.quality.evidence,null);
});


function laterAnchorFixture() {
 const d=fixture();
 for(const [key,table]of[['financial','TB_PLAN_FLUJO_INVENTARIO'],['original','TB_INVENTARIO_HISTORICO']])
  d.sources[key]={table:'forus-analitica-test-datalake.silver.ft_cl_planificacion_'+table,version:'2026-11-19T00:00:00Z'};
 d.financial=d.financial.filter(r=>r.year===2026);
 for(const f of d.financial){
  if(f.month<=5)Object.assign(f,{opening:0,closing:0,receipts:0,cost:0,adjustments:0});
  else if(f.month===6)Object.assign(f,{opening:0,closing:100,receipts:20,cost:15,adjustments:95});
  else if(f.month<=9)Object.assign(f,{opening:100+(f.month-7)*5,closing:105+(f.month-7)*5,adjustments:0});
 }
 d.original=d.original.filter(r=>r.year===2026&&r.month>=5);
 for(const r of d.original)r.closing=d.financial.find(f=>f.month===r.month).closing;
 d.commercial=d.commercial.filter(r=>r.year!==2026||r.month>=6);
 d.receipts=d.receipts.filter(r=>r.month>=6);
 return d;
}
test('later anchor rejects net zero, chooses the first positive backed opening and leaves earlier stocks unknown',()=>{
 const d=laterAnchorFixture(),before=JSON.stringify(d),r=run(d,scope,complete);
 assert.equal(r.anchor.month,7);assert.equal(r.anchor.opening,100);assert.equal(r.initial,60);
 const june=r.anchorCandidates.find(a=>a.month===6);assert.equal(june.eligible,false);assert.match(june.reasons.join(' '),/neto cero/);
 assert.ok(june.checks.some(c=>c.includes('original')));assert.equal(r.anchorCandidates.find(a=>a.month===7).eligible,true);
 for(const m of r.months.slice(0,5)){assert.equal(m.opening,null);assert.equal(m.closing,null);assert.equal(m.partial,null);}
 assert.equal(r.months[5].retroactive.status,'recovered');assert.equal(r.months[5].closing,60);
 assert.equal(r.months[5].cost,10);assert.equal(r.months[5].assignedReceipts,12);
 assert.equal(r.months[6].openingState,'anchor-estimated');assert.equal(r.months[6].closing,62);
 for(let i=7;i<12;i++)assert.equal(r.months[i].opening,r.months[i-1].closing);
 assert.ok(r.months.slice(6).every(m=>m.closing!==null&&m.days===null));
 assert.equal(JSON.stringify(d),before);
});
test('anchored July never reapplies prior receipts, costs, adjustments or prior missing components',()=>{
 const d=laterAnchorFixture(),base=run(d,scope,complete);
 d.commercial.find(r=>r.year===2026&&r.month===6&&r.gender==='HOMBRE').cost=null;
 d.receipts.find(r=>r.month===6).total=999999;
 d.financial.find(r=>r.month===6).adjustments=-999999;
 const changed=run(d,scope,complete);
 assert.equal(changed.anchor.month,7);
 assert.deepEqual(changed.months.slice(6).map(m=>[m.opening,m.closing,m.days]),base.months.slice(6).map(m=>[m.opening,m.closing,m.days]));
 assert.ok(changed.months[6].missing.length===0);
});
test('anchor needs exact collection identity, valid original amounts, continuity and source metadata',()=>{
 for(const change of [
  d=>{d.sources.original.version='invalid';},
  d=>{d.sources.financial.table='other';},
  d=>{d.errors.original='unavailable';},
  d=>{d.original.forEach(r=>r.invalidDates=1);},
  d=>{d.original.forEach(r=>r.invalid=1);},
  d=>{d.original.forEach(r=>r.records=0);},
  d=>{d.original.forEach(r=>r.collection='OTHER');},
  d=>{d.financial.filter(r=>r.month>=7).forEach(r=>r.opening+=1);},
 ]){
  const d=laterAnchorFixture();change(d);const r=run(d,scope,complete);
  assert.equal(r.anchor,null);assert.equal(r.initial,null);assert.ok(r.months.every(m=>m.closing===null));
 }
 const d=laterAnchorFixture();d.original=d.original.filter(r=>r.month!==6);
 assert.equal(run(d,scope,complete).anchor.month,8,'first candidate without original is skipped; later valid one is selected');
});
test('explicit legacy continuity policy keeps later missing movements pending',()=>{
 const d=laterAnchorFixture();d.commercial=d.commercial.filter(r=>!(r.year===2026&&r.month===7&&r.gender==='HOMBRE'));
 const r=run(d,scope,{...complete,recoverContinuity:false});assert.equal(r.anchor.month,7);
 assert.ok(r.months.slice(6).every(m=>m.closing===null));assert.match(r.months[7].missing.join(' '),/mes 7/);
});
test('collection control is independent of selected segment when its commercial cost is absent',()=>{
 const d=fixture();
 d.commercial=d.commercial.filter(r=>!(r.year===2026&&r.month===7&&r.gender==='HOMBRE'));
 const scopes=[scope,{...scope,gender:'"MUJER"'},{...scope,type:'"UNOBSERVED"'}];
 const models=scopes.map(s=>run(d,s,complete));
 assert.equal(models[0].months[6].cost,null);assert.notEqual(models[0].months[6].commercialCollectionCost,null);
 assert.notEqual(models[0].months[6].modelledCollectionClosing,null);
 for(const r of models)assert.deepEqual(r.months.map(m=>m.modelledCollectionClosing),models[0].months.map(m=>m.modelledCollectionClosing));
});
test('local future cost delta affects collection control exactly once and restore recovers baseline',()=>{
 const d=laterAnchorFixture(),base=run(d,scope,complete);
 const cost=base.months[9].cost;
 const changed=run(d,scope,{...complete,local:{months:{10:{cost:cost+3}}}});
 assert.equal(changed.months[9].modelledCollectionClosing,base.months[9].modelledCollectionClosing-3);
 assert.equal(changed.months[9].closing,base.months[9].closing-3);
 const invalid=run(d,scope,{...complete,local:{months:{10:{cost:null}}}});
 assert.equal(invalid.months[9].modelledCollectionClosing,null);
 assert.equal(run(d,scope,complete).months[9].closing,base.months[9].closing);
});
test('opening overrides are scoped to the chosen anchor month and cannot seed another month',()=>{
 const d=laterAnchorFixture(),base=run(d,scope,complete);
 assert.equal(run(d,scope,{...complete,local:{opening:999}}).initial,base.initial);
 const edited=run(d,scope,{...complete,local:{opening:70,openingMonth:7}});
 assert.equal(edited.months[6].opening,70);assert.equal(edited.months[6].closing,72);
 assert.equal(edited.months[6].modelledCollectionClosing,base.months[6].modelledCollectionClosing+10);
});
test('uncovered current segments retain null participation and quantified commercial coverage instead of invented stock',()=>{
 const d=laterAnchorFixture();d.commercial.push(commercial(2026,7,'INVIERNO-2026','HOMBRE','NEW TYPE',2));
 const r=run(d,{...scope,type:'"NEW TYPE"'},complete);
 assert.equal(r.anchor.month,7);assert.equal(r.share,null);assert.equal(r.initial,null);
 assert.ok(r.months.every(m=>m.closing===null));assert.match(r.months[6].missing.join(' '),/Sin participación/);
 assert.equal(r.coverage.complete,false);assert.equal(r.coverage.uncoveredSegments[0].cost,2);assert.equal(r.coverage.unattributedOpening,null);
});
test('later anchor adapter preserves H1 unknown, H2 boundaries, December close and original annual-days coverage',()=>{
 const d=laterAnchorFixture(),result=run(d,scope,complete);
 const rows=adapt(originalRows(),{result,data:d,simulation:true,local:{draft:()=>undefined,edit:()=>{},restore:()=>{}}});
 const opening=rows.find(r=>r.id==='opening'),closing=rows.find(r=>r.id==='closing');
 assert.equal(opening.cells[0].value,null);assert.equal(opening.cells[6].kind,'editable');
 assert.equal(opening.periodCells[1].value,null);assert.equal(opening.periodCells[2].value,60);assert.equal(opening.periodCells.year.value,null);assert.equal(opening.periodCells.year.emptyLabel,'Pendiente');
 assert.equal(closing.periodCells[1].value,60);assert.equal(closing.periodCells[2].value,result.months[11].closing);
 assert.equal(closing.periodCells.year.value,result.months[11].closing);
 assert.ok(rows.find(r=>r.id==='financial-days').cells.every(c=>c.value===null));
 assert.match(closing.cells[6].provenance,/movimientos previos/);
 assert.equal(rows.length,11);
});

test('the selector can choose June when May is positive and validated; there is no July exception',()=>{
 const d=laterAnchorFixture();
 d.financial.find(r=>r.month===5).closing=80;
 d.financial.find(r=>r.month===5).adjustments=80;
 d.original.find(r=>r.month===5).closing=80;
 d.financial.find(r=>r.month===6).opening=80;
 d.financial.find(r=>r.month===6).adjustments=15;
 const r=run(d,scope,complete);
 assert.equal(r.anchor.month,6);assert.equal(r.initial,48);
 assert.equal(r.months[5].opening,48);assert.equal(r.months[5].closing,59);
 assert.ok(r.months.slice(0,5).every(m=>m.opening===null&&m.closing===null));
});


const {reconstructionLocalOptions, reconstructionSourceRevision}=await import('./segment-reconstruction-2026.ts');
function trancheFixture(){
 const d=fixture();
 for(const[key,table]of[['financial','TB_PLAN_FLUJO_INVENTARIO'],['original','TB_INVENTARIO_HISTORICO']])
  d.sources[key]={table:'forus-analitica-test-datalake.silver.ft_cl_planificacion_'+table,version:'2026-11-19T00:00:00Z'};
 d.financial.filter(f=>f.year===2026&&f.month>=2&&f.month<=9).forEach(f=>f.adjustments=-5);
 return d;
}
function omitCost(d,months){d.commercial=d.commercial.filter(r=>!(r.year===2026&&r.gender==='HOMBRE'&&months.includes(r.month)));}
test('a backed independent anchor recovers a tranche after absent costs without filling the gap',()=>{
 const d=trancheFixture();omitCost(d,[6,7]);const r=run(d,scope,complete);
 assert.deepEqual(r.tranches.map(t=>t.startMonth),[1,8]);assert.deepEqual(r.tranches[0].missingMonths,[6,7]);
 assert.equal(r.months[5].closing,null);assert.equal(r.months[6].closing,null);
 assert.equal(r.months[7].opening,54);assert.equal(r.months[7].closing,53);
 assert.equal(r.months[7].stockAnchor.interruptionMonth,6);assert.equal(r.months[8].opening,53);
 assert.ok(r.months.slice(5).every(m=>m.days===null));
 assert.equal(r.months[6].reanchorEvaluation.accepted,false);assert.equal(r.months[7].reanchorEvaluation.accepted,true);
});
test('a recovery applies only current movements and never overlays the previous partial balance',()=>{
 const d=trancheFixture();omitCost(d,[6,7]);const first=run(d,scope,complete);
 d.receipts.find(r=>r.month===6).total=999999;
 d.financial.find(r=>r.month===6).adjustments=-12345;
 const changed=run(d,scope,complete),m=changed.months[7];
 assert.notEqual(changed.months[6].partial,first.months[6].partial);
 assert.equal(m.opening,first.months[7].opening);assert.equal(m.closing,first.months[7].closing);
 assert.equal(m.closing,m.opening+m.assignedReceipts-m.cost+m.adjustmentsAttributed);
 assert.equal(m.adjustmentsAttributed,first.months[7].adjustmentsAttributed);
 assert.notEqual(m.stockAnchor.basisChange,0);
});
test('multiple interruptions create ordered disjoint tranches and independent October recovery',()=>{
 const d=trancheFixture();omitCost(d,[6,7,9]);const r=run(d,scope,complete);
 assert.deepEqual(r.tranches.map(t=>[t.startMonth,t.endMonth]),[[1,7],[8,9],[10,12]]);
 assert.equal(r.months[8].closing,null);assert.equal(r.months[9].stockAnchor.interruptionMonth,9);
 assert.equal(r.months[9].opening,54);assert.equal(r.months[9].closing,48);
 assert.equal(r.months[11].closing,36);assert.equal(r.months[11].days,null);
 assert.equal(r.tranches.reduce((s,t)=>s+t.completeMonths.length+t.missingMonths.length,0),12);
});
test('invalid, zero and negative recovery candidates are rejected and a later supported one is selected',()=>{
 for(const amount of [0,-1]){
  const d=trancheFixture();omitCost(d,[6]);
  d.financial.find(r=>r.year===2026&&r.month===6).closing=amount;
  d.original.find(r=>r.year===2026&&r.month===6).closing=amount;
  d.financial.find(r=>r.year===2026&&r.month===7).opening=amount;
  const r=run(d,scope,complete);assert.equal(r.months[6].stockAnchor,null);
  assert.equal(r.months[6].reanchorEvaluation.accepted,false);assert.equal(r.reanchors[0].startMonth,8);
 }
 const d=trancheFixture();omitCost(d,[6]);d.original.filter(r=>r.year===2026&&r.month>=6).forEach(r=>r.invalidDates=1);
 const r=run(d,scope,complete);assert.equal(r.reanchors.length,0);assert.equal(r.months[11].closing,null);
});
test('current missing components prevent monthly reanchoring merely to produce a complete stock',()=>{
 const d=trancheFixture();omitCost(d,[6,7,8,9]);d.toolbox=[];
 const r=run(d,scope,complete);assert.equal(r.reanchors.length,0);
 assert.ok(r.months.slice(5).every(m=>m.closing===null));
 assert.ok(r.months.slice(6,10).every(m=>m.reanchorEvaluation.accepted===false));
});
test('negative stocks and negative real costs do not trigger reanchoring',()=>{
 const d=trancheFixture();d.financial.find(r=>r.year===2026&&r.month===1).adjustments=-300;
 d.commercial.find(r=>r.year===2026&&r.month===2&&r.gender==='HOMBRE').cost=-3;
 const r=run(d,scope,complete);assert.ok(r.months[0].closing<0);assert.equal(r.reanchors.length,0);
 assert.equal(r.months[1].cost,-3);assert.equal(r.months[1].opening,r.months[0].closing);
 assert.equal(r.months[1].states.cost.evidence,'observed');assert.ok(r.months[0].states.closing.warnings.length);
});
test('no historical participation remains unknown even with available later financial anchors',()=>{
 const d=trancheFixture();const r=run(d,{...scope,type:'"NEW"'},complete);
 assert.equal(r.share,null);assert.equal(r.tranches.length,0);assert.equal(r.reanchors.length,0);
 assert.ok(r.months.every(m=>m.closing===null));assert.match(r.months[0].states.opening.reason,/participación/);
});
test('observed zero sales and costs remain independent from missing inventory',()=>{
 const d=trancheFixture();d.commercial.push({...commercial(2026,3,'INVIERNO-2026','HOMBRE','NEW',0,0),records:2});
 const r=run(d,{...scope,type:'"NEW"'},complete),m=r.months[2];
 assert.equal(m.sales,0);assert.equal(m.cost,0);assert.equal(m.closing,null);
 assert.equal(m.states.sales.evidence,'validated-zero');assert.equal(m.states.cost.evidence,'validated-zero');
 assert.equal(m.states.opening.evidence,'missing');assert.equal(m.states.margin.evidence,'not-applicable');
});
test('states retain known flows and separately identify partial stocks, missing costs and zero assumptions',()=>{
 const d=trancheFixture();omitCost(d,[6]);const r=run(d,scope,complete),m=r.months[5];
 assert.equal(m.states.receipts.evidence,'estimated');assert.equal(m.states.cost.evidence,'missing');assert.deepEqual(m.states.opening.missingMonths,[]);
 assert.equal(m.states.closing.evidence,'partial');assert.notEqual(m.partial,null);assert.equal(m.closing,null);
 assert.ok(m.states.closing.reason.includes('Costo'));assert.equal(m.states.sales.reason.includes('cobertura'),true);
 assert.equal(m.states['coverage-days'].evidence,'missing');assert.equal(m.states.gmroi.evidence,'missing');
});
test('an explicit missing local value is never silently repaired by reanchoring',()=>{
 const d=trancheFixture();const r=run(d,scope,{...complete,local:{months:{6:{receipts:null}}}});
 assert.equal(r.months[5].closing,null);assert.equal(r.reanchors.length,0);
 assert.equal(r.months[6].reanchorEvaluation.accepted,false);assert.equal(r.months[11].closing,null);
});
test('opening drafts target their active months, fixing July-to-August while preserving restore',()=>{
 const d=laterAnchorFixture();d.original.find(r=>r.month===6).invalidDates=1;
 const drafts={7:{opening:'77'},8:{opening:'88'}};
 const r=run(d,scope,reconstructionLocalOptions(complete,drafts));
 assert.equal(r.anchor.month,8);assert.equal(r.months[7].opening,88);
 const base=run(d,scope,complete);assert.equal(r.months[7].closing-base.months[7].closing,88-base.months[7].opening);
 const rows=adapt(originalRows(),{data:d,result:r,simulation:true,local:{draft:(m,f)=>drafts[m]?.[f],edit:()=>{},restore:()=>{}}});
 assert.equal(rows.find(x=>x.id==='opening').cells[7].props.value,'88');
 assert.equal(rows.find(x=>x.id==='opening').cells[7].props.exactValue,r.months[7].opening);
 delete drafts[8].opening;
 assert.equal(run(d,scope,reconstructionLocalOptions(complete,drafts)).months[7].opening,base.months[7].opening);
});
test('source revision keys isolate incompatible edits without treating a refetch as a new version',()=>{
 const d=trancheFixture(),other=structuredClone(d);other.fetchedAt='2099-01-01';
 assert.equal(reconstructionSourceRevision(d),reconstructionSourceRevision(other));
 other.sources.original.version='2026-11-20T00:00:00Z';
 assert.notEqual(reconstructionSourceRevision(d),reconstructionSourceRevision(other));
 other.sources.original.version=d.sources.original.version;other.errors.original='failed';
 assert.notEqual(reconstructionSourceRevision(d),reconstructionSourceRevision(other));
});
test('flow methods, references and collection controls are unchanged by enabling recovery',()=>{
 const d=trancheFixture();omitCost(d,[6,7]);const before=run(d,scope,{...complete,recoverContinuity:false}),after=run(d,scope,complete);
 assert.deepEqual(after.reference,before.reference);assert.equal(after.share,before.share);
 for(let i=0;i<12;i++)for(const f of ['sales','cost','assignedReceipts','adjustmentsAttributed','variation','businesses','modelledCollectionClosing'])
  assert.deepEqual(after.months[i][f],before.months[i][f],f+'/'+i);
 const other=run(d,{...scope,gender:'"MUJER"'},complete);
 assert.deepEqual(after.months.map(m=>m.modelledCollectionClosing),other.months.map(m=>m.modelledCollectionClosing));
});
test('totals preserve intermediate gaps while exposing a recovered December close',()=>{
 const d=trancheFixture();omitCost(d,[6,7,9]);const r=run(d,scope,complete),rows=adapt(originalRows(),{data:d,result:r,simulation:true});
 const closing=rows.find(x=>x.id==='closing'),cost=rows.find(x=>x.id==='cost');
 assert.equal(closing.periodCells[1].value,null);assert.equal(closing.periodCells.year.value,36);
 assert.equal(rows.find(x=>x.id==='opening').periodCells[2].value,null);assert.equal(rows.find(x=>x.id==='opening').periodCells[2].emptyLabel,'Parcial');
 assert.equal(cost.periodCells.year.value,null);assert.equal(rows.find(x=>x.id==='financial-days').periodCells.year.value,null);
 assert.match(closing.periodCells.year.provenance,/tramos/);assert.equal(rows.length,11);
});

test('historical negative receipts remain signed and never trigger recovery when the scenario stays complete',()=>{
 const d=trancheFixture();
 d.receipts.find(r=>r.month===3).total=-20;
 d.financial.find(r=>r.year===2026&&r.month===3).receipts=-20;
 const r=run(d,scope,complete),m=r.months[2];
 assert.equal(m.assignedReceipts,-12);assert.equal(r.reanchors.length,0);
 assert.equal(m.closing,m.opening+m.assignedReceipts-m.cost+m.adjustmentsAttributed);
 assert.equal(m.states.receipts.evidence,'estimated');assert.notEqual(m.closing,null);
});


// H15.17: presentation states never change financial inputs or results.
const {createSegmentPlanningExplanation:explain}=await import('./segment-planning-presentation.ts');
const presented=(d,r=run(d,scope,complete),extra={})=>adapt(originalRows(),{result:r,data:d,simulation:true,scope,options:complete,...extra});
test('presentation distinguishes absent commercial rows, invalid values and source errors',()=>{
 const d=fixture();d.commercial=d.commercial.filter(r=>!(r.year===2026&&r.month===1&&r.gender==='HOMBRE'));
 let r=run(d,scope,complete),rows=presented(d,r);
 for(const id of ['sales','cost','margin']){const c=rows.find(x=>x.id===id).cells[0];assert.equal(c.value,null);assert.equal(c.emptyLabel,'—');assert.match(c.provenance,/No equivale a venta cero/);}
 assert.equal(rows.find(x=>x.id==='closing').cells[0].emptyLabel,'Parcial');
 d.errors.commercial='Read failed';rows=presented(d,run(d,scope,complete));
 assert.equal(rows.find(x=>x.id==='cost').cells[0].emptyLabel,'Pendiente');assert.match(rows.find(x=>x.id==='cost').cells[0].provenance,/Fuente no disponible/);
 const invalid=fixture();invalid.commercial.find(r=>r.year===2026&&r.month===1&&r.gender==='HOMBRE').invalidCost=1;
 const cell=presented(invalid).find(x=>x.id==='cost').cells[0];assert.notEqual(cell.emptyLabel,'—');assert.match(cell.provenance,/inválido|incompleto/);
});
test('observed zeros and financial assumed zeros stay numeric and have different provenance',()=>{
 const d=fixture(),actual=d.commercial.find(r=>r.year===2026&&r.month===1&&r.gender==='HOMBRE');actual.sales=0;actual.cost=0;
 let rows=presented(d);for(const id of ['sales','cost']){const c=rows.find(x=>x.id===id).cells[0];assert.equal(c.value,0);assert.notEqual(c.emptyLabel,'—');assert.match(c.provenance,/Importe cero registrado/);}
 assert.match(rows.find(x=>x.id==='margin').cells[0].provenance,/venta neta cero/);
 d.receipts=d.receipts.filter(r=>r.month!==1);d.financial.find(r=>r.year===2026&&r.month===1).receipts=0;
 rows=presented(d);assert.equal(rows.find(x=>x.id==='receipts').cells[0].value,0);assert.match(rows.find(x=>x.id==='receipts').cells[0].provenance,/Cero utilizado como supuesto/);
});
test('small observed amounts never become absence when they round to zero',()=>{
 const d=fixture();d.commercial.find(r=>r.year===2026&&r.month===1&&r.gender==='HOMBRE').sales=.000001;
 const c=presented(d).find(x=>x.id==='sales').cells[0];assert.equal(c.value,.000001);assert.notEqual(c.emptyLabel,'—');assert.doesNotMatch(c.provenance,/Importe cero registrado/);
});
test('missing historical participation is independent of available collection opening and real sales',()=>{
 const d=fixture(),sc={...scope,type:JSON.stringify('NEW SEGMENT')};d.commercial.push(commercial(2026,1,'INVIERNO-2026','HOMBRE','NEW SEGMENT',3));
 const r=run(d,sc,complete),rows=presented(d,r,{scope:sc}),opening=rows.find(x=>x.id==='opening').cells[0];
 assert.equal(r.openingTotal,100);assert.equal(r.share,null);assert.equal(opening.value,null);assert.match(opening.provenance,/No existe una participación histórica válida/);assert.doesNotMatch(opening.provenance,/Apertura ESTIMADA;/);
 assert.equal(rows.find(x=>x.id==='cost').cells[0].value,3);assert.equal(rows.find(x=>x.id==='closing').cells[0].value,null);
});
test('no financial opening and pre-anchor months do not claim absent historical participation',()=>{
 const d=fixture();d.original=d.original.filter(r=>r.year!==2025);
 const r=run(d,scope,complete),rows=presented(d,r);assert.ok(r.share!==null);
 const c=rows.find(x=>x.id==='opening').cells[0];assert.equal(c.value,null);assert.doesNotMatch(c.provenance,/Apertura ESTIMADA;/);assert.match(c.provenance,/apertura.*respaldada|simulación comienza/);
});
test('forecast distinguishes missing aggregate, collection, segment and rejected composition',()=>{
 const d=fixture();d.commercial=d.commercial.filter(r=>!(r.year===2025&&r.month===10&&r.gender==='HOMBRE'));
 let rows=presented(d);let c=rows.find(x=>x.id==='sales').cells[9];assert.equal(c.value,null);assert.equal(c.emptyLabel,'Pendiente');assert.match(c.provenance,/Existe información agregada.*Género\/Tipo/);assert.doesNotMatch(c.provenance,/Sin registros comerciales para esta selección/);
 const noCollection=fixture();noCollection.commercial.filter(r=>r.year===2025&&r.month===10).forEach(r=>r.collection='VERANO-2025');
 assert.match(presented(noCollection).find(x=>x.id==='sales').cells[9].provenance,/falta la Colección/);
 const noAggregate=fixture();noAggregate.toolbox=noAggregate.toolbox.filter(r=>r.month!==10);
 assert.match(presented(noAggregate).find(x=>x.id==='sales').cells[9].provenance,/Falta el agregado comercial de origen/);
 const rejected=fixture();rejected.commercial.filter(r=>r.year<2026&&r.month===10).forEach(r=>r.cost=-1);
 assert.match(presented(rejected).find(x=>x.id==='sales').cells[9].provenance,/rechazada por calidad o elegibilidad/);
});
test('alternative references are computed for the exact context, remain candidates and never mutate the scenario',()=>{
 const d=fixture(),sc={...scope,type:JSON.stringify('NEW SEGMENT')};
 d.commercial.push(commercial(2026,1,'INVIERNO-2026','HOMBRE','NEW SEGMENT',3),commercial(2024,3,'INVIERNO-2024','HOMBRE','NEW SEGMENT',10));
 const r=run(d,sc,complete),before=JSON.stringify([d,r]),p=explain(d,r,true,sc,complete);
 assert.equal(p.alternatives.length,1);assert.match(p.alternatives[0].reference,/2024/);assert.match(p.alternatives[0].reason,/Candidata no aplicada/);assert.ok(p.alternatives[0].share>0);
 assert.equal(r.share,null);assert.equal(r.initial,null);assert.equal(JSON.stringify([d,r]),before);
 assert.equal(explain(d,r,true,{...sc,type:JSON.stringify('ANOTHER SEGMENT')},complete).alternatives.length,0);
});
test('complete and partial closings, indicators and identified mode have distinct explanations',()=>{
 const d=fixture();d.commercial=d.commercial.filter(r=>!(r.year===2026&&r.month===2&&r.gender==='HOMBRE'));
 const r=run(d,scope,complete),before=JSON.stringify(r),rows=presented(d,r);
 assert.equal(rows.find(x=>x.id==='closing').cells[1].value,null);assert.equal(rows.find(x=>x.id==='closing').cells[1].emptyLabel,'Parcial');
 assert.match(rows.find(x=>x.id==='closing').cells[1].provenance,/Subtotal parcial/);
 for(const id of ['coverage-days','gmroi'])assert.match(rows.find(x=>x.id===id).cells[0].provenance,/Indicador pendiente de definición metodológica/);
 assert.match(rows.find(x=>x.id==='financial-days').cells[1].provenance,/costo acumulado de enero/);
 const identified=presented(d,r,{simulation:false});assert.equal(identified.find(x=>x.id==='sales').cells[9].value,null);
 assert.match(identified.find(x=>x.id==='sales').cells[9].provenance,/Modo Datos identificados/);
 assert.equal(JSON.stringify(r),before);
});

test('forecast provenance explains the selected older year without overriding quality policy',()=>{
 const d=fixture(),r=run(d,scope,complete),c=presented(d,r).find(x=>x.id==='sales').cells[11];
 assert.match(c.provenance,/Referencia de 2024 utilizada por la política vigente de calidad/);
 assert.match(c.provenance,/12\/2025/);assert.equal(r.months[11].sales,c.value);
});

test('undefined indicators stay methodological and margin totals list missing inputs rather than zero-sale margins',()=>{
 const d=fixture(),zero=d.commercial.find(r=>r.year===2026&&r.month===1&&r.gender==='HOMBRE');zero.sales=0;zero.cost=0;
 d.commercial=d.commercial.filter(r=>!(r.year===2026&&r.month===2&&r.gender==='HOMBRE'));
 const r=run(d,scope,complete),rows=presented(d,r),identified=presented(d,r,{simulation:false});
 for(const id of ['coverage-days','gmroi'])assert.match(identified.find(x=>x.id===id).cells[0].provenance,/Indicador pendiente de definición metodológica/);
 assert.match(rows.find(x=>x.id==='margin').periodCells[1].provenance,/atribución suficiente: 2\./);
});

test('a wider historical window can be disclosed as a candidate without assigning its participation',()=>{
 const d=fixture(),sc={...scope,type:JSON.stringify('SEASONAL SEGMENT')};
 d.commercial.push(commercial(2026,6,'INVIERNO-2026','HOMBRE','SEASONAL SEGMENT',3),commercial(2025,10,'INVIERNO-2025','HOMBRE','SEASONAL SEGMENT',5));
 const r=run(d,sc,complete),before=JSON.stringify(r),p=explain(d,r,true,sc,complete);
 assert.equal(r.share,null);assert.ok(p.alternatives.some(a=>a.reference.includes('7–11/2025')));
 assert.equal(JSON.stringify(r),before);assert.equal(r.initial,null);
});

// H15.18: all source contracts are explicit; identical arithmetic alone is insufficient.
function retroFixture() {
 const d=laterAnchorFixture();
 d.sources.receipts={table:'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_REPORTE_ACUMULATIVO',version:'2026-11-17T00:00:00Z'};
 return d;
}
test('retroactive June uses the first backed July opening, exact inverse equation and no prior movement replay',()=>{
 const d=retroFixture(),source=JSON.stringify(d),r=run(d,scope,complete),june=r.months[5],july=r.months[6];
 assert.equal(r.anchor.month,7);assert.equal(july.opening,60);
 assert.equal(june.closing,july.opening);
 assert.equal(june.opening,june.closing-june.assignedReceipts-june.adjustmentsAttributed+june.cost);
 assert.equal(june.opening,1);assert.equal(june.openingState,'retro-estimated');assert.equal(june.stockAnchor,null);
 assert.equal(june.retroactive.status,'recovered');assert.equal(june.states.opening.anchorMonth,7);
 assert.match(june.states.opening.method,/retroactiva/);assert.equal(june.states.closing.reconciliation,'unreconciled');
 assert.equal(june.days,null);assert.deepEqual(june.states['financial-days'].missingMonths,[1,2,3,4,5]);
 assert.ok(r.months.slice(0,5).every(m=>m.opening===null&&m.closing===null));
 assert.equal(r.months[4].retroactive.status,'referential');assert.equal(r.months[4].retroactive.closingReference,1);
 assert.match(r.months[4].retroactive.reason,/Costo comercial/);
 const blocked=structuredClone(d);blocked.sources.receipts.version='invalid';const old=run(blocked,scope,complete);
 assert.deepEqual(r.months.slice(6,9),old.months.slice(6,9),'historical forward months including anchors and financial controls remain identical');
 assert.deepEqual(r.tranches.map(t=>t.startMonth),old.tranches.map(t=>t.startMonth));assert.equal(JSON.stringify(d),source);
});
test('retroactive inverse preserves signed receipts, adjustments and observed costs, including negative openings',()=>{
 for(const [receipt,adjustment,cost]of[[-20,135,-3],[200,-85,10],[20,95,-30]]){
  const d=retroFixture(),f=d.financial.find(f=>f.month===6);Object.assign(f,{receipts:receipt,adjustments:adjustment});
  d.receipts.find(r=>r.month===6).total=receipt;
  d.commercial.find(r=>r.year===2026&&r.month===6&&r.gender==='HOMBRE').cost=cost;
  const r=run(d,scope,{...complete,signedFlows:true}),m=r.months[5];
  assert.equal(m.retroactive.status,'recovered');assert.equal(m.cost,cost);
  assert.equal(m.opening,m.closing-m.assignedReceipts-m.adjustmentsAttributed+cost);
  if(m.opening<0)assert.match(m.diagnostics.join(' '),/Apertura retroestimada negativa/);
 }
});
test('retroactive pass stops at the first missing component without replacing it with zero or skipping months',()=>{
 for(const [change,reason]of[
  [d=>{d.receipts=d.receipts.filter(r=>r.month!==6);},/Ingreso/],
  [d=>{d.financial.find(r=>r.month===6).adjustments=null;},/Componentes financieros/],
  [d=>{d.commercial=d.commercial.filter(r=>!(r.year===2026&&r.month===6&&r.gender==='HOMBRE'));},/Costo comercial/],
 ]){
  const d=retroFixture();change(d);const r=run(d,scope,complete);
  assert.equal(r.months[5].opening,null);assert.equal(r.months[5].closing,null);assert.match(r.months[5].retroactive.reason,reason);
  assert.ok(r.months.slice(0,5).every(m=>!m.retroactive));
 }
});
test('zero observed cost can extend a retrospective tranche; absent cost cannot',()=>{
 const d=retroFixture();d.commercial.push(commercial(2026,5,'INVIERNO-2026','HOMBRE','BOTIN',0,0));
 const r=run(d,scope,complete);
 assert.equal(r.months[4].cost,0);assert.equal(r.months[4].closing,r.months[5].opening);
 assert.equal(r.months[4].opening,r.months[4].closing);assert.equal(r.months[4].retroactive.status,'recovered');
 assert.equal(r.months[3].closing,null);assert.equal(r.months[3].retroactive.status,'blocked','no original April balance');
});
test('inverse linkage rejects incompatible collection evidence, versions, financial equations and invalid original records',()=>{
 for(const change of[
  d=>{d.sources.receipts.version='bad';},
  d=>{d.sources.commercialBusiness={...d.sources.commercial,version:'2026-11-20T00:00:00Z'};},
  d=>{d.errors.financial='unavailable';},
  d=>{d.financial.find(r=>r.month===6).adjustments+=5;},
  d=>{d.receipts.find(r=>r.month===6).total+=1;},
  d=>{d.original.filter(r=>r.month>=6).forEach(r=>r.collection='OTHER');},
  d=>{d.commercial.filter(r=>r.year===2026&&r.month===6).forEach(r=>r.collection='OTHER');},
 ]){
  const d=retroFixture();change(d);const r=run(d,scope,complete);
  assert.equal(r.months[5].opening,null);assert.equal(r.months[5].closing,null);
 }
 const d=retroFixture(),first=run(d,scope,complete);d.sources.receipts.version='2026-11-20T00:00:00Z';
 const next=run(d,scope,complete);assert.notEqual(next.months[5].retroactive.sourceRevision,first.months[5].retroactive.sourceRevision);
 assert.equal(next.months[5].closing,first.months[5].closing,'a refreshed coherent bundle is re-evaluated, never approved from a stale cache');
});
test('local primary opening edit cannot masquerade as an independent prior endpoint; restore recovers June',()=>{
 const d=retroFixture(),base=run(d,scope,complete);
 for(const opening of[77,null]){
  const r=run(d,scope,{...complete,local:{openings:{7:opening}}});
  assert.equal(r.months[5].closing,null);assert.match(r.months[5].retroactive.reason,/editada|inválida/);
  assert.equal(r.months[6].opening,opening);
 }
 const restored=run(d,scope,complete);assert.deepEqual(restored,base);
});
test('no inverse allocation without historical share or in the operational-only model',()=>{
 const d=retroFixture();
 const missing=run(d,{...scope,type:'"UNKNOWN"'},complete);assert.ok(missing.months.every(m=>m.opening===null&&!m.retroactive));
 const legacy=run(d,scope,defaults);assert.ok(legacy.months.every(m=>!m.retroactive));
});
test('existing January closures and intermediate recovery tranches are never overwritten by inverse logic',()=>{
 const d=fixture(),old=run(d,scope,complete);d.sources.receipts=retroFixture().sources.receipts;
 for(const k of['financial','original'])d.sources[k]=retroFixture().sources[k];
 const january=run(d,scope,complete);
 const amounts=r=>r.months.map(m=>[m.opening,m.assignedReceipts,m.adjustmentsAttributed,m.cost,m.closing,m.days,m.sales,m.margin,m.variation]);
 assert.deepEqual(amounts(january),amounts(old),'valid January financial path is bit-for-bit unchanged');
 assert.ok(january.months.every(m=>!m.retroactive));assert.deepEqual(january.tranches,old.tranches);
 const broken=retroFixture();broken.commercial=broken.commercial.filter(r=>!(r.year===2026&&r.month===8&&r.gender==='HOMBRE'));
 const r=run(broken,scope,complete);assert.equal(r.months[7].closing,null);
 assert.ok(r.reanchors.some(t=>t.startMonth===9));assert.equal(r.months[7].retroactive,undefined);
});
test('retroactive adapter preserves partial annual coverage, H1 endpoint, read-only derived opening and precise provenance',()=>{
 const d=retroFixture(),result=run(d,scope,complete);
 const rows=adapt(originalRows(),{result,data:d,scope,options:complete,simulation:true,local:{draft:()=>undefined,edit:()=>{},restore:()=>{}}});
 const opening=rows.find(r=>r.id==='opening'),closing=rows.find(r=>r.id==='closing');
 assert.notEqual(opening.cells[5].kind,'editable');assert.equal(opening.periodCells.year.value,null);
 assert.equal(closing.periodCells[1].value,result.months[5].closing);assert.match(closing.periodCells[1].provenance,/No implica reconstrucción completa del período/);
 assert.match(opening.cells[5].provenance,/Estimación retroactiva/);assert.match(closing.cells[5].provenance,/No corresponde a stock físico/);
 assert.equal(rows.find(r=>r.id==='sales').periodCells[1].value,null);
 assert.equal(rows.find(r=>r.id==='sales').periodCells[1].emptyLabel,'Parcial');
 assert.match(rows.find(r=>r.id==='financial-days').cells[5].provenance,/faltan costos acumulados desde enero/);
 assert.equal(rows.length,11);
});

test('a complete observed YTD permits the unchanged financial-days formula after backward recovery',()=>{
 const d=retroFixture();
 for(let month=1;month<=5;month++){
  d.commercial.push(commercial(2026,month,'INVIERNO-2026','HOMBRE','BOTIN',0,0));
  if(month<5)d.original.push({year:2026,month,collection:'INVIERNO2026',closing:0,records:1,invalid:0,invalidDates:0,dates:['01-0'+month+'-2026']});
 }
 const r=run(d,scope,complete);
 assert.ok(r.months.slice(0,6).every(m=>m.retroactive?.status==='recovered'));
 assert.equal(r.months[5].days,r.months[5].closing/(10/(30*6)));
 assert.equal(r.months[0].days,null,'zero denominator is never coerced');
 assert.ok(r.months.slice(0,5).every(m=>m.cost===0&&m.sales===0));
});
test('inverse scenario edits to a known receipt are local, traced and never replayed after the anchor',()=>{
 const d=retroFixture(),base=run(d,scope,complete);
 const edited=run(d,scope,{...complete,local:{months:{6:{receipts:15}}}});
 assert.equal(edited.months[5].closing,base.months[5].closing);
 assert.equal(edited.months[5].opening,base.months[5].opening-3);
 assert.equal(edited.months[5].manual.receipts,15);
 assert.deepEqual(edited.months.slice(6).map(m=>[m.opening,m.closing]),base.months.slice(6).map(m=>[m.opening,m.closing]));
 assert.deepEqual(run(d,scope,complete),base);
});

const {automaticSegmentReceipt: automaticReceipt,hasCompatibleSegmentPlan:compatiblePlan,parseSegmentLocalAdjustment}=await import('./segment-reconstruction-2026.ts');
test('automatic initial scenario works without any saved plan and conserves the collection receipt exactly once',()=>{
 const d=fixture();d.plan=[];const before=JSON.stringify(d),r=run(d,scope,complete),other=run(d,{...scope,gender:'"MUJER"'},complete);
 for(const i of [9,10,11]){
  assert.equal(r.months[i].receiptTotal,40);assert.equal(r.months[i].assignedReceipts,24);
  assert.equal(other.months[i].assignedReceipts,16);assert.equal(r.months[i].adjustmentsAttributed,0);
  assert.equal(r.months[i].closing,r.months[i].opening+24-r.months[i].cost);
  assert.equal(r.months[i].assignedReceipts+other.months[i].assignedReceipts,40);
  assert.match(r.months[i].adjustmentOrigin,/supuesto explícito.*No es ajuste observado/);
  assert.ok(!r.months[i].states.receipts.sources.includes('plan'));
 }
 assert.ok(r.months.every(m=>m.closing!==null));assert.ok(r.months[11].days!==null);assert.equal(JSON.stringify(d),before);
});
test('saved plan amounts and saved-plan read errors cannot silently replace the automatic base',()=>{
 const d=fixture(),expected=run(d,scope,complete);d.plan.forEach(p=>{p.receipts=98765;p.adjustments=-98765;});
 d.errors.plan='Optional saved plan unavailable';
 const actual=run(d,scope,complete);assert.deepEqual(actual.months,expected.months);
 const rows=presented(d,actual);assert.doesNotMatch(rows.find(r=>r.id==='receipts').cells[9].provenance??'',/Fuente no disponible/);
});
test('saved scenario is used only when explicitly selected and all twelve months are compatible',()=>{
 const d=fixture();assert.equal(compatiblePlan(d),true);d.plan.forEach(p=>{p.receipts=75;p.adjustments=10;});
 const r=run(d,scope,{...complete,futurePlanMode:'saved'});assert.equal(r.months[9].assignedReceipts,45);
 assert.equal(r.months[9].adjustmentsAttributed,6);assert.match(r.months[9].receiptsOrigin,/saved-plan/);
 assert.equal(run(d,scope,complete).months[9].assignedReceipts,24);
 for(const change of [d=>d.plan.pop(),d=>d.plan[0].month=2,d=>d.plan[0].id='other',d=>d.plan[0].version='invalid',d=>d.errors.plan='unavailable']){
  const x=fixture();change(x);assert.equal(compatiblePlan(x),false);
  assert.equal(run(x,scope,{...complete,futurePlanMode:'saved'}).months[9].assignedReceipts,null);
 }
});
test('same-month receipt references preserve year and cohort age; special collections have no implicit mapping',()=>{
 const d=fixture();d.receipts.push({year:2025,month:10,collection:'INVIERNO 2024',total:99,records:1,candidate:{},pending:0,eligibleRecords:1,conversionRows:0});
 assert.equal(automaticReceipt(d,{...scope,collection:'"INVIERNO-2025"'},10).value,99);
 assert.equal(automaticReceipt(d,scope,10).value,40);
 for(const collection of ['COLEGIO-2026','FUTURAS','ANTIGUAS'])assert.equal(automaticReceipt(d,{...scope,collection:JSON.stringify(collection)},10).value,null);
 assert.equal(automaticReceipt(d,{...scope,brand:'OTHER'},10).value,null);
});
test('latest eligible receipt reference falls back only to a compatible earlier same-month receipt',()=>{
 const d=fixture();d.receipts.find(r=>r.year===2025&&r.month===10).total=NaN;
 const selected=automaticReceipt(d,scope,10);assert.equal(selected.value,40);assert.match(selected.origin,/2024/);
 d.receipts=d.receipts.filter(r=>r.year!==2024);assert.equal(automaticReceipt(d,scope,10).value,null);
 assert.equal(automaticReceipt(d,scope,12).value,null,'warned 2025 December is not silently approved');
});
test('receipt absence, recorded zero, invalid amount and unavailable source remain different states',()=>{
 for(const [value,expected]of[[0,0],[-1,null],[null,null],[Infinity,null],[NaN,null]]){
  const d=fixture();d.receipts=d.receipts.filter(r=>r.year!==2024);
  d.receipts.find(r=>r.year===2025&&r.month===10).total=value;
  assert.equal(automaticReceipt(d,scope,10).value,expected);
 }
 for(const change of [d=>d.receipts=[],d=>d.errors.receipts='Read error',d=>delete d.sources.receipts,d=>d.sources.receipts.version='invalid',d=>d.sources.receipts.table='other']){
  const d=fixture();change(d);assert.equal(automaticReceipt(d,scope,10).value,null);
 }
});
test('current receipts take priority over historical projection without being multiplied twice',()=>{
 const d=fixture();d.receipts.push({year:2026,month:10,collection:'INVIERNO 2026',total:30,records:1,candidate:{},pending:0,eligibleRecords:1,conversionRows:0});
 const r=run(d,scope,complete);assert.equal(r.months[9].receiptTotal,30);assert.equal(r.months[9].assignedReceipts,18);
 assert.match(r.months[9].receiptsOrigin,/INGRESO HISTÓRICO/);
});
test('historical receipt reader retains year in grouping and does not contaminate current-year reconstruction',()=>{
 const raw=[2024,2025,2026].map(year=>({year,month:1,collection:'INVIERNO 2026',pesos:year*1e6,other:0,tc:0}));
 const rows=buildSegmentReceipts(raw);assert.equal(rows.length,3);
 assert.deepEqual(rows.map(r=>r.year),[2024,2025,2026]);assert.equal(rows.find(r=>r.year===2026).total,2026);
 const d=fixture(),before=run(d,scope,complete);
 d.receipts.push({...d.receipts.find(r=>r.month===1),year:2025,total:999999});
 assert.equal(run(d,scope,complete).months[0].closing,before.months[0].closing);
 const q=SEGMENT_READS.find(r=>r.key==='receipts');assert.match(q.query,/Anio year/);assert.match(q.query,/BETWEEN @firstYear AND @year/);assert.equal(q.limit,100_000_000);
});
test('manual segment receipts can fill a pending future value and explicit zero restores independently',()=>{
 const d=fixture();d.receipts=d.receipts.filter(r=>(r.year??2026)===2026);
 const base=run(d,scope,complete);assert.equal(base.months[9].assignedReceipts,null);assert.equal(base.months[9].editable.receipts,true);
 const opts=reconstructionLocalOptions(complete,{10:{receipts:'12',adjustments:'-3'},11:{receipts:'0'},12:{receipts:'0'}});
 const edited=run(d,scope,opts);assert.equal(edited.months[9].assignedReceipts,12);assert.equal(edited.months[9].adjustmentsAttributed,-3);
 assert.equal(edited.months[9].closing,edited.months[9].opening+12-3-edited.months[9].cost);
 assert.equal(edited.months[10].assignedReceipts,0);assert.equal(run(d,scope,complete).months[9].closing,null);
 const other=run(d,{...scope,gender:'"MUJER"'},complete);assert.equal(other.months[9].assignedReceipts,null);
});
test('future adjustment may remain pending; manual signed adjustment and restore never reweight it',()=>{
 const d=fixture(),base=run(d,scope,complete);
 const pending=run(d,scope,{...complete,futureAdjustmentMethod:'pending'});assert.equal(pending.months[9].adjustmentsAttributed,null);
 const changed=run(d,scope,{...complete,local:{months:{10:{adjustments:-7}}}});
 assert.equal(changed.months[9].adjustmentsAttributed,-7);assert.equal(changed.months[9].adjustmentAssignedTotal,-7);assert.equal(changed.months[9].adjustmentDifference,7);
 assert.equal(changed.months[9].adjustmentAssignedTotal+changed.months[9].adjustmentPending+changed.months[9].adjustmentDifference,changed.months[9].adjustmentTotal);
 assert.equal(changed.months[9].closing,base.months[9].closing-7);
 assert.equal(changed.months[10].closing,base.months[10].closing-7);
 assert.equal(changed.months[9].modelledCollectionClosing,base.months[9].modelledCollectionClosing-7);
 assert.equal(run(d,scope,complete).months[11].closing,base.months[11].closing);
 assert.equal(parseSegmentLocalAdjustment('-7'),-7);assert.equal(parseSegmentLocalAdjustment(''),null);
 assert.equal(parseSegmentLocalAdjustment('Infinity'),null);
});
test('automatic future defaults never recover a missing opening share or fabricate YTD coverage',()=>{
 const d=laterAnchorFixture();d.plan=[];const r=run(d,scope,complete);
 assert.equal(r.anchor.month,7);assert.equal(r.months[11].days,null);
 const absent=run(d,{...scope,type:'"NEW"'},complete);assert.equal(absent.share,null);assert.ok(absent.months.every(m=>m.closing===null));
 for(let i=0;i<5;i++)assert.equal(r.months[i].cost,null);
});


test('missing or incompatible optional plan metadata does not prevent the initial read',async()=>{
 for(const incompatible of [false,true]){
  const queries=[];
  const client={dataset(){return{table(name){const spec=SEGMENT_READS.find(s=>name==='ft_cl_planificacion_'+s.table);return{async getMetadata(){
   if(spec.key==='plan'){if(!incompatible)throw Error('Not found');return[{lastModifiedTime:'1794420598575',schema:{fields:[]}}];}
   return[{lastModifiedTime:'1794420598575',schema:{fields:spec.required.map(name=>({name,type:'STRING'}))}}];
  }}}}},async createQueryJob(o){queries.push(o);return[o.dryRun?{metadata:{statistics:{totalBytesProcessed:'100'}}}:{id:'mock',async getQueryResults(){return[[]]},async getMetadata(){return[{statistics:{totalBytesProcessed:'100',query:{totalBytesBilled:'100'}}}]}}]}};
  const result=await createSegmentReconstructionReader(client,'us-east4',()=>1000)(scope,false,true);
  assert.equal(result.kind,'reconstruction-2026');assert.deepEqual(result.plan,[]);assert.match(result.errors.plan,/opcional/);
  assert.equal(queries.length,12);assert.ok(queries.every(q=>!q.query.includes('TB_FLUJO_INVENTARIO_ANUAL')));
 }
});
test('a saved-plan source change during loading invalidates only the optional saved scenario',async()=>{
 let planCalls=0;
 const client={dataset(){return{table(name){const spec=SEGMENT_READS.find(s=>name==='ft_cl_planificacion_'+s.table);return{async getMetadata(){
  const version=spec.key==='plan'?String(1794420598575+(planCalls++)): '1794420598575';
  return[{lastModifiedTime:version,schema:{fields:spec.required.map(name=>({name,type:'STRING'}))}}];
 }}}}},async createQueryJob(o){return[o.dryRun?{metadata:{statistics:{totalBytesProcessed:'100'}}}:{id:'mock',async getQueryResults(){return[[]]},async getMetadata(){return[{statistics:{totalBytesProcessed:'100',query:{totalBytesBilled:'100'}}}]}}]}};
 const result=await createSegmentReconstructionReader(client,'us-east4',()=>1000)(scope,false,true);
 assert.deepEqual(result.plan,[]);assert.match(result.errors.plan,/cambió/);
});
test('a genuinely backed published future adjustment takes priority over the zero simulation assumption',()=>{
 const d=fixture(),f=d.financial.find(r=>r.year===2026&&r.month===10);
 Object.assign(f,{opening:90,closing:89,receipts:20,cost:30,adjustments:9});
 d.original.push({year:2026,month:10,collection:'INVIERNO 2026',closing:89,records:1,invalid:0,invalidDates:0,dates:['01-10-2026']});
 const m=run(d,scope,complete).months[9];assert.equal(m.adjustmentTotal,9);assert.equal(m.adjustmentsAttributed,5.3999999999999995);
 assert.match(m.adjustmentOrigin,/Ajuste publicado/);assert.doesNotMatch(m.adjustmentOrigin,/Cero utilizado/);
});


function seasonalFixture(family='INVIERNO') {
 const d=fixture();d.plan=[];
 d.sources.financial={table:'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_PLAN_FLUJO_INVENTARIO',version:'2026-11-18T00:00:00Z'};
 const receipt=(year,month,collection,total)=>({year,month,collection,total,records:1,candidate:{},pending:0,eligibleRecords:1,conversionRows:0});
 d.receipts=d.receipts.filter(r=>r.year===undefined);
 d.receipts.push(...[2024,2025].flatMap(year=>[
  receipt(year,3,family+' '+year,40),receipt(year,5,family+' '+year,20),
  ...[10,11,12].map(month=>receipt(year,month,'CONTROL '+year,1))
 ]));
 if(family!=='INVIERNO')for(const list of [d.receipts,d.financial,d.original,d.commercial])for(const r of list)
  if(r.collection?.startsWith('INVIERNO'))r.collection=r.collection.replace('INVIERNO',family);
 return d;
}
test('seasonal zero is the explicit default after two closed comparable receipt cycles, not an observed zero',()=>{
 const d=seasonalFixture(),copy=JSON.stringify(d),r=run(d,scope,complete);
 assert.equal(complete.seasonalReceiptZero,true);
 for(const m of r.months.slice(9)){
  assert.equal(m.receiptTotal,0);assert.equal(m.assignedReceipts,0);assert.equal(m.adjustmentsAttributed,0);
  assert.equal(m.receiptDecision.kind,'seasonal-zero');assert.equal(m.receiptDecision.seasonal.seasons.length,2);
  assert.equal(m.receiptDecision.seasonal.coverage,'historical-period-activity-not-certified-complete');
  assert.equal(m.states.receipts.evidence,'estimated');
  assert.equal(m.closing,m.opening-m.cost);assert.ok(m.days!==null);
  assert.match(m.receiptsOrigin,/no de cobertura completa ni de cero real certificado/);
 }
 assert.equal(r.months[9].receiptDecision.seasonal.provisionalReconstruction,true);
 assert.equal(r.months[11].receiptDecision.seasonal.provisionalReconstruction,false);
 assert.equal(JSON.stringify(d),copy);
});
test('the identical seasonal policy works for another family without segment or collection exceptions',()=>{
 const d=seasonalFixture('VERANO'),sc={...scope,collection:'"VERANO-2026"'},r=run(d,sc,complete);
 assert.ok(r.months.slice(9).every(m=>m.receiptDecision.kind==='seasonal-zero'&&m.assignedReceipts===0));
});
test('positive and recorded-zero historical estimates outrank seasonal assumptions exactly',()=>{
 for(const value of [0,37]){
  const d=seasonalFixture();d.receipts.push({year:2025,month:10,collection:'INVIERNO 2025',total:value,records:1,candidate:{},pending:0,eligibleRecords:1,conversionRows:0});
  const m=run(d,scope,complete).months[9];assert.equal(m.receiptDecision.kind,'historical');assert.equal(m.assignedReceipts,value*.6);
  if(value===0)assert.match(presented(d,run(d,scope,complete)).find(r=>r.id==='receipts').cells[9].provenance,/cero registrado en la referencia histórica/);
 }
});
test('observed receipts including explicit zero outrank estimates and seasonal assumptions',()=>{
 for(const amount of [0,30]){
  const d=seasonalFixture();d.receipts.push({year:2026,month:10,collection:'INVIERNO 2026',total:amount,records:1,coverage:'complete',candidate:{},pending:0,eligibleRecords:1,conversionRows:0});
  const m=run(d,scope,complete).months[9];assert.equal(m.receiptDecision.kind,'observed');assert.equal(m.assignedReceipts,amount*.6);assert.ok(m.closing!==null);
  d.plan=fixture().plan;d.plan.forEach(p=>p.receipts=99999);
  const saved=run(d,scope,{...complete,futurePlanMode:'saved'}).months[9];assert.equal(saved.receiptDecision.kind,'observed');assert.equal(saved.assignedReceipts,amount*.6);
  const row=presented(d,run(d,scope,complete)).find(r=>r.id==='receipts').cells[9];
  assert.doesNotMatch(row.provenance??'',/Supuesto estacional/);
 }
});
test('uncertified observed receipts stay visible as partial and never turn into a complete close or seasonal zero',()=>{
 const d=seasonalFixture();d.receipts.push({year:2026,month:10,collection:'INVIERNO 2026',total:30,records:1,candidate:{},pending:0,eligibleRecords:1,conversionRows:0});
 const r=run(d,scope,complete),m=r.months[9];assert.equal(m.receiptDecision.kind,'observed-partial');assert.equal(m.assignedReceipts,18);
 assert.equal(m.states.receipts.evidence,'partial');assert.equal(m.closing,null);assert.equal(m.modelledCollectionClosing,null);
 assert.match(m.missing.join(' '),/cobertura mensual no certificada/);
 const edited=run(d,scope,{...complete,local:{months:{10:{receipts:19}}}}).months[9];
 assert.ok(edited.closing!==null);assert.equal(edited.modelledCollectionClosing,null,'A GT assumption does not certify the unknown Collection receipt total');
 const row=presented(d,r).find(r=>r.id==='receipts').cells[9];assert.match(row.provenance??'',/Observado parcial/);
});
test('invalid observed data, rejected historic data and quality warnings cannot be laundered into seasonal zero',()=>{
 for(const amount of [null,NaN,Infinity]){
  const d=seasonalFixture();d.receipts.push({year:2026,month:10,collection:'INVIERNO 2026',total:amount,records:1,candidate:{},pending:0,eligibleRecords:1,conversionRows:0});
  assert.equal(run(d,scope,complete).months[9].assignedReceipts,null);
 }
 const d=seasonalFixture();d.receipts.push({year:2025,month:12,collection:'INVIERNO 2025',total:20,records:1,candidate:{},pending:0,eligibleRecords:1,conversionRows:0});
 assert.equal(run(d,scope,complete).months[11].receiptDecision.kind,'pending');
 assert.match(run(d,scope,complete).months[11].receiptsOrigin,/rechazada no se convierte en cero/);
});
test('missing cycles, sparse activity, gaps in period availability and ongoing receipt phases remain pending',()=>{
 const changes=[
  d=>d.receipts=d.receipts.filter(r=>r.year!==2024),
  d=>d.receipts=d.receipts.filter(r=>r.year===undefined||r.month!==3),
  d=>d.receipts=d.receipts.filter(r=>!(r.year===2024&&r.month===10)),
  d=>d.receipts.push({year:2024,month:11,collection:'INVIERNO 2024',total:20,records:1,candidate:{},pending:0,eligibleRecords:1,conversionRows:0}),
 ];
 for(const change of changes){const d=seasonalFixture();change(d);assert.equal(run(d,scope,complete).months[9].receiptDecision.kind,'pending');}
});
test('known specific financial receipts, ambiguous values and source errors veto the seasonal assumption',()=>{
 for(const amount of [3,-3,null,NaN]){
  const d=seasonalFixture();d.financial.find(r=>r.year===2026&&r.month===10).receipts=amount;
  assert.equal(run(d,scope,complete).months[9].assignedReceipts,null);
 }
 for(const key of ['receipts','financial','original','commercial']){
  const d=seasonalFixture();d.errors[key]='Unavailable';
  assert.equal(run(d,scope,complete).months[9].receiptDecision.kind,'pending');
 }
 const d=seasonalFixture();delete d.sources.financial;assert.equal(run(d,scope,complete).months[9].assignedReceipts,null);
});
test('a source predating a reference year closure is insufficient; stale current observations are never certified by seasonal history',()=>{
 const d=seasonalFixture();d.sources.receipts.version='2025-06-01T00:00:00Z';assert.equal(run(d,scope,complete).months[9].assignedReceipts,null);
 d.sources.receipts.version='2026-10-06T12:24:22.176Z';
 const m=run(d,scope,complete).months[9];assert.equal(m.assignedReceipts,0);
 assert.match(m.receiptsOrigin,/no acredita ausencia de recepciones reales posteriores/);
 assert.match(m.receiptsOrigin,/supuesto provisional de reconstrucción/);
});
test('next-cohort pre-season receipts establish period availability but never become current-cohort revenue',()=>{
 const d=seasonalFixture();
 d.receipts=d.receipts.filter(r=>!r.collection?.startsWith('CONTROL'));
 for(const year of [2024,2025])for(const month of [10,11,12])d.receipts.push({year,month,collection:'INVIERNO '+(year+1),total:1234,records:1,candidate:{},pending:0,eligibleRecords:1,conversionRows:0});
 const r=run(d,scope,complete);assert.ok(r.months.slice(9).every(m=>m.assignedReceipts===0&&m.receiptTotal===0));
});
test('a missing GT participation is never invented by a zero Collection assumption',()=>{
 const d=seasonalFixture(),r=run(d,{...scope,type:'"NO HISTORY"'},complete);
 assert.equal(r.share,null);assert.ok(r.months.every(m=>m.opening===null&&m.closing===null));
 for(const m of r.months.slice(9)){
  assert.equal(m.receiptDecision.kind,'seasonal-zero');assert.equal(m.receiptTotal,0);assert.equal(m.assignedReceipts,0);
  assert.equal(m.receiptPending,0);assert.equal(m.receiptDifference,0);assert.equal(m.states.receipts.evidence,'estimated');
  assert.equal(m.adjustmentsAttributed,null);assert.equal(m.sales,null);assert.equal(m.cost,null);assert.equal(m.days,null);
  assert.equal(m.editable.receipts,true);assert.equal(m.receiptsOrigin,m.receiptDecision.origin);
 }
 const rows=presented(d,r),receipt=rows.find(row=>row.id==='receipts').cells[9];
 assert.equal(receipt.value,0);assert.match(receipt.provenance,/Supuesto estacional/);
 assert.doesNotMatch(receipt.provenance,/participación histórica válida.*no se puede/);
});
test('editing a seasonal zero changes future balances once; restoring recomputes the same seasonal base',()=>{
 const d=seasonalFixture(),base=run(d,scope,complete);
 const changed=run(d,scope,reconstructionLocalOptions(complete,{10:{receipts:'12'}}));
 assert.equal(changed.months[9].assignedReceipts,12);
 for(let i=9;i<12;i++)assert.equal(changed.months[i].closing,base.months[i].closing+12);
 assert.equal(run(d,scope,reconstructionLocalOptions(complete,{})).months[11].closing,base.months[11].closing);
 const zero=run(d,scope,reconstructionLocalOptions(complete,{10:{receipts:'0'}}));
 assert.match(zero.months[9].receiptsOrigin,/SUPUESTO MANUAL LOCAL/);
});
test('eligibility is reevaluated by source version and data and never survives a lost evidence period',()=>{
 const d=seasonalFixture(),before=run(d,scope,complete);
 const key=reconstructionSourceRevision(d);d.sources.receipts.version='2026-11-19T00:00:00Z';d.fetchedAt='2026-11-19T00:00:00Z';
 d.receipts=d.receipts.filter(r=>!(r.year===2024&&r.month===12));
 assert.notEqual(reconstructionSourceRevision(d),key);const next=run(d,scope,complete);
 assert.equal(before.months[11].assignedReceipts,0);assert.equal(next.months[11].assignedReceipts,null);
});
test('the policy never changes historical numbers, shares, forecasts or sources',()=>{
 const d=seasonalFixture(),copy=JSON.stringify(d),before=run(d,scope,{...complete,seasonalReceiptZero:false}),after=run(d,scope,complete);
 assert.deepEqual(after.months.slice(0,9),before.months.slice(0,9));assert.equal(after.share,before.share);assert.deepEqual(after.anchor,before.anchor);
 for(let i=0;i<12;i++)for(const f of ['sales','cost','margin','variation'])assert.equal(after.months[i][f],before.months[i][f]);
 assert.equal(JSON.stringify(d),copy);
 assert.equal(run(d,scope,{...complete,seasonalReceiptZero:false}).months[11].assignedReceipts,null);
});
test('seasonal zeros preserve negative stocks and never invent incomplete YTD costs',()=>{
 const d=seasonalFixture(),r=run(d,scope,{...complete,local:{months:{10:{cost:100000}}}});
 assert.ok(r.months[11].closing<0);assert.match(r.months[11].diagnostics.join(' '),/negativo/);
 const later=laterAnchorFixture();later.sources.financial=d.sources.financial;
 later.receipts=later.receipts.filter(r=>r.year===undefined);later.receipts.push(...d.receipts.filter(r=>r.year!==undefined));
 const anchored=run(later,scope,complete);assert.equal(anchored.anchor.month,7);assert.ok(anchored.months[11].closing!==null);
 assert.equal(anchored.months[11].days,null);assert.ok(anchored.months.slice(0,5).every(m=>m.cost===null));
});


// H15.27: only an eligible Collection-wide seasonal assumption bypasses GT attribution.
test('positive historical receipts still require a GT share and apply an existing share once',()=>{
 const d=seasonalFixture();d.receipts.push({year:2025,month:10,collection:'INVIERNO 2025',total:37,records:1,candidate:{},pending:0,eligibleRecords:1,conversionRows:0});
 const known=run(d,scope,complete).months[9],missing=run(d,{...scope,type:'"NO HISTORY"'},complete).months[9];
 assert.equal(known.receiptDecision.kind,'historical');assert.equal(known.assignedReceipts,37*.6);
 assert.equal(missing.receiptTotal,37);assert.equal(missing.receiptDecision.kind,'historical');assert.equal(missing.assignedReceipts,null);
});

test('observed net zeros and historical zeros do not bypass a missing GT share',()=>{
 for(const year of [2025,2026]){
  const d=seasonalFixture();d.receipts.push({year,month:10,collection:'INVIERNO '+year,total:0,coverage:'complete',records:2,candidate:{},pending:0,eligibleRecords:2,conversionRows:0});
  const m=run(d,{...scope,type:'"NO HISTORY"'},complete).months[9];
  assert.equal(m.receiptTotal,0);assert.equal(m.receiptDecision.kind,year===2026?'observed':'historical');assert.equal(m.assignedReceipts,null);
 }
});

test('a missing share never turns unavailable, contradicted or invalid seasonal evidence into zero',()=>{
 const changes=[
  d=>d.receipts=d.receipts.filter(r=>r.year!==2024),
  d=>d.errors.receipts='Unavailable',
  d=>d.financial.find(r=>r.year===2026&&r.month===10).receipts=3,
  d=>d.sources.receipts.version='2025-06-01T00:00:00Z',
 ];
 for(const change of changes){const d=seasonalFixture();change(d);const m=run(d,{...scope,type:'"NO HISTORY"'},complete).months[9];
  assert.equal(m.receiptDecision.kind,'pending');assert.equal(m.assignedReceipts,null);
 }
});

test('explicitly pending receipt attribution and disabled seasonal policy remain pending without GT share',()=>{
 const d=seasonalFixture(),sc={...scope,type:'"NO HISTORY"'};
 const optOut=run(d,sc,{...complete,receiptMethod:'pending'}).months[9];
 assert.equal(optOut.receiptDecision.kind,'seasonal-zero');assert.equal(optOut.assignedReceipts,null);
 assert.equal(run(d,sc,{...complete,seasonalReceiptZero:false}).months[9].assignedReceipts,null);
});

test('a seasonal zero without GT share is editable as a direct segment amount and restores to zero',()=>{
 const d=seasonalFixture(),sc={...scope,type:'"NO HISTORY"'},base=run(d,sc,complete);
 const edited=run(d,sc,reconstructionLocalOptions(complete,{10:{receipts:'10'}}));
 assert.equal(edited.share,null);assert.equal(edited.months[9].assignedReceipts,10);
 assert.equal(edited.months[9].receiptTotal,0);assert.equal(edited.months[9].receiptDifference,-10);
 assert.match(edited.months[9].receiptsOrigin,/SUPUESTO MANUAL LOCAL/);
 assert.ok(edited.months.every(m=>m.opening===null&&m.closing===null&&m.days===null));
 assert.deepEqual(edited.months.slice(0,9),base.months.slice(0,9));
 const restored=run(d,sc,reconstructionLocalOptions(complete,{}));assert.deepEqual(restored,base);
 const manualZero=run(d,sc,reconstructionLocalOptions(complete,{10:{receipts:'0'}})).months[9];
 assert.equal(manualZero.assignedReceipts,0);assert.match(manualZero.receiptsOrigin,/SUPUESTO MANUAL LOCAL/);
 assert.equal(run(d,scope,complete).months[9].assignedReceipts,0,'another segment never inherits the local ten');
});

test('a version losing seasonal evidence removes the zero for a segment without participation',()=>{
 const d=seasonalFixture(),sc={...scope,type:'"NO HISTORY"'},previous=run(d,sc,complete),revision=reconstructionSourceRevision(d);
 d.sources.receipts.version='2026-11-19T00:00:00Z';d.fetchedAt='2026-11-19T00:00:00Z';
 d.receipts=d.receipts.filter(r=>!(r.year===2024&&r.month===10));
 assert.notEqual(reconstructionSourceRevision(d),revision);
 const next=run(d,sc,complete);assert.equal(previous.months[9].assignedReceipts,0);
 assert.equal(next.months[9].receiptDecision.kind,'pending');assert.equal(next.months[9].assignedReceipts,null);
});

// H15.29: explicitly selected retrospective simulation; the base remains the default.
const alternative={...complete,scenarioMode:'retrospective-2026'};
const {scenarioForecastSegmentWeights}=await import('./segment-reconstruction-2026.ts');
function alternativeFixture(){
 const d=seasonalFixture();
 for(let month=1;month<=9;month++)d.commercial.push(commercial(2026,month,'INVIERNO-2026','MUJER','NEW TYPE',2));
 for(const month of[10,11,12])d.commercial.push(commercial(2024,month,'INVIERNO-2024','MUJER','NEW TYPE',3));
 return d;
}
const alternativeScope={...scope,gender:'"MUJER"',type:'"NEW TYPE"'};
test('base is the initial scenario and explicitly selecting base does not change the model',()=>{
 const d=alternativeFixture();assert.deepEqual(run(d,scope,complete),run(d,scope,{...complete,scenarioMode:'base'}));
 assert.equal(run(d,alternativeScope,complete).initial,null);
 assert.equal(run(d,alternativeScope,complete).months[9].sales,null);
});
test('retrospective opening uses exactly January through September jointly, irrespective of historical month controls',()=>{
 const d=alternativeFixture(),copy=JSON.stringify(d),r=run(d,alternativeScope,{...alternative,firstMonth:5,lastMonth:6});
 assert.equal(r.reference.valid,true);assert.equal(r.reference.retrospective,true);assert.equal(r.reference.year,2026);
 assert.equal(r.share,18/153);assert.ok(Math.abs(r.initial-100*(18/153))<1e-12);
 assert.equal(r.reference.weights.reduce((s,w)=>s+w.share,0),1);
 assert.ok(Math.abs(r.allocations.reduce((s,w)=>s+w.amount,0)+r.openingPending-r.openingTotal)<1e-10);
 assert.match(r.reference.reference,/1–9\/2026/);assert.match(r.reference.reason,/información posterior a enero/);
 assert.match(r.reference.reason,/incidencias/);assert.equal(JSON.stringify(d),copy);
});
test('incomplete months, invalid costs, repeated aggregates and unavailable snapshots reject the alternative',()=>{
 const changes=[
  d=>d.commercial=d.commercial.filter(r=>!(r.year===2026&&r.month===2)),
  d=>d.commercial.find(r=>r.year===2026).cost=null,
  d=>d.commercial.push({...d.commercial.find(r=>r.year===2026)}),
  d=>d.errors.commercial='Unavailable',
  d=>d.sources.commercial.version='2026-08-01T00:00:00Z',
  d=>d.fetchedAt='2026-01-01T00:00:00Z',
 ];
 for(const change of changes){const d=alternativeFixture();change(d);const r=run(d,alternativeScope,alternative);
  assert.equal(r.reference.valid,false);assert.equal(r.initial,null);assert.ok(r.months.every(m=>m.closing===null));
 }
});
test('unclassified costs stay in the retrospective denominator and unassigned opening residual',()=>{
 const d=alternativeFixture();d.commercial.push(commercial(2026,1,'INVIERNO-2026',null,null,17));
 const r=run(d,alternativeScope,alternative);assert.equal(r.share,18/170);
 assert.equal(r.openingPending,10);assert.ok(Math.abs(r.allocations.reduce((s,w)=>s+w.amount,0)+r.openingPending-100)<1e-10);
});
test('independent business costs and counts must match the retrospective composition and source version',()=>{
 const d=alternativeFixture();d.commercialBusinesses=d.commercial.map(r=>({...r,business:'B'}));d.sources.commercialBusiness={...d.sources.commercial};
 assert.equal(run(d,alternativeScope,alternative).reference.valid,true);
 const row=d.commercialBusinesses.find(r=>r.year===2026);row.cost+=1;
 assert.equal(run(d,alternativeScope,alternative).reference.valid,false);
 row.cost-=1;d.sources.commercialBusiness.version='2026-11-17T00:00:00Z';
 assert.equal(run(d,alternativeScope,alternative).reference.valid,false);
});
test('alternative forecast replaces the full Collection composition coherently for every selected type',()=>{
 const d=alternativeFixture(),before=run(d,scope,complete);
 const a=scenarioForecastSegmentWeights(d,scope,alternative,10),b=scenarioForecastSegmentWeights(d,alternativeScope,alternative,10);
 assert.deepEqual(a,b);assert.match(a.reference,/Respaldo conjunto/);
 assert.ok(Math.abs(a.weights.reduce((s,w)=>s+w.share,0)-1)<1e-10);
 const n=a.weights.find(w=>w.type==='NEW TYPE');assert.equal(n.share,3/103);
 const r=run(d,alternativeScope,alternative),control=run(d,scope,alternative);
 assert.ok(Math.abs(r.months[9].sales-100*(3/103))<1e-12);assert.ok(Math.abs(r.months[9].cost-50*(3/103))<1e-12);
 assert.ok(r.months.every(m=>m.closing!==null&&m.days!==null));
 assert.ok(Math.abs(control.months[9].sales-100*(60/103))<1e-12);
 for(let i=0;i<9;i++){assert.equal(control.months[i].sales,before.months[i].sales);assert.equal(control.months[i].cost,before.months[i].cost);}
 for(const m of r.months.slice(9)){assert.equal(m.assignedReceipts,0);assert.equal(m.receiptDecision.kind,'seasonal-zero');}
});
test('a sufficient preferred forecast stays unchanged; absent, invalid or warned alternatives are not invented',()=>{
 const d=seasonalFixture(),base=forecastSegmentWeights(d,10,false,true);
 assert.deepEqual(scenarioForecastSegmentWeights(d,scope,alternative,10),base);
 const absent=alternativeFixture();absent.commercial=absent.commercial.filter(r=>!(r.year===2024&&r.month===10));
 const r=run(absent,alternativeScope,alternative);assert.equal(r.months[9].sales,null);assert.equal(r.months[9].cost,null);assert.equal(r.months[9].closing,null);
 assert.equal(r.months[11].variationQuality.status,'indeterminate','The December comparison quality gate is unchanged');
});
test('observed future movements never receive experimental forecast weights',()=>{
 const d=alternativeFixture();d.commercial.push(commercial(2026,10,'INVIERNO-2026','MUJER','NEW TYPE',5,17));
 assert.deepEqual(scenarioForecastSegmentWeights(d,scope,alternative,10),forecastSegmentWeights(d,10,false,true));
 const m=run(d,alternativeScope,alternative).months[9];assert.equal(m.sales,17);assert.equal(m.cost,5);
});
test('alternative forecast preserves all other Collections and the selected Collection aggregate',()=>{
 const d=alternativeFixture();
 for(const year of[2024,2025])for(const month of[10,11])d.commercial.push(commercial(year,month,'VERANO-'+year,'HOMBRE','OTHER',year===2024?80:30));
 for(const month of[10,11]){
  const base=forecastSegmentWeights(d,month,false,true),alt=scenarioForecastSegmentWeights(d,scope,alternative,month);
  assert.deepEqual(alt.weights.filter(w=>!w.collection.startsWith('INVIERNO')),base.weights.filter(w=>!w.collection.startsWith('INVIERNO')));
  const total=f=>f.weights.filter(w=>w.collection.startsWith('INVIERNO')).reduce((s,w)=>s+w.share,0);
  assert.ok(Math.abs(total(base)-total(alt))<1e-12);
  assert.ok(Math.abs(alt.weights.reduce((s,w)=>s+w.share,0)-1)<1e-12);
 }
});
test('negative stocks remain visible and scenario restoration recomputes its own automatic base',()=>{
 const d=alternativeFixture();d.commercial.find(r=>r.year===2026&&r.month===1&&r.gender==='HOMBRE').cost=1000;
 const base=run(d,scope,alternative);assert.ok(base.months[0].closing<0);assert.ok(base.months[11].closing<0);
 const edited=run(d,scope,reconstructionLocalOptions(alternative,{10:{receipts:'10'}}));
 assert.equal(edited.months[9].assignedReceipts,10);
 assert.ok(Math.abs(edited.months[11].closing-base.months[11].closing-10)<1e-10);
 assert.deepEqual(run(d,scope,reconstructionLocalOptions(alternative,{})),base);
});
test('retrospective labels and forecast provenance describe the applied scenario, not a missing base weight',()=>{
 const d=alternativeFixture(),r=run(d,alternativeScope,alternative),rows=presented(d,r,{scope:alternativeScope,options:alternative});
 assert.match(rows.find(row=>row.id==='opening').cells[0].provenance,/retrospectiva/);
 assert.match(rows.find(row=>row.id==='sales').cells[9].provenance,/Respaldo conjunto/);
 assert.equal(rows.find(row=>row.id==='sales').cells[9].value,r.months[9].sales);
});

test('alternative business breakdown follows the donor Collection year and conserves projected amounts',()=>{
 const d=alternativeFixture();d.commercialBusinesses=d.commercial.map(r=>({...r,business:'B'}));d.sources.commercialBusiness={...d.sources.commercial};
 const m=run(d,alternativeScope,alternative).months[9];
 assert.equal(m.businesses.length,1);assert.equal(m.businesses[0].name,'B');
 assert.equal(m.businesses[0].sales,m.sales);assert.equal(m.businesses[0].cost,m.cost);assert.equal(m.businessComplete,true);
});

test('automatic results and revisions ignore old saved Collection plans',async()=>{
 const {reconstructionSourceRevision}=await import('./segment-reconstruction-2026.ts');
 const a=fixture(),b=structuredClone(a);delete a.sources.plan;a.plan=[];
 b.sources.plan={table:'annual-plan',version:'2099-01-01'};b.errors.plan='annual failure';b.plan.forEach(m=>{m.receipts=999999;m.adjustments=888888;});
 assert.equal(reconstructionSourceRevision(a),reconstructionSourceRevision(b));
 assert.deepEqual(run(a,scope,complete),run(b,scope,complete));
});
