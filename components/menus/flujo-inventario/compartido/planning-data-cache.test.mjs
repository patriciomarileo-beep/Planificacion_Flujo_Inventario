import test from 'node:test';
import assert from 'node:assert/strict';
import { createPlanningDataCache, planningSources, PlanningRequestError } from './planning-data-cache.ts';

const sales = '/api/flujo-inventario-sales?marca=CATERPILLAR&clase=CALZADO&anio=2026';
const history = '/api/inventory-history?marca=CATERPILLAR&clase=CALZADO&anio=2026';
function fixture() {
  const state = { versions: { history: 'h1', toolbox: 't1' }, calls: [], amount: 10, fail: false, metadataFail: false, authorized: true, verified: true };
  const fetcher = async url => {
    state.calls.push(url);
    if (!state.authorized) return Response.json({ error: 'Sesión vencida' }, { status: 401 });
    if (url.includes('/api/flujo-inventario-version')) return state.metadataFail
      ? Response.json({ error: 'No se pudo comprobar BigQuery' }, { status: 503 }) : Response.json({ versions: state.versions });
    if (state.fail) return Response.json({ error: 'Read failed' }, { status: 502 });
    const cacheVersion = state.verified ? JSON.stringify(Object.fromEntries(planningSources(url).map(source => [source, state.versions[source]]))) : null;
    return Response.json({ source: 'bigquery', cacheVersion, amount: state.amount });
  };
  return { state, cache: createPlanningDataCache(fetcher) };
}
const reads = state => state.calls.filter(url => !url.includes('/api/flujo-inventario-version'));

test('purchase revisions invalidate receipts without discarding unrelated sales or history',async()=>{
 const {cache,state}=fixture();state.versions.purchases='p1';const receipts='/api/inventory-receipts?marca=CATERPILLAR&clase=CALZADO';
 const collections='/api/inventory-collection-purchases?marca=CATERPILLAR&clase=CALZADO&anio=2027';
 assert.deepEqual(planningSources(collections),['purchases']);
 assert.deepEqual(planningSources(receipts),['history','purchases','receiptReport','annual']);await cache.poll();
 await cache.read(receipts);await cache.read(collections);await cache.read(sales);await cache.read(history);state.amount=20;state.versions.purchases='p2';await cache.poll();
 assert.equal((await cache.read(collections)).amount,20);
 assert.equal((await cache.read(receipts)).amount,20);assert.equal((await cache.read(sales)).amount,10);assert.equal((await cache.read(history)).amount,10);
});

test('report and saved-plan revisions refresh receipt fallbacks without invalidating sales', async () => {
 const {cache,state}=fixture();
 state.versions.purchases='p1'; state.versions.receiptReport='r1'; state.versions.annual='a1';
 const receipts='/api/inventory-receipts?marca=BURTON&clase=ACCESORIOS';
 await cache.poll(); await cache.read(receipts); await cache.read(sales);
 state.amount=20; state.versions.receiptReport='r2'; await cache.poll();
 assert.equal((await cache.read(receipts)).amount,20); assert.equal((await cache.read(sales)).amount,10);
 state.amount=30; state.versions.annual='a2'; await cache.poll();
 assert.equal((await cache.read(receipts)).amount,30); assert.equal((await cache.read(sales)).amount,10);
});

test('reselecting cached filters and reordered query parameters reuses data without an HTTP request', async () => {
  const { cache, state } = fixture();
  const a = await cache.read(sales); a.amount = -1;
  assert.equal((await cache.read('/api/flujo-inventario-sales?anio=2026&clase=CALZADO&marca=CATERPILLAR')).amount, 10);
  assert.equal(reads(state).length, 1);
  await cache.read(sales.replace('2026', '2027'));
  await cache.read(sales.replace('CATERPILLAR', 'KEDS'));
  await cache.read(sales); assert.equal(reads(state).length, 3);
});

