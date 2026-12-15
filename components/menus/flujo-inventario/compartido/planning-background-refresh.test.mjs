import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

let current;
globalThis.__backgroundHooks = {
  useState(initial) {
    const h = current, i = h.index++;
    if (!(i in h.slots)) h.slots[i] = typeof initial === 'function' ? initial() : initial;
    return [h.slots[i], update => { h.slots[i] = typeof update === 'function' ? update(h.slots[i]) : update; }];
  },
  useEffect(effect, deps) {
    const h = current, i = h.index++, previous = h.slots[i];
    if (!previous || deps.some((value, j) => !Object.is(value, previous.deps[j]))) {
      previous?.cleanup?.(); h.slots[i] = { deps };
      h.effects.push(() => { h.slots[i].cleanup = effect(); });
    }
  },
  useMemo(read, deps) {
    const h = current, i = h.index++, previous = h.slots[i];
    if (!previous || deps.some((value, j) => !Object.is(value, previous.deps[j]))) h.slots[i] = { deps, value: read() };
    return h.slots[i].value;
  },
  revision: () => current.revision,
  fetch: (url, force) => {
    const h = current;
    return new Promise((resolve, reject) => h.requests.push({ url, force, reject,
      finish: body => resolve({ ok: true, json: async () => body }) }));
  },
};
const dataUrl = source => 'data:text/javascript,' + encodeURIComponent(source);
registerHooks({ resolve(specifier, context, next) {
  if (/\/(use-toolbox-sales|use-accounting-margin|use-inventory-budget)\.ts$/.test(context.parentURL ?? '')) {
    if (specifier === 'react') return { url: dataUrl('export const {useState,useEffect,useMemo}=globalThis.__backgroundHooks;'), shortCircuit: true };
    if (specifier === './use-planning-cache') return { url: dataUrl('export const usePlanningRevision=globalThis.__backgroundHooks.revision;'), shortCircuit: true };
    if (specifier === './planning-data-cache') return { url: dataUrl('export const planningFetch=globalThis.__backgroundHooks.fetch;'), shortCircuit: true };
  }
  if (specifier.startsWith('@/')) specifier = new URL('../../../../' + specifier.slice(2), import.meta.url).href;
  if ((specifier.startsWith('.') || specifier.startsWith('file:')) && !/\.[a-z]+$/i.test(specifier)) {
    try { return next(specifier + '.ts', context); } catch {}
  }
  return next(specifier, context);
} });
const { useToolboxSales } = await import('./use-toolbox-sales.ts');
const { useAccountingMargin } = await import('./use-accounting-margin.ts');
const { useInventoryBudget } = await import('./use-inventory-budget.ts');
const settle = () => new Promise(resolve => setImmediate(resolve));
test('TODAS requests class baselines with the totals and rejects obsolete or invalid class breakdowns', async t => {
  const h = harness(t, 'sales'); h.render({ className: '__TOTAL_BRAND__' });
  assert.equal(new URL(h.requests[0].url, 'http://local').searchParams.get('detalle'), 'clase');
  const total = body('sales', 300, h.brand, h.className);
  total.classes = [{ className: 'CALZADO', scenarios: body('sales', 300).scenarios }];
  h.requests[0].finish(total); await settle();
  assert.equal(h.render().responses[0].classes[0].className, 'CALZADO');
  h.render({ revision: '1' });
  h.requests.at(-1).finish(body('sales', 999, h.brand, h.className)); await settle();
  assert.equal(h.render().response.classes[0].className, 'CALZADO');
  assert.match(h.value.error, /incompatibles/);
  h.value.retry(); h.render();
  h.requests.at(-1).finish({ ...total, classes: [{ className: 'CALZADO', scenarios: null }] }); await settle();
  assert.match(h.render().error, /incompatibles/);
});
const year = new Date().getFullYear();
function body(kind, value, brand = 'CATERPILLAR', className = 'CALZADO', selectedYear = year) {
  const base = { source: 'bigquery', brand, className, year: selectedYear, scenario: `${selectedYear}E` };
  const months = Array.from({ length: 12 }, (_, i) => ({ month: i + 1, value, records: 1,
    sales: value, totalSales: value, cost: -value / 2, realCost: -value / 2, realRecords: 1, nullRecords: 0, nullCostRecords: 0 }));
  if (kind === 'sales') return { ...base, scenarios: [`${selectedYear}E`, `${selectedYear}FR`, `${selectedYear}_E`].map(scenario => ({ scenario, executionDate: '2026-11-19', months, businessDetails: [] })) };
  if (kind === 'margin') return { ...base, months };
  return { ...base, year: 2027, scenario: '2027_E', rows: [{ month: 1, value }], availability: 'available' };
}
function harness(t, kind) {
  const h = { slots: [], effects: [], requests: [], index: 0, revision: '0', active: true, brand: 'CATERPILLAR', className: 'CALZADO', year };
  h.render = (props = {}) => {
    Object.assign(h, props); current = h; h.index = 0;
    h.value = kind === 'sales' ? useToolboxSales(h.active, h.brand, h.className, h.year, h.additionalYears ?? [])
      : kind === 'margin' ? useAccountingMargin(h.active, h.brand, h.className, h.year)
      : useInventoryBudget(h.active, h.brand, h.className);
    h.effects.splice(0).forEach(effect => effect()); return h.value;
  };
  t.after(() => h.slots.forEach(slot => slot?.cleanup?.()));
  return h;
}
const responseOf = (kind, state) => kind === 'budget' ? state.budget : state.response;

