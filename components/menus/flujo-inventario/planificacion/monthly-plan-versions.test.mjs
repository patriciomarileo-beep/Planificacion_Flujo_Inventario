import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

let current;
globalThis.__versionTestHooks = {
  useState(initial) {
    const h = current, i = h.index++;
    if (!(i in h.slots)) h.slots[i] = initial;
    return [h.slots[i], update => { h.slots[i] = typeof update === 'function' ? update(h.slots[i]) : update; }];
  },
  useRef(initial) { const i = current.index++; return current.slots[i] ??= { current: initial }; },
  useId() { return `version-test-${current.index++}`; },
  useEffect(effect, deps) {
    const h = current, i = h.index++, previous = h.slots[i];
    if (!previous || deps.some((value, index) => !Object.is(value, previous.deps[index]))) {
      previous?.cleanup?.(); h.slots[i] = { deps, effect };
      h.effects.push(() => { h.slots[i].cleanup = effect(); });
    }
  },
};
const stub = 'data:text/javascript,' + encodeURIComponent('export const {useState,useRef,useId,useEffect}=globalThis.__versionTestHooks;');
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'react' && context.parentURL?.endsWith('/monthly-plan-versions.tsx')) return { url: stub, shortCircuit: true };
    if (specifier.startsWith('@/')) return next(new URL('../../../../' + specifier.slice(2) + '.ts', import.meta.url).href, context);
    if (specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier) && !context.parentURL?.includes('/node_modules/')) {
      for (const extension of ['.ts', '.tsx']) { try { return next(specifier + extension, context); } catch {} }
    }
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url.endsWith('.css')) return { format: 'module', source: 'export default {};', shortCircuit: true };
    if (url.endsWith('.tsx')) return { format: 'module', shortCircuit: true, source: ts.transpileModule(readFileSync(new URL(url), 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
    }).outputText };
    return next(url, context);
  },
});
const { MonthlyPlanVersions } = await import('./monthly-plan-versions.tsx');
const filters = { year: 2027, brand: 'KEDS', className: 'CALZADO' };
const months = Array.from({ length: 12 }, (_, i) => ({ year: 2027, month: i + 1, phase: 'projection',
  opening: 100, sales: 100, margin: 40, receipts: 0, adjustments: 0, cost: 60, closing: 100,
  previousYearSales: null, variation: null, inventoryDays: 50, coverageDays: null, gmroi: null,
  accountingMarginAmount: null, accountingMarginPct: null, salesOrigin: 'Manual', receiptsOrigin: 'Toolbox', missing: [] }));
const saved = { ...filters, months, id: 'e3805d50-de87-4e56-bbc2-e0e753daf057', createdBy: 'planner@forus.cl', createdAt: '2026-12-01T12:00:00.000Z', description: 'Presupuesto anual' };
const settle = () => new Promise(resolve => setImmediate(resolve));
function nodes(tree, predicate) {
  if (!tree || typeof tree !== 'object') return [];
  return [...(predicate(tree) ? [tree] : []), ...[tree.props?.children].flat(Infinity).flatMap(child => nodes(child, predicate))];
}
function harness(t) {
  const original = globalThis.fetch, requests = [];
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { location: { origin: 'http://localhost' } } });
  globalThis.fetch = (url, options) => new Promise(resolve => requests.push({ url: String(url), options, finish: (body, status = 200) => resolve(Response.json(body, { status })) }));
  const root = { slots: [], effects: [], index: 0 }, dialog = { slots: [], effects: [], index: 0 };
  const render = (h, component, props) => {
    current = h; h.index = 0; const tree = component(props);
    if (h === dialog && !h.slots[0].current) h.slots[0].current = {
      open: false, showCount: 0, closeCount: 0,
      showModal() { this.open = true; this.showCount++; },
      close() { this.open = false; this.closeCount++; },
    };
    for (const effect of h.effects.splice(0)) effect();
    return tree;
  };
  const rootProps = { filters, readSnapshot: () => months };
  const open = () => {
    render(root, MonthlyPlanVersions, rootProps).props.children[0].props.onClick();
    const element = render(root, MonthlyPlanVersions, rootProps).props.children[2];
    return () => render(dialog, element.type, element.props);
  };
  t.after(() => {
    for (const h of [root, dialog]) for (const slot of h.slots) slot?.cleanup?.();
    globalThis.fetch = original;
    if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow); else delete globalThis.window;
  });
  return { requests, open, dialog };
}

test('version dialog submits the captured twelve months and description once and confirms only a valid server response', async t => {
  const h = harness(t), render = h.open();
  let tree = render();
  assert.match(h.requests[0].url, /anio=2027/);
  h.requests[0].finish({ source: 'bigquery', versions: [] }); await settle();
  nodes(tree, node => node.type === 'textarea')[0].props.onChange({ target: { value: 'Presupuesto anual' } });
  tree = render();
  const form = nodes(tree, node => node.type === 'form')[0];
  form.props.onSubmit({ preventDefault() {} });
  form.props.onSubmit({ preventDefault() {} });
  assert.equal(h.requests.length, 2);
  const payload = JSON.parse(h.requests[1].options.body);
  assert.equal(payload.description, 'Presupuesto anual'); assert.equal(payload.months.length, 12);
  assert.equal(payload.year, 2027); assert.equal(payload.createdBy, undefined);
  tree = render();
  assert.ok(nodes(tree, node => node.type === 'button' && node.props.type === 'submit')[0].props.disabled);
  assert.equal(nodes(tree, node => node.type === 'strong' && node.props.children === 'Versión guardada correctamente').length, 0);
  h.requests[1].finish({ source: 'bigquery', version: saved }, 201); await settle();
  tree = render();
  assert.equal(nodes(tree, node => node.type === 'strong' && node.props.children === 'Versión guardada correctamente').length, 1);
  assert.equal(nodes(tree, node => node.type === 'textarea').length, 0);
  assert.equal(nodes(tree, node => node.type === 'li').length, 1);
});

test('a failed version save preserves the description and form and never displays a success message', async t => {
  const h = harness(t), render = h.open(); let tree = render();
  h.requests[0].finish({ source: 'bigquery', versions: [] }); await settle();
  nodes(tree, node => node.type === 'textarea')[0].props.onChange({ target: { value: 'Presupuesto anual' } });
  tree = render(); nodes(tree, node => node.type === 'form')[0].props.onSubmit({ preventDefault() {} });
  h.requests[1].finish({ error: 'Sin permisos de escritura' }, 503); await settle(); tree = render();
  assert.equal(nodes(tree, node => node.type === 'textarea')[0].props.value, 'Presupuesto anual');
  assert.ok(nodes(tree, node => node.props.role === 'alert').some(node => node.props.children === 'Sin permisos de escritura'));
  assert.equal(nodes(tree, node => node.type === 'strong' && node.props.children === 'Versión guardada correctamente').length, 0);
});

test('React Strict Mode effect cleanup and replay keep the native dialog open', async t => {
  const h = harness(t), render = h.open(); render();
  const element = h.dialog.slots[0].current;
  assert.equal(element.open, true);
  const effect = h.dialog.slots.find(slot => slot?.deps?.length === 0);
  effect.cleanup(); effect.cleanup = effect.effect();
  assert.equal(element.open, true);
  assert.equal(element.showCount, 1);
  assert.equal(element.closeCount, 0);
  h.requests[0].finish({ source: 'bigquery', versions: [] }); await settle();
});
