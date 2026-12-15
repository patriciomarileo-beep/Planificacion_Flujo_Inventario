import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import ts from 'typescript';

globalThis.__consolidationHarness = { slots: [], index: 0 };
const react = 'data:text/javascript,' + encodeURIComponent(`
  export const useCallback = fn => fn;
  export const useMemo = fn => fn();
  export const memo = component => component;
  export const useState = initial => { const h=globalThis.__consolidationHarness, i=h.index++;
    if (!(i in h.slots)) h.slots[i]=initial;
    return [h.slots[i], update => { h.slots[i]=typeof update==='function' ? update(h.slots[i]) : update; }]; };
`);
const stubs = {
  './flujo-inventario-proyecciones': 'export function ProyeccionesFlujoInventario() {}',
  './consolidated-accounting-history': 'export function ConsolidatedAccountingHistory() {}',
  './loading-status': 'export function LoadingStatus() {}',
  '../reporteria/flujo-inventario-dashboard': 'export function DashboardFlujoInventario() {}',
  '../reporteria/consolidated-purchases-loader': 'export function ConsolidatedPurchasesLoader() {}',
  '../planificacion/monthly-planning-grid': `export function MonthlyPlanningGrid() {} export function MonthlyPlanningReferenceRow() {}
    export const periodValueCell = (spec, period) => globalThis.__consolidationPeriod(spec, period);`,
};
const root = new URL('../../../../', import.meta.url);
registerHooks({ resolve(specifier, context, next) {
  if (context.parentURL?.endsWith('/consolidated-brands.tsx')) {
    if (specifier === 'react') return { url: react, shortCircuit: true };
    if (stubs[specifier]) return { url: 'data:text/javascript,' + encodeURIComponent(stubs[specifier]), shortCircuit: true };
  }
  if (specifier.startsWith('@/')) return next(new URL(specifier.slice(2) + '.ts', root).href, context);
  if (specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier)) {
    for (const ext of ['.ts', '.tsx']) { try { return next(specifier + ext, context); } catch {} }
  }
  return next(specifier, context);
}, load(url, context, next) {
  if (url.endsWith('.css')) return { format: 'module', source: 'export default {};', shortCircuit: true };
  if (url.endsWith('.tsx')) return { format: 'module', shortCircuit: true, source: ts.transpileModule(readFileSync(new URL(url), 'utf8'),
    { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText };
  return next(url, context);
} });
const { ConsolidatedBrands } = await import('./consolidated-brands.tsx');
const { calculateAnnual, calculateSemester } = await import('./semester-totals.ts');
globalThis.__consolidationPeriod = (spec, period) => {
  const result = period === 'year' ? calculateAnnual(spec) : calculateSemester(spec, period);
  return { kind: 'value', value: result.value, provenance: result.description, unit: spec.rule === 'margin' ? 'margin' : 'money' };
};
const elements = node => Array.isArray(node) ? node.flatMap(elements) : node && typeof node === 'object' ? [node, ...elements(node.props?.children)] : [];
const row = (sales, cost, month) => ({ year: 2027, month, phase: 'projection', opening: 100, closing: 120,
  sales, cost, margin: 0, receipts: 20, adjustments: 0, salesOrigin: '', receiptsOrigin: '', missing: [] });
const accounting = (brand, amount) => ({ brand, className: 'CALZADO', year: 2027, scenario: '2027E', table: 'Toolbox',
  source: 'bigquery', executionDate: null, months: Array.from({ length: 12 }, (_, i) => ({ month: i + 1, value: amount, records: 1 })) });
const render = () => { globalThis.__consolidationHarness.index = 0; return elements(ConsolidatedBrands({ brands: ['A','B','C'],
  className: 'CALZADO', year: 2027, catalog: [{ brand: 'A', className: 'CALZADO', year: 2025 },
    { brand: 'B', className: 'CALZADO', year: 2025 }, { brand: 'C', className: 'VESTUARIO', year: 2025 }] })); };

test('consolidation displays a labeled partial result, reports failures and then sums all brands', () => {
  globalThis.__consolidationHarness.slots = [];
  let tree = render();
  let collectors = tree.filter(item => item.type?.name === 'ProyeccionesFlujoInventario');
  assert.deepEqual(collectors.map(item => item.props.brand), ['A', 'B']);
  collectors[0].props.onConsolidation({ brand: 'A', months: Array.from({ length: 12 }, (_, i) => row(100, 50, i + 1)), accountingMargin: accounting('A', 20), error: null });
  tree = render();
  assert.equal(tree.find(item => item.type?.name === 'MonthlyPlanningGrid').props.rows.find(item => item.id === 'sales').cells[0].value, 100);
  assert.equal(tree.find(item => item.type?.name === 'LoadingStatus').props.completed, 1);
  assert.match(tree.find(item => item.type?.name === 'LoadingStatus').props.detail, /Vista parcial/);
  const partialSummary = tree.find(item => item.type === 'section' && item.props['aria-label'] === 'Resumen de planificacion 2027');
  assert.equal(elements(partialSummary).filter(item => item.type === 'span' && item.props.children === 'Vista parcial · Marcas en proceso').length, 4);
  collectors = tree.filter(item => item.type?.name === 'ProyeccionesFlujoInventario');
  assert.deepEqual(collectors.map(item => item.props.brand), ['A', 'B']);
  collectors[1].props.onConsolidation({ brand: 'B', months: null, error: 'Error de lectura' });
  tree = render();
  assert.ok(tree.some(item => item.props?.role === 'alert'));
  assert.equal(tree.some(item => item.type?.name === 'MonthlyPlanningGrid'), false);
  collectors[1].props.onConsolidation({ brand: 'B', months: Array.from({ length: 12 }, (_, i) => row(300, 240, i + 1)), accountingMargin: accounting('B', 60), error: null });
  tree = render();
  const grid = tree.find(item => item.type?.name === 'MonthlyPlanningGrid');
  assert.equal(grid.props.rows.find(item => item.id === 'sales').cells[0].value, 400);
  assert.ok(Math.abs(grid.props.rows.find(item => item.id === 'margin').cells[0].value - 27.5) < 1e-10);
  assert.equal(grid.props.rows.find(item => item.id === 'accounting-margin').cells[0].value, 20);
  assert.equal(tree.some(item => item.type === 'p' && /Sin la clase seleccionada|Esta tabla muestra/.test(JSON.stringify(item.props.children))), false);
  const summary = tree.find(item => item.type === 'section' && item.props['aria-label'] === 'Resumen de planificacion 2027');
  const cards = elements(summary).filter(item => item.type === 'div' && item.props.children?.[0]?.type === 'span');
  assert.deepEqual(cards.map(item => item.props.children[0].props.children), [
    'Venta proyectada del año', 'Margen contable del año', 'Ingresos previstos del año', 'Stock final de diciembre',
  ]);
  assert.deepEqual(cards.map(item => item.props.children[1].props.children[0].props.children), ['4.800','20,0','480','240']);
  assert.equal(cards[1].props['data-accounting-margin-value'], 20);
});

test('missing accounting and sales contribute zero and zero sales display a zero percentage', () => {
  globalThis.__consolidationHarness.slots = [];
  let collectors = render().filter(item => item.type?.name === 'ProyeccionesFlujoInventario');
  const left = accounting('A', 20), right = accounting('B', 60);
  left.months[0].value = null;
  left.months[1].value = null;
  right.months[1].value = null;
  const leftMonths = Array.from({ length: 12 }, (_, i) => row(i === 2 ? 0 : 100, 50, i + 1));
  const rightMonths = Array.from({ length: 12 }, (_, i) => row(i === 2 ? 0 : 300, 240, i + 1));
  leftMonths[3].sales = null;
  collectors[0].props.onConsolidation({ brand: 'A', months: leftMonths, accountingMargin: left, error: null });
  collectors = render().filter(item => item.type?.name === 'ProyeccionesFlujoInventario');
  collectors[1].props.onConsolidation({ brand: 'B', months: rightMonths, accountingMargin: right, error: null });
  const grid = render().find(item => item.type?.name === 'MonthlyPlanningGrid');
  const margin = grid.props.rows.find(item => item.id === 'accounting-margin');
  assert.equal(margin.cells[0].value, 15);
  assert.match(margin.cells[0].provenance, /Margen contable sin dato, considerado cero: A/);
  assert.equal(margin.cells[1].value, 0);
  assert.match(margin.cells[1].provenance, /A, B/);
  assert.equal(margin.cells[2].value, 0);
  assert.ok(Math.abs(margin.cells[3].value - (80 / 300 * 100)) < 1e-10);
  assert.match(margin.cells[3].provenance, /Venta sin dato, considerada cero: A/);
  assert.ok(Math.abs(margin.periodCells[1].value - 20) < 1e-10);
});

test('H1, H2 and annual totals use zero for missing brand amounts without discarding available values', () => {
  globalThis.__consolidationHarness.slots = [];
  let collectors = render().filter(item => item.type?.name === 'ProyeccionesFlujoInventario');
  const left = Array.from({ length: 12 }, (_, i) => row(i >= 6 ? 0 : 100, 50, i + 1));
  const right = Array.from({ length: 12 }, (_, i) => row(i >= 6 ? 0 : 300, 240, i + 1));
  left[0].sales = null;
  left[0].opening = null;
  left[11].closing = null;
  collectors[0].props.onConsolidation({ brand: 'A', months: left, accountingMargin: accounting('A', 20), error: null });
  collectors = render().filter(item => item.type?.name === 'ProyeccionesFlujoInventario');
  collectors[1].props.onConsolidation({ brand: 'B', months: right, accountingMargin: accounting('B', 60), error: null });
  const rows = render().find(item => item.type?.name === 'MonthlyPlanningGrid').props.rows;
  const sales = rows.find(item => item.id === 'sales');
  assert.equal(sales.cells[0].value, 300);
  assert.equal(sales.periodCells[1].value, 2300);
  assert.equal(sales.periodCells[2].value, 0);
  assert.equal(sales.periodCells.year.value, 2300);
  assert.match(sales.periodCells[1].provenance, /datos faltantes: A: 1/);
  assert.equal(rows.find(item => item.id === 'opening').periodCells[1].value, 100);
  assert.equal(rows.find(item => item.id === 'closing').periodCells.year.value, 120);
  const margin = rows.find(item => item.id === 'margin');
  assert.ok(Math.abs(margin.periodCells[1].value - ((2300 - 1740) / 2300 * 100)) < 1e-10);
  assert.equal(margin.periodCells[2].value, 0);
  for (const entry of rows) for (const cell of Object.values(entry.periodCells ?? {})) {
    assert.equal(typeof cell.value, 'number');
    assert.ok(Number.isFinite(cell.value));
  }
});

test('two brands load concurrently, and a failed brand can be retried without reloading completed brands', () => {
  globalThis.__consolidationHarness.slots = [];
  const renderThree = () => { globalThis.__consolidationHarness.index = 0; return elements(ConsolidatedBrands({ brands: ['A','B','C'],
    className: 'CALZADO', year: 2027, catalog: ['A','B','C'].map(brand => ({ brand, className:'CALZADO', year:2025 })) })); };
  let tree = renderThree();
  let collectors = tree.filter(item => item.type?.name === 'ProyeccionesFlujoInventario');
  assert.deepEqual(collectors.map(item => item.props.brand), ['A','B']);
  collectors[0].props.onConsolidation({ brand:'A', months:Array.from({length:12}, (_,i) => row(100,50,i+1)), accountingMargin:accounting('A',20), error:null });
  tree = renderThree();
  collectors = tree.filter(item => item.type?.name === 'ProyeccionesFlujoInventario');
  assert.deepEqual(collectors.map(item => item.props.brand), ['A','B','C']);
  const firstKey = collectors[0].key, failedKey = collectors[1].key;
  collectors[1].props.onConsolidation({ brand:'B', months:null, accountingMargin:null, error:'Tiempo agotado' });
  tree = renderThree();
  assert.ok(tree.find(item => item.props?.role === 'alert').props.children.includes('B'));
  tree.find(item => item.type === 'button').props.onClick();
  tree = renderThree();
  collectors = tree.filter(item => item.type?.name === 'ProyeccionesFlujoInventario');
  assert.deepEqual(collectors.map(item => item.props.brand), ['A','B','C']);
  assert.equal(collectors[0].key, firstKey);
  assert.notEqual(collectors[1].key, failedKey);
  collectors[1].props.onConsolidation({ brand:'B', months:Array.from({length:12}, (_,i) => row(100,50,i+1)), accountingMargin:accounting('B',20), error:null });
  tree = renderThree();
  collectors = tree.filter(item => item.type?.name === 'ProyeccionesFlujoInventario');
  assert.deepEqual(collectors.map(item => item.props.brand), ['A','B','C']);
});

test('a free slot starts the next brand, even if the second brand finishes first', () => {
  globalThis.__consolidationHarness.slots = [];
  const renderFour = () => { globalThis.__consolidationHarness.index = 0; return elements(ConsolidatedBrands({ brands: ['A','B','C','D'],
    className: 'CALZADO', year: 2027, catalog: ['A','B','C','D'].map(brand => ({ brand, className:'CALZADO', year:2025 })) })); };
  let collectors = renderFour().filter(item => item.type?.name === 'ProyeccionesFlujoInventario');
  assert.deepEqual(collectors.map(item => item.props.brand), ['A','B']);
  const snapshot = brand => ({ brand, months:Array.from({length:12}, (_,i) => row(100,50,i+1)), accountingMargin:accounting(brand,20), error:null });
  collectors[1].props.onConsolidation(snapshot('B'));
  collectors = renderFour().filter(item => item.type?.name === 'ProyeccionesFlujoInventario');
  assert.deepEqual(collectors.map(item => item.props.brand), ['A','B','C']);
  collectors[2].props.onConsolidation(snapshot('C'));
  collectors = renderFour().filter(item => item.type?.name === 'ProyeccionesFlujoInventario');
  assert.deepEqual(collectors.map(item => item.props.brand), ['A','B','C','D']);
  assert.equal(renderFour().find(item => item.type?.name === 'MonthlyPlanningGrid').props.rows.find(item => item.id === 'sales').cells[0].value, 200);
  collectors[0].props.onConsolidation(snapshot('A'));
  collectors[3].props.onConsolidation(snapshot('D'));
  assert.equal(renderFour().find(item => item.type?.name === 'MonthlyPlanningGrid').props.rows.find(item => item.id === 'sales').cells[0].value, 400);
});

test('historical years and budget controls show consolidated values and weighted margins', () => {
  globalThis.__consolidationHarness.slots = [];
  const collectors = render().filter(item => item.type?.name === 'ProyeccionesFlujoInventario');
  for (const [index, brand, sales, cost] of [[0, 'A', 100, 50], [1, 'B', 300, 240]]) {
    const months = Array.from({ length: 12 }, (_, i) => row(sales, cost, i + 1));
    const history = months.map(point => ({ ...point, year: 2025 }));
    const budget = months.map(point => ({ year: 2027, month: point.month, sales, cost, margin: (sales - cost) / sales * 100 }));
    collectors[index].props.onConsolidation({ brand, months, comparisons: { 2025: history }, budget,
      accountingMargin: accounting(brand, 20), error: null });
  }
  let grid = render().find(item => item.type?.name === 'MonthlyPlanningGrid');
  assert.equal(grid.props.showComparisons, true);
  assert.deepEqual(grid.props.comparisons.availableYears, [2025]);
  assert.equal(grid.props.comparisons.toolbox.enabled, true);
  assert.equal(grid.props.comparisons.toolboxMargin.enabled, true);
  grid.props.comparisons.onYearsChange([2025]);
  grid.props.comparisons.toolbox.onChange(true);
  grid.props.comparisons.toolboxMargin.onChange(true);
  grid = render().find(item => item.type?.name === 'MonthlyPlanningGrid');
  const refs = id => elements(grid.props.rows.find(item => item.id === id).references)
    .filter(item => item.type?.name === 'MonthlyPlanningReferenceRow').map(item => item.props.row);
  const sales = refs('sales'), margin = refs('margin');
  assert.deepEqual(sales.map(item => item.cells[0].value), [400, 400]);
  assert.deepEqual(margin.map(item => item.cells[0].value), [27.500000000000004, 27.500000000000004]);
  assert.equal(margin[0].semester.sales[0].value, 400);
  assert.equal(margin[0].semester.cost[0].value, 290);
});

test('reporting displays a consolidated dashboard and combines a single purchase batch with brand calendars', () => {
  globalThis.__consolidationHarness.slots = [];
  const renderDashboard = () => { globalThis.__consolidationHarness.index = 0; return elements(ConsolidatedBrands({ brands:['A','B','C'],
    className:'__TOTAL_BRAND__', year:2027, view:'dashboard', catalog:['A','B','C'].map(brand => ({ brand, className:'CALZADO', year:2025 })) })); };
  let collectors = renderDashboard().filter(item => item.type?.name === 'ProyeccionesFlujoInventario');
  assert.deepEqual(collectors.map(item => item.props.view), ['planning','planning']);
  const snapshot = (brand, sales, purchase) => ({ brand, months:Array.from({length:12}, (_,i) => row(sales,sales/2,i+1)),
    comparisons: { 2025:Array.from({length:12}, (_,i) => ({...row(sales/2,sales/4,i+1),year:2025})) },
    budget:Array.from({length:12}, (_,i) => ({year:2027,month:i+1,sales,cost:sales/2,margin:50})),
    accountingMargin: accounting(brand,sales/5), error:null });
  const purchase = (brand, value) => ({source:'bigquery',brand,className:'__TOTAL_BRAND__',year:2027,
    collections:[{collection:'INVIERNO 2027',classes:[{className:'CALZADO',months:[{month:1,value}]}]}]});
  const loader = renderDashboard().find(item => item.type?.name === 'ConsolidatedPurchasesLoader');
  assert.deepEqual(loader.props.brands, ['A','B','C']);
  loader.props.onUpdate({loading:false,error:null,responses:[purchase('A',10),purchase('B',30),purchase('C',20)]});
  const a = snapshot('A',100,10);
  a.reportingInput = {plans:[],receipts:null,classMonths:[{className:'CALZADO',months:[{year:2027,month:1,receipts:50,receiptsOrigin:'Plan guardado'}]}]};
  collectors[0].props.onConsolidation(a);
  let partial = renderDashboard().find(item => item.type?.name === 'DashboardFlujoInventario');
  assert.equal(partial.props.loading, true);
  assert.equal(partial.props.collectionPurchases.loading, true);
  assert.equal(partial.props.collectionPurchases.response, null);
  collectors[1].props.onConsolidation(snapshot('B',300,30));
  collectors = renderDashboard().filter(item => item.type?.name === 'ProyeccionesFlujoInventario');
  assert.equal(collectors.length, 3);
  collectors[2].props.onConsolidation(snapshot('C',200,20));
  const tree = renderDashboard();
  assert.equal(tree.some(item => item.type?.name === 'MonthlyPlanningGrid'), false);
  const dashboard = tree.find(item => item.type?.name === 'DashboardFlujoInventario');
  assert.equal(dashboard.props.rows[0].sales, 600);
  assert.equal(dashboard.props.commercialData.older[0].sales, 300);
  assert.equal(dashboard.props.budgetMonths[0].cost, 300);
  assert.equal(dashboard.props.accountingMargin.months[0].value, 120);
  assert.equal(dashboard.props.collectionPurchases.response.collections[0].classes[0].months[0].value, 100);
});
