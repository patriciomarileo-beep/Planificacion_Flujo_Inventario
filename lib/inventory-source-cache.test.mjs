import test from 'node:test';
import assert from 'node:assert/strict';
import { createInventoryVersionReader, createInventoryResponseCache, createVersionedReader } from './inventory-source-cache.ts';

test('external purchase tables get a new revision every five minutes even when their metadata is unchanged',async()=>{
 const state={now:0};const read=createInventoryVersionReader({dataset(){return{table(){return{async getMetadata(){return[{lastModifiedTime:'100',externalDataConfiguration:{sourceFormat:'GOOGLE_SHEETS'}}];}};}};}},()=>state.now);
 const first=await read(['purchases'],true);state.now=299999;assert.deepEqual(await read(['purchases'],true),first);
 state.now=300000;assert.notDeepEqual(await read(['purchases'],true),first);
});

test('metadata versions are coalesced, include changes within the same execution date and never run SQL', async () => {
  const state = { calls: 0, now: 0, metadata: { lastModifiedTime: '100', etag: 'a', numRows: '10' } };
  const client = { dataset() { return { table() { return { async getMetadata() { state.calls++; return [state.metadata]; } }; } }; } };
  const read = createInventoryVersionReader(client, () => state.now);
  const [a, b] = await Promise.all([read(['toolbox']), read(['toolbox'])]);
  assert.deepEqual(a, b); assert.equal(state.calls, 1);
  assert.deepEqual(await read(['toolbox']), a); assert.equal(state.calls, 1);
  state.metadata = { ...state.metadata, etag: 'b' };
  assert.notDeepEqual(await read(['toolbox'], true), a);
  const before = await read(['toolbox']);
  state.metadata = { ...state.metadata, streamingBuffer: { oldestEntryTime: '100', estimatedRows: '2', estimatedBytes: '30' } };
  assert.notDeepEqual(await read(['toolbox'], true), before);
  state.now = 6000;
  await read(['history']); assert.equal(state.calls, 4);
});

test('missing or failed metadata is unverified and is never cached as a successful version', async () => {
  let fail = true;
  const reader = createInventoryVersionReader({ dataset() { return { table() { return { async getMetadata() {
    if (fail) throw new Error('No metadata access'); return [{ lastModifiedTime: '100' }];
  } }; } }; } });
  assert.equal(await reader(['history']), null);
  fail = false; assert.ok((await reader(['history'])).history);
  const empty = createInventoryVersionReader({ dataset() { return { table() { return { async getMetadata() { return [{}]; } }; } }; } });
  assert.equal(await empty(['toolbox']), null);
});

test('unchanged versions reuse results, isolate filters and callers, and permit explicit refresh', async () => {
  let loads = 0;
  const cached = createInventoryResponseCache(async () => ({ toolbox: 'v1' }), ['toolbox']);
  const load = async () => Response.json({ source: 'bigquery', amount: ++loads, executionDate: 'same-day' });
  const first = await cached('KEDS|2026', load);
  assert.equal(first.headers.get('X-Inventory-Cache'), 'MISS');
  const body = await first.json(); body.amount = -1;
  for (let i = 0; i < 10; i++) {
    const result = await cached('KEDS|2026', load);
    assert.equal(result.headers.get('X-Inventory-Cache'), 'HIT');
    assert.equal((await result.json()).amount, 1);
  }
  assert.equal(loads, 1);
  await cached('KEDS|2027', load); assert.equal(loads, 2);
  await cached('KEDS|2026', load, true); assert.equal(loads, 3);
  assert.equal((await (await cached('KEDS|2026', load)).json()).amount, 3);
});

test('a table modification refreshes cached data even with the same FECHA_EJECUCION', async () => {
  let version = 'v1', loads = 0;
  const cache = createInventoryResponseCache(async () => ({ toolbox: version }), ['toolbox']);
  const load = async received => Response.json({ source: 'bigquery', amount: ++loads, received, executionDate: '2026-11-06' });
  await cache('brand|class|2026', load);
  version = 'v2';
  const body = await (await cache('brand|class|2026', load)).json();
  assert.equal(body.amount, 2); assert.equal(body.received, JSON.stringify({ toolbox: 'v2' }));
  assert.equal(body.cacheVersion, body.received);
  assert.equal(loads, 2);
});

