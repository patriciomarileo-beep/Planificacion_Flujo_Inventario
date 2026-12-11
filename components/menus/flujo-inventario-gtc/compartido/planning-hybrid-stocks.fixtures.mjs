
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {capturedIndicators} from './planning-scenario-indicators.fixtures.mjs';
import {capturedScenarioInput} from './planning-scenario.fixtures.mjs';
import {capturedIntermediateContext} from './intermediate-planning-adapter.fixtures.mjs';
const {deriveHybridReceiptSnapshot,hybridReceiptSource,hybridReceiptNote}=await import('./planning-hybrid-receipts.ts');
const {validateObservedPlanningSnapshot,validateImmutableObservedPlanningSnapshot}=await import('./observed-inventory-planning.ts');
const {inventoryUnits:q,inventoryMoney:money}=await import('./inventory-distribution-money.ts');
const {distributeBaseCommercial}=await import('./intermediate-base-planning.ts');
const {simulateJointReplenishment}=await import('./intermediate-replenishment.ts');
const {createIntermediatePlanningAdapter}=await import('./intermediate-planning-adapter.ts');
const {jointProjectedReceipts}=await import('./intermediate-receipt-presentation.ts');
const {auxiliaryCoverageCosts}=await import('./coverage-cost-horizon.ts');
const {createPlanningRuntimeRegistry}=await import('./planning-scenario-runtime.ts');
const {planningRuntimeOriginalSignature,planningRuntimeValidity}=await import('./planning-scenario-runtime-identity.ts');
const {createPlanningRuntimeEditor}=await import('./planning-scenario-editor.ts');
const {createPlanningEditorEngine}=await import('./planning-scenario-editor-engine.ts');
const {createObservedPlanningCache}=await import('./observed-inventory-client.ts');
const f=await capturedIntermediateContext(),prior=await capturedScenarioInput(),capture=await capturedIndicators();

const recorded=JSON.parse(readFileSync(new URL('./planning-hybrid-receipts.fixture.json',import.meta.url),'utf8'));
const source=()=>structuredClone(recorded),derived=()=>deriveHybridReceiptSnapshot(f.s,source(),f.now,capture.c.input.history);
const {deriveHybridStockSnapshot,hybridStockBase,hybridStockNote}=await import('./planning-hybrid-stocks.ts');
const stocks=()=>JSON.parse(readFileSync(new URL('./planning-hybrid-stocks.fixture.json',import.meta.url),'utf8'));
const receiptBase=derived;
const stockDerived=()=>deriveHybridStockSnapshot(receiptBase(),stocks(),f.now);
const originalRows=f.s.study.reconstruction.rows;
const get=(snapshot,month,id)=>snapshot.study.reconstruction.rows.find(r=>r.month===month&&r.groupId===id);
const id=JSON.stringify(['MUJER','BOTIN']);
const bump=(s,month,targetDifferenceClp)=>{
 const m=f.s.study.input.months.find(m=>m.month===month),rows=s.table.rows.filter(r=>Number(r.MES)===month);
 const sum=rows.reduce((n,r)=>n+q(r.receipts_original_unit,3),0n),delta=q(m.receipts,9)+q(targetDifferenceClp,3)-sum;
 rows[0].receipts_original_unit=money(q(rows[0].receipts_original_unit,3)+delta,3);
};
let prepared;
async function runtimeSource(){return prepared??=(async()=>{
 const snapshot=stockDerived(),commercial=distributeBaseCommercial(snapshot,prior.totals,{recoverCoverage:true,alignOctoberActual:true});
 const replenishment=simulateJointReplenishment(snapshot,commercial,f.anchor,{scenario:'base-september',allocationPolicy:'future-coverage',now:f.now});
 const coverageHorizon=auxiliaryCoverageCosts(snapshot,commercial,capture.input.budget,f.now);
 const viewInput={...f.input,finance:{snapshot,active:true,loading:false,error:null},commercial:{distribution:commercial,loading:false,error:null},
  projectedReceipts:jointProjectedReceipts(snapshot,f.anchor),replenishment,coverageHorizon};
 const adapter=createIntermediatePlanningAdapter(viewInput),revisions={...prior.revisions,snapshot:snapshot.revision,commercial:commercial.revision};
 return {snapshot,replenishment,source:{input:{...prior,revisions,expectedRevisions:revisions,commercial,readScope:s=>adapter.read(s)},
  inventory:{...capture.c.input,snapshot},indicators:{...capture.input},generalMonths:capture.c.original.inventory.general.map(m=>({month:m.month,sales:m.sales,cost:m.cost})),adapter,viewInput}};
})();}

export {f,prior,capture,source,derived,stocks,receiptBase,stockDerived,get,id,runtimeSource,q,money,recorded};
