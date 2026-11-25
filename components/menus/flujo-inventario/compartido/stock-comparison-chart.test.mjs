import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import ts from 'typescript';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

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
const { StockComparisonChart, MonthlyComparisonChart } = await import('./stock-comparison-chart.tsx');
const { calculatePlanningFinancialDays } = await import('./planning-financial-days.ts');
const { PlanningCharts } = await import('./planning-charts.tsx');
const { PlanningDisplayProvider } = await import('./planning-display.tsx');
const { planningChartMonths } = await import('./planning-chart-model.ts');
const points = (year, values) => values.map((closing, index) => ({ year, month: index + 1, closing, receipts: 20, cost: 15 }));
const current = points(2027, [892, 1180, 1273, 1167, 1010, 805, 972, 1204, 1308, 1178, 1042, 744]);
const previous = points(2026, [772, 997, 959, 889, 888, 755, 785, 1040, 1134, 1153, 1059, 756]);
const render = (rows, previousRows) => renderToStaticMarkup(createElement(PlanningDisplayProvider, null,
  createElement(StockComparisonChart, { rows: planningChartMonths(rows, 2027), previousRows: planningChartMonths(previousRows, 2026), year: 2027 })));
export const stockChartPreview = () => render(current, previous);

test('stock chart compares two years with monthly overlapping columns, year legend and visible labels', () => {
  const html = stockChartPreview();
  assert.equal((html.match(/data-stock-year="2027"/g) ?? []).length, 12);
  assert.equal((html.match(/data-stock-year="2026"/g) ?? []).length, 12);
  assert.equal((html.match(/data-chart-month=/g) ?? []).length, 12);
  assert.match(html, /class="stockComparisonCurrentValue">1\.180<\/text>/);
  assert.match(html, /class="stockComparisonPreviousValue">997<\/text>/);
  assert.match(html, /Años comparados/);
  assert.match(html, /Columnas superpuestas de 2027 y 2026/);
  const bars = [...html.matchAll(/<rect data-stock-year="(202[67])" data-stock-month="1"[^>]*y="([\d.-]+)"[^>]*height="([\d.-]+)"/g)];
  assert.equal(bars.length, 2);
  assert.ok(Math.abs(Number(bars[0][2]) + Number(bars[0][3]) - Number(bars[1][2]) - Number(bars[1][3])) < 1e-9,
    'Both bars start at the same baseline; stock values are never added together');
});

