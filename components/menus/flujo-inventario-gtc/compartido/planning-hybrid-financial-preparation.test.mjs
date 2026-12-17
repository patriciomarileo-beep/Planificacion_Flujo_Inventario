import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {hybridIndicatorsFixture} from './planning-hybrid-indicators.fixtures.mjs';
import {runtimeSource,capture} from './planning-hybrid-stocks.fixtures.mjs';
const {preparePlanningRuntime}=await import('./planning-scenario-runtime.ts');
const {prepareHybridFinancialAvailability:prepare}=await import('./planning-hybrid-financial-preparation.ts');
const {selectV2CommercialMonths}=await import('../../../../lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales-v2.ts');
const {generalCoverageDays}=await import('./planning-coverage-adapter.ts');
const {generalProjectedGmroi}=await import('./general-projected-gmroi.ts');
const {simulateInventory}=await import('./projection-model.ts');
const {scenarioYearMonths}=await import('./scenario-year.ts');
const {v2CommercialValues}=await import('../../../../lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales-v2.ts');
const {automaticFinancialContext}=await import('./automatic-financial-context.ts');
const read=n=>JSON.parse(readFileSync(new URL(n,import.meta.url),'utf8'));
const p=await runtimeSource(),h=await hybridIndicatorsFixture(),adapter=h.adapter();
const revisions={...p.source.input.revisions,snapshot:h.s.revision,commercial:h.c.revision,toolbox:h.t.cacheVersion};
const source={...p.source,
 input:{...p.source.input,totals:h.t,businesses:read('./hybrid-monthly-toolbox.fixture.json').detail,commercial:h.c,revisions,expectedRevisions:revisions,readScope:s=>adapter.read(s)},
 inventory:{...p.source.inventory,snapshot:h.s},
 indicators:{...p.source.indicators,reference:null,accounting:read('./hybrid-general-accounting.fixture.json').accounting,budget:h.budget},
 generalMonths:selectV2CommercialMonths(h.t,h.f.context).map(x=>({month:x.month,sales:x.sales,cost:x.cost})),adapter};
const prepared=await preparePlanningRuntime(source),original=prepared.session.original,inv=original.inventory;
const result=prepare(original,inv.source,inv.scopes,inv.general);
const general=r=>r.scopes.find(s=>s.scope.kind==='general');
const point=(r,m)=>general(r).months.find(p=>p.month===m);
const history=(s,m)=>s.history.find(p=>p.year===2026&&p.month===m);
const copy=()=>({o:structuredClone(original),s:structuredClone(inv.source),scopes:structuredClone(inv.scopes),g:structuredClone(inv.general)});
const calculate=({o,s,scopes,g})=>prepare(o,s,scopes,g);
const near=(a,b)=>assert.ok(a!==null&&Math.abs(a-b)<1e-9,a+' != '+b);

test('three independent source cuts are captured at original initialization',()=>{
 assert.deepEqual([general(result).lastCommercialRealMonth,general(result).lastHistoricalReceiptMonth,general(result).lastDirectStockMonth],[11,9,10]);
 assert.equal(result.identity.model,'hybrid');assert.equal(result.context.brand,h.f.context.brand);
 assert.deepEqual(result.revisions,{history:source.inventory.historyVersion,financial:h.s.sources.financial.version,
  commercial:h.t.cacheVersion,receipts:h.s.hybridReceipts.source.table.revision,stock:h.s.hybridStocks.source.table.revision});
 assert(Object.isFrozen(inv.source.hybridFinancialPreparation));assert.equal(result.effectiveGeneralAnchorMonth,10);
});

test('published October stock is a conditioned candidate, not a certified or applied movement',()=>{
 const anchor=result.proposedGeneralAnchor;
 assert.equal(anchor.month,10);near(anchor.closing,5230.231374);
 assert.deepEqual(anchor.nextOpening,{year:2026,month:11,value:anchor.closing});
 assert.equal(anchor.table,h.s.sources.financial.table);assert.equal(anchor.records,24);
 assert.equal(anchor.financialCertification,'pending');assert.equal(anchor.condition,'published-compatible-candidate');
 assert.equal(result.publication.candidateApplied,false);assert.equal(result.publication.state,'original-retained');
 assert.deepEqual(result.publication.blockers,[]);
});

