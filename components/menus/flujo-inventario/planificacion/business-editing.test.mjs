import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import ts from 'typescript';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const moduleRoot = new URL('../../../../', import.meta.url);
globalThis.__businessEditingHooks = { useState: initial => globalThis.__businessEditingState
  ? globalThis.__businessEditingState.useState(initial) : [typeof initial === 'boolean' ? true : initial, () => {}] };
const source = (businessDetail, value) => ({ businessDetail, months: Object.fromEntries(Array.from({ length: 12 }, (_, index) => [`2027-${index + 1}`, { value, origin: 'Toolbox' }])) });
globalThis.__businessEditingSource = { rows: [source('ONLINE', 100), source('TIENDAS', 300)], costs: [source('ONLINE', 60), source('TIENDAS', 210)], loading: false, error: null, retry() {} };
const stateStub = 'data:text/javascript,' + encodeURIComponent('export const {useState} = globalThis.__businessEditingHooks; export const useEffect = () => {};');
const detailStub = 'data:text/javascript,' + encodeURIComponent('export const useSalesBusinessDetails = () => globalThis.__businessEditingSource;');
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'react' && context.parentURL?.endsWith('/flujo-inventario-planificacion.tsx')) return { url: stateStub, shortCircuit: true };
    if (specifier === './use-sales-business-details' && context.parentURL?.endsWith('/flujo-inventario-planificacion.tsx')) return { url: detailStub, shortCircuit: true };
    if (specifier.startsWith('@/')) {
      const url = new URL(specifier.slice(2), moduleRoot).href;
      if (!/\.[a-z]+$/i.test(specifier)) for (const extension of ['.ts', '.tsx']) { try { return next(url + extension, context); } catch {} }
      return next(url, context);
    }
    if (specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier) && !context.parentURL?.includes('/node_modules/')) {
      for (const extension of ['.ts', '.tsx']) { try { return next(specifier + extension, context); } catch {} }
    }
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url.endsWith('.css')) return { format: 'module', source: 'export default {};', shortCircuit: true };
    if (url.endsWith('.tsx')) return { format: 'module', shortCircuit: true,
      source: ts.transpileModule(readFileSync(new URL(url), 'utf8'), { compilerOptions: {
        module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX,
      } }).outputText };
    return next(url, context);
  },
});
const { PlanificacionFlujoInventario } = await import('./flujo-inventario-planificacion.tsx');
const { DashboardFlujoInventario } = await import('../reporteria/flujo-inventario-dashboard.tsx');
const { DashboardCommercialSummary } = await import('../reporteria/dashboard-commercial-summary.tsx');
const { monthlySheetCommercialData } = await import('../compartido/monthly-sheet-commercial-data.ts');
const { MonthlySheetBudgetRow } = await import('./monthly-sheet-budget-row.tsx');
const { buildDashboardCommercialSummary } = await import('../reporteria/dashboard-commercial-summary-model.ts');
const { PlanningDisplayProvider } = await import('../compartido/planning-display.tsx');
const { MonthlyPlanningGrid, MonthlyReadonlyCell } = await import('./monthly-planning-grid.tsx');
const { PlanningCell } = await import('./planning-cell.tsx');
const { PlanningCharts } = await import('../compartido/planning-charts.tsx');
const { calculateAnnual } = await import('../compartido/semester-totals.ts');
const { calculateSemester } = await import('../compartido/semester-totals.ts');
const { brandCommercialPlan } = await import('../compartido/brand-commercial-plan.ts');
const { calculatePlanningFinancialDays } = await import('../compartido/planning-financial-days.ts');
const { MonthlyPlanVersions } = await import('./monthly-plan-versions.tsx');
const { simulateInventory, buildProjectionContext } = await import('../compartido/projection-model.ts');
const { deriveSavedRoyalties, withRoyaltyOverrides } = await import('./royalty-override.ts');
const { historicalRoyaltySource } = await import('./royalty-history-rows.tsx');
const { royaltyRow } = await import('./royalty-row.ts');
const { accountingMarginRow } = await import('./accounting-margin-row.ts');
const { AccountingMarginHistoryRow } = await import('./accounting-margin-history-row.tsx');
const noop = () => {};
test('Ingresos exposes source collection detail for the selected year without changing editable forecast totals', () => {
  const value = props();
  value.receiptCollections = { collections: [
    { collection: 'WINTER', months: [{ year: 2027, month: 1, value: 100.125 }, { year: 2027, month: 2, value: 200 }] },
    { collection: 'OLD', months: [{ year: 2026, month: 1, value: 999 }] },
  ] };
  const receipt = gridFor(value).props.rows.find(row => row.id === 'receipts');
  assert.equal(receipt.breakdown.length, 1);
  assert.equal(receipt.breakdown[0].label, 'WINTER');
  assert.equal(receipt.breakdown[0].cells[0].value, 100.125);
  assert.equal(receipt.breakdown[0].semester.values[1].value, 200);
  assert.notEqual(receipt.breakdown[0].cells[0].value, value.rows[0].receipts);
  assert.match(receipt.breakdownNote, /ajustes manuales/);
});

test('pre-2026 receipt comparisons use report fallback only when present', () => {
  const value = props(); value.comparisonYears = [2025];
  value.history = [{ year: 2025, month: 1, source: 'bigquery', receipts: 0 }];
  value.sourcedReceipts = { '2025-1': { value: 23.4, origin: 'Ingreso REPORTE_ACUMULATIVO_E' } };
  let reference = gridFor(value).props.rows.find(row => row.id === 'receipts').references;
  assert.equal(reference.props.comparison(2025, 1, 'receipts').value, 23.4);
  value.sourcedReceipts['2025-1'] = { value: 44, origin: 'COMPRA' };
  reference = gridFor(value).props.rows.find(row => row.id === 'receipts').references;
  assert.equal(reference.props.comparison(2025, 1, 'receipts').value, 0);
});
test('royalty comparisons retain actuals, use saved values and weight period totals by sales', () => {
  const source = { source: 'bigquery', brand: 'KEDS', className: 'CALZADO', year: 2026, scenario: '2026E',
    months: [{ month: 1, value: -10, records: 1 }, { month: 2, value: -99, records: 1 }, { month: 3, value: -99, records: 1 }] };
  const accounting = { ...source, months: [{ month: 3, value: 80, records: 1 }] };
  const calendar = [{ month: 1, actual: true, margin: 30 }, { month: 2, actual: false, margin: 30 }, { month: 3, actual: false, margin: 30 }];
  const saved = [{ year: 2026, month: 1, royalty: -50 }, { year: 2026, month: 2, royalty: -5 }, { year: 2026, month: 3, royalty: null }];
  const amounts = { 1: 100, 2: 200, 3: 200 };
  const effective = historicalRoyaltySource(source, accounting, 2026, calendar, month => amounts[month] ?? null, saved);
  const row = royaltyRow(effective, 2026, [1, 2, 3].map(month => ({ month, value: amounts[month] })));
  assert.deepEqual(row.cells.map(cell => cell.value), [-10, -5, 10]);
  assert.equal(row.periodCells[1].value, 0);
  assert.equal(historicalRoyaltySource(null, accounting, 2026, calendar, () => 100, saved), null);
});
function props() {
  return { year: 2027, rows: Array.from({ length: 12 }, (_, index) => ({ year: 2027, month: index + 1, phase: 'projection',
    sales: 400, cost: 270, margin: 32.5, receipts: 270, adjustments: 0, opening: 1000, closing: 1000,
    salesOrigin: 'Toolbox', receiptsOrigin: 'Toolbox', missing: [], readOnly: index === 0 })),
    scenarioMonths: [], history: [], context: { base: null, salesReferences: {}, receiptReferences: {}, suggestedMargin: 32.5, baseWarnings: [], marginMonths: 0 },
    salesSourceResponse: null, salesScenario: '2027_E', monthlySales: {}, monthlyMargins: {}, monthlyCosts: {}, salesMarginBases: {}, receipts: {},
    comparisonYears: [], salesSource: 'history', budget: null, showToolboxReference: false, showToolboxMarginReference: false,
    businessMonths: {}, editedBusinessMonths: [], onBusinessChange: noop,
    onComparisonYearsChange: noop, onToolboxReferenceChange: noop, onToolboxMarginReferenceChange: noop,
    onSalesChange: noop, onMarginChange: noop, onCostChange: noop, onResetCost: noop, onResetMargin: noop, onReceiptChange: noop, onResetMonth: noop };
}
const gridFor = value => PlanificacionFlujoInventario(value).props.children.find(child => child?.type === MonthlyPlanningGrid);

test('royalty and its historical comparisons appear only for the specified brand and class pairs', () => {
  const allowed = [['CATERPILLAR', 'CALZADO'], ['MERRELL', 'CALZADO'], ['HUSH PUPPIES', 'CALZADO'],
    ['HUSH PUPPIES KIDS', 'VESTUARIO'], ['UNDER ARMOUR', 'ACCESORIOS']];
  const denied = [['KEDS', 'CALZADO'], ['CATERPILLAR', 'VESTUARIO'], ['HUSH PUPPIES', 'VESTUARIO'],
    ['HUSH PUPPIES KIDS', 'CALZADO'], ['UNDER ARMOUR', 'CALZADO'], ['CATERPILLAR', '__TOTAL_BRAND__']];
  for (const [brand, className] of [...allowed, ...denied]) {
    const value = props(); value.versionScope = { brand, className };
    const royalty = gridFor(value).props.rows.find(row => row.id === 'royalty');
    assert.equal(Boolean(royalty), allowed.some(([b, c]) => b === brand && c === className), `${brand} ${className}`);
  }
});

test('selected years show accounting margin comparisons even when the current year has no margin', () => {
  const value = props();
  value.versionScope = { brand: 'KEDS', className: 'CALZADO' };
  value.scenarioMonths = value.rows.map(row => ({ ...row, year: 2026 }));
  value.comparisonYears = [2026];
  const row = gridFor(value).props.rows.find(item => item.id === 'accounting-margin');
  assert.ok(row);
  assert.equal(row.references.length, 1);
  assert.equal(row.references[0].type, AccountingMarginHistoryRow);
  assert.equal(row.references[0].props.year, 2026);
  value.comparisonYears = [];
  assert.equal(gridFor(value).props.rows.some(item => item.id === 'accounting-margin'), false);
});