for (const kind of ['sales', 'margin', 'budget']) {
  test(`${kind}: version changes and failed retries preserve the last successful selection without loading placeholders`, async t => {
    const h = harness(t, kind); h.render(); h.requests[0].finish(body(kind, 200)); await settle(); h.render();
    const previous = responseOf(kind, h.value);
    h.render({ revision: '1' });
    assert.equal(h.value.loading, false); assert.equal(responseOf(kind, h.value), previous);
    if (kind === 'sales') assert.equal(h.value.values[`${year}-1`].value, 200);
    h.requests.at(-1).reject(Error('Error temporal')); await settle(); h.render();
    assert.equal(h.value.error, 'Error temporal'); assert.equal(responseOf(kind, h.value), previous);
    h.value.retry(); h.render(); assert.equal(responseOf(kind, h.value), previous); assert.equal(h.value.loading, false);
    h.requests.at(-1).finish(body(kind, 240)); await settle(); h.render();
    assert.notEqual(responseOf(kind, h.value), previous); assert.equal(h.value.error, null);
    if (kind === 'sales') assert.equal(h.value.values[`${year}-1`].value, 240);
    assert.equal(responseOf(kind, h.render({ brand: 'ROCKFORD' })), null, 'A different brand never inherits the previous brand values');
  });
}

test('sales preserve previously requested comparison years and scenario selection during a revision', async t => {
  const h = harness(t, 'sales'); h.render(); h.requests[0].finish(body('sales', 200)); await settle(); h.render();
  h.value.setScenario(`${year}FR`); h.render({ year: year + 1 });
  for (const request of h.requests.slice(1)) {
    const selectedYear = Number(new URL(request.url, 'http://local').searchParams.get('anio'));
    request.finish(body('sales', selectedYear === year ? 200 : 300, 'CATERPILLAR', 'CALZADO', selectedYear));
  }
  await settle(); h.render({ year, revision: '1' });
  assert.equal(h.value.scenario, `${year}FR`);
  assert.equal(h.value.values[`${year}-1`].value, 200);
  assert.equal(h.value.values[`${year + 1}-1`].value, 300);
  assert.equal(h.value.loading, false);
});

