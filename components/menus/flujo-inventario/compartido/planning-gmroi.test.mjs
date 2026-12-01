import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
registerHooks({ resolve(specifier, context, next) {
  if (specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier)) {
    try { return next(specifier + '.ts', context); } catch {}
  }
  return next(specifier, context);
} });
const { calculatePlanningGmroi, planningGmroiCell, planningGmroiPeriodCells } = await import('./planning-gmroi.ts');

const yearRows = (year = 2027) => Array.from({ length: 12 }, (_, index) => ({ year, month: index + 1, sales: 400, closing: 1000 }));
const source = (year = 2027, amount = 100) => ({ source: 'bigquery', table: 'Toolbox', brand: 'KEDS', className: 'CALZADO',
  year, scenario: `${year}E`, executionDate: '2026-11-18',
  months: Array.from({ length: 12 }, (_, index) => ({ month: index + 1, value: amount, records: 3 })) });
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-10, `${actual} != ${expected}`);

test('February uses each monthly sales × accounting margin percent and the average of both closing stocks', () => {
  const rows = yearRows(), margins = source();
  rows[0] = { ...rows[0], sales: 100, closing: 500 };
  rows[1] = { ...rows[1], sales: 200, closing: 700 };
  margins.months[0].value = 20; // 20% of January sales.
  margins.months[1].value = 60; // 30% of February sales.
  const result = calculatePlanningGmroi(rows, margins, 2027, 2);
  assert.equal(result.status, 'available');
  assert.equal(result.cumulativeMargin, 80);
  assert.equal(result.cumulativeStock, 1200);
  assert.equal(result.annualizedMargin, 480);
  assert.equal(result.averageStock, 600);
  near(result.value, 0.8);
  near(calculatePlanningGmroi(rows, margins, 2027, 1).value, 0.48);
  assert.notEqual(result.value, ((100 + 200) * ((20 + 30) / 2) / 100 / 2 * 12) / 600);
});

test('only January through the selected month of the selected year participate, regardless of order', () => {
  const rows = [...yearRows(2026), ...yearRows(2027), ...yearRows(2028)], margins = source();
  const before = structuredClone({ rows, margins });
  assert.equal(calculatePlanningGmroi([...rows].reverse(), margins, 2027, 2).value, 1.2);
  rows.find(row => row.year === 2027 && row.month === 3).closing = null;
  margins.months[2].value = null;
  assert.equal(calculatePlanningGmroi(rows, margins, 2027, 2).value, 1.2);
  assert.equal(calculatePlanningGmroi(before.rows, before.margins, 2027, 12).value, 1.2);
  assert.equal(before.rows.length, rows.length);
});

test('missing, duplicated and nonfinite sales, margin or stocks leave the cumulative result pending', () => {
  const rows = yearRows(), margins = source();
  const rowCases = [rows.slice(1), [...rows, rows[0]],
    ...['sales', 'closing'].flatMap(field => [null, undefined, NaN, Infinity].map(value => rows.map(row => row.month === 1 ? { ...row, [field]: value } : row)))];
  for (const incomplete of rowCases) {
    const result = calculatePlanningGmroi(incomplete, margins, 2027, 2);
    assert.equal(result.status, 'pending');
    assert.equal(result.value, null);
    assert.equal(planningGmroiCell(result).emptyLabel, 'Pendiente');
  }
  for (const incomplete of [null, source(2026), { ...margins, scenario: '2027_E' },
    { ...margins, months: margins.months.slice(1) }, { ...margins, months: [...margins.months, margins.months[0]] },
    ...[null, NaN, Infinity].map(value => ({ ...margins, months: margins.months.map(row => row.month === 1 ? { ...row, value } : row) }))]) {
    assert.equal(calculatePlanningGmroi(rows, incomplete, 2027, 2).status, 'pending');
  }
});

test('zero margin is a real zero, negative results are preserved and zero average stock is not calculable', () => {
  const rows = yearRows();
  assert.equal(calculatePlanningGmroi(rows, source(2027, 0), 2027, 2).value, 0);
  const negative = calculatePlanningGmroi(rows, source(2027, -100), 2027, 2);
  assert.equal(negative.value, -1.2);
  assert.equal(planningGmroiCell(negative).negative, true);
  assert.equal(calculatePlanningGmroi(rows.map(row => ({ ...row, closing: -1000 })), source(), 2027, 2).value, -1.2);
  const cancelingStocks = rows.map(row => ({ ...row, closing: row.month === 1 ? 1000 : -1000 }));
  for (const result of [calculatePlanningGmroi(cancelingStocks, source(), 2027, 2),
    calculatePlanningGmroi(rows.map(row => ({ ...row, closing: 0 })), source(), 2027, 2)]) {
    assert.equal(result.status, 'not-calculable');
    assert.equal(result.value, null);
    assert.equal(planningGmroiCell(result).emptyLabel, '—');
  }
  // An individual zero closing stock is valid when the accumulated average is nonzero.
  rows[0].closing = 0;
  assert.equal(calculatePlanningGmroi(rows, source(), 2027, 2).value, 2.4);
});

test('confirmed zero sales and zero accounting margin contribute zero without blocking later GMROI', () => {
  const rows = yearRows(), margins = source();
  rows[0].sales = 0; margins.months[0].value = 0;
  const first = calculatePlanningGmroi(rows, margins, 2027, 1);
  assert.equal(first.status, 'available'); assert.equal(first.value, 0);
  const next = calculatePlanningGmroi(rows, margins, 2027, 2);
  assert.equal(next.status, 'available'); assert.equal(next.cumulativeMargin, 100); near(next.value, 0.6);
  margins.months[0].value = null;
  assert.equal(calculatePlanningGmroi(rows, margins, 2027, 2).status, 'pending');
  margins.months[0].value = -10;
  const loss = calculatePlanningGmroi(rows, margins, 2027, 2);
  assert.equal(loss.status, 'available'); assert.equal(loss.cumulativeMargin, 90); near(loss.value, 0.54);
  assert.match(loss.description, /ajustes con signo/);
  near(calculatePlanningGmroi(rows.map(row => ({ ...row, sales: 0 })), source(2027, 100), 2027, 2).value, 1.2);
});

test('original amounts and percentages retain their precision and period cells use closing YTD ratios', () => {
  const rows = yearRows().map(row => ({ ...row, sales: 473.891234567, closing: 1267.123456789 }));
  const margins = source(2027, 89.123456789), before = structuredClone({ rows, margins });
  const read = month => calculatePlanningGmroi(rows, margins, 2027, month);
  near(read(2).value, ((89.123456789 * 2 / 2) * 12) / 1267.123456789);
  assert.notEqual(read(2).value, Number(read(2).value.toFixed(2)));
  rows[11].closing = 2000;
  const periods = planningGmroiPeriodCells(read);
  assert.equal(periods[1].value, read(6).value);
  assert.equal(periods[2].value, read(12).value);
  assert.equal(periods.year.value, read(12).value);
  assert.notEqual(periods[2].value, read(6).value);
  assert.equal(planningGmroiCell(read(2)).unit, 'ratio');
  assert.deepEqual(margins, before.margins);
});

test('invalid periods and overflow never produce a finite GMROI or divide by zero', () => {
  for (const month of [0, 13, 1.5, NaN]) assert.equal(calculatePlanningGmroi(yearRows(), source(), 2027, month).status, 'not-calculable');
  assert.equal(calculatePlanningGmroi(yearRows(), source(), NaN, 1).status, 'not-calculable');
  assert.equal(calculatePlanningGmroi(yearRows(), source(2027, 1e308), 2027, 1).status, 'not-calculable');
});
