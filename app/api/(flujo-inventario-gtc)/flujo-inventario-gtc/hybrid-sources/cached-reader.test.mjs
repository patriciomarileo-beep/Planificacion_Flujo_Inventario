import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { context as recordedContext, identity, simulatedSdk, TBX_TABLES } from './live-reader.fixtures.mjs';
import { createTbxReader } from '../tbx/reader.ts';
import { createInventoryDiskStore } from '../../../../../lib/menus/flujo-inventario/compartido/inventory-persistent-cache.ts';
import { createHybridCachedInventoryReader, HYBRID_INVENTORY_DISK_NAMESPACE } from './cached-reader.ts';
import { createHybridInventoryGet } from './handler.ts';

// Only simulated SDK responses and a disposable cache; no live client or application server is used.
globalThis.fetch = async () => { throw Error('Network forbidden in complementary-cache regression tests'); };
const context = { ...recordedContext, brand: 'SIMULATED-CACHE-BRAND' };
const jobs = sdk => sdk.calls.filter(call => call.kind === 'data');
async function disk(t) {
  const root = await mkdtemp(join(tmpdir(), 'hybrid-complement-cache-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return { root, store: () => createInventoryDiskStore(HYBRID_INVENTORY_DISK_NAMESPACE, 150, root) };
}
function setup(storage, sdk = simulatedSdk(), clock = Date.now) {
  const original = createTbxReader(sdk, 'us-east4', { allowDataReads: () => true, now: clock });
  return { sdk, read: createHybridCachedInventoryReader(sdk, original.readInventory, { store: storage.store(), now: clock }).read };
}

test('disk survives a restarted reader and expired five-minute lease without new financial jobs; equivalent requests share the load', async t => {
  const storage = await disk(t); let now = Date.now();
  const first = setup(storage, simulatedSdk(), () => now);
  const values = await Promise.all(Array.from({ length: 4 }, () => first.read(context, identity)));
  assert.equal(jobs(first.sdk).length, 2);
  const saved = structuredClone(values[0]);
  values[0].tables.stock.rows[0].STOCK_COST = 'mutated-consumer';
  assert.notEqual(values[1].tables.stock.rows[0].STOCK_COST, 'mutated-consumer');
  now += 300_001;
  const restarted = setup(storage, simulatedSdk(), () => now);
  const restored = await restarted.read(context, identity);
  assert.equal(restarted.sdk.calls.filter(call => call.kind !== 'metadata').length, 0);
  assert.equal(restored.sourceKey, saved.sourceKey);
  assert.notEqual(restored.checkedAt, saved.checkedAt);
  for (const id of ['stock', 'receipts']) {
    assert.deepEqual(restored.tables[id].rows, saved.tables[id].rows);
    assert.equal(restored.tables[id].capture.jobId, saved.tables[id].capture.jobId);
    assert.equal(restored.tables[id].capture.capturedAt, saved.tables[id].capture.capturedAt);
  }
  assert.equal('cacheVersion' in restored, false);
  assert.equal('source' in restored, false);
});

test('a changed stock revision invalidates the package while the existing raw reader reuses compatible receipts', async t => {
  const storage = await disk(t), sdk = simulatedSdk();
  const dataset = sdk.dataset;
  sdk.dataset = (...args) => {
    const d = dataset(...args);
    return { table(name) {
      const table = d.table(name);
      return { async getMetadata() {
        const [metadata] = await table.getMetadata();
        if (TBX_TABLES.stock.endsWith(name) && sdk.state.stockRevision) metadata.lastModifiedTime = sdk.state.stockRevision;
        return [metadata];
      } };
    } };
  };
  const live = setup(storage, sdk);
  const a = await live.read(context, identity);
  sdk.state.stockRevision = 'stock-revision-2';
  const b = await live.read(context, identity);
  assert.notEqual(a.sourceKey, b.sourceKey);
  assert.deepEqual(jobs(sdk).map(call => call.id), ['stock', 'receipts', 'stock']);
  assert.equal(a.tables.receipts.capture.jobId, b.tables.receipts.capture.jobId);
});

test('corporate denial precedes the cache and different permission scopes never share cached originals', async t => {
  const storage = await disk(t), live = setup(storage);
  await live.read(context, identity);
  const count = live.sdk.calls.length;
  const get = createHybridInventoryGet(async () => ({ user: null, status: 403, error: 'Denied' }), () => identity.permissionScope, live.read, () => true);
  const denied = await get(new Request('http://unit.invalid/?modelo=hybrid&marca=SIMULATED-CACHE-BRAND&clase=CALZADO&anio=2026'));
  assert.equal(denied.status, 403); assert.equal(live.sdk.calls.length, count);
  const other = await live.read(context, { ...identity, permissionScope: 'independent-corporate-scope' });
  assert.equal(other.identity.permissionScope, 'independent-corporate-scope');
  assert.equal(jobs(live.sdk).length, 4);
});

test('an expired disk entry cannot conceal a source permission failure', async t => {
  const storage = await disk(t); let now = Date.now();
  await setup(storage, simulatedSdk(), () => now).read(context, identity);
  now += 300_001;
  const live = setup(storage, simulatedSdk({ metadataError: Object.assign(Error('private upstream detail'), { code: 403 }) }), () => now);
  await assert.rejects(live.read(context, identity), error => error.status === 403 && error.code === 'hybrid-permissions' && !error.message.includes('private'));
  assert.equal(live.sdk.calls.filter(call => call.kind !== 'metadata').length, 0);
});

test('a cold miss preserves the existing budget refusal instead of replacing it with missing data', async t => {
  const storage = await disk(t), sdk = simulatedSdk(); let attempts = 0;
  const reader = createHybridCachedInventoryReader(sdk, async () => {
    attempts++; throw Object.assign(Error('existing fund exhausted'), { name: 'InventoryValidationBudgetError', reason: 'budget' });
  }, { store: storage.store() });
  await assert.rejects(reader.read(context, identity), error => error.status === 413 && error.code === 'hybrid-budget');
  assert.equal(attempts, 1); assert.equal(jobs(sdk).length, 0);
});

test('changed cached content is rejected without concealing corruption or issuing replacement SQL', async t => {
  const storage = await disk(t);
  await setup(storage).read(context, identity);
  const directory = join(storage.root, HYBRID_INVENTORY_DISK_NAMESPACE);
  const [filename] = await readdir(directory), file = join(directory, filename);
  const value = JSON.parse(await readFile(file, 'utf8'));
  value.body.tables.stock.rows[0].STOCK_COST = '999999999';
  await writeFile(file, JSON.stringify(value));
  const live = setup(storage);
  await assert.rejects(live.read(context, identity), error => error.status === 409 && error.code === 'hybrid-source-incompatible');
  assert.equal(live.sdk.calls.filter(call => call.kind !== 'metadata').length, 0);
});

test('explicit refresh retains SQL caps and lets the original reader reuse unchanged sources', async t => {
  const storage = await disk(t), live = setup(storage);
  const a = await live.read(context, identity), b = await live.read(context, identity, true);
  assert.equal(a.sourceKey, b.sourceKey); assert.equal(jobs(live.sdk).length, 2);
  for (const call of jobs(live.sdk)) assert.equal(call.request.maximumBytesBilled, call.id === 'stock' ? '389021696' : '10485760');
});
