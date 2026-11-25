import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
registerHooks({ resolve(specifier, context, next) {
  if (specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier)) {
    try { return next(specifier + '.ts', context); } catch { /* normal resolution */ }
  }
  return next(specifier, context);
} });
const { preloadInventoryEntry } = await import('./planning-preload.ts');
const { createPlanningDataCache } = await import('./planning-data-cache.ts');

test('initial planning requests warm only filter options, without querying a default brand', async () => {
  let release;
  const catalog = new Promise(resolve => { release = resolve; });
  const calls = [];
  const pending = preloadInventoryEntry(async url => { calls.push(url); return url.endsWith('/options') ? catalog : {}; });
  assert.deepEqual(calls, ['/api/inventory-history/options']);
  release({ source: 'bigquery', combinations: [2024, 2025, 2026].map(year => ({ brand: 'KEDS', className: 'CALZADO', year })) });
  await pending;
  assert.deepEqual(calls, ['/api/inventory-history/options']);
});

test('an analyst without KEDS also warms only the authorized filter options', async () => {
  const calls = [];
  await preloadInventoryEntry(async url => {
    calls.push(url);
    return url.endsWith('/options') ? { source: 'bigquery', combinations: [{ brand: 'CATERPILLAR', className: 'VESTUARIO', year: 2025 }] } : {};
  });
  assert.deepEqual(calls, ['/api/inventory-history/options']);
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

test('repeated menu hovers and foreground catalog reads share a single verified request', async () => {
  const calls = [];
  const cache = createPlanningDataCache(async url => {
    calls.push(url);
    return Response.json({ source: 'bigquery', combinations: [], cacheVersion: JSON.stringify({ history: 'h1' }) });
  });
  await Promise.all([preloadInventoryEntry(cache.read), preloadInventoryEntry(cache.read), cache.read('/api/inventory-history/options')]);
  await preloadInventoryEntry(cache.read);
  assert.deepEqual(calls, ['/api/inventory-history/options']);
});
