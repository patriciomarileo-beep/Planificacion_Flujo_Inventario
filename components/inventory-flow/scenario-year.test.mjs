import test from 'node:test';
import assert from 'node:assert/strict';
import { scenarioYearMonths } from './scenario-year.ts';
import { buildProjectionContext, simulateInventory } from './projection-model.ts';

const observed = (year, month, overrides = {}) => ({
  year, month, opening: 100, receipts: 60, adjustments: 0, sales: 100,
  margin: 0, cost: 60, closing: 100, source: 'bigquery', quality: 'observed',
  salesEvidence: 1, receiptsEvidence: 1, ...overrides,
});
const history = [2025, 2026].flatMap(year => Array.from({ length: year === 2026 ? 7 : 12 }, (_, index) => observed(year, index + 1)));
const inputs = { growth: 0, margin: 40, manualOpening: null, salesBases: {}, receipts: {}, adjustments: {} };
const calendar = Array.from({ length: 12 }, (_, index) => index + 1);

test('current year displays January-December around a July simulation base', () => {
  const simulation = simulateInventory(buildProjectionContext(history), inputs);
  const before = structuredClone(simulation);
  const rows = scenarioYearMonths(simulation.months, history, 2026);
  assert.deepEqual(rows.map(row => row.month), calendar);
  assert.ok(rows.every(row => row.year === 2026));
  assert.ok(rows.slice(0, 7).every(row => row.readOnly && row.sourceLabel.includes('BigQuery')));
  assert.equal(rows[0].margin, 40); // Historical margin is derived from sales/cost, not the response placeholder.
  for (const row of rows.slice(7)) {
    assert.equal(row, simulation.months.find(item => item.year === row.year && item.month === row.month));
    assert.ok(!row.readOnly);
  }
  assert.deepEqual(simulation, before);
});

test('a December base still displays all twelve historical months', () => {
  const fullHistory = Array.from({ length: 12 }, (_, index) => observed(2026, index + 1));
  const simulation = simulateInventory(buildProjectionContext(fullHistory), inputs);
  const rows = scenarioYearMonths(simulation.months, fullHistory, 2026);
  assert.deepEqual(rows.map(row => row.month), calendar);
  assert.ok(rows.every(row => row.readOnly && row.closing === 100));
});

test('no historical or simulated months leaves twelve pending months, never zero balances', () => {
  const rows = scenarioYearMonths([], [], 2026);
  assert.deepEqual(rows.map(row => row.month), calendar);
  assert.ok(rows.every(row => row.readOnly && row.opening === null && row.closing === null
    && row.sales === null && row.receipts === null && row.adjustments === null && row.cost === null));
});

test('missing, unverified and ambiguous historical months stay pending', () => {
  const rows = scenarioYearMonths([], [
    observed(2026, 2, { quality: 'unverified' }),
    observed(2026, 3), observed(2026, 3),
    observed(2026, 4, { source: 'demo-history' }),
    observed(2025, 5),
  ], 2026);
  assert.ok(rows.every(row => row.closing === null));
});

test('historical sales and receipts need evidence and non-finite values stay pending', () => {
  const rows = scenarioYearMonths([], [observed(2026, 1, {
    salesEvidence: 0, receiptsEvidence: 0, opening: Number.NaN, closing: Infinity,
  })], 2026);
  assert.equal(rows[0].sales, null);
  assert.equal(rows[0].receipts, null);
  assert.equal(rows[0].margin, null);
  assert.equal(rows[0].opening, null);
  assert.equal(rows[0].closing, null);
});

test('future years retain every simulated month and manual adjustment', () => {
  const simulation = simulateInventory(buildProjectionContext(history), { ...inputs, receipts: { '2027-1': 80 } });
  for (const year of [2027, 2028, 2029]) {
    const rows = scenarioYearMonths(simulation.months, history, year);
    assert.deepEqual(rows, simulation.months.filter(row => row.year === year));
    assert.deepEqual(rows.map(row => row.month), calendar);
  }
  assert.equal(scenarioYearMonths(simulation.months, history, 2027)[0].receipts, 80);
});
