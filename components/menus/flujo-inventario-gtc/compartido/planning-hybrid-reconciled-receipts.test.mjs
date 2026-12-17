import test from 'node:test';
import assert from 'node:assert/strict';
import {original,inv,legacyGeneral,h,general,gender,type,source,prepared,engine,commit,capture} from './planning-hybrid-financial-calendar.fixtures.mjs';
const {activateHybridGeneralCalendar}=await import('./planning-hybrid-financial-calendar.ts');
const {prepareHybridFinancialAvailability,HYBRID_RECONCILED_RECEIPT_METHOD}=await import('./planning-hybrid-financial-preparation.ts');
const {calculateInventoryAdjustment}=await import('./projection-model.ts');
const {selectedScenarioInventory,scenarioInventoryBridge}=await import('./planning-scenario-inventory-periods.ts');
const {effectivePlanningRuntimeRows}=await import('./planning-scenario-runtime-presentation.ts');
const row=(m,rows=inv.general)=>rows.find(p=>p.month===m);
const history=(s,m)=>s.history.find(p=>p.year===2026&&p.month===m);
const facts=(p,m)=>p.scopes.find(s=>s.scope.kind==='general').months.find(p=>p.month===m);
const near=(a,b)=>assert(a!==null&&b!==null&&Math.abs(a-b)<1e-8,a+' != '+b);
function activate(change=()=>{}){
 const s=structuredClone(inv.source);change(s);
 s.hybridFinancialPreparation=prepareHybridFinancialAvailability(original,s,inv.scopes,legacyGeneral);
 return {s,rows:activateHybridGeneralCalendar(s,legacyGeneral)};
}

test('published General closing supplies a protected conditional receipt at initialization, without edits or GT allocation',()=>{
 const r=row(10),p=inv.source.hybridFinancialPreparation;
 near(r.receipts,calculateInventoryAdjustment(r.closing,r.opening,0,r.cost));near(r.receipts,1323.965775);
 assert.equal(r.adjustments,0);assert.equal(r.readOnly,true);assert.match(r.receiptsOrigin,/ESTIMADO POR CONCILIACIÓN/);
 assert.match(r.receiptsOrigin,/no es una recepción REAL ni un ajuste observado/);
 assert.equal(facts(p,10).historicalReceipts.value,null);
 assert.equal(facts(p,10).effectiveReceipts.origin,'estimated');
 assert.equal(facts(p,10).effectiveReceipts.estimationMethod,HYBRID_RECONCILED_RECEIPT_METHOD);
 assert.equal(original.operations.length,0);assert.equal(prepared.session.draft,null);assert.equal(original.version,0);
 assert.deepEqual(inv.distribution,h.d);
 for(const scope of p.scopes.filter(s=>s.scope.kind!=='general'))for(const m of scope.months)
  assert.equal(m.effectiveReceipts.estimationMethod,undefined);
});

test('a different published month with missing movements uses the same equation, with no fixed October rule',()=>{
 const {s,rows}=activate(s=>{const r=history(s,7);r.receipts=0;r.receiptsEvidence=0;delete r.receiptZeroEvidence;});
 const r=row(7,rows);near(r.receipts,calculateInventoryAdjustment(r.closing,r.opening,0,r.cost));
 assert.equal(facts(s.hybridFinancialPreparation,7).effectiveReceipts.estimationMethod,HYBRID_RECONCILED_RECEIPT_METHOD);
 for(const m of [1,2,3,4,5,6,8,9])assert.equal(row(m,rows).receipts,row(m).receipts);
});

for(const receipts of [0,1200])test('new backed historical receipt '+receipts+' replaces the estimate, including a certified zero',()=>{
 const {s,rows}=activate(s=>{
  const r=history(s,10);r.receipts=receipts;r.receiptsEvidence=receipts===0?0:1;
  r.daysEvidence.costNullRows=0;r.daysEvidence.costNonzeroRows=r.collections;
  r.receiptZeroEvidence={...structuredClone(history(s,9).receiptZeroEvidence),year:2026,month:10,records:r.collections,
   nullRows:0,nonzeroRows:r.receiptsEvidence,zeroRows:r.collections-r.receiptsEvidence,collectionsUnique:true};
 });
 const r=row(10,rows);assert.equal(r.receipts,receipts);
 near(r.adjustments,calculateInventoryAdjustment(r.closing,r.opening,receipts,r.cost));
 const metric=facts(s.hybridFinancialPreparation,10).effectiveReceipts;
 assert.equal(metric.origin,'observed');assert.equal(metric.estimationMethod,undefined);
 assert.doesNotMatch(r.receiptsOrigin,/ESTIMADO POR CONCILIACIÓN/);
 assert.equal(row(11,rows).opening,row(10).closing);assert.equal(row(12,rows).closing,row(12).closing);
});

