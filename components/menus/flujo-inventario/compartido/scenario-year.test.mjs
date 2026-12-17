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
import { defaultToolboxSalesScenario, toolboxScenarioSales, toolboxScenarioMargins } from '../../../../lib/menus/flujo-inventario/compartido/flujo-inventario-sales.ts';

const observed = (year, month, overrides = {}) => ({
  year, month, opening: 100, receipts: 60, adjustments: 0, sales: 100,
  margin: 0, cost: 60, closing: 100, source: 'bigquery', quality: 'observed',
  salesEvidence: 1, receiptsEvidence: 1, ...overrides,
});
const history = [2025, 2026].flatMap(year => Array.from({ length: year === 2026 ? 7 : 12 }, (_, index) => observed(year, index + 1)));
const inputs = { growth: 0, margin: 40, manualOpening: null, salesBases: {}, receipts: {}, adjustments: {} };
const calendar = Array.from({ length: 12 }, (_, index) => index + 1);

test('receipts sources cover 2026 and future years without changing observed stock or earlier historical references',()=>{
  const source={'2026-1':{value:234.56789,origin:'COMPRA del mes'},'2026-2':{value:null,origin:'Ingreso pendiente'},'2025-1':{value:9999,origin:'No aplicar'},
    '2030-12':{value:321.987654,origin:'COMPRA 2030'}};
  const rows=scenarioYearMonths([],history,2026,{},{},{},source);
  assert.equal(rows[0].receipts,234.56789);assert.equal(rows[0].receiptsOrigin,'COMPRA del mes');
  assert.equal(rows[0].closing,100);assert.equal(rows[0].readOnly,true);
  assert.equal(rows[0].adjustments,100-100-234.56789+60);
  assert.equal(rows[1].receipts,null);assert.equal(rows[1].adjustments,null);
  assert.equal(scenarioYearMonths([],history,2025,{},{},{},source)[0].receipts,60);
  const future=scenarioYearMonths([],[observed(2030,12)],2030,{},{},{},source)[11];
  assert.equal(future.receipts,321.987654);assert.equal(future.closing,100);assert.equal(future.readOnly,true);
});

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

test('Element historical margins retain losses from available sales and costs without filling absent movements', () => {
  const history = [observed(2026, 1, { sales: 0.089296, cost: 0.254976 }), observed(2026, 2), observed(2026, 3), observed(2026, 4)];
  const sales = { '2026-2': { value: 100, origin: 'Toolbox REAL' }, '2026-3': { value: 0, origin: 'Toolbox REAL cero' },
    '2026-4': { value: null, origin: 'Toolbox sin registros REAL' } };
  const costs = { '2026-2': { value: 130, origin: 'Toolbox REAL' }, '2026-3': { value: 0, origin: 'Toolbox REAL cero' },
    '2026-4': { value: null, origin: 'Toolbox sin registros REAL' } };
  const before = structuredClone(history);
  const rows = scenarioYearMonths([], history, 2026, sales, costs);
  assert.equal(rows[0].margin, (1 - 0.254976 / 0.089296) * 100);
  assert.ok(rows[0].margin < 0);
  assert.equal(rows[1].margin, (1 - 130 / 100) * 100);
  assert.equal(rows[2].sales, 0); assert.equal(rows[2].cost, 0); assert.equal(rows[2].margin, null);
  assert.equal(rows[3].sales, null); assert.equal(rows[3].cost, null); assert.equal(rows[3].margin, null);
  assert.equal(rows[0].closing, 100); assert.equal(rows[1].readOnly, true);
  assert.deepEqual(history, before);
});

