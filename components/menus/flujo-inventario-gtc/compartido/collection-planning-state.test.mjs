import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
registerHooks({ resolve(specifier, context, next) {
  try { return next(specifier, context); } catch (error) {
    if (specifier.startsWith('.') && context.parentURL) {
      const url = new URL(specifier + '.ts', context.parentURL);
      if (existsSync(url)) return { url: url.href, shortCircuit: true };
    }
    throw error;
  }
} });
const { prepareCollectionPlanningSource: prepare } = await import('./planning-source-adapter.ts');
const { buildAllocationPoints } = await import('./gtc-allocation-model.ts');
const { gtcHistoryKey } = await import('./gtc-history-model.ts');
const { GTC_ALL } = await import('../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog.ts');
const { simulateInventory } = await import('./projection-model.ts');
const { collectionPlanningReducer: reduce, collectionAssumptions, collectionEngineInputs, EMPTY_COLLECTION_DRAFT,
  canEditCollectionTotal } = await import('./collection-planning-state.ts');
const names = ['ECOMMERCE', 'MARKETPLACE'];
function fixture() {
  const scope = { brand: 'CATERPILLAR', className: 'CALZADO', year: 2027,
    collection: '"INVIERNO-2027"', gender: GTC_ALL, type: GTC_ALL };
  const filters = { ...scope, year: 2026, collection: '"INVIERNO-2026"' };
  const history = { source: 'bigquery', kind: 'participaciones', table: 'fixture.commercial', filters,
    sourceModifiedAt: '2026-11-15T00:00:00.000Z', snapshotTime: '2026-11-15T00:00:00.000Z',
    fetchedAt: '2026-11-15T00:00:00.000Z', expiresAt: '2099-01-01T00:00:00.000Z', estimatedBytes: 1, billedBytes: 1,
    points: buildAllocationPoints(filters, Array.from({length:12}, (_,i) => names.flatMap(business => [
      { year: 2026, month: i+1, business, selected: true, sales: 25e6, records: 1, invalidSales: 0 },
      { year: 2026, month: i+1, business, selected: false, sales: 75e6, records: 1, invalidSales: 0 },
    ])).flat()) };
  const aggregate = { brand: scope.brand, className: scope.className, year: scope.year, ready: true, error: null,
    origin: 'Financial fixture', sourceVersion: 'v1', scenario: '2027_E', hasLocalEdits: false,
    rows: Array.from({ length: 12 }, (_,i) => ({ year: 2027, month: i+1, sales: 200, cost: 100,
      opening: 4972.26, receipts: 888, closing: 999 })),
    businesses: Object.fromEntries(Array.from({length:12}, (_,i) => ['2027-'+(i+1),
      names.map(name => ({name, sales:100, margin:50, cost:50}))])) };
  return {scope, aggregate, participations:history,
    mappings:names.map(name => ({financialBusiness:name,historicalBusiness:name,evidence:'Test mapping'})),
    quality:{targetKey:gtcHistoryKey(scope),referenceKey:gtcHistoryKey(filters),sourceVersion:history.sourceModifiedAt,
      comparable:true,comparisonReason:'Test comparison',includesUnclassified:true}};
}
function harness(input=fixture()) {
  let plans={};
  const dispatch = action => { plans=reduce(plans,{scope:input.scope,...action}); };
  const draft=()=>plans[gtcHistoryKey(input.scope)]??EMPTY_COLLECTION_DRAFT;
  const prepared=()=>prepare({...input,adopted:collectionAssumptions(input.scope,draft())});
  const bridge=()=>collectionEngineInputs(prepared(),draft());
  const simulate=()=>{const b=bridge();return simulateInventory(b.context,b.inputs);};
  const business=(name,field,raw,month=1)=>dispatch({type:'business',period:'2027-'+month,name,field,raw,names});
  return {input,dispatch,draft,prepared,bridge,simulate,business,plans:()=>plans};
}
function complete(h) {
  h.dispatch({type:'opening',raw:'100'});
  h.dispatch({type:'zero-adjustments',enabled:true});
  h.dispatch({type:'receipt',period:'2027-1',raw:'40'});
  h.business(names[0],'sales','60');h.business(names[0],'margin','50');
  h.business(names[1],'sales','0');h.business(names[1],'margin','50');
}
test('proposals do not enter the ordinary engine until explicit adoption',()=>{
  const h=harness();assert.equal(h.prepared().months[0].businesses[0].proposal.sales.value,25);
  assert.equal(h.simulate().months[0].sales,null);
  assert.equal(h.prepared().opening.value,null);
  assert.equal(h.prepared().months[0].receipts.value,null);
  h.dispatch({type:'adopt',prepared:h.prepared(),months:[1]});
  const jan=h.simulate().months[0];assert.equal(jan.sales,50);assert.equal(jan.cost,25);assert.equal(jan.closing,null);
  const b=h.bridge();assert.equal(b.context.base,null);assert.equal(b.inputs.savedMonths,undefined);
  assert.equal(b.inputs.localPlan,undefined);
});
test('ordinary engine retains the original 100 + 40 - 30 = 110 calculation and carry',()=>{
  const h=harness();complete(h);const rows=h.simulate().months;
  assert.equal(rows.length,12);assert.equal(rows[0].sales,60);assert.equal(rows[0].cost,30);
  assert.equal(rows[0].closing,110);assert.equal(rows[1].opening,110);assert.equal(rows[1].closing,null);
  assert.match(rows[1].missing.join(' '), /ingresos/i);
});
test('explicit zero is distinct from empty or absent input and can be cleared',()=>{
  const h=harness();complete(h);
  h.dispatch({type:'opening',raw:'0'});assert.equal(h.prepared().opening.value,0);
  h.dispatch({type:'opening',raw:''});assert.equal(h.prepared().opening.value,null);
  h.dispatch({type:'receipt',period:'2027-1',raw:'0'});assert.equal(h.prepared().months[0].receipts.value,0);
  h.dispatch({type:'receipt',period:'2027-1',raw:''});assert.equal(h.prepared().months[0].receipts.value,null);
  h.dispatch({type:'zero-adjustments',enabled:false});assert.equal(h.bridge().inputs.adjustments['2027-1'],null);
});
test('partial businesses remain pending totals and cannot trigger proportional or equal allocations',()=>{
  const h=harness();h.business(names[0],'sales','60');h.business(names[0],'margin','50');
  assert.equal(h.simulate().months[0].sales,null);assert.equal(h.simulate().months[0].cost,null);
  assert.equal(canEditCollectionTotal(h.bridge().businessMonths['2027-1'],'sales'),false);
  const before=h.plans();h.dispatch({type:'total',period:'2027-1',field:'sales',raw:'200',names});
  assert.equal(h.plans(),before);assert.equal(h.prepared().months[0].businesses[1].sales.value,null);
});
test('proportional total edits reuse business rules and restoration returns to adopted values',()=>{
  const h=harness();h.dispatch({type:'adopt',prepared:h.prepared(),months:[1]});
  h.dispatch({type:'total',period:'2027-1',field:'sales',raw:'120',names});
  assert.deepEqual(h.bridge().businessMonths['2027-1'].map(row=>row.sales),[60,60]);
  assert.equal(h.simulate().months[0].cost,60);
  h.dispatch({type:'reset-month',period:'2027-1'});
  assert.deepEqual(h.bridge().businessMonths['2027-1'].map(row=>row.sales),[25,25]);
  assert.equal(h.bridge().inputs.receipts['2027-1'],null);
});
test('manual costs retain priority until the next sale or margin edit, exactly as the original rules',()=>{
  const h=harness();complete(h);h.business(names[0],'cost','20');
  assert.equal(h.simulate().months[0].cost,20);assert.equal(h.simulate().months[0].closing,120);
  h.business(names[0],'margin','50');assert.equal(h.simulate().months[0].cost,30);
  h.business(names[0],'cost','80');assert.equal(h.simulate().months[0].closing,60);
  h.business(names[0],'sales','60');assert.equal(h.simulate().months[0].cost,80);
});
test('adoption preserves manual decisions including explicit empty values and provenance',()=>{
  const h=harness();h.business(names[0],'sales','');h.business(names[1],'sales','99');
  h.dispatch({type:'adopt',prepared:h.prepared(),months:[1]});
  assert.equal(h.prepared().months[0].businesses[0].sales.value,null);
  assert.equal(h.prepared().months[0].businesses[0].sales.status,'manual');
  assert.equal(h.prepared().months[0].businesses[1].sales.value,99);
  assert.equal(h.prepared().months[0].businesses[1].margin.status,'adoptado');
  assert.equal(h.prepared().months[0].businesses[1].margin.reference.source,'fixture.commercial');
});
test('repeated adoption does not overwrite adopted assumptions after reference changes',()=>{
  const h=harness();h.dispatch({type:'adopt',prepared:h.prepared(),months:[1]});
  h.input.aggregate.businesses['2027-1'][0].sales=140;h.input.aggregate.rows[0].sales=240;
  h.dispatch({type:'adopt',prepared:h.prepared(),months:[1]});
  assert.equal(h.prepared().months[0].businesses[0].sales.value,25);
});
test('unverified correspondence and September quality warning block proposals, not manual planning',()=>{
  const input=fixture();input.mappings=[];const h=harness(input);
  h.dispatch({type:'adopt',prepared:h.prepared(),months:[1]});
  assert.equal(h.prepared().months[0].businesses[0].sales.value,null);
  assert.equal(h.prepared().months[8].businesses[0].proposal.sales.value,null);
  complete(h);assert.equal(h.simulate().months[0].closing,110);
});
test('collection and year scopes isolate every local edit and reject foreign adoption',()=>{
  const h=harness();complete(h);const before=structuredClone(h.plans());
  const scope={...h.input.scope,collection:'"VERANO-2027"'};
  const changed=reduce(h.plans(),{scope,type:'opening',raw:'999'});
  assert.deepEqual(changed[gtcHistoryKey(h.input.scope)],before[gtcHistoryKey(h.input.scope)]);
  assert.equal(changed[gtcHistoryKey(scope)].opening,'999');
  assert.equal(reduce(changed,{scope,type:'adopt',prepared:h.prepared(),months:[1]}),changed);
});
test('state and translation never mutate their arguments or create precision-losing display conversions',()=>{
  const h=harness();complete(h);h.business(names[0],'sales','60.123456789');
  const original=structuredClone(h.plans()), draft=h.draft(), prepared=h.prepared(), copy=structuredClone(prepared);
  const next=reduce(h.plans(),{scope:h.input.scope,type:'receipt',period:'2027-1',raw:'123.456789'});
  assert.deepEqual(h.plans(),original);assert.notEqual(next,h.plans());
  const b=collectionEngineInputs(prepared,draft);assert.deepEqual(prepared,copy);
  assert.equal(b.businessMonths['2027-1'][0].sales,60.123456789);
});
test('later months retain their own decisions when an earlier stock changes; negative closing is not hidden',()=>{
  const h=harness();complete(h);h.business(names[0],'sales','500');
  let rows=h.simulate().months;assert.equal(rows[0].closing,-110);assert.equal(rows[1].opening,-110);
  h.business(names[0],'sales','22',2);h.business(names[0],'margin','50',2);
  h.dispatch({type:'receipt',period:'2027-2',raw:'0'});
  h.business(names[1],'sales','0',2);h.business(names[1],'margin','50',2);
  h.dispatch({type:'opening',raw:'1000'});rows=h.simulate().months;
  assert.equal(rows[1].sales,22);assert.equal(rows[1].opening,790);assert.equal(rows[1].closing,779);
});
test('wiring uses one existing sheet, existing GET history, and ordinary simulation without experimental workspace',()=>{
  const root=readFileSync(new URL('../flujo-inventario-gtc.tsx',import.meta.url),'utf8');
  const workspace=readFileSync(new URL('../proyecciones/flujo-inventario-gtc-proyecciones.tsx',import.meta.url),'utf8');
  const state=readFileSync(new URL('./collection-planning-state.ts',import.meta.url),'utf8');
  const hook=readFileSync(new URL('./use-collection-planning.ts',import.meta.url),'utf8');
  assert.equal((workspace.match(/<PlanificacionFlujoInventario\b/g)??[]).length,1);
  assert.doesNotMatch(root+workspace,/DetailedPlanningWorkspace|localPlan|local=\{/);
  assert.doesNotMatch(state+hook,/\bfetch\(|method:\s*['"](POST|PUT|PATCH|DELETE)/);
  assert.match(state,/editBusinessDetail/);assert.match(hook,/useAllocationReference/);
});

test('a total cost edit remains explicit even when original proportional helpers remove cell drafts',()=>{
  const h=harness();complete(h);
  h.dispatch({type:'total',period:'2027-1',field:'cost',raw:'20',names});
  assert.equal(h.prepared().months[0].businesses[0].cost.status,'manual');
  assert.equal(h.simulate().months[0].cost,20);
  assert.equal(h.simulate().months[0].closing,120);
  h.dispatch({type:'receipt',period:'2027-1',raw:'50'});
  assert.equal(h.simulate().months[0].cost,20);
  h.dispatch({type:'total',period:'2027-1',field:'sales',raw:'120',names});
  // The original total-sale helper cannot infer a margin for a zero-sale business after a cost edit.
  assert.equal(h.simulate().months[0].cost,null);
  h.dispatch({type:'total',period:'2027-1',field:'margin',raw:'50',names});
  assert.equal(h.simulate().months[0].cost,60);
});

const { collectionProposalProgress } = await import('./use-collection-planning.ts');
test('visible progress distinguishes available proposals, adopted sales, manual blanks and explicit manual sales',()=>{
  const h=harness();
  let progress=collectionProposalProgress(h.prepared());
  assert.equal(progress.sales,22);assert.equal(progress.adopted,0);assert.equal(progress.manual,0);
  assert.deepEqual(progress.excludedMonths,[9]);
  h.business(names[0],'sales','');h.business(names[1],'sales','60');
  progress=collectionProposalProgress(h.prepared());assert.equal(progress.sales,20);assert.equal(progress.manual,1);
  h.dispatch({type:'adopt',prepared:h.prepared(),months:[1,2,3,4,5,6,7,8,10,11,12]});
  progress=collectionProposalProgress(h.prepared());
  assert.equal(progress.sales,0);assert.equal(progress.adopted,20);assert.equal(progress.manual,1);
  assert.equal(progress.margins,0);
});
test('visible business blockers name missing mappings, unapproved comparison, absent periods and invalid financial base',()=>{
  const input=fixture();input.mappings=[];
  assert.match(collectionProposalProgress(prepare(input)).businesses[0].reason,/Correspondencia/);
  input.mappings=names.map(name=>({financialBusiness:name,historicalBusiness:name,evidence:'fixture'}));
  input.quality.comparable=false;
  assert.match(collectionProposalProgress(prepare(input)).businesses[0].reason,/comparabilidad/);
  input.quality.comparable=true;input.participations.points=[];
  assert.match(collectionProposalProgress(prepare(input)).businesses[0].reason,/Sin registros/);
  input.aggregate.ready=false;
  assert.match(collectionProposalProgress(prepare(input)).businesses[0].reason,/Base financiera/);
});
test('a commercial reference can load independently of unavailable historical stock, while the adapter protects the financial base',()=>{
  const hook=readFileSync(new URL('./use-collection-planning.ts',import.meta.url),'utf8');
  const filterDeclaration=hook.slice(hook.indexOf('  const filters ='),hook.indexOf('  const allocation ='));
  assert.doesNotMatch(filterDeclaration,/aggregate.ready/);
  const h=harness();h.input.aggregate.ready=false;
  assert.equal(collectionProposalProgress(h.prepared()).sales,0);
});
