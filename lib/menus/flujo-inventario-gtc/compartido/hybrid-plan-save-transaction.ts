import { hybridStorageRowSql } from './hybrid-plan-storage-identity';
import { HYBRID_PLAN_TABLES } from './hybrid-plan-persistence';
import { ANNUAL_PLAN_NUMBERS } from '../../flujo-inventario/compartido/inventory-annual-plan-store';
import { HYBRID_SAVE_LIMITS, saveAssert, saveDigest } from './hybrid-plan-save-transport';
import type { HybridPreparedPlan, HybridPlanDetailV1, HybridMonthlyRecord } from './hybrid-plan-persistence';
import type { HybridSaveHeads, HybridSaveLevel } from './hybrid-plan-save-transport';

const LEVELS = ['general', 'gender', 'type'] as const;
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
const columns = (level: HybridSaveLevel) => ['ANIO', 'MES', 'MARCA', 'CLASE', ...NUMBERS, 'DETALLE_JSON',
  'ID_GUARDADO', 'ACTUALIZADO_EN', 'ACTUALIZADO_POR', ...(level !== 'general' ? ['GENERO'] : []), ...(level === 'type' ? ['TIPO'] : [])];
function transactionSql() {
  const restored = `JSON_SET(PARSE_JSON(JSON_QUERY(j, '$.detail')), '$.hybrid.manifest', PARSE_JSON(@manifest), `
    + TEXT_PATHS.map((path, i) => `'$.${path}', JSON_VALUE_ARRAY(@texts)[OFFSET(CAST(JSON_VALUE(j, '$.texts[${i}]') AS INT64))]`).join(', ') + ')';
  const prepared = `CREATE TEMP TABLE hybrid_staged AS
SELECT JSON_VALUE(j, '$.level') AS level, @year AS ANIO, CAST(JSON_VALUE(j, '$.month') AS INT64) AS MES,
@brand AS MARCA, @className AS CLASE, JSON_VALUE(j, '$.gender') AS GENERO, JSON_VALUE(j, '$.type') AS TIPO,
${NUMBERS.map((c, i) => `CAST(JSON_VALUE(j, '$.numbers[${i}]') AS FLOAT64) AS ${c}`).join(',\n')},
TO_JSON_STRING(CASE WHEN JSON_VALUE(j, '$.level') = 'general'
AND CAST(JSON_VALUE(j, '$.month') AS INT64) <= CAST(JSON_VALUE(@manifest, '$.archive.chunks') AS INT64)
THEN JSON_SET(${restored}, '$.hybrid.chunk', JSON_OBJECT('index', CAST(JSON_VALUE(j, '$.month') AS INT64) - 1,
'data', TO_BASE64(SUBSTR(@archive, (CAST(JSON_VALUE(j, '$.month') AS INT64) - 1) * ${CHUNK_BYTES} + 1, ${CHUNK_BYTES}))))
ELSE ${restored} END) AS DETALLE_JSON,
@saveId AS ID_GUARDADO, TIMESTAMP(@savedAt) AS ACTUALIZADO_EN, @author AS ACTUALIZADO_POR
FROM UNNEST(JSON_QUERY_ARRAY(@rows)) AS j;`;
  const same = LEVELS.map(level => {
    const cols = columns(level).join(', '), table = '`' + HYBRID_PLAN_TABLES[level] + '`';
    return `(NOT EXISTS(SELECT ${cols} FROM ${table} WHERE ${WHERE} EXCEPT DISTINCT SELECT ${cols} FROM hybrid_staged WHERE level='${level}')
AND NOT EXISTS(SELECT ${cols} FROM hybrid_staged WHERE level='${level}' EXCEPT DISTINCT SELECT ${cols} FROM ${table} WHERE ${WHERE})
AND (SELECT COUNT(*) FROM ${table} WHERE ${WHERE}) = (SELECT COUNT(*) FROM hybrid_staged WHERE level='${level}'))`;
  }).join(' AND\n');
  const cas = LEVELS.map(level => {
    const table = '`' + HYBRID_PLAN_TABLES[level] + '`';
    const digest = `(SELECT LOWER(TO_HEX(SHA256(IFNULL(STRING_AGG(row_hash, '\\n' ORDER BY row_hash), ''))))
FROM (SELECT LOWER(TO_HEX(SHA256(${hybridStorageRowSql(level)}))) AS row_hash FROM ${table} AS t WHERE ${WHERE}))`;
    return `ASSERT (SELECT IF(JSON_VALUE(@heads, '$.${level}.id') IS NULL, COUNT(*) = 0,
COUNT(*) = CAST(JSON_VALUE(@heads, '$.${level}.count') AS INT64)
AND COUNTIF(ID_GUARDADO = JSON_VALUE(@heads, '$.${level}.id')
AND ACTUALIZADO_EN = TIMESTAMP(JSON_VALUE(@heads, '$.${level}.updatedAt'))) = COUNT(*))
FROM ${table} WHERE ${WHERE}) AS 'HYBRID_SAVE_CONFLICT';
ASSERT JSON_VALUE(@heads, '$.${level}.id') IS NULL OR ${digest} = JSON_VALUE(@heads, '$.${level}.contentHash') AS 'HYBRID_SAVE_CONTENT_CONFLICT';`;
  }).join('\n');
  const existing = LEVELS.map(level => `SELECT '${level}' AS level, MES, ID_GUARDADO, ACTUALIZADO_EN, ACTUALIZADO_POR, DETALLE_JSON,
${level==='general'?'CAST(NULL AS STRING)':'GENERO'} AS GENERO, ${level==='type'?'TIPO':'CAST(NULL AS STRING)'} AS TIPO
FROM \`${HYBRID_PLAN_TABLES[level]}\` WHERE ${WHERE}`).join('\nUNION ALL\n');
  const eligible = `CREATE TEMP TABLE hybrid_existing AS ${existing};
ASSERT NOT EXISTS(SELECT 1 FROM hybrid_existing WHERE JSON_VALUE(DETALLE_JSON, '$.hybrid.manifest.format') IS DISTINCT FROM 'hybrid-applied-plan'
OR JSON_VALUE(DETALLE_JSON, '$.hybrid.manifest.save.identity.model') IS DISTINCT FROM 'hybrid') AS 'HYBRID_LEGACY_PLAN_PROTECTED';
IF EXISTS(SELECT 1 FROM hybrid_existing) THEN
ASSERT (SELECT COUNTIF(level='general')=12 AND COUNTIF(level='gender')>0 AND COUNTIF(level='type')>0
AND COUNT(DISTINCT ID_GUARDADO)=1 AND COUNT(DISTINCT ACTUALIZADO_EN)=1 AND COUNT(DISTINCT ACTUALIZADO_POR)=1
AND COUNT(DISTINCT JSON_QUERY(DETALLE_JSON,'$.hybrid.manifest'))=1 FROM hybrid_existing) AS 'HYBRID_SAVE_INCOMPATIBLE';
ASSERT NOT EXISTS(SELECT level, GENERO, TIPO FROM hybrid_existing GROUP BY level, GENERO, TIPO
HAVING COUNT(*) != 12 OR COUNT(DISTINCT MES) != 12 OR MIN(MES) != 1 OR MAX(MES) != 12) AS 'HYBRID_SAVE_INCOMPLETE';
END IF;`;
  const mutate = LEVELS.map(level => {
    const table = '`' + HYBRID_PLAN_TABLES[level] + '`', cols = columns(level).join(', ');
    return `DELETE FROM ${table} WHERE ${WHERE};
INSERT INTO ${table} (${cols}) SELECT ${cols} FROM hybrid_staged WHERE level='${level}';
ASSERT (SELECT COUNT(*) FROM ${table} WHERE ${WHERE}) = (SELECT COUNT(*) FROM hybrid_staged WHERE level='${level}') AS 'HYBRID_SAVE_INCOMPLETE';`;
  }).join('\n');
  return `-- Coordinated current plan only. Real execution remains disabled by the endpoint/backend gates.
DECLARE reused BOOL DEFAULT FALSE;
BEGIN
BEGIN TRANSACTION;
${prepared}
ASSERT (SELECT COUNT(*) FROM hybrid_staged WHERE level='general') = 12 AS 'HYBRID_SAVE_INCOMPLETE';
ASSERT (SELECT COUNT(*) FROM hybrid_staged) = @rowCount AS 'HYBRID_SAVE_INCOMPLETE';
ASSERT NOT EXISTS(SELECT level, GENERO, TIPO FROM hybrid_staged GROUP BY level, GENERO, TIPO HAVING COUNT(*) != 12 OR COUNT(DISTINCT MES) != 12) AS 'HYBRID_SAVE_INCOMPLETE';
ASSERT NOT EXISTS(SELECT 1 FROM hybrid_staged WHERE MES NOT BETWEEN 1 AND 12 OR BYTE_LENGTH(DETALLE_JSON) > ${HYBRID_SAVE_LIMITS.detailBytes}) AS 'HYBRID_SAVE_INVALID';
SET reused = ${same};
IF NOT reused THEN
${cas}
${eligible}
${mutate}
END IF;
COMMIT TRANSACTION;
EXCEPTION WHEN ERROR THEN
ROLLBACK TRANSACTION;
RAISE;
END;
SELECT @saveId AS id, @savedAt AS updatedAt, @author AS updatedBy, reused AS reused, TO_JSON_STRING(STRUCT((SELECT COUNT(*) FROM hybrid_staged WHERE level='general') AS general,
(SELECT COUNT(*) FROM hybrid_staged WHERE level='gender') AS gender,(SELECT COUNT(*) FROM hybrid_staged WHERE level='type') AS type)) AS counts;`;
}
export const HYBRID_SAVE_TRANSACTION_SQL = transactionSql();
interface Parameter { name: string; parameterType: { type: string }; parameterValue: { value: string } }
export interface HybridSaveJob {
  jobReference: { projectId: string; location: 'us-east4'; jobId: string };
  labels: { hybrid_digest: string; hybrid_digest_tail: string };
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
  options: { projectId: string; maximumBytesBilled: string }) {
  validateHybridSaveHeads(expected);
  saveAssert(/^[a-z][a-z0-9-]{4,61}[a-z0-9]$/.test(options.projectId)
    && /^[1-9][0-9]{0,18}$/.test(options.maximumBytesBilled), 400, 'job-options', 'Faltan proyecto y l\u00edmite expl\u00edcito de procesamiento.');
  const compact = compactHybridPlan(plan), { context, save } = compact.manifest;
  const fingerprint = saveDigest(JSON.stringify({ archive: compact.manifest.archive, rows: compact.rows,
    texts: compact.texts, expected, context, id: save.id, author: save.updatedBy, identity: save.identity }));
  const jobId = 'hybrid_save_' + saveDigest(JSON.stringify([context, save.id]));
  const values: [string, string, string][] = [
    ['year','INT64',String(context.year)], ['brand','STRING',context.brand], ['className','STRING',context.className],
    ['saveId','STRING',save.id], ['savedAt','STRING',save.updatedAt], ['author','STRING',save.updatedBy],
    ['rowCount','INT64',String(compact.rows.length)], ['heads','STRING',JSON.stringify(expected)],
    ['rows','STRING',JSON.stringify(compact.rows)], ['texts','STRING',JSON.stringify(compact.texts)],
    ['manifest','STRING',JSON.stringify(compact.manifest)], ['archive','BYTES',compact.archive.toString('base64')],
  ];
  const job: HybridSaveJob = { jobReference: { projectId: options.projectId, location: 'us-east4', jobId },
    labels: { hybrid_digest: fingerprint.slice(0, 32), hybrid_digest_tail: fingerprint.slice(32) }, configuration: { query: {
      query: HYBRID_SAVE_TRANSACTION_SQL, useLegacySql: false, parameterMode: 'NAMED', useQueryCache: false,
      maximumBytesBilled: options.maximumBytesBilled,
      queryParameters: values.map(([name, type, value]) => ({ name, parameterType: { type }, parameterValue: { value } })),
    } } };
  const requestBytes = Buffer.byteLength(JSON.stringify(job));
  saveAssert(requestBytes <= HYBRID_SAVE_LIMITS.jobBytes, 413, 'bigquery-size', 'El escenario no cabe en una solicitud segura de BigQuery.');
  return { job, fingerprint, requestBytes, compact };
}