test('historical accounting margins preserve zero and negative values and weight totals by sales', () => {
  const source = { source: 'bigquery', brand: 'KEDS', className: 'CALZADO', table: 'Toolbox', year: 2025, scenario: '2025E',
    months: [{ month: 1, value: 10, records: 1, scenario: '2025' }, { month: 2, value: -5, records: 1, scenario: '2025' },
      { month: 3, value: 0, records: 1, scenario: '2025' }] };
  const row = accountingMarginRow(source, 2025, [1, 2, 3, 4], [{ month: 1, value: 100 }, { month: 2, value: 200 },
    { month: 3, value: 100 }, { month: 4, value: 0 }], true);
  assert.deepEqual(row.cells.map(cell => cell.value), [10, -2.5, 0, null]);
  assert.equal(row.periodCells[1].value, 1.25);
  assert.match(row.cells[0].provenance, /ANO_2 = 2025.*Sin filtro ORIGEN_DATO/);
});

test('read-only access shows current plans, comparisons and versions without editable totals or business details', () => {
  const value = props(); value.readOnly = true;
  value.versionScope = { brand: 'KEDS', className: 'CALZADO' };
  value.versions = { selectedId: '', version: null, versions: [], loadingHistory: false, select: noop, refresh: noop };
  value.persistence = { plan: null, saving: false, dirty: false, onSave: () => { throw new Error('Cannot save'); } };
  const before = structuredClone(value.rows);
  const grid = gridFor(value);
  assert.equal(grid.props.readOnly, true);
  assert.equal(grid.props.actions, false);
  assert.ok(grid.props.controls, 'Saved versions remain available for reading');
  assert.equal(grid.props.showComparisons, true);
  assert.ok(grid.props.rows.every(row => row.cells.every(cell => cell.kind === 'value')));
  assert.ok(grid.props.rows.flatMap(row => row.breakdown ?? []).every(row => row.cells.every(cell => cell.kind === 'value')));
  const html = renderToStaticMarkup(createElement(PlanningDisplayProvider, null, createElement(PlanificacionFlujoInventario, value)));
  assert.match(html, /Acceso de solo lectura/);
  assert.match(html, /Comparar con hist/);
  assert.match(html, /Versiones guardadas/);
  assert.match(html, /ONLINE/);
  assert.doesNotMatch(html, /type="number"|Restaurar mes|GUARDAR|Guardar versión|Supuesto editable|Editable por mes/);
  assert.deepEqual(value.rows, before);
});

test('version action snapshots the displayed year with calculated indicators, accounting amounts and business detail', () => {
  const value = props(), saves = [];
  value.versionScope = { brand: 'KEDS', className: 'CALZADO' };
  value.persistence = { plan: null, saving: false, onSave: months => saves.push(months) };
  value.accountingMargin = { year: 2027, scenario: '2027E', months: Array.from({ length: 12 }, (_, i) => ({ month: i + 1, value: 120, records: 1 })) };
  value.businessMonths = { '2027-2': [{ name: 'ONLINE', sales: 400, cost: 270, margin: 32.5 }] };
  const before = structuredClone(value.rows);
  const grid = gridFor(value);
  const button = grid.props.actions.props.children.find(child => child?.type === MonthlyPlanVersions);
  assert.deepEqual(button.props.filters, { brand: 'KEDS', className: 'CALZADO', year: 2027 });
  const snapshot = button.props.readSnapshot();
  assert.equal(snapshot.length, 12);
  assert.equal(snapshot[1].inventoryDays, calculatePlanningFinancialDays(value.rows, 2027, 2).value);
  assert.equal(snapshot[1].accountingMarginAmount, 120);
  assert.equal(snapshot[1].accountingMarginPct, 30);
  assert.deepEqual(snapshot[1].businessDetails, value.businessMonths['2027-2']);
  assert.deepEqual(value.rows, before); assert.equal(saves.length, 0);
  value.monthlySales['2027-2'] = '-1';
  assert.equal(gridFor(value).props.actions.props.children.find(child => child?.type === MonthlyPlanVersions).props.readSnapshot(), null);
});

test('saving captures the visible collection detail per month and blocks an unavailable source', () => {
  const value = props();
  value.versionScope = { brand: 'KEDS', className: 'CALZADO' };
  value.persistence = { plan: null, saving: false, onSave: noop };
  value.receiptCollections = { brand: 'KEDS', className: 'CALZADO', years: [2027], collections: [
    { collection: 'INVIERNO', months: [{ year: 2027, month: 1, value: 0, sources: ['CTO_ACUM_INGRESO'] }, { year: 2027, month: 12, value: 809.547992, sources: ['REPORTE_ACUMULATIVO_E'] }] },
    { collection: 'CERO', months: [{ year: 2027, month: 12, value: 0 }] },
  ] };
  const snapshot = () => gridFor(value).props.actions.props.children.find(child => child?.type === MonthlyPlanVersions).props.readSnapshot();
  assert.deepEqual(snapshot()[11].receiptCollectionDetails, [{ collection: 'INVIERNO', value: 809.547992, sources: ['REPORTE_ACUMULATIVO_E'] }]);
  assert.deepEqual(snapshot()[0].receiptCollectionDetails, [{ collection: 'INVIERNO', value: 0, sources: ['CTO_ACUM_INGRESO'] }]);
  value.receiptCollectionsError = 'Error de lectura';
  assert.equal(snapshot(), null);
  value.receiptCollectionsError = null;
  value.receiptCollections.brand = 'OTRA';
  assert.equal(snapshot(), null);
});

test('collection rows allow edits only in months without inventory income and send the selected collection and value', () => {
  const value = props(), edits = [];
  value.receiptCollections = { brand: 'KEDS', className: 'CALZADO', years: [2027], collections: [
    { collection: 'INVIERNO', months: [{ year: 2027, month: 1, value: 100, sources: ['CTO_ACUM_INGRESO'] },
      { year: 2027, month: 2, value: 200, sources: ['REPORTE_ACUMULATIVO_E'] }] },
  ] };
  value.receiptCollectionReference = value.receiptCollections;
  value.onReceiptCollectionChange = (...args) => edits.push(args);
  const breakdown = gridFor(value).props.rows.find(row => row.id === 'receipts').breakdown;
  assert.equal(breakdown[0].cells[0].kind, 'value');
  assert.equal(breakdown[0].cells[1].kind, 'editable');
  breakdown[0].cells[1].props.onChange('300.25');
  assert.deepEqual(edits, [[2, 'INVIERNO', '300.25']]);
});

test('selecting a saved version replaces sheet values and KPIs with readonly snapshot data and returning preserves current drafts', () => {
  const value = props(); value.versionScope = { brand: 'KEDS', className: 'CALZADO' };
  value.monthlySales['2027-2'] = '450';
  const currentRows = structuredClone(value.rows), currentDrafts = structuredClone(value.monthlySales);
  const original = gridFor(value).props.rows;
  const saved = { id: 'f8319b85-283e-4329-8da1-f60cb9d3d30c', year: 2027, brand: 'KEDS', className: 'CALZADO',
    createdAt: '2026-12-01T12:00:00Z', createdBy: 'planner@forus.cl', description: 'Revisión',
    months: value.rows.map((row, index) => ({ ...row, sales: 800, closing: 200, inventoryDays: (index + 1) * 10,
      previousYearSales: 400, variation: 100, coverageDays: 700 + index, gmroi: 2 + index, accountingMarginAmount: 80, accountingMarginPct: 10 })) };
  saved.months[11].receiptCollectionDetails = [{ collection: 'INVIERNO', value: 809.547992, sources: ['MANUAL'] }];
  value.versions = { selectedId: saved.id, version: saved, versions: [saved], select: noop, refresh: noop };
  const grid = gridFor(value);
  assert.equal(grid.props.readOnly, true); assert.equal(grid.props.actions, false);
  assert.equal(grid.props.rows.find(row => row.id === 'sales').cells[1].value, 800);
  assert.equal(grid.props.rows.find(row => row.id === 'coverage-days').cells[0].value, 700);
  const collection = grid.props.rows.find(row => row.id === 'receipts').breakdown[0];
  assert.equal(collection.label, 'INVIERNO');
  assert.equal(collection.cells[11].value, 809.547992);
  const tree = PlanificacionFlujoInventario(value);
  const kpis = tree.props.children[0].props.children;
  assert.equal(kpis[0].props.children[1].props.children[0].props.children, '9.600');
  assert.equal(kpis[1].props['data-accounting-margin-value'], 10);
  const html = renderToStaticMarkup(createElement(PlanningDisplayProvider, null, createElement(PlanificacionFlujoInventario, value)));
  assert.match(html, /Versiones guardadas/); assert.match(html, /Versión guardada · Solo lectura/);
  assert.doesNotMatch(html, /type="number"|Restaurar mes|Guardar versión|Comparar con históricos/);
  value.versions = { selectedId: '', version: null, versions: [saved], select: noop, refresh: noop };
  const restored = gridFor(value);
  const values = rows => rows.map(row => row.cells.map(cell => cell.kind === 'editable' ? cell.props.value : cell.value));
  assert.deepEqual(values(restored.props.rows), values(original));
  assert.deepEqual(value.rows, currentRows); assert.deepEqual(value.monthlySales, currentDrafts);
});

test('all monthly sheet rows, history, PPTO and totals display absent values as zero across brands, classes and years', () => {
  for (const brand of ['7VEINTE', 'CATERPILLAR', 'KEDS']) for (const className of ['ACCESORIOS', 'CALZADO', 'VESTUARIO']) {
    for (const year of [2025, 2026, 2027, 2030]) {
      const value = props();
      value.year = year;
      value.rows = value.rows.map(row => ({ ...row, year, readOnly: row.month <= 6,
        opening: null, receipts: null, adjustments: null, sales: null, cost: null, margin: null, closing: null,
        salesOrigin: `${brand}/${className}`, missing: ['datos de origen'] }));
      value.history = [{ ...value.rows[0], year: year - 1, source: 'bigquery', quality: 'unverified' }];
      value.comparisonYears = [year - 1];
      value.showToolboxReference = true;
      value.showToolboxMarginReference = true;
      value.commercialData = { year, current: [], previous: [], older: [], budget: [], budgetExecutionDate: null };
      const before = structuredClone(value.rows);
      const html = renderToStaticMarkup(createElement(PlanningDisplayProvider, null, createElement(PlanificacionFlujoInventario, value)));
      assert.doesNotMatch(html, />(?:Pendiente|Parcial|Sin dato|Sin datos|No calculable|No comparable)</);
      assert.match(html, /data-defaulted-zero="true"/);
      assert.match(html, /data-history-year=/);
      assert.match(html, new RegExp(`data-toolbox-reference="${year}_E"`));
      assert.match(html, /data-semester="H1"/);
      assert.match(html, /data-annual="true"/);
      assert.doesNotMatch(html, /data-origin-data="REAL"/);
      assert.deepEqual(value.rows, before);
    }
  }
});

