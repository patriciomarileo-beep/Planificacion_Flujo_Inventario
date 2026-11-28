import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

// Open the actual sheets' three business disclosures during static rendering.
const expandedState = 'data:text/javascript,' + encodeURIComponent(
  'export function useState(value) { return [value === false ? true : value, () => {}]; } export function useEffect() {}');
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'react' && /\/flujo-inventario(?:-gtc)?-planificacion\.tsx$/.test(context.parentURL ?? ''))
      return { url: expandedState, shortCircuit: true };
    if (specifier.endsWith('.module.css'))
      return { url: 'data:text/javascript,export default new Proxy({},{get:(_,key)=>String(key)})', shortCircuit: true };
    if (specifier.startsWith('@/')) specifier = new URL('../../../../' + specifier.slice(2), import.meta.url).href;
    try { return next(specifier, context); } catch (error) {
      for (const extension of ['.ts', '.tsx']) {
        const url = new URL(specifier + extension, context.parentURL);
        if (existsSync(url)) return { url: url.href, shortCircuit: true };
      }
      throw error;
    }
  },
  load(url, context, next) {
    if (!url.endsWith('.tsx')) return next(url, context);
    return { format: 'module', shortCircuit: true, source: ts.transpileModule(readFileSync(fileURLToPath(url), 'utf8'), {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.ReactJSX },
    }).outputText };
  },
});
const original = await import('../../../../tests/fixtures/flujo-inventario-gtc/legacy/components/flujo-inventario/flujo-inventario-planificacion.tsx');
const recovered = await import('../planificacion/flujo-inventario-gtc-planificacion.tsx');
const originalDisplay = await import('../../../../tests/fixtures/flujo-inventario-gtc/legacy/components/flujo-inventario/planning-display.tsx');
const recoveredDisplay = await import('./planning-display.tsx');
const engine = await import('../../../../tests/fixtures/flujo-inventario-gtc/legacy/components/flujo-inventario/projection-model.ts');
const calendar = await import('../../../../tests/fixtures/flujo-inventario-gtc/legacy/components/flujo-inventario/scenario-year.ts');
const { businessPlanTotals, editBusinessDetail, editBusinessTotal } = await import('../../../../lib/menus/flujo-inventario/planificacion/inventory-business-plan.ts');

const history = Array.from({ length: 12 }, (_, i) => ({ year: 2026, month: i + 1,
  opening: 500, sales: 100 + i, cost: 50 + i, closing: 500, receipts: 50,
  margin: 50, adjustments: 0, source: 'bigquery', quality: 'observed', salesEvidence: 1, receiptsEvidence: 1 }));
const businesses = ['BRICK & LIFE', 'ECOMMERCE', 'MARKETPLACE', 'WHOLESALE'];
const noChange = () => {};
function propsFor(edit) {
  const context = engine.buildProjectionContext(history);
  const businessMonths = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [
    '2027-' + (i + 1), businesses.map((name, j) => ({ name, sales: (i + 1) * (j + 1) * 10,
      cost: (i + 1) * (j + 1) * 5, margin: 50 })),
  ]));
  if (edit === 'business') businessMonths['2027-3'] = editBusinessDetail(businessMonths['2027-3'], 'ECOMMERCE', 'sales', '123.456789');
  if (edit === 'total') businessMonths['2027-3'] = editBusinessTotal(businessMonths['2027-3'], 'sales', '654.321987');
  if (edit === 'margin') businessMonths['2027-3'] = editBusinessDetail(businessMonths['2027-3'], 'MARKETPLACE', 'margin', '61.234567');
  if (edit === 'cost') businessMonths['2027-3'] = editBusinessDetail(businessMonths['2027-3'], 'WHOLESALE', 'cost', '17.123456');
  const simulation = engine.simulateInventory(context, { growth: 0, margin: 50, manualOpening: null,
    salesBases: {}, receipts: {}, adjustments: {},
    businessTotals: Object.fromEntries(Object.entries(businessMonths).map(([key, entries]) => [key, businessPlanTotals(entries)])) });
  return { year: 2027, rows: calendar.scenarioYearMonths(simulation.months, history, 2027),
    scenarioMonths: simulation.months, context, history, businessMonths, editedBusinessMonths: [],
    monthlySales: {}, monthlyMargins: {}, monthlyCosts: {}, salesMarginBases: {}, receipts: {},
    salesSourceResponse: null, salesScenario: '2027_E', salesSource: 'toolbox', budget: null,
    comparisonYears: [], showToolboxReference: false, showToolboxMarginReference: false,
    onComparisonYearsChange: noChange, onToolboxReferenceChange: noChange, onToolboxMarginReferenceChange: noChange,
    onBusinessChange: noChange, onSalesChange: noChange, onMarginChange: noChange, onResetMargin: noChange,
    onCostChange: noChange, onResetCost: noChange, onReceiptChange: noChange, onResetMonth: noChange };
}
const normalizeIds = html => html.replace(/_R_[A-Za-z0-9]+_/g, '__REACT_ID__');
const render = (sheet, display, props) => normalizeIds(renderToStaticMarkup(
  React.createElement(display.PlanningDisplayProvider, null, React.createElement(sheet.PlanificacionFlujoInventario, props))));
