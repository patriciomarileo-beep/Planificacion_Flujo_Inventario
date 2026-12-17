import test from 'node:test';
import assert from 'node:assert/strict';
import { calculatePlanningFinancialDays, calculatePlanningReceiptsFromFinancialDays, planningFinancialDaysCell, planningFinancialPeriodCells } from './planning-financial-days.ts';

const row = (year, month, cost, closing = 1000) => ({ year, month, cost, closing });
const yearRows = (year, cost = 100, closing = 1000) => Array.from({ length: 12 }, (_, index) => row(year, index + 1, cost, closing));
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`);
const editableRows = () => yearRows(2027, 270, 1000).map(point => ({ ...point, opening: 1000, adjustments: 0, readOnly: point.month === 1 }));

test('editing financial days solves the same monthly inventory equation using cumulative daily cost', () => {
  const rows = editableRows();
  rows[0].cost = 200; rows[1].cost = 300;
  rows[1].adjustments = 50;
  const before = structuredClone(rows);
  const target = calculatePlanningReceiptsFromFinancialDays(rows, 2027, 2, 120);
  assert.equal(target.canEdit, true); assert.equal(target.error, null);
  near(target.receipts, 250); near(target.targetClosing, 1000);
  const closing = rows[1].opening + target.receipts + rows[1].adjustments - rows[1].cost;
  near(calculatePlanningFinancialDays(rows.map(point => point.month === 2 ? { ...point, closing } : point), 2027, 2).value, 120);
  assert.deepEqual(rows, before);
});

test('financial-day targets respect negative adjustments, true zero receipts and zero target days', () => {
  const rows = editableRows(); rows[1].opening = 270; rows[1].adjustments = 0;
  const zero = calculatePlanningReceiptsFromFinancialDays(rows, 2027, 2, 0);
  assert.equal(zero.receipts, 0); assert.equal(zero.targetClosing, 0);
  rows[1].opening = 1000; rows[1].adjustments = -50;
  near(calculatePlanningReceiptsFromFinancialDays(rows, 2027, 2, 120).receipts, 400);
});

test('an impossible target reports its minimum without creating negative or clamped receipts', () => {
  const rows = editableRows(), before = structuredClone(rows);
  const result = calculatePlanningReceiptsFromFinancialDays(rows, 2027, 2, 60);
  assert.equal(result.canEdit, true); assert.equal(result.receipts, null);
  near(result.minimumDays, 730 / 9);
  assert.match(result.error, /ingresos negativos/);
  assert.deepEqual(rows, before);
  const minimum = calculatePlanningReceiptsFromFinancialDays(rows, 2027, 2, result.minimumDays);
  assert.equal(minimum.receipts, 0); assert.equal(minimum.error, null);
});

test('readonly months, missing or duplicate costs and unavailable balances never produce an editable target', () => {
  const rows = editableRows();
  assert.equal(calculatePlanningReceiptsFromFinancialDays(rows, 2027, 1, 120).canEdit, false);
  for (const invalid of [rows.filter(point => point.month !== 1), [...rows, rows[0]],
    rows.map(point => point.month === 1 ? { ...point, cost: null } : point),
    rows.map(point => ({ ...point, cost: 0 })), rows.map(point => ({ ...point, cost: -100 })),
    rows.map(point => point.month === 2 ? { ...point, opening: null } : point),
    rows.map(point => point.month === 2 ? { ...point, adjustments: null } : point)]) {
    const result = calculatePlanningReceiptsFromFinancialDays(invalid, 2027, 2, 120);
    assert.equal(result.canEdit, false); assert.equal(result.receipts, null); assert.ok(result.error);
  }
});

test('decimal targets retain original source precision and invalid or overflowing targets cannot change receipts', () => {
  const rows = editableRows().map(point => ({ ...point, cost: 270.123456789 }));
  const result = calculatePlanningReceiptsFromFinancialDays(rows, 2027, 2, 120.123456789);
  near(result.receipts, 120.123456789 * (270.123456789 / 30) - 1000 + 270.123456789);
  for (const target of [null, NaN, Infinity, -1, Number.MAX_VALUE]) {
    const invalid = calculatePlanningReceiptsFromFinancialDays(rows, 2027, 2, target);
    assert.equal(invalid.receipts, null); assert.ok(invalid.error);
  }
});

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

test('missing accumulated costs default days to zero, while duplicate months still require review', () => {
  const complete = yearRows(2026);
  for (const rows of [complete.filter(point => point.month !== 2), [...complete, complete[1]],
    ...[null, undefined, NaN, Infinity].map(cost => complete.map(point => point.month === 2 ? { ...point, cost } : point))]) {
    const result = calculatePlanningFinancialDays(rows, 2026, 3);
    const duplicated = rows.length > complete.length;
    assert.equal(result.status, duplicated ? 'pending' : 'defaulted');
    assert.equal(result.value, duplicated ? null : 0);
    assert.equal(result.cumulativeCost, null);
  }
  const absent = calculatePlanningFinancialDays([], 2026, 1);
  assert.equal(absent.status, 'defaulted');
  assert.equal(absent.value, 0);
  assert.match(absent.description, /se considera 0/);
  assert.equal(calculatePlanningFinancialDays(yearRows(2026, 100, null), 2026, 1).value, 0);
});

test('zero costs and zero stock yield zero days, including a zero accumulated denominator', () => {
  const rows = [row(2026, 1, 0), row(2026, 2, 200, 0)];
  assert.equal(calculatePlanningFinancialDays(rows, 2026, 2).value, 0);
  const zero = calculatePlanningFinancialDays(yearRows(2026, 0), 2026, 6);
  assert.equal(zero.status, 'defaulted');
  assert.equal(zero.value, 0);
  assert.equal(planningFinancialDaysCell(zero).value, 0);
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
  assert.equal(calculatePlanningFinancialDays([row(2026, 1, 100), row(2026, 2, -100)], 2026, 2).value, 0);
});

test('H1 averages January–June, H2 July–December and annual days all twelve months without prior rounding', () => {
  const rows = yearRows(2026, 300).map(point => ({ ...point, closing: point.month * 100 + 1.23456789 }));
  const read = month => calculatePlanningFinancialDays(rows, 2026, month);
  const periods = planningFinancialPeriodCells(read);
  near(periods[1].value, 35.123456789);
  near(periods[2].value, 95.123456789);
  near(periods.year.value, 65.123456789);
  assert.match(periods[1].provenance, /H1: enero–junio/);
  assert.match(periods[2].provenance, /H2: julio–diciembre/);
  assert.match(periods.year.provenance, /12 valores mensuales \/ 12/);
  assert.equal(periods.year.dayDecimals, 0);
});

test('period averages include true and defaulted zero months and retain negative values', () => {
  const rows = yearRows(2026, 300, 1000);
  rows[0].closing = 0; rows[1].closing = null;
  for (let index = 6; index < 12; index++) rows[index].closing = -1000;
  const periods = planningFinancialPeriodCells(month => calculatePlanningFinancialDays(rows, 2026, month));
  near(periods[1].value, 400 / 6);
  assert.equal(periods[2].value, -100);
  near(periods.year.value, -200 / 12);
  assert.equal(periods.year.negative, true);
  const empty = planningFinancialPeriodCells(month => calculatePlanningFinancialDays([], 2026, month));
  for (const period of [1, 2, 'year']) assert.equal(empty[period].value, 0);
});

test('an unavailable monthly value blocks its semester and annual average without changing the other semester', () => {
  const rows = yearRows(2026, 300, 1000);
  for (const invalid of [[...rows, rows[7]], rows.map(point => ({ ...point, cost: Number.MAX_VALUE }))]) {
    const periods = planningFinancialPeriodCells(month => calculatePlanningFinancialDays(invalid, 2026, month));
    assert.equal(periods[2].value, null);
    assert.equal(periods.year.value, null);
    if (invalid.length > rows.length) {
      assert.equal(periods[1].value, 100);
      assert.equal(periods[2].emptyLabel, 'Pendiente');
      assert.match(periods[2].provenance, /Meses pendientes o no calculables: 8, 9, 10, 11, 12/);
    } else assert.equal(periods.year.emptyLabel, 'No calculable');
  }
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
