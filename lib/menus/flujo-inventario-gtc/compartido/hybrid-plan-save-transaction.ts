import { brotliCompressSync, constants } from 'node:zlib';
import { hybridStorageRowSql, hybridStorageColumns, HYBRID_STORAGE_LEVELS as LEVELS } from './hybrid-plan-storage-identity';
import { HYBRID_PLAN_LIMITS, HYBRID_PLAN_TABLES } from './hybrid-plan-persistence';
import { ANNUAL_PLAN_NUMBERS } from '../../flujo-inventario/compartido/inventory-annual-plan-store';
import { HYBRID_SAVE_LIMITS, saveAssert, saveDigest } from './hybrid-plan-save-transport';
import type { HybridPreparedPlan, HybridPlanDetailV1, HybridMonthlyRecord } from './hybrid-plan-persistence';
import type { HybridSaveHeads, HybridSaveLevel } from './hybrid-plan-save-transport';

const CHUNK_BYTES = 1024 * 1024;
const NUMBERS = [...new Set([...Object.values(ANNUAL_PLAN_NUMBERS), 'ROYALTY'] as const)];
const TEXT_PATHS = ['sourceLabel', 'salesOrigin', 'costOrigin', 'marginOrigin', 'receiptsOrigin',
  'hybrid.evidence.flow.provenance', 'hybrid.evidence.commercial.provenance'] as const;
interface CompactRow { level: HybridSaveLevel; month: number; gender: string | null; type: string | null;
  numbers: (number | null)[]; texts: number[]; detail: Record<string, unknown> }
