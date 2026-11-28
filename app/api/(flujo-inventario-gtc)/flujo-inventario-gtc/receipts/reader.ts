import { createInventoryVersionReader } from '../../../../../lib/menus/flujo-inventario/compartido/inventory-source-cache';
import type { BigQuery } from '@google-cloud/bigquery';
import { RECEIPTS_TABLE, buildReceiptMonths, financialCollection, parseReceiptFilters, receiptKey, receiptParams } from '../../../../../components/menus/flujo-inventario-gtc/compartido/collection-receipts';
import { isReceiptComposition, parseReceiptCompositionFilters, receiptCompositionParams, receiptCompositionKey, receiptPeriodKey } from '../../../../../components/menus/flujo-inventario-gtc/compartido/receipt-distribution';
import type { ReceiptComposition, ReceiptCompositionFilters } from '../../../../../components/menus/flujo-inventario-gtc/compartido/receipt-distribution';
import type { ReceiptFilters, ReceiptQueryRow, ReceiptResponse } from '../../../../../components/menus/flujo-inventario-gtc/compartido/collection-receipts';

// Independent conservative limit. The commercial GET authorization does not apply to this source.
export const RECEIPTS_MAX_BYTES = 100_000_000;
export const RECEIPTS_CACHE_MS = 5 * 60_000;
export const RECEIPTS_QUERY = `
SELECT ANIO AS year, MES AS month, COLECCION AS collection,
 COUNT(*) AS records, SUM(CTO_ACUM_INGRESO) AS value,
 COUNTIF(CTO_ACUM_INGRESO IS NULL OR IS_NAN(CTO_ACUM_INGRESO) OR IS_INF(CTO_ACUM_INGRESO)) AS invalid,
 COUNTIF(CTO_ACUM_INGRESO < 0) AS negative
FROM \`${RECEIPTS_TABLE}\`
WHERE UPPER(TRIM(MARCA)) = @brand AND UPPER(TRIM(CLASE)) = @className
 AND REGEXP_REPLACE(UPPER(TRIM(COLECCION)), r'[-\\s]', '') = @collection
 AND ANIO BETWEEN @firstYear AND @lastYear
GROUP BY ANIO, MES, COLECCION ORDER BY ANIO, MES, COLECCION
`;
export const RECEIPT_COMPOSITION_QUERY = RECEIPTS_QUERY.split('\n').filter(line => !line.includes('@collection')).join('\n')
  .replace(' AND ANIO BETWEEN @firstYear AND @lastYear', " AND ANIO BETWEEN @firstYear AND @lastYear AND FORMAT('%04d-%02d', ANIO, MES) IN UNNEST(@periodKeys)");
