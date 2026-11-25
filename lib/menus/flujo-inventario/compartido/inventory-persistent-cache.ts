import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { InventoryCachedResponse, InventoryResponseStore } from './inventory-source-cache';

// Each API supplies its own schema namespace. Data is checked against fresh BigQuery metadata before reuse.
export function createInventoryDiskStore(namespace: string, capacity = 150,
  root = join(process.cwd(), '.cache', 'inventory-data-v1')): InventoryResponseStore {
  const validNamespace = namespace.length > 0 && Array.from(namespace).every(char => (char >= 'a' && char <= 'z') || (char >= '0' && char <= '9') || char === '-');
  if (!validNamespace) throw new Error('Invalid inventory cache namespace');
  const directory = join(root, namespace);
  const filename = (key: string) => join(directory, createHash('sha256').update(key).digest('hex') + '.json');
  let pruning: Promise<void> | null = null;
  async function prune() {
    const files = (await readdir(directory)).filter(name => /^[a-f0-9]{64}\.json$/.test(name));
    if (files.length <= capacity) return;
    const entries = await Promise.all(files.map(async name => ({ path: join(directory, name), modified: (await stat(join(directory, name))).mtimeMs })));
    await Promise.allSettled(entries.sort((a, b) => a.modified - b.modified).slice(0, files.length - capacity).map(entry => unlink(entry.path)));
  }
  return {
    async get(key) {
      try {
        const value = JSON.parse(await readFile(filename(key), 'utf8')) as InventoryCachedResponse;
        return typeof value.version === 'string' && value.body?.source === 'bigquery'
          && value.body.cacheVersion === value.version ? value : undefined;
      } catch { return undefined; }
    },
    async set(key, value) {
      if (value.body.source !== 'bigquery' || value.body.cacheVersion !== value.version) return;
      let temporary: string | undefined;
      try {
        await mkdir(directory, { recursive: true, mode: 0o700 });
        temporary = filename(key) + '.' + randomUUID() + '.tmp';
        await writeFile(temporary, JSON.stringify(value), { mode: 0o600 });
        await rename(temporary, filename(key));
        temporary = undefined;
        if (!pruning) pruning = prune().catch(() => {}).finally(() => { pruning = null; });
        await pruning;
      } catch { /* Read-only deployments can keep using the memory cache. */ }
      finally { if (temporary) await unlink(temporary).catch(() => {}); }
    },
  };
}