for(const [name,change] of [
 ['absent cost',s=>{s.generalInputs.sourcedCosts['2026-10'].value=null;}],
 ['FORECAST cost',s=>{facts(s.hybridFinancialPreparation,10).commercial.origin='FORECAST';}],
 ['incompatible commercial pair',s=>{facts(s.hybridFinancialPreparation,10).commercial.state='incompatible';}]
])test(name+' cannot invent a receipt',()=>{
 const s=structuredClone(inv.source);s.hybridFinancialPreparation=prepareHybridFinancialAvailability(original,s,inv.scopes,legacyGeneral);change(s);
 const rows=activateHybridGeneralCalendar(s,legacyGeneral);
 if(rows)assert.equal(row(10,rows).receipts,null);
});

test('a negative inferred receipt stays pending instead of becoming a fabricated movement',()=>{
 const {s,rows}=activate(s=>{history(s,9).closing=10000;history(s,10).opening=10000;});
 assert.equal(row(10,rows).receipts,null);assert.equal(row(10,rows).adjustments,null);
 assert.equal(facts(s.hybridFinancialPreparation,10).effectiveReceipts.estimationMethod,undefined);
});

for(const [name,change] of [
 ['duplicate stock month',s=>s.history.push(structuredClone(history(s,10)))],
 ['unknown stock',s=>history(s,10).daysEvidence.closingNullRows=1],
 ['incompatible stock continuity',s=>history(s,10).opening+=1],
 ['incompatible published revision',s=>history(s,10).daysEvidence.version='different']
])test(name+' cannot certify a reconciliation receipt and retains the original fallback',()=>{
 const {s,rows}=activate(change);if(rows){assert.equal(row(10,rows).receipts,row(10,legacyGeneral).receipts);
  assert.equal(facts(s.hybridFinancialPreparation,10).effectiveReceipts.estimationMethod,undefined);}
});

test('H1 is unchanged; H2 and annual totals are mixed, strict, and do not allocate the estimated receipt',()=>{
 for(const [period,expected] of [[1,5873.0194716306],[2,4324.24181165945],['year',10197.26128329005]]){
  const p=selectedScenarioInventory(original,general,{kind:'period',period});near(p.fields.receipts.value,expected);
  if(period!==1){assert.match(p.fields.receipts.description,/Acumulado mixto/);assert.match(p.fields.adjustments.description,/supuestos cero/);assert.equal(p.fields.receipts.partial,true);}
 }
 const b=scenarioInventoryBridge(original,10);near(b.general.receipts,1323.965775);near(b.compatibleGT.receipts,12.151288478);
 near(b.difference.receipts,1311.814486522);near(b.floatingResidual,0);assert.equal(b.partial,true);
 const s=structuredClone(original);s.inventory.scopes.find(p=>p.id==='general').months.find(p=>p.month===11).receipts=null;
 assert.equal(selectedScenarioInventory(s,general,{kind:'period',period:'year'}).fields.receipts.value,null);
});

test('monthly and total tooltips identify estimates even when the previous adjustment cell already contained zero',()=>{
 const grid=['receipts','adjustments'].map(id=>({id,label:id,kind:'calculated',unit:'MM CLP',cells:legacyGeneral.map(r=>({kind:'value',value:r[id],provenance:'old'})),
  semester:{rule:'sum',values:legacyGeneral.map(r=>({month:r.month,value:r[id]}))}}));
 const mapped=effectivePlanningRuntimeRows(original,general,grid);
 for(const r of mapped){assert.match(r.cells[9].tooltipExplanation,/ESTIMADO POR CONCILIACIÓN/);assert.equal(r.cells[9].availability,'partial');
  for(const p of [2,'year'])assert.match(r.periodCells[p].tooltipExplanation,/Acumulado mixto/);}
});

test('existing Apply, Discard and Restore cannot overwrite the reconciled historical month',()=>{
 const e=engine(),rejected=commit(e,general,'receipt-budget','100',10);assert(rejected.error);e.run({kind:'discard'});
 const edit=commit(e,type,'sales','100');assert.equal(edit.error,null);assert.equal(edit.canApply,true);
 const applied=e.run({kind:'apply',sources:prepared.session.sources});assert.equal(applied.error,null);
 assert.equal(applied.candidate.inventory.general[9].receipts,row(10).receipts);const held=applied.session.applied;
 assert.equal(commit(e,type,'sales','101').error,null);assert.equal(e.run({kind:'discard'}).session.applied,held);
 const restored=e.run({kind:'restore',cell:{key:'restore',scope:type,field:'sales',month:12}});assert.equal(restored.error,null);
 assert.equal(restored.candidate.inventory.general[9].receipts,row(10).receipts);
});

test('Current, TBX and omitted calendars cannot invoke the Hybrid estimate',()=>{
 const current=structuredClone(capture.original.inventory.source),before=JSON.stringify(current);
 assert.equal(activateHybridGeneralCalendar(current,capture.original.inventory.general),null);assert.equal(JSON.stringify(current),before);
 for(const model of ['current','tbx']){const s=structuredClone(inv.source);s.hybridFinancialPreparation.identity.model=model;
  const before=JSON.stringify(s);assert.equal(activateHybridGeneralCalendar(s,inv.general),null);assert.equal(JSON.stringify(s),before);}
});