for (const change of ['base', 'business', 'total', 'margin', 'cost']) {
  test('recovered aggregate table, businesses and KPIs match V1: ' + change, () => {
    const props = propsFor(change), v1 = render(original, originalDisplay, props), v2 = render(recovered, recoveredDisplay, props);
    const table1 = v1.match(/<table\b[\s\S]*?<\/table>/)[0], table2 = v2.match(/<table\b[\s\S]*?<\/table>/)[0];
    const difference = [...table1].findIndex((value, index) => value !== table2[index]);
    assert.ok(table1 === table2, 'Table difference: ' + JSON.stringify([table1.slice(difference - 80, difference + 150), table2.slice(difference - 80, difference + 150)]));
    // H15.30 moves the unchanged KPI summary below the sheet.
    const kpiSection = html => html.match(/<section\b[^>]*aria-label="Resumen de planificacion 2027"[\s\S]*?<\/section>/)[0];
    assert.equal(kpiSection(v2), kpiSection(v1));
    assert.equal((v2.match(/<svg\b/g) ?? []).length, (v1.match(/<svg\b/g) ?? []).length);
    for (const name of businesses) assert.ok(v2.includes(name.replaceAll('&', '&amp;')));
    for (const label of ['TOTAL H1', 'TOTAL H2', 'TOTAL 2027', 'Días Financieros', 'Días Cobertura', 'GMROI'])
      assert.ok(v2.includes(label), label);
    assert.doesNotMatch(v2, /Base ·|Estimado ·|Adoptar propuesta|Guardar cambios en BigQuery/);
  });
}
test('active V2 reuses one sheet for Collection and retains read-only finer detail without experimental connections', () => {
  const root = readFileSync(new URL('../flujo-inventario-gtc.tsx', import.meta.url), 'utf8');
  const workspace = readFileSync(new URL('../proyecciones/flujo-inventario-gtc-proyecciones.tsx', import.meta.url), 'utf8');
  assert.match(root, /<IntermediatePlanningSheet/);
  assert.match(root, /data-gtc-aggregate hidden={isCommercialDetail && !reconstructSegment}/);
  assert.doesNotMatch(root, /DetailedPlanningWorkspace|detailedPlansReducer|useAllocationReference|referenceActive/);
  assert.doesNotMatch(workspace, /DetailedPlanningWorkspace|referenceActive|localPlan|local=\{/);
  assert.equal((workspace.match(/<PlanificacionFlujoInventario\b/g) ?? []).length, 1);
  assert.equal((root.match(/<GtcProjectionWorkspace\b/g) ?? []).length, 1);
  const sheet = readFileSync(new URL('../planificacion/flujo-inventario-gtc-planificacion.tsx', import.meta.url), 'utf8');
  const provider = readFileSync(new URL('./segment-reconstruction-2026-panel.tsx', import.meta.url), 'utf8');
  assert.equal((sheet.match(/<MonthlyPlanningGrid\b/g) ?? []).length, 1);
  assert.match(sheet, /adaptSegmentPlanningRows\(standardRows, reconstruction\)/);
  assert.doesNotMatch(provider, /<MonthlyPlanningGrid\b|<table\b/);
  assert.match(root, /isCollectionPlanning/);
  assert.match(workspace, /preparedBusinessDetails=/);
  for (const file of ['detailed-planning-workspace.tsx', 'detailed-planning-model.ts', 'business-planning-proposal.ts',
    'historical-planning-base.ts', 'use-gtc-history.ts'])
    assert.ok(existsSync(new URL('./' + file, import.meta.url)), file);
  assert.ok(existsSync(new URL('../../../../app/api/(flujo-inventario-gtc)/flujo-inventario-gtc/history/route.ts', import.meta.url)));
});

