import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

let current;
globalThis.__catalogHooks = {
  useState(initial) {
    const h = current, index = h.index++;
    if (!(index in h.slots)) h.slots[index] = initial;
    return [h.slots[index], value => {
      h.slots[index] = typeof value === 'function' ? value(h.slots[index]) : value;
      if (h.flushUpdates) h.render();
    }];
  },
  useEffect(effect, deps) {
    const h = current, index = h.index++, previous = h.slots[index];
    if (!previous || deps.some((value, i) => !Object.is(value, previous.deps[i]))) {
      previous?.cleanup?.();
      h.slots[index] = { deps };
      h.effects.push(() => { h.slots[index].cleanup = effect(); });
    }
  },
};
const reactStub = 'data:text/javascript,' + encodeURIComponent('export const { useState, useEffect } = globalThis.__catalogHooks;');
registerHooks({ resolve(specifier, context, next) {
  if (specifier === 'react' && context.parentURL?.endsWith('/use-inventory-catalog.ts')) return { url: reactStub, shortCircuit: true };
  if (specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier)) {
    try { return next(specifier + '.ts', context); } catch { /* normal resolution */ }
  }
  return next(specifier, context);
} });
const { useInventoryCatalog } = await import('./use-inventory-catalog.ts');
const settle = () => new Promise(resolve => setImmediate(resolve));
const rows = brand => [{ brand, className: 'CALZADO', year: 2026, rowCount: 12, monthsWithMovements: 12 }];
function harness(t) {
  const h = { slots: [], effects: [], requests: [], index: 0, revision: '0', flushUpdates: false };
  h.read = (url, force) => new Promise((resolve, reject) => h.requests.push({ url, force, reject,
    finish: (brand, status = 200) => resolve({ ok: status === 200, status, json: async () => status === 200
      ? { source: 'bigquery', brands: [brand], combinations: rows(brand) } : { error: 'Lectura no disponible' } }) }));
  h.render = (revision = h.revision) => {
    h.revision = revision; current = h; h.index = 0;
    h.value = useInventoryCatalog(revision, h.read);
    for (const effect of h.effects.splice(0)) effect();
    return h.value;
  };
  t.after(() => { for (const slot of h.slots) slot?.cleanup?.(); });
  return h;
}

test('receiving brands clears loading atomically even if React renders before another promise continuation', async t => {
  const h = harness(t); h.render(); h.flushUpdates = true;
  h.requests[0].finish('CATERPILLAR'); await settle();
  assert.equal(h.value.loading, false); assert.equal(h.value.error, null);
  assert.equal(h.value.catalog[0].brand, 'CATERPILLAR');
  assert.deepEqual(h.value.brands, ['CATERPILLAR']);
  assert.equal(h.requests.length, 1);
  h.render(); assert.equal(h.value.loading, false);
});

test('eligible Toolbox brands and their selectable historical classes are retained together', async t => {
  const h = harness(t);
  const combinations = [...rows('CATERPILLAR'), ...rows('ROCKFORD')];
  h.read = async () => ({ ok: true, json: async () => ({ source: 'bigquery', brands: ['CATERPILLAR', 'ROCKFORD'], combinations }) });
  h.render(); await settle();
  assert.deepEqual(h.render().brands, ['CATERPILLAR', 'ROCKFORD']);
  assert.deepEqual(h.value.catalog, combinations);
  assert.equal(h.value.loading, false);
});

test('late requests cannot leave the current revision disabled or replace its brands', async t => {
  const h = harness(t); h.render(); h.render('1');
  h.requests[1].finish('ROCKFORD'); await settle();
  h.requests[0].finish('KEDS'); await settle();
  assert.equal(h.render().loading, false); assert.equal(h.value.catalog[0].brand, 'ROCKFORD');
  assert.equal(h.requests.length, 2);
});

test('a background catalog failure retains selectable brands without exposing a blocking loading or error state', async t => {
  const h = harness(t); h.render(); h.requests[0].finish('CATERPILLAR'); await settle(); h.render('1');
  assert.equal(h.render().loading, false); assert.equal(h.value.catalog[0].brand, 'CATERPILLAR');
  h.requests[1].reject(new Error('Error temporal')); await settle();
  assert.equal(h.render().error, null); assert.equal(h.value.refreshError, 'Error temporal');
  assert.equal(h.value.loading, false); assert.equal(h.value.catalog[0].brand, 'CATERPILLAR');
});

test('transient catalog errors retry automatically and recover without a page refresh', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = harness(t); h.render(); h.requests[0].finish('', 503); await settle();
  assert.equal(h.render().loading, true);
  t.mock.timers.tick(1000); await settle();
  assert.equal(h.requests.length, 2); assert.equal(h.requests[1].force, true);
  h.requests[1].finish('CATERPILLAR'); await settle();
  assert.equal(h.render().loading, false); assert.equal(h.value.error, null);
});

test('denied access is not retried automatically and manual retry can load newly authorized brands', async t => {
  const h = harness(t); h.render(); h.requests[0].finish('', 403); await settle();
  assert.equal(h.render().loading, false); assert.equal(h.value.error, 'Lectura no disponible');
  assert.equal(h.requests.length, 1);
  h.value.retry(); h.render();
  assert.equal(h.requests[1].force, true);
  h.requests[1].finish('ROCKFORD'); await settle();
  assert.equal(h.render().loading, false); assert.equal(h.value.error, null);
  assert.equal(h.value.catalog[0].brand, 'ROCKFORD');
});

test('persistent failures stop loading after bounded retries and leave manual retry available', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = harness(t); h.render();
  h.requests[0].finish('', 503); await settle(); t.mock.timers.tick(1000); await settle();
  h.requests[1].finish('', 503); await settle(); t.mock.timers.tick(3000); await settle();
  h.requests[2].finish('', 503); await settle();
  assert.equal(h.render().loading, false); assert.ok(h.value.error); assert.equal(h.requests.length, 3);
  h.value.retry(); h.render(); h.requests[3].finish('CATERPILLAR'); await settle();
  assert.equal(h.render().loading, false); assert.equal(h.value.error, null);
});