test('duplicate mounted consumers share in-flight reads and an explicit refresh replaces the cached value', async () => {
  const { cache, state } = fixture();
  const values = await Promise.all(Array.from({ length: 8 }, () => cache.read(sales)));
  assert.equal(reads(state).length, 1); assert.equal(values.length, 8);
  state.amount = 25;
  assert.equal((await cache.read(sales + '&actualizar=1')).amount, 25);
  assert.ok(reads(state).at(-1).includes('actualizar=1'));
  assert.equal((await cache.read(sales)).amount, 25);
  assert.equal(reads(state).length, 2);
});

test('unchanged metadata polls never reload data, while a Toolbox change invalidates only dependent resources', async () => {
  const { cache, state } = fixture();
  await cache.poll();
  await cache.read(sales); await cache.read(history);
  await cache.poll(); await cache.poll();
  await cache.read(sales); await cache.read(history);
  assert.equal(reads(state).length, 2);
  state.versions = { ...state.versions, toolbox: 't2' }; state.amount = 20;
  await cache.poll();
  assert.equal(cache.revision('toolbox'), '1'); assert.equal(cache.revision('history'), '0');
  assert.equal((await cache.read(sales)).amount, 20);
  assert.equal((await cache.read(history)).amount, 10);
  assert.equal(reads(state).length, 3);
});

test('history changes invalidate the catalog, individual history and Total marca, while budget remains cached', async () => {
  const { cache, state } = fixture();
  const catalog = '/api/inventory-history/options', brand = '/api/inventory-brand-plan?marca=CATERPILLAR&anio=2027';
  const budget = '/api/inventory-budget?marca=CATERPILLAR&clase=CALZADO&anio=2027';
  await cache.poll();
  for (const url of [catalog, brand, budget, history]) await cache.read(url);
  state.versions = { ...state.versions, history: 'h2' }; await cache.poll();
  for (const url of [catalog, brand, budget, history]) await cache.read(url);
  assert.equal(reads(state).length, 7);
});

test('Toolbox updates invalidate the brand catalog without invalidating historical classes and movements', async () => {
  const { cache, state } = fixture(), catalog = '/api/inventory-history/options';
  assert.deepEqual(planningSources(catalog), ['history', 'toolbox']);
  await cache.poll(); await cache.read(catalog); await cache.read(history);
  state.versions.toolbox = 't2'; state.amount = 20; await cache.poll();
  assert.equal((await cache.read(catalog)).amount, 20);
  assert.equal((await cache.read(history)).amount, 10);
  assert.equal(reads(state).length, 3);
});

test('a late response from before invalidation cannot restore stale data', async () => {
  let versions = { history: 'h1', toolbox: 't1' }, release, calls = 0;
  const gate = new Promise(resolve => { release = resolve; });
  const cache = createPlanningDataCache(async url => {
    if (url.includes('/api/flujo-inventario-version')) return Response.json({ versions });
    const body = { source: 'bigquery', cacheVersion: JSON.stringify({ toolbox: versions.toolbox }), value: versions.toolbox };
    if (++calls === 1) await gate;
    return Response.json(body);
  });
  await cache.poll();
  const pending = cache.read(sales);
  versions = { ...versions, toolbox: 't2' }; await cache.poll(); release();
  assert.equal((await pending).value, 't2'); assert.equal(calls, 2);
  assert.equal((await cache.read(sales)).value, 't2'); assert.equal(calls, 2);
});

test('an older server response cannot downgrade the authoritative revision', async () => {
  let calls = 0;
  const cache = createPlanningDataCache(async url => {
    if (url.includes('/api/flujo-inventario-version')) return Response.json({ versions: { history: 'h1', toolbox: 't2' } });
    const version = ++calls === 1 ? 't1' : 't2';
    return Response.json({ source: 'bigquery', cacheVersion: JSON.stringify({ toolbox: version }), version });
  });
  await cache.poll();
  assert.equal((await cache.read(sales)).version, 't2'); assert.equal(calls, 2);
  assert.equal(cache.revision('toolbox'), '0');
});

test('a newly detected server revision first checks metadata and then refreshes dependent consumers', async () => {
  const { cache, state } = fixture();
  await cache.poll(); await cache.read(sales);
  state.versions = { ...state.versions, toolbox: 't2' };
  await cache.read(sales.replace('2026', '2027'));
  assert.equal(cache.revision('toolbox'), '1');
  assert.equal((await cache.read(sales)).cacheVersion, JSON.stringify({ toolbox: 't2' }));
});

