import { isCommercialComposition } from '../../../../../components/menus/flujo-inventario-gtc/compartido/commercial-distribution';
import type { CommercialComposition, CommercialCompositionRow } from '../../../../../components/menus/flujo-inventario-gtc/compartido/commercial-distribution';
import type { BigQuery } from '@google-cloud/bigquery';
import { buildAllocationPoints } from '../../../../../components/menus/flujo-inventario-gtc/compartido/gtc-allocation-model';
import type { AllocationQueryRow, GtcAllocationResponse } from '../../../../../components/menus/flujo-inventario-gtc/compartido/gtc-allocation-model';
import { gtcHistoryKey, gtcHistoryQueryParams, gtcHistoryParams, parseGtcHistoryFilters } from '../../../../../components/menus/flujo-inventario-gtc/compartido/gtc-history-model';
import type { GtcHistoryFilters } from '../../../../../components/menus/flujo-inventario-gtc/compartido/gtc-history-model';
import { HISTORY_TABLE, HISTORY_MAX_BYTES, HISTORY_CACHE_MS, GtcHistoryReadError } from './reader';

// The selected boolean partitions actual rows into two disjoint sets. The denominator
// includes all collections/genders/types, including unclassified values, of this brand/class/business/month.
export const ALLOCATION_QUERY = `
 SELECT ANO AS year, MES AS month, NULLIF(TRIM(NEGOCIO), '') AS business,
   COALESCE((@allCollections OR NULLIF(TRIM(COLECCION_ACTUAL), '') IS NOT DISTINCT FROM @collection)
     AND (@allGenders OR NULLIF(TRIM(GENERO), '') IS NOT DISTINCT FROM @gender)
     AND (@allTypes OR NULLIF(TRIM(TIPO), '') IS NOT DISTINCT FROM @type), FALSE) AS selected,
   SUM(VENTA_NETA) AS sales, COUNT(*) AS records,
   COUNTIF(VENTA_NETA IS NULL OR IS_NAN(VENTA_NETA) OR IS_INF(VENTA_NETA)) AS invalidSales
 FROM \`${HISTORY_TABLE}\`
 WHERE UPPER(TRIM(MARCA)) = @brand AND (@allClasses OR UPPER(TRIM(CLASE)) = @className) AND ANO = @year
 GROUP BY year, month, business, selected ORDER BY year, month, business, selected
`;
export const COMMERCIAL_MAX_BYTES = 100_000_000;
export const COMMERCIAL_DEMO_MAX_BYTES = 300_000_000;
/** Server-only prototype override. Invalid values fail closed to the ordinary 100 MB limit. */
export function commercialMaximumBytes(raw = process.env.V2_COMMERCIAL_COMPOSITION_MAX_BYTES): number {
  if (!raw || !/^\d+$/.test(raw.trim())) return COMMERCIAL_MAX_BYTES;
  const value = Number(raw.trim());
  return Number.isSafeInteger(value) && value > 0 && value <= COMMERCIAL_DEMO_MAX_BYTES
    ? value : COMMERCIAL_MAX_BYTES;
}
export const COMMERCIAL_COMPOSITION_QUERY = `
 SELECT ANO AS year, MES AS month, NULLIF(TRIM(NEGOCIO), '') AS business,
   NULLIF(TRIM(COLECCION_ACTUAL), '') AS collection,
   SUM(VENTA_NETA) AS sales, COUNT(*) AS records,
   COUNTIF(VENTA_NETA IS NULL OR IS_NAN(VENTA_NETA) OR IS_INF(VENTA_NETA)) AS invalidSales
 FROM \`${HISTORY_TABLE}\`
 WHERE UPPER(TRIM(MARCA)) = @brand AND UPPER(TRIM(CLASE)) = @className AND ANO = @year
 GROUP BY year, month, business, collection ORDER BY year, month, business, collection
`;
export function createGtcAllocationReader(client: BigQuery, location: string, now: (() => number) | undefined, composition: true): (filters: GtcHistoryFilters, refresh?: boolean) => Promise<CommercialComposition>;
export function createGtcAllocationReader(client: BigQuery, location: string, now?: () => number): (filters: GtcHistoryFilters, refresh?: boolean) => Promise<GtcAllocationResponse>;
export function createGtcAllocationReader(client: BigQuery, location: string, now = Date.now, composition = false) {
  type Body = GtcAllocationResponse | CommercialComposition;
  const maximumBytes = composition ? commercialMaximumBytes() : HISTORY_MAX_BYTES;
  const cache = new Map<string, { version: string; expires: number; body: Body }>();
  const pending = new Map<string, Promise<Body>>();
  const blocked = new Map<string, { version: string; until: number; error: GtcHistoryReadError }>();
  let metadata: { version: string; at: number } | null = null;
  const version = async (force = false) => {
    if (!force && metadata && now() - metadata.at < 60_000) return metadata.version;
    const [data] = await client.dataset('silver', { projectId: 'forus-analitica-test-datalake' }).table('ft_cl_planificacion_TB_TBX_VENTA_TRX_INV_ERP_CL').getMetadata();
    const fields = new Map<string, string>((data.schema?.fields ?? []).map((field: { name?: string; type?: string }) => [field.name ?? '', field.type ?? '']));
    if (['MARCA', 'CLASE', 'COLECCION_ACTUAL', 'GENERO', 'TIPO', 'NEGOCIO'].some(field => fields.get(field) !== 'STRING')
      || !['INTEGER', 'INT64'].includes(fields.get('ANO') ?? '') || !['INTEGER', 'INT64'].includes(fields.get('MES') ?? '')
      || !['FLOAT', 'FLOAT64'].includes(fields.get('VENTA_NETA') ?? '') || !Number.isFinite(Number(data.lastModifiedTime)) || Number(data.lastModifiedTime) <= 0)
      throw new GtcHistoryReadError('No se pudo validar el esquema de las participaciones comerciales.', 502);
    metadata = { version: new Date(Number(data.lastModifiedTime)).toISOString(), at: now() };
    return metadata.version;
  };
  return async (filters: GtcHistoryFilters, refresh = false): Promise<Body> => {
    if(composition && (!parseGtcHistoryFilters(gtcHistoryParams(filters)) || filters.className.startsWith('__')
      || [filters.collection,filters.gender,filters.type].some(value=>value!=='__GTC_ALL__')))
      throw new GtcHistoryReadError('La composición comercial requiere el alcance completo de Marca/Clase/año.',400);
    const key = gtcHistoryKey(filters), revision = await version(refresh), saved = cache.get(key), denied = blocked.get(key);
    if (!refresh && saved?.version === revision && saved.expires > now()) return structuredClone(saved.body);
    if (!refresh && denied?.version === revision && denied.until > now()) throw denied.error;
    const pendingKey = JSON.stringify([key, revision]);
    if (pending.has(pendingKey)) return structuredClone(await pending.get(pendingKey)!);
    const request = (async () => {
      const options = { query: composition ? COMMERCIAL_COMPOSITION_QUERY : ALLOCATION_QUERY, params: composition ? {brand:filters.brand,className:filters.className,year:filters.year} : gtcHistoryQueryParams(filters), types: composition ? undefined : { collection: 'STRING', gender: 'STRING', type: 'STRING' },
        location, maximumBytesBilled: String(maximumBytes), jobTimeoutMs: 20_000 };
      const [dry] = await client.createQueryJob({ ...options, dryRun: true });
      const estimatedBytes = Number(dry.metadata.statistics?.totalBytesProcessed);
      if (!Number.isFinite(estimatedBytes) || estimatedBytes > maximumBytes) {
        const error = new GtcHistoryReadError(`Las participaciones superan el límite histórico V2 de ${maximumBytes / 1_000_000} MB. Estimación: ${Number.isFinite(estimatedBytes) ? (estimatedBytes / 1_000_000).toFixed(2) + ' MB' : 'no disponible'}. No se ejecutó la lectura.`, 413, estimatedBytes);
        if (blocked.size >= 100) blocked.delete(blocked.keys().next().value!);
        blocked.set(key, { version: revision, until: now() + 60_000, error }); throw error;
      }
      const [job] = await client.createQueryJob(options), [raw] = await job.getQueryResults({ timeoutMs: 20_000 });
      const [details] = await job.getMetadata();
      if (await version(true) !== revision) throw new GtcHistoryReadError('La fuente cambió durante la consulta. Reintenta las participaciones para no mezclar versiones.', 503);
      const body = { source: 'bigquery' as const, kind: 'participaciones' as const, table: HISTORY_TABLE, filters: { ...filters },
        ...(composition ? { rows: (raw as CommercialCompositionRow[]).map(row => ({...row,year:Number(row.year),month:Number(row.month),
          sales:row.sales===null?null:Number(row.sales)/1_000_000,records:Number(row.records),invalidSales:Number(row.invalidSales)})) }
          : {points:buildAllocationPoints(filters, raw as AllocationQueryRow[])}), sourceModifiedAt: revision,
        snapshotTime: new Date(Number(details.statistics?.startTime ?? now())).toISOString(), fetchedAt: new Date(now()).toISOString(),
        expiresAt: new Date(now() + HISTORY_CACHE_MS).toISOString(), estimatedBytes, billedBytes: Number(details.statistics?.query?.totalBytesBilled ?? 0) };
      const result = (composition ? {...body,kind:'commercial-composition'} : body) as Body;
      if (composition && !isCommercialComposition(result, filters)) throw new GtcHistoryReadError('Composición comercial incompatible con los filtros.',502);
      if (cache.size >= 80) cache.delete(cache.keys().next().value!);
      cache.set(key, { version: revision, expires: now() + HISTORY_CACHE_MS, body:result }); blocked.delete(key); return result;
    })();
    pending.set(pendingKey, request);
    try { return structuredClone(await request); } finally { pending.delete(pendingKey); }
  };
}
