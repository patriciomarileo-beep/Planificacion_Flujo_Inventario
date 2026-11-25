import test from 'node:test';
import assert from 'node:assert/strict';
import { buildInventoryBudget, parseBudgetFilters, provisionalSalesBase, salesAfterSourceChange, selectBudgetSnapshot, toolboxMarginBase, toolboxSalesValues } from './inventory-budget.ts';

const snapshotRow = (extra = {}) => ({ snapshotTime: { value: '2026-10-28T14:43:18.242490000Z' },
  year: '2027', origin: 'VENTAS_PRESUPUESTO', executionDate: { value: '2026-10-28' }, businesses: ['WHOLESALE', 'ECOMMERCE'], ...extra });
const snapshot = selectBudgetSnapshot([snapshotRow()]);
const monthly = (sales = 100.123456) => Array.from({ length: 12 }, (_, index) => ({
  month: index + 1, records: 49, sales, nullRecords: 0, zeroRecords: sales === 0 ? 49 : 0, negativeRecords: 0,
  costSigned: -sales * 0.4, nullCostRecords: 0, positiveCostRecords: 0,
}));

test('snapshot selects latest eligible execution and validates every mapping at that date', () => {
  const selected = selectBudgetSnapshot([snapshotRow({ executionDate: '2026-10-27' }), snapshotRow()]);
  assert.equal(selected.executionDate, '2026-10-28');
  assert.equal(selected.snapshotTime, '2026-10-28T14:43:18.242490Z');
  assert.deepEqual(selected.businesses, ['ECOMMERCE', 'WHOLESALE']);
  assert.throws(() => selectBudgetSnapshot([snapshotRow(), snapshotRow({ origin: 'NY_ESTIMADO' })]));
  assert.throws(() => selectBudgetSnapshot([snapshotRow(), snapshotRow({ year: '2028' })]));
  assert.equal(selectBudgetSnapshot([]), null);
  assert.equal(selectBudgetSnapshot([snapshotRow({ origin: 'NY_ESTIMADO' })]), null);
});

test('all-zero source is distinct from absent, null, duplicate and negative months', () => {
  const zeros = buildInventoryBudget('KEDS', 'CALZADO', snapshot, monthly(0));
  assert.equal(zeros.allZero, true);
  assert.equal(zeros.availability, 'available');
  assert.equal(zeros.totalSales, 0);
  assert.ok(zeros.rows.every(row => row.sales === 0 && row.records === 49 && row.status === 'zero'));
  const missing = buildInventoryBudget('X', 'CALZADO', snapshot, monthly().slice(1));
  assert.equal(missing.rows[0].status, 'missing');
  assert.equal(missing.rows[0].sales, null);
  assert.equal(missing.totalSales, null);
  const nulls = monthly(); nulls[0] = { ...nulls[0], sales: 10, nullRecords: 1 };
  assert.equal(buildInventoryBudget('X', 'CALZADO', snapshot, nulls).rows[0].sales, null);
  const negatives = monthly(); negatives[0] = { ...negatives[0], sales: -10, negativeRecords: 1 };
  const negative = buildInventoryBudget('X', 'CALZADO', snapshot, negatives);
  assert.equal(negative.rows[0].status, 'invalid');
  assert.equal(toolboxSalesValues(negative)[1], null);
  const duplicates = buildInventoryBudget('X', 'CALZADO', snapshot, [...monthly(), monthly()[0]]);
  assert.equal(duplicates.rows[0].status, 'incomplete');
});

test('provisional sales base applies only to current year plus one and rejects another budget year', () => {
  const budget = buildInventoryBudget('KEDS', 'CALZADO', snapshot, monthly());
  const before = structuredClone(budget);
  const base = provisionalSalesBase(budget, 2026);
  assert.equal(base.year, 2027);
  assert.equal(base.origin, '2027 PPTO (provisorio)');
  assert.equal(base.values[1], 100.123456);
  assert.deepEqual(provisionalSalesBase(budget, 2027), { year: 2028, origin: '2028 PPTO (provisorio)', values: {} });
  assert.deepEqual(provisionalSalesBase(null, 2026).values, {});
  assert.deepEqual(budget, before);
});

