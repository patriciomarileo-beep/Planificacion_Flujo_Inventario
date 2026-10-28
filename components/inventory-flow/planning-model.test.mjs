import test from 'node:test';
import assert from 'node:assert/strict';
import { historicalMargin, salesFromVariation, summarizePlan, variationFromSales } from './planning-model.ts';
import { buildProjectionContext, simulateInventory } from './projection-model.ts';

const history = Array.from({ length: 12 }, (_, index) => ({
  year: 2026, month: index + 1, opening: 100, closing: 100, receipts: 60,
  sales: 100, cost: 60, adjustments: 0, margin: 40, source: 'bigquery',
  quality: 'observed', salesEvidence: 1, receiptsEvidence: 1,
}));
const context = buildProjectionContext(history);
const inputs = { growth: 5, margin: 40, manualOpening: null, salesBases: {}, receipts: {}, adjustments: {} };
const get = (result, year, month) => result.months.find((row) => row.year === year && row.month === month);

test('amount and percentage use the identified raw historical reference once', () => {
  assert.equal(salesFromVariation(100, 10), 110);
  assert.equal(variationFromSales(100, 110), 10);
  const result = simulateInventory(context, { ...inputs, monthlySales: { '2027-3': 110 } });
  assert.equal(get(result, 2027, 3).sales, 110);
  assert.equal(get(result, 2027, 3).cost, 66);
  assert.equal(get(result, 2027, 4).sales, 105);
  assert.equal(get(result, 2028, 3).sales, 110.25);
});

test('monthly sale, margin and arrivals recalculate all subsequent balances through 2029', () => {
  const before = simulateInventory(context, inputs);
  const after = simulateInventory(context, { ...inputs,
    monthlySales: { '2027-3': 200 }, monthlyMargins: { '2027-3': 50 }, receipts: { '2027-3': 120 },
  });
  assert.equal(get(after, 2027, 3).margin, 50);
  assert.equal(get(after, 2027, 3).cost, 100);
  assert.equal(get(after, 2027, 2).closing, get(before, 2027, 2).closing);
  assert.equal(get(after, 2027, 4).opening, get(after, 2027, 3).closing);
  assert.equal(get(after, 2029, 12).closing - get(before, 2029, 12).closing, 23);
  for (let index = 1; index < after.months.length; index += 1) {
    assert.equal(after.months[index].opening, after.months[index - 1].closing);
  }
  const summary = summarizePlan(after.months, 2027);
  assert.equal(summary.sales, 1355);
  assert.equal(summary.closing, get(after, 2027, 12).closing);
  assert.notEqual(summary.closing, after.months.filter((row) => row.year === 2027).reduce((sum, row) => sum + row.closing, 0));
});

test('missing references and invalid assumptions stay pending, while negative stock remains visible', () => {
  assert.equal(salesFromVariation(undefined, 5), null);
  assert.equal(salesFromVariation(100, -101), null);
  assert.equal(variationFromSales(0, 100), null);
  assert.equal(historicalMargin(100, 60), 40);
  assert.equal(historicalMargin(100, 110), null);
  const invalid = simulateInventory(context, { ...inputs, monthlyMargins: { '2027-3': Number.NaN } });
  assert.equal(get(invalid, 2027, 3).cost, null);
  assert.equal(get(invalid, 2027, 4).opening, null);
  assert.equal(summarizePlan(invalid.months, 2027).closing, null);
  const negative = simulateInventory(context, { ...inputs, monthlySales: { '2027-3': 1000 } });
  assert.ok(get(negative, 2027, 3).closing < 0);
  assert.equal(get(negative, 2027, 4).opening, get(negative, 2027, 3).closing);
  const overflow = simulateInventory(context, { ...inputs, monthlySales: { '2027-3': 1e308 } });
  assert.equal(get(overflow, 2027, 3).sales, null);
  assert.equal(get(overflow, 2027, 4).opening, null);
});
