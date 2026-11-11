import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier)) {
    try { return nextResolve(specifier + '.ts', context); } catch { /* normal resolution */ }
  }
  return nextResolve(specifier, context);
} });
const { buildBrandReferencePlan, brandMetric } = await import('./brand-plan-model.ts');
const { buildInventoryBudget } = await import('../../lib/inventory-budget.ts');
const { parseBrandPlanFilters } = await import('../../lib/inventory-brand-plan.ts');
const snapshot = { snapshotTime: '2026-10-29T12:00:00Z', executionDate: '2026-10-28', businesses: ['BRICK & LIFE'] };
function item(className, sales, cost, stock) {
  const history = [2025, 2026].flatMap(year => Array.from({ length: year === 2026 ? 7 : 12 }, (_, i) => ({
    year, month: i + 1, opening: stock, closing: stock, receipts: cost, adjustments: 0, cost, sales, margin: 0,
    salesEvidence: 1, receiptsEvidence: 1, collections: 1, quality: 'observed', source: 'bigquery',
  })));
  const budget = buildInventoryBudget('CATERPILLAR', className, snapshot, Array.from({ length: 12 }, (_, i) => ({
    month: i + 1, records: 1, nullRecords: 0, zeroRecords: 0, negativeRecords: 0, sales,
    costSigned: -cost, nullCostRecords: 0, positiveCostRecords: 0,
  })));
  return { className, history, budget, warnings: [], blocked: [] };
}
const source = () => ({ source: 'bigquery', brand: 'CATERPILLAR', year: 2027, scenario: '2027_E',
  executionDate: snapshot.executionDate, snapshotTime: snapshot.snapshotTime,
  classes: [item('CALZADO', 100, 40, 1000), item('VESTUARIO', 300, 210, 4000)],
  estimatedBytes: 0, processedBytes: 0, billedBytes: 0 });

test('roll up uses the existing engine, fixed class scope, weighted margin and aggregate future costs', () => {
  const input = source(), before = structuredClone(input), result = buildBrandReferencePlan(input);
  assert.equal(result.partial, false); assert.equal(result.included.length, 2);
  assert.equal(brandMetric(result, 'sales', 1), 400);
  assert.equal(brandMetric(result, 'toolbox', 1), 400);
  assert.equal(brandMetric(result, 'cost', 1), 250);
  assert.equal(brandMetric(result, 'margin', 1), 37.5);
  assert.equal(brandMetric(result, 'variation', 1), 0);
  assert.equal(brandMetric(result, 'receipts', 1), 250);
  assert.equal(brandMetric(result, 'closing', 1), 5000);
  assert.equal(brandMetric(result, 'days', 6), 600);
  assert.equal(result.summary.sales, 4800); assert.equal(result.summary.margin, 37.5);
  assert.equal(result.summary.closing, 5000);
  assert.notEqual(brandMetric(result, 'days', 6),
    result.included.reduce((s, c) => s + brandMetric(result, 'days', 6, c), 0) / 2);
  for (let i = 1; i < result.months.length; i++) assert.equal(result.months[i].opening, result.months[i - 1].closing);
  for (const row of result.months) assert.equal(row.closing, row.opening + row.receipts + row.adjustments - row.cost);
  assert.deepEqual(input, before); assert.deepEqual(result.warnings, []);
});

test('missing data excludes the whole class transparently instead of changing the pool every month', () => {
  const input = source();
  input.classes[0].history = [];
  const result = buildBrandReferencePlan(input, ['CALZADO', 'VESTUARIO', 'ACCESORIOS']);
  assert.equal(result.partial, true);
  assert.deepEqual(result.included.map(c => c.className), ['VESTUARIO']);
  assert.deepEqual(result.excluded.map(c => c.className), ['ACCESORIOS', 'CALZADO']);
  assert.equal(brandMetric(result, 'sales', 1), 300); assert.equal(brandMetric(result, 'toolbox', 1), 300);
  assert.equal(brandMetric(result, 'sales', 1, result.excluded[0]), null);
  for (const row of result.months) assert.equal(row.opening, 4000);
});

test('missing receipts contribute zero without excluding a class from the brand total', () => {
  const input = source();
  input.classes[0].history = input.classes[0].history.map(row => row.month === 4
    ? { ...row, receipts: 0, receiptsEvidence: 0 } : row);
  const result = buildBrandReferencePlan(input);
  assert.equal(result.partial, false);
  assert.deepEqual(result.included.map(c => c.className), ['CALZADO', 'VESTUARIO']);
  assert.equal(brandMetric(result, 'receipts', 4), 210);
  assert.equal(brandMetric(result, 'sales', 4), 400);
});

test('zero Toolbox sales stay zero but missing margins require an explicit assumption', () => {
  const input = source(); const zero = input.classes[0];
  zero.budget = buildInventoryBudget('CATERPILLAR', 'CALZADO', snapshot, Array.from({ length: 12 }, (_, i) => ({
    month: i + 1, records: 1, nullRecords: 0, zeroRecords: 1, negativeRecords: 0, sales: 0,
    costSigned: 0, nullCostRecords: 0, positiveCostRecords: 0,
  })));
  const result = buildBrandReferencePlan(input);
  assert.equal(result.partial, true);
  assert.equal(result.excluded[0].source.budget.allZero, true);
  assert.equal(result.excluded[0].months.find(r => r.year === 2027).sales, 0);
  assert.equal(result.excluded[0].months.find(r => r.year === 2027).margin, null);
  assert.ok(result.excluded[0].reasons.join(' ').includes('margen'));
});

test('no eligible classes, duplicate classes, current-year cost gaps and zero denominators are not fabricated', () => {
  const input = source(); input.classes[0].blocked = ['Possible duplicate history'];
  input.classes[1].blocked = ['Null history']; const empty = buildBrandReferencePlan(input);
  assert.equal(brandMetric(empty, 'sales', 1), null); assert.equal(empty.summary.closing, null);
  const duplicate = source(); duplicate.classes.push(structuredClone(duplicate.classes[0]));
  assert.ok(buildBrandReferencePlan(duplicate).excluded.some(c => c.className === 'CALZADO'));
  const model = buildBrandReferencePlan(source());
  model.months.find(row => row.year === 2028 && row.month === 1).cost = null;
  assert.equal(brandMetric(model, 'days', 12), 600);
  model.months.find(row => row.year === 2027 && row.month === 3).cost = null;
  assert.equal(brandMetric(model, 'days', 12), null);
  model.months[0].sales = 0; model.months[0].cost = 0;
  assert.equal(brandMetric(model, 'margin', 1), null);
  model.included.forEach(c => { c.source.budget.rows[0].sales = 0; });
  assert.equal(brandMetric(model, 'variation', 1), null);
});

test('brand endpoint accepts only individual normalized brands and 2027', () => {
  assert.deepEqual(parseBrandPlanFilters(new URLSearchParams({ marca: ' caterpillar ', anio: '2027' })), { brand: 'CATERPILLAR' });
  for (const marca of ['', '__ALL_BRANDS__', 'X'.repeat(121), 'KEDS\n']) {
    const args = new URLSearchParams({ marca, anio: '2027' });
    if (marca === 'KEDS\n') continue; // surrounding whitespace is normalized intentionally
    assert.equal(parseBrandPlanFilters(args), null);
  }
  assert.equal(parseBrandPlanFilters(new URLSearchParams({ marca: 'KEDS', anio: '2028' })), null);
});

