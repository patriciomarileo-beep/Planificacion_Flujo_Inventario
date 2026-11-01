import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
registerHooks({ resolve(specifier, context, next) {
  if (specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier)) {
    try { return next(specifier + '.ts', context); } catch { /* normal resolution */ }
  }
  return next(specifier, context);
} });
const { calculateProjectedFinancialDays, projectedFinancialDaysCell, projectedFinancialPeriodCells } = await import('./projected-financial-days.ts');
const { calculateInventoryDays, calculateInventoryTarget, createReceiptPlan, receiptPlanReducer, scenarioSignature } = await import('./inventory-target-model.ts');
const { calculateHistoricalFinancialDays } = await import('./historical-days.ts');
const { buildProjectionContext, simulateInventory } = await import('./projection-model.ts');
const { buildBrandReferencePlan, brandFinancialDays, brandMetric } = await import('./brand-plan-model.ts');
const { buildInventoryBudget } = await import('../../lib/inventory-budget.ts');

const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9 * Math.max(1, Math.abs(expected)), actual + ' != ' + expected);
function rows(stock = 1000) {
  return Array.from({ length: 12 }, (_, i) => ({
    year: 2027, month: i + 1, phase: 'projection', opening: stock, closing: stock, sales: (i + 1) * 20,
    margin: 50, cost: (i + 1) * 10, receipts: (i + 1) * 10, adjustments: 0, missing: [],
    salesOrigin: 'Test', receiptsOrigin: 'Test',
  }));
}
const mutate = (data, month, fields) => data.map(row => row.month === month ? { ...row, ...fields } : row);
function history(stock = 1000, cost = 40, sales = 100) {
  return [2025, 2026].flatMap(year => Array.from({ length: year === 2026 ? 7 : 12 }, (_, i) => ({
    year, month: i + 1, opening: stock, closing: stock, cost, sales, receipts: cost, adjustments: 0, margin: 60,
    quality: 'observed', source: 'bigquery', salesEvidence: 1, receiptsEvidence: 1, collections: 1,
  })));
}
const context = buildProjectionContext(history());
const inputs = { growth: 0, margin: 60, manualOpening: null, salesBases: {}, receipts: {}, adjustments: {} };

test('January, February, March, June and December use 30/60/90/180/360 days from original costs', () => {
  const source = rows();
  for (const month of [1, 2, 3, 6, 12]) {
    const result = calculateProjectedFinancialDays(source, 2027, month);
    const cost = 10 * month * (month + 1) / 2;
    assert.equal(result.periodDays, 30 * month);
    assert.equal(result.cumulativeCost, cost);
    close(result.value, 1000 / (cost / (30 * month)));
    assert.equal(result.status, 'available');
  }
  const july = calculateProjectedFinancialDays(source, 2027, 7);
  assert.equal(july.cumulativeCost, 280);
  assert.equal(july.periodDays, 210);
});

test('the new indicator never uses bridge costs, 2028 costs or months after the selected closing', () => {
  const source = rows();
  const future = [{ ...source[0], year: 2028, cost: null }, { ...source[0], year: 2026, cost: 999999 }];
  assert.deepEqual(calculateProjectedFinancialDays([...source, ...future], 2027, 12), calculateProjectedFinancialDays(source, 2027, 12));
  const changed = mutate(source, 7, { cost: null });
  assert.equal(calculateProjectedFinancialDays(changed, 2027, 6).status, 'available');
  assert.equal(calculateProjectedFinancialDays(changed, 2027, 7).status, 'pending');
});

test('missing, partial, invalid and zero-denominator scenarios remain distinct instead of fabricating zero days', () => {
  assert.equal(calculateProjectedFinancialDays([], 2027, 1).status, 'missing');
  assert.equal(calculateProjectedFinancialDays(rows().filter(row => row.month !== 2), 2027, 3).status, 'pending');
  for (const cost of [null, undefined, NaN, Infinity]) {
    assert.equal(calculateProjectedFinancialDays(mutate(rows(), 2, { cost }), 2027, 3).status, 'pending');
  }
  for (const closing of [null, undefined, NaN, Infinity]) {
    assert.equal(calculateProjectedFinancialDays(mutate(rows(), 3, { closing }), 2027, 3).status, 'pending');
  }
  assert.equal(calculateProjectedFinancialDays(rows().map(row => ({ ...row, cost: 0 })), 2027, 6).status, 'not-calculable');
  assert.equal(calculateProjectedFinancialDays([...rows(), rows()[0]], 2027, 1).status, 'pending');
  assert.equal(calculateProjectedFinancialDays(mutate(rows(), 3, { missing: ['margen'] }), 2027, 3).status, 'pending');
  for (const month of [0, 13, 1.5]) assert.equal(calculateProjectedFinancialDays(rows(), 2027, month).status, 'not-calculable');
});

