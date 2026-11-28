import test from 'node:test';
import assert from 'node:assert/strict';
import { createReadOnlyFetcher, V2_READ_ENDPOINTS } from './read-only-request.ts';

test('migration isolates every shared endpoint and preserves query, Request headers and cancellation', async () => {
  const calls = [];
  const read = createReadOnlyFetcher(async (...args) => { calls.push(args); return Response.json({}); });
  const controller = new AbortController();
  for (const [logical, wire] of Object.entries(V2_READ_ENDPOINTS)) {
    await read(logical + '?marca=CATERPILLAR&politica=real-forecast-2026', { signal: controller.signal });
    assert.equal(calls.at(-1)[0], wire + '?marca=CATERPILLAR&politica=real-forecast-2026');
    assert.equal(calls.at(-1)[1].signal, controller.signal);
  }
  await read(new Request('http://localhost/api/inventory-history?anio=2026', { headers: { 'x-test': 'retained' } }));
  assert.equal(calls.at(-1)[0].url, 'http://localhost/api/flujo-inventario-gtc/financial-history?anio=2026');
  assert.equal(calls.at(-1)[0].headers.get('x-test'), 'retained');
});

test('V2 reads existing authenticated endpoints with GET and preserves request options', async () => {
  const calls = [];
  const read = createReadOnlyFetcher(async (...args) => { calls.push(args); return Response.json({ source: 'bigquery' }); });
  for (const endpoint of ['inventory-history/options', 'inventory-history', 'inventory-budget', 'inventory-brand-plan',
    'flujo-inventario-sales', 'flujo-inventario-version', 'flujo-inventario-gtc/options', 'flujo-inventario-gtc/history']) {
    assert.equal((await read('/api/' + endpoint + '?marca=CATERPILLAR', { cache: 'no-store' })).ok, true);
  }
  assert.equal(calls.length, 8);
  assert.ok(calls.every(([, init]) => init.method === 'GET' && init.cache === 'no-store'));
});

test('V2 rejects every write method and request body before any network call', async () => {
  let calls = 0;
  const read = createReadOnlyFetcher(async () => { calls++; return Response.json({}); });
  for (const method of ['POST', 'post', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']) {
    await assert.rejects(read('/api/inventory-annual-plan', { method }), /solo admite GET/);
  }
  await assert.rejects(read('/api/inventory-annual-plan', { body: '{}' }), /solo admite GET/);
  await assert.rejects(read(new Request('http://localhost/api/inventory-annual-plan', { method: 'POST', body: '{}' })), /solo admite GET/);
  await assert.rejects(read('/api/flujo-inventario-gtc/options?marca=TEST', { method: 'POST' }), /solo admite GET/);
  await assert.rejects(read('/api/flujo-inventario-gtc/history?marca=TEST', { method: 'POST' }), /solo admite GET/);
  assert.equal(calls, 0);
});

test('V2 disallows unrelated endpoints and external origins', async () => {
  let calls = 0;
  const read = createReadOnlyFetcher(async () => { calls++; return Response.json({}); });
  for (const url of ['/api/auth/logout', '/api/proyecciones', 'https://example.com/api/inventory-annual-plan']) {
    await assert.rejects(read(url), /endpoints de inventario autorizados/);
  }
  assert.equal(calls, 0);
});
