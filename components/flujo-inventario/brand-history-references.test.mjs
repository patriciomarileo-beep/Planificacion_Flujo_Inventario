import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier)) {
    try { return nextResolve(specifier + '.ts', context); } catch { /* normal resolution */ }
  }
  return nextResolve(specifier, context);
} });
const { brandHistoricalYears, brandHistoricalComparison, brandToolboxReference } = await import('./brand-history-references.ts');
const { buildBrandReferencePlan } = await import('./brand-plan-model.ts');
const { buildInventoryBudget } = await import('../../lib/inventory-budget.ts');
const snapshot = { snapshotTime: '2026-10-29T12:00:00Z', executionDate: '2026-10-29', businesses: ['BRICK & LIFE'] };
function item(className, sales, cost, stock) {
  return { className, history: [2024, 2025, 2026].flatMap(year => Array.from({ length: year === 2026 ? 7 : 12 }, (_, i) => ({
    year, month:i+1, opening:stock,closing:stock,sales,cost,receipts:cost,adjustments:0,
    margin:0,source:'bigquery',quality:'observed',salesEvidence:1,receiptsEvidence:1,collections:1,
  }))), budget:buildInventoryBudget('CATERPILLAR',className,snapshot,Array.from({length:12},(_,i)=>({
    month:i+1,records:1,nullRecords:0,zeroRecords:0,negativeRecords:0,sales,costSigned:-cost,nullCostRecords:0,positiveCostRecords:0,
  }))), warnings:[],blocked:[] };
}
function fixture() {
  const source={source:'bigquery',brand:'CATERPILLAR',year:2027,scenario:'2027_E',
    snapshotTime:snapshot.snapshotTime,executionDate:snapshot.executionDate,
    classes:[item('CALZADO',100,40,1000),item('VESTUARIO',300,210,4000)],estimatedBytes:0,processedBytes:0,billedBytes:0};
  return { source, plan:buildBrandReferencePlan(source) };
}
test('historical references add comparable movements and same-month balances with a weighted margin',()=>{
  const {plan}=fixture();
  assert.deepEqual(brandHistoricalYears(plan),[2026,2025,2024]);
  for(const [metric,expected]of [['sales',400],['receipts',250],['cost',250],['closing',5000],['margin',37.5]]){
    assert.equal(brandHistoricalComparison(plan,2025,3,metric).value,expected);
  }
  assert.notEqual(brandHistoricalComparison(plan,2025,3,'margin').value,(60+30)/2);
  assert.equal(brandHistoricalComparison(plan,2026,8,'sales').value,null);
  assert.ok(brandHistoricalComparison(plan,2026,8,'sales').reason.includes('VESTUARIO'));
});
test('missing months, skeletons, unproven zeros and repeated monthly rows never become partial numeric totals',()=>{
  for(const mutate of [
    rows=>rows.filter(r=>!(r.year===2025&&r.month===3)),
    rows=>rows.map(r=>r.year===2025&&r.month===3?{...r,quality:'unverified'}:r),
    rows=>rows.map(r=>r.year===2025&&r.month===3?{...r,receipts:0,receiptsEvidence:0}:r),
    rows=>[...rows,{...rows.find(r=>r.year===2025&&r.month===3)}],
  ]){
    const {plan}=fixture();const item=plan.included[1];item.source.history=mutate(item.source.history);
    const result=brandHistoricalComparison(plan,2025,3,'receipts');
    assert.equal(result.value,null);assert.ok(result.reason.includes('VESTUARIO'));
  }
  const {plan}=fixture();plan.included[1].source.history=plan.included[1].source.history.map(r=>r.year===2025&&r.month===3?{...r,cost:400}:r);
  const invalid=brandHistoricalComparison(plan,2025,3,'margin');assert.equal(invalid.value,null);assert.equal(invalid.comparable,false);
});
test('reference scope uses included classes only and never sums balances across months',()=>{
  const {source}=fixture();source.classes.push({...item('ACCESORIOS',999,500,9999),blocked:['Pending']});
  const plan=buildBrandReferencePlan(source);
  assert.equal(brandHistoricalComparison(plan,2025,1,'sales').value,400);
  assert.equal(brandHistoricalComparison(plan,2025,12,'closing').value,5000);
  plan.included.length=0;assert.deepEqual(brandHistoricalYears(plan),[]);
  assert.equal(brandHistoricalComparison(plan,2025,1,'sales').value,null);
});
test('Toolbox comparison preserves original precision and derives margin from summed source amounts',()=>{
  const {source}=fixture();
  source.classes[0]=item('CALZADO',100.123456,40.111122,1000);
  source.classes[1]=item('VESTUARIO',300.123455,210.333444,4000);
  const plan=buildBrandReferencePlan(source),ref=brandToolboxReference(plan,source);
  assert.ok(ref);const expectedSales=100.123456+300.123455,expectedCost=40.111122+210.333444;
  assert.equal(ref.rows[0].sales,expectedSales);assert.equal(ref.rows[0].costSigned,-expectedCost);
  assert.ok(Math.abs(ref.rows[0].commercialMarginPercent-(expectedSales-expectedCost)/expectedSales*100)<1e-12);
  assert.ok(Math.abs(ref.totalSales-expectedSales*12)<1e-9);
});
test('inconsistent snapshots and missing Toolbox months stay unavailable instead of mixing versions',()=>{
  const {plan,source}=fixture();
  plan.included[1].source.budget.snapshotTime='2026-10-28T12:00:00Z';
  assert.equal(brandToolboxReference(plan,source),null);
  plan.included[1].source.budget.snapshotTime=source.snapshotTime;
  plan.included[1].source.budget.rows=plan.included[1].source.budget.rows.filter(r=>r.month!==3);
  const ref=brandToolboxReference(plan,source);assert.equal(ref.rows[2].sales,null);assert.equal(ref.rows[2].status,'missing');
});
test('showing references cannot mutate scenarios, assumptions, sources or financial results',()=>{
  const {plan,source}=fixture(),beforePlan=structuredClone(plan),beforeSource=structuredClone(source);
  for(const year of brandHistoricalYears(plan))for(let month=1;month<=12;month++)
    for(const indicator of ['sales','margin','receipts','cost','closing'])brandHistoricalComparison(plan,year,month,indicator);
  brandToolboxReference(plan,source);
  assert.deepEqual(plan,beforePlan);assert.deepEqual(source,beforeSource);
});