export interface CompactHybridPlan { rows: CompactRow[]; texts: string[]; manifest: HybridPlanDetailV1['hybrid']['manifest']; archive: Buffer }
function parent(root: Record<string, unknown>, path: string) {
  const parts = path.split('.'); const key = parts.pop()!;
  let node = root; for (const part of parts) node = node[part] as Record<string, unknown>;
  return { node, key };
}
/** Factor repeated metadata out of the BigQuery request; the stored Stage 2 contract is unchanged. */
export function compactHybridPlan(plan: HybridPreparedPlan): CompactHybridPlan {
  const texts: string[] = [], dictionary = new Map<string, number>(), chunks = new Map<number, Buffer>();
  const manifest = JSON.parse(plan.tables.general[0].DETALLE_JSON).hybrid.manifest as CompactHybridPlan['manifest'];
  const rows: CompactRow[] = [];
  for (const level of LEVELS) for (const row of plan.tables[level]) {
    const detail = JSON.parse(row.DETALLE_JSON) as Record<string, unknown>;
    const hybrid = detail.hybrid as Record<string, unknown>;
    const chunk = hybrid.chunk as { index: number; data: string } | undefined;
    if (chunk) chunks.set(chunk.index, Buffer.from(chunk.data, 'base64'));
    delete hybrid.manifest; delete hybrid.chunk;
    const indexes = TEXT_PATHS.map(path => {
      const { node, key } = parent(detail, path), text = node[key];
      saveAssert(typeof text === 'string', 400, 'detail', 'Procedencia incompleta.'); delete node[key];
      let index = dictionary.get(text); if (index === undefined) { index = texts.length; texts.push(text); dictionary.set(text, index); }
      return index;
    });
    rows.push({ level, month: row.MES, gender: row.GENERO ?? null, type: row.TIPO ?? null,
      numbers: NUMBERS.map(column => row[column]), texts: indexes, detail });
  }
  const archive = Buffer.concat(Array.from({ length: manifest.archive.chunks }, (_, index) => {
    const part = chunks.get(index); saveAssert(part, 400, 'chunk', 'Archivo aplicado incompleto.'); return part;
  }));
  saveAssert(saveDigest(archive) === manifest.archive.compressedSha256, 400, 'chunk', 'Archivo aplicado modificado.');
  return { rows, texts, manifest, archive };
}
/** Offline inverse also checks that SQL reconstruction has no dependency on numeric formatting. */
export function expandCompactHybridPlan(compact: CompactHybridPlan): HybridPreparedPlan['tables'] {
  const tables: HybridPreparedPlan['tables'] = { general: [], gender: [], type: [] };
  const { context: c, save } = compact.manifest;
  for (const row of compact.rows) {
    const detail = structuredClone(row.detail);
    for (let i = 0; i < TEXT_PATHS.length; i++) { const { node, key } = parent(detail, TEXT_PATHS[i]); node[key] = compact.texts[row.texts[i]]; }
    const hybrid = detail.hybrid as Record<string, unknown>; hybrid.manifest = compact.manifest;
    if (row.level === 'general' && row.month <= compact.manifest.archive.chunks) hybrid.chunk = {
      index: row.month - 1, data: compact.archive.subarray((row.month - 1) * CHUNK_BYTES, row.month * CHUNK_BYTES).toString('base64'),
    };
    const record = { ANIO: c.year, MES: row.month, MARCA: c.brand, CLASE: c.className,
      ...Object.fromEntries(NUMBERS.map((column, i) => [column, row.numbers[i]])),
      DETALLE_JSON: JSON.stringify(detail), ID_GUARDADO: save.id, ACTUALIZADO_EN: save.updatedAt, ACTUALIZADO_POR: save.updatedBy,
      ...(row.level !== 'general' ? { GENERO: row.gender } : {}), ...(row.level === 'type' ? { TIPO: row.type } : {}),
    } as HybridMonthlyRecord;
    tables[row.level].push(record);
  }
  return tables;
}
const WHERE = 'ANIO = @year AND MARCA = @brand AND CLASE = @className';
function transactionSql() {
  const restored = `JSON_SET(PARSE_JSON(JSON_QUERY(j, '$.detail')), '$.hybrid.manifest', PARSE_JSON(@manifest), `
    + TEXT_PATHS.map((path, i) => `'$.${path}', JSON_VALUE_ARRAY(@texts)[OFFSET(CAST(JSON_VALUE(j, '$.texts[${i}]') AS INT64))]`).join(', ') + ')';
  const existing = LEVELS.map(level => `SELECT '${level}' AS level, MES, ID_GUARDADO, ACTUALIZADO_EN, ACTUALIZADO_POR, DETALLE_JSON,
${level==='general'?'CAST(NULL AS STRING)':'GENERO'} AS GENERO, ${level==='type'?'TIPO':'CAST(NULL AS STRING)'} AS TIPO,
LOWER(TO_HEX(SHA256(${hybridStorageRowSql(level)}))) AS row_hash
FROM \`${HYBRID_PLAN_TABLES[level]}\` AS t WHERE ${WHERE}`).join('\nUNION ALL\n');
  const expected = LEVELS.map(level => `SELECT '${level}' AS level, JSON_VALUE(@heads,'$.${level}.id') AS expected_id,
CAST(JSON_VALUE(@heads,'$.${level}.count') AS INT64) AS expected_count, TIMESTAMP(JSON_VALUE(@heads,'$.${level}.updatedAt')) AS expected_at,
JSON_VALUE(@heads,'$.${level}.contentHash') AS expected_hash`).join('\nUNION ALL\n');
  const eligible = `ASSERT (
WITH hybrid_existing AS (${existing}), expected AS (${expected}), incoming AS (
SELECT JSON_VALUE(j, '$.level') AS level, CAST(JSON_VALUE(j, '$.month') AS INT64) AS MES,
JSON_VALUE(j, '$.gender') AS GENERO, JSON_VALUE(j, '$.type') AS TIPO FROM UNNEST(JSON_QUERY_ARRAY(@rows)) AS j
), head_checks AS (
SELECT e.level, IF(e.expected_id IS NULL, COUNT(r.level)=0, COUNT(r.level)=e.expected_count
AND COUNTIF(r.ID_GUARDADO=e.expected_id AND r.ACTUALIZADO_EN=e.expected_at)=COUNT(r.level)) AS head_valid,
e.expected_id IS NULL OR e.expected_hash=LOWER(TO_HEX(SHA256(IFNULL(STRING_AGG(r.row_hash, '\\n' ORDER BY r.row_hash), '')))) AS content_valid
FROM expected e LEFT JOIN hybrid_existing r USING(level)
GROUP BY e.level,e.expected_id,e.expected_count,e.expected_hash
), heads AS (SELECT COUNTIF(head_valid IS NOT TRUE)=0 AS heads_valid, COUNTIF(content_valid IS NOT TRUE)=0 AS content_valid FROM head_checks),
current_plan AS (SELECT COUNT(*) AS records, COUNTIF(level='general') AS generals,COUNTIF(level='gender') AS genders,COUNTIF(level='type') AS types,
COUNT(DISTINCT ID_GUARDADO)=1 AND COUNT(DISTINCT ACTUALIZADO_EN)=1 AND COUNT(DISTINCT ACTUALIZADO_POR)=1
AND COUNT(DISTINCT JSON_QUERY(DETALLE_JSON,'$.hybrid.manifest'))=1 AS consistent,
COUNTIF(JSON_VALUE(DETALLE_JSON,'$.hybrid.manifest.format') IS DISTINCT FROM 'hybrid-applied-plan'
OR JSON_VALUE(DETALLE_JSON,'$.hybrid.manifest.save.identity.model') IS DISTINCT FROM 'hybrid') AS legacy_rows FROM hybrid_existing)
SELECT CASE WHEN (SELECT COUNTIF(level='general')!=12 OR COUNTIF(level='gender')=0 OR COUNTIF(level='type')=0 OR COUNT(*)!=@rowCount FROM incoming)
OR EXISTS(SELECT level,GENERO,TIPO FROM incoming GROUP BY level,GENERO,TIPO HAVING COUNT(*)!=12 OR COUNT(DISTINCT MES)!=12)
THEN ERROR('HYBRID_SAVE_INCOMPLETE')
WHEN EXISTS(SELECT 1 FROM incoming WHERE MES NOT BETWEEN 1 AND 12 OR level IS NULL OR level NOT IN ('general','gender','type'))
THEN ERROR('HYBRID_SAVE_INVALID')
WHEN NOT heads_valid THEN ERROR('HYBRID_SAVE_CONFLICT')
WHEN NOT content_valid THEN ERROR('HYBRID_SAVE_CONTENT_CONFLICT')
WHEN legacy_rows>0 THEN ERROR('HYBRID_LEGACY_PLAN_PROTECTED')
WHEN records>0 AND (generals!=12 OR genders=0 OR types=0 OR NOT consistent) THEN ERROR('HYBRID_SAVE_INCOMPATIBLE')
WHEN EXISTS(SELECT level,GENERO,TIPO FROM hybrid_existing GROUP BY level,GENERO,TIPO
HAVING COUNT(*)!=12 OR COUNT(DISTINCT MES)!=12 OR MIN(MES)!=1 OR MAX(MES)!=12) THEN ERROR('HYBRID_SAVE_INCOMPLETE')
ELSE TRUE END FROM heads CROSS JOIN current_plan) AS 'HYBRID_SAVE_CONFLICT';`;
  // ON FALSE replaces just this context in one statement per level, without a join.
  const mutate = LEVELS.map(level => {
    const table = HYBRID_PLAN_TABLES[level];
    const detail = level === 'general' ? `IF(month_number <= CAST(JSON_VALUE(@manifest, '$.archive.chunks') AS INT64),
JSON_SET(detail, '$.hybrid.chunk', JSON_OBJECT('index', month_number - 1,
'data', TO_BASE64(SUBSTR(@archive, (month_number - 1) * ${CHUNK_BYTES} + 1, ${CHUNK_BYTES})))), detail)` : 'detail';
    return `MERGE INTO \`${table}\`
USING (SELECT j, CAST(JSON_VALUE(j, '$.month') AS INT64) AS month_number, ${restored} AS detail
FROM UNNEST(JSON_QUERY_ARRAY(@rows)) AS j WHERE JSON_VALUE(j, '$.level') = '${level}') AS incoming
ON FALSE
WHEN NOT MATCHED BY SOURCE AND ${WHERE} THEN DELETE
WHEN NOT MATCHED BY TARGET THEN INSERT (${hybridStorageColumns(level).join(', ')})
VALUES (@year, month_number, @brand, @className,
${NUMBERS.map((_, i) => `CAST(JSON_VALUE(j, '$.numbers[${i}]') AS FLOAT64)`).join(', ')},
TO_JSON_STRING(${detail}), @saveId, TIMESTAMP(@savedAt), @author${level==='general'?'':", JSON_VALUE(j, '$.gender')"}${level==='type'?", JSON_VALUE(j, '$.type')":''});`;
  }).join('\n');
  // Read back only counts and the same content proofs used by the next replacement.
  const receipt = LEVELS.map(level => `SELECT '${level}' AS level, COUNT(*) AS n, MAX(detail_bytes) AS largest,
LOWER(TO_HEX(SHA256(STRING_AGG(row_hash, '\\n' ORDER BY row_hash)))) AS content_hash
FROM (SELECT BYTE_LENGTH(DETALLE_JSON) AS detail_bytes, LOWER(TO_HEX(SHA256(${hybridStorageRowSql(level)}))) AS row_hash
FROM \`${HYBRID_PLAN_TABLES[level]}\` AS t WHERE ${WHERE})`).join('\nUNION ALL\n');
  const byLevel = (field:string) => LEVELS.map(l=>`MAX(IF(level='${l}',${field},NULL)) AS ${l}`).join(', ');
  return `DECLARE saved_counts, saved_hashes STRING;
BEGIN
BEGIN TRANSACTION;
${eligible}
${mutate}
SET (saved_counts, saved_hashes) = (
WITH written AS (${receipt}), requested AS (
SELECT JSON_VALUE(j, '$.level') AS level, COUNT(*) AS n_requested FROM UNNEST(JSON_QUERY_ARRAY(@rows)) AS j GROUP BY level)
SELECT AS STRUCT CASE
WHEN COUNTIF(n IS DISTINCT FROM n_requested)>0 OR SUM(n)!=@rowCount THEN ERROR('HYBRID_SAVE_INCOMPLETE')
WHEN MAX(largest)>${HYBRID_SAVE_LIMITS.detailBytes} THEN ERROR('HYBRID_SAVE_INVALID')
ELSE TO_JSON_STRING(STRUCT(${byLevel('n')})) END, TO_JSON_STRING(STRUCT(${byLevel('content_hash')}))
FROM written FULL JOIN requested USING(level));
COMMIT TRANSACTION;
EXCEPTION WHEN ERROR THEN
ROLLBACK TRANSACTION;
RAISE;
END;
SELECT @saveId AS id, @savedAt AS updatedAt, @author AS updatedBy, saved_counts AS counts, saved_hashes AS hashes;`;
}
export const HYBRID_SAVE_TRANSACTION_SQL = transactionSql();
// Exact historical SQL identities only; existing jobs can still be followed without
// retaining or submitting obsolete transaction generators in the runtime.
export const HYBRID_PREVIOUS_SAVE_SQL_HASHES = ['ab88e5aed3c615d37ac0ec08c23d3e9786ae3e024ee0082d00427db26eebc930',
  'ef8352067a372e91343e6776a50e421ad5d12b94da9a0681ea9317c962087823',
  '2f902066eefaef61e390671de66aa23b3e8be6a9438fe3bd1ff8861bd788808d',
  '33c069b7ee53518c3a77cef30a733e5018ef3c1c4360676b3445364d252416ad',
  '3a0d74102e71582c280e3e0606624908cc044e5ef05f78b18a0c6938cbacbdc4'] as const;
