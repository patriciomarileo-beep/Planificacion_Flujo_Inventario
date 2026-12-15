import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
registerHooks({ resolve(specifier, context, next) {
  if (specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier) && !context.parentURL?.includes('/node_modules/')) {
    try { return next(specifier + '.ts', context); } catch { /* normal resolution */ }
  }
  return next(specifier, context);
} });
const { simulateInventory, buildProjectionContext } = await import('./projection-model.ts');
const { scenarioYearMonths } = await import('./scenario-year.ts');
const { allBrandsCalendars } = await import('./all-brands-calendars.ts');

const history = Array.from({ length: 12 }, (_, i) => ({ year: 2026, month: i + 1, opening: 100, closing: 100, receipts: 60,
  sales: 100, cost: 60, adjustments: 0, margin: 40, source: 'bigquery', quality: 'observed', salesEvidence: 1, receiptsEvidence: 1 }));
const context = buildProjectionContext(history);
const inputs = { growth: 0, margin: 40, manualOpening: null, salesBases: {}, receipts: {}, adjustments: {} };
const get = (result, year, month) => result.months.find(row => row.year === year && row.month === month);
const saved = (year = 2027) => Array.from({ length: 12 }, (_, i) => ({ year, month: i + 1, phase: 'projection',
  opening: 500 + i * 80, closing: 580 + i * 80, sales: 200, margin: 60, cost: 80, receipts: 160, adjustments: 0,
  salesOrigin: 'Guardado', receiptsOrigin: 'Guardado', missing: [] }));

test('a year without a stored plan keeps the existing engine exactly', () => {
  assert.deepEqual(simulateInventory(context, inputs), simulateInventory(context, { ...inputs, savedMonths: [] }));
  const otherYear = simulateInventory(context, { ...inputs, savedMonths: saved(2028) });
  assert.deepEqual(otherYear.months.filter(row => row.year === 2027), simulateInventory(context, inputs).months.filter(row => row.year === 2027));
});

test('stored values take precedence even if historical balances, Toolbox or generic assumptions changed', () => {
  const result = simulateInventory(buildProjectionContext(history.map(row => ({ ...row, closing: 999 }))), {
    ...inputs, growth: 20, margin: 1, savedMonths: saved(), yearSalesBase: { year: 2027, origin: 'New Toolbox', values: { 1: 9999 } },
  });
  for (const original of saved()) {
    const row = get(result, 2027, original.month);
    for (const field of ['opening', 'closing', 'sales', 'cost', 'margin', 'receipts', 'adjustments']) assert.equal(row[field], original[field]);
  }
  assert.equal(get(result, 2028, 1).opening, saved().at(-1).closing);
});

test('a multiple-brand total combines a saved plan with source-based values for an unsaved brand', () => {
  const source = (sales, cost) => ({
    sourcedSales: { '2027-1': { value: sales, origin: 'Toolbox' } },
    sourcedCosts: { '2027-1': { value: cost, origin: 'Toolbox' } },
    sourcedMargins: { '2027-1': { value: (1 - cost / sales) * 100, origin: 'Toolbox' } },
  });
  const savedBrand = simulateInventory(context, { ...inputs, ...source(999, 999), savedMonths: saved(), throughYear: 2027 });
  const unsavedBrand = simulateInventory(context, { ...inputs, ...source(300, 200), throughYear: 2027 });
  const calendars = [
    { brand: 'A', months: scenarioYearMonths(savedBrand.months, history, 2027) },
    { brand: 'B', months: scenarioYearMonths(unsavedBrand.months, history, 2027) },
  ];
  const [total] = allBrandsCalendars(calendars, [2027]);
  assert.equal(calendars[0].months[0].sales, 200);
  assert.equal(calendars[1].months[0].sales, 300);
  assert.equal(total.sales, 500);
  assert.equal(total.cost, 280);
  assert.ok(Math.abs(total.margin - 44) < 1e-10);
});

