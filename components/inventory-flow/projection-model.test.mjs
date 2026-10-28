import test from 'node:test';
import assert from 'node:assert/strict';
import { buildProjectionContext, simulateInventory } from './projection-model.ts';

const row = (year, month, overrides = {}) => ({
  year, month, opening: 100, receipts: 60, adjustments: 0, sales: 100,
  margin: 40, cost: 60, closing: 100, source: 'bigquery', quality: 'observed',
  salesEvidence: 1, receiptsEvidence: 1, ...overrides,
});
const history = [
  ...Array.from({ length: 12 }, (_, index) => row(2025, index + 1)),
  row(2026, 7, { closing: 110, receipts: 70 }),
  row(2026, 8, { opening: 110, closing: 0, receipts: 0, sales: 0, quality: 'unverified', salesEvidence: 0, receiptsEvidence: 0 }),
];
const inputs = { growth: 5, margin: 40, manualOpening: null, salesBases: {}, receipts: {}, adjustments: {} };
const get = (months, year, month) => months.find((item) => item.year === year && item.month === month);

test('uses July 2026 as candidate and simulates August-December as bridge', () => {
  const context = buildProjectionContext(history);
  assert.equal(context.base?.year, 2026);
  assert.equal(context.base?.month, 7);
  assert.ok(context.baseWarnings.some((warning) => warning.includes('candidato')));
  const result = simulateInventory(context, inputs);
  assert.equal(result.months.filter((month) => month.phase === 'bridge').length, 5);
  const august = get(result.months, 2026, 8);
  assert.equal(august.opening, 110);
  assert.equal(august.sales, 105);
  assert.equal(august.cost, 63);
  assert.equal(august.closing, 107);
});

test('compounds from reference year once and carries each closing across years', () => {
  const result = simulateInventory(buildProjectionContext(history), inputs);
  assert.equal(get(result.months, 2027, 1).sales, 110.25);
  assert.equal(get(result.months, 2028, 1).sales, 115.76);
  for (let index = 1; index < result.months.length; index += 1) {
    assert.equal(result.months[index].opening, result.months[index - 1].closing);
  }
  assert.equal(get(result.months, 2028, 1).opening, get(result.months, 2027, 12).closing);
  assert.equal(get(result.months, 2029, 1).opening, get(result.months, 2028, 12).closing);
  for (const month of result.months) {
    assert.equal(month.closing, Math.round((month.opening + month.receipts + month.adjustments - month.cost) * 100) / 100);
  }
});

test('missing sales blocks the scenario until a manual monthly base is entered', () => {
  const missingFebruary = history.map((item) => item.year === 2025 && item.month === 2
    ? { ...item, salesEvidence: 0 } : item);
  const context = buildProjectionContext(missingFebruary);
  const blocked = simulateInventory(context, inputs);
  assert.equal(get(blocked.months, 2027, 2).closing, null);
  assert.ok(get(blocked.months, 2027, 2).missing.includes('venta base o crecimiento'));
  const filled = simulateInventory(context, { ...inputs, salesBases: { 2: 100 } });
  assert.notEqual(get(filled.months, 2027, 2).closing, null);
});

test('missing arrivals need an explicit value; changing one month recalculates successors', () => {
  const noAugustReceipt = history.map((item) => item.year === 2025 && item.month === 8
    ? { ...item, receiptsEvidence: 0 } : item);
  const context = buildProjectionContext(noAugustReceipt);
  assert.equal(get(simulateInventory(context, inputs).months, 2026, 8).closing, null);
  const laterAugust = { '2027-8': 60, '2028-8': 60, '2029-8': 60 };
  const first = simulateInventory(context, { ...inputs, receipts: { ...laterAugust, '2026-8': 60 } });
  const second = simulateInventory(context, { ...inputs, receipts: { ...laterAugust, '2026-8': 70 } });
  assert.equal(get(second.months, 2026, 8).closing - get(first.months, 2026, 8).closing, 10);
  assert.equal(get(second.months, 2029, 12).closing - get(first.months, 2029, 12).closing, 10);
});

test('without a candidate, a labelled manual December 2026 closing is required', () => {
  const emptyContext = buildProjectionContext([]);
  assert.equal(simulateInventory(emptyContext, inputs).months[0].closing, null);
  const manualInputs = {
    ...inputs, manualOpening: 50,
    salesBases: Object.fromEntries(Array.from({ length: 12 }, (_, index) => [index + 1, 100])),
    receipts: Object.fromEntries(Array.from({ length: 36 }, (_, index) => {
      const year = 2027 + Math.floor(index / 12);
      return [`${year}-${index % 12 + 1}`, 60];
    })),
  };
  const result = simulateInventory(emptyContext, manualInputs);
  assert.equal(result.months[0].year, 2027);
  assert.equal(result.months[0].opening, 50);
  assert.equal(result.completed.length, 36);
});

test('manual sales base uses the candidate year when the bridge begins before 2026', () => {
  const context = buildProjectionContext([row(2024, 12)]);
  const result = simulateInventory(context, { ...inputs, salesBases: { 1: 100 }, receipts: { '2025-1': 60 } });
  const january = get(result.months, 2025, 1);
  assert.equal(january.sales, 105);
  assert.equal(january.salesOrigin, 'Supuesto manual, base 2024');
});
