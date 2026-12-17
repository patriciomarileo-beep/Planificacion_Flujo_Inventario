/** MERRELL/CALZADO/2026 only. All monetary values, stocks, receipts and horizons are SYNTHETIC.
 * Classification names follow the saved catalog; this never reads BigQuery or a user's plan.
 */
import {existsSync,readFileSync} from 'node:fs';
import {registerHooks} from 'node:module';
const root=new URL('../../../../',import.meta.url);
registerHooks({resolve(s,c,n){if(s.startsWith('@/'))return{url:new URL(s.slice(2)+'.ts',root).href,shortCircuit:true};try{return n(s,c);}catch(e){if(s.startsWith('.')&&c.parentURL){const u=new URL(s+'.ts',c.parentURL);if(existsSync(u))return{url:u.href,shortCircuit:true};}throw e;}}});
const component='components/menus/flujo-inventario-gtc/compartido/';
const mod=p=>import(new URL(p,root));
const read=p=>JSON.parse(readFileSync(new URL(p,root),'utf8'));
export const syntheticNotice='SYNTHETIC MERRELL TEST ONLY: invented financial amounts; not observed data, not an authorized production plan.';
export const now=Date.parse('2026-12-10T14:23:01.000Z');
const hierarchy={"context": {"brand": "MERRELL", "className": "CALZADO", "year": 2026}, "groups": [["HOMBRE", "BOTA"], ["HOMBRE", "BOTIN"], ["HOMBRE", "SANDALIA"], ["HOMBRE", "SLIP ON"], ["HOMBRE", "ZAPATILLA"], ["MUJER", "BOTA"], ["MUJER", "BOTIN"], ["MUJER", "SANDALIA"], ["MUJER", "SLIP ON"], ["MUJER", "ZAPATILLA"], ["MUJER", "ZAPATO"], ["NINA", "BOTIN"], ["NINA", "SANDALIA"], ["NINA", "SLIP ON"], ["NINA", "ZAPATILLA"], ["NINO", "BOTIN"], ["NINO", "SANDALIA"], ["NINO", "SLIP ON"], ["NINO", "ZAPATILLA"], ["UNISEX", "ZAPATILLA"]]};
const prototype={"schemaVersion": 2, "source": "bigquery", "kind": "reconstruction-2026", "brand": "MERRELL", "className": "CALZADO", "year": 2026, "sources": {"financial": {"table": "forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_PLAN_FLUJO_INVENTARIO", "version": "2026-11-20T12:17:25.686Z", "jobId": "synthetic-no-job-financial", "estimatedBytes": 0, "processedBytes": 0, "billedBytes": 0}, "original": {"table": "forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_INVENTARIO_HISTORICO", "version": "2026-11-13T12:25:02.094Z", "jobId": "synthetic-no-job-original", "estimatedBytes": 0, "processedBytes": 0, "billedBytes": 0}, "commercial": {"table": "forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_TBX_VENTA_TRX_INV_ERP_CL", "version": "2026-11-11T18:09:58.575Z", "jobId": "synthetic-no-job-commercial", "estimatedBytes": 0, "processedBytes": 0, "billedBytes": 0}, "commercialBusiness": {"table": "forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_TBX_VENTA_TRX_INV_ERP_CL", "version": "2026-11-11T18:09:58.575Z", "jobId": "synthetic-no-job-commercialBusiness", "estimatedBytes": 0, "processedBytes": 0, "billedBytes": 0}}, "fetchedAt": "2026-12-10T14:23:00.000Z", "expiresAt": "2026-12-10T14:28:00.000Z", "errors": {}, "commercial": [], "commercialBusinesses": [], "financial": [], "original": [], "receipts": [], "toolbox": [], "plan": []};
const {buildObservedPlanningSnapshot}=await mod('app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/history/observed-reader.ts');
const {historicalMeanReceiptProjection}=await mod(component+'general-receipt-forecast.ts');
const {connectEstimatedReceiptAnchor}=await mod(component+'intermediate-receipt-anchor.ts');
const {baseReceiptAnchor,distributeBaseCommercial}=await mod(component+'intermediate-base-planning.ts');
const {simulateJointReplenishment}=await mod(component+'intermediate-replenishment.ts');
const {auxiliaryCoverageCosts}=await mod(component+'coverage-cost-horizon.ts');
const {jointProjectedReceipts}=await mod(component+'intermediate-receipt-presentation.ts');
const {createIntermediatePlanningAdapter}=await mod(component+'intermediate-planning-adapter.ts');
const {syntheticScenarioInput}=await mod(component+'planning-scenario.fixtures.mjs');
const {deriveHybridReceiptSnapshot}=await mod(component+'planning-hybrid-receipts.ts');
const {deriveHybridStockSnapshot}=await mod(component+'planning-hybrid-stocks.ts');
const {selectV2CommercialMonths}=await mod('lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales-v2.ts');
export async function syntheticMerrellTextSource(identity={model:'hybrid',permissionScope:'synthetic-merrell-offline-26-scopes'}){
 const brand='MERRELL',className='CALZADO',context={brand,className,year:2026},groups=hierarchy.groups;
 const amounts=groups.map(([gender,type],i)=>({gender,type,cost:10+i,sales:2*(10+i)}));
 const totalCost=amounts.reduce((n,r)=>n+r.cost,0),totalSales=2*totalCost,closing=totalCost*20;
 const d=structuredClone(prototype);Object.assign(d,context);d.toolbox=[];d.plan=[];d.receipts=[];d.financial=[];d.original=[];d.commercial=[];d.commercialBusinesses=[];
 for(const [key,source] of Object.entries(d.sources))Object.assign(source,{jobId:'synthetic-no-job-'+key,estimatedBytes:0,processedBytes:0,billedBytes:0});
 const history=[];const stamp=String(Date.parse(d.sources.financial.version));
 for(const year of [2024,2025,2026])for(let month=1;month<=(year===2026?9:12);month++){
  d.financial.push({year,month,collection:'SYNTHETIC',opening:closing,closing,receipts:totalCost,cost:totalCost,sales:totalSales,adjustments:0});
  d.original.push({year,month,collection:'SYNTHETIC',closing,records:1,invalid:0,invalidDates:0,dates:[`01-${String(month).padStart(2,'0')}-${year}`]});
  history.push({year,month,opening:closing,closing,receipts:totalCost,cost:totalCost,sales:totalSales,margin:50,adjustments:0,source:'bigquery',quality:'observed',collections:1,receiptsEvidence:1,
   receiptZeroEvidence:{table:d.sources.financial.table,version:stamp,year,month,records:1,nullRows:0,zeroRows:0,nonzeroRows:1,collectionsUnique:true},
   daysEvidence:{table:d.sources.financial.table,version:stamp,records:1,segmentsComplete:true,collectionsUnique:true,closingNullRows:0,costNullRows:0,closingNonzeroRows:1,costNonzeroRows:1}});
  for(const g of amounts){const row={year,month,collection:'SYNTHETIC',gender:g.gender,type:g.type,sales:g.sales,cost:g.cost,units:100,records:1,invalidSales:0,invalidCost:0,invalidUnits:0};d.commercial.push(row);d.commercialBusinesses.push({...row,business:'BRICK & LIFE'});}
 }
 const initial=buildObservedPlanningSnapshot(d,now);

 const supplement=read(component+'planning-hybrid-receipts.fixture.json');supplement.context={...context};supplement.identity=identity;Object.assign(supplement.table.capture.parameters,{marca:brand,clase:className});
 const receiptTemplate=supplement.table.rows[0];supplement.table.rows=[];
 for(let month=1;month<=8;month++)for(const a of amounts)supplement.table.rows.push({...receiptTemplate,ANO:2026,MES:month,MARCA_ID:'206',CLASE_ID:'11090201',GENERO_ID:({HOMBRE:'101',MUJER:'102',NINA:'104',NINO:'103',UNISEX:'105'})[a.gender],MARCA_NAME:brand,CLASE_NAME:className,GENERO_NAME:a.gender,TIPO_NAME:a.type,COLECCION_NAME:'SYNTHETIC',source_rows:1,known_cost_rows:1,known_unit_rows:1,null_cost_rows:0,null_unit_rows:0,zero_cost_rows:0,zero_unit_rows:0,negative_cost_rows:0,negative_unit_rows:0,opposite_sign_rows:0,receipts_original_unit:String(a.cost*1e6),units_original:'100'});
 const receipts=deriveHybridReceiptSnapshot(initial,supplement,now,history);
 const stock=read(component+'planning-hybrid-stocks.fixture.json');stock.context={...context};stock.identity=identity;Object.assign(stock.table.capture.parameters,{marca:brand,clase:className});stock.table.rows=[];
 for(const [year,month]of [[2025,12],...Array.from({length:8},(_,i)=>[2026,i+1])])for(const a of amounts)stock.table.rows.push({ANO:year,MES:month,GENERO_NAME:a.gender,TIPO_NAME:a.type,MARCA_NAME:brand,CLASE_NAME:className,TIENDA_NAME:'SYNTHETIC TEST LOCATION',STOCK_COST:String(a.cost*20*1e6),STOCK_UNIT:'100'});
 const snapshot=deriveHybridStockSnapshot(receipts,stock,now);
 const input=syntheticScenarioInput({brand,rows:amounts.map(a=>[a.gender,a.type,String(a.sales),String(a.cost)])});
 // The existing synthetic helper is deliberately CALZADO-only. Change all context-bearing contracts for the isolated cross-class canary.
 if(className!=='CALZADO'){
  input.context.className=className;input.totals.className=className;input.commercial.className=className;
  const r=JSON.parse(input.commercial.revision);r[2]=className;input.commercial.revision=JSON.stringify(r);
 }
 const totals=input.totals;for(const scenario of totals.scenarios)scenario.businessDetails=[{name:'BRICK & LIFE',months:structuredClone(scenario.months)}];
 const commercial=distributeBaseCommercial(snapshot,totals,{recoverCoverage:true,alignOctoberActual:true});
 const historyVersion='synthetic-merrell-history-26';
 const mean=historicalMeanReceiptProjection(context,history,{ready:true,historyVersion,sourceModifiedAt:snapshot.sources.financial.version});
 const anchor=baseReceiptAnchor(snapshot,connectEstimatedReceiptAnchor({...context,source:'effective-v2-general-plan',unit:'MMCLP',ready:true,id:'synthetic',historyVersion,sourceModifiedAt:snapshot.sources.financial.version,months:[10,11,12].map(month=>({month,kind:'pending',value:null,origin:syntheticNotice,reason:syntheticNotice}))},mean));
 if(!anchor)throw Error('Synthetic anchor unavailable');
 const distribution=simulateJointReplenishment(snapshot,commercial,anchor,{scenario:'base-september',allocationPolicy:'future-coverage',now});
 const budget=read(component+'planning-scenario-indicators.fixture.json').budget;
 Object.assign(budget,context,{year:2027,cacheVersion:totals.cacheVersion,businesses:['BRICK & LIFE'],executionDate:'2026-11-30'});
 budget.rows=Array.from({length:12},(_,i)=>({year:2027,month:i+1,sales:totalSales,records:1,nullRecords:0,zeroRecords:0,negativeRecords:0,status:'available',costSigned:-totalCost,costCandidate:totalCost,nullCostRecords:0,positiveCostRecords:0,commercialMarginPercent:50,marginStatus:'available',marginReason:syntheticNotice}));
 const horizon=auxiliaryCoverageCosts(snapshot,commercial,budget,now);
 const accounting={...context,source:'bigquery',table:totals.table,scenario:'2026E',cacheVersion:totals.cacheVersion,executionDate:'2026-11-30',months:Array.from({length:12},(_,i)=>({month:i+1,scenario:i<10?'2026E':'2026FR',executionDate:'2026-11-30',records:1,value:totalSales-totalCost}))};
 const catalog={source:'bigquery',table:snapshot.sources.commercial.table,brand,combinations:groups.map(([gender,type])=>({brand,className,collection:'SYNTHETIC',gender,type,years:[2024,2025,2026]})),years:[2024,2025,2026],sourceModifiedAt:snapshot.sources.commercial.version,snapshotTime:snapshot.fetchedAt,fetchedAt:snapshot.fetchedAt,expiresAt:snapshot.expiresAt,estimatedBytes:0,processedBytes:0,billedBytes:0};
 const viewInput={context,catalog,finance:{snapshot,active:true,loading:false,error:null},commercial:{distribution:commercial,loading:false,error:null},state:'ready',error:null,projectedReceipts:jointProjectedReceipts(snapshot,anchor),replenishment:distribution,coverageHorizon:horizon,now:()=>now};
 const adapter=createIntermediatePlanningAdapter(viewInput),revisions={snapshot:snapshot.revision,toolbox:totals.cacheVersion,commercial:commercial.revision};
 return {notice:syntheticNotice,context,identity,snapshot,history,anchor,totals,catalog,amounts,source:{input:{context,datasetId:'synthetic-merrell-26-scopes',expectedDatasetId:'synthetic-merrell-26-scopes',revisions,expectedRevisions:revisions,commercial,totals,businesses:totals,readScope:scope=>adapter.read(scope),state:'ready'},inventory:{policy:'fixed-original-m2',snapshot,anchor,history,historyVersion,sourceModifiedAt:snapshot.sources.financial.version,now},indicators:{catalog,budget,accounting,reference:null,now},generalMonths:selectV2CommercialMonths(totals,context).map(p=>({month:p.month,sales:p.sales,cost:p.cost})),adapter,viewInput}};
}