test('zero defaults use each unit format and keep manual draft validation and source provenance', () => {
  const render = element => renderToStaticMarkup(createElement(PlanningDisplayProvider, null, element));
  for (const [unit, expected] of [['money', '0'], ['days', '0'], ['percent', '0,0%'], ['margin', '0,0'], ['ratio', '0,0']]) {
    const html = render(createElement(MonthlyReadonlyCell, { cell: {
      kind: 'value', value: null, unit, emptyLabel: 'Sin dato', provenance: 'Origen pendiente', originData: 'REAL',
    } }));
    assert.ok(html.includes(`>${expected}<`));
    assert.match(html, /se muestra 0 por criterio de Hoja mensual/);
    assert.doesNotMatch(html, /data-origin-data="REAL"/);
  }
  const automatic = render(createElement(PlanningCell, { label: 'Venta sin datos', value: '', origin: 'Toolbox', originData: 'REAL', onChange: noop }));
  assert.match(automatic, /value="0"/);
  assert.doesNotMatch(automatic, /aria-invalid="true"|data-origin-data="REAL"/);
  const draft = render(createElement(PlanningCell, { label: 'Venta manual', value: '', origin: 'Manual', manual: true, onChange: noop }));
  assert.match(draft, /aria-invalid="true"/);
  assert.match(draft, /value=""/);
  assert.doesNotMatch(draft, /data-defaulted-zero/);
});

test('monthly sheet renders historical zero and absent receipts as zero and includes them in period totals', () => {
  const value = props();
  value.year = 2026;
  value.rows = value.rows.map(row => ({ ...row, year: 2026 }));
  value.comparisonYears = [2025];
  value.history = [
    { year: 2025, month: 9, receipts: 10.95542625, receiptsEvidence: 1, quality: 'observed', source: 'bigquery' },
    { year: 2025, month: 10, receipts: 0, receiptsEvidence: 0, quality: 'observed', source: 'bigquery' },
    { year: 2025, month: 11, receipts: null, receiptsEvidence: 0, quality: 'unverified', source: 'bigquery' },
  ];
  const html = renderToStaticMarkup(createElement(PlanningDisplayProvider, null, gridFor(value)));
  const row = html.match(/<tr[^>]*data-history-indicator="receipts"[^>]*data-history-year="2025"[\s\S]*?<\/tr>/)?.[0];
  assert.ok(row);
  const cells = [...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)].map(match => match[1].replace(/<[^>]*>/g, ''));
  // H1 follows June; H2 and the annual total follow December.
  assert.equal(cells[6], '0');
  assert.equal(cells[9], '11');
  assert.equal(cells[10], '0');
  assert.equal(cells[11], '0');
  assert.equal(cells[12], '0');
  assert.equal(cells[13], '11');
  assert.equal(cells[14], '11');
  assert.ok(!cells.includes('Sin dato'));
});

test('7VEINTE-style missing references and zero or missing costs render and save zero indicators in every period', () => {
  for (const absentAmounts of [false, true]) {
    const value = props(), saves = [];
    value.year = 2026;
    value.rows = value.rows.map(row => ({ ...row, year: 2026, readOnly: row.month <= 10,
      sales: absentAmounts ? null : 0, cost: absentAmounts ? null : 0, closing: absentAmounts ? null : 12.507866 }));
    value.persistence = { plan: null, pristine: false, dirty: true, saving: false, error: null, onSave: months => saves.push(months) };
    const before = structuredClone(value.rows), grid = gridFor(value);
    const variation = grid.props.rows.find(row => row.id === 'variation');
    const financial = grid.props.rows.find(row => row.id === 'financial-days');
    for (const row of [variation, financial]) {
      assert.ok(row.cells.every(cell => (cell.kind === 'editable' ? cell.props.value : cell.value) === 0));
    }
    assert.equal(calculateSemester(variation.semester, 1).value, 0);
    assert.equal(calculateSemester(variation.semester, 2).value, 0);
    assert.equal(calculateAnnual(variation.semester).value, 0);
    for (const period of [1, 2, 'year']) assert.equal(financial.periodCells[period].value, 0);
    const html = renderToStaticMarkup(createElement(PlanningDisplayProvider, null, grid));
    for (const label of [variation.label, financial.label]) {
      const rendered = html.match(/<tr\b[\s\S]*?<\/tr>/g)?.find(row => row.includes(label));
      assert.ok(rendered);
      assert.doesNotMatch(rendered, />(?:Pendiente|Parcial|No calculable|Sin referencia)</);
    }
    grid.props.actions.props.onClick();
    assert.equal(saves[0].length, 12);
    assert.ok(saves[0].every(month => month.variation === 0 && month.inventoryDays === 0 && month.previousYearSales === null));
    assert.deepEqual(value.rows, before);
  }
});

test('editing enabled financial days updates receipts, following balances, charts, period totals and saved values', t => {
  const value = props(), original = structuredClone(value.rows), saves = [];
  const state = { index: 0, slots: [], useState(initial) {
    const index = this.index++;
    if (!(index in this.slots)) this.slots[index] = initial;
    return [this.slots[index], update => { this.slots[index] = typeof update === 'function' ? update(this.slots[index]) : update; }];
  } };
  globalThis.__businessEditingState = state;
  t.after(() => { delete globalThis.__businessEditingState; });
  const read = () => { state.index = 0; return gridFor(value); };
  const financial = () => read().props.rows.find(row => row.id === 'financial-days');
  value.persistence = { plan: { months: original }, saving: false, onSave: months => saves.push(months) };
  const context = buildProjectionContext([]);
  const resimulate = () => {
    const result = simulateInventory(context, { growth: 0, margin: 32.5, manualOpening: null, salesBases: {},
      receipts: Object.fromEntries(Object.entries(value.receipts).map(([key, raw]) => [key, Number(raw)])), adjustments: {}, savedMonths: original });
    value.rows = result.months.filter(row => row.year === 2027); value.scenarioMonths = result.months;
  };
  value.onReceiptChange = (key, raw) => { value.receipts[key] = raw; resimulate(); };
  assert.equal(financial().cells[0].kind, 'value');
  assert.ok(financial().cells.slice(1).every(cell => cell.kind === 'editable' && cell.props.unit === 'days'));
  financial().cells[1].props.onChange('120');
  assert.equal(Number(value.receipts['2027-2']), 350);
  assert.equal(value.rows[0].closing, 1000);
  assert.equal(value.rows[1].closing, 1080);
  assert.equal(value.rows[2].opening, 1080); assert.equal(value.rows[11].closing, 1080);
  assert.ok(value.rows.every(row => row.sales === 400 && row.cost === 270));
  financial().cells[1].props.onBlur();
  assert.equal(financial().cells[1].props.value, 120);
  assert.ok(Math.abs(financial().periodCells[1].value - (1000 / 9 + 5 * 120) / 6) < 1e-9);
  assert.equal(financial().periodCells[2].value, 120);
  assert.ok(Math.abs(financial().periodCells.year.value - (1000 / 9 + 11 * 120) / 12) < 1e-9);
  const chart = DashboardFlujoInventario(value).props.children.find(child => child?.type === PlanningCharts);
  assert.equal(PlanningCharts(chart.props).props.children[1].props.rows[1].value, 120);
  read().props.actions.props.onClick();
  assert.equal(saves.length, 1); assert.equal(saves[0].length, 12);
  assert.equal(saves[0][1].receipts, 350); assert.equal(saves[0][1].inventoryDays, 120);
  assert.equal(saves[0][0].inventoryDays, calculatePlanningFinancialDays(original, 2027, 1).value);
  assert.ok(saves[0].every(row => row.inventoryDays !== null));
  const restored = simulateInventory(context, { growth: 0, margin: 32.5, manualOpening: null, salesBases: {}, receipts: {}, adjustments: {}, savedMonths: saves[0] });
  assert.equal(restored.months.find(row => row.year === 2027 && row.month === 2).receipts, 350);
  assert.equal(calculatePlanningFinancialDays(restored.months, 2027, 2).value, 120);
});

test('impossible financial-day drafts cannot change receipts or be saved, and receipt edits clear the rejected objective', t => {
  const value = props(), changes = [], saves = [];
  const state = { index: 0, slots: [], useState(initial) {
    const index = this.index++;
    if (!(index in this.slots)) this.slots[index] = initial;
    return [this.slots[index], update => { this.slots[index] = typeof update === 'function' ? update(this.slots[index]) : update; }];
  } };
  globalThis.__businessEditingState = state; t.after(() => { delete globalThis.__businessEditingState; });
  const read = () => { state.index = 0; return gridFor(value); };
  const financial = () => read().props.rows.find(row => row.id === 'financial-days');
  value.persistence = { plan: null, saving: false, onSave: months => saves.push(months) };
  value.onReceiptChange = (key, raw) => changes.push([key, raw]);
  financial().cells[1].props.onChange('60');
  assert.equal(changes.length, 0); assert.match(financial().cells[1].props.error, /ingresos negativos/);
  read().props.actions.props.onClick(); assert.equal(saves.length, 0);
  const html = renderToStaticMarkup(createElement(PlanningDisplayProvider, null, read()));
  assert.match(html, /aria-invalid="true"/); assert.match(html, /ingresos negativos/);
  read().props.rows.find(row => row.id === 'receipts').cells[1].props.onChange('300');
  assert.equal(financial().cells[1].props.error, undefined);
  read().props.actions.props.onClick(); assert.equal(saves.length, 1);
  value.rows = value.rows.map(row => ({ ...row, readOnly: true }));
  assert.ok(financial().cells.every(cell => cell.kind === 'value'));
  value.rows[1] = { ...value.rows[1], readOnly: false, opening: null };
  assert.equal(financial().cells[1].kind, 'value');
});