interface Parameter { name: string; parameterType: { type: string }; parameterValue: { value: string } }
export interface HybridSaveJob {
  jobReference: { projectId: string; location: 'us-east4'; jobId: string };
  labels: { hybrid_digest: string; hybrid_digest_tail: string; hybrid_receipt?: string; hybrid_receipt_tail?: string };
  configuration: { query: { query: string; useLegacySql: false; parameterMode: 'NAMED'; useQueryCache: false;
    maximumBytesBilled: string; queryParameters: Parameter[] } };
}
export function validateHybridSaveHeads(value: HybridSaveHeads) {
  saveAssert(value && Object.keys(value).sort().join() === 'gender,general,type', 400, 'heads', 'Identificar las versiones de los tres niveles.');
  for (const level of LEVELS) {
    const head = value[level];
    saveAssert(head === null || head && Object.keys(head).sort().join() === 'contentHash,count,id,updatedAt'
      && typeof head.id === 'string' && /^[a-f0-9-]{36}$/i.test(head.id)
      && typeof head.contentHash === 'string' && /^[a-f0-9]{64}$/.test(head.contentHash)
      && Number.isSafeInteger(head.count) && head.count > 0 && head.count % 12 === 0
      && typeof head.updatedAt === 'string' && Number.isFinite(Date.parse(head.updatedAt)) && new Date(head.updatedAt).toISOString() === head.updatedAt,
    400, 'heads', 'Versi\u00f3n previa inv\u00e1lida.');
  }
}
export function prepareHybridSaveTransaction(plan: HybridPreparedPlan, expected: HybridSaveHeads,
  options: { projectId: string; maximumBytesBilled: string }, raw?: Buffer) {
  validateHybridSaveHeads(expected);
  saveAssert(/^[a-z][a-z0-9-]{4,61}[a-z0-9]$/.test(options.projectId)
    && /^[1-9][0-9]{0,18}$/.test(options.maximumBytesBilled), 400, 'job-options', 'Faltan proyecto y l\u00edmite expl\u00edcito de procesamiento.');
  const compact = compactHybridPlan(plan), { context, save } = compact.manifest;
  const fingerprint = saveDigest(JSON.stringify({ archive: compact.manifest.archive, rows: compact.rows,
    texts: compact.texts, expected, context, id: save.id, author: save.updatedBy, identity: save.identity }));
  // Keep the browser's gzip proof and idempotency key. Only the storage encoding may change.
  let { manifest, archive } = compact;
  const descriptor = manifest.archive;
  if (raw && descriptor.encoding === 'gzip-base64-graph-v1') {
    saveAssert(raw.length === descriptor.bytes && saveDigest(raw) === descriptor.sha256, 400, 'digest', 'Archivo de planificación incompatible.');
    const packed = brotliCompressSync(raw, { params: { [constants.BROTLI_PARAM_QUALITY]: 5 } });
    const encoding = 'brotli-base64-graph-v1';
    const extra = encoding.length - descriptor.encoding.length;
    if (packed.length < archive.length && plan.sizes.jsonBytes + extra * compact.rows.length <= HYBRID_PLAN_LIMITS.packageBytes
      && plan.sizes.largestDetailBytes + extra <= HYBRID_PLAN_LIMITS.detailBytes) {
      archive = packed;
      manifest = { ...manifest, archive: { ...descriptor, encoding, compressedBytes: archive.length,
        compressedSha256: saveDigest(archive), chunks: Math.ceil(archive.length / CHUNK_BYTES) } };
    }
  }
  const jobId = 'hybrid_save_' + saveDigest(JSON.stringify([context, save.id]));
  const values: [string, string, string][] = [
    ['year','INT64',String(context.year)], ['brand','STRING',context.brand], ['className','STRING',context.className],
    ['saveId','STRING',save.id], ['savedAt','STRING',save.updatedAt], ['author','STRING',save.updatedBy],
    ['rowCount','INT64',String(compact.rows.length)], ['heads','STRING',JSON.stringify(expected)],
    ['rows','STRING',JSON.stringify(compact.rows)], ['texts','STRING',JSON.stringify(compact.texts)],
    ['manifest','STRING',JSON.stringify(manifest)], ['archive','BYTES',archive.toString('base64')],
  ];
  const receiptDigest = saveDigest(JSON.stringify([save.id,save.updatedAt,save.updatedBy,compact.rows.length]));
  const job: HybridSaveJob = { jobReference: { projectId: options.projectId, location: 'us-east4', jobId },
    labels: { hybrid_digest: fingerprint.slice(0, 32), hybrid_digest_tail: fingerprint.slice(32),
      hybrid_receipt: receiptDigest.slice(0,32), hybrid_receipt_tail: receiptDigest.slice(32) }, configuration: { query: {
      query: HYBRID_SAVE_TRANSACTION_SQL, useLegacySql: false, parameterMode: 'NAMED', useQueryCache: false,
      maximumBytesBilled: options.maximumBytesBilled,
      queryParameters: values.map(([name, type, value]) => ({ name, parameterType: { type }, parameterValue: { value } })),
    } } };
  const requestBytes = Buffer.byteLength(JSON.stringify(job));
  saveAssert(requestBytes <= HYBRID_SAVE_LIMITS.jobBytes, 413, 'bigquery-size', 'El escenario no cabe en una solicitud segura de BigQuery.');
  return { job, fingerprint, requestBytes, compact };
}
