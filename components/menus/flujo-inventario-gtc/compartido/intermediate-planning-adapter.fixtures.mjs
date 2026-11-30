import { readFileSync, existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith('.')&&c.parentURL){const u=new URL(s+'.ts',c.parentURL);if(existsSync(u))return{url:u.href,shortCircuit:true}}throw e}}});
const root=new URL('./',import.meta.url),read=n=>JSON.parse(readFileSync(new URL(n,root),'utf8'));
export async function capturedIntermediateContext(){
 const s=read('observed-inventory-financial-days.fixture.json').snapshot,e=read('coverage-original-response.fixture.json'),f=read('general-receipt-forecast.fixture.json');
 s.commercialReference=e.commercialReference;
 const now=Date.parse(s.checkedAt),all='__GTC_ALL__',context={brand:s.brand,className:s.className,year:2026};
 const {historicalMeanReceiptProjection}=await import('./general-receipt-forecast.ts');
 const {connectEstimatedReceiptAnchor}=await import('./intermediate-receipt-anchor.ts');
 const {distributeBaseCommercial,baseReceiptAnchor}=await import('./intermediate-base-planning.ts');
 const {simulateJointReplenishment}=await import('./intermediate-replenishment.ts');
 const {auxiliaryCoverageCosts}=await import('./coverage-cost-horizon.ts');
 const {jointProjectedReceipts}=await import('./intermediate-receipt-presentation.ts');
 const history=Object.values(f.histories).flatMap(b=>b.rows.map(r=>({...r,source:b.source,margin:0})));
 const source={ready:true,historyVersion:JSON.parse(f.histories['2026'].cacheVersion).history,sourceModifiedAt:s.sources.financial.version};
 const mean=historicalMeanReceiptProjection(context,history,source);
 const anchor=baseReceiptAnchor(s,connectEstimatedReceiptAnchor({...context,source:'effective-v2-general-plan',unit:'MMCLP',ready:true,id:'original',historyVersion:source.historyVersion,sourceModifiedAt:source.sourceModifiedAt,months:[10,11,12].map(month=>({month,kind:'pending',value:null,origin:'Pending',reason:'Pending'}))},mean));
 const c=distributeBaseCommercial(s,f.commercial['2026'],{recoverCoverage:true,alignOctoberActual:true});
 const d=simulateJointReplenishment(s,c,anchor,{scenario:'base-september',allocationPolicy:'future-coverage',now}),h=auxiliaryCoverageCosts(s,c,f.budget,now);
 const combos=new Map();
 // Catalog-shaped classifications derived from the original reader rows, not a fixed list of Types.
 for(const r of [...s.commercial,...s.commercialReference.rows]){
   const key=JSON.stringify([r.collection,r.gender,r.type]);
   if(!combos.has(key))combos.set(key,{...context,collection:r.collection,gender:r.gender,type:r.type,years:[]});
   if(!combos.get(key).years.includes(r.year))combos.get(key).years.push(r.year);
 }
 const catalog={source:'bigquery',table:s.sources.commercial.table,brand:s.brand,combinations:[...combos.values()].map(({year,...r})=>r),years:[2024,2025,2026],sourceModifiedAt:s.sources.commercial.version,snapshotTime:s.fetchedAt,fetchedAt:s.fetchedAt,expiresAt:s.expiresAt,estimatedBytes:0,processedBytes:0,billedBytes:0};
 return {s,c,d,h,f,e,anchor,now,all,context,catalog,input:{context,catalog,finance:{snapshot:s,active:true,loading:false,error:null},commercial:{distribution:c,loading:false,error:null},state:'ready',error:null,projectedReceipts:jointProjectedReceipts(s,anchor),replenishment:d,coverageHorizon:h,now:()=>now}};
}
/** Frozen pre-extraction composition: regression oracle, no financial formulas. */
export async function legacyIntermediateRows(f,scope,disclosures){
 const {observedPlanningHistory}=await import('./observed-inventory-planning.ts');
 const {intermediatePlanningRows}=await import('./intermediate-planning-rows.ts');
 const {connectIntermediateReceiptRows}=await import('./intermediate-receipt-presentation.ts');
 const {connectReplenishmentRows}=await import('./intermediate-replenishment-presentation.ts');
 const {connectIntermediateVariationRows}=await import('./intermediate-sales-variation.ts');
 const {connectIntermediateCommercialGmroi}=await import('./intermediate-commercial-gmroi.ts');
 const {connectIntermediateCoverageRows}=await import('./planning-coverage-adapter.ts');
 const {observedBusinessRows}=await import('./observed-inventory-presentation.ts');
 const data=observedPlanningHistory(f.s,scope),receiptBase=connectIntermediateReceiptRows(intermediatePlanningRows(scope,data,'ready',null,f.input.finance,f.input.commercial),scope,f.input.projectedReceipts);
 const base=connectReplenishmentRows(receiptBase,scope,f.d,{snapshot:f.s,commercial:f.c,now:f.now});
 const variation=connectIntermediateVariationRows(base,scope,f.s,f.c,f.now);
 const gmroi=connectIntermediateCommercialGmroi(variation,f.s,f.c,f.d,scope,f.now);
 const coverage=connectIntermediateCoverageRows(gmroi,f.s,f.c,f.d,scope,f.h,f.now);
 return observedBusinessRows(coverage,scope,{...f.s,commercialBusinesses:f.s.commercialBusinesses.filter(r=>r.month<=9)},disclosures??{sales:false,margin:false,cost:false,toggle:()=>{}});
}
