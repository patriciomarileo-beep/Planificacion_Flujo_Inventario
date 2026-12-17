import test from 'node:test';
import assert from 'node:assert/strict';
import {h,source,prepared,original,inv,legacyGeneral,ratios,engine,commit,point,general,gender,type,protectPending,registered,capture} from './planning-hybrid-financial-calendar.fixtures.mjs';
const {generalCoverageDays}=await import('./planning-coverage-adapter.ts');
const {generalProjectedGmroi}=await import('./general-projected-gmroi.ts');
const {hybridGeneralStocks,activateHybridGeneralCalendar}=await import('./planning-hybrid-financial-calendar.ts');
const {prepareHybridFinancialAvailability}=await import('./planning-hybrid-financial-preparation.ts');
const {calculatePlanningFinancialDays}=await import('./planning-financial-days.ts');
const {calculatePlanningCoverageDays}=await import('../../flujo-inventario/compartido/planning-coverage-days.ts');
const {generalAccountingGmroi}=await import('./general-historical-ratios.ts');
const {coverageBudgetMonths}=await import('./coverage-cost-horizon.ts');
const {scenarioInventoryBridge}=await import('./planning-scenario-inventory-periods.ts');
const {inventoryUnits:q}=await import('./inventory-distribution-money.ts');
const {effectivePlanningRuntimeRows}=await import('./planning-scenario-runtime-presentation.ts');
const {planningRuntimeOriginalSignature}=await import('./planning-scenario-runtime-identity.ts');
const prep=inv.source.hybridFinancialPreparation;
const row=(s,m)=>s.inventory.general.find(p=>p.month===m);
const flow=(s,scope,m=12)=>s.inventory.scopes.find(p=>JSON.stringify(p.scope)===JSON.stringify(scope)).months.find(p=>p.month===m);
const indicator=(s,id,period,scope=general)=>s.indicators.points.find(p=>p.id===id&&JSON.stringify(p.scope)===JSON.stringify(scope)&&JSON.stringify(p.period)===JSON.stringify(period));
const month=(s,id,m,scope)=>indicator(s,id,{kind:'month',month:m},scope);
const near=(a,b)=>assert(a!==null&&b!==null&&Math.abs(a-b)<1e-8,a+' != '+b);
const activeInput=()=>({...ratios(inv.general),hybridFinancialPreparation:structuredClone(prep)});
const grid=()=>['sales','margin','cost','opening','receipts','adjustments','closing','financial-days','coverage-days','gmroi','accounting-margin'].map(id=>{
 const values=legacyGeneral.map(p=>({month:p.month,value:id==='accounting-margin'?37:id in p?p[id]:null}));
 const rule=id==='opening'?'opening':id==='closing'?'closing':'sum';
 return {id,label:id,kind:'calculated',unit:'MM CLP',cells:values.map(p=>({kind:'value',value:p.value,provenance:'Existing General grid before dynamic cutoff'})),
  semester:{rule,values},periodCells:{}};
});

test('the validated anchor is activated at initialization with independent cuts and no manual edits',()=>{
 assert.equal(prep.publication.state,'dynamic-anchor-active');assert.equal(prep.publication.candidateApplied,true);
 assert.equal(prep.effectiveGeneralAnchorMonth,10);assert.deepEqual(prep.publication.blockers,[]);
 const g=prep.scopes.find(p=>p.scope.kind==='general');
 assert.deepEqual([g.lastCommercialRealMonth,g.lastHistoricalReceiptMonth,g.lastDirectStockMonth],[11,9,10]);
 assert.equal(original.version,0);assert.equal(prepared.session.draft,null);assert.equal(original.operations.length,0);
});

test('historical General balances, receipts, commercial values and adjustments before October remain unchanged',()=>{
 assert.deepEqual(inv.general.filter(m=>m.month<=9),legacyGeneral.filter(m=>m.month<=9));
 for(let m=1;m<=9;m++)for(const f of ['opening','receipts','cost','adjustments','closing','sales','margin'])
  assert.equal(row(original,m)[f],legacyGeneral[m-1][f],m+'/'+f);
 for(let m=1;m<=12;m++)for(const f of ['sales','cost','margin'])assert.equal(row(original,m)[f],legacyGeneral[m-1][f]);
});

test('October keeps its published closing and explicit estimated receipts with assumed zero adjustments',()=>{
 const r=row(original,10);near(r.closing,5230.231374);assert.equal(r.readOnly,true);
 near(r.receipts,1323.965775);assert.equal(r.adjustments,0);assert.match(r.receiptsOrigin,/ESTIMADO POR CONCILIACI/);
 assert.equal(flow(original,general,10).identity.state,'reconciled');
 assert.match(flow(original,general,10).provenance,/condicionado|Condicionado/);
 assert(!r.receiptEstimateMethod);
});