test('failed and unverified reads are retryable and never become permanently cached successes', async () => {
  const { cache, state } = fixture();
  state.fail = true; await assert.rejects(cache.read(sales), /Read failed/);
  state.fail = false; await cache.read(sales); assert.equal(reads(state).length, 2);
  state.verified = false;
  const other = sales.replace('2026', '2027');
  await cache.read(other); await cache.read(other); assert.equal(reads(state).length, 4);
});

test('a successful metadata poll refreshes mounted consumers of previously unverified data', async () => {
  const { cache, state } = fixture();
  await cache.poll();
  state.verified = false;
  assert.equal((await cache.read(sales)).cacheVersion, null);
  state.verified = true;
  await cache.poll();
  assert.equal(cache.revision('toolbox'), '1');
  assert.equal(cache.revision('history'), '0');
  assert.equal((await cache.read(sales)).cacheVersion, JSON.stringify({ toolbox: 't1' }));
  await cache.poll();
  assert.equal(cache.revision('toolbox'), '1');
});

test('metadata failures are visible, recovery revalidates values, and an expired session clears private data', async () => {
  const { cache, state } = fixture();
  await cache.poll(); await cache.read(sales);
  state.metadataFail = true; await cache.poll(); assert.match(cache.versionError(), /BigQuery/);
  state.metadataFail = false; await cache.poll(); assert.equal(cache.versionError(), null);
  await cache.read(sales); assert.equal(reads(state).length, 2);
  state.authorized = false; await cache.poll(); assert.match(cache.versionError(), /Sesión/);
  await assert.rejects(cache.read(sales), /Sesión/);
  state.authorized = true; await cache.poll();
  assert.equal((await cache.read(sales)).amount, 10);
});

test('a revoked corporate role clears cached data on HTTP 403 as well as HTTP 401', async () => {
  let allowed = true;
  const cache = createPlanningDataCache(async url => {
    if (!allowed) return Response.json({ error: 'Acceso revocado' }, { status: 403 });
    return url.includes('/api/flujo-inventario-version') ? Response.json({ versions: { history: 'h1', toolbox: 't1' } })
      : Response.json({ source: 'bigquery', cacheVersion: '{"toolbox":"t1"}', amount: 10 });
  });
  await cache.poll(); await cache.read(sales);
  allowed = false; await cache.poll();
  await assert.rejects(cache.read(sales), /Acceso revocado/);
});

test('a stalled catalog request times out, releases shared pending state and can be retried', async () => {
  let calls = 0, signal, release;
  const cache = createPlanningDataCache(async (url, options) => {
    calls++; signal = options.signal;
    if (calls === 1) return new Promise(resolve => { release = resolve; });
    return Response.json({ source: 'bigquery', combinations: [{ brand: 'CATERPILLAR' }], cacheVersion: '{"history":"h1"}' });
  }, 15);
  const catalog = '/api/inventory-history/options';
  await Promise.all([cache.read(catalog), cache.read(catalog)].map(read => assert.rejects(read,
    error => error instanceof PlanningRequestError && error.status === 408)));
  assert.equal(calls, 1); assert.equal(signal.aborted, true);
  assert.equal((await cache.read(catalog)).combinations[0].brand, 'CATERPILLAR');
  release(Response.json({ source: 'bigquery', combinations: [{ brand: 'KEDS' }], cacheVersion: '{"history":"h1"}' }));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal((await cache.read(catalog)).combinations[0].brand, 'CATERPILLAR');
  assert.equal(calls, 2);
});

test('HTTP status survives cache errors so catalog retry never bypasses denied access', async () => {
  for (const status of [403, 503]) {
    const cache = createPlanningDataCache(async () => Response.json({ error: 'No disponible' }, { status }));
    await assert.rejects(cache.read('/api/inventory-history/options'), error => error instanceof PlanningRequestError && error.status === status);
  }
});