test('TODAS displays stored class sales and weighted variations for months, semesters and the full year', () => {
  const value = props();
  const plan = (className, sales, reference) => ({ brand: 'KEDS', className, year: 2027,
    months: value.rows.map(row => ({ ...row, sales: row.month === 1 ? sales * 2 : sales,
      cost: sales * .6, previousYearSales: reference, variation: 999 })) });
  const consolidated = brandCommercialPlan('KEDS', [plan('CALZADO', 220, 100), plan('VESTUARIO', 810, 900)], [], { year: 2026, month: 10 });
  value.rows = value.rows.map(row => ({ ...row, readOnly: true, sales: consolidated.sales[`2027-${row.month}`].value,
    cost: consolidated.costs[`2027-${row.month}`].value }));
  value.variationReferences = consolidated.references;
  value.history = []; value.scenarioMonths = []; // No fallback reference is necessary.
  const grid = gridFor(value), variation = grid.props.rows.find(row => row.id === 'variation');
  assert.equal(variation.cells[0].value, 106);
  assert.equal(variation.cells[1].value, 3);
  assert.ok(Math.abs(calculateSemester(variation.semester, 1).value - (7210 / 6000 - 1) * 100) < 1e-9);
  assert.ok(Math.abs(calculateSemester(variation.semester, 2).value - 3) < 1e-9);
  assert.ok(Math.abs(calculateAnnual(variation.semester).value - (13390 / 12000 - 1) * 100) < 1e-9);
  assert.ok(variation.cells.every(cell => cell.kind === 'value'));
  const html = renderToStaticMarkup(createElement(PlanningDisplayProvider, null, grid));
  assert.match(html, /Suma de referencias por clase/);
  assert.match(html, /106,0%/);
});