test('REAL sales, costs and margins through November are identical to existing General selection',()=>{
 const selected=selectV2CommercialMonths(h.t,h.f.context);
 for(const decision of selected){const p=point(result,decision.month).commercial;
  assert.equal(p.sales,decision.sales);assert.equal(p.cost,decision.cost);assert.equal(p.origin,decision.origin);
  assert.equal(p.margin,original.commerce.months.find(m=>m.month===decision.month).general.marginPercent);
 }
 assert.equal(point(result,12).commercial.origin,'FORECAST');
});

test('October financial skeleton is not a backed zero receipt, and September stays historical',()=>{
 const actual=history(inv.source,10);assert.equal(actual.receipts,0);
 assert.equal(point(result,10).historicalReceipts.value,null);
 assert.equal(point(result,10).historicalReceipts.state,'incompatible');
 near(point(result,9).historicalReceipts.value,history(inv.source,9).receipts);
 assert.equal(point(result,11).historicalReceipts.value,null);
 assert.equal(point(result,4).historicalReceipts.value,0);
 assert.equal(point(result,4).historicalReceipts.state,'available');
});

test('a known closing does not produce observed October receipts or adjustments',()=>{
 assert.equal(point(result,10).historicalReceipts.value,null);
 assert.equal('adjustments' in result.proposedGeneralAnchor,false);
 assert.equal('proposedGeneralRows' in result,false); // no new trajectory or forecasting stage is activated
 assert.equal(inv.general.find(p=>p.month===10).receipts,inv.originals.general.find(p=>p.month===10).receipts);
 assert.equal(inv.recalculations,0);assert.equal(original.operations.length,0);assert.equal(original.version,0);
 assert.equal(prepared.session.draft,null);
});

test('financial results, lower levels and the original distribution are unchanged',()=>{
 assert.deepEqual(inv.general,inv.originals.general);assert.deepEqual(inv.scopes,inv.originals.scopes);
 assert.deepEqual(inv.distribution,inv.originals.distribution);
 assert.deepEqual(inv.distribution,h.d);
 for(const scope of result.scopes.filter(s=>s.scope.kind!=='general')){
  const existing=inv.scopes.find(s=>s.id===scope.id);
  for(const m of scope.months){const own=existing.months.find(p=>p.month===m.month);
   assert.equal(m.effectiveOpening.value,own.opening);assert.equal(m.effectiveClosing.value,own.closing);
   assert.equal(m.effectiveReceipts.value,own.receipts);
  }
 }
 for(const scope of [ {kind:'gender',gender:'MUJER'}, {kind:'type',gender:'MUJER',type:'BOTIN'} ]){
  const selected=result.scopes.find(p=>JSON.stringify(p.scope)===JSON.stringify(scope));assert(selected);
  assert.equal(selected.lastDirectStockMonth,8);assert.notEqual(selected.months[0].directStock.value,null);
  assert.equal(selected.months[8].directStock.value,null);
 }
});

test('Current originals do not enter the Hybrid preparation and remain byte-identical',()=>{
 const o=capture.original,s=o.inventory.source,bytes=JSON.stringify(o);
 assert.equal(prepare(o,s,o.inventory.scopes,o.inventory.general),null);
 assert.equal(Object.hasOwn(s,'hybridFinancialPreparation'),false);assert.equal(JSON.stringify(o),bytes);
 const old=copy();delete old.s.snapshot.hybridStocks;assert.equal(calculate(old),null);
});

test('acquisition job IDs and freshness timestamps do not become financial identity',()=>{
 const c=copy();
 for(const s of Object.values(c.s.snapshot.sources)){s.jobId='another-reader-job';s.processedBytes='999';s.billedBytes='999';}
 c.s.snapshot.checkedAt=new Date(h.f.now-1000).toISOString();c.s.snapshot.expiresAt=new Date(h.f.now+60000).toISOString();
 for(const proof of [c.s.snapshot.hybridReceipts,c.s.snapshot.hybridStocks]){
  proof.source.table.jobId='another-job';proof.source.table.fetchedAt='2026-12-12T13:00:00Z';
 }
 assert.deepEqual(calculate(c),result);
});

