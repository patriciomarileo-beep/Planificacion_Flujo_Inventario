import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
let current;
globalThis.__brandPlanHooks = {
  useState(initial) {
    const h = current, index = h.index++;
    if (!(index in h.slots)) h.slots[index] = initial;
    return [h.slots[index], update => { h.slots[index] = typeof update === 'function' ? update(h.slots[index]) : update; }];
  },
  useEffect(effect, deps) {
    const h = current, index = h.index++, previous = h.slots[index];
    if (!previous || deps.some((value, i) => !Object.is(value, previous.deps[i]))) {
      previous?.cleanup?.(); h.slots[index] = { deps };
      h.effects.push(() => { h.slots[index].cleanup = effect(); });
    }
  },
};
const stub = 'data:text/javascript,' + encodeURIComponent('export const {useState,useEffect}=globalThis.__brandPlanHooks;');
registerHooks({ resolve(specifier, context, next) {
  if (specifier === 'react' && context.parentURL?.endsWith('/use-brand-annual-plans.ts')) return { url: stub, shortCircuit: true };
  if (specifier.startsWith('@/')) specifier = new URL('../../../../' + specifier.slice(2), import.meta.url).href;
  if ((specifier.startsWith('.') || specifier.startsWith('file:')) && !/\.[a-z]+$/i.test(specifier)) {
    try { return next(specifier + '.ts', context); } catch {}
  }
  return next(specifier, context);
} });
const { useBrandAnnualPlans } = await import('./use-brand-annual-plans.ts');
const { ANNUAL_PLAN_SAVED_EVENT } = await import('./use-annual-inventory-plan.ts');
const settle = () => new Promise(resolve => setImmediate(resolve));
const plan = (year, sales) => ({ year, brand: 'KEDS', className: 'CALZADO',
  months: Array.from({ length: 12 }, (_, i) => ({ year, month: i + 1, sales })) });
const body = plans => ({ source: 'bigquery', brand: 'KEDS', className: '__TOTAL_BRAND__', plans });
function harness(t) {
  const originalFetch = globalThis.fetch, originalWindow = globalThis.window;
  globalThis.window = new EventTarget();
  const h = { slots: [], effects: [], index: 0, requests: [], active: true, brand: 'KEDS', year: 2027, comparisons: [2025, 2026] };
  globalThis.fetch = (url, options) => new Promise(resolve => h.requests.push({ url, options, finish: (data, status = 200) => resolve(Response.json(data, { status })) }));
  h.render = (props = {}) => {
    Object.assign(h, props); current = h; h.index = 0;
    h.value = useBrandAnnualPlans(h.active, h.brand, h.year, h.comparisons);
    for (const effect of h.effects.splice(0)) effect();
    return h.value;
  };
  t.after(() => { h.slots.forEach(slot => slot?.cleanup?.()); globalThis.fetch = originalFetch;
    if (originalWindow === undefined) delete globalThis.window; else globalThis.window = originalWindow; });
  return h;
}

test('TODAS reads every requested year in one call and refreshes after switching from an edited class', async t => {
  const h = harness(t); assert.equal(h.render().loading, true);
  assert.equal(h.requests.length, 1);
  assert.equal(new URL(h.requests[0].url, 'http://local').searchParams.get('anios'), '2025,2026,2027');
  h.requests[0].finish(body([plan(2027, 100)])); await settle();
  assert.equal(h.render().plans[0].months[0].sales, 100);
  h.render({ active: false }); h.render({ active: true });
  assert.equal(h.requests.length, 2); assert.equal(h.render().loading, true);
  h.requests[1].finish(body([plan(2027, 120)])); await settle();
  assert.equal(h.render().plans[0].months[0].sales, 120);
});

test('late responses, failures and incompatible plans cannot replace the selected consolidated scope', async t => {
  const h = harness(t); h.render(); h.render({ year: 2028 });
  h.requests[1].finish(body([plan(2028, 200)])); await settle();
  h.requests[0].finish(body([plan(2027, 999)])); await settle();
  assert.equal(h.render().plans[0].months[0].sales, 200);
  h.value.retry(); h.render(); h.requests[2].finish({ error: 'No se pudo leer el guardado' }, 503); await settle();
  assert.match(h.render().error, /guardado/); assert.deepEqual(h.value.plans, []);
  h.value.retry(); h.render(); h.requests[3].finish(body([{ ...plan(2028, 999), brand: 'OTRA' }])); await settle();
  assert.match(h.render().error, /no corresponden/);
});

test('a save finishing after TODAS was selected triggers a fresh read for the matching brand and year', async t => {
  const h = harness(t); h.render(); h.requests[0].finish(body([])); await settle(); h.render();
  window.dispatchEvent(new CustomEvent(ANNUAL_PLAN_SAVED_EVENT, { detail: { brand: 'OTRA', year: 2027 } })); h.render();
  assert.equal(h.requests.length, 1);
  window.dispatchEvent(new CustomEvent(ANNUAL_PLAN_SAVED_EVENT, { detail: { brand: 'KEDS', year: 2027 } })); h.render();
  assert.equal(h.requests.length, 2);
  h.requests[1].finish(body([plan(2027, 180)])); await settle();
  assert.equal(h.render().plans[0].months[0].sales, 180);
});