test('source precision and manual values remain separate and source switches only restore 2027 sales explicitly', () => {
  const budget = buildInventoryBudget('X', 'CALZADO', snapshot, monthly());
  assert.ok(Math.abs(budget.totalSales - 1201.481472) < 1e-9);
  const original = structuredClone(budget);
  const values = toolboxSalesValues(budget);
  assert.equal(values[1], 100.123456);
  values[1] = 200;
  assert.deepEqual(budget, original);
  const edits = { '2027-3': '200', '2028-3': '250', '2029-3': '300' };
  assert.deepEqual(salesAfterSourceChange(edits, true), edits);
  assert.deepEqual(salesAfterSourceChange(edits, false), { '2028-3': '250', '2029-3': '300' });
  assert.equal(edits['2027-3'], '200');
});

test('budget request accepts only individual brand/class and year 2027', () => {
  assert.deepEqual(parseBudgetFilters(new URLSearchParams({ marca: ' keds ', clase: ' calzado ', anio: '2027' })), { brand: 'KEDS', className: 'CALZADO' });
  for (const values of [ { marca: '__ALL_BRANDS__', clase: 'CALZADO', anio: '2027' },
    { marca: 'KEDS', clase: '__ALL_CLASSES__', anio: '2027' }, { marca: 'KEDS', clase: 'CALZADO', anio: '2028' },
    { marca: 'KEDS\u0000', clase: 'CALZADO', anio: '2027' } ]) assert.equal(parseBudgetFilters(new URLSearchParams(values)), null);
});

test('commercial margins preserve precision and annual ratios use sums instead of monthly averages', () => {
  const rows = monthly();
  rows[0] = { ...rows[0], sales: 123.456789, costSigned: -53.210987 };
  rows[1] = { ...rows[1], sales: 1000, costSigned: -600 };
  const budget = buildInventoryBudget('X', 'CALZADO', snapshot, rows);
  assert.equal(budget.rows[0].commercialMarginPercent, (123.456789 - 53.210987) / 123.456789 * 100);
  assert.equal(budget.rows[0].costCandidate, 53.210987);
  assert.equal(budget.commercialMarginPercent, (budget.totalSales + budget.totalCostSigned) / budget.totalSales * 100);
  assert.notEqual(budget.commercialMarginPercent, budget.rows.reduce((sum, row) => sum + row.commercialMarginPercent, 0) / 12);
  assert.notEqual(budget.rows[0].commercialMarginPercent, Math.round(budget.rows[0].commercialMarginPercent * 100) / 100);
});

test('zero sales, null costs, unexpected signs and out-of-range margins never create a false margin', () => {
  const zero = buildInventoryBudget('KEDS', 'CALZADO', snapshot, monthly(0));
  assert.equal(zero.rows[0].commercialMarginPercent, null);
  assert.equal(zero.rows[0].costCandidate, 0);
  assert.equal(zero.commercialMarginPercent, null);
  for (const extra of [ { costSigned: null, nullCostRecords: 1 }, { costSigned: 10, positiveCostRecords: 1 },
    { costSigned: -20, positiveCostRecords: 1 }, { costSigned: -200 }, { costSigned: Number.NaN }, { negativeRecords: 1 } ]) {
    const rows = monthly(100); rows[0] = { ...rows[0], ...extra };
    const budget = buildInventoryBudget('X', 'CALZADO', snapshot, rows);
    assert.equal(budget.rows[0].commercialMarginPercent, null);
    assert.notEqual(budget.rows[0].marginStatus, 'available');
    assert.equal(budget.commercialMarginPercent, null);
  }
});

test('unavailable margins require an explicit assumption and source refreshes never mutate manual overrides', () => {
  const zeros = buildInventoryBudget('KEDS', 'CALZADO', snapshot, monthly(0));
  const fallback = { choice: 'pending', historical: 55, manual: null };
  assert.equal(toolboxMarginBase(zeros, fallback).values[1], null);
  assert.equal(toolboxMarginBase(zeros, { ...fallback, choice: 'history' }).values[1], 55);
  assert.equal(toolboxMarginBase(zeros, { ...fallback, choice: 'manual', manual: 42 }).values[1], 42);
  assert.equal(toolboxMarginBase(zeros, { ...fallback, choice: 'manual', manual: -1 }).values[1], null);
  const valid = buildInventoryBudget('X', 'CALZADO', snapshot, monthly(100));
  assert.equal(toolboxMarginBase(valid, { ...fallback, generalOverride: 33 }).values[1], 33);
  assert.equal(toolboxMarginBase(valid, { ...fallback, generalOverride: null }).values[1], null);
  assert.equal(toolboxMarginBase(valid, { ...fallback, choice: 'manual', manual: 42 }).values[1], 60);
  assert.match(toolboxMarginBase(zeros, { ...fallback, choice: 'history' }).origins[1], /histórico elegido/);
});
