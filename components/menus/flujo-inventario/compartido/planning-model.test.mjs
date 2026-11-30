import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
registerHooks({ resolve(specifier, context, next) {
  if (specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier)) {
    try { return next(specifier + '.ts', context); } catch { /* normal resolution */ }
  }
  return next(specifier, context);
} });
const { availableComparisonYears, availableHistoricalYears, historicalComparison, historicalMargin, salesFromVariation, summarizePlan, variationFromSales } = await import('./planning-model.ts');
const { buildInventoryBudget, provisionalSalesBase } = await import('../../../../lib/menus/flujo-inventario/compartido/inventory-budget.ts');
import { buildProjectionContext, simulateInventory } from './projection-model.ts';
const { previousYearSalesReference } = await import('./scenario-year.ts');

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

test('year-over-year variation uses the same month of the immediately preceding year, without fallback', () => {
  const references = [...history, { ...history[0], year: 2025, sales: 80 }, { ...history[1], year: 2024, sales: 40 }];
  const january = previousYearSalesReference([], references, 2026, 1);
  assert.equal(january.year, 2025);
  assert.equal(january.value, 80);
  assert.equal(variationFromSales(january.value, 100), 25);
  assert.equal(previousYearSalesReference([], references, 2026, 2), null);
  assert.equal(previousYearSalesReference([], references, 2024, 1), null);
  assert.equal(previousYearSalesReference([], [{ ...references.at(-2), quality: 'unverified' }], 2026, 1), null);
});

test('later planned years compare against prior-year simulated sales, including manual and Toolbox amounts', () => {
  const result = simulateInventory(context, { ...inputs,
    yearSalesBase: { year: 2027, origin: 'Toolbox', values: Object.fromEntries(Array.from({ length: 12 }, (_, i) => [i + 1, 200])) },
    monthlySales: { '2027-3': 300, '2028-3': 330 },
  });
  const january = previousYearSalesReference(result.months, history, 2028, 1);
  assert.equal(january.value, 200);
  assert.equal(january.origin, 'Toolbox');
  const march = previousYearSalesReference(result.months, history, 2028, 3);
  assert.equal(march.year, 2027);
  assert.equal(march.value, 300);
  assert.equal(variationFromSales(march.value, get(result, 2028, 3).sales), 10);
  assert.equal(salesFromVariation(march.value, 10), 330);
  const toolboxYear = previousYearSalesReference(result.months, history, 2027, 1);
  assert.equal(toolboxYear.value, 100);
  assert.equal(variationFromSales(toolboxYear.value, get(result, 2027, 1).sales), 100);
});

test('year-over-year variation defaults missing and zero prior sales to zero and permits a current-year zero', () => {
  const prior = [{ ...history[0], year: 2025, sales: 0 }];
  const reference = previousYearSalesReference([], prior, 2026, 1);
  assert.equal(reference.value, 0);
  assert.equal(variationFromSales(reference.value, 100), 0);
  assert.equal(variationFromSales(undefined, 100), 0);
  assert.equal(variationFromSales(100, 0), -100);
});

