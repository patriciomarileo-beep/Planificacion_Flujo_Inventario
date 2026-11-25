import test from 'node:test';
import assert from 'node:assert/strict';
import { planningBusinessBreakdown } from './flujo-inventario-sales.ts';
import { simulateInventory } from '../../../../components/menus/flujo-inventario/compartido/projection-model.ts';

const key = '2026-10';
const point = value => ({ value, origin: 'Toolbox' });
const detail = (businessDetail, value) => ({ businessDetail, months: { [key]: point(value), '2026-11': point(value) } });
const sourceSales = [detail('TIENDA', 60), detail('WEB', 40)];
const sourceCosts = [detail('TIENDA', 30), detail('WEB', 24)];
const options = { salesTotals: {}, marginTotals: {}, costTotals: {}, salesCosts: {}, marginBases: {} };
const context = { base: { year: 2026, month: 9, closing: 10000 }, baseWarnings: [], salesReferences: {}, receiptReferences: {}, suggestedMargin: 46, marginMonths: 12 };
const inputs = { growth: 0, margin: 46, manualOpening: null, salesBases: Object.fromEntries(Array.from({ length: 12 }, (_, index) => [index + 1, 100])), receipts: {}, adjustments: {},
  sourcedSales: { [key]: point(100) }, sourcedCosts: { [key]: point(54) }, sourcedMargins: { [key]: point(46) } };