test('simultaneous reads run one loader and each response body can be consumed independently', async () => {
  let loads = 0;
  const cache = createInventoryResponseCache(async () => ({ history: 'h1' }), ['history']);
  const load = async () => { loads++; await new Promise(resolve => setTimeout(resolve, 5)); return Response.json({ source: 'bigquery', value: 123 }); };
  const results = await Promise.all(Array.from({ length: 8 }, () => cache('same', load)));
  assert.equal(loads, 1);
  for (const response of results) assert.equal((await response.json()).value, 123);
});

test('changes during a query are retried and never label an older result with a newer version', async () => {
  let version = 'v1', calls = 0;
  const cache = createInventoryResponseCache(async () => ({ history: version }), ['history']);
  const result = await cache('same', async selected => {
    calls++;
    const body = { source: 'bigquery', readAt: selected };
    if (calls === 1) version = 'v2';
    return Response.json(body);
  });
  const body = await result.json();
  assert.equal(calls, 2); assert.equal(body.readAt, body.cacheVersion);
  let unstable = 0;
  const moving = createInventoryResponseCache(async () => ({ history: String(unstable) }), ['history']);
  assert.equal((await moving('same', async () => { unstable++; return Response.json({ source: 'bigquery' }); })).status, 503);
});

test('failed reads and unknown versions do not populate or validate cached values', async () => {
  let version = { history: 'v1' }, loads = 0, fail = true;
  const cache = createInventoryResponseCache(async () => version, ['history']);
  const load = async () => { loads++; return Response.json({ source: 'bigquery', value: loads }, { status: fail ? 502 : 200 }); };
  assert.equal((await cache('a', load)).status, 502);
  fail = false; await cache('a', load); assert.equal(loads, 2);
  version = null;
  for (let i = 0; i < 2; i++) {
    const result = await cache('a', load);
    assert.equal(result.headers.get('X-Inventory-Cache'), 'UNVERIFIED');
    assert.equal((await result.json()).cacheVersion, null);
  }
  assert.equal(loads, 4);
});

test('cache is bounded and versioned readers never reuse previous snapshot or in-flight state after a revision', async () => {
  const cache = createInventoryResponseCache(async () => ({ history: 'v1' }), ['history'], 2);
  let loads = 0;
  const load = async () => Response.json({ source: 'bigquery', count: ++loads });
  for (const key of ['a', 'b', 'c', 'a']) await cache(key, load);
  assert.equal(loads, 4);
  let instances = 0;
  const select = createVersionedReader(() => ({ instance: ++instances }));
  assert.equal(select('v1'), select('v1'));
  assert.notEqual(select('v1'), select('v2'));
  assert.notEqual(select(null), select(null));
});

test('a fresh cache instance reuses persisted results only after checking the current table version', async () => {
  let version = 'v1', loads = 0;
  const disk = new Map();
  const store = { async get(key) { return structuredClone(disk.get(key)); }, async set(key, value) { disk.set(key, structuredClone(value)); } };
  const factory = () => createInventoryResponseCache(async () => version ? { history: version } : null, ['history'], 2, store);
  const load = async () => Response.json({ source: 'bigquery', count: ++loads });
  await factory()('brand|class|2026', load);
  const restored = await factory()('brand|class|2026', load);
  assert.equal(restored.headers.get('X-Inventory-Cache'), 'HIT-DISK');
  assert.equal((await restored.json()).count, 1); assert.equal(loads, 1);
  version = 'v2';
  assert.equal((await factory()('brand|class|2026', load)).headers.get('X-Inventory-Cache'), 'MISS');
  assert.equal(loads, 2);
  await factory()('brand|class|2026', load, true); assert.equal(loads, 3);
  version = null;
  assert.equal((await factory()('brand|class|2026', load)).headers.get('X-Inventory-Cache'), 'UNVERIFIED');
  assert.equal(loads, 4); assert.equal(disk.get('brand|class|2026').body.count, 3);
});

test('unavailable persistent storage does not block successful BigQuery reads', async () => {
  const store = { async get() { throw new Error('Disk unavailable'); }, async set() { throw new Error('Disk unavailable'); } };
  const cached = createInventoryResponseCache(async () => ({ history: 'v1' }), ['history'], 1, store);
  const result = await cached('a', async () => Response.json({ source: 'bigquery', count: 1 }));
  assert.equal(result.status, 200); assert.equal((await result.json()).count, 1);
});
