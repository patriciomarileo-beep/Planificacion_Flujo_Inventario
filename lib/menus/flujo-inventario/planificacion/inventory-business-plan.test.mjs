import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
registerHooks({ resolve(specifier, context, next) {
  if (specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier) && !context.parentURL?.includes('/node_modules/')) {
    try { return next(specifier + '.ts', context); } catch { /* normal resolution */ }
  }
  return next(specifier, context);
} });
const { businessPlanTotals, editBusinessDetail, editBusinessTotal, validateBusinessPlan } = await import('./inventory-business-plan.ts');
const { simulateInventory, buildProjectionContext } = await import('../../../../components/menus/flujo-inventario/compartido/projection-model.ts');
const entries = () => [{ name: 'ONLINE', sales: 100, cost: 60, margin: 40 }, { name: 'TIENDAS', sales: 300, cost: 210, margin: 30 }];
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} != ${expected}`);

test('editing one business sale preserves its margin, recalculates its cost and adds untouched businesses', () => {
  const original = entries(), before = structuredClone(original);
  const result = editBusinessDetail(original, 'ONLINE', 'sales', '200');
  assert.equal(result[0].sales, 200); assert.equal(result[0].margin, 40); assert.equal(result[0].cost, 120);
  assert.equal(result[1].sales, 300); assert.equal(result[1].cost, 210);
  const total = businessPlanTotals(result);
  assert.equal(total.sales, 500); assert.equal(total.cost, 330); near(total.margin, 34);
  assert.deepEqual(original, before);
});

test('business margins are weighted by sales; editing margin or cost updates all corresponding values', () => {
  near(businessPlanTotals(entries()).margin, 32.5);
  const margin = editBusinessDetail(entries(), 'TIENDAS', 'margin', '50');
  assert.equal(margin[1].cost, 150); assert.equal(businessPlanTotals(margin).cost, 210);
  near(businessPlanTotals(margin).margin, 47.5);
  const cost = editBusinessDetail(margin, 'TIENDAS', 'cost', '180');
  near(cost[1].margin, 40); assert.equal(businessPlanTotals(cost).cost, 240); near(businessPlanTotals(cost).margin, 40);
  assert.equal(cost[1].drafts.margin, undefined);
});

test('editing totals after individual edits allocates from the current business values and reconciles cents', () => {
  const detail = editBusinessDetail(entries(), 'ONLINE', 'sales', '200');
  const sales = editBusinessTotal(detail, 'sales', '1000');
  assert.deepEqual(sales.map(row => row.sales), [400, 600]);
  assert.deepEqual(sales.map(row => row.margin), [40, 30]);
  const margin = editBusinessTotal(sales, 'margin', '40'); near(businessPlanTotals(margin).margin, 40);
  const cost = editBusinessTotal(margin, 'cost', '99.99'); near(businessPlanTotals(cost).cost, 99.99);
  const restoredMargin = editBusinessTotal(cost, 'margin', '25'); near(businessPlanTotals(restoredMargin).margin, 25);
});

test('blank and invalid edits stay pending rather than creating a partial sum or a fabricated zero', () => {
  for (const field of ['sales', 'margin', 'cost']) {
    const result = editBusinessDetail(entries(), 'ONLINE', field, '');
    assert.equal(result[0][field], null); assert.equal(result[0].drafts[field], '');
    assert.equal(businessPlanTotals(result).cost, null);
    assert.equal(businessPlanTotals(result).margin, null);
    assert.equal(result[1].sales, 300);
    assert.doesNotThrow(() => validateBusinessPlan(result));
  }
  for (const [field, raw] of [['sales', '-1'], ['cost', 'NaN'], ['margin', '101']]) {
    assert.throws(() => validateBusinessPlan(editBusinessDetail(entries(), 'ONLINE', field, raw)));
  }
});

test('zeros, signed source contributions, null business names and precision retain their meaning', () => {
  const zero = editBusinessDetail(entries(), 'ONLINE', 'sales', '0');
  assert.equal(zero[0].cost, 0); assert.equal(zero[0].margin, 40); near(businessPlanTotals(zero).margin, 30);
  const allZero = entries().map(entry => ({ ...entry, sales: 0, cost: 0 }));
  assert.deepEqual(businessPlanTotals(allZero), { sales: 0, cost: 0, margin: null });
  const signed = [{ name: null, sales: 100, cost: -10, margin: 110 }, entries()[1]];
  const edited = editBusinessDetail(signed, null, 'sales', '200.123456789');
  near(edited[0].cost, -20.0123456789); assert.equal(edited[0].margin, 110);
  assert.doesNotThrow(() => validateBusinessPlan(edited));
  assert.throws(() => validateBusinessPlan([entries()[0], entries()[0]]));
  assert.throws(() => editBusinessDetail(entries(), 'MISSING', 'sales', '1'));
});

test('aggregated business edits enter the stock engine once and carry through later months and years', () => {
  const history = Array.from({ length: 12 }, (_, index) => ({ year: 2026, month: index + 1,
    opening: 1000, closing: 1000, sales: 400, cost: 270, receipts: 270, adjustments: 0, margin: 32.5,
    source: 'bigquery', quality: 'observed', salesEvidence: 1, receiptsEvidence: 1 }));
  const context = buildProjectionContext(history);
  const inputs = { growth: 0, margin: 32.5, manualOpening: null, salesBases: {}, receipts: {}, adjustments: {} };
  const total = businessPlanTotals(editBusinessDetail(entries(), 'ONLINE', 'sales', '200'));
  const baseline = simulateInventory(context, inputs);
  const result = simulateInventory(context, { ...inputs, businessTotals: { '2027-3': total } });
  const get = (value, year, month) => value.months.find(row => row.year === year && row.month === month);
  assert.equal(get(result, 2027, 3).sales, 500); assert.equal(get(result, 2027, 3).cost, 330); near(get(result, 2027, 3).margin, 34);
  assert.equal(get(result, 2027, 3).closing, get(baseline, 2027, 3).closing - 60);
  assert.equal(get(result, 2028, 1).opening, get(baseline, 2028, 1).opening - 60);
  assert.deepEqual(get(result, 2027, 2), get(baseline, 2027, 2));
});

test('business totals override a saved month without rounding the monthly aggregate or modifying historical months', () => {
  const saved = Array.from({ length: 12 }, (_, index) => ({ year: 2027, month: index + 1, phase: 'projection',
    opening: 500, closing: 500, sales: 400, cost: 270, margin: 32.5, receipts: 270, adjustments: 0,
    salesOrigin: 'Guardado', receiptsOrigin: 'Guardado', missing: [] }));
  const edited = editBusinessDetail(entries(), 'ONLINE', 'sales', '200.123456789');
  const total = businessPlanTotals(edited);
  const inputs = { growth: 0, margin: 40, manualOpening: null, salesBases: {}, receipts: {}, adjustments: {}, savedMonths: saved,
    businessTotals: { '2027-3': total } };
  const result = simulateInventory(buildProjectionContext([]), inputs);
  const march = result.months.find(row => row.year === 2027 && row.month === 3);
  assert.equal(march.sales, total.sales); assert.equal(march.cost, total.cost); near(march.margin, total.margin);
  assert.equal(result.months.find(row => row.year === 2027 && row.month === 4).opening, march.closing);
  const readOnly = saved.map(row => ({ ...row, readOnly: true }));
  const locked = simulateInventory(buildProjectionContext([]), { ...inputs, savedMonths: readOnly });
  assert.equal(locked.months.find(row => row.year === 2027 && row.month === 3).sales, 400);
});