for(const [name,change] of [
 ['another permission scope',c=>c.s.snapshot.hybridStocks.source.identity.permissionScope='other'],
 ['another model',c=>c.s.snapshot.hybridStocks.source.identity.model='tbx'],
 ['another stock context',c=>c.s.snapshot.hybridStocks.source.context.brand='another-brand'],
 ['another receipt year',c=>c.s.snapshot.hybridReceipts.source.context.year=2025],
 ['financial revision mismatch',c=>c.s.anchor.sourceModifiedAt='2026-01-01T00:00:00Z']
])test(name+' is rejected without altering originals',()=>{
 const c=copy();change(c);const before=JSON.stringify(c);assert.throws(()=>calculate(c));assert.equal(JSON.stringify(c),before);
});

for(const [name,change] of [
 ['duplicate month',s=>s.history.push(structuredClone(history(s,10)))],
 ['duplicate collections',s=>history(s,10).daysEvidence.collectionsUnique=false],
 ['incomplete collections',s=>history(s,10).daysEvidence.segmentsComplete=false],
 ['null published stock',s=>history(s,10).daysEvidence.closingNullRows=1],
 ['foreign row revision',s=>history(s,10).daysEvidence.version='different'],
 ['foreign row context',s=>history(s,10).financialDays.scopes=['another/brand']],
 ['broken opening continuity',s=>history(s,10).opening+=1],
 ['negative closing incompatible with engine',s=>history(s,10).closing=-1],
 ['invalid monetary amount',s=>history(s,10).closing=Number.NaN]
])test(name+' cannot promote the October closing',()=>{
 const c=copy();change(c.s);const r=calculate(c);assert.equal(r.proposedGeneralAnchor.month,9);
 assert.equal(point(r,10).directStock.value,null);
});

test('a financial amount change is retained as a different candidate even under a wrongly unchanged revision',()=>{
 const c=copy();history(c.s,10).closing+=1;
 const r=calculate(c);assert.notDeepEqual(r,result);
 assert.equal(r.proposedGeneralAnchor.closing,result.proposedGeneralAnchor.closing+1);
 assert.equal(r.publication.candidateApplied,false);
});

test('a new financial revision must be consistent in all row evidence and is part of the preparation',()=>{
 const c=copy(),revision='2026-12-11T10:00:00.000Z';
 c.s.anchor.sourceModifiedAt=revision;c.s.snapshot.sources.financial.version=revision;
 for(const row of c.s.history){
  if(row.daysEvidence)row.daysEvidence.version=String(Date.parse(revision));
  if(row.receiptZeroEvidence)row.receiptZeroEvidence.version=String(Date.parse(revision));
 }
 const r=calculate(c);assert.equal(r.revisions.financial,revision);assert.equal(r.proposedGeneralAnchor.revision,revision);
 assert.notDeepEqual(r,result);
});

test('new valid data advances the candidate dynamically without a fixed month',()=>{
 const c=copy(),oct=history(c.s,10),nov=history(c.s,11);
 Object.assign(nov,structuredClone(oct),{month:11,opening:oct.closing,closing:oct.closing+10});
 nov.receiptZeroEvidence.month=11;
 const r=calculate(c);assert.equal(r.proposedGeneralAnchor.month,11);
 assert.equal(r.proposedGeneralAnchor.nextOpening.month,12);
 assert.equal(general(r).lastDirectStockMonth,11);
});

test('preparation does not select a brand, class or year literal',()=>{
 const c=copy(),brand='SYNTHETIC',className='EXAMPLE';
 c.o.identity.brand=brand;c.o.identity.className=className;
 for(const s of [c.s.snapshot,c.s.snapshot.hybridReceipts.source.context,c.s.snapshot.hybridStocks.source.context,c.o.originals.totals])Object.assign(s,{brand,className});
 for(const row of c.s.history)if(row.financialDays)row.financialDays.scopes=[brand+'/'+className];
 const r=calculate(c);assert.equal(r.context.brand,brand);assert.equal(r.context.className,className);
 assert.equal(r.proposedGeneralAnchor.month,10);assert(r.proposedGeneralAnchor);
 const code=readFileSync(new URL('./planning-hybrid-financial-preparation.ts',import.meta.url),'utf8');
 assert.doesNotMatch(code,/CATERPILLAR|CALZADO|2026|month\s*===?\s*(9|10|11)|\[10,\s*11,\s*12\]/);
});

