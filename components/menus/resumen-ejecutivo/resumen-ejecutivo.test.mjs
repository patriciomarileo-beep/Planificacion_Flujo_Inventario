import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import ts from 'typescript';
import { renderToStaticMarkup } from 'react-dom/server';

let current;
globalThis.__executiveMenuHooks = {
  useState(initial) {
    const h = current, i = h.index++;
    if (!(i in h.slots)) h.slots[i] = typeof initial === 'function' ? initial() : initial;
    return [h.slots[i], value => { h.slots[i] = typeof value === 'function' ? value(h.slots[i]) : value; }];
  },
  useRef(initial) { return globalThis.__executiveMenuHooks.useState({ current: initial })[0]; },
  useMemo(compute) { return compute(); },
  useEffect(effect, deps) {
    const h = current, i = h.index++, previous = h.slots[i];
    if (!previous || deps.some((value, j) => !Object.is(value, previous.deps[j]))) {
      previous?.cleanup?.(); h.slots[i] = { deps };
      h.effects.push(() => { h.slots[i].cleanup = effect(); });
    }
  },
};
const stub = 'data:text/javascript,' + encodeURIComponent('export const {useState,useRef,useMemo,useEffect}=globalThis.__executiveMenuHooks;');
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'react' && context.parentURL?.endsWith('/resumen-ejecutivo.tsx')) return { url: stub, shortCircuit: true };
    if (specifier.startsWith('@/')) return next(new URL('../../../' + specifier.slice(2) + '.ts', import.meta.url).href, context);
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url.endsWith('/resumen-ejecutivo.tsx')) return { format: 'module', shortCircuit: true,
      source: ts.transpileModule(readFileSync(new URL(url), 'utf8'), { compilerOptions: {
        module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX,
      } }).outputText };
    return next(url, context);
  },
});
const { ResumenEjecutivo } = await import('./resumen-ejecutivo.tsx');
const settle = () => new Promise(resolve => setImmediate(resolve));
const fixture = {
  updatedAt: '2026-11-25T12:00:00Z', filterOptions: { marcas: ['KEDS', 'ROCKFORD'], clases: ['CALZADO'], anios: ['2026'] },
  executiveSummary: [{ key: 'winter-2026', title: 'Invierno 2026', collection: 'INVIERNO', year: 2026,
    rows: [{ key: 'otb_total', label: 'OTB Total', amountMmClp: 1000, units: 20 }] }],
};
function harness(t, readOnly = false) {
  const h = { slots: [], effects: [], index: 0, active: false, requests: [] };
  t.mock.method(globalThis, 'fetch', (url, options) => new Promise(resolve => {
    h.requests.push({ url, options, finish: (body = fixture, status = 200) => resolve(Response.json(body, { status })) });
  }));
  h.render = (active = h.active) => {
    h.active = active; current = h; h.index = 0;
    h.view = ResumenEjecutivo({ active, readOnly });
    h.effects.splice(0).forEach(effect => effect());
    return h.view;
  };
  t.after(() => h.slots.forEach(slot => slot?.cleanup?.()));
  return h;
}
function find(element, predicate) {
  if (!element || typeof element !== 'object') return null;
  if (predicate(element)) return element;
  for (const child of [element.props?.children].flat(Infinity)) {
    const result = find(child, predicate);
    if (result) return result;
  }
  return null;
}

test('read-only summary retains filters and values but exposes no OTB or exchange-rate editor', async t => {
  const h = harness(t, true); h.render(true);
  const data = structuredClone(fixture);
  data.executiveSummary[0].rows.push({ key: 'otb_model_five', label: 'OTB MODELO', amountMmClp: 50, pctOtb: 5, units: null },
    { key: 'tc', label: 'TC', amountMmClp: null, tc: 950, units: null });
  h.requests[0].finish(data); await settle(); h.render();
  const html = renderToStaticMarkup(h.view);
  assert.match(html, /OTB MODELO/); assert.match(html, /5,00%/); assert.match(html, /950/);
  assert.doesNotMatch(html, /type="number"|Calcular OTB|Calcular TC/);
  const brand = find(h.view, element => element.type === 'select');
  brand.props.onChange({ target: { value: 'ROCKFORD' } });
  assert.equal(h.requests.length, 2);
  assert.ok(h.requests.every(item => item.options?.method !== 'POST'));
  h.requests[1].finish(data); await settle();
});

test('other menus do not query the executive summary and returning preserves loaded results and filters', async t => {
  const h = harness(t);
  assert.equal(h.render(), null);
  assert.equal(h.requests.length, 0);
  h.render(true); h.render();
  assert.equal(h.requests.length, 1);
  assert.equal(h.requests[0].url, '/api/flujo');
  h.requests[0].finish(); await settle(); h.render();
  assert.match(renderToStaticMarkup(h.view), /Invierno 2026/);
  assert.equal(h.render(false), null);
  h.render(true);
  assert.equal(h.requests.length, 1);
  const year = find(h.view, element => element.type === 'select' && element.props.value === '2026');
  assert.ok(year, 'The chosen year survives changing menus');
});

test('the extracted menu keeps filtering, server errors and explicit refresh available', async t => {
  const h = harness(t); h.render(true);
  h.requests[0].finish({ error: 'Origen no disponible' }, 503); await settle(); h.render();
  assert.match(renderToStaticMarkup(h.view), /Origen no disponible/);
  const refresh = find(h.view, element => element.type === 'button');
  void refresh.props.onClick();
  h.requests[1].finish(); await settle(); h.render();
  const brand = find(h.view, element => element.type === 'select');
  brand.props.onChange({ target: { value: 'ROCKFORD' } });
  assert.equal(h.requests[2].url, '/api/flujo?marca=ROCKFORD&anio=2026');
  h.requests[2].finish(); await settle(); h.render();
  assert.match(renderToStaticMarkup(h.view), /Resumen ejecutivo/);
});
