import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
registerHooks({ resolve(specifier, context, next) {
  if (specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier)) {
    try { return next(specifier + '.ts', context); } catch { /* normal resolution */ }
  }
  return next(specifier, context);
} });
const { previousYearSalesReference, scenarioYearMonths } = await import('./scenario-year.ts');
import { buildProjectionContext, simulateInventory } from './projection-model.ts';
import { defaultToolboxSalesScenario, toolboxScenarioSales } from '../../lib/flujo-inventario-sales.ts';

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

test('missing months default receipts to zero while other amounts stay pending', () => {
  const rows = scenarioYearMonths([], [], 2026);
  assert.deepEqual(rows.map(row => row.month), calendar);
  assert.ok(rows.every(row => row.readOnly && row.opening === null && row.closing === null
    && row.sales === null && row.receipts === 0 && row.adjustments === null && row.cost === null));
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

test('historical receipts without evidence default to zero while other missing values stay pending', () => {
  const rows = scenarioYearMonths([], [observed(2026, 1, {
    salesEvidence: 0, receiptsEvidence: 0, opening: Number.NaN, closing: Infinity,
  })], 2026);
  assert.equal(rows[0].sales, null);
  assert.equal(rows[0].receipts, 0);
  assert.equal(rows[0].margin, null);
  assert.equal(rows[0].opening, null);
  assert.equal(rows[0].closing, null);
});

test('historical April without receipts shows zero and retains other recorded receipts', () => {
  for (const overrides of [{ receiptsEvidence: 0 }, { receipts: undefined }, { receipts: Number.NaN }]) {
    const rows = scenarioYearMonths([], [observed(2026, 3), observed(2026, 4, overrides)], 2026);
    assert.equal(rows[3].receipts, 0);
    assert.equal(rows[3].receiptsOrigin, 'Sin datos de ingresos: 0');
    assert.equal(rows[2].receipts, 60);
    assert.equal(rows[3].sales, 100);
  }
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

test('Toolbox sales from October change the simulation with full source precision and preserve earlier months', () => {
  const context = buildProjectionContext(history);
  const baseline = simulateInventory(context, inputs);
  const sourcedSales = {
    '2026-10': { value: 123.456789, origin: 'Toolbox ANO_2 2026_E' },
    '2026-11': { value: 0, origin: 'Toolbox ANO_2 2026_E' },
    '2026-12': { value: null, origin: 'Toolbox ANO_2 2026_E' },
  };
  const result = simulateInventory(context, { ...inputs, sourcedSales });
  const get = (data, month) => data.months.find(row => row.year === 2026 && row.month === month);
  assert.deepEqual(get(result, 9), get(baseline, 9));
  assert.equal(get(result, 10).sales, 123.456789);
  assert.equal(get(result, 10).cost, 74.07);
  assert.equal(get(result, 10).salesOrigin, 'Toolbox ANO_2 2026_E');
  assert.equal(get(result, 11).sales, 0);
  assert.equal(get(result, 11).opening, get(result, 10).closing);
  assert.equal(get(result, 12).sales, null);
  assert.equal(get(result, 12).closing, null);
  const manual = simulateInventory(context, { ...inputs, sourcedSales, monthlySales: { '2026-12': 200 } });
  assert.equal(get(manual, 12).sales, 200);
  assert.notEqual(get(manual, 12).closing, null);
});

test('Toolbox sums replace the displayed historical sales before the simulation base and feed the previous-year reference', () => {
  const fullHistory = Array.from({ length: 12 }, (_, index) => observed(2026, index + 1));
  const simulation = simulateInventory(buildProjectionContext(fullHistory), inputs);
  const sources = { '2026-10': { value: 200.123456, origin: 'Toolbox ANO_2 2026_E' } };
  const rows = scenarioYearMonths(simulation.months, fullHistory, 2026, sources);
  assert.equal(rows[8].sales, 100);
  assert.equal(rows[9].sales, 200.123456);
  assert.equal(rows[9].salesOrigin, 'Toolbox ANO_2 2026_E');
  assert.equal(rows[9].closing, 100);
  assert.equal(rows[9].readOnly, true);
  assert.equal(previousYearSalesReference(simulation.months, fullHistory, 2027, 10, sources).value, 200.123456);
  assert.equal(fullHistory[9].sales, 100);
});

test('signed Toolbox sales remain signed without rounding or automatic ABS', () => {
  const simulation = simulateInventory(buildProjectionContext(history), { ...inputs,
    sourcedSales: { '2026-10': { value: -12.345678, origin: 'Toolbox' } } });
  assert.equal(simulation.months.find(row => row.year === 2026 && row.month === 10).sales, -12.345678);
});

test('Caterpillar Calzado uses 2026E REAL through September and 2026FR from October through December', () => {
  const sales = [1820.740089, 1826.325057, 2702.114308, 2281.508616, 2500.278891, 3825.215136,
    1942.899288, 1772.783152, 1344.915581236394, 2545.743232641906, 1517.8690689889602, 2165.998883001604];
  const response = { source: 'bigquery', table: 'ft_cl_planificacion_TB_CONSOLIDADA_TOOLBOX_CL',
    brand: 'CATERPILLAR', className: 'CALZADO', year: 2026, scenarios: [
      { scenario: '2026E', executionDate: '2026-11-04', months: sales.map((value, index) => ({ month: index + 1, sales: value })) },
      { scenario: '2026_E', executionDate: '2026-11-04', months: sales.map((value, index) => ({ month: index + 1, sales: value * 2 })) },
      { scenario: '2026FR', executionDate: '2026-11-04', months: [
        {month:10,sales:1786.078770999769},{month:11,sales:1544.9474526010504},{month:12,sales:2134.768839017299},
      ] },
    ] };
  const sourcedSales = toolboxScenarioSales(response, defaultToolboxSalesScenario(response), 2026, { year: 2026, month: 10 });
  const simulation = simulateInventory(buildProjectionContext(history), { ...inputs, sourcedSales });
  const displayed = scenarioYearMonths(simulation.months, history, 2026, sourcedSales);
  const expected=[...sales.slice(0,9),1786.078770999769,1544.9474526010504,2134.768839017299];
  assert.deepEqual(displayed.map(row => row.sales), expected);
  assert.ok(displayed.slice(0,9).every(row => row.salesOrigin.includes('2026E · ORIGEN_DATO = REAL')));
  assert.ok(displayed.slice(9).every(row => row.salesOrigin.includes('2026FR')));
  assert.equal(displayed[0].readOnly, true);
  assert.equal(displayed[9].sales, 1786.078770999769);
  assert.ok(Math.abs(displayed.reduce((sum, row) => sum + row.sales, 0) - expected.reduce((sum, value) => sum + value, 0)) < 1e-9);
  const edited=simulateInventory(buildProjectionContext(history),{...inputs,sourcedSales,monthlySales:{'2026-10':2000},monthlyMargins:{'2026-10':60}});
  const october=edited.months.find(row=>row.year===2026&&row.month===10);
  assert.equal(october.sales,2000);
  assert.equal(october.cost,2000*(1-60/100));
});

test('Toolbox costs replace the twelve displayed months including historical months, with no fallback for missing costs', () => {
  const context=buildProjectionContext(history);
  const costs=Object.fromEntries(calendar.map(month=>[`2026-${month}`,{value:month===4?null:month*10.123456,origin:'Toolbox VENTA_COSTO 2026_E'}]));
  const simulation=simulateInventory(context,{...inputs,sourcedCosts:costs});
  const rows=scenarioYearMonths(simulation.months,history,2026,{},costs);
  assert.deepEqual(rows.map(row=>row.cost),calendar.map(month=>costs[`2026-${month}`].value));
  assert.ok(rows.every(row=>row.costOrigin==='Toolbox VENTA_COSTO 2026_E'));
  assert.equal(rows[0].readOnly,true);
  assert.equal(rows[0].closing,100);
  assert.equal(rows[3].cost,null);
});

test('historical adjustments use the displayed Toolbox cost instead of stale adjustments from the historical table', () => {
  const original=[observed(2026,4,{opening:100,closing:90,receipts:0,receiptsEvidence:0,cost:60,adjustments:999})];
  const before=structuredClone(original);
  const sources={'2026-4':{value:30.123456,origin:'Toolbox VENTA_COSTO 2026_E'}};
  const rows=scenarioYearMonths([],original,2026,{},sources);
  assert.ok(Math.abs(rows[3].adjustments-20.123456)<1e-12);
  assert.equal(rows[3].opening,100);
  assert.equal(rows[3].closing,90);
  assert.equal(rows[3].receipts,0);
  assert.deepEqual(original,before);
  const pending=scenarioYearMonths([],original,2026,{}, {'2026-4':{value:null,origin:'Toolbox'}});
  assert.equal(pending[3].adjustments,null);
  const missingStock=scenarioYearMonths([], [observed(2026,4,{opening:NaN})],2026,{},sources);
  assert.equal(missingStock[3].adjustments,null);
});

test('calendar months without REAL use the sourced margin and provenance even before the simulation starts',()=>{
  const observedHistory=calendar.map(month=>observed(2026,month));
  const source={'2026-10':{value:56.17974421661225,origin:'Toolbox 2026FR sin REAL'},
    '2026-11':{value:null,origin:'Toolbox sin venta utilizable'}};
  const rows=scenarioYearMonths([],observedHistory,2026,{}, {},source);
  assert.equal(rows[9].margin,56.17974421661225);
  assert.equal(rows[9].marginOrigin,source['2026-10'].origin);
  assert.equal(rows[10].margin,null);
  assert.equal(rows[8].margin,40);
  assert.equal(rows[9].closing,100);
});