test('Element Calzado 2026 carries stock through confirmed empty months and restores financial days and comparable variations', async () => {
  const { toolboxScenarioCosts } = await import('../../../../lib/menus/flujo-inventario/compartido/flujo-inventario-sales.ts');
  const { calculatePlanningFinancialDays } = await import('./planning-financial-days.ts');
  const { calculatePlanningGmroi } = await import('./planning-gmroi.ts');
  const { variationFromSales } = await import('./planning-model.ts');
  const sales = [0.089296, 0.044197, 0.061134, 0.0245, null, 0, null, null, null, null, null, null];
  const costs = [-0.254976, -0.071301, -0.154169, -0.104023, null, -0.011449, null, null, null, null, null, null];
  const empty = { sales: null, totalSales: null, cost: null, realCost: null, records: 0, salesRecords: 0, realRecords: 0, nullRecords: 0, nullCostRecords: 0 };
  const response = { source: 'bigquery', brand: 'ELEMENT', className: 'CALZADO', year: 2026, table: 'Toolbox', scenarios: [
    { scenario: '2026E', months: calendar.map((month, i) => ({ ...empty, month, records: 198 + (sales[i] !== null ? 1 : 0),
      sales: sales[i], realCost: costs[i], cost: costs[i], realRecords: sales[i] !== null ? 1 : 0, salesRecords: sales[i] !== null ? 1 : 0 })) },
    { scenario: '2026FR', months: calendar.map(month => ({ ...empty, month, ...(month >= 11 ? { sales: 0, cost: 0, records: 49, salesRecords: 49 } : {}) })) },
  ] };
  const openings = [0.719984, 0.465098, 0.39101, 0.236902, 0.132957], closings = [0.465098, 0.39101, 0.236902, 0.132957, 0.107544];
  const history = [...calendar.map(month => observed(2025, month)), ...calendar.slice(0, 5).map((month, i) => observed(2026, month,
    { opening: openings[i], closing: closings[i], sales: sales[i] ?? 0, cost: costs[i] === null ? 0 : -costs[i], salesEvidence: i < 4 ? 1 : 0 }))];
  const boundary = { year: 2026, month: 10 }, sourcedSales = toolboxScenarioSales(response, '2026_E', 2026, boundary),
    sourcedCosts = toolboxScenarioCosts(response, '2026_E', 2026, boundary), sourcedMargins = toolboxScenarioMargins(response, '2026_E', 2026, boundary);
  const sourcedReceipts = Object.fromEntries(calendar.map(month => [`2026-${month}`, { value: 0, origin: 'Ingresos consultados sin movimientos' }]));
  const simulation = simulateInventory(buildProjectionContext(history), { ...inputs, sourcedSales, sourcedCosts, sourcedMargins, sourcedReceipts });
  const rows = scenarioYearMonths(simulation.months, history, 2026, sourcedSales, sourcedCosts, sourcedMargins, sourcedReceipts);
  for (const row of rows) for (const field of ['sales', 'cost', 'opening', 'closing', 'adjustments']) assert.ok(Number.isFinite(row[field]), `${row.month}: ${field}`);
  for (const month of [5, 7, 8, 9, 10, 11, 12]) {
    assert.equal(rows[month - 1].sales, 0); assert.equal(rows[month - 1].cost, 0);
    assert.equal(variationFromSales(100, rows[month - 1].sales), -100);
    assert.equal(calculatePlanningFinancialDays(rows, 2026, month).status, 'available');
  }
  assert.equal(rows[11].closing, 0.1); assert.ok(rows[0].margin < 0);
  const accounting = { year: 2026, scenario: '2026E', months: calendar.map((month, i) => ({ month, value: i < 4 ? -0.02 : i === 5 ? -0.011449 : 0 })) };
  assert.equal(calculatePlanningGmroi(rows, accounting, 2026, 5).status, 'available');
  for (const month of calendar) assert.equal(calculatePlanningGmroi(rows, accounting, 2026, month).status, 'available');
  const juneGmroi = calculatePlanningGmroi(rows, accounting, 2026, 6);
  assert.equal(juneGmroi.cumulativeMargin, -0.091449, 'A real accounting loss with zero sales remains in the accumulated margin');
  assert.ok(juneGmroi.value < 0);
  const receipt = simulateInventory(buildProjectionContext(history), { ...inputs, sourcedSales, sourcedCosts, sourcedMargins, sourcedReceipts, receipts: { '2026-7': 25 } });
  assert.equal(receipt.months.find(row => row.year === 2026 && row.month === 12).closing, 25.1);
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

test('the monthly sheet uses YEARFR for estimated margin in an earlier month with no REAL, keeping the margin of actual months',()=>{
  const response={year:2026,scenarios:[
    {scenario:'2026E',months:[{month:1,realRecords:1,sales:100,realCost:-60,totalSales:100,cost:-60},
      {month:2,realRecords:0,totalSales:100,cost:-99}]},
    {scenario:'2026_E',months:[{month:2,totalSales:100,cost:-90}]},
    {scenario:'2026FR',executionDate:'2026-11-18',months:[{month:2,totalSales:200,cost:-100}]},
  ]};
  const margins=toolboxScenarioMargins(response,'2026_E',2026,{year:2026,month:10});
  const rows=scenarioYearMonths([],calendar.map(month=>observed(2026,month)),2026,{}, {},margins);
  assert.equal(rows[0].margin,40);
  assert.equal(rows[1].margin,50);
  assert.ok(rows[1].marginOrigin.includes('ANO_2 2026FR'));
  assert.equal(rows[1].readOnly,true);
  assert.equal(rows[2].margin,null);
  assert.ok(rows[2].marginOrigin.includes('ANO_2 2026E'));
});

test('future planning sheets calculate pending estimated margins from the projected sales source, preserving manual margins',()=>{
  for(const year of [2027,2028,2029]){
    const response={year,scenarios:[{scenario:`${year}_E`,executionDate:'2026-11-18',months:calendar.map(month=>({
      month,sales:200,totalSales:200,cost:-120,realRecords:0,
    }))}]};
    const boundary={year:2026,month:10}, scenario=defaultToolboxSalesScenario(response);
    const sourcedSales=toolboxScenarioSales(response,scenario,year,boundary);
    const sourcedMargins=toolboxScenarioMargins(response,scenario,year,boundary);
    const simulation=simulateInventory(buildProjectionContext(history),{...inputs,sourcedSales,sourcedMargins,
      monthlyMargins:{[`${year}-2`]:25},manualMargin:false});
    const rows=scenarioYearMonths(simulation.months,history,year,sourcedSales,{},sourcedMargins);
    assert.equal(rows.length,12);
    assert.ok(rows.every(row=>row.margin===(row.month===2?25:40)));
    assert.ok(rows.filter(row=>row.month!==2).every(row=>row.marginOrigin.includes(`ANO_2 ${year}_E`)));
    const manual=simulateInventory(buildProjectionContext(history),{...inputs,sourcedSales,sourcedMargins,margin:35,manualMargin:true});
    assert.ok(scenarioYearMonths(manual.months,history,year,sourcedSales,{},sourcedMargins).every(row=>row.margin===35));
  }
});

test('the September stock base keeps October REAL sales and margin when FR starts in November, completing the annual Dashboard',async()=>{
  const {toolboxScenarioCosts}=await import('../../../../lib/menus/flujo-inventario/compartido/flujo-inventario-sales.ts');
  const {monthlySheetCommercialData}=await import('./monthly-sheet-commercial-data.ts');
  const {buildDashboardCommercialSummary}=await import('../reporteria/dashboard-commercial-summary-model.ts');
  const point=(month,sales,cost,realRecords)=>({month,sales,totalSales:sales,cost,realCost:realRecords?cost:null,realRecords,records:1});
  const response={year:2026,scenarios:[
    {scenario:'2026E',months:calendar.map(month=>point(month,100,-40,month<=10?1:0))},
    {scenario:'2026FR',months:[point(11,200,-60,0),point(12,300,-120,0)]},
  ]};
  const history=calendar.slice(0,9).map(month=>observed(2026,month));
  const boundary={year:2026,month:10}, sourcedSales=toolboxScenarioSales(response,'2026_E',2026,boundary),
    sourcedCosts=toolboxScenarioCosts(response,'2026_E',2026,boundary),sourcedMargins=toolboxScenarioMargins(response,'2026_E',2026,boundary);
  const simulation=simulateInventory(buildProjectionContext(history),{...inputs,margin:85,sourcedSales,sourcedCosts,sourcedMargins});
  const rows=scenarioYearMonths(simulation.months,history,2026,sourcedSales,sourcedCosts,sourcedMargins);
  assert.equal(rows[9].sales,100);assert.equal(rows[9].margin,60);
  assert.equal(rows[10].sales,200);assert.equal(rows[11].sales,300);
  const data=monthlySheetCommercialData({year:2026,rows,scenarioMonths:simulation.months,history,sourcedSales,sourcedCosts,sourcedMargins});
  const summary=buildDashboardCommercialSummary({...data,cutoffMonth:10,winterMonths:[1,2,3,4,5,6],summerMonths:[7,8,9,10,11,12]});
  assert.equal(summary.annual[0].values[0],1500);
  assert.ok(Number.isFinite(summary.annual[1].values[0]));
  assert.equal(summary.progress[0].values[0],1000);assert.equal(summary.progress[1].values[0],500);
});
