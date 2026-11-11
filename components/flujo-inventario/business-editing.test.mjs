import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import ts from 'typescript';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const moduleRoot = new URL('../../', import.meta.url);
globalThis.__businessEditingHooks = { useState: initial => [typeof initial === 'boolean' ? true : initial, () => {}] };
const source = (businessDetail, value) => ({ businessDetail, months: Object.fromEntries(Array.from({ length: 12 }, (_, index) => [`2027-${index + 1}`, { value, origin: 'Toolbox' }])) });
globalThis.__businessEditingSource = { rows: [source('ONLINE', 100), source('TIENDAS', 300)], costs: [source('ONLINE', 60), source('TIENDAS', 210)], loading: false, error: null, retry() {} };
const stateStub = 'data:text/javascript,' + encodeURIComponent('export const {useState} = globalThis.__businessEditingHooks;');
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
const { PlanningDisplayProvider } = await import('./planning-display.tsx');
const { MonthlyPlanningGrid } = await import('./monthly-planning-grid.tsx');
const { calculateAnnual } = await import('./semester-totals.ts');
const noop = () => {};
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
