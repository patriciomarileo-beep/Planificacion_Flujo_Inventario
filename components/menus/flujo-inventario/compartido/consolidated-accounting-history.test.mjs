import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

let current;
globalThis.__accountingHooks = {
  useState(initial) { const h = current, index = h.index++; if (!(index in h.slots)) h.slots[index] = initial;
    return [h.slots[index], value => { h.slots[index] = typeof value === 'function' ? value(h.slots[index]) : value; }]; },
  useEffect(effect, deps) { const h = current, index = h.index++, old = h.slots[index];
    if (!old || deps.some((value, i) => !Object.is(value, old.deps[i]))) {
      old?.cleanup?.(); h.slots[index] = { deps }; h.effects.push(() => { h.slots[index].cleanup = effect(); });
    } },
};
const react = 'data:text/javascript,' + encodeURIComponent('export const { useState, useEffect } = globalThis.__accountingHooks;');
const root = new URL('../../../../', import.meta.url);
registerHooks({ resolve(specifier, context, next) {
  if (context.parentURL?.endsWith('/consolidated-accounting-history.tsx')) {
    if (specifier === 'react') return { url: react, shortCircuit: true };
    if (specifier === './planning-data-cache') return { url: 'data:text/javascript,export const planningFetch = (...args) => globalThis.__accountingFetch(...args);', shortCircuit: true };
    if (specifier === './use-planning-cache') return { url: 'data:text/javascript,export const usePlanningRevision = () => "0";', shortCircuit: true };
    if (specifier === '../planificacion/monthly-planning-grid') return { url: 'data:text/javascript,export function MonthlyPlanningReferenceRow(){};', shortCircuit: true };
  }
  if (specifier.startsWith('@/')) return next(new URL(specifier.slice(2) + '.ts', root).href, context);
  if (specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier)) { try { return next(specifier + '.ts', context); } catch {} }
  return next(specifier, context);
}, load(url, context, next) {
  if (url.endsWith('.tsx')) return { format: 'module', shortCircuit: true, source: ts.transpileModule(readFileSync(new URL(url), 'utf8'),
    { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText };
  return next(url, context);
} });
const { ConsolidatedAccountingHistory } = await import('./consolidated-accounting-history.tsx');
const settle = () => new Promise(resolve => setImmediate(resolve));

test('historical accounting loads at most two brands at a time and divides consolidated margin by consolidated sales', async t => {
  const h = { slots: [], effects: [], index: 0, requests: [] };
  globalThis.__accountingFetch = url => new Promise(resolve => h.requests.push({ url, finish: amount => {
    const params = new URL(url, 'http://local').searchParams, brand = params.get('marca');
    resolve({ ok: true, json: async () => ({ source:'bigquery', brand, className:'CALZADO', year:2025, scenario:'2025E',
      months:Array.from({length:12}, (_,i) => ({ month:i+1, value:amount, records:1 })) }) });
  } }));
  t.after(() => { for (const slot of h.slots) slot?.cleanup?.(); delete globalThis.__accountingFetch; });
  const brands = ['A','B','C'];
  const snapshots = Object.fromEntries(brands.map((brand, i) => [brand, { comparisons: { 2025: Array.from({length:12}, (_,j) => ({ year:2025, month:j+1, sales:[100,300,100][i] })) } }]));
  const render = () => { current = h; h.index = 0; const value = ConsolidatedAccountingHistory({ brands, className:'CALZADO', year:2025, snapshots });
    for (const effect of h.effects.splice(0)) effect(); return value; };
  assert.equal(render().props.role, undefined);
  assert.equal(h.requests.length, 2);
  assert.match(h.requests[0].url, /historico=1/);
  h.requests[0].finish(20); await settle();
  assert.equal(h.requests.length, 3);
  h.requests[1].finish(60); h.requests[2].finish(20); await settle();
  const row = render().props.row;
  assert.equal(row.label, '2025');
  assert.equal(row.cells[0].value, 20);
  assert.equal(row.periodCells.year.value, 20);
});