export class ReceiptReadError extends Error {
  readonly status: number; readonly estimatedBytes?: number;
  constructor(message: string, status: number, estimatedBytes?: number) { super(message); this.status = status; this.estimatedBytes = estimatedBytes; }
}
interface ReadMeta {
  source: 'bigquery'; table: typeof RECEIPTS_TABLE; sourceModifiedAt: string; fetchedAt: string; expiresAt: string;
  estimatedBytes: number; billedBytes: number; warnings: string[]; historyVersion?: string;
}
function createFinancialReader<F, R extends ReadMeta>(bigquery: BigQuery, location: string, now: () => number, contract: {
  verifyVersion?: boolean;
  valid: (filters: F) => boolean; key: (filters: F) => string; query: string;
  params: (filters: F) => Record<string, string | number | string[]>;
  types: Record<string, string | string[]>;
  build: (filters: F, rows: ReceiptQueryRow[], meta: ReadMeta) => R;
}) {
  const cache = new Map<string, R>(), pending = new Map<string, Promise<R>>();
  const versions = contract.verifyVersion ? createInventoryVersionReader(bigquery) : null;
  let metadata: { modified: string; checked: number; historyVersion?: string } | null = null;
  const sourceMetadata = async (force = false) => {
    if (!force && metadata && now() - metadata.checked < 60_000) return metadata;
    const [raw] = await bigquery.dataset('silver', { projectId: 'forus-analitica-test-datalake' })
      .table('ft_cl_planificacion_TB_PLAN_FLUJO_INVENTARIO').getMetadata();
    const fields = new Map((raw.schema?.fields ?? []).map((field: { name?: string; type?: string }) => [field.name, field.type]));
    const required: Record<string, string[]> = { ANIO: ['INTEGER', 'INT64'], MES: ['INTEGER', 'INT64'],
      MARCA: ['STRING'], CLASE: ['STRING'], COLECCION: ['STRING'], CTO_ACUM_INGRESO: ['FLOAT', 'FLOAT64'] };
    const modified = Number(raw.lastModifiedTime);
    if (Object.entries(required).some(([name, types]) => !types.includes(String(fields.get(name))))
      || !Number.isFinite(modified) || modified <= 0) throw new ReceiptReadError('No se pudo verificar el esquema o la versiÃ³n de ingresos financieros.', 502);
    const historyVersion = versions ? (await versions(['history'],true))?.history : undefined;
    if (versions && !historyVersion) throw new ReceiptReadError('No se pudo verificar la versión de composición financiera.',502);
    return metadata = { historyVersion, modified: new Date(modified).toISOString(), checked: now() };
  };
  return async (filters: F, refresh = false): Promise<R> => {
    if (!contract.valid(filters)) throw new ReceiptReadError('Filtros financieros invÃ¡lidos.', 400);
    const key = contract.key(filters), source = await sourceMetadata(refresh), cached = cache.get(key);
    if (!refresh && cached && cached.sourceModifiedAt === source.modified && cached.historyVersion === source.historyVersion && Date.parse(cached.expiresAt) > now()) return structuredClone(cached);
    if (pending.has(key)) return structuredClone(await pending.get(key)!);
    const read = (async (): Promise<R> => {
      const options = { query: contract.query, params: contract.params(filters), types: contract.types,
        location, maximumBytesBilled: String(RECEIPTS_MAX_BYTES), jobTimeoutMs: 20_000 };
      const [dry] = await bigquery.createQueryJob({ ...options, dryRun: true });
      const estimatedBytes = Number(dry.metadata.statistics?.totalBytesProcessed);
      if (!Number.isFinite(estimatedBytes) || estimatedBytes > RECEIPTS_MAX_BYTES)
        throw new ReceiptReadError('La lectura financiera supera el mÃ¡ximo independiente de 100 MB; no se ejecutÃ³ la consulta de datos.', 413, estimatedBytes);
      const [job] = await bigquery.createQueryJob(options);
      const [rows] = await job.getQueryResults({ timeoutMs: 20_000 });
      const [details] = await job.getMetadata();
      const after = await sourceMetadata(true);
      if (after.modified !== source.modified || after.historyVersion !== source.historyVersion)
        throw new ReceiptReadError('La fuente cambiÃ³ durante la lectura. Reintenta; las ediciones locales se conservan.', 503);
      const body = contract.build(filters, rows as ReceiptQueryRow[], {
        source: 'bigquery', table: RECEIPTS_TABLE, sourceModifiedAt: source.modified, historyVersion: source.historyVersion,
        fetchedAt: new Date(now()).toISOString(), expiresAt: new Date(now() + RECEIPTS_CACHE_MS).toISOString(),
        estimatedBytes, billedBytes: Number(details.statistics?.query?.totalBytesBilled ?? 0),
        warnings: ['CTO_ACUM_INGRESO: referencia mensual en MM CLP, no recepción futura confirmada.',
          'Los ceros publicados sin evidencia no certifican ausencia de recepciones. No se incorpora stock inicial.'],
      });
      if (cache.size >= 80) cache.delete(cache.keys().next().value!);
      cache.set(key, body); return body;
    })();
    pending.set(key, read);
    try { return structuredClone(await read); } finally { pending.delete(key); }
  };
}

export function createReceiptReader(bigquery: BigQuery, location: string, now = Date.now) {
  return createFinancialReader<ReceiptFilters, ReceiptResponse>(bigquery, location, now, {
    valid: f => Boolean(parseReceiptFilters(receiptParams(f))), key: receiptKey, query: RECEIPTS_QUERY, types: { collection: 'STRING' },
    params: f => ({ brand: f.brand, className: f.className, collection: financialCollection(f.collection)!,
      firstYear: f.firstYear, lastYear: f.lastYear }),
    build: (filters, rows, meta) => ({ ...meta, filters: { ...filters }, rows: buildReceiptMonths(filters, rows) }),
  });
}
export function createReceiptCompositionReader(bigquery: BigQuery, location: string, now = Date.now) {
  return createFinancialReader<ReceiptCompositionFilters, ReceiptComposition>(bigquery, location, now, {
    valid: f => Boolean(parseReceiptCompositionFilters(receiptCompositionParams(f))), key: receiptCompositionKey,
    verifyVersion: true, query: RECEIPT_COMPOSITION_QUERY, types: { periodKeys: ['STRING'] },
    params: f => ({ brand: f.brand, className: f.className, firstYear: Math.min(...f.periods.map(p => p.year)),
      lastYear: Math.max(...f.periods.map(p => p.year)), periodKeys: f.periods.map(receiptPeriodKey) }),
    build: (filters, rows, meta) => {
      const body: ReceiptComposition = { ...meta, kind: 'receipt-composition', filters: structuredClone(filters),
        rows: rows.map(r => ({ year: Number(r.year), month: Number(r.month), collection: r.collection ?? null,
          value: r.value === null || r.value === undefined || !Number.isFinite(Number(r.value)) ? null : Number(r.value) / 1000000,
          records: Number(r.records), invalid: Number(r.invalid), negative: Number(r.negative) })) };
      if (!isReceiptComposition(body, filters)) throw new ReceiptReadError('Composición financiera incompatible con los períodos solicitados.', 502);
      return body;
    },
  });
}
