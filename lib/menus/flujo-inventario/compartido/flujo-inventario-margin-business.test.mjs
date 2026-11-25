import test from 'node:test';
import assert from 'node:assert/strict';
import { adjustSalesBusinessBreakdown, marginBusinessBreakdown, toolboxScenarioCostBreakdown, toolboxScenarioSalesBreakdown } from './flujo-inventario-sales.ts';

const key = '2026-10';
const point = value => ({ value, origin: 'Toolbox' });
const detail = (businessDetail, value, november = value) => ({ businessDetail, months: { [key]: point(value), '2026-11': point(november) } });
const values = rows => rows.map(row => row.months[key].value);
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`);
const weighted = rows => rows.reduce((sum, row) => sum + row.sales[key].value * (row.months[key].value ?? 0), 0)
  / rows.reduce((sum, row) => sum + row.sales[key].value, 0);
const costsTotal = rows => rows.reduce((sum, row) => sum + row.cost[key].value, 0);

test('source margins derive from each business sale and cost, keep precision and never mutate their sources', () => {
  const sales = [detail('TIENDA', 60), detail('WEB', 40), detail(null, 0)];
  const costs = [detail('TIENDA', 30), detail('WEB', 24), detail(null, 0)];
  const before = structuredClone({ sales, costs });
  const result = marginBusinessBreakdown(sales, costs, {});
  assert.deepEqual(values(result), [50, 40, null]);
  near(weighted(result), 46);
  assert.deepEqual({ sales, costs }, before);
  assert.equal(result[2].cost[key].value, 0);
});

test('an edited margin adjusts businesses proportionally and reconciles weighted margin and total cost', () => {
  const sales = [detail('TIENDA', 60), detail('WEB', 40)];
  const costs = [detail('TIENDA', 30), detail('WEB', 24)];
  const result = marginBusinessBreakdown(sales, costs, { [key]: 60 });
  near(result[0].months[key].value, 50 * 60 / 46);
  near(result[1].months[key].value, 40 * 60 / 46);
  near(weighted(result), 60);
  near(costsTotal(result), 40);
  assert.equal(result[0].months['2026-11'].value, 50);
  assert.ok(result.every(row => row.months[key].origin.includes('proporcional')));
});

test('margin allocation uses the edited business sales and repeated edits or restoration never accumulate changes', () => {
  const original = [detail('A', 689.1017638867119), detail('B', 525.497500724895), detail('C', 207.72898377290701), detail('D', 363.750522615255)];
  const costs = original.map(row => detail(row.businessDetail, row.months[key].value * 0.44));
  const sales = adjustSalesBusinessBreakdown(original, { [key]: 2000 });
  const before = structuredClone({ original, costs, sales });
  for (const target of [60, 30.125, 0, 100, 55.555555, 60]) {
    const result = marginBusinessBreakdown(sales, costs, { [key]: target });
    near(weighted(result), target);
    near(costsTotal(result), 2000 * (1 - target / 100));
  }
  assert.deepEqual(marginBusinessBreakdown(sales, costs, {}), marginBusinessBreakdown(before.sales, before.costs, {}));
  assert.deepEqual({ original, costs, sales }, before);
});

test('zero or incomplete margin bases use a uniform margin, while zero-sale businesses remain non-calculable', () => {
  const sales = [detail('A', 60), detail('B', 40), detail(null, 0)];
  for (const costs of [[detail('A', 60), detail('B', 40), detail(null, 0)], [detail('A', null), detail('B', 24)]]) {
    const result = marginBusinessBreakdown(sales, costs, { [key]: 65 });
    assert.deepEqual(values(result), [65, 65, null]);
    near(weighted(result), 65);
    near(costsTotal(result), 35);
    assert.equal(result[2].cost[key].value, 0);
  }
});

test('invalid targets, missing sales and zero total sales cannot produce a fictitious business margin', () => {
  for (const target of [null, NaN, Infinity, -1, 101]) {
    const result = marginBusinessBreakdown([detail('A', 60)], [detail('A', 30)], { [key]: target });
    assert.deepEqual(values(result), [null]);
    assert.equal(result[0].cost[key].value, null);
  }
  for (const sales of [[detail('A', 0), detail('B', 0)], [detail('A', null), detail('B', 50)]]) {
    const result = marginBusinessBreakdown(sales, [], { [key]: 60 });
    assert.ok(values(result).every(value => value === null));
  }
  assert.deepEqual(marginBusinessBreakdown([], [], { [key]: 60 }), []);
});

test('signed sales contributions and cost credits retain their financial meaning', () => {
  const sales = [detail('A', 120), detail('DEVOLUCIONES', -20)];
  const costs = [detail('A', 60), detail('DEVOLUCIONES', -8)];
  const result = marginBusinessBreakdown(sales, costs, { [key]: 60 });
  near(weighted(result), 60);
  near(costsTotal(result), 40);
  assert.ok(result[1].cost[key].value < 0);
  near(values(marginBusinessBreakdown([detail('A', 100)], [detail('A', -20)], {}))[0], 120);
});

const month = (month, sales, cost, realRecords = 0) => ({ month, sales, totalSales: sales, cost, realCost: realRecords ? cost : null, realRecords, records: 1, salesRecords: 1, nullRecords: 0, nullCostRecords: 0 });
const scenario = (name, months, businessDetails) => ({ scenario: name, executionDate: '2026-11-01', months, businessDetails });
const boundary = { year: 2026, month: 10 };
const source = { year: 2026, source: 'bigquery', table: 'Toolbox', brand: 'CATERPILLAR', className: 'CALZADO', scenarios: [
  scenario('2026E', [{ ...month(1, 100, -999, 2), realCost: -50 }], [{ name: 'A', months: [{ ...month(1, 70, -999, 1), realCost: -30 }] }, { name: null, months: [{ ...month(1, 30, -999, 1), realCost: -20 }] }]),
  scenario('2026_E', [month(1, 999, -40), month(10, 999, -999)], [{ name: 'A', months: [month(1, 999, -25)] }, { name: null, months: [month(1, 999, -15)] }]),
  scenario('2026FR', [month(10, 200, -80)], [{ name: 'A', months: [month(10, 200, -80)] }]),
] };

test('business costs select the same REAL or forecast scenario as the total, including missing groups and null buckets', () => {
  const before = structuredClone(source);
  const costs = toolboxScenarioCostBreakdown(source, '2026_E', 2026, boundary);
  assert.equal(costs.find(row => row.businessDetail === 'A').months['2026-1'].value, 30);
  assert.equal(costs.find(row => row.businessDetail === null).months['2026-1'].value, 20);
  assert.equal(costs.find(row => row.businessDetail === 'A').months[key].value, 80);
  assert.equal(costs.find(row => row.businessDetail === null).months[key].value, 0);
  assert.equal(costs[0].months['2026-2'].value, null);
  const margins = marginBusinessBreakdown(toolboxScenarioSalesBreakdown(source, '2026_E', 2026, boundary), costs, {});
  near(margins.find(row => row.businessDetail === 'A').months[key].value, 60);
  assert.deepEqual(source, before);
});

test('historical business costs use exact bare years and missing monthly costs stay pending', () => {
  for (const year of [2024, 2025]) {
    const history = { ...source, year, scenarios: [
      scenario(String(year), [month(1, 100, -40), month(2, 100, null)], [{ name: 'A', months: [month(1, 100, -40)] }]),
      scenario(`${year}_E`, [month(1, 999, -999)], [{ name: 'A', months: [month(1, 999, -999)] }]),
    ] };
    const costs = toolboxScenarioCostBreakdown(history, `${year}_E`, year, boundary);
    assert.equal(costs[0].months[`${year}-1`].value, 40);
    assert.equal(costs[0].months[`${year}-2`].value, null);
  }
});
