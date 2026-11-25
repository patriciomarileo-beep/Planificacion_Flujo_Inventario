import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import ts from 'typescript';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { buildDashboardCostSummary, dashboardBudgetCosts } from './dashboard-cost-summary-model.ts';

registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier) && !context.parentURL?.includes('/node_modules/')) {
      for (const extension of ['.ts', '.tsx']) { try { return next(specifier + extension, context); } catch {} }
    }
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url.endsWith('.css')) return { format: 'module', source: 'export default new Proxy({}, {get: (_, key) => key});', shortCircuit: true };
    if (url.endsWith('.tsx')) return { format: 'module', shortCircuit: true,
      source: ts.transpileModule(readFileSync(new URL(url), 'utf8'), { compilerOptions: {
        target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.ReactJSX,
      } }).outputText };
    return next(url, context);
  },
});
const { DashboardCostSummary } = await import('./dashboard-cost-summary.tsx');
const { PlanningDisplayProvider } = await import('../compartido/planning-display.tsx');

const months = (year, base) => Array.from({ length: 12 }, (_, index) => ({ year, month: index + 1, cost: base + index }));
function fixture(year = 2027) {
  return { year, current: months(year, 118), previous: months(year - 1, 106),
    older: months(year - 2, 101), budget: months(year, 112) };
}
function budgetResponse(year = 2027) {
  return { year, source: 'bigquery', scenarios: [{ scenario: `${year}_E`, executionDate: '2026-11-17',
    months: months(year, 112).map(row => ({ month: row.month, cost: -row.cost, realCost: -99999, records: 3, nullCostRecords: 0 })) },
    { scenario: `${year}E`, months: months(year, 99999).map(row => ({ ...row, records: 3, nullCostRecords: 0 })) }] };
}

test('cost summary compares the visible sheet with prior years and the selected-year budget, with monthly and quarterly YTD differences', () => {
  const result = buildDashboardCostSummary(fixture());
  assert.equal(result.months.length, 12);
  assert.deepEqual(result.months[0].values, [118, 106, 112, 101, 12, 12, 6, 6, 5, 5]);
  assert.deepEqual(result.months[1].values, [119, 107, 113, 102, 12, 24, 6, 12, 5, 10]);
  assert.deepEqual(result.annual.values, [1482, 1338, 1410, 1278, 144, 144, 72, 72, 60, 60]);
  assert.deepEqual(result.quarters[0].values, [357, 321, 339, 306, 36, 36, 18, 18, 15, 15]);
  assert.deepEqual(result.quarters[1].values, [366, 330, 348, 315, 36, 72, 18, 36, 15, 30]);
  assert.equal(result.quarters[3].values[5], result.annual.values[4]);
});

test('missing or duplicate months block affected totals and YTD sums without erasing later monthly or quarterly differences', () => {
  const input = fixture();
  input.current[1].cost = null;
  input.previous.push({ year: 2026, month: 3, cost: 108 });
  const result = buildDashboardCostSummary(input);
  assert.equal(result.months[1].values[4], null);
  assert.equal(result.months[2].values[1], null);
  assert.equal(result.months[2].values[6], 6);
  assert.equal(result.months[3].values[4], 12);
  assert.equal(result.months[3].values[5], null);
  assert.equal(result.quarters[1].values[4], 36);
  assert.equal(result.quarters[1].values[5], null);
  assert.equal(result.annual.values[0], null);
  assert.equal(result.annual.values[1], null);
  assert.equal(result.annual.values[2], 1410);
});

test('calculations keep full precision, zero and negative differences and do not mutate source rows', () => {
  const input = fixture(), before = structuredClone(input);
  input.current[0].cost = 0;
  input.current[1].cost = 118.123456789;
  const changed = structuredClone(input);
  const result = buildDashboardCostSummary(input);
  assert.equal(result.months[0].values[0], 0);
  assert.equal(result.months[0].values[4], -106);
  assert.equal(result.months[1].values[4], 118.123456789 - 107);
  assert.equal(result.months[1].values[5], -106 + 118.123456789 - 107);
  assert.deepEqual(input, changed);
  assert.notDeepEqual(input, before);
});

test('PPTO reads only the matching selected-year _E scenario, reverses the expense sign and keeps missing costs pending', () => {
  const source = budgetResponse();
  source.scenarios[0].months[0].cost = 0;
  source.scenarios[0].months[1].nullCostRecords = 1;
  source.scenarios[0].months[2].records = 0;
  source.scenarios[0].months[3].cost = NaN;
  source.scenarios[0].months[4].cost = null;
  const rows = dashboardBudgetCosts(source, 2027);
  assert.equal(rows[0].cost, 0);
  assert.ok(!Object.is(rows[0].cost, -0));
  assert.ok(rows.slice(1, 5).every(row => row.cost === null));
  assert.equal(rows[5].cost, 117);
  assert.ok(dashboardBudgetCosts(source, 2026).every(row => row.cost === null));
  assert.ok(dashboardBudgetCosts({ ...source, scenarios: source.scenarios.slice(1) }, 2027).every(row => row.cost === null));
  assert.ok(dashboardBudgetCosts(null, 2027).every(row => row.cost === null));
  source.scenarios.push(source.scenarios[0]);
  assert.ok(dashboardBudgetCosts(source, 2027).every(row => row.cost === null));
});

test('editing the sheet and changing the year updates the summary without substituting a different budget year', () => {
  const input = fixture();
  input.current[5].cost = 999;
  const result = buildDashboardCostSummary(input);
  assert.equal(result.months[5].values[0], 999);
  assert.equal(result.months[5].values[6], 999 - 117);
  assert.equal(result.quarters[1].values[0], 121 + 122 + 999);
  const next = fixture(2028);
  next.budget = dashboardBudgetCosts(budgetResponse(2027), 2028);
  assert.equal(buildDashboardCostSummary(next).annual.values[2], null);
});

test('rendered summary exposes the monthly, annual and quarterly values with the selected-year PPTO and sign colors', () => {
  const input = fixture();
  input.current[0].cost = 0;
  input.current[1].cost = null;
  const html = renderToStaticMarkup(createElement(PlanningDisplayProvider, null, createElement(DashboardCostSummary, {
    year: input.year, rows: input.current, previousRows: input.previous, olderRows: input.older, budgetSource: budgetResponse(),
  })));
  assert.match(html, /2027 PPTO/);
  assert.ok(!html.includes('2026 PPTO'));
  assert.match(html, /2027\/PPTO/);
  assert.match(html, /data-cost-summary-value="-106"/);
  assert.match(html, /costSummaryNegative/);
  assert.match(html, /costSummaryPositive/);
  assert.match(html, /data-cost-summary-period="Total año"/);
  assert.equal((html.match(/data-cost-summary-period="Q[1-4]"/g) ?? []).length, 4);
  assert.match(html, /aria-label="Sin dato"/);
  assert.ok(!html.includes('NaN'));
  assert.match(html, /son importes, no porcentajes/);
});
