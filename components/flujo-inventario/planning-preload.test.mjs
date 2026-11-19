import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
registerHooks({ resolve(specifier, context, next) {
  if (specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier)) {
    try { return next(specifier + '.ts', context); } catch { /* normal resolution */ }
  }
  return next(specifier, context);
} });
const { planningPreloadUrls, preloadPlanningData, preloadInventoryEntry } = await import('./planning-preload.ts');

test('initial planning requests wait for the authorized catalog before choosing the default brand', async () => {
  let release;
  const catalog = new Promise(resolve => { release = resolve; });
  const calls = [];
  const pending = preloadInventoryEntry(async url => { calls.push(url); return url.endsWith('/options') ? catalog : {}; }, 2026);
  assert.deepEqual(calls, ['/api/inventory-history/options']);
  release({ source: 'bigquery', combinations: [2024, 2025, 2026].map(year => ({ brand: 'KEDS', className: 'CALZADO', year })) });
  await pending;
  assert.equal(calls.length, 8);
  assert.ok(calls.some(url => url.includes('flujo-inventario-sales') && url.includes('anio=2026')));
  assert.ok(calls.some(url => url.includes('inventory-history?') && url.includes('anio=2026')));
});

test('an analyst without KEDS only preloads brands and classes in the authorized catalog', async () => {
  const calls = [];
  await preloadInventoryEntry(async url => {
    calls.push(url);
    return url.endsWith('/options') ? { source: 'bigquery', combinations: [{ brand: 'CATERPILLAR', className: 'VESTUARIO', year: 2025 }] } : {};
  }, 2026);
  assert.ok(calls.length > 1);
  assert.ok(calls.slice(1).every(url => {
    const params = new URL(url, 'http://local').searchParams;
    return params.get('marca') === 'CATERPILLAR' && params.get('clase') === 'VESTUARIO';
  }));
});

test('empty or failed catalogs never start speculative brand queries', async () => {
  for (const fail of [false, true]) {
    const calls = [];
    const result = await preloadInventoryEntry(async url => {
      calls.push(url);
      if (fail) throw new Error('No autorizado');
      return { source: 'bigquery', combinations: [] };
    });
    assert.deepEqual(calls, ['/api/inventory-history/options']);
    assert.equal(result[0].status, fail ? 'rejected' : 'fulfilled');
  }
});

test('preload uses the selected filters, requests each year once and isolates prefetch errors', async () => {
  const urls = planningPreloadUrls('CATERPILLAR', 'CALZADO', 2027, [2024, 2025, 2026, 2026]);
  assert.equal(urls.length, 7);
  assert.equal(new Set(urls).size, urls.length);
  assert.ok(urls.every(url => new URL(url, 'http://local').searchParams.get('marca') === 'CATERPILLAR'));
  assert.deepEqual(planningPreloadUrls('', 'CALZADO', 2026, [2024]), []);
  const results = await preloadPlanningData('CATERPILLAR', 'CALZADO', 2026, [2024, 2025, 2026], async () => { throw new Error('Temporary network failure'); });
  assert.ok(results.every(result => result.status === 'rejected'));
});
