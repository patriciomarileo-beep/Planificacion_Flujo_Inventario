import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';

// Exercise real requests, effects and state without a browser or network.
let current;
globalThis.__annualPlanHooks = {
  useState(initial) {
    const harness = current, index = harness.index++;
    if (!(index in harness.slots)) harness.slots[index] = typeof initial === 'function' ? initial() : initial;
    return [harness.slots[index], update => { harness.slots[index] = typeof update === 'function' ? update(harness.slots[index]) : update; }];
  },
  useRef(initial) {
    const index = current.index++;
    return current.slots[index] ??= { current: initial };
  },
  useMemo(read) { current.index++; return read(); },
  useEffect(effect, deps) {
    const harness = current, index = harness.index++;
    const previous = harness.slots[index];
    if (!previous || deps.some((value, i) => !Object.is(value, previous.deps[i]))) {
      previous?.cleanup?.();
      harness.slots[index] = { deps };
      harness.effects.push(() => { harness.slots[index].cleanup = effect(); });
    }
  },
};
const reactStub = 'data:text/javascript,' + encodeURIComponent('export const { useState, useRef, useMemo, useEffect } = globalThis.__annualPlanHooks;');
registerHooks({ resolve(specifier, context, next) {
  if (specifier === 'react' && context.parentURL?.endsWith('/use-annual-inventory-plan.ts')) return { url: reactStub, shortCircuit: true };
  try { return next(specifier, context); } catch (error) { const url = new URL(specifier + '.ts', context.parentURL); if (specifier.startsWith('.') && existsSync(url)) return { url: url.href, shortCircuit: true }; throw error; }
} });
const { useAnnualInventoryPlan } = await import('./use-annual-inventory-plan.ts');
const settle = () => new Promise(resolve => setImmediate(resolve));
const plan = (year, id) => ({ year, id, brand: 'CATERPILLAR', className: 'CALZADO', months: [{ year, month: 10, sales: 200, margin: 40, receipts: 60, cost: 120 }] });
function harness(t) {
  const originalFetch = globalThis.fetch;
  const h = { slots: [], effects: [], index: 0, requests: [], props: { active: true, year: 2026, signature: 'initial' } };
  globalThis.fetch = (url, options) => new Promise((resolve, reject) => h.requests.push({ url, options, reject,
    finish: (body, status = 200) => resolve(Response.json(body, { status })) }));
  h.render = (props = {}) => {
    Object.assign(h.props, props); current = h; h.index = 0;
    h.value = useAnnualInventoryPlan(h.props.active, 'CATERPILLAR', 'CALZADO', h.props.year, h.props.signature);
    for (const effect of h.effects.splice(0)) effect();
    return h.value;
  };
  t.after(() => { for (const slot of h.slots) slot?.cleanup?.(); globalThis.fetch = originalFetch; });
  return h;
}

test('retired V2 reader never loads a plan, including after context changes', async t => {
  const h = harness(t);
  for (const year of [2026,2027,2024,2026]) {
    const v=h.render({year}); await settle();
    assert.equal(v.plan,null);assert.equal(v.loading,false);assert.equal(v.readError,null);
    assert.deepEqual(v.savedMonths,[]);assert.deepEqual(v.loadedPlans,[]);
  }
  assert.equal(h.requests.length,0);
});
test('previous plan state cannot survive in the automatic reader', async t=>{
  const h=harness(t);h.slots=[{2026:{plan:plan(2026,'stale'),signature:'old'}}];
  assert.equal(h.render().plan,null);assert.deepEqual(h.value.savedMonths,[]);assert.equal(h.requests.length,0);
});
test('retry and local edits cannot initiate annual reads or block the sheet',async t=>{
  const h=harness(t);h.render().retry();h.render({signature:'edited'});await settle();
  assert.equal(h.requests.length,0);assert.equal(h.value.dirty,false);assert.equal(h.value.readError,null);
});
test('retired V2 compatibility hook exposes no persistence capability',()=>{
  assert.equal(typeof useAnnualInventoryPlan,'function');
  assert.equal('save' in useAnnualInventoryPlan(true,'BRAND','CLASS',2026,'initial'),false);
});