test('November and December reuse the same M2 receipts and commercial costs from the new opening',()=>{
 const expected={11:{opening:5230.231374,closing:5048.59436451945},12:{opening:5048.59436451945,closing:4695.720536139139}};
 for(const m of [11,12]){
  const r=row(original,m),old=legacyGeneral[m-1];
  near(r.opening,expected[m].opening);near(r.closing,expected[m].closing);
  assert.equal(r.receipts,old.receipts);assert.equal(r.cost,old.cost);assert.equal(r.adjustments,0);
  near(r.opening+r.receipts-r.cost,r.closing);assert.equal(r.opening,row(original,m-1).closing);
 }
 assert.equal(row(original,11).salesOrigin.includes('REAL'),true);
 assert.equal(row(original,12).salesOrigin.includes('FORECAST'),true);
});

test('all GT stocks and grants preserve their own cutoff, original budgets, and monetary conservation',()=>{
 assert.deepEqual(inv.distribution,h.d);
 for(const m of inv.distribution.months){
  assert.equal(q(m.assigned,9)+q(m.residual,9),q(m.budget,9));
  for(const r of m.rows)if(r.closing!==null){
   assert.equal(q(r.opening,9)+q(r.receipts,9)-q(r.cost,9),q(r.closing,9));
   const previous=m.month===10?h.s.study.reconstruction.rows.find(p=>p.month===9&&p.groupId===r.id).closing
    :inv.distribution.months.find(p=>p.month===m.month-1).rows.find(p=>p.id===r.id).closing;
   assert.equal(r.opening,previous);
  }
 }
 for(const scope of [gender,type])for(const m of [10,11,12]){
  const own=flow(original,scope,m);assert.notEqual(own.closing,row(original,m).closing);
  assert.equal(own.continuity.state==='pending',false);
 }
});

test('the reconciliation bridge exposes the difference without distributing the new General stock',()=>{
 const october=scenarioInventoryBridge(original,10);near(october.general.receipts,1323.965775);
 near(october.difference.receipts,1311.814486522);near(october.floatingResidual,0);
 assert.match(october.general.provenance,/no es una recepci.n REAL/);
 for(const m of [11,12]){
  const b=scenarioInventoryBridge(original,m);assert.equal(b.partial,true);assert(b.difference.closing>0);
  assert(b.excluded.length>0);near(b.floatingResidual,0);
 }
});

test('DF, coverage and accounting GMROI use the existing formulas with the validated independent stocks',()=>{
 const input=activeInput(),budget=coverageBudgetMonths(h.f.context,h.t.cacheVersion,h.budget);
 const future=[...inv.general.map(r=>({year:2026,month:r.month,closing:r.closing,cost:r.cost})),...budget.months.map(r=>({...r,closing:null}))];
 for(let m=1;m<=12;m++){
  near(month(original,'financial-days',m).value,calculatePlanningFinancialDays(inv.general,2026,m).value);
  near(month(original,'coverage-days',m).value,calculatePlanningCoverageDays(future,2026,m).value);
  near(month(original,'gmroi',m).value,generalAccountingGmroi(inv.general,source.indicators.accounting,2026,m).value);
 }
 near(month(original,'financial-days',11).value,166.14138072974322);
 near(month(original,'coverage-days',11).value,159.14125711575792);
 near(month(original,'gmroi',11).value,2.114815141978774);
 near(month(original,'gmroi',12).value,2.1445288997069856);
 assert.equal(hybridGeneralStocks(input)[9].closing,row(original,10).closing);
});

test('period indicators use June and December, not averages of the monthly ratios',()=>{
 for(const id of ['financial-days','coverage-days','gmroi'])for(const [period,end] of [[1,6],[2,12],['year',12]])
  assert.equal(indicator(original,id,{kind:'period',period}).value,month(original,id,end).value);
});

test('missing future costs affect coverage only; unknown October receipts never invalidate its stock or accounting GMROI',()=>{
 const input=activeInput(),b=structuredClone(input.budget);b.rows.find(p=>p.year===2027&&p.month===1).costCandidate=null;
 const missing={...input,budget:b},coverage=generalCoverageDays(missing),gmroi=generalProjectedGmroi(missing,undefined,undefined,'hybrid');
 assert.equal(coverage[9].indicator.value,null);assert.equal(coverage[9].indicator.closing,row(original,10).closing);
 assert.notEqual(gmroi[9].indicator.value,null);assert.notEqual(gmroi[11].indicator.value,null);
});