test('null receipts, unbacked zeros and genuine absences remain distinct',()=>{
 const c=copy(),j=history(c.s,1);j.receipts=null;j.receiptZeroEvidence.nullRows=1;
 let r=calculate(c);assert.equal(point(r,1).historicalReceipts.state,'null');assert.equal(point(r,1).historicalReceipts.value,null);
 const j2=history(c.s,2);j2.receipts=0;j2.receiptZeroEvidence.nonzeroRows=0;j2.receiptZeroEvidence.zeroRows=j2.collections;j2.receiptsEvidence=0;
 j2.daysEvidence.costNonzeroRows=0;
 r=calculate(c);assert.equal(point(r,2).historicalReceipts.value,null);
 c.s.history=c.s.history.filter(row=>!(row.year===2026&&row.month===3));
 r=calculate(c);assert.equal(point(r,3).historicalReceipts.state,'absent');
});

test('missing detailed stock is not turned into zero or a complete cohort',()=>{
 const c=copy(),proof=c.s.snapshot.hybridStocks,botin=proof.decisions.find(p=>p.year===2026&&p.month===1&&p.groupId==='["MUJER","BOTIN"]');
 botin.direct=null;botin.availability='null';
 const r=calculate(c),type=r.scopes.find(p=>p.scope.kind==='type'&&p.scope.gender==='MUJER'&&p.scope.type==='BOTIN');
 assert.equal(type.months[0].directStock.value,null);assert.equal(type.months[0].directStock.state,'null');
 assert.notEqual(general(r).months[0].directStock.value,null);
});

test('legacy ratios reject a half-migrated cut while validated Hybrid calendar enables the new anchor',()=>{
 const sourced=v2CommercialValues(h.t,h.f.context),anchor=result.proposedGeneralAnchor;
 const simulation=simulateInventory({...inv.source.generalContext,base:history(inv.source,anchor.month)},{
  ...structuredClone(inv.source.generalInputs),startAfter:{year:2026,month:anchor.month}});
 const rows=scenarioYearMonths(simulation.months,inv.source.history,2026,sourced.sales,sourced.costs,sourced.margins,true)
  .map(p=>p.month===anchor.month?{...p,receipts:null,adjustments:null}:p);
 const inputs={scope:h.f.context,rows,history:inv.source.history,commercial:h.t,accounting:source.indicators.accounting,budget:h.budget};
 const legacy=simulateInventory(automaticFinancialContext(inv.source.history,2026),{...structuredClone(inv.source.generalInputs),startAfter:{year:2026,month:9}});
 const baseline={...inputs,rows:scenarioYearMonths(legacy.months,inv.source.history,2026,sourced.sales,sourced.costs,sourced.margins,true)};
 assert.notEqual(generalCoverageDays(baseline).find(p=>p.month===11).indicator.value,null);
 assert.notEqual(generalProjectedGmroi(baseline,undefined,undefined,'hybrid').find(p=>p.month===11).indicator.value,null);
 assert.equal(generalCoverageDays(inputs).find(p=>p.month===11).indicator.value,null);
 assert.equal(generalProjectedGmroi(inputs,undefined,undefined,'hybrid').find(p=>p.month===11).indicator.value,null);
 const dynamic={...inputs,hybridFinancialPreparation:inv.source.hybridFinancialPreparation};
 assert.notEqual(generalCoverageDays(dynamic).find(p=>p.month===11).indicator.value,null);
 assert.notEqual(generalProjectedGmroi(dynamic,undefined,undefined,'hybrid').find(p=>p.month===11).indicator.value,null);
 assert.equal(result.publication.candidateApplied,false);
 assert.deepEqual(inv.general,inv.originals.general);
});
