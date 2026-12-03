import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

let current;
globalThis.__versionSelectionHooks = {
  useState(initial) {
    const h = current, index = h.index++;
    if (!(index in h.slots)) h.slots[index] = initial;
    return [h.slots[index], update => { h.slots[index] = typeof update === 'function' ? update(h.slots[index]) : update; }];
  },
  useRef(initial) { const index = current.index++; return current.slots[index] ??= { current: initial }; },
  useEffect(effect, deps) {
    const h = current, index = h.index++, previous = h.slots[index];
    if (!previous || deps.some((value, i) => !Object.is(value, previous.deps[i]))) {
      previous?.cleanup?.(); h.slots[index] = { deps };
      h.effects.push(() => { h.slots[index].cleanup = effect(); });
    }
  },
};
const stub = 'data:text/javascript,' + encodeURIComponent('export const {useState,useEffect,useRef}=globalThis.__versionSelectionHooks;');
registerHooks({ resolve(specifier, context, next) {
  if (specifier === 'react' && context.parentURL?.endsWith('/use-monthly-plan-version-selection.ts')) return { url: stub, shortCircuit: true };
  if (specifier.startsWith('@/')) return next(new URL('../../../../' + specifier.slice(2) + '.ts', import.meta.url).href, context);
  if (specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier) && !context.parentURL?.includes('/node_modules/')) {
    try { return next(specifier + '.ts', context); } catch {}
  }
  return next(specifier, context);
} });
const { useMonthlyPlanVersionSelection } = await import('./use-monthly-plan-version-selection.ts');
const { monthlyPlanVersionGrid } = await import('./monthly-plan-version-grid.ts');
const settle = () => new Promise(resolve => setImmediate(resolve));
const version = (id = 'f8319b85-283e-4329-8da1-f60cb9d3d30c', scope = {}) => ({
  id, year: 2027, brand: 'KEDS', className: 'CALZADO', createdAt: '2026-12-01T12:00:00Z', createdBy: 'planner@forus.cl', description: 'Base anual', ...scope,
  months: Array.from({ length: 12 }, (_, i) => ({ year: scope.year ?? 2027, month: i + 1, phase: 'projection',
    sales: 800, margin: 40, cost: 480, receipts: 0, opening: 200, adjustments: -30, closing: -20,
    previousYearSales: 400, variation: 100, inventoryDays: (i + 1) * 10, coverageDays: 700 + i, gmroi: 2 + i,
    accountingMarginAmount: 80, accountingMarginPct: 10, salesOrigin: 'Manual', receiptsOrigin: 'Toolbox', missing: [],
  })),
});
function harness(t) {
  const previousFetch = globalThis.fetch;
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { location: { origin: 'http://localhost' } } });
  const h = { index: 0, slots: [], effects: [], requests: [], props: { scope: { brand: 'KEDS', className: 'CALZADO' }, year: 2027 } };
  globalThis.fetch = (url, options) => new Promise(resolve => h.requests.push({ url: String(url), options, finish: (body, status = 200) => resolve(Response.json(body, { status })) }));
  h.render = (props = {}) => {
    Object.assign(h.props, props); current = h; h.index = 0;
    h.value = useMonthlyPlanVersionSelection(h.props.scope, h.props.year);
    for (const effect of h.effects.splice(0)) effect();
    return h.value;
  };
  t.after(() => {
    for (const slot of h.slots) slot?.cleanup?.();
    globalThis.fetch = previousFetch;
    if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow); else delete globalThis.window;
  });
  return h;
}

test('the section loads versions for exactly the active filters and reads the selected snapshot on demand', async t => {
  const h = harness(t), saved = version();
  assert.equal(h.render().loadingHistory, true);
  const params = new URL(h.requests[0].url, 'http://localhost').searchParams;
  assert.deepEqual(Object.fromEntries(params), { marca: 'KEDS', clase: 'CALZADO', anio: '2027' });
  h.requests[0].finish({ source: 'bigquery', versions: [saved] }); await settle();
  h.render().select(saved.id);
  assert.equal(h.render().loadingVersion, true); assert.equal(h.value.version, null);
  assert.match(h.requests[1].url, new RegExp(saved.id));
  h.requests[1].finish({ source: 'bigquery', version: saved }); await settle();
  assert.equal(h.render().version.months[11].coverageDays, 711);
  h.value.select('');
  assert.equal(h.render().version, null); assert.equal(h.value.selectedId, '');
  assert.equal(h.requests.length, 2, 'Returning to the current sheet does not write or refetch a plan');
});