const current = result => result.months.find(row => `${row.year}-${row.month}` === key);
const margins = result => result.margins.map(detail => detail.months[key].value);
const costCents = result => result.costs.reduce((sum, detail) => sum + Math.round(detail.months[key].value * 100), 0);
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`);

test('editing sale preserves every business margin and recalculates costs, stock and future balances', () => {
  const before = planningBusinessBreakdown(sourceSales, sourceCosts, options);
  const base = simulateInventory(context, inputs);
  const result = simulateInventory(context, { ...inputs, monthlySales: { [key]: 200 } });
  const parent = current(result);
  const after = planningBusinessBreakdown(sourceSales, sourceCosts, { ...options, salesTotals: { [key]: parent.sales }, salesCosts: { [key]: parent.cost } });
  assert.deepEqual(margins(after), margins(before));
  assert.deepEqual(margins(after), [50, 40]);
  assert.deepEqual(after.sales.map(detail => detail.months[key].value), [120, 80]);
  assert.deepEqual(after.costs.map(detail => detail.months[key].value), [60, 48]);
  assert.equal(parent.margin, current(base).margin);
  assert.equal(parent.cost, 108);
  assert.equal(parent.closing, 9892);
  assert.equal(result.months[1].opening, parent.closing);
  near(result.months.at(-1).closing - base.months.at(-1).closing, -54);
  for (let index = 0; index < after.margins.length; index++) {
    assert.deepEqual(after.margins[index].months['2026-11'], before.margins[index].months['2026-11']);
    assert.deepEqual(after.costs[index].months['2026-11'], before.costs[index].months['2026-11']);
  }
});

test('manual margin percentages remain identical through repeated sale edits, including zero and cent residuals', () => {
  const original = planningBusinessBreakdown(sourceSales, sourceCosts, { ...options, marginTotals: { [key]: 60 } });
  const before = structuredClone({ sourceSales, sourceCosts });
  for (const sale of [200, 50.01, 0, 0.01, 123.45, 200]) {
    const parent = current(simulateInventory(context, { ...inputs, monthlyMargins: { [key]: 60 }, monthlySales: { [key]: sale } }));
    const result = planningBusinessBreakdown(sourceSales, sourceCosts, { ...options, marginTotals: { [key]: 60 }, salesTotals: { [key]: parent.sales }, salesCosts: { [key]: parent.cost } });
    assert.deepEqual(margins(result), margins(original));
    assert.equal(costCents(result), Math.round(parent.cost * 100));
    near(parent.cost, parent.sales * 0.4);
  }
  assert.deepEqual({ sourceSales, sourceCosts }, before);
});

test('sale edits after a manual cost preserve the percentages that were visible before the edit, including source precision', () => {
  const sales = [detail('A', 60.123456789), detail('B', 40.987654321)];
  const costs = [detail('A', 30.123456789), detail('B', 24.987654321)];
  const total = sales.reduce((sum, detail) => sum + detail.months[key].value, 0);
  const before = planningBusinessBreakdown(sales, costs, { ...options, costTotals: { [key]: 80 } });
  const marginBases = { [key]: { sales: total, cost: 80, manualSales: false } };
  const parent = current(simulateInventory(context, { ...inputs, monthlySales: { [key]: 200 }, salesMarginBases: marginBases }));
  const after = planningBusinessBreakdown(sales, costs, { ...options, marginBases, salesTotals: { [key]: 200 }, salesCosts: { [key]: parent.cost } });
  assert.deepEqual(margins(after), margins(before));
  near(parent.margin, (1 - 80 / total) * 100);
  near(parent.cost, 200 * 80 / total);
  assert.equal(costCents(after), Math.round(parent.cost * 100));
});

test('a manual cost entered after an edited sale anchors the displayed business margins for subsequent sale edits', () => {
  const before = planningBusinessBreakdown(sourceSales, sourceCosts, { ...options, salesTotals: { [key]: 130 }, costTotals: { [key]: 90 } });
  const marginBases = { [key]: { sales: 130, cost: 90, manualSales: true } };
  for (const sale of [200, 0, 75.32, 130]) {
    const parent = current(simulateInventory(context, { ...inputs, monthlySales: { [key]: sale }, salesMarginBases: marginBases }));
    const after = planningBusinessBreakdown(sourceSales, sourceCosts, { ...options, marginBases, salesTotals: { [key]: sale }, salesCosts: { [key]: parent.cost } });
    assert.deepEqual(margins(after), margins(before));
    assert.equal(costCents(after), Math.round(parent.cost * 100));
  }
});

test('direct cost and margin edits still work, and restoring the month restores the original source', () => {
  const original = planningBusinessBreakdown(sourceSales, sourceCosts, options);
  const cost = planningBusinessBreakdown(sourceSales, sourceCosts, { ...options, salesTotals: { [key]: 200 }, costTotals: { [key]: 90 } });
  assert.notDeepEqual(margins(cost), margins(original));
  assert.equal(costCents(cost), 9000);
  const margin = planningBusinessBreakdown(sourceSales, sourceCosts, { ...options, marginTotals: { [key]: 60 } });
  assert.notDeepEqual(margins(margin), margins(original));
  assert.deepEqual(planningBusinessBreakdown(sourceSales, sourceCosts, options), original);
  assert.equal(current(simulateInventory(context, { ...inputs, monthlySales: {}, monthlyCosts: {}, salesMarginBases: {} })).cost, 54);
});

test('blank sales preserve the known margin percentages and leave costs pending, without fabricating a replacement', () => {
  const original = planningBusinessBreakdown(sourceSales, sourceCosts, options);
  const parent = current(simulateInventory(context, { ...inputs, monthlySales: { [key]: NaN } }));
  assert.equal(parent.cost, null);
  const result = planningBusinessBreakdown(sourceSales, sourceCosts, { ...options, salesTotals: { [key]: null }, salesCosts: { [key]: null } });
  assert.deepEqual(margins(result), margins(original));
  assert.ok(result.costs.every(detail => detail.months[key].value === null));
  const unknown = planningBusinessBreakdown(sourceSales, [detail('TIENDA', null), detail('WEB', 24)], { ...options, salesTotals: { [key]: 200 }, salesCosts: { [key]: 100 } });
  assert.equal(unknown.margins[0].months[key].value, null);
  assert.equal(unknown.costs[0].months[key].value, null);
});

test('losses implied by an earlier manual cost retain their signed margin when sales are edited', () => {
  const marginBases = { [key]: { sales: 100, cost: 150, manualSales: false } };
  const parent = current(simulateInventory(context, { ...inputs, salesMarginBases: marginBases, monthlySales: { [key]: 200 } }));
  assert.equal(parent.margin, -50);
  assert.equal(parent.cost, 300);
});
