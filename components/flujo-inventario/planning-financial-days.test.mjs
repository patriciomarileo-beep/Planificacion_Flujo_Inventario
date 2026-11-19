import test from 'node:test';
import assert from 'node:assert/strict';
import { calculatePlanningFinancialDays, planningFinancialDaysCell, planningFinancialPeriodCells } from './planning-financial-days.ts';

const row = (year, month, cost, closing = 1000) => ({ year, month, cost, closing });
const yearRows = (year, cost = 100, closing = 1000) => Array.from({ length: 12 }, (_, index) => row(year, index + 1, cost, closing));
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`);

test('confirmed example uses stock divided by cumulative cost per day: 1000 / (500 / 60) = 120', () => {
  const result = calculatePlanningFinancialDays([row(2026, 1, 200), row(2026, 2, 300)], 2026, 2);
  assert.equal(result.status, 'available');
  near(result.value, 120);
  assert.equal(result.cumulativeCost, 500);
  assert.equal(result.periodDays, 60);
  near(result.dailyCost, 500 / 60);
});

test('each month accumulates January through that month of the selected year, ignoring later and other-year costs', () => {
  const selected = yearRows(2026).map(point => ({ ...point, cost: point.month * 100 }));
  const rows = [...yearRows(2025, 999999), ...selected, ...yearRows(2027, 999999)];
  for (const month of [1, 2, 3, 6, 12]) {
    const result = calculatePlanningFinancialDays(rows, 2026, month);
    const cost = 100 * month * (month + 1) / 2;
    assert.equal(result.cumulativeCost, cost);
    assert.equal(result.periodDays, 30 * month);
    near(result.value, 1000 / (cost / (30 * month)));
  }
  assert.equal(calculatePlanningFinancialDays(rows, 2027, 1).cumulativeCost, 999999);
});

test('historical and projected sheet months are combined and unrelated missing fields do not block the formula', () => {
  const rows = yearRows(2026).map(point => ({ ...point, readOnly: point.month <= 9, sales: null,
    receipts: null, opening: null, missing: ['venta pendiente'], closing: point.month === 10 ? 1000 : null }));
  const result = calculatePlanningFinancialDays(rows, 2026, 10);
  assert.equal(result.value, 300);
  assert.equal(result.cumulativeCost, 1000);
  assert.equal(result.periodDays, 300);
});

test('missing, duplicated or nonfinite accumulated costs stay pending and never fall back to zero', () => {
  const complete = yearRows(2026);
  for (const rows of [complete.filter(point => point.month !== 2), [...complete, complete[1]],
    ...[null, undefined, NaN, Infinity].map(cost => complete.map(point => point.month === 2 ? { ...point, cost } : point))]) {
    const result = calculatePlanningFinancialDays(rows, 2026, 3);
    assert.equal(result.status, 'pending');
    assert.equal(result.value, null);
    assert.equal(result.cumulativeCost, null);
  }
  assert.equal(calculatePlanningFinancialDays([], 2026, 1).status, 'pending');
});

test('zero costs and zero stock are legitimate values, while a zero accumulated denominator is not calculable', () => {
  const rows = [row(2026, 1, 0), row(2026, 2, 200, 0)];
  assert.equal(calculatePlanningFinancialDays(rows, 2026, 2).value, 0);
  const zero = calculatePlanningFinancialDays(yearRows(2026, 0), 2026, 6);
  assert.equal(zero.status, 'not-calculable');
  assert.equal(zero.value, null);
  assert.equal(planningFinancialDaysCell(zero).emptyLabel, 'No calculable');
  for (const month of [0, 13, 1.5]) assert.equal(calculatePlanningFinancialDays(rows, 2026, month).status, 'not-calculable');
});

test('original precision and signed stock or cost adjustments are retained independently of display rounding', () => {
  const result = calculatePlanningFinancialDays(yearRows(2026, 731.123456789, 2389.461234567), 2026, 6);
  near(result.value, 2389.461234567 / ((6 * 731.123456789) / 180));
  assert.notEqual(result.value, Number(result.value.toFixed(2)));
  const cell = planningFinancialDaysCell(result, 'financial-days-2026-6');
  assert.equal(cell.value, result.value);
  assert.equal(cell.dayDecimals, 0);
  assert.equal(cell.testId, 'financial-days-2026-6');
  const negative = calculatePlanningFinancialDays(yearRows(2026, 100, -1000), 2026, 6);
  assert.equal(negative.value, -300);
  assert.equal(planningFinancialDaysCell(negative).negative, true);
  assert.equal(calculatePlanningFinancialDays([row(2026, 1, 100), row(2026, 2, -50)], 2026, 2).value, 1200);
  assert.equal(calculatePlanningFinancialDays([row(2026, 1, 100), row(2026, 2, -100)], 2026, 2).status, 'not-calculable');
});

test('semesters use June and December closing values, and annual days reuse December instead of summing monthly days', () => {
  const rows = yearRows(2026).map(point => ({ ...point, cost: point.month * 100, closing: point.month * 200 }));
  const read = month => calculatePlanningFinancialDays(rows, 2026, month);
  const periods = planningFinancialPeriodCells(read);
  assert.equal(periods[1].value, read(6).value);
  assert.equal(periods[2].value, read(12).value);
  assert.equal(periods.year.value, read(12).value);
  assert.notEqual(periods.year.value, rows.reduce((sum, point) => sum + read(point.month).value, 0));
  assert.match(periods[2].provenance, /acumulado enero–diciembre/);
});

test('editing one cost updates that month and later accumulated days, while a stock edit affects only its own month', () => {
  const rows = yearRows(2026);
  const before = structuredClone(rows);
  const costEdit = rows.map(point => point.month === 3 ? { ...point, cost: 300 } : point);
  const stockEdit = rows.map(point => point.month === 3 ? { ...point, closing: 2000 } : point);
  for (let month = 1; month <= 12; month++) {
    const base = calculatePlanningFinancialDays(rows, 2026, month);
    const editedCost = calculatePlanningFinancialDays(costEdit, 2026, month);
    const editedStock = calculatePlanningFinancialDays(stockEdit, 2026, month);
    if (month < 3) assert.equal(editedCost.value, base.value);
    else assert.notEqual(editedCost.value, base.value);
    if (month === 3) assert.equal(editedStock.value, base.value * 2);
    else assert.equal(editedStock.value, base.value);
  }
  assert.deepEqual(rows, before);
});
