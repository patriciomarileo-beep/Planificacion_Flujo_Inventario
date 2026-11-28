import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

registerHooks({
  resolve(s, c, next) {
    if (s.endsWith('.module.css')) return { url: 'data:text/javascript,export default new Proxy({},{get:(_,k)=>String(k)})', shortCircuit: true };
    try { return next(s, c); } catch (error) {
      for (const extension of ['.ts', '.tsx']) {
        const url = new URL(s + extension, c.parentURL);
        if (existsSync(url)) return { url: url.href, shortCircuit: true };
      }
      throw error;
    }
  },
  load(url, c, next) {
    if (!url.endsWith('.tsx')) return next(url, c);
    return { format: 'module', shortCircuit: true, source: ts.transpileModule(readFileSync(fileURLToPath(url), 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.ReactJSX },
    }).outputText };
  },
});
const { HistoricalSuggestionRows, HistoricalPlanBase } = await import('./historical-plan-suggestions.tsx');
const { PlanningDisplayProvider } = await import('./planning-display.tsx');
const { detailedPlansReducer, detailedPlanKey } = await import('./detailed-planning-model.ts');
const scope = { brand: 'CATERPILLAR', className: 'CALZADO', collection: '"INVIERNO-2027"', gender: '"HOMBRE"', type: '"BOTIN"', year: 2027 };
const data = { source: 'bigquery', table: 'test.history', filters: { ...scope, collection: '"INVIERNO-2026"', year: 2026 }, sourceModifiedAt: 'version', snapshotTime: 'snapshot',
  rows: Array.from({ length: 12 }, (_, i) => ({ year: 2026, month: i + 1, present: i === 2 || i === 8, records: i === 2 || i === 8 ? 1 : 0,
    sales: i === 2 || i === 8 ? 972.109428 : null, cost: i === 2 || i === 8 ? 360.7617582209789 : null,
    margin: i === 2 || i === 8 ? 62.88877076696977 : null, marginStatus: i === 2 || i === 8 ? 'available' : 'missing', warnings: [] })) };
const render = element => renderToStaticMarkup(React.createElement(PlanningDisplayProvider, null, element));
const table = props => render(React.createElement('table', null, React.createElement('tbody', null, React.createElement(HistoricalSuggestionRows, props))));

test('monthly reference rows keep the original fifteen periods and label observed, suggested and missing values', () => {
  const html = table({ scope, data, field: 'sales' });
  assert.match(html, /Histórico 2026/); assert.match(html, /Sugerido 2027/);
  assert.match(html, /Referencia disponible/); assert.match(html, /Sin referencia/); assert.match(html, /No adoptado/);
  assert.equal((html.match(/<td\b/g) ?? []).length, 30);
  assert.doesNotMatch(html, /<input|NaN|Infinity/);
});

test('adopted reference cells remain distinguished from suggestions and manual plan cells', () => {
  const plans = detailedPlansReducer({}, { type: 'adopt-history', scope, data, months: [3], acknowledgeWarnings: false, replaceExisting: false, application: 'id' });
  const html = table({ scope, data, field: 'margin', draft: plans[detailedPlanKey(scope)] });
  assert.match(html, />Adoptado</); assert.match(html, /62,9/); assert.doesNotMatch(html, /62,9%/);
  assert.match(html, /Referencia adoptada; el valor planificado permanece editable/);
});

test('adoption controls default to the season, preserve manual edits and require explicit warned-month decisions', () => {
  const html = render(React.createElement(HistoricalPlanBase, { scope, data, onApply() {}, onUndo() {} }));
  assert.match(html, /Utilizar referencias históricas como base/);
  assert.match(html, /aria-label="Incorporar Mar"[^>]*checked=""/);
  assert.doesNotMatch(html, /aria-label="Incorporar Sep"[^>]*checked/);
  assert.match(html, /Reemplazar explícitamente/); assert.match(html, /Utilizar los meses advertidos/);
  assert.match(html, /No es presupuesto aprobado/);
});
