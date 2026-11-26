import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import ts from 'typescript';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
const moduleRoot = new URL('../../../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('@/')) specifier = new URL(specifier.slice(2), moduleRoot).href;
    if ((specifier.startsWith('.') || specifier.startsWith('file:')) && !/\.[a-z]+$/i.test(specifier) && !context.parentURL?.includes('/node_modules/')) {
      for (const extension of ['.ts', '.tsx']) { try { return next(specifier + extension, context); } catch { /* normal resolution */ } }
    }
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url.endsWith('.css')) return { format: 'module', source: 'export default new Proxy({}, {get: (_, key) => key});', shortCircuit: true };
    if (url.endsWith('.tsx')) return { format: 'module', shortCircuit: true, source: ts.transpileModule(readFileSync(new URL(url), 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
    }).outputText };
    return next(url, context);
  },
});
const { buildDashboardCommercialSummary, dashboardBudgetCommercialMonths } = await import('./dashboard-commercial-summary-model.ts');
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`);
const months = (year, first, second, margin) => Array.from({ length: 12 }, (_, index) => {
  const sales = (index < 6 ? first : second) / 6;
  return { year, month: index + 1, sales, cost: sales * (1 - margin / 100), margin };
});
const fixture = (year = 2026) => ({ year, cutoffMonth: 6,
  current: months(year, 11161.6, 11116.8, 57.3), previous: months(year - 1, 9670, 10109, 56.5),
  budget: months(year, 9909.4, 9855.4, 57.5), older: months(year - 2, 9000, 9606, 54),
  winterMonths: [1, 2, 3, 4, 5, 6], summerMonths: [7, 8, 9, 10, 11, 12],
});

test('Rockford annual sales and weighted margins use percentage comparisons and YTD/YTG on the same months', () => {
  const input = fixture(), before = structuredClone(input), result = buildDashboardCommercialSummary(input);
  near(result.annual[0].values[0], 22278.4);
  [57.3, 56.5, 57.5, 54].forEach((margin, index) => near(result.annual[1].values[index], margin));
  assert.deepEqual(result.annual[0].values.slice(4).map(Math.round), [13, 13, 6]);
  assert.deepEqual(result.progress[0].values.slice(4).map(Math.round), [15, 13, 7]);
  assert.deepEqual(result.progress[1].values.slice(4).map(Math.round), [10, 13, 5]);
  for (let index = 0; index < 4; index++) near(result.progress[0].values[index] + result.progress[1].values[index], result.annual[0].values[index]);
  assert.deepEqual(result.seasons[0].values, result.progress[0].values);
  result.seasons[1].values.forEach((value, index) => near(value, result.progress[1].values[index]));
  assert.deepEqual(input, before);
  input.current[0].margin = 10;
  const updated = buildDashboardCommercialSummary(input);
  const sales = input.current.reduce((total, row) => total + row.sales, 0), product = input.current.reduce((total, row) => total + row.margin * row.sales, 0);
  near(updated.annual[1].values[0], product / sales);
  assert.notEqual(updated.annual[1].values[0], 57.3);
});

test('missing or duplicate sales block their periods, missing monthly margins block the annual margin, and zero bases do not invent growth', () => {
  const input = fixture();
  input.current[7].sales = null;
  input.previous.push({ ...input.previous[0] });
  input.budget[0].sales = 0;
  input.budget[1].margin = null;
  let result = buildDashboardCommercialSummary(input);
  assert.equal(result.annual[0].values[0], null);
  assert.equal(result.annual[0].values[1], null);
  assert.equal(result.progress[1].values[0], null);
  assert.notEqual(result.progress[0].values[0], null);
  assert.equal(result.annual[1].values[2], null);
  assert.notEqual(result.annual[0].values[2], null);
  input.previous = months(2025, 0, 0, 0);
  result = buildDashboardCommercialSummary(input);
  assert.equal(result.annual[0].values[4], null);
  assert.equal(result.annual[1].values[1], null);
  assert.equal(result.annual[0].values[6], -100);
});

test('Rockford annual margin weights the actual monthly percentages, even when they differ from the cost-based margin', () => {
  const input = fixture();
  input.current = months(2026, 0, 0, 0);
  input.current[0] = { year: 2026, month: 1, sales: 100, cost: 50, margin: 10 };
  input.current[1] = { year: 2026, month: 2, sales: 300, cost: 150, margin: 90 };
  input.current[2].margin = null; // A zero sale has no weight.
  let result = buildDashboardCommercialSummary(input);
  assert.equal(result.annual[1].values[0], 70);
  assert.notEqual(result.annual[1].values[0], 50); // Cost-based margin and simple average both give 50.
  input.current[1].margin = null;
  result = buildDashboardCommercialSummary(input);
  assert.equal(result.annual[1].values[0], null);
  assert.equal(result.annual[0].values[0], 400);
});

test('Rockford YTG subtracts YTD from the annual total and does not invent an annual total from an incomplete year', () => {
  const input = fixture();
  let result = buildDashboardCommercialSummary(input);
  for (let index = 0; index < 4; index++) assert.equal(result.progress[1].values[index], result.annual[0].values[index] - result.progress[0].values[index]);
  input.current[0].sales = null;
  result = buildDashboardCommercialSummary(input);
  assert.equal(result.progress[1].values[0], null);
  assert.notEqual(result.seasons[1].values[0], null); // Ver. remains a direct July–December sum.
});

test('cutoff and season ranges operate on each selected calendar year, including zero and twelve closed months', () => {
  for (const year of [2026, 2027, 2028, 2029]) {
    const input = fixture(year);
    input.winterMonths = [3, 4, 5, 6, 7, 8]; input.summerMonths = [1, 2, 9, 10, 11, 12];
    input.current[0].sales += 123.456789;
    let result = buildDashboardCommercialSummary(input);
    near(result.seasons[0].values[0], (11161.6 * 4 + 11116.8 * 2) / 6);
    near(result.seasons[0].values[0] + result.seasons[1].values[0], result.annual[0].values[0]);
    input.cutoffMonth = 0;
    result = buildDashboardCommercialSummary(input);
    assert.deepEqual(result.progress[0].values, [0, 0, 0, 0, null, null, null]);
    assert.deepEqual(result.progress[1].values, result.annual[0].values);
    input.cutoffMonth = 12;
    result = buildDashboardCommercialSummary(input);
    assert.deepEqual(result.progress[0].values, result.annual[0].values);
    assert.deepEqual(result.progress[1].values, [0, 0, 0, 0, null, null, null]);
  }
  for (const cutoffMonth of [-1, 13, 1.5, NaN]) assert.throws(() => buildDashboardCommercialSummary({ ...fixture(), cutoffMonth }), RangeError);
});

test('budget sales and costs use only the selected-year _E and preserve missing values, zero and signs', () => {
  const source = { year: 2026, scenarios: [{ scenario: '2026_E', months: [
    { month: 1, sales: 100.123456789, cost: -40, records: 2, nullRecords: 0, nullCostRecords: 0 },
    { month: 2, sales: 0, cost: 0, records: 2, nullRecords: 0, nullCostRecords: 0 },
    { month: 3, sales: -10, cost: 5, records: 2, nullRecords: 0, nullCostRecords: 0 },
    { month: 4, sales: 100, cost: -40, records: 2, nullRecords: 1, nullCostRecords: 0 },
    { month: 5, sales: 100, cost: -40, records: 2, nullRecords: 0, nullCostRecords: 1 },
  ] }, { scenario: '2026FR', months: [{ month: 1, sales: 9999, cost: -9999 }] }] };
  const rows = dashboardBudgetCommercialMonths(source, 2026);
  assert.equal(rows[0].sales, 100.123456789); assert.equal(rows[0].cost, 40);
  assert.equal(rows[1].sales, 0); assert.equal(rows[1].cost, 0);
  assert.equal(rows[2].sales, -10); assert.equal(rows[2].cost, -5);
  assert.equal(rows[3].sales, null); assert.equal(rows[4].cost, null);
  assert.ok(rows.slice(5).every(row => row.sales === null && row.cost === null));
  assert.ok(dashboardBudgetCommercialMonths(source, 2027).every(row => row.sales === null && row.cost === null));
  source.scenarios.push(source.scenarios[0]);
  assert.ok(dashboardBudgetCommercialMonths(source, 2026).every(row => row.sales === null && row.cost === null));
});

test('the Dashboard consolidates all commercial periods under one header and preserves their financial values', async () => {
  const { DashboardCommercialSummary } = await import('./dashboard-commercial-summary.tsx');
  const { PlanningDisplayProvider } = await import('../compartido/planning-display.tsx');
  const input = fixture();
  const budgetSource = { year: input.year, scenarios: [{ scenario: '2026_E', executionDate: '2026-11-18',
    months: input.budget.map(row => ({ month: row.month, sales: row.sales, cost: -row.cost, records: 3, nullRecords: 0, nullCostRecords: 0 })) }] };
  const html = renderToStaticMarkup(createElement(PlanningDisplayProvider, null, createElement(DashboardCommercialSummary, {
    data: { ...input, budget: dashboardBudgetCommercialMonths(budgetSource, input.year), budgetExecutionDate: '2026-11-18' }, cutoffMonth: 6,
  })));
  assert.equal((html.match(/<table\b/g) ?? []).length, 1);
  assert.equal((html.match(/<thead>/g) ?? []).length, 1);
  assert.ok(html.includes('data-commercial-summary="consolidated"'));
  assert.equal((html.match(/scope="rowgroup"/g) ?? []).length, 3);
  for (const group of ['annual', 'progress', 'seasons']) assert.ok(html.includes(`data-commercial-summary-group="${group}"`));
  for (const row of ['annual-sales', 'annual-margin', 'ytd', 'ytg', 'winter', 'summer']) assert.ok(html.includes(`data-commercial-summary-row="${row}"`));
  const expected = buildDashboardCommercialSummary({ ...input, budget: dashboardBudgetCommercialMonths(budgetSource, input.year) });
  for (const row of [...expected.annual, ...expected.progress, ...expected.seasons]) {
    const renderedRow = html.split(`data-commercial-summary-row="${row.id}"`)[1].split('</tr>')[0];
    assert.equal((renderedRow.match(/<td\b/g) ?? []).length, 7);
    row.values.forEach((value, index) => {
      assert.ok(renderedRow.includes(`data-commercial-summary-column="${index}"${value === null ? '' : ` data-commercial-summary-value="${value}"`}`));
    });
  }
  assert.ok(html.includes('>PPTO 2026</span>')); assert.ok(html.includes('>2026 / PPTO</span>'));
  for (const label of ['Visión anual', 'Acumulado y saldo del año', 'Venta por temporada', 'YTD · Acumulado', 'YTG · Saldo del año', 'Invierno', 'Verano']) assert.ok(html.includes(label));
  assert.ok(html.includes('>22.278</td>')); assert.ok(html.includes('>11.162</td>')); assert.ok(html.includes('>11.117</td>'));
  assert.ok(html.includes('>57,3</td>')); assert.ok(html.includes('>+13%</span>')); assert.ok(html.includes('>+15%</span>'));
  assert.equal((html.match(/aria-label="No aplica"/g) ?? []).length, 3);
  assert.match(html, /Corte YTD: <strong>Jun<\/strong>/);
  assert.match(html, /Corte fijo en junio/);
  assert.ok(!html.includes('<select'));
  assert.ok(!html.includes('NaN')); assert.ok(!html.includes('Infinity'));
});
