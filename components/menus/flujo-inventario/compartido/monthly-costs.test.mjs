import test from 'node:test';
import assert from 'node:assert/strict';
import { simulateInventory } from './projection-model.ts';
import { calculateAnnual, calculateSemester } from './semester-totals.ts';
import { adjustSalesBusinessBreakdown, marginBusinessBreakdown } from '../../../../lib/menus/flujo-inventario/compartido/flujo-inventario-sales.ts';

const key = '2026-10';
const context = { base: { year: 2026, month: 9, closing: 10000 }, baseWarnings: [], salesReferences: {}, receiptReferences: {}, suggestedMargin: 50, marginMonths: 12 };
const inputs = { growth: 0, margin: 50, manualOpening: null, salesBases: Object.fromEntries(Array.from({ length: 12 }, (_, i) => [i + 1, 100])), receipts: {}, adjustments: {},
  sourcedSales: { [key]: { value: 1786.078770999769, origin: '2026FR' } },
  sourcedCosts: { [key]: { value: 782.6642859448871, origin: '2026FR -SUM(VENTA_COSTO)' } },
  sourcedMargins: { [key]: { value: 56.17974421661225, origin: '2026FR sin REAL' } },
};
const month = (result, year = 2026, number = 10) => result.months.find(row => row.year === year && row.month === number);
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} != ${expected}`);
const detail = (businessDetail, value) => ({ businessDetail, months: { [key]: { value, origin: 'Toolbox' } } });

test('manual cost takes priority over Toolbox and margin, updates the implied margin and carries stock through the horizon', () => {
  const originalInputs = { ...inputs, monthlyMargins: { [key]: 60 } };
  const before = simulateInventory(context, originalInputs);
  const overrides = { [key]: 1000.127 };
  const after = simulateInventory(context, { ...originalInputs, monthlyCosts: overrides });
  const edited = month(after);
  assert.equal(edited.cost, 1000.13);
  near(edited.margin, (1 - 1000.13 / edited.sales) * 100);
  assert.equal(edited.costOrigin, 'Salidas a costo manual mensual');
  assert.ok(edited.marginOrigin.includes('Derivado de Salidas a costo manual'));
  assert.equal(edited.closing, 8999.87);
  assert.equal(edited.adjustments, 0);
  assert.equal(month(after, 2026, 11).opening, edited.closing);
  near(month(after, 2029, 12).closing - month(before, 2029, 12).closing, edited.closing - month(before).closing);
  assert.deepEqual(overrides, { [key]: 1000.127 });
  for (let index = 1; index < after.months.length; index++) assert.equal(after.months[index].opening, after.months[index - 1].closing);
});

test('restoring cost recovers the active margin calculation or exact Toolbox precision and zero is a valid override', () => {
  const withMargin = { ...inputs, monthlyMargins: { [key]: 60 } };
  assert.equal(month(simulateInventory(context, { ...withMargin, monthlyCosts: { [key]: 0 } })).cost, 0);
  assert.equal(month(simulateInventory(context, { ...withMargin, monthlyCosts: { [key]: 0 } })).margin, 100);
  const restoredMargin = month(simulateInventory(context, { ...withMargin, monthlyCosts: {} }));
  near(restoredMargin.cost, inputs.sourcedSales[key].value * 0.4);
  assert.equal(restoredMargin.margin, 60);
  const restoredSource = month(simulateInventory(context, { ...inputs, monthlyCosts: {} }));
  assert.equal(restoredSource.cost, inputs.sourcedCosts[key].value);
  assert.equal(restoredSource.margin, inputs.sourcedMargins[key].value);
  const general = month(simulateInventory(context, { ...inputs, margin: 65, manualMargin: true, monthlyCosts: {} }));
  near(general.cost, general.sales * 0.35);
});

test('invalid manual costs stay pending without source fallback; missing or zero sales cannot fabricate a margin', () => {
  for (const value of [NaN, Infinity, -1]) {
    const result = simulateInventory(context, { ...inputs, monthlyCosts: { [key]: value } });
    assert.equal(month(result).cost, null);
    assert.equal(month(result).margin, null);
    assert.equal(month(result).closing, null);
    assert.ok(month(result).missing.includes('salidas a costo manual'));
  }
  for (const sales of [0, null]) {
    const row = month(simulateInventory(context, { ...inputs, sourcedSales: { [key]: { value: sales, origin: 'Toolbox' } }, monthlyCosts: { [key]: 10 } }));
    assert.equal(row.cost, 10);
    assert.equal(row.closing, 9990);
    assert.equal(row.margin, null);
  }
  const loss = month(simulateInventory(context, { ...inputs, monthlyCosts: { [key]: 2000 } }));
  assert.ok(loss.margin < 0);
  assert.equal(loss.cost, 2000);
});

test('cost edits reconcile business cents and margins against the edited stock-engine amount, independently of other months', () => {
  const sourceCosts = [detail('A', 300.1234567), detail('B', 200.2345678), detail(null, 50.3456789)];
  const sourceSales = [detail('A', 1000), detail('B', 500), detail(null, 286.078770999769)];
  const before = structuredClone({ sourceCosts, sourceSales });
  for (const target of [1000.127, 0, 0.01, 2000, 782.6642859448871]) {
    const parent = month(simulateInventory(context, { ...inputs, monthlyCosts: { [key]: target } }));
    const costs = adjustSalesBusinessBreakdown(sourceCosts, { [key]: parent.cost });
    assert.equal(costs.reduce((sum, row) => sum + Math.round(row.months[key].value * 100), 0), Math.round(parent.cost * 100));
    const margins = marginBusinessBreakdown(sourceSales, costs, {});
    near(margins.reduce((sum, row) => sum + row.sales[key].value * row.months[key].value, 0) / parent.sales, parent.margin);
  }
  assert.deepEqual({ sourceCosts, sourceSales }, before);
  assert.equal(adjustSalesBusinessBreakdown(sourceCosts, {}), sourceCosts);
  assert.deepEqual(adjustSalesBusinessBreakdown([detail('A', 0), detail('B', null), detail('C', 0)], { [key]: 100 }).map(row => row.months[key].value), [33.34, 33.33, 33.33]);
});

test('monthly cost overrides update annual and semester totals, cross year boundaries and leave earlier months unchanged', () => {
  const before = simulateInventory(context, inputs);
  const after = simulateInventory(context, { ...inputs, monthlyCosts: { '2027-3': 75.25, '2027-12': 125.75 } });
  assert.deepEqual(month(after), month(before));
  assert.equal(month(after, 2027, 2).closing, month(before, 2027, 2).closing);
  assert.equal(month(after, 2028, 1).opening, month(after, 2027, 12).closing);
  const values = after.months.filter(row => row.year === 2027).map(row => ({ month: row.month, value: row.cost }));
  assert.equal(calculateSemester({ rule: 'sum', values }, 1).value, 325.25);
  assert.equal(calculateSemester({ rule: 'sum', values }, 2).value, 375.75);
  assert.equal(calculateAnnual({ rule: 'sum', values }).value, 701);
});
