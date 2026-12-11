import {readFileSync} from 'node:fs';
import {capturedIntermediateContext} from './intermediate-planning-adapter.fixtures.mjs';
const read=n=>JSON.parse(readFileSync(new URL(n,import.meta.url),'utf8'));
const {deriveHybridReceiptSnapshot}=await import('./planning-hybrid-receipts.ts');
const {deriveHybridStockSnapshot}=await import('./planning-hybrid-stocks.ts');
const {distributeBaseCommercial}=await import('./intermediate-base-planning.ts');
const {simulateJointReplenishment}=await import('./intermediate-replenishment.ts');
const {auxiliaryCoverageCosts}=await import('./coverage-cost-horizon.ts');
const {createIntermediatePlanningAdapter}=await import('./intermediate-planning-adapter.ts');
const {validateImmutableObservedPlanningSnapshot}=await import('./observed-inventory-planning.ts');
export async function hybridIndicatorsFixture(){
 const f=await capturedIntermediateContext(),history=Object.values(f.f.histories).flatMap(h=>h.rows.map(r=>({...r,margin:0,source:h.source})));
 const s=deriveHybridStockSnapshot(deriveHybridReceiptSnapshot(f.s,read('./planning-hybrid-receipts.fixture.json'),f.now,history),read('./planning-hybrid-stocks.fixture.json'),f.now);
 const t=read('./hybrid-monthly-toolbox.fixture.json').totals,c=distributeBaseCommercial(s,t,{recoverCoverage:true,alignOctoberActual:true});
 const budget=read('./hybrid-indicator-auxiliary.fixture.json').budget,h=auxiliaryCoverageCosts(s,c,budget,f.now),options={scenario:'base-september',allocationPolicy:'future-coverage',now:f.now};
 const d=simulateJointReplenishment(s,c,f.anchor,options);
 validateImmutableObservedPlanningSnapshot(s,f.context,f.now);
 const scope=type=>({...f.context,collection:f.all,gender:JSON.stringify('MUJER'),type:type?JSON.stringify(type):f.all});
 const adapter=(distribution=d,snapshot=s,commercial=c,horizon=h)=>createIntermediatePlanningAdapter({...f.input,finance:{snapshot,active:true,loading:false,error:null},
  commercial:{distribution:commercial,loading:false,error:null},projectedReceipts:null,replenishment:distribution,coverageHorizon:horizon,now:()=>f.now});
 const missingAfter=month=>{const anchor=structuredClone(f.anchor);for(const p of anchor.months.filter(m=>m.month>=month))Object.assign(p,{kind:'pending',value:null,reason:'Isolated dependency check'});
  return simulateJointReplenishment(s,c,anchor,options);};
 return {f,s,t,c,h,d,budget,options,scope,adapter,missingAfter};
}
