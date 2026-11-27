import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
registerHooks({ resolve(specifier, context, next) {
  if (specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier)) {
    try { return next(specifier + '.ts', context); } catch { /* normal resolution */ }
  }
  return next(specifier, context);
} });
const { calculatePlanningCoverageDays, planningCoverageDaysCell, planningCoveragePeriodCells } = await import('./planning-coverage-days.ts');
const { buildProjectionContext, simulateInventory } = await import('./projection-model.ts');
const { scenarioYearMonths } = await import('./scenario-year.ts');

const yearRows = (year, cost = 100, closing = 1000) => Array.from({ length: 12 }, (_, i) => ({ year, month: i + 1, cost, closing }));
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`);

test('January uses February through next January; December uses the entire next year', () => {
  const rows = [...yearRows(2027).map(row => ({ ...row, cost: row.month * 100 })), ...yearRows(2028, 200)];
  const january = calculatePlanningCoverageDays(rows, 2027, 1);
  assert.equal(january.futureCost, 7900);
  near(january.value, 1000 / (7900 / 360));
  assert.match(january.description, /2\/2027 a 1\/2028/);
  const december = calculatePlanningCoverageDays(rows, 2027, 12);
  assert.equal(december.futureCost, 2400);
  assert.equal(december.value, 150);
  assert.match(december.description, /1\/2028 a 12\/2028/);
});

test('only the next twelve calendar months count, regardless of row order and current cost', () => {
  const rows = [...yearRows(2027), ...yearRows(2028, 200), ...yearRows(2029, 999999)];
  const before = structuredClone(rows);
  const result = calculatePlanningCoverageDays([...rows].reverse(), 2027, 6);
  assert.equal(result.futureCost, 1800);
  near(result.value, 200);
  const edited = rows.map(row => row.year === 2027 && row.month === 6 ? { ...row, cost: null } : row);
  assert.equal(calculatePlanningCoverageDays(edited, 2027, 6).value, result.value);
  assert.deepEqual(rows, before);
});

test('missing, duplicated and nonfinite future costs stay pending; no partial twelve-month sums', () => {
  const rows = [...yearRows(2027), ...yearRows(2028)];
  for (const incomplete of [rows.filter(row => !(row.year === 2028 && row.month === 1)), [...rows, rows[12]],
    ...[null, undefined, NaN, Infinity].map(cost => rows.map(row => row.year === 2028 && row.month === 1 ? { ...row, cost } : row))]) {
    const result = calculatePlanningCoverageDays(incomplete, 2027, 6);
    assert.equal(result.value, null);
    assert.equal(result.futureCost, null);
    assert.equal(result.status, 'pending');
    assert.match(result.description, /1\/2028/);
    assert.equal(planningCoverageDaysCell(result).emptyLabel, '0');
  }
  assert.equal(calculatePlanningCoverageDays(yearRows(2029), 2029, 12).status, 'pending');
});

test('zero or missing stock, zero denominators, negative stock and original precision are handled explicitly', () => {
  const rows = [...yearRows(2027), ...yearRows(2028)];
  for (const closing of [null, undefined, NaN, Infinity]) {
    assert.equal(calculatePlanningCoverageDays(rows.map(row => ({ ...row, closing })), 2027, 1).status, 'pending');
  }
  assert.equal(calculatePlanningCoverageDays(rows.map(row => ({ ...row, closing: 0 })), 2027, 1).value, 0);
  assert.equal(calculatePlanningCoverageDays(rows.map(row => ({ ...row, cost: 0 })), 2027, 1).status, 'not-calculable');
  const noConsumption = calculatePlanningCoverageDays(rows.map(row => ({ ...row, cost: 0 })), 2027, 1);
  assert.equal(planningCoverageDaysCell(noConsumption).emptyLabel, '—');
  assert.equal(planningCoverageDaysCell(noConsumption).value, null);
  assert.match(planningCoverageDaysCell(noConsumption).provenance, /denominador cero/);
  assert.equal(calculatePlanningCoverageDays(rows.map(row => ({ ...row, cost: row.month === 2 ? 0 : 100 })), 2027, 1).status, 'available');
  const precise = calculatePlanningCoverageDays(rows.map(row => ({ ...row, cost: 731.123456789, closing: -2389.461234567 })), 2027, 1);
  near(precise.value, -2389.461234567 / (12 * 731.123456789 / 360));
  assert.notEqual(precise.value, Number(precise.value.toFixed(2)));
  assert.equal(planningCoverageDaysCell(precise).negative, true);
  for (const month of [0, 13, 1.5]) assert.equal(calculatePlanningCoverageDays(rows, 2027, month).status, 'not-calculable');
  assert.equal(calculatePlanningCoverageDays(rows.map(row => ({ ...row, cost: 1e308 })), 2027, 1).status, 'not-calculable');
});

test('period columns use June or December coverage without adding monthly days', () => {
  const rows = [...yearRows(2027), ...yearRows(2028, 200)];
  const read = month => calculatePlanningCoverageDays(rows, 2027, month);
  const periods = planningCoveragePeriodCells(read);
  assert.equal(periods[1].value, read(6).value);
  assert.equal(periods[2].value, read(12).value);
  assert.equal(periods.year.value, read(12).value);
  assert.notEqual(periods.year.value, yearRows(2027).reduce((sum, row) => sum + read(row.month).value, 0));
});

test('saved plan and manual cost edits feed coverage across year boundaries through the actual scenario', () => {
  const history = yearRows(2026, 60, 1000).map(row => ({ ...row, opening: 1000, receipts: 60, sales: 100,
    adjustments: 0, margin: 40, source: 'bigquery', quality: 'observed', salesEvidence: 1, receiptsEvidence: 1 }));
  const context = buildProjectionContext(history);
  const inputs = { growth: 0, margin: 40, manualOpening: null, salesBases: {}, receipts: {}, adjustments: {} };
  const baseline = simulateInventory(context, inputs);
  const saved = scenarioYearMonths(baseline.months, history, 2028).map(row => ({ ...row, cost: 120, margin: -20 }));
  const result = simulateInventory(context, { ...inputs, savedMonths: saved, monthlyCosts: { '2028-1': 240 } });
  const calendar = [...scenarioYearMonths(result.months, history, 2027), ...scenarioYearMonths(result.months, history, 2028)];
  const coverage = calculatePlanningCoverageDays(calendar, 2027, 12);
  assert.equal(coverage.futureCost, 1560);
  near(coverage.value, calendar.find(row => row.year === 2027 && row.month === 12).closing / (1560 / 360));
});
