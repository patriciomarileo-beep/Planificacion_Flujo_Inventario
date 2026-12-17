import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { fetchMonthlyPlanVersions } from './monthly-plan-version-request.ts';

const filters = { brand: 'KEDS', className: 'CALZADO', year: 2027 };
const signal = () => AbortSignal.timeout(5000);
async function serve(t, handler) {
  const server = createServer(handler);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  return `http://127.0.0.1:${server.address().port}`;
}
function browser(t, origin) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { location: { origin } } });
  t.after(() => { if (previous) Object.defineProperty(globalThis, 'window', previous); else delete globalThis.window; });
}

test('version filters remain encoded query values on the current origin and fixed API path', async t => {
  const requests = [];
  const origin = await serve(t, (request, response) => {
    requests.push({ url: request.url, method: request.method });
    response.setHeader('Content-Type', 'application/json');
    response.end(JSON.stringify({ source: 'bigquery', versions: [] }));
  });
  browser(t, origin);
  for (const input of ['KEDS', 'https://attacker.invalid/private', '//attacker.invalid/', '../admin?version=other#x', 'A&B=1\r\nHost: attacker.invalid']) {
    const selected = { ...filters, brand: input, className: input };
    const response = await fetchMonthlyPlanVersions(selected, signal(), input);
    assert.deepEqual(await response.json(), { source: 'bigquery', versions: [] });
    const request = requests.at(-1), url = new URL(request.url, origin);
    assert.equal(request.method, 'GET');
    assert.equal(url.origin, origin);
    assert.equal(url.pathname, '/api/inventory-annual-plan-versions');
    assert.equal(url.hash, '');
    assert.deepEqual(Object.fromEntries(url.searchParams), { marca: input, clase: input, anio: '2027', version: input });
  }
  await (await fetchMonthlyPlanVersions(filters, signal())).json();
  assert.equal(new URL(requests.at(-1).url, origin).searchParams.has('version'), false);
});

test('version reads reject redirects without contacting either a same-origin or external destination', async t => {
  let externalHits = 0, internalHits = 0;
  const external = await serve(t, (_request, response) => { externalHits++; response.end('external'); });
  let redirectTo = external + '/private';
  const origin = await serve(t, (request, response) => {
    if (request.url.startsWith('/api/inventory-annual-plan-versions?')) {
      response.writeHead(302, { Location: redirectTo }); response.end();
    } else { internalHits++; response.end('internal'); }
  });
  browser(t, origin);
  await assert.rejects(fetchMonthlyPlanVersions(filters, signal()), TypeError);
  redirectTo = '/internal';
  await assert.rejects(fetchMonthlyPlanVersions(filters, signal()), TypeError);
  assert.equal(externalHits, 0);
  assert.equal(internalHits, 0);
});

test('version transport requires a browser and enforces origin, credentials and cancellation options', async t => {
  const previousFetch = globalThis.fetch;
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const calls = [];
  globalThis.fetch = async (url, options) => { calls.push({ url, options }); return Response.json({}); };
  t.after(() => {
    globalThis.fetch = previousFetch;
    if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow); else delete globalThis.window;
  });
  delete globalThis.window;
  await assert.rejects(fetchMonthlyPlanVersions(filters, signal()), /navegador/);
  assert.equal(calls.length, 0);
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { location: { origin: 'https://app.example' } } });
  const controller = new AbortController();
  await fetchMonthlyPlanVersions(filters, controller.signal);
  assert.equal(calls[0].url.origin, 'https://app.example');
  assert.equal(calls[0].options.mode, 'same-origin');
  assert.equal(calls[0].options.credentials, 'same-origin');
  assert.equal(calls[0].options.redirect, 'error');
  assert.equal(calls[0].options.cache, 'no-store');
  assert.equal(calls[0].options.signal, controller.signal);
  controller.abort();
  assert.equal(calls[0].options.signal.aborted, true);
});
