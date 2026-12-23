import { createHash } from 'node:crypto';
import type { BigQuery } from '@google-cloud/bigquery';

export const INVENTORY_SOURCES = {
  history: 'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_PLAN_FLUJO_INVENTARIO',
  toolbox: 'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_CONSOLIDADA_TOOLBOX_CL',
  purchases: 'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_INGRESOS_COMPRAS_F_INV',
  receiptReport: 'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_REPORTE_ACUMULATIVO_E',
  annual: 'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_FLUJO_INVENTARIO_ANUAL',
} as const;
export type InventorySource = keyof typeof INVENTORY_SOURCES;
export type InventoryVersions = Partial<Record<InventorySource, string>>;
type VersionReader = (sources: readonly InventorySource[], fresh?: boolean) => Promise<InventoryVersions | null>;
export interface InventoryCachedResponse { version: string; body: Record<string, unknown> }
export interface InventoryResponseStore {
  get(key: string): Promise<InventoryCachedResponse | undefined>;
  set(key: string, value: InventoryCachedResponse): Promise<void>;
}

export function createInventoryVersionReader(client: Pick<BigQuery, 'dataset'>, now = Date.now) {
  const saved = new Map<InventorySource, { value: string; expires: number }>();
  const pending = new Map<InventorySource, Promise<string | null>>();
  async function read(source: InventorySource, fresh: boolean) {
    const previous = saved.get(source);
    if (!fresh && previous && previous.expires > now()) return previous.value;
    if (pending.has(source)) return pending.get(source)!;
    const request = (async () => {
      try {
        const [projectId, dataset, table] = INVENTORY_SOURCES[source].split('.');
        const [metadata] = await client.dataset(dataset, { projectId }).table(table).getMetadata();
        if (metadata.lastModifiedTime == null) return null;
        const value = createHash('sha256').update(JSON.stringify([metadata.lastModifiedTime, metadata.etag,
          metadata.numRows, metadata.streamingBuffer?.oldestEntryTime, metadata.streamingBuffer?.estimatedRows,
          metadata.streamingBuffer?.estimatedBytes,
          // Sheet edits do not change external-table metadata. Re-read at least every five minutes.
          metadata.externalDataConfiguration ? Math.floor(now() / 300_000) : null])).digest('hex');
        saved.set(source, { value, expires: now() + 5000 });
        return value;
      } catch { return null; }
    })();
    pending.set(source, request);
    try { return await request; } finally { pending.delete(source); }
  }
  return async (sources: readonly InventorySource[], fresh = false): Promise<InventoryVersions | null> => {
    const values = await Promise.all([...new Set(sources)].sort().map(async source => [source, await read(source, fresh)] as const));
    return values.some(([, version]) => version === null) ? null : Object.fromEntries(values) as InventoryVersions;
  };
}

// Auth and filter validation run before entering this cache. Only successful, version-verified reads are retained.
export function createInventoryResponseCache(readVersions: VersionReader, sources: readonly InventorySource[], capacity = 150, persistent?: InventoryResponseStore) {
  const cache = new Map<string, InventoryCachedResponse>();
  const pending = new Map<string, Promise<Response>>();
  return async (key: string, load: (version: string | null) => Promise<Response>, force = false): Promise<Response> => {
    const versions = await readVersions(sources, true);
    const version = versions ? JSON.stringify(versions) : null;
    let saved = cache.get(key);
    let diskHit = false;
    if (!force && version && saved?.version !== version && persistent) {
      try {
        const stored = await persistent.get(key);
        if (stored?.version === version) { saved = stored; diskHit = true; }
      } catch { /* Persistence is optional; a failed disk read falls back to BigQuery. */ }
    }
    const response = (body: Record<string, unknown>, state: string) => Response.json(structuredClone(body), {
      headers: { 'Cache-Control': 'private, no-store', 'X-Inventory-Cache': state },
    });
    if (!force && version && saved?.version === version) {
      if (cache.size >= capacity && !cache.has(key)) cache.delete(cache.keys().next().value!);
      cache.delete(key); cache.set(key, saved);
      return response(saved.body, diskHit ? 'HIT-DISK' : 'HIT');
    }
    const requestKey = JSON.stringify([key, version]);
    if (pending.has(requestKey)) return (await pending.get(requestKey)!).clone();
    const request = (async () => {
      let current = version;
      for (let attempt = 0; attempt < 2; attempt++) {
        const result = await load(current);
        if (!result.ok) return result;
        const after = await readVersions(sources, true);
        const next = after ? JSON.stringify(after) : null;
        if (current && next && current !== next) { current = next; continue; }
        const body = { ...await result.json(), cacheVersion: current && current === next ? current : null };
        if (body.cacheVersion) {
          if (cache.size >= capacity) cache.delete(cache.keys().next().value!);
          cache.set(key, { version: body.cacheVersion, body });
          try { await persistent?.set(key, { version: body.cacheVersion, body }); }
          catch { /* A storage failure must not discard a successful BigQuery response. */ }
        }
        return response(body, body.cacheVersion ? 'MISS' : 'UNVERIFIED');
      }
      return Response.json({ error: 'Los datos cambiaron durante la lectura. Se reintentará la actualización.' },
        { status: 503, headers: { 'Cache-Control': 'private, no-store' } });
    })();
    pending.set(requestKey, request);
    try { return (await request).clone(); } finally { pending.delete(requestKey); }
  };
}

export function createVersionedReader<T>(factory: () => T) {
  let current: { version: string; reader: T } | null = null;
  return (version: string | null): T => {
    if (!version) return factory();
    if (current?.version !== version) current = { version, reader: factory() };
    return current.reader;
  };
}