test('changing brand, class or year clears the selected version and ignores late responses from prior filters', async t => {
  const h = harness(t), saved = version(); h.render();
  h.requests[0].finish({ source: 'bigquery', versions: [saved] }); await settle();
  h.render().select(saved.id); h.render();
  h.render({ scope: { brand: 'KEDS', className: 'VESTUARIO' } });
  assert.equal(h.value.version, null); assert.equal(h.value.selectedId, ''); assert.deepEqual(h.value.versions, []);
  assert.equal(h.requests[1].options.signal.aborted, true);
  h.requests[1].finish({ source: 'bigquery', version: saved });
  h.requests[2].finish({ source: 'bigquery', versions: [] }); await settle();
  assert.equal(h.render().version, null);
  h.render({ scope: { brand: 'CATERPILLAR', className: 'CALZADO' }, year: 2028 });
  const params = new URL(h.requests[3].url, 'http://localhost').searchParams;
  assert.equal(params.get('marca'), 'CATERPILLAR'); assert.equal(params.get('clase'), 'CALZADO'); assert.equal(params.get('anio'), '2028');
  h.requests[3].finish({ source: 'bigquery', versions: [] }); await settle();
  assert.equal(h.render().version, null);
});

test('failed or mismatched snapshot reads retain the selected ID and expose a retry without showing current values', async t => {
  const h = harness(t), saved = version(); h.render();
  h.requests[0].finish({ source: 'bigquery', versions: [saved] }); await settle();
  h.render().select(saved.id); h.render();
  h.requests[1].finish({ error: 'Versión no disponible' }, 404); await settle();
  assert.equal(h.render().selectedId, saved.id); assert.equal(h.value.version, null); assert.equal(h.value.versionError, 'Versión no disponible');
  h.value.retryVersion(); h.render();
  h.requests[2].finish({ source: 'bigquery', version: version('4803ee4b-c361-4f66-81e7-05059f3e9d70') }); await settle();
  assert.equal(h.render().version, null); assert.match(h.value.versionError, /no corresponde/);
});

test('a newly saved version appears immediately and a prior pending history response cannot erase it', async t => {
  const h = harness(t), saved = version(); h.render();
  h.value.saved(saved);
  assert.equal(h.render().versions[0].id, saved.id);
  h.requests[0].finish({ source: 'bigquery', versions: [] }); await settle();
  assert.equal(h.render().versions[0].id, saved.id);
  assert.equal(h.value.loadingHistory, false);
});

test('stored financial days, coverage, GMROI, monetary precision and business detail feed a readonly sheet', () => {
  const saved = version();
  saved.months[0].businessDetails = [{ name: 'ONLINE', sales: 800, cost: 480, margin: 40 }];
  saved.months[1].sales = 800.123456789;
  const rows = monthlyPlanVersionGrid(saved), read = id => rows.find(row => row.id === id);
  assert.ok(rows.every(row => row.cells.every(cell => cell.kind === 'value')));
  assert.equal(read('sales').cells[1].value, 800.123456789);
  assert.equal(read('financial-days').periodCells[1].value, 35);
  assert.equal(read('financial-days').periodCells[2].value, 95);
  assert.equal(read('financial-days').periodCells.year.value, 65);
  assert.equal(read('coverage-days').cells[0].value, 700);
  assert.equal(read('coverage-days').periodCells.year.value, 711);
  assert.equal(read('gmroi').cells[0].value, 2);
  assert.equal(read('gmroi').periodCells.year.value, 13);
  assert.equal(read('accounting-margin').cells[1].value, 10, 'Stored monthly ratio is preserved exactly');
  assert.equal(read('sales').breakdown[0].cells[0].value, 800);
  assert.equal(read('closing').cells[0].value, -20);
  assert.ok(!rows.some(row => row.references || row.disclosure));
});