test('missing accounting evidence remains pending without blocking coverage or financial days',()=>{
 const input=activeInput();input.accounting=structuredClone(input.accounting);
 input.accounting.months=input.accounting.months.filter(p=>p.month!==11);
 const gmroi=generalProjectedGmroi(input,undefined,undefined,'hybrid');
 assert.equal(gmroi[10].indicator.value,null);assert.equal(gmroi[11].indicator.value,null);
 assert.notEqual(generalCoverageDays(input)[10].indicator.value,null);
 assert.notEqual(calculatePlanningFinancialDays(input.rows,2026,11).value,null);
});

test('changed closing, financial revision and context cannot retain a validated dynamic stock',()=>{
 for(const change of [i=>i.rows[9].closing+=1,i=>i.hybridFinancialPreparation.revisions.financial='2026-01-01T00:00:00Z',
  i=>i.hybridFinancialPreparation.context.brand='OTHER',i=>i.hybridFinancialPreparation.revisions.commercial='other']){
  const input=activeInput();input.rows=structuredClone(input.rows);change(input);
  assert.equal(generalCoverageDays(input)[10].indicator.value,null);
  assert.equal(generalProjectedGmroi(input,undefined,undefined,'hybrid')[10].indicator.value,null);
 }
});

test('a newly incompatible projected cost remains pending instead of borrowing another cost or stock',()=>{
 const input=activeInput();input.commercial=structuredClone(input.commercial);
 for(const s of input.commercial.scenarios)for(const m of s.months.filter(m=>m.month===12)){m.cost=null;m.realCost=null;m.nullCostRecords=m.records;}
 assert.equal(generalCoverageDays(input)[11].indicator.closing,null);
 assert.equal(generalProjectedGmroi(input,undefined,undefined,'hybrid')[11].indicator.value,null);
});

test('a candidate causing a new negative future stock is not activated',()=>{
 const s=structuredClone(inv.source);s.hybridFinancialPreparation=prepareHybridFinancialAvailability(original,s,inv.scopes,legacyGeneral);
 s.generalInputs.sourcedCosts['2026-12'].value=100000;
 const before=structuredClone(s.generalInputs),result=activateHybridGeneralCalendar(s,legacyGeneral);
 assert.equal(result,null);assert.equal(s.hybridFinancialPreparation.publication.candidateApplied,false);
 assert(s.hybridFinancialPreparation.publication.blockers.some(p=>p.code==='financial-cut-incompatible'));
 assert.deepEqual(s.generalInputs,before);
});

test('Current and omitted-calendar consumers retain their complete previous outputs',()=>{
 const legacy=ratios(legacyGeneral),coverage=generalCoverageDays(legacy),gmroi=generalProjectedGmroi(legacy);
 assert.deepEqual(generalCoverageDays({...legacy,hybridFinancialPreparation:undefined}),coverage);
 assert.deepEqual(generalProjectedGmroi(legacy,undefined,undefined,'current'),gmroi);
 const current=capture.original;assert.equal(current.inventory.source.hybridFinancialPreparation,undefined);
 assert.equal(activateHybridGeneralCalendar(structuredClone(current.inventory.source),current.inventory.general),null);
});

test('General version-zero presentation consumes the dynamic original, including pending October and period totals',async()=>{
 const raw=grid(),mapped=effectivePlanningRuntimeRows(original,general,raw);
 for(const id of ['opening','receipts','cost','adjustments','closing'])for(let m=1;m<=12;m++)
  assert.equal(mapped.find(p=>p.id===id).cells[m-1].value,row(original,m)[id]);
 for(const id of ['financial-days','coverage-days','gmroi'])for(let m=1;m<=12;m++)
  assert.equal(mapped.find(p=>p.id===id).cells[m-1].value,month(original,id,m).value);
 assert.equal(mapped.find(p=>p.id==='accounting-margin').cells[9].value,raw.find(p=>p.id==='accounting-margin').cells[9].value);
 near(mapped.find(p=>p.id==='closing').periodCells.year.value,row(original,12).closing);
 near(mapped.find(p=>p.id==='receipts').periodCells[2].value,4324.24181165945);
 const {registry,entry}=await registered();const remembered=registry.rememberGeneral(entry,raw,null);
 for(const r of mapped){const actual=remembered.rows.find(p=>p.id===r.id);assert.deepEqual(actual.cells.map(c=>c.value),r.cells.map(c=>c.value));}
 registry.dispose();
});