test('an invalid refreshed Toolbox response never replaces the last valid amounts', async t => {
  const h = harness(t, 'sales'); h.render(); h.requests[0].finish(body('sales', 200)); await settle(); h.render();
  h.render({ revision: '1' });
  const invalid = body('sales', 999); invalid.scenarios[0].months[0].realRecords = null;
  h.requests.at(-1).finish(invalid); await settle(); h.render();
  assert.equal(h.value.values[`${year}-1`].value, 200);
  assert.equal(h.value.loading, false); assert.match(h.value.error, /incompatibles/);
});

test('opening a later planned year fetches all requested preceding sources without requiring earlier navigation', async t => {
  const h = harness(t, 'sales'); h.render({ year: year + 3, additionalYears: [year, year + 1, year + 2] });
  assert.equal(h.requests.length, 4);
  for (const request of h.requests) {
    const selectedYear = Number(new URL(request.url, 'http://local').searchParams.get('anio'));
    request.finish(body('sales', selectedYear, h.brand, h.className, selectedYear));
  }
  await settle(); h.render();
  for (const selectedYear of [year, year + 1, year + 2, year + 3]) assert.equal(h.value.values[`${selectedYear}-1`].value, selectedYear);
  h.render({ revision: '1' });
  assert.equal(h.value.loading, false);
  for (const selectedYear of [year, year + 1, year + 2, year + 3]) assert.equal(h.value.values[`${selectedYear}-1`].value, selectedYear);
});

test('the selected year becomes available before slower preceding years without declaring the full load complete', async t => {
  const h = harness(t, 'sales');
  h.render({ year: year + 2, additionalYears: [year, year + 1] });
  const requestFor = selectedYear => h.requests.find(request => Number(new URL(request.url, 'http://local').searchParams.get('anio')) === selectedYear);
  requestFor(year + 2).finish(body('sales', 300, h.brand, h.className, year + 2));
  await settle();
  h.render();
  assert.equal(h.value.response.year, year + 2);
  assert.equal(h.value.values[`${year + 2}-1`].value, 300);
  assert.equal(h.value.loading, true);
  assert.equal(h.value.values[`${year}-1`].value, null);
  requestFor(year).finish(body('sales', 100, h.brand, h.className, year));
  requestFor(year + 1).finish(body('sales', 200, h.brand, h.className, year + 1));
  await settle(); h.render();
  assert.equal(h.value.loading, false);
  assert.equal(h.value.values[`${year}-1`].value, 100);
  assert.equal(h.value.values[`${year + 1}-1`].value, 200);
});

test('a failed prior year does not discard a later successful selected-year response', async t => {
  const h = harness(t, 'sales');
  h.render({ year: year + 1, additionalYears: [year] });
  const requestFor = selectedYear => h.requests.find(request => Number(new URL(request.url, 'http://local').searchParams.get('anio')) === selectedYear);
  requestFor(year).reject(Error('Histórico no disponible'));
  await settle(); h.render();
  assert.equal(h.value.error, 'Histórico no disponible');
  requestFor(year + 1).finish(body('sales', 300, h.brand, h.className, year + 1));
  await settle(); h.render();
  assert.equal(h.value.response.year, year + 1);
  assert.equal(h.value.values[`${year + 1}-1`].value, 300);
  assert.equal(h.value.error, 'Histórico no disponible');
});

test('sales responses keep their identity until source data or filters change', async t => {
  const h = harness(t, 'sales'); h.render();
  h.requests[0].finish(body('sales', 200)); await settle();
  const loaded = h.render().responses;
  assert.equal(h.render().responses, loaded);
  h.render({ revision: '1' });
  assert.equal(h.value.responses, loaded);
  h.requests.at(-1).finish(body('sales', 300)); await settle();
  const refreshed = h.render().responses;
  assert.notEqual(refreshed, loaded);
  assert.equal(refreshed[0].scenarios[0].months[0].sales, 300);
});