test('confirmed projected zero stock and monthly zero costs are mathematically valid', () => {
  assert.equal(calculateProjectedFinancialDays(rows(0), 2027, 6).value, 0);
  const source = mutate(rows(), 2, { cost: 0 });
  close(calculateProjectedFinancialDays(source, 2027, 2).value, 1000 / (10 / 60));
});

test('signed stocks and costs are preserved and negative days carry a financial warning', () => {
  const negativeStock = calculateProjectedFinancialDays(rows(-1000), 2027, 6);
  assert.ok(negativeStock.value < 0);
  assert.match(negativeStock.description, /no representan una duración física/);
  assert.equal(projectedFinancialDaysCell(negativeStock).negative, true);
  assert.equal(projectedFinancialDaysCell(negativeStock).warning, 'Revisar signos');
  const source = rows().map(row => ({ ...row, cost: -row.cost }));
  close(calculateProjectedFinancialDays(source, 2027, 6).value, -calculateProjectedFinancialDays(rows(), 2027, 6).value);
  assert.match(calculateProjectedFinancialDays(source, 2027, 6).description, /Costo negativo conservado/);
  const cancelled = mutate(mutate(rows(), 1, { cost: 10 }), 2, { cost: -10 });
  assert.equal(calculateProjectedFinancialDays(cancelled, 2027, 2).status, 'not-calculable');
});

test('original precision is retained; display formatting is a separate cell instruction', () => {
  const source = rows(2389.461234567).map(row => ({ ...row, cost: 731.123456789 }));
  const result = calculateProjectedFinancialDays(source, 2027, 6);
  close(result.value, 2389.461234567 / ((6 * 731.123456789) / 180));
  assert.notEqual(result.value, Math.round(result.value * 100) / 100);
  const cell = projectedFinancialDaysCell(result);
  assert.equal(cell.dayDecimals, 2);
  assert.equal(cell.value, result.value);
  assert.match(cell.provenance, /alcance de colecciones diferente/);
  assert.match(cell.provenance, /Clase completa/);
});

test('semesters and annual cells reuse June and December values, statuses and provenance', () => {
  const source = rows();
  const periods = projectedFinancialPeriodCells(month => calculateProjectedFinancialDays(source, 2027, month));
  close(periods[1].value, calculateProjectedFinancialDays(source, 2027, 6).value);
  close(periods[2].value, calculateProjectedFinancialDays(source, 2027, 12).value);
  assert.equal(periods.year.value, periods[2].value);
  assert.match(periods[1].provenance, /junio/);
  assert.match(periods.year.provenance, /diciembre/);
  const zero = projectedFinancialPeriodCells(month => calculateProjectedFinancialDays(source.map(row => ({ ...row, cost: 0 })), 2027, month));
  assert.equal(zero.year.emptyLabel, 'No calculable');
});

test('editing March sales changes subsequent accumulated costs and days without changing January or February', () => {
  const base = simulateInventory(context, inputs), edited = simulateInventory(context, { ...inputs, monthlySales: { '2027-3': 300 } });
  for (let month = 1; month <= 12; month++) {
    const a = calculateProjectedFinancialDays(base.months, 2027, month), b = calculateProjectedFinancialDays(edited.months, 2027, month);
    if (month < 3) assert.equal(a.value, b.value);
    else { assert.notEqual(a.value, b.value); close(b.cumulativeCost - a.cumulativeCost, 80); }
  }
  for (let i = 1; i < edited.months.length; i++) assert.equal(edited.months[i].opening, edited.months[i - 1].closing);
  assert.deepEqual(base.months.filter(row => row.year >= 2028).map(row => row.cost), edited.months.filter(row => row.year >= 2028).map(row => row.cost));
});

test('editing margin changes costs; editing receipts changes stock without manufacturing a cost change', () => {
  const base = simulateInventory(context, inputs);
  const margin = simulateInventory(context, { ...inputs, monthlyMargins: { '2027-3': 20 } });
  assert.notEqual(calculateProjectedFinancialDays(margin.months, 2027, 6).cumulativeCost, calculateProjectedFinancialDays(base.months, 2027, 6).cumulativeCost);
  const arrivals = simulateInventory(context, { ...inputs, receipts: { '2027-3': 500 } });
  for (let month = 3; month <= 12; month++) {
    const a = calculateProjectedFinancialDays(base.months, 2027, month), b = calculateProjectedFinancialDays(arrivals.months, 2027, month);
    assert.equal(a.cumulativeCost, b.cumulativeCost);
    assert.notEqual(a.closing, b.closing);
    assert.notEqual(a.value, b.value);
  }
});

