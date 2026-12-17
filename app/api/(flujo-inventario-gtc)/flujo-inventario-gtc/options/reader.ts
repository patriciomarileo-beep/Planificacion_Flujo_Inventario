import type { BigQuery } from '@google-cloud/bigquery';
import type { GtcCatalog, GtcCombination } from '../../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';

export const GTC_TABLE = 'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_TBX_VENTA_TRX_INV_ERP_CL';
// Explicitly authorized for this V2 catalog only; existing endpoints keep their limits.
export const GTC_MAX_BYTES = 200_000_000;
export const GTC_CACHE_MS = 15 * 60_000;
const METADATA_CACHE_MS = 60_000;
export const GTC_QUERY = `
  SELECT UPPER(TRIM(CLASE)) AS className,
    NULLIF(TRIM(COLECCION_ACTUAL), '') AS collection,
    NULLIF(TRIM(GENERO), '') AS gender,
    NULLIF(TRIM(TIPO), '') AS type,
    ARRAY_AGG(DISTINCT ANO IGNORE NULLS ORDER BY ANO) AS years
  FROM \`${GTC_TABLE}\`
  WHERE UPPER(TRIM(MARCA)) = @brand AND CLASE IS NOT NULL AND TRIM(CLASE) != @blank
  GROUP BY className, collection, gender, type
  ORDER BY className, collection, gender, type
`;
export class GtcReadError extends Error {
  public readonly status: number;
  constructor(message: string, status: number) { super(message); this.status = status; }
}
interface QueryRow { className: string; collection: string | null; gender: string | null; type: string | null; years: number[] | null }
interface SourceMetadata { modified: string; checkedAt: number }
const REQUIRED_FIELDS: Record<string, string[]> = {
  MARCA: ['STRING'], CLASE: ['STRING'], COLECCION_ACTUAL: ['STRING'],
  GENERO: ['STRING'], TIPO: ['STRING'], ANO: ['INTEGER', 'INT64'],
};
export function createGtcCatalogReader(bigquery: BigQuery, location: string, now = Date.now, reuseStable:()=>boolean=()=>false) {
  const cache = new Map<string, { expires: number; modified: string; body: GtcCatalog }>();
  const pending = new Map<string, Promise<GtcCatalog>>();
  let metadata: SourceMetadata | null = null;
  let metadataRequest: Promise<SourceMetadata> | null = null;
  async function sourceMetadata(): Promise<SourceMetadata> {
    if (metadata && now() - metadata.checkedAt < METADATA_CACHE_MS) return metadata;
    if (metadataRequest) return metadataRequest;
    metadataRequest = (async () => {
      const [raw] = await bigquery.dataset('silver', { projectId: 'forus-analitica-test-datalake' })
        .table('ft_cl_planificacion_TB_TBX_VENTA_TRX_INV_ERP_CL').getMetadata();
      const fields = new Map<string, string>((raw.schema?.fields ?? []).map((field: { name?: string; type?: string }) => [field.name ?? '', field.type ?? '']));
      if (Object.entries(REQUIRED_FIELDS).some(([name, types]) => !types.includes(fields.get(name) ?? ''))) {
        throw new GtcReadError('El esquema de clasificaciones no coincide con los campos esperados. No se consultaron datos.', 502);
      }
      const timestamp = Number(raw.lastModifiedTime);
      if (!Number.isFinite(timestamp) || timestamp <= 0) throw new GtcReadError('No se pudo comprobar la versión del catálogo.', 502);
      metadata = { modified: new Date(timestamp).toISOString(), checkedAt: now() };
      return metadata;
    })();
    try { return await metadataRequest; } finally { metadataRequest = null; }
  }
  return async function readGtcCatalog(brand: string): Promise<GtcCatalog> {
    const source = await sourceMetadata();
    const entry = cache.get(brand);
    if (entry && entry.modified === source.modified && entry.expires > now()) return structuredClone(entry.body);
    if (entry && entry.modified === source.modified && reuseStable()) {
      entry.expires=now()+GTC_CACHE_MS;entry.body={...entry.body,expiresAt:new Date(entry.expires).toISOString()};return structuredClone(entry.body);
    }
    if (pending.has(brand)) return structuredClone(await pending.get(brand)!);
    const request = (async () => {
      const options = { query: GTC_QUERY, params: { brand, blank: '' }, location,
        maximumBytesBilled: String(GTC_MAX_BYTES), jobTimeoutMs: 20_000 };
      const [dry] = await bigquery.createQueryJob({ ...options, dryRun: true });
      const estimatedBytes = Number(dry.metadata.statistics?.totalBytesProcessed);
      if (!Number.isFinite(estimatedBytes) || estimatedBytes > GTC_MAX_BYTES) {
        throw new GtcReadError('El catálogo supera el límite de lectura autorizado (' + GTC_MAX_BYTES / 1_000_000
          + ' MB). Estimación: ' + (Number.isFinite(estimatedBytes) ? (estimatedBytes / 1_000_000).toFixed(2) + ' MB' : 'desconocida')
          + '. No se ejecutó la consulta de datos.', 413);
      }
      const [job] = await bigquery.createQueryJob(options);
      const [rows] = await job.getQueryResults({ timeoutMs: 20_000 });
      const [details] = await job.getMetadata();
      const snapshotTime = new Date(Number(details.statistics?.startTime ?? details.statistics?.creationTime ?? now())).toISOString();
      const combinations: GtcCombination[] = (rows as QueryRow[]).map(row => ({
        brand, className: row.className, collection: row.collection, gender: row.gender, type: row.type,
        years: (row.years ?? []).map(Number),
      }));
      const years = [...new Set(combinations.flatMap(row => row.years))].sort((a, b) => a - b);
      const body: GtcCatalog = { source: 'bigquery', table: GTC_TABLE, brand, combinations, years,
        sourceModifiedAt: source.modified, snapshotTime, fetchedAt: new Date(now()).toISOString(),
        expiresAt: new Date(now() + GTC_CACHE_MS).toISOString(), estimatedBytes,
        processedBytes: Number(details.statistics?.query?.totalBytesProcessed ?? details.statistics?.totalBytesProcessed ?? 0),
        billedBytes: Number(details.statistics?.query?.totalBytesBilled ?? 0) };
      for (const [key, value] of cache) if (value.expires <= now()) cache.delete(key);
      if (cache.size >= 50) cache.delete(cache.keys().next().value!);
      cache.set(brand, { expires: now() + GTC_CACHE_MS, modified: source.modified, body });
      return body;
    })();
    pending.set(brand, request);
    try { return structuredClone(await request); } finally { pending.delete(brand); }
  };
}