for(const [scope,targets] of [[type,[gender,general]],[gender,[type,general]],[general,[gender,type]]])
test('existing editor communication '+scope.kind+' -> '+targets.map(p=>p.kind).join(' and ')+', Apply, discard and restore',()=>{
 const e=engine();if(scope.kind!=='type')protectPending(e,scope);
 const r=commit(e,scope,'sales',(point(original,scope).sales+1).toFixed(9));
 assert.equal(r.error,null);assert.equal(r.canApply,true);
 for(const target of targets)assert.notEqual(point(r.candidate,target).sales,point(original,target).sales);
 for(const m of [1,8,9,10])for(const f of ['opening','receipts','adjustments','closing'])assert.equal(row(r.candidate,m)[f],row(original,m)[f]);
 const applied=e.run({kind:'apply',sources:prepared.session.sources});assert.equal(applied.error,null);
 assert.equal(applied.session.applied.version,1);const checkpoint=applied.session.applied;
 const next=commit(e,scope,'sales',(point(original,scope).sales+2).toFixed(9));assert.equal(next.error,null);
 const discarded=e.run({kind:'discard'});assert.equal(discarded.session.applied,checkpoint);assert.equal(discarded.session.draft,null);
 const restored=e.run({kind:'restore',cell:{key:'restore',scope,field:'sales',month:12}});
 assert.equal(restored.error,null);assert.equal(restored.canApply,true);
 near(point(restored.candidate,scope).sales,point(original,scope).sales);
 assert.equal(restored.session.applied,checkpoint);
});

test('the existing manual margin and receipt operations keep dynamic General accounting coherent',()=>{
 const e=engine();const margin=commit(e,type,'margin','50');assert.equal(margin.error,null);assert.equal(margin.canApply,true);
 const receipt=commit(e,type,'receipt-assignment','100');assert.equal(receipt.error,null);assert.equal(receipt.canApply,true);
 const applied=e.run({kind:'apply',sources:prepared.session.sources});assert.equal(applied.error,null);
 assert.equal(row(applied.candidate,10).receipts,row(original,10).receipts);assert.equal(row(applied.candidate,10).adjustments,0);
 assert.notEqual(month(applied.candidate,'gmroi',12).value,null);
 assert.equal(flow(applied.candidate,type).receipts,100);
});

test('a General receipt budget follows its new opening without modifying historical October or GT historical stocks',()=>{
 const e=engine(),budget=Number(inv.distribution.months.find(m=>m.month===12).budget);
 const r=commit(e,general,'receipt-budget',(budget+1).toFixed(9));assert.equal(r.error,null);assert.equal(r.canApply,true);
 near(row(r.candidate,12).closing,row(original,12).closing+1);
 const applied=e.run({kind:'apply',sources:prepared.session.sources});assert.equal(applied.error,null);
 assert.equal(row(applied.candidate,11).opening,row(original,10).closing);
 assert.equal(row(applied.candidate,10).receipts,row(original,10).receipts);
});

test('legitimate incomplete SLIP ON restrictions remain visible, and rejection preserves the applied checkpoint',()=>{
 const e=engine(),valid=commit(e,type,'sales','100');assert.equal(valid.error,null);
 const applied=e.run({kind:'apply',sources:prepared.session.sources});assert.equal(applied.error,null);
 const before=applied.session.applied;
 const invalid=commit(e,gender,'sales',(point(original,gender).sales+1).toFixed(9));
 assert.match(invalid.error,/incompleta|incompatible|pendiente/);assert.equal(invalid.canApply,false);
 assert.equal(invalid.session.applied,before);
});

test('protected historical October and over-budget receipt requests are rejected without replacing valid prior state',()=>{
 const e=engine(),held=e.getSession().applied;
 assert(commit(e,general,'receipt-budget','100',10).error);e.run({kind:'discard'});
 assert(commit(e,type,'receipt-assignment','999999999').error);
 assert.equal(e.getSession().applied,held);
});

test('repeated General / MUJER / BOTIN navigation and lease-only renewal preserve the original and applied session',async()=>{
 const {registry,entry,editor,builds}=await registered(),e=editor();
 const cell={key:'BOTIN-sales',scope:type,field:'sales',month:12};
 e.text(cell,'100','original');assert.equal(await e.commit(cell),true,e.snapshot().error);
 assert.equal(await e.apply(),true,e.snapshot().error);const session=entry.session,checkpoint=session.applied;
 const filters=scope=>({...h.f.context,collection:h.f.all,gender:scope.kind==='general'?h.f.all:JSON.stringify(scope.gender),
  type:scope.kind==='type'?JSON.stringify(scope.type):h.f.all});
 for(let n=0;n<8;n++)for(const scope of [gender,type,gender]){
  const view=registry.read(entry,filters(scope));assert(view.rows.length);assert.equal(entry.session,session);
 }
 const payload={snapshot:h.s,catalog:h.f.catalog},changed=structuredClone(payload);
 for(const v of Object.values(changed.snapshot.sources))v.jobId='renewed';
 changed.snapshot.checkedAt=new Date(h.f.now+1000).toISOString();changed.snapshot.expiresAt=new Date(h.f.now+301000).toISOString();
 assert.equal(planningRuntimeOriginalSignature(payload),planningRuntimeOriginalSignature(changed));
 assert.equal(entry.session.applied,checkpoint);assert.equal(builds(),1);registry.dispose();
});