test('editing a stored month recalculates cost and all later balances; restoring returns to the snapshot', () => {
  const rows = saved();
  const before = structuredClone(rows);
  const edited = simulateInventory(context, { ...inputs, savedMonths: rows, monthlySales: { '2027-3': 300 } });
  assert.equal(get(edited, 2027, 3).cost, 120);
  assert.equal(get(edited, 2027, 3).closing, rows[2].closing - 40);
  assert.equal(get(edited, 2027, 12).closing, rows[11].closing - 40);
  assert.equal(get(edited, 2028, 1).opening, rows[11].closing - 40);
  const restored = simulateInventory(context, { ...inputs, savedMonths: rows, monthlySales: {} });
  assert.equal(get(restored, 2027, 12).closing, rows[11].closing);
  assert.deepEqual(rows, before);
});

test('nulls and exact precision survive loading; a missing month never turns into zero or a historical fallback', () => {
  const rows = saved(); rows[0].sales = 200.123456789;
  rows[5] = { ...rows[5], sales: null, margin: null, cost: null, closing: null, missing: ['venta base', 'margen'] };
  const result = simulateInventory(context, { ...inputs, savedMonths: rows });
  assert.equal(get(result, 2027, 1).sales, 200.123456789);
  assert.equal(get(result, 2027, 6).sales, null); assert.equal(get(result, 2027, 6).closing, null);
  assert.deepEqual(get(result, 2027, 6).missing, ['venta base', 'margen']);
});

test('saved historical months before the current engine base remain read-only and keep their values', () => {
  const rows = saved(2026).map(row => ({ ...row, readOnly: true, phase: 'bridge' }));
  const result = simulateInventory(context, { ...inputs, savedMonths: rows, monthlySales: { '2026-1': 999 } });
  const calendar = scenarioYearMonths(result.months, history, 2026);
  assert.equal(calendar.length, 12); assert.ok(calendar.every(row => row.readOnly));
  assert.equal(calendar[0].sales, 200); assert.equal(calendar[11].closing, rows[11].closing);
  assert.equal(get(result, 2027, 1).opening, rows[11].closing);
});

test('an older saved historical year does not displace a more recent observed opening', () => {
  const rows = saved(2024).map(row => ({ ...row, readOnly: true, phase: 'bridge' }));
  const result = simulateInventory(context, { ...inputs, savedMonths: rows });
  assert.equal(get(result, 2027, 1).opening, context.base.closing);
  assert.equal(scenarioYearMonths(result.months, history, 2024)[0].sales, 200);
});

test('manual cost on a saved sale derives its margin and sale edits preserve that percentage', () => {
  const rows = saved();
  const result = simulateInventory(context, { ...inputs, savedMonths: rows, monthlyCosts: { '2027-3': 150 } });
  assert.equal(get(result, 2027, 3).sales, 200); assert.equal(get(result, 2027, 3).cost, 150);
  assert.equal(get(result, 2027, 3).margin, 25); assert.equal(get(result, 2027, 12).closing, rows[11].closing - 70);
  const sale = simulateInventory(context, { ...inputs, savedMonths: rows, monthlySales: { '2027-3': 300 },
    salesMarginBases: { '2027-3': { sales: 200, cost: 150, manualSales: false } } });
  assert.equal(get(sale, 2027, 3).margin, 25); assert.equal(get(sale, 2027, 3).cost, 225);
});

test('loaded losses and credits keep their signs, while blank edits stay pending', () => {
  const rows = saved(); rows[2] = { ...rows[2], margin: -20, cost: 240, closing: rows[2].opening - 80 };
  const loaded = simulateInventory(context, { ...inputs, savedMonths: rows });
  assert.equal(get(loaded, 2027, 3).margin, -20); assert.equal(get(loaded, 2027, 3).cost, 240);
  const sale = simulateInventory(context, { ...inputs, savedMonths: rows, monthlySales: { '2027-3': 300 } });
  assert.equal(get(sale, 2027, 3).margin, -20); assert.equal(get(sale, 2027, 3).cost, 360);
  const blank = simulateInventory(context, { ...inputs, savedMonths: rows, monthlyCosts: { '2027-3': Number.NaN } });
  assert.equal(get(blank, 2027, 3).cost, null); assert.equal(get(blank, 2027, 3).closing, null);
});
