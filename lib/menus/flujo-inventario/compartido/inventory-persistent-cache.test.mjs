import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { createInventoryDiskStore } from './inventory-persistent-cache.ts';

const value = count => ({ version: '{"history":"v1"}', body: { source: 'bigquery', cacheVersion: '{"history":"v1"}', count } });
async function fixture(run) {
  const root = await mkdtemp(join(tmpdir(), 'inventory-cache-test-'));
  try { await run(root); }
  finally {
    assert.equal(dirname(resolve(root)), resolve(tmpdir()));
    assert.ok(basename(root).startsWith('inventory-cache-test-'));
    await rm(root, { recursive: true, force: true });
  }
}

test('disk cache survives new store instances, separates API schemas and hashes filter paths', () => fixture(async root => {
  const store = createInventoryDiskStore('history-v1', 2, root);
  await store.set('CATERPILLAR/../../CALZADO|2026', value(1));
  const reloaded = createInventoryDiskStore('history-v1', 2, root);
  assert.deepEqual(await reloaded.get('CATERPILLAR/../../CALZADO|2026'), value(1));
  assert.equal(await createInventoryDiskStore('sales-v1', 2, root).get('CATERPILLAR/../../CALZADO|2026'), undefined);
  const names = await readdir(join(root, 'history-v1'));
  assert.equal(names.length, 1); assert.match(names[0], /^[a-f0-9]{64}\.json$/);
  assert.deepEqual(JSON.parse(await readFile(join(root, 'history-v1', names[0]), 'utf8')), value(1));
}));

test('disk entries remain bounded and corrupted or unverified responses are treated as misses', () => fixture(async root => {
  const store = createInventoryDiskStore('history-v1', 1, root);
  await store.set('a', value(1));
  await new Promise(resolve => setTimeout(resolve, 10));
  await store.set('b', value(2));
  assert.equal(await store.get('a'), undefined); assert.deepEqual(await store.get('b'), value(2));
  await store.set('invalid', { version: 'v1', body: { source: 'bigquery', cacheVersion: null } });
  assert.equal(await store.get('invalid'), undefined);
  const [file] = await readdir(join(root, 'history-v1'));
  await writeFile(join(root, 'history-v1', file), 'incomplete-json');
  assert.equal(await store.get('b'), undefined);
}));