test('calculating the visual indicator leaves inventory-target formulas, inputs and scenarios untouched', () => {
  const simulation = simulateInventory(context, inputs), before = structuredClone(simulation);
  const targets = [calculateInventoryTarget(simulation.months, 2027, 1, 110), calculateInventoryTarget(simulation.months, 2027, 2, 110)];
  const signatures = scenarioSignature(simulation.months);
  for (let month = 1; month <= 12; month++) calculateProjectedFinancialDays(simulation.months, 2027, month);
  assert.deepEqual(simulation, before);
  assert.equal(scenarioSignature(simulation.months), signatures);
  assert.deepEqual([calculateInventoryTarget(simulation.months, 2027, 1, 110), calculateInventoryTarget(simulation.months, 2027, 2, 110)], targets);
  close(targets[1].dailyCost, calculateInventoryDays(simulation.months, 2027, 12).totalCost / 180);
  close(targets[1].targetStock, 110 * targets[1].dailyCost);
  assert.equal(calculateHistoricalFinancialDays(5644.120711, 866.4695041779264, 1).toFixed(2), '195.42');
});

function brandSource() {
  const snapshot = { snapshotTime: '2026-11-01T00:00:00Z', executionDate: '2026-11-01', businesses: ['BRICK & LIFE'] };
  return { source: 'bigquery', brand: 'CATERPILLAR', year: 2027, scenario: '2027_E', ...snapshot,
    classes: [['CALZADO', 1000, 40, 100], ['VESTUARIO', 4000, 210, 300]].map(([className, stock, cost, sales]) => ({
      className, history: history(stock, cost, sales), warnings: [], blocked: [],
      budget: buildInventoryBudget('CATERPILLAR', className, snapshot, Array.from({ length: 12 }, (_, i) => ({
        month: i + 1, records: 1, nullRecords: 0, zeroRecords: 0, negativeRecords: 0, sales: sales + i * 10,
        costSigned: -(cost + i * 5), nullCostRecords: 0, positiveCostRecords: 0,
      }))),
    })), estimatedBytes: 0, processedBytes: 0, billedBytes: 0 };
}
test('Total Marca consolidates class amounts before dividing, with no averaging or future-year requirement', () => {
  const source = brandSource(), before = structuredClone(source), plan = buildBrandReferencePlan(source);
  const month = 6, stock = plan.included.reduce((sum, c) => sum + c.months.find(row => row.year === 2027 && row.month === month).closing, 0);
  const cost = plan.included.reduce((sum, c) => sum + c.months.filter(row => row.year === 2027 && row.month <= month).reduce((sum, row) => sum + row.cost, 0), 0);
  close(brandMetric(plan, 'days', month), stock / (cost / 180));
  assert.notEqual(brandMetric(plan, 'days', month), plan.included.reduce((sum, c) => sum + brandMetric(plan, 'days', month, c), 0) / plan.included.length);
  const december = brandMetric(plan, 'days', 12);
  for (const row of plan.months) if (row.year === 2028) row.cost = null;
  assert.equal(brandMetric(plan, 'days', 12), december);
  assert.deepEqual(source, before);
});
test('excluded or missing brand classes remain pending even when included-class monetary totals exist', () => {
  const source = brandSource(), plan = buildBrandReferencePlan(source, ['ACCESORIOS']);
  assert.equal(plan.partial, true);
  assert.notEqual(brandMetric(plan, 'sales', 1), null);
  assert.equal(brandFinancialDays(plan, 1).status, 'pending');
  assert.match(brandFinancialDays(plan, 1).description, /ACCESORIOS/);
  assert.equal(brandMetric(plan, 'days', 1), null);
});

test('real snapshot controls demonstrate that only the indicator window changes', () => {
  const controls = [
    [1, 7510.54, 745.99, 302.04], [6, 5010.56, 6652.27, 135.58], [12, 5143.49, 11603.05, 159.58],
    [1, 9183.24, 1005.87, 273.89], [6, 6773.86, 9555.56, 127.60], [12, 5629.86, 17219.77, 117.70],
  ];
  for (const [month, stock, costYTD, expected] of controls) {
    const source = rows(stock).map(row => ({ ...row, cost: costYTD / month }));
    assert.equal(Number(calculateProjectedFinancialDays(source, 2027, month).value.toFixed(2)), expected);
  }
});
