import type { BigQuery } from '@google-cloud/bigquery';
import { buildGtcHistoryMonths, gtcHistoryKey, gtcHistoryQueryParams, gtcHistoryTotals } from '../../../../../components/menus/flujo-inventario-gtc/compartido/gtc-history-model';
import type { GtcHistoryFilters, GtcHistoryQueryRow, GtcHistoryResponse } from '../../../../../components/menus/flujo-inventario-gtc/compartido/gtc-history-model';

export const HISTORY_TABLE = 'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_TBX_VENTA_TRX_INV_ERP_CL';
// Explicit authorization in this session applies only to the historical V2 GET.
export const HISTORY_MAX_BYTES = 250_000_000;
export const HISTORY_CACHE_MS = 5 * 60_000;
export const HISTORY_QUERY = `
 SELECT ANO AS year, MES AS month, COUNT(*) AS records,
   SUM(VENTA_NETA) AS sales, SUM(COSTO) AS cost, SUM(UNIDADES) AS units,
   COUNTIF(VENTA_NETA IS NULL OR IS_NAN(VENTA_NETA) OR IS_INF(VENTA_NETA)) AS invalidSales,
   COUNTIF(COSTO IS NULL OR IS_NAN(COSTO) OR IS_INF(COSTO)) AS invalidCost,
   COUNTIF(UNIDADES IS NULL OR IS_NAN(UNIDADES) OR IS_INF(UNIDADES)) AS invalidUnits
 FROM \`${HISTORY_TABLE}\`
 WHERE UPPER(TRIM(MARCA)) = @brand AND (@allClasses OR UPPER(TRIM(CLASE)) = @className)
   AND ANO = @year
   AND (@allCollections OR NULLIF(TRIM(COLECCION_ACTUAL), '') IS NOT DISTINCT FROM @collection)
   AND (@allGenders OR NULLIF(TRIM(GENERO), '') IS NOT DISTINCT FROM @gender)
   AND (@allTypes OR NULLIF(TRIM(TIPO), '') IS NOT DISTINCT FROM @type)
 GROUP BY ANO, MES ORDER BY ANO, MES
`;
export class GtcHistoryReadError extends Error {
  public readonly status: number;
  public readonly estimatedBytes?: number;
  constructor(message: string, status: number, estimatedBytes?: number) { super(message); this.status = status; this.estimatedBytes = estimatedBytes; }
}
interface Metadata { modified: string; checkedAt: number }
const REQUIRED: Record<string, string[]> = {
  MARCA: ['STRING'], CLASE: ['STRING'], COLECCION_ACTUAL: ['STRING'], GENERO: ['STRING'], TIPO: ['STRING'],
  ANO: ['INTEGER', 'INT64'], MES: ['INTEGER', 'INT64'], VENTA_NETA: ['FLOAT', 'FLOAT64'], COSTO: ['FLOAT', 'FLOAT64'], UNIDADES: ['FLOAT', 'FLOAT64'],
};
export function createGtcHistoryReader(bigquery: BigQuery, location: string, now = Date.now) {
  const cache = new Map<string, { modified: string; expires: number; body: GtcHistoryResponse }>();
  const pending = new Map<string, Promise<GtcHistoryResponse>>();
  const blocked = new Map<string, { modified: string; expires: number; error: GtcHistoryReadError }>();
  let metadata: Metadata | null = null, metadataPending: Promise<Metadata> | null = null;
  const sourceMetadata = async (refresh = false): Promise<Metadata> => {
    if (!refresh && metadata && now() - metadata.checkedAt < 60_000) return metadata;
    if (metadataPending) return metadataPending;
    metadataPending = (async () => {
      const [raw] = await bigquery.dataset('silver', { projectId: 'forus-analitica-test-datalake' })
        .table('ft_cl_planificacion_TB_TBX_VENTA_TRX_INV_ERP_CL').getMetadata();
      const fields = new Map<string, string>((raw.schema?.fields ?? []).map((f: { name?: string; type?: string }) => [f.name ?? '', f.type ?? '']));
      if (Object.entries(REQUIRED).some(([field, types]) => !types.includes(fields.get(field) ?? ''))) {
        throw new GtcHistoryReadError('El esquema histórico cambió. No se consultaron importes.', 502);
      }
      const timestamp = Number(raw.lastModifiedTime);
      if (!Number.isFinite(timestamp) || timestamp <= 0) throw new GtcHistoryReadError('No se pudo verificar la versión de la fuente histórica.', 502);
      metadata = { modified: new Date(timestamp).toISOString(), checkedAt: now() };
      return metadata;
    })();
    try { return await metadataPending; } finally { metadataPending = null; }
  };
  return async function read(filters: GtcHistoryFilters, refresh = false): Promise<GtcHistoryResponse> {
    const key = gtcHistoryKey(filters), source = await sourceMetadata(refresh);
    const cached = cache.get(key), denied = blocked.get(key);
    if (!refresh && cached && cached.modified === source.modified && cached.expires > now()) return structuredClone(cached.body);
    if (!refresh && denied && denied.modified === source.modified && denied.expires > now()) throw denied.error;
    if (pending.has(key)) return structuredClone(await pending.get(key)!);
    const request = (async () => {
      const options = { query: HISTORY_QUERY, params: gtcHistoryQueryParams(filters),
        types: { collection: 'STRING', gender: 'STRING', type: 'STRING' },
        location, maximumBytesBilled: String(HISTORY_MAX_BYTES), jobTimeoutMs: 20_000 };
      const [dry] = await bigquery.createQueryJob({ ...options, dryRun: true });
      const estimatedBytes = Number(dry.metadata.statistics?.totalBytesProcessed);
      if (!Number.isFinite(estimatedBytes) || estimatedBytes > HISTORY_MAX_BYTES) {
        const error = new GtcHistoryReadError('La referencia histórica supera el límite autorizado de '
          + HISTORY_MAX_BYTES / 1_000_000 + ' MB. Estimación: '
          + (Number.isFinite(estimatedBytes) ? (estimatedBytes / 1_000_000).toFixed(2) + ' MB' : 'no disponible')
          + '. No se ejecutó la consulta de datos. El plan local permanece editable.', 413, estimatedBytes);
        if (blocked.size >= 100) blocked.delete(blocked.keys().next().value!);
        blocked.set(key, { modified: source.modified, expires: now() + 60_000, error });
        throw error;
      }
      const [job] = await bigquery.createQueryJob(options);
      const [rawRows] = await job.getQueryResults({ timeoutMs: 20_000 });
      const [details] = await job.getMetadata();
      if ((await sourceMetadata(true)).modified !== source.modified) {
        throw new GtcHistoryReadError('La fuente cambió durante la consulta. Reintenta para no mezclar versiones; tu planificación no cambió.', 503);
      }
      const rows = buildGtcHistoryMonths(filters, rawRows as GtcHistoryQueryRow[]);
      const body: GtcHistoryResponse = { source: 'bigquery', table: HISTORY_TABLE, filters: { ...filters }, rows,
        totals: gtcHistoryTotals(rows), monthsWithRecords: rows.filter(row => row.present).map(row => row.month),
        monthsWithoutRecords: rows.filter(row => !row.present).map(row => row.month),
        warnings: ['Referencias transaccionales sin conciliación con Toolbox. Se conservan registros e importes originales, incluidos los repetidos; no son presupuesto del año planificado.'],
        sourceModifiedAt: source.modified, snapshotTime: new Date(Number(details.statistics?.startTime ?? now())).toISOString(),
        fetchedAt: new Date(now()).toISOString(), expiresAt: new Date(now() + HISTORY_CACHE_MS).toISOString(),
        estimatedBytes, billedBytes: Number(details.statistics?.query?.totalBytesBilled ?? 0) };
      for (const [id, value] of cache) if (value.expires <= now()) cache.delete(id);
      if (cache.size >= 100) cache.delete(cache.keys().next().value!);
      cache.set(key, { modified: source.modified, expires: now() + HISTORY_CACHE_MS, body }); blocked.delete(key);
      return body;
    })();
    pending.set(key, request);
    try { return structuredClone(await request); } finally { pending.delete(key); }
  };
}
