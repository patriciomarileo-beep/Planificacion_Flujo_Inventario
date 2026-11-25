import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

let current;
globalThis.__filterHooks = {
  useState(initial) {
    const h = current, index = h.index++;
    if (!(index in h.slots)) h.slots[index] = initial;
    return [h.slots[index], value => { h.slots[index] = value; }];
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
const reactStub = 'data:text/javascript,' + encodeURIComponent('export const { useState, useEffect } = globalThis.__filterHooks;');
registerHooks({ resolve(specifier, context, next) {
  if (specifier === 'react' && context.parentURL?.endsWith('/use-planning-filters-ready.ts')) return { url: reactStub, shortCircuit: true };
  return next(specifier, context);
} });
const { usePlanningFiltersReady, PLANNING_FILTER_DELAY_MS: delay } = await import('./use-planning-filters-ready.ts');

function harness(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = { slots: [], effects: [], index: 0, active: true, brand: 'KEDS', className: 'CALZADO', year: 2026 };
  h.render = (props = {}) => {
    Object.assign(h, props); current = h; h.index = 0;
    const ready = usePlanningFiltersReady(h.active, h.brand, h.className, h.year);
    for (const effect of h.effects.splice(0)) effect();
    return ready;
  };
  h.unmount = () => { for (const slot of h.slots) slot?.cleanup?.(); };
  t.after(h.unmount);
  return h;
}

test('financial reads remain disabled until a complete visible selection has settled', t => {
  const h = harness(t);
  assert.equal(h.render({ active: false }), false);
  t.mock.timers.tick(delay * 2);
  assert.equal(h.render(), false);
  assert.equal(h.render({ active: true, brand: '' }), false);
  t.mock.timers.tick(delay * 2);
  assert.equal(h.render(), false);
  assert.equal(h.render({ brand: 'KEDS' }), false);
  t.mock.timers.tick(delay - 1);
  assert.equal(h.render(), false);
  t.mock.timers.tick(1);
  assert.equal(h.render(), true);
});

test('rapid brand, class and year changes enable only the final combination', t => {
  const h = harness(t);
  assert.equal(h.render(), false);
  t.mock.timers.tick(200);
  assert.equal(h.render({ brand: 'CATERPILLAR' }), false);
  t.mock.timers.tick(200);
  assert.equal(h.render({ className: 'VESTUARIO' }), false);
  t.mock.timers.tick(200);
  assert.equal(h.render({ year: 2027 }), false);
  t.mock.timers.tick(delay - 1);
  assert.equal(h.render(), false);
  t.mock.timers.tick(1);
  assert.equal(h.render(), true);
});

test('every filter change gates consumers immediately, including all classes', t => {
  const h = harness(t);
  h.render(); t.mock.timers.tick(delay); assert.equal(h.render(), true);
  for (const props of [{ year: 2027 }, { brand: 'CATERPILLAR' }, { className: '__TOTAL_BRAND__' }, { className: 'VESTUARIO' }]) {
    assert.equal(h.render(props), false);
    t.mock.timers.tick(delay);
    assert.equal(h.render(), true);
  }
});

test('ordinary renders and switching views preserve the ready selection without another delay', t => {
  const h = harness(t);
  h.render(); t.mock.timers.tick(200); assert.equal(h.render(), false);
  t.mock.timers.tick(delay - 200); assert.equal(h.render(), true);
  assert.equal(h.render(), true);
  assert.equal(h.render({ active: false }), false);
  assert.equal(h.render({ active: true }), true);
});

test('leaving the view cancels pending filters and requires a new delay on return', t => {
  const h = harness(t);
  h.render(); t.mock.timers.tick(200); h.render({ active: false });
  t.mock.timers.tick(delay);
  assert.equal(h.render({ active: true }), false);
  t.mock.timers.tick(delay); assert.equal(h.render(), true);
});

test('unmounting cancels pending filters', t => {
  const h = harness(t);
  h.render(); h.unmount();
  t.mock.timers.tick(delay);
  assert.equal(h.slots[0], '');
});