test('REAL is identified per displayed monthly amount, including zero, without marking forecasts, manual edits or totals', () => {
  const value = props();
  const real = 'Toolbox · ANO_2 2027E · ORIGEN_DATO = REAL';
  for (const row of value.rows.slice(0, 4)) {
    row.salesOrigin = real; row.costOrigin = real; row.marginOrigin = real;
  }
  value.rows[1].sales = 0;
  value.rows[2].sales = null;
  value.monthlySales['2027-4'] = '321';
  const before = structuredClone(value.rows);
  const grid = gridFor(value), sales = grid.props.rows.find(row => row.id === 'sales');
  assert.equal(sales.cells[0].originData, 'REAL', 'Historical readonly amount');
  assert.equal(sales.cells[1].props.originData, 'REAL', 'Confirmed zero');
  assert.equal(sales.cells[2].props.originData, undefined, 'Missing amount');
  assert.equal(sales.cells[3].props.originData, undefined, 'Manual edit replaces the original source');
  assert.equal(sales.cells[4].props.originData, undefined, 'Forecast without REAL evidence');
  assert.equal(grid.props.rows.find(row => row.id === 'cost').cells[0].originData, 'REAL');
  assert.equal(grid.props.rows.find(row => row.id === 'margin').cells[0].originData, 'REAL');
  assert.equal(grid.props.rows.find(row => row.id === 'opening').cells[0].originData, undefined);
  const html = renderToStaticMarkup(createElement(PlanningDisplayProvider, null, grid));
  assert.match(html, /Mes con datos REAL/);
  assert.match(html, /data-origin-data="REAL"[^>]*title="Dato real/);
  assert.doesNotMatch(html, /<td[^>]*data-origin-data="REAL"[^>]*data-(?:semester|annual)=/);
  assert.deepEqual(value.rows, before, 'Source presentation never changes financial values');
});

test('the full REAL month column is identified from source evidence, even after manual edits, without shifting H1 or H2', () => {
  const value = props();
  const real = 'Toolbox · ANO_2 2027E · ORIGEN_DATO = REAL';
  value.sourcedSales = Object.fromEntries([1, 6, 7, 12].map(month => [`2027-${month}`, { value: 0, origin: real }]));
  value.monthlySales = { '2027-1': '123', '2027-6': '123', '2027-7': '123', '2027-12': '123' };
  const grid = gridFor(value);
  assert.deepEqual(grid.props.months.filter(month => month.originData === 'REAL').map(month => month.month), [1, 6, 7, 12]);
  const html = renderToStaticMarkup(createElement(PlanningDisplayProvider, null, grid));
  const cols = html.match(/<colgroup>([\s\S]*?)<\/colgroup>/)[1].match(/<col\b[^>]*\/>/g);
  assert.deepEqual(cols.flatMap((col, index) => col.includes('data-month-origin="REAL"') ? [index + 1] : []), [2, 7, 9, 14]);
  for (const month of ['Ene', 'Jun', 'Jul', 'Dic']) assert.match(html, new RegExp('aria-label="' + month + '[^"]*Mes con datos REAL'));
  assert.doesNotMatch(html, /<th[^>]*data-month-origin="REAL"[^>]*aria-label="TOTAL/);
  const opening = grid.props.rows.find(row => row.id === 'opening');
  assert.equal(opening.cells[0].originData, undefined, 'Column shading must not relabel calculated values as REAL');
});

test('comparison rows preserve the selected REAL provenance, including restored plans', () => {
  const value = props();
  const real = 'Plan guardado en BigQuery · Toolbox · ANO_2 2026E · ORIGEN_DATO = REAL';
  const previous = value.rows.map(row => ({ ...row, year: 2026, salesOrigin: real, costOrigin: real, marginOrigin: real }));
  value.scenarioMonths = previous;
  value.commercialData = monthlySheetCommercialData({ year: value.year, rows: value.rows, scenarioMonths: previous, history: [] });
  value.comparisonYears = [2026];
  const html = renderToStaticMarkup(createElement(PlanningDisplayProvider, null, gridFor(value)));
  const comparison = html.match(/<tr[^>]*data-history-indicator="sales"[^>]*data-history-year="2026"[\s\S]*?<\/tr>/)?.[0];
  assert.ok(comparison);
  assert.equal((comparison.match(/data-origin-data="REAL"/g) ?? []).length, 12);
  assert.match(comparison, /Procedencia: Plan guardado en BigQuery/);
});

test('business detail marks REAL only from its selected sources and removes it for manual business plans', () => {
  const original = globalThis.__businessEditingSource;
  const real = 'Toolbox · ANO_2 2027E · ORIGEN_DATO = REAL';
  globalThis.__businessEditingSource = structuredClone({ rows: original.rows, costs: original.costs });
  Object.assign(globalThis.__businessEditingSource, { loading: false, error: null, retry() {} });
  try {
    for (const details of [globalThis.__businessEditingSource.rows, globalThis.__businessEditingSource.costs]) {
      for (const detail of details) detail.months['2027-1'].origin = real;
    }
    const value = props();
    const read = () => gridFor(value).props.rows.find(row => row.id === 'sales').breakdown.find(row => row.label === 'ONLINE');
    for (const field of ['sales', 'margin', 'cost']) {
      const detail = gridFor(value).props.rows.find(row => row.id === field).breakdown.find(row => row.label === 'ONLINE');
      assert.equal(detail.cells[0].originData, 'REAL', field + ': ' + detail.cells[0].provenance);
      assert.equal(detail.cells[1].props.originData, undefined, 'Source without REAL evidence');
    }
    value.businessMonths['2027-1'] = [{ name: 'ONLINE', sales: 120, cost: 60, margin: 50 }];
    assert.equal(read().cells[0].originData, undefined, 'Saved business edits supersede the source');
  } finally {
    globalThis.__businessEditingSource = original;
  }
});

test('Royalty uses Toolbox amounts over visible sales, preserving signs, zero and partial totals', () => {
  const value = props();
  value.versionScope = { brand: 'CATERPILLAR', className: 'CALZADO' };
  value.royalty = { source: 'bigquery', table: 'Toolbox', brand: 'CATERPILLAR', className: 'CALZADO', year: 2027,
    scenario: '2027E', executionDate: '2026-11-13', months: Array.from({ length: 12 }, (_, i) => ({
      month: i + 1, value: i === 0 ? -20 : i === 1 ? 0 : null, records: i < 2 ? 1 : 0, scenario: i < 2 ? '2027E' : null,
    })) };
  const rows = gridFor(value).props.rows;
  const royalty = rows.find(row => row.id === 'royalty');
  assert.equal(rows[rows.findIndex(row => row.id === 'margin') + 1], royalty);
  assert.equal(royalty.cells[0].value, -5);
  assert.equal(royalty.cells[1].value, 0);
  assert.equal(royalty.cells[2].value, null);
  assert.equal(royalty.periodCells[1].value, -2.5);
  assert.match(royalty.periodCells[1].provenance, /1, 2 \(2\/6\)/);
  assert.equal(royalty.periodCells[2].value, null);
  assert.equal(royalty.cells[0].originData, 'REAL');
});

test('manual royalty is editable only without REAL, recalculates accounting and is included in the saved snapshot', () => {
  const value = props(), changes = [];
  value.rows[2].actual = true;
  const source = { source: 'bigquery', table: 'Toolbox', brand: 'CATERPILLAR', className: 'CALZADO', year: 2027,
    scenario: '2027E', executionDate: '2026-11-13', months: Array.from({ length: 12 }, (_, i) => ({ month: i + 1, value: 100, records: 1, scenario: '2027FR' })) };
  value.royalty = source;
  value.royaltyEditable = true;
  value.royaltyOverrides = { '2027-2': '-5', '2027-3': '-10' };
  value.royaltyDrafts = { '2027-2': '-5' };
  value.onRoyaltyChange = (key, raw) => changes.push([key, raw]);
  value.accountingMargin = withRoyaltyOverrides(source, value.rows, value.royaltyOverrides);
  value.persistence = { plan: null, saving: false, dirty: true, onSave: noop };
  value.versionScope = { brand: 'CATERPILLAR', className: 'CALZADO' };
  const grid = gridFor(value), royalty = grid.props.rows.find(row => row.id === 'royalty');
  assert.equal(royalty.cells[0].kind, 'value');
  assert.equal(royalty.cells[1].kind, 'editable');
  assert.equal(royalty.cells[2].kind, 'value');
  royalty.cells[1].props.onChange('-6');
  assert.deepEqual(changes, [['2027-2', '-6']]);
  const accounting = grid.props.rows.find(row => row.id === 'accounting-margin');
  assert.ok(Math.abs(accounting.cells[1].value - 27.5) < 1e-10);
  assert.equal(accounting.cells[2].value, 25);
  const snapshot = grid.props.actions.props.children.find(child => child?.type === MonthlyPlanVersions).props.readSnapshot();
  assert.equal(snapshot[1].royaltyOverride, -5);
  assert.equal(snapshot[1].royalty, -5);
  assert.equal(snapshot[1].accountingMarginAmount, 110);
  assert.equal(snapshot[2].royaltyOverride, null);
  const invalid = withRoyaltyOverrides(source, value.rows, { '2027-2': '' });
  assert.equal(invalid.months[1].value, null);
});

test('saved months infer royalty from accounting minus estimated margin, keeping REAL and manual edits', () => {
  const value = props();
  value.versionScope = { brand: 'CATERPILLAR', className: 'CALZADO' };
  value.rows[1] = { ...value.rows[1], sales: 2126, margin: 57.3 };
  const source = { source: 'bigquery', table: 'Toolbox', brand: 'CATERPILLAR', className: 'CALZADO', year: 2027,
    scenario: '2027E', executionDate: '2026-11-13', months: Array.from({ length: 12 }, (_, i) => ({
      month: i + 1, value: i === 1 ? 1000.023043073911 : i === 3 ? null : 100, records: 1, scenario: '2027FR' })) };
  const saved = value.rows.slice(1, 4);
  value.savedRoyalties = deriveSavedRoyalties(saved, value.rows, source, new Set(['2027-3']));
  assert.ok(Math.abs(value.savedRoyalties['2027-2'] - (1000.023043073911 / 2126 * 100 - 57.3)) < 1e-10);
  assert.equal(value.savedRoyalties['2027-3'], undefined);
  assert.equal(value.savedRoyalties['2027-4'], null);
  const stored = deriveSavedRoyalties([{ ...saved[0], royalty: -7.25 }], value.rows, source, new Set());
  assert.equal(stored['2027-2'], -7.25);
  value.royalty = source;
  value.royaltyEditable = true;
  value.onRoyaltyChange = noop;
  let royalty = gridFor(value).props.rows.find(row => row.id === 'royalty');
  assert.ok(Math.abs(royalty.cells[1].props.value - value.savedRoyalties['2027-2']) < 1e-10);
  assert.match(royalty.cells[1].props.origin, /margen contable menos margen estimado/);
  value.royaltyOverrides = { '2027-2': '-5' };
  royalty = gridFor(value).props.rows.find(row => row.id === 'royalty');
  assert.equal(royalty.cells[1].props.value, '-5');
  assert.equal(royalty.cells[2].props.value, 25);
});

test('MARGEN CONTABLE divides Toolbox amounts by visible projected sales and weights period totals by their amounts', () => {
  const value = props(), before = structuredClone(value.rows);
  value.versionScope = { brand: 'CATERPILLAR', className: 'CALZADO' };
  value.accountingMargin = { source: 'bigquery', table: 'Toolbox', brand: 'CATERPILLAR', className: 'CALZADO', year: 2027,
    scenario: '2027E', executionDate: '2026-11-13', months: Array.from({ length: 12 }, (_, i) => ({ month: i + 1, value: i === 0 ? -123.456789 : 100, records: 2 })) };
  const rows = gridFor(value).props.rows;
  const row = rows.find(row => row.id === 'accounting-margin');
  assert.equal(row.label, 'Margen Contable (%)');
  assert.equal(rows[rows.findIndex(row => row.id === 'margin') + 1].id, 'royalty');
  assert.equal(rows[rows.findIndex(row => row.id === 'margin') + 2].id, 'accounting-margin');
  assert.equal(row.cells[0].value, -123.456789 / 400 * 100);
  assert.ok(row.cells.every(cell => cell.kind === 'value' && cell.unit === 'margin'));
  assert.ok(Math.abs(row.periodCells[1].value - 376.543211 / 2400 * 100) < 1e-9);
  assert.ok(Math.abs(row.periodCells.year.value - 976.543211 / 4800 * 100) < 1e-9);
  assert.match(row.cells[0].provenance, /ORIGEN_DATO = REAL/);
  assert.match(row.cells[0].provenance, /ANO_2 = 2027E/);
  const edited = { ...value, rows: value.rows.map(point => point.month === 1 ? { ...point, sales: 800 } : point) };
  const editedRow = gridFor(edited).props.rows.find(row => row.id === 'accounting-margin');
  assert.equal(editedRow.cells[0].value, -123.456789 / 800 * 100);
  assert.ok(Math.abs(editedRow.periodCells[1].value - 376.543211 / 2800 * 100) < 1e-9);
  assert.ok(Math.abs(editedRow.periodCells.year.value - 976.543211 / 5200 * 100) < 1e-9);
  assert.notEqual(editedRow.periodCells[1].value, editedRow.cells.slice(0, 6).reduce((sum, cell) => sum + cell.value, 0) / 6);
  const html = renderToStaticMarkup(createElement(PlanningDisplayProvider, null, createElement(PlanificacionFlujoInventario, value)));
  assert.match(html, />-30,9<\/span>/);
  value.accountingMargin.months[11].value = null;
  assert.ok(Math.abs(gridFor(value).props.rows.find(row => row.id === 'accounting-margin').periodCells.year.value - 876.543211 / 4400 * 100) < 1e-9);
  value.accountingMargin.year = 2026;
  assert.equal(gridFor(value).props.rows.find(row => row.id === 'accounting-margin'), undefined);
  assert.deepEqual(value.rows, before);
});

test('MARGEN CONTABLE handles zero projected sales, missing amounts and true zero margin without inventing percentages', () => {
  const value = props();
  value.accountingMargin = { source: 'bigquery', table: 'Toolbox', brand: 'CATERPILLAR', className: 'CALZADO', year: 2027,
    scenario: '2027E', executionDate: '2026-11-13', months: Array.from({ length: 12 }, (_, i) => ({ month: i + 1, value: 100, records: 2 })) };
  value.rows[0].sales = 0;
  value.rows[1].sales = null;
  value.accountingMargin.months[2].value = null;
  value.accountingMargin.months[3].value = 0;
  const row = gridFor(value).props.rows.find(row => row.id === 'accounting-margin');
  assert.equal(row.cells[0].value, null);
  assert.equal(row.cells[0].emptyLabel, '—');
  assert.equal(row.cells[1].value, null);
  assert.equal(row.cells[2].value, null);
  assert.equal(row.cells[3].value, 0);
  assert.equal(row.periodCells[1].value, 25);
  assert.match(row.periodCells[1].provenance, /4 de 6 meses/);
  assert.ok(Math.abs(row.periodCells.year.value - 900 / 3600 * 100) < 1e-9);
  value.rows.forEach(point => { point.sales = 0; });
  assert.equal(gridFor(value).props.rows.find(row => row.id === 'accounting-margin'), undefined);
});

test('zero-sale margins retain a dash, variations use zero and GMROI retains accounting adjustments', () => {
  const value = props(), saves = [];
  value.variationReferences = Object.fromEntries(value.rows.map(row => [`2027-${row.month}`, { value: row.month <= 2 ? 0 : 100, origin: 'Toolbox año anterior' }]));
  value.accountingMargin = { source: 'bigquery', table: 'Toolbox', brand: 'ELEMENT', className: 'CALZADO', year: 2027,
    scenario: '2027E', months: value.rows.map(row => ({ month: row.month, value: row.month === 1 ? -10 : 100, records: 1 })) };
  for (const row of value.rows.slice(0, 2)) Object.assign(row, { sales: 0, cost: 0, margin: null });
  value.rows[2].margin = null; value.rows[2].cost = null;
  const initial = gridFor(value).props.rows;
  const margin = initial.find(row => row.id === 'margin'), variation = initial.find(row => row.id === 'variation');
  assert.equal(margin.cells[0].emptyLabel, '—');
  assert.match(margin.cells[0].provenance, /venta mensual es cero/);
  assert.equal(margin.cells[1].props.placeholder, '—');
  assert.equal(margin.cells[2].props.placeholder, 'Pendiente');
  assert.equal(variation.cells[0].value, 0);
  assert.match(variation.cells[0].provenance, /variación 0/);
  assert.equal(variation.cells[1].props.value, 0);
  assert.equal(variation.cells[1].props.disabled, true);
  const accounting = initial.find(row => row.id === 'accounting-margin');
  assert.equal(accounting.cells[0].value, null); assert.equal(accounting.cells[0].emptyLabel, '—');
  assert.equal(accounting.cells[1].value, null); assert.equal(accounting.cells[1].emptyLabel, '—');
  const gmroi = initial.find(row => row.id === 'gmroi');
  assert.equal(gmroi.cells[0].value, -0.12); assert.equal(gmroi.cells[1].value, 0.54);
  value.persistence = { plan: null, pristine: false, dirty: true, saving: false, error: null, onSave: months => saves.push(months) };
  gridFor(value).props.actions.props.onClick();
  assert.equal(saves[0][0].gmroi, -0.12); assert.equal(saves[0][1].gmroi, 0.54);
  assert.equal(saves[0][0].variation, 0);
  // A legitimate negative sale is displayed, while manually entered sales retain their limits.
  Object.assign(value.rows[1], { sales: -0.011342, cost: 0.036295 });
  value.variationReferences['2027-2'].value = 39.781706;
  const signed = gridFor(value).props.rows;
  assert.equal(signed.find(row => row.id === 'variation').cells[1].props.value, -100.03);
  assert.equal(signed.find(row => row.id === 'variation').cells[1].props.min, undefined);
  assert.equal(signed.find(row => row.id === 'sales').cells[1].props.min, undefined);
  value.monthlySales['2027-2'] = '0';
  const manual = gridFor(value).props.rows;
  assert.equal(manual.find(row => row.id === 'sales').cells[1].props.min, 0);
  assert.equal(manual.find(row => row.id === 'variation').cells[1].props.min, -100);
});

test('annual KPI cards in planning and reporting use the accounting total, including edits, partial months, zero and losses', () => {
  const value = props();
  value.accountingMargin = { source: 'bigquery', table: 'Toolbox', brand: 'KEDS', className: 'CALZADO', year: 2027,
    scenario: '2027E', executionDate: '2026-11-13', months: Array.from({ length: 12 }, (_, index) => ({ month: index + 1, value: 100, records: 2 })) };
  const cards = () => {
    const reporting = DashboardFlujoInventario(value).props.children.find(child => child?.type === DashboardCommercialSummary);
    assert.equal(reporting.props.accountingMargin, value.accountingMargin);
    return [createElement(PlanificacionFlujoInventario, value), reporting].map((element, index) => {
      const html = renderToStaticMarkup(createElement(PlanningDisplayProvider, null, element));
      const card = html.split(`data-accounting-margin-kpi="${index ? 'reporting' : 'planning'}"`)[1].split('</div>')[0];
      assert.ok(card.includes('Margen contable del año'));
      assert.ok(!card.includes('Margen estimado'));
      return card;
    });
  };
  const expectValue = expected => cards().forEach(card => {
    assert.ok(card.includes(`data-accounting-margin-value="${expected}"`));
  });
  expectValue(25); // The estimated sales/cost margin is 32.5%, and must not be used here.
  value.rows[0].sales = 800;
  expectValue(1200 / 5200 * 100);
  value.accountingMargin.months[11].value = null;
  expectValue(1100 / 4800 * 100); // Excludes the sale of the month without an accounting amount.
  cards().forEach(card => assert.ok(card.includes('11/12 meses')));
  value.rows[0].sales = 400;
  value.accountingMargin.months.forEach(month => { month.value = 0; });
  expectValue(0);
  value.accountingMargin.months.forEach(month => { month.value = -100; });
  expectValue(-25);
  value.accountingMargin = null;
  cards().forEach(card => assert.ok(!card.includes('data-accounting-margin-value=')));
});

test('Margen Contable H2 and annual totals use only months with both amounts, without including unmatched forecast sales', () => {
  const value = props();
  value.year = 2026;
  value.rows = value.rows.map(row => ({ ...row, year: 2026 }));
  value.accountingMargin = { source: 'bigquery', table: 'Toolbox', brand: 'CATERPILLAR', className: 'CALZADO', year: 2026,
    scenario: '2026E', executionDate: '2026-11-13', months: Array.from({ length: 12 }, (_, i) => ({ month: i + 1, value: i < 10 ? 100 : null, records: i < 10 ? 2 : 0 })) };
  value.rows[6].sales = 800;
  value.rows[10].sales = 100000;
  value.rows[11].sales = 100000;
  const row = gridFor(value).props.rows.find(row => row.id === 'accounting-margin');
  for (const index of [10, 11]) {
    assert.equal(row.cells[index].value, null);
    assert.equal(row.cells[index].emptyLabel, 'Sin dato');
  }
  assert.equal(row.periodCells[2].value, 20);
  assert.match(row.periodCells[2].provenance, /4 de 6 meses/);
  assert.match(row.periodCells[2].provenance, /Meses incluidos: 7, 8, 9, 10/);
  assert.ok(Math.abs(row.periodCells.year.value - 1000 / 4400 * 100) < 1e-9);
  assert.match(row.periodCells.year.provenance, /10 de 12 meses/);
  const html = renderToStaticMarkup(createElement(PlanningDisplayProvider, null, createElement(PlanificacionFlujoInventario, value)));
  const accounting = html.match(/<th[^>]*>Margen Contable \(%\)[\s\S]*?<\/tr>/)[0];
  assert.equal((accounting.match(/data-defaulted-zero="true"/g) ?? []).length, 2);
  assert.equal((accounting.match(/>0,0<\/span>/g) ?? []).length, 2);
  assert.ok(!accounting.includes('>Parcial<'));
  assert.match(accounting, /data-semester="H2"[\s\S]*?>20,0<\/span>/);
  // Missing REAL must stay missing even if the displayed projected sale is zero.
  value.rows[10].sales = 0;
  assert.equal(gridFor(value).props.rows.find(row => row.id === 'accounting-margin').cells[10].emptyLabel, 'Sin dato');
  // Missing source values remain distinguishable in the model and provenance.
  value.accountingMargin.months.slice(6).forEach(point => { point.value = null; point.records = 0; });
  const missingSemester = gridFor(value).props.rows.find(row => row.id === 'accounting-margin');
  assert.equal(missingSemester.periodCells[2].value, null);
  assert.equal(missingSemester.periodCells[2].emptyLabel, 'Sin dato');
});

test('Margen Contable is hidden without a positive calculated month and appears when any month becomes positive', () => {
  const value = props();
  const response = amount => ({ source: 'bigquery', table: 'Toolbox', brand: 'CATERPILLAR', className: 'CALZADO', year: 2027,
    scenario: '2027E', executionDate: '2026-11-13', months: Array.from({ length: 12 }, (_, i) => ({ month: i + 1, value: amount, records: 2 })) });
  for (const source of [null, response(null), response(0), response(-100)]) {
    value.accountingMargin = source;
    assert.equal(gridFor(value).props.rows.find(row => row.id === 'accounting-margin'), undefined);
    const html = renderToStaticMarkup(createElement(PlanningDisplayProvider, null, createElement(PlanificacionFlujoInventario, value)));
    assert.ok(!html.includes('Margen Contable (%)'));
  }
  value.accountingMargin = response(0);
  value.accountingMargin.months[9].value = 100;
  assert.equal(gridFor(value).props.rows.find(row => row.id === 'accounting-margin').cells[9].value, 25);
  value.rows[9].sales = 0;
  assert.equal(gridFor(value).props.rows.find(row => row.id === 'accounting-margin'), undefined);
});

test('Margen Contable and GMROI use REAL, FR and ANO_E monthly amounts and origins across 2026–2029', () => {
  for (const year of [2026, 2027, 2028, 2029]) {
    const value = props();
    value.year = year;
    value.rows = value.rows.map(row => ({ ...row, year }));
    value.accountingMargin = { source: 'bigquery', table: 'Toolbox', brand: 'CATERPILLAR', className: 'CALZADO', year,
      scenario: `${year}E`, executionDate: '2026-11-13', months: Array.from({ length: 12 }, (_, i) => ({
        month: i + 1, value: i < 10 ? 100 : i === 10 ? 200 : 300, records: 3,
        scenario: i < 10 ? `${year}E` : i === 10 ? `${year}FR` : `${year}_E`, executionDate: i < 10 ? '2026-11-13' : '2026-11-17',
      })) };
    const rows = gridFor(value).props.rows;
    const accounting = rows.find(row => row.id === 'accounting-margin');
    assert.equal(accounting.cells[10].value, 50);
    assert.equal(accounting.cells[11].value, 75);
    assert.ok(accounting.cells[10].provenance.includes(`ANO_2 = ${year}FR · Sin valor REAL del mes; sin filtro ORIGEN_DATO · Ejecución 2026-11-17`));
    assert.ok(accounting.cells[9].provenance.includes(`ANO_2 = ${year}E · ORIGEN_DATO = REAL · Ejecución 2026-11-13`));
    assert.ok(accounting.cells[11].provenance.includes(`ANO_2 = ${year}_E · Sin valor REAL ni FR del mes; sin filtro ORIGEN_DATO · Ejecución 2026-11-17`));
    assert.ok(Math.abs(accounting.periodCells.year.value - 1500 / 4800 * 100) < 1e-10);
    assert.ok(Math.abs(accounting.periodCells[2].value - 900 / 2400 * 100) < 1e-10);
    const gmroi = rows.find(row => row.id === 'gmroi');
    assert.ok(Math.abs(gmroi.cells[10].value - (1200 / 11 * 12) / 1000) < 1e-10);
    assert.equal(gmroi.cells[11].value, 1.5);
    assert.ok(gmroi.cells[11].provenance.includes(`ANO_2 = ${year}FR`));
    assert.ok(gmroi.cells[11].provenance.includes(`ANO_2 = ${year}_E`));
  }
});

function historicalProps() {
  const value = props();
  value.history = [2024, 2025, 2026].flatMap(year => value.rows.map(row => ({ ...row, year, cost: 100,
    source: 'bigquery', quality: 'observed', salesEvidence: 1, receiptsEvidence: 1 })));
  value.sourcedCosts = Object.fromEntries([2024, 2025].flatMap(year => value.rows.map(row => [`${year}-${row.month}`,
    { value: year === 2024 ? 200 : 300, origin: `Toolbox ${year}` }])));
  return value;
}

test('Dashboard owns the charts and matches the planning sheet, including edited costs and Toolbox years', () => {
  const value = historicalProps();
  const check = () => {
    const tree = PlanificacionFlujoInventario(value);
    const grid = tree.props.children.find(child => child?.type === MonthlyPlanningGrid);
    assert.equal(tree.props.children.find(child => child?.type === PlanningCharts), undefined);
    const chart = DashboardFlujoInventario(value).props.children.find(child => child?.type === PlanningCharts);
    const days = PlanningCharts(chart.props).props.children[1];
    const sheetRow = grid.props.rows.find(row => row.id === 'financial-days');
    assert.deepEqual(days.props.rows.map(row => row.value), sheetRow.cells.map(cell => cell.kind === 'editable' ? cell.props.value : cell.value));
    const reference = sheetRow.references;
    const previous = reference.type({ ...reference.props, years: [value.year - 1] })[0].props.row;
    assert.deepEqual(days.props.previousRows.map(row => row.value), previous.cells.map(cell => cell.value));
    return days.props;
  };
  const before = check();
  value.rows[5].cost = 540;
  assert.notEqual(check().rows[5].value, before.rows[5].value);
  value.year = 2026;
  value.rows = value.rows.map(row => ({ ...row, year: 2026 }));
  value.scenarioMonths = value.rows.map(row => ({ ...row, year: 2025, cost: 99999, closing: 1 }));
  value.comparisonYears = [2025];
  assert.equal(check().previousRows[0].value, 100);
});

test('Dashboard completes September–December financial days from the prior monthly sheet when historical 2026 is incomplete', () => {
  const value = historicalProps();
  value.history = value.history.map(row => row.year !== 2026 ? row : row.month === 9 ? { ...row, cost: 0 }
    : row.month >= 10 ? { ...row, cost: 0, closing: 0, quality: 'unverified' } : row);
  value.scenarioMonths = value.rows.filter(row => row.month >= 10)
    .map(row => ({ ...row, year: 2026, cost: 200, closing: row.month * 100, costOrigin: 'Plan guardado' }));
  value.sourcedCosts['2026-9'] = { value: 150, origin: 'Toolbox REAL' };
  const read = () => {
    const chart = DashboardFlujoInventario(value).props.children.find(child => child?.type === PlanningCharts);
    const days = PlanningCharts(chart.props).props.children[1].props.previousRows;
    return { calendar: chart.props.previousFinancialRows, days };
  };
  const sourceData = () => ({ history: value.history, scenarioMonths: value.scenarioMonths, sourcedCosts: value.sourcedCosts });
  const before = structuredClone(sourceData()), result = read();
  assert.equal(result.calendar[8].cost, 150);
  assert.equal(result.calendar[9].closing, 1000);
  for (let month = 9; month <= 12; month++) {
    const cumulativeCost = 800 + 150 + Math.max(0, month - 9) * 200;
    const closing = month === 9 ? 1000 : month * 100;
    assert.equal(result.days[month - 1].value, closing / (cumulativeCost / (30 * month)));
  }
  assert.deepEqual(sourceData(), before);
  value.scenarioMonths[0].cost = 300;
  const edited = read();
  assert.equal(edited.days[8].value, result.days[8].value);
  assert.notEqual(edited.days[9].value, result.days[9].value);
  assert.notEqual(edited.days[11].value, result.days[11].value);
  value.sourcedCosts['2026-9'].value = null;
  assert.ok(read().days.slice(8).every(row => row.value === 0));
});

test('Dashboard commercial summaries receive the visible monthly margins and the sourced margins of comparison years', () => {
  const value = historicalProps();
  value.sourcedMargins = { '2026-1': { value: 12.3456789, origin: 'Margen mensual Toolbox' } };
  const read = () => DashboardFlujoInventario(value).props.children.find(child => child?.type === DashboardCommercialSummary).props;
  assert.equal(read().data.current, value.rows);
  assert.equal(read().data.previous[0].margin, 12.3456789);
  value.rows[0].margin = 75;
  assert.equal(read().data.current[0].margin, 75);
  value.sourcedMargins['2026-1'].value = null;
  assert.equal(read().data.previous[0].margin, null);
});

test('all three Dashboard boxes use the exact monthly sheet values, comparison plans and selected-year PPTO reference', () => {
  const value = historicalProps();
  value.year = 2026; value.rows = value.rows.map(row => ({ ...row, year: 2026 }));
  value.comparisonYears = [2025]; value.showToolboxReference = true; value.showToolboxMarginReference = true;
  value.scenarioMonths = value.rows.map(row => ({ ...row, year: 2025, sales: 50, margin: 12.345, cost: 999, salesOrigin: 'Plan guardado' }));
  const budgetSource = { year: 2026, scenarios: [{ scenario: '2026_E', executionDate: '2026-11-18',
    months: value.rows.map(row => ({ month: row.month, sales: 300, cost: -120, records: 1, nullRecords: 0, nullCostRecords: 0 })) }] };
  const refresh = () => {
    value.commercialData = monthlySheetCommercialData({ ...value, budgetSource });
    const grid = gridFor(value), dashboard = DashboardFlujoInventario(value).props.children.find(child => child?.type === DashboardCommercialSummary);
    assert.equal(dashboard.props.data, value.commercialData);
    assert.equal(dashboard.props.data.current, value.rows);
    assert.equal(grid.props.comparisons.budgetYear, 2026);
    const salesReferences = grid.props.rows.find(row => row.id === 'sales').references.props.children;
    const reference = salesReferences.find(child => child?.type === MonthlySheetBudgetRow);
    const budgetRow = reference.type(reference.props).props.row;
    assert.equal(budgetRow.cells[0].value, dashboard.props.data.budget[0].sales);
    assert.equal(budgetRow.label, '2026 PPTO (provisorio)');
    const previous = salesReferences.find(child => child?.props?.indicator === 'sales').props.comparison(2025, 1, 'sales');
    assert.equal(previous.value, dashboard.props.data.previous[0].sales);
    assert.equal(dashboard.props.data.previous[0].margin, 12.345);
    return buildDashboardCommercialSummary({ ...dashboard.props.data, cutoffMonth: dashboard.props.cutoffMonth, winterMonths: [1,2,3,4,5,6], summerMonths: [7,8,9,10,11,12] });
  };
  const before = refresh();
  assert.equal(before.annual[0].values[0], 4800); assert.equal(before.annual[0].values[1], 600); assert.equal(before.annual[0].values[2], 3600);
  value.rows[1].sales = 800; value.rows[1].margin = 75;
  const after = refresh();
  assert.equal(after.annual[0].values[0], 5200);
  assert.equal(after.progress[0].values[0] - before.progress[0].values[0], 400);
  assert.equal(after.seasons[0].values[0] - before.seasons[0].values[0], 400);
  assert.notEqual(after.annual[1].values[0], before.annual[1].values[0]);
  const pending = monthlySheetCommercialData({ ...value, budgetSource, unavailableYears: [2025] });
  assert.equal(pending.current, value.rows);
  assert.ok(pending.previous.every(row => row.sales === null && row.margin === null));
});

test('checked historical years show financial-day averages and coverage-day closing values with whole-day display', () => {
  const value = historicalProps(), before = structuredClone({ history: value.history, costs: value.sourcedCosts });
  const baseline = gridFor(value);
  value.comparisonYears = [2024, 2025, 2027, 2023];
  const grid = gridFor(value);
  const references = id => {
    const element = grid.props.rows.find(row => row.id === id).references;
    return element.type(element.props).map(row => row.props.row);
  };
  const financial = references('financial-days'), coverage = references('coverage-days');
  assert.deepEqual(financial.map(row => row.label), ['2025', '2024']);
  assert.deepEqual(coverage.map(row => row.label), ['2025', '2024']);
  assert.equal(financial[1].cells[0].value, 150);
  assert.equal(financial[0].cells[0].value, 100);
  assert.equal(coverage[1].cells[0].value, 144);
  assert.equal(coverage[1].periodCells.year.value, 100);
  assert.equal(coverage[0].periodCells.year.value, 300);
  for (const row of financial) {
    assert.equal(row.periodCells[1].value, row.cells.slice(0, 6).reduce((sum, cell) => sum + cell.value, 0) / 6);
    assert.equal(row.periodCells[2].value, row.cells.slice(6).reduce((sum, cell) => sum + cell.value, 0) / 6);
    assert.equal(row.periodCells.year.value, row.cells.reduce((sum, cell) => sum + cell.value, 0) / 12);
  }
  for (const row of coverage) {
    assert.equal(row.periodCells[1].value, row.cells[5].value);
    assert.equal(row.periodCells[2].value, row.cells[11].value);
  }
  for (const row of [...financial, ...coverage]) {
    assert.ok(row.cells.every(cell => cell.kind === 'value' && cell.unit === 'days' && cell.dayDecimals === 0));
  }
  for (const id of ['financial-days', 'coverage-days']) {
    assert.equal(JSON.stringify(grid.props.rows.find(row => row.id === id).cells), JSON.stringify(baseline.props.rows.find(row => row.id === id).cells));
  }
  const html = renderToStaticMarkup(createElement(PlanningDisplayProvider, null, createElement(PlanificacionFlujoInventario, value)));
  for (const [id, expected] of [['financial-days', '150'], ['coverage-days', '144']]) {
    const matches = [...html.matchAll(new RegExp(`<tr[^>]*data-history-indicator="${id}"[^>]*data-history-year="2024"[^>]*>([\\s\\S]*?)</tr>`, 'g'))];
    assert.equal(matches.length, 1);
    const firstCell = matches[0][1].match(/<td\b[^>]*>([\s\S]*?)<\/td>/)[1].replace(/<[^>]*>/g, '');
    assert.equal(firstCell, expected);
  }
  value.comparisonYears = [];
  const unchecked = gridFor(value).props.rows.find(row => row.id === 'financial-days').references;
  assert.deepEqual(unchecked.type(unchecked.props), []);
  assert.deepEqual({ history: value.history, costs: value.sourcedCosts }, before);
});

test('2028 and 2029 expose preceding plans and compare their actual monthly stock, receipts, costs and days in read-only rows', () => {
  for (const selectedYear of [2028, 2029]) {
    const value = historicalProps();
    value.year = selectedYear;
    value.rows = value.rows.map(row => ({ ...row, year: selectedYear }));
    value.scenarioMonths = [2026, 2027, 2028, 2029].flatMap(year => value.rows.map(row => ({ ...row, year, cost: 100, receipts: 75, closing: 1000 })));
    value.comparisonYears = [2024, 2025, 2026, 2027, 2028, 2029];
    const before = structuredClone(value.scenarioMonths), grid = gridFor(value);
    const expected = [selectedYear - 1, selectedYear - 2, selectedYear - 3];
    assert.deepEqual(grid.props.comparisons.availableYears, expected);
    assert.deepEqual(grid.props.comparisons.selectedYears, expected);
    for (const id of ['receipts', 'cost', 'closing', 'financial-days', 'coverage-days']) {
      const element = grid.props.rows.find(row => row.id === id).references;
      const reference = element.type(element.props).find(row => row.props.row.label === String(selectedYear - 1)).props.row;
      assert.ok(reference.cells.every(cell => cell.kind === 'value'));
      assert.equal(reference.cells[0].value, id === 'receipts' ? 75 : id === 'cost' ? 100 : id === 'closing' ? 1000 : 300);
      if (id === 'financial-days' || id === 'coverage-days') assert.equal(reference.periodCells.year.value, 300);
    }
    assert.deepEqual(value.scenarioMonths, before);
  }
});

test('2025 historical coverage uses available 2026 Toolbox costs across the twelve-month window, not legacy zero placeholders', () => {
  const value = historicalProps();
  value.comparisonYears = [2025];
  value.history = value.history.map(row => row.year === 2026 && row.month >= 10 ? { ...row, cost: 0, quality: 'unverified' } : row);
  const costs = [200, 250, 300];
  for (let month = 1; month <= 12; month++) value.sourcedCosts[`2026-${month}`] = {
    value: month < 10 ? 100 : costs[month - 10], origin: month <= 10 ? 'Toolbox 2026E · ORIGEN_DATO = REAL' : 'Toolbox 2026FR',
  };
  const before = structuredClone({ history: value.history, sources: value.sourcedCosts });
  const reference = () => {
    const element = gridFor(value).props.rows.find(row => row.id === 'coverage-days').references;
    return element.type(element.props).find(row => row.props.row.label === '2025').props.row;
  };
  const coverage = reference();
  for (const [index, total] of [[9, 1700], [10, 1650], [11, 1650]]) {
    assert.ok(Math.abs(coverage.cells[index].value - 1000 / (total / 360)) < 1e-9);
    assert.match(coverage.cells[index].provenance, /fuentes mensuales de Toolbox/);
    assert.doesNotMatch(coverage.cells[index].provenance, /Costos pendientes|Se muestra 0/);
  }
  assert.equal(coverage.periodCells[2].value, coverage.cells[11].value);
  assert.equal(coverage.periodCells.year.value, coverage.cells[11].value);
  assert.deepEqual({ history: value.history, sources: value.sourcedCosts }, before);
  value.sourcedCosts['2026-10'].value = null;
  value.history = value.history.map(row => row.year === 2026 && row.month === 10 ? { ...row, cost: 9999, quality: 'observed' } : row);
  assert.equal(reference().cells[9].value, null, 'An explicit missing Toolbox amount cannot inherit legacy cost');
  assert.match(reference().cells[9].provenance, /Costos pendientes o duplicados: 10\/2026/);
  value.sourcedCosts['2026-10'].value = 0;
  assert.ok(Math.abs(reference().cells[9].value - 1000 / (1500 / 360)) < 1e-9, 'A confirmed Toolbox zero is usable');
});

test('historical days keep missing Toolbox amounts and next-year gaps pending without using projected costs', () => {
  const value = historicalProps();
  value.comparisonYears = [2024, 2025];
  value.history = value.history.filter(row => !(row.year === 2026 && row.month === 1));
  delete value.sourcedCosts['2024-2'];
  value.scenarioMonths = value.rows.map(row => ({ ...row, year: 2026, cost: 999999 }));
  const grid = gridFor(value);
  const reference = (id, year) => {
    const element = grid.props.rows.find(row => row.id === id).references;
    return element.type(element.props).find(row => row.props.row.label === String(year)).props.row;
  };
  assert.equal(reference('financial-days', 2024).cells[1].value, 0);
  assert.equal(reference('financial-days', 2024).cells[1].emptyLabel, 'Pendiente');
  assert.equal(reference('financial-days', 2025).cells[0].value, 100);
  assert.equal(reference('coverage-days', 2025).cells[0].value, null);
  assert.equal(reference('coverage-days', 2025).cells[0].emptyLabel, '0');
  assert.equal(reference('coverage-days', 2025).periodCells.year.value, null);
});

test('monthly sheet recalculates and saves coverage using displayed costs and the next calendar year', () => {
  const value = props(), saves = [];
  value.scenarioMonths = value.rows.map(row => ({ ...row, year: 2028, cost: 100 }));
  value.persistence = { plan: { months: value.rows.map(row => ({ ...row, previousYearSales: 100, coverageDays: 99999, gmroi: null })) },
    pristine: true, dirty: false, saving: false, error: null, onSave: months => { saves.push(months); } };
  const grid = gridFor(value), coverage = grid.props.rows.find(row => row.id === 'coverage-days');
  const january = 1000 / ((11 * 270 + 100) / 360);
  assert.equal(coverage.cells[0].value, january);
  assert.equal(coverage.cells[11].value, 300);
  assert.equal(coverage.periodCells.year.value, 300);
  grid.props.actions.props.onClick();
  assert.equal(saves[0][0].coverageDays, january);
  assert.equal(saves[0][11].coverageDays, 300);
  value.rows[1] = { ...value.rows[1], cost: 540 };
  const edited = gridFor(value);
  assert.equal(edited.props.rows.find(row => row.id === 'coverage-days').cells[0].value, 1000 / ((12 * 270 + 100) / 360));
  value.scenarioMonths = [];
  const incomplete = gridFor(value);
  assert.equal(incomplete.props.rows.find(row => row.id === 'coverage-days').cells[11].value, null);
  incomplete.props.actions.props.onClick();
  assert.equal(saves[1][11].coverageDays, null);
});

test('Element June coverage uses the same whole-day format as other brands in months and totals and saves the original ratio', () => {
  const value = props(), saves = [];
  value.year = 2026;
  value.rows = value.rows.map(row => ({ ...row, year: 2026, sales: 0, closing: 1.09, cost: row.month === 8 ? 0.000001 : 0 }));
  value.scenarioMonths = value.rows.map(row => ({ ...row, year: 2027, cost: 0 }));
  value.persistence = { plan: null, pristine: false, dirty: true, saving: false, error: null, onSave: months => saves.push(months) };
  const grid = gridFor(value), coverage = grid.props.rows.find(row => row.id === 'coverage-days');
  const june = coverage.cells[5], original = 1.09 / (0.000001 / 360);
  assert.equal(june.value, original);
  assert.equal(coverage.periodCells[1].value, original);
  const render = (cell, extra = {}) => renderToStaticMarkup(createElement(PlanningDisplayProvider, null,
    createElement(MonthlyReadonlyCell, { cell, ...extra })));
  for (const html of [render(june, { month: 6 }), render(coverage.periodCells[1], { period: 1 })]) {
    assert.match(html, />392\.400\.000<\/span>/);
    assert.match(html, /392\.400\.000 días/);
    assert.doesNotMatch(html, /M = millones|Presentación abreviada/);
  }
  assert.equal(coverage.cells[7].value, null);
  assert.match(render(coverage.cells[7]), />0<\/span>/);
  grid.props.actions.props.onClick();
  assert.equal(saves[0][5].coverageDays, original);
});

test('GMROI recalculates from visible sales, full accounting percentages and YTD closing stocks and saves the calculated ratio', () => {
  const value = props(), saves = [];
  value.accountingMargin = { source: 'bigquery', table: 'Toolbox', brand: 'KEDS', className: 'CALZADO', year: 2027,
    scenario: '2027E', executionDate: '2026-11-18', months: Array.from({ length: 12 }, (_, index) => ({ month: index + 1, value: 100, records: 3 })) };
  value.persistence = { plan: { months: value.rows.map(row => ({ ...row, previousYearSales: 100, coverageDays: null, gmroi: 99999 })) },
    pristine: true, dirty: false, saving: false, error: null, onSave: months => saves.push(months) };
  const read = () => gridFor(value).props.rows.find(row => row.id === 'gmroi');
  assert.equal(read().cells[0].value, 1.2); // January is read-only and still participates.
  assert.equal(read().cells[1].value, 1.2);
  value.rows[0].closing = 2000;
  assert.equal(read().cells[1].value, 0.8);
  value.rows[1].sales = 800;
  assert.equal(gridFor(value).props.rows.find(row => row.id === 'accounting-margin').cells[1].value, 12.5);
  assert.equal(read().cells[1].value, 0.8); // The accounting percentage changes with the visible sale.
  value.accountingMargin.months[1].value = 200;
  assert.equal(read().cells[1].value, 1.2);
  const html = renderToStaticMarkup(createElement(PlanningDisplayProvider, null, createElement(PlanificacionFlujoInventario, value)));
  const rendered = html.match(/<th[^>]*>[\s\S]*?GMROI[\s\S]*?<\/tr>/)[0];
  assert.match(rendered, /1,2 veces/);
  gridFor(value).props.actions.props.onClick();
  assert.equal(saves[0][0].gmroi, 0.6);
  assert.equal(saves[0][1].gmroi, 1.2);
  value.accountingMargin.months[1].value = null;
  assert.equal(read().cells[1].value, null);
  assert.equal(read().cells[2].emptyLabel, 'Pendiente');
  gridFor(value).props.actions.props.onClick();
  assert.equal(saves[1][1].gmroi, null);
  value.accountingMargin.months.forEach(row => { row.value = 0; });
  assert.equal(gridFor(value).props.rows.find(row => row.id === 'accounting-margin'), undefined);
  assert.equal(read().cells[1].value, 0); // Hidden zero margin does not invent a missing GMROI.
});

test('expanded business rows expose monthly numeric inputs, keep historical cells read-only and wire edits to their business', () => {
  const value = props(), calls = [];
  value.onBusinessChange = (...args) => calls.push(args);
  const grid = gridFor(value);
  for (const field of ['sales', 'margin', 'cost']) {
    const row = grid.props.rows.find(row => row.id === field).breakdown.find(row => row.label === 'ONLINE');
    assert.equal(row.cells[0].kind, 'value'); assert.equal(row.cells[2].kind, 'editable');
    row.cells[2].props.onChange('125');
    const call = calls.at(-1);
    assert.deepEqual(call.slice(0, 4), ['2027-3', 'ONLINE', field, '125']);
    assert.equal(call[4].length, 2); assert.equal(call[4][1].sales, 300);
  }
  const html = renderToStaticMarkup(createElement(PlanningDisplayProvider, null, createElement(PlanificacionFlujoInventario, value)));
  assert.match(html, /type="number"[^>]*aria-label="Venta neta ONLINE/);
  assert.match(html, /aria-label="Margen ONLINE/); assert.match(html, /aria-label="Salidas a costo ONLINE/);
});

test('stored individual amounts, pending drafts, absent source businesses and weighted annual totals are presented faithfully', () => {
  const value = props();
  value.businessMonths['2027-3'] = [{ name: 'ONLINE', sales: 200, cost: 120, margin: 40, drafts: { sales: '200' } },
    { name: 'TIENDAS', sales: 300, cost: 210, margin: 30 }, { name: null, sales: null, cost: null, margin: 40, drafts: { sales: '' } }];
  const grid = gridFor(value), sales = grid.props.rows.find(row => row.id === 'sales');
  assert.equal(sales.breakdown.find(row => row.label === 'ONLINE').cells[2].props.value, '200');
  assert.equal(sales.breakdown.find(row => row.label === 'Sin negocio informado').cells[2].props.value, '');
  const annual = calculateAnnual(grid.props.rows.find(row => row.id === 'margin').breakdown.find(row => row.label === 'ONLINE').semester);
  assert.ok(Math.abs(annual.value - 40) < 1e-8);
});


test('a selected version can be recovered for editing without modifying the saved version, after confirming draft replacement', () => {
  const value = props(), changes = [], selection = [];
  const saved = { id: 'f8319b85-283e-4329-8da1-f60cb9d3d30c', year: 2027, brand: 'KEDS', className: 'CALZADO',
    createdAt: '2026-12-01T12:00:00Z', createdBy: 'planner@forus.cl', description: 'Original',
    months: value.rows.map(row => ({ ...row, previousYearSales: 100, variation: 0, inventoryDays: 10,
      coverageDays: 20, gmroi: 2, accountingMarginAmount: 10, accountingMarginPct: 10 })) };
  value.versionScope = { brand: saved.brand, className: saved.className };
  value.versions = { selectedId: saved.id, version: saved, versions: [saved], select: id => selection.push(id), refresh: noop };
  value.persistence = { plan: null, dirty: true, saving: false, onSave: noop };
  value.onRestoreVersion = version => changes.push(version);
  const original = structuredClone(saved), oldWindow = globalThis.window;
  try {
    globalThis.window = { confirm: () => false };
    gridFor(value).props.controls.props.onRestore();
    assert.equal(changes.length, 0); assert.equal(selection.length, 0);
    globalThis.window.confirm = () => true;
    gridFor(value).props.controls.props.onRestore();
    assert.equal(changes[0], saved); assert.deepEqual(selection, ['']);
    assert.deepEqual(saved, original);
    value.readOnly = true;
    assert.equal(gridFor(value).props.controls.props.onRestore, undefined);
  } finally { if (oldWindow === undefined) delete globalThis.window; else globalThis.window = oldWindow; }
});