test('both year colors remain visible for equal values and when either year is larger, including zero and negative values', () => {
  const values = [100, 80, 120, 0, -50, -80, -20];
  const priorValues = [100, 120, 80, 0, -50, -20, -80];
  for (const kind of ['stock', 'financial-days']) {
    const html = renderToStaticMarkup(createElement(PlanningDisplayProvider, null, createElement(MonthlyComparisonChart, {
      kind, year: 2027,
      rows: values.map((value, index) => ({ month: index + 1, value })),
      previousRows: priorValues.map((value, index) => ({ month: index + 1, value })),
    })));
    for (let month = 1; month <= values.length; month++) {
      const bars = [...html.matchAll(new RegExp(`<rect[^>]*data-comparison-year="(202[67])" data-comparison-month="${month}"[^>]*>`, 'g'))]
        .map(match => Object.fromEntries([...match[0].matchAll(/([\w-]+)="([^"]*)"/g)].map(attribute => [attribute[1], attribute[2]])));
      assert.equal(bars.length, 2);
      const current = bars.find(bar => bar['data-comparison-year'] === '2027');
      const previous = bars.find(bar => bar['data-comparison-year'] === '2026');
      const currentCenter = Number(current.x) + Number(current.width) / 2;
      const previousCenter = Number(previous.x) + Number(previous.width) / 2;
      assert.ok(Math.abs(currentCenter - previousCenter) < 1e-9, `${kind}, month ${month}: both years share the same monthly column`);
      assert.ok(Number(previous.x) > Number(current.x));
      assert.ok(Number(previous.x) + Number(previous.width) < Number(current.x) + Number(current.width), 'The current year retains visible edges even when fully covered in height');
      assert.ok(Number(previous['fill-opacity']) > 0 && Number(previous['fill-opacity']) < 1, 'The overlapping area reveals the current year through the previous year');
      assert.notEqual(current.fill, previous.fill);
      assert.ok(Number(current.height) >= 2 && Number(previous.height) >= 2);
      assert.equal(Number(current['data-comparison-value']), values[month - 1]);
      assert.equal(Number(previous['data-comparison-value']), priorValues[month - 1]);
    }
    assert.ok(!/NaN|Infinity/.test(html));
  }
});

test('missing months do not produce invented zero bars, while zero and negative stock remain visible', () => {
  const html = render(points(2027, [-50.123456789, 0, null]), points(2026, [20, null, -10]));
  assert.match(html, /data-stock-value="-50\.123456789"/);
  assert.match(html, /data-stock-year="2027" data-stock-month="2" data-stock-value="0"/);
  assert.ok(!html.includes('data-stock-year="2027" data-stock-month="3"'));
  assert.ok(!html.includes('data-stock-year="2026" data-stock-month="2"'));
  assert.ok(!/NaN|Infinity/.test(html));
  assert.match(html, /— Sin dato para ese mes y año/);
  assert.match(render([], []), /Sin valores de stock final disponibles/);
});

test('year changes and sheet edits update the stock and financial-days charts without changing source rows', () => {
  const before = structuredClone(current);
  const edited = current.map(row => row.month === 1 ? { ...row, closing: 1234.56789 } : row);
  const tree = PlanningCharts({ rows: edited, previousRows: [...previous, ...current], year: 2027 });
  const [stock, days] = tree.props.children;
  assert.equal(stock.type, StockComparisonChart);
  assert.equal(stock.props.rows[0].closing, 1234.56789);
  assert.equal(stock.props.previousRows[0].closing, 772);
  assert.equal(days.props.kind, 'financial-days');
  assert.equal(days.props.rows[0].value, calculatePlanningFinancialDays(edited, 2027, 1).value);
  const next = PlanningCharts({ rows: points(2028, [456]), previousRows: edited, year: 2028 }).props.children[0];
  assert.equal(next.props.rows[0].closing, 456);
  assert.equal(next.props.previousRows[0].closing, 1234.56789);
  assert.deepEqual(current, before);
});

test('financial-days chart replaces movements, uses sheet calculations for each year and displays whole days', () => {
  const currentRows = points(2027, Array(12).fill(1000)).map(row => ({ ...row, cost: row.month * 100 }));
  const priorRows = points(2026, Array(12).fill(800)).map(row => ({ ...row, cost: 200 }));
  const tree = PlanningCharts({ rows: currentRows, previousRows: priorRows, year: 2027 });
  const days = tree.props.children[1];
  assert.equal(days.type, MonthlyComparisonChart);
  assert.equal(days.props.rows[0].value, 300);
  assert.equal(days.props.rows[1].value, 200);
  assert.equal(days.props.previousRows[0].value, 120);
  for (const row of currentRows) assert.equal(days.props.rows[row.month - 1].value, calculatePlanningFinancialDays(currentRows, 2027, row.month).value);
  const html = renderToStaticMarkup(createElement(PlanningDisplayProvider, null, createElement(MonthlyComparisonChart, days.props)));
  assert.match(html, /data-planning-chart="financial-days"/);
  assert.match(html, /Días Financieros · 2027/);
  assert.match(html, /class="stockComparisonCurrentValue">300<\/text>/);
  assert.match(html, /class="stockComparisonPreviousValue">120<\/text>/);
  assert.ok(!html.includes('MM CLP'));
  assert.ok(!html.includes('Ingresos previstos y salidas a costo'));
  assert.equal((html.match(/data-comparison-year="2027"/g) ?? []).length, 12);
});

test('financial-days chart keeps negative and zero days and leaves missing accumulated costs unavailable', () => {
  const rows = points(2027, Array(12).fill(1000)).map(row => ({ ...row, cost: 100 }));
  rows[0].closing = -1000; rows[1].closing = 0; rows[3].cost = null;
  const days = PlanningCharts({ rows, year: 2027 }).props.children[1];
  assert.equal(days.props.rows[0].value, -300);
  assert.equal(days.props.rows[1].value, 0);
  assert.ok(days.props.rows.slice(3).every(row => row.value === null));
  assert.ok(days.props.previousRows.every(row => row.value === null));
});
