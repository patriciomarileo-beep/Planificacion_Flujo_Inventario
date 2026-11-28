import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

registerHooks({
  resolve(specifier, context, next) {
    if (specifier.endsWith('.module.css')) return { url: 'data:text/javascript,export default new Proxy({},{get:(_,k)=>String(k)})', shortCircuit: true };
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
      compilerOptions: { module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.ReactJSX },
    }).outputText };
  },
});
const { DetailedPlanningWorkspace } = await import('./detailed-planning-workspace.tsx');
const { PlanningDisplayProvider } = await import('./planning-display.tsx');
const { detailedPlansReducer: reduce } = await import('./detailed-planning-model.ts');
const { gtcValue } = await import('../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog.ts');
const scope = { brand: 'CATERPILLAR', className: 'CALZADO', collection: gtcValue('INVIERNO-2027'), gender: gtcValue('HOMBRE'), type: gtcValue('BOTIN'), year: 2027 };
const markup = plans => renderToStaticMarkup(React.createElement(PlanningDisplayProvider, null,
  React.createElement(DetailedPlanningWorkspace, { scope, plans, dispatch() {}, onReturnToAggregate() {} })));

test('local UI displays the existing fifteen periods, an undefined opening and no aggregate references', () => {
  const html = markup({});
  assert.match(html, /Planificación detallada/);
  assert.match(html, /No guardado en BigQuery/);
  assert.match(html, /placeholder="Pendiente de definir"/);
  assert.match(html, /TOTAL H1/); assert.match(html, /TOTAL H2/); assert.match(html, /TOTAL 2027/);
  assert.match(html, /12 meses con cierre pendiente/);
  assert.doesNotMatch(html, /Comparar con históricos|Por negocio|Guardar cambios en BigQuery/);
  const adjustmentRow = html.match(/<tr[^>]*><th[^>]*[^]*?Ajustes previstos[^]*?<\/tr>/)?.[0];
  assert.ok(adjustmentRow?.includes('Ajustes previstos Ene 2027 en MM CLP'));
  const costRow = html.match(/<tr\b[^>]*>[\s\S]*?<\/tr>/g)?.find(row => /<th[^>]*>Salidas a costo</.test(row));
  assert.ok(costRow);
  assert.doesNotMatch(costRow, /type="number"/);
});

test('local UI renders the computed carry-forward and a negative-stock warning without a save action', () => {
  let plans = reduce({}, { type: 'opening', scope, value: '0' });
  for (const [field, value] of Object.entries({ sales: '60', margin: '50', receipts: '0', adjustments: '0' })) {
    plans = reduce(plans, { type: 'edit', scope, month: 1, field, value });
  }
  const html = markup(plans);
  assert.match(html, /Stock final negativo en/);
  assert.match(html, /-30/);
  assert.match(html, /Ajustes previstos Ene 2027 en MM CLP/);
  assert.doesNotMatch(html, /Guardar cambios en BigQuery/);
});