test('calculated variation preserves signed accounting sales without relaxing manual sales validation', () => {
  assert.equal(variationFromSales(39.781706, -0.011342), -100.03);
  assert.equal(variationFromSales(-100, -50), -50);
  assert.equal(variationFromSales(-100, 50), -150);
  assert.equal(variationFromSales(0, 0), 0);
  assert.equal(variationFromSales(100, null), 0);
  assert.equal(variationFromSales(Number.MIN_VALUE, Number.MAX_VALUE), null);
  assert.equal(salesFromVariation(100, -100.03), null);
  assert.equal(salesFromVariation(-100, -50), null);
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
  assert.equal(variationFromSales(0, 100), 0);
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

test('comparison years come only from loaded BigQuery rows, sorted without duplicates', () => {
  assert.deepEqual(availableHistoricalYears([
    ...history, { ...history[0], year: 2024 }, { ...history[1], year: 2025 },
    { ...history[0], year: 2023, source: 'demo-history' },
  ]), [2026, 2025, 2024]);
  assert.deepEqual(availableHistoricalYears([]), []);
});

test('comparisons use only the three immediately preceding years, including their available monthly plans', () => {
  const references = [...history, { ...history[0], year: 2024 }, { ...history[0], year: 2025 }];
  const months = [2026, 2027, 2028, 2029].map(year => ({ ...history[0], year, source: 'simulation' }));
  assert.deepEqual(availableComparisonYears(references, months, 2028), [2027, 2026, 2025]);
  assert.deepEqual(availableComparisonYears(references, months, 2029), [2028, 2027, 2026]);
  assert.deepEqual(availableComparisonYears(references, [], 2029), [2026], 'An unavailable year is not substituted with an older year outside the comparison window');
  assert.deepEqual(availableComparisonYears([], [{ ...months[0], sales: null, cost: null, closing: null }], 2028), []);
  assert.deepEqual(availableHistoricalYears(references), [2026, 2025, 2024], 'Plans are never presented as observed BigQuery history');
});

test('historical comparisons use monthly aggregates, and never change scenario references or overrides', () => {
  const references = [...history, { ...history[0], year: 2025, sales: 200, cost: 150, closing: 250 }];
  const before = structuredClone(references);
  const scenarioInputs = { ...inputs, monthlySales: { '2027-3': 333 } };
  const scenarioBefore = simulateInventory(buildProjectionContext(references), scenarioInputs);
  assert.equal(historicalComparison(references, 2025, 1, 'sales').value, 200);
  assert.equal(historicalComparison(references, 2025, 1, 'margin').value, 25);
  assert.equal(historicalComparison(references, 2025, 1, 'closing').value, 250);
  for (const year of availableHistoricalYears(references)) {
    for (const field of ['sales', 'margin', 'receipts', 'cost', 'closing']) historicalComparison(references, year, 3, field);
  }
  assert.deepEqual(references, before);
  assert.deepEqual(simulateInventory(buildProjectionContext(references), scenarioInputs), scenarioBefore);
});

test('missing rows, skeletons, duplicate monthly rows and unproven zeros stay missing', () => {
  const row = history[0];
  assert.equal(historicalComparison([], 2026, 1, 'sales').value, null);
  assert.equal(historicalComparison([row, row], 2026, 1, 'sales').value, null);
  for (const field of ['sales', 'margin', 'cost', 'closing']) {
    assert.equal(historicalComparison([{ ...row, quality: 'unverified' }], 2026, 1, field).value, null);
  }
  assert.equal(historicalComparison([{ ...row, sales: 0, salesEvidence: 0 }], 2026, 1, 'sales').value, null);
  assert.equal(historicalComparison([{ ...row, cost: 0 }], 2026, 1, 'cost').value, null);
  assert.equal(historicalComparison([{ ...row, closing: 0 }], 2026, 1, 'closing').value, null);
  assert.equal(historicalComparison([{ ...row, cost: 110 }], 2026, 1, 'margin').comparable, false);
  assert.equal(historicalComparison([{ ...row, source: 'demo-history' }], 2026, 1, 'sales').value, null);
});

test('historical receipts use zero for absent amounts and keep existing amounts without requiring nonzero evidence', () => {
  const row = { ...history[0], year: 2025, month: 10, receiptsEvidence: 0 };
  assert.equal(historicalComparison([], 2025, 10, 'receipts').value, 0);
  for (const quality of ['observed', 'unverified']) {
    for (const receipts of [0, null, undefined, Number.NaN, Number.POSITIVE_INFINITY]) {
      const result = historicalComparison([{ ...row, quality, receipts }], 2025, 10, 'receipts');
      assert.equal(result.value, 0);
      assert.equal(result.comparable, true);
    }
    for (const receipts of [10.95542625, -1.23456789]) {
      assert.equal(historicalComparison([{ ...row, quality, receipts }], 2025, 10, 'receipts').value, receipts);
    }
  }
  assert.equal(historicalComparison([row, row], 2025, 10, 'receipts').value, null, 'Duplicate aggregates still require review');
});

test('Toolbox feeds 2027 once, preserves precision and manual priority without changing 2028-2029 sales rules', () => {
  const base = { year: 2027, origin: 'Estimado 2027_E — Toolbox', values: Object.fromEntries(Array.from({ length: 12 }, (_, i) => [i + 1, 117.123456])) };
  const original = simulateInventory(context, inputs);
  const toolbox = simulateInventory(context, { ...inputs, yearSalesBase: base });
  assert.equal(get(toolbox, 2027, 1).sales, 117.123456);
  assert.equal(get(toolbox, 2027, 1).cost, 70.27);
  assert.equal(get(toolbox, 2027, 1).receipts, get(original, 2027, 1).receipts);
  assert.equal(get(toolbox, 2027, 1).margin, get(original, 2027, 1).margin);
  assert.equal(get(toolbox, 2028, 1).sales, get(original, 2028, 1).sales);
  assert.equal(get(toolbox, 2029, 1).sales, get(original, 2029, 1).sales);
  assert.notEqual(get(toolbox, 2029, 12).closing, get(original, 2029, 12).closing);
  assert.ok(Math.abs(summarizePlan(toolbox.months, 2027).sales - 1405.481472) < 1e-9);
  const manual = simulateInventory(context, { ...inputs, yearSalesBase: base, monthlySales: { '2027-3': 200 } });
  assert.equal(get(manual, 2027, 3).sales, 200);
  for (let i = 1; i < manual.months.length; i++) assert.equal(manual.months[i].opening, manual.months[i - 1].closing);
});

test('Toolbox missing months never fall back to history and source zeros stay mathematically valid', () => {
  const missing = simulateInventory(context, { ...inputs, yearSalesBase: { year: 2027, origin: 'Toolbox', values: { 1: 100 } } });
  assert.equal(get(missing, 2027, 2).sales, null);
  assert.equal(get(missing, 2027, 3).opening, null);
  const zeros = simulateInventory(context, { ...inputs, yearSalesBase: { year: 2027, origin: 'Toolbox', values: Object.fromEntries(Array.from({ length: 12 }, (_, i) => [i + 1, 0])) } });
  assert.equal(get(zeros, 2027, 1).sales, 0);
  assert.equal(get(zeros, 2027, 1).cost, 0);
  assert.equal(get(zeros, 2027, 1).closing, get(zeros, 2027, 1).opening + 60);
  assert.equal(variationFromSales(0, 100), 0);
  assert.equal(salesFromVariation(0, 10), null);
});

test('automatic next-year PPTO supplies exact sales without growth and preserves other years and manual edits', () => {
  const budget = buildInventoryBudget('KEDS', 'CALZADO', null, Array.from({ length: 12 }, (_, index) => ({
    month: index + 1, records: 1, sales: 200.123456, nullRecords: 0, zeroRecords: 0, negativeRecords: 0,
    costSigned: -80, nullCostRecords: 0, positiveCostRecords: 0,
  })));
  const original = simulateInventory(context, inputs);
  const based = simulateInventory(context, { ...inputs, yearSalesBase: provisionalSalesBase(budget, 2026) });
  assert.ok(based.months.filter(row => row.year === 2027).every(row => row.sales === 200.123456 && row.salesOrigin === '2027 PPTO (provisorio)'));
  for (const year of [2028, 2029]) {
    for (let month = 1; month <= 12; month++) {
      assert.equal(get(based, year, month).sales, get(original, year, month).sales);
      assert.equal(get(based, year, month).margin, get(original, year, month).margin);
    }
  }
  const manual = simulateInventory(context, { ...inputs, yearSalesBase: provisionalSalesBase(budget, 2026), monthlySales: { '2027-3': 350 } });
  assert.equal(get(manual, 2027, 3).sales, 350);
  assert.equal(get(manual, 2027, 4).opening, get(manual, 2027, 3).closing);
  const missing = simulateInventory(context, { ...inputs, yearSalesBase: provisionalSalesBase(null, 2026) });
  assert.equal(get(missing, 2027, 1).sales, null);
  const partial = simulateInventory(context, { ...inputs, yearSalesBase: provisionalSalesBase({ ...budget, rows: budget.rows.slice(1) }, 2026) });
  assert.equal(get(partial, 2027, 1).sales, null);
  assert.equal(get(partial, 2027, 2).sales, 200.123456);
  const zero = simulateInventory(context, { ...inputs, yearSalesBase: provisionalSalesBase({ ...budget, rows: budget.rows.map(row => ({ ...row, sales: 0, status: 'zero' })) }, 2026) });
  assert.equal(get(zero, 2027, 1).sales, 0);
});

test('monthly Toolbox margin uses one stock engine, preserves manual priority and does not alter later-year margin rules', () => {
  const yearSalesBase = { year: 2027, origin: 'Toolbox', values: Object.fromEntries(Array.from({ length: 12 }, (_, i) => [i + 1, 100])) };
  const yearMarginBase = { year: 2027, origin: 'Margen Toolbox', values: Object.fromEntries(Array.from({ length: 12 }, (_, i) => [i + 1, 55.123456789])) };
  const before = simulateInventory(context, { ...inputs, yearSalesBase });
  const based = simulateInventory(context, { ...inputs, yearSalesBase, yearMarginBase });
  assert.equal(get(based, 2027, 3).margin, 55.123456789);
  assert.equal(get(based, 2027, 3).cost, 44.88);
  assert.equal(get(based, 2028, 3).margin, get(before, 2028, 3).margin);
  assert.equal(get(based, 2029, 3).sales, get(before, 2029, 3).sales);
  const manual = { '2027-3': 50 };
  const after = simulateInventory(context, { ...inputs, yearSalesBase, yearMarginBase, monthlyMargins: manual, monthlySales: { '2027-3': 200 } });
  assert.equal(get(after, 2027, 3).cost, 100);
  assert.equal(get(after, 2027, 3).marginOrigin, 'Supuesto manual mensual');
  assert.equal(get(after, 2027, 4).opening, get(after, 2027, 3).closing);
  for (let i = 1; i < after.months.length; i++) assert.equal(after.months[i].opening, after.months[i - 1].closing);
  assert.deepEqual(manual, { '2027-3': 50 });
  const refreshed = simulateInventory(context, { ...inputs, yearSalesBase, yearMarginBase: { ...yearMarginBase, values: { 3: 65 } }, monthlyMargins: manual });
  assert.equal(get(refreshed, 2027, 3).margin, 50);
  const restored = simulateInventory(context, { ...inputs, yearSalesBase, yearMarginBase, monthlyMargins: {} });
  assert.equal(get(restored, 2027, 3).margin, 55.123456789);
  const missing = simulateInventory(context, { ...inputs, yearSalesBase, yearMarginBase: { ...yearMarginBase, values: {} } });
  assert.equal(get(missing, 2027, 1).margin, null);
  assert.equal(get(missing, 2027, 1).cost, null);
});
