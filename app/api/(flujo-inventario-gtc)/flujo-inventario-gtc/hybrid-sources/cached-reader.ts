import { createHash } from 'node:crypto';
import type { BigQuery } from '@google-cloud/bigquery';
import { createInventoryResponseCache, createVersionedReader } from '../../../../../lib/menus/flujo-inventario/compartido/inventory-source-cache';
import type { InventoryResponseStore } from '../../../../../lib/menus/flujo-inventario/compartido/inventory-source-cache';
import { createInventoryDiskStore } from '../../../../../lib/menus/flujo-inventario/compartido/inventory-persistent-cache';
import { hybridInventorySourceKey, validateHybridInventorySources } from '../../../../../components/menus/flujo-inventario-gtc/compartido/planning-hybrid-inventory-sources';
import type { HybridInventorySources } from '../../../../../components/menus/flujo-inventario-gtc/compartido/planning-hybrid-inventory-sources';
import { TBX_TABLES } from '../../../../../components/menus/flujo-inventario-gtc/compartido/planning-tbx-model';
import type { TbxContext } from '../../../../../components/menus/flujo-inventario-gtc/compartido/planning-tbx-model';
import type { PlanningModelIdentity } from '../../../../../components/menus/flujo-inventario-gtc/compartido/planning-data-model';
import { TBX_COLUMNS, TBX_QUERIES } from '../tbx/queries';
import type { TbxSourceRead } from '../tbx/reader';
import { HybridInventorySourceError, isHybridInventorySourceError } from './reader';
import { createHybridLiveInventoryReader, hybridInventoryReadError, hybridReadFailureDiagnostic, hybridRowContentHash } from './live-reader';

const ids = ['stock', 'receipts'] as const;
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export const HYBRID_INVENTORY_DISK_NAMESPACE = 'hybrid-complementary-live-v1';

/** Auth precedes this cache. Only live, revision-verified originals enter its own model/permission namespace. */
export function createHybridCachedInventoryReader(
  client: Pick<BigQuery, 'dataset'>,
  read: (context: TbxContext, permissions: string, refresh: boolean) => Promise<TbxSourceRead>,
  options: { now?: () => number; store?: InventoryResponseStore } = {},
) {
  const now = options.now ?? Date.now;
  // Use the actual TBX revision keys, not aliases of the history/toolbox/purchases sources.
  const revisions = async (): Promise<Record<string, string>> => Object.fromEntries([
    ...await Promise.all(ids.map(async id => {
      const [projectId, dataset, table] = TBX_TABLES[id].split('.');
      const [metadata] = await client.dataset(dataset, { projectId }).table(table).getMetadata();
      const fields = metadata.schema?.fields ?? [];
      const available = new Set(fields.map((field: { name?: string }) => field.name));
      if (!metadata.lastModifiedTime || TBX_COLUMNS[id].some(column => !available.has(column)))
        throw new HybridInventorySourceError('Esquema o revision complementaria incompatible.', 422, 'hybrid-source-incompatible');
      return [id, hash([metadata.lastModifiedTime, fields, metadata.type ?? 'TABLE'])];
    })),
    ['contract', hash(ids.map(id => [id, TBX_QUERIES[id]]))],
  ]);
  const cached = createInventoryResponseCache(revisions, [], 150,
    options.store ?? createInventoryDiskStore(HYBRID_INVENTORY_DISK_NAMESPACE));
  const reader = createVersionedReader(() => createHybridLiveInventoryReader(read, now));

  return {
    async read(context: TbxContext, identity: PlanningModelIdentity, force = false): Promise<HybridInventorySources> {
      const key = hybridInventorySourceKey(identity, context);
      try {
        const response = await cached(key, async version => {
          // The existing reader owns approvals, per-query limits and the unchanged budget ledger.
          const bundle = await reader(version).read(context, identity, true);
          return Response.json({ ...bundle, source: 'bigquery' });
        }, force);
        if (!response.ok) throw new HybridInventorySourceError('Las fuentes cambiaron durante la lectura complementaria.', response.status, 'hybrid-source-incompatible');
        const { source, cacheVersion, ...body } = await response.json();
        if (source !== 'bigquery' || typeof cacheVersion !== 'string')
          throw new HybridInventorySourceError('No se pudo verificar la revision de la cache complementaria.', 409, 'hybrid-source-incompatible');
        const versions = JSON.parse(cacheVersion) as Record<string, string>;
        const bundle = body as HybridInventorySources;
        for (const id of ids) {
          const table = bundle.tables?.[id];
          if (!table || table.revision !== versions[id] || !Array.isArray(table.rows)
            || table.capture?.sqlHash !== hash(TBX_QUERIES[id]) || table.capture.resultHash !== hybridRowContentHash(table.rows))
            throw new HybridInventorySourceError('La integridad de los originales complementarios no es compatible.', 409, 'hybrid-source-incompatible');
        }
        const contentKey = hash([identity, context, ...ids.map(id => [id, bundle.tables[id].revision,
          bundle.tables[id].capture.sqlHash, bundle.tables[id].capture.parameters, bundle.tables[id].capture.resultHash])]);
        if (bundle.sourceKey !== contentKey)
          throw new HybridInventorySourceError('La identidad de los originales complementarios cambio.', 409, 'hybrid-source-incompatible');
        // Fresh source metadata renews the lease, never the original acquisition or financial identity.
        const checkedAt = new Date(now()).toISOString(), expiresAt = new Date(now() + 300_000).toISOString();
        bundle.checkedAt = checkedAt; bundle.expiresAt = expiresAt; bundle.retrievedAt = checkedAt;
        for (const id of ids) {
          bundle.tables[id].validity = { checkedAt, expiresAt };
          bundle.tables[id].capture.sourceCheckedAt = checkedAt;
        }
        return validateHybridInventorySources(bundle, context, identity, now());
      } catch (error) {
        const issue = hybridInventoryReadError(error);
        if (issue.status === 502 && !isHybridInventorySourceError(error))
          console.error('[V2 Hibrido] Fallo de cache complementaria', hybridReadFailureDiagnostic(error, 'revision-cache'));
        throw issue;
      }
    },
  };
}
