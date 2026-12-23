import { saveAuditParams, saveAuditSql } from '../../../compartido/save-audit';
import type { SaveActor } from '../../../compartido/save-audit';
import { randomUUID } from 'node:crypto';
import type { BigQuery } from '@google-cloud/bigquery';
import type { AnnualPlanFilters } from './inventory-annual-plan';
import { ANNUAL_PLAN_NUMBERS, ANNUAL_PLAN_SCHEMA } from './inventory-annual-plan-store';
import { ANNUAL_PLAN_VERSION_TABLE, ANNUAL_VERSION_COLLECTION_TABLE, confirmedAnnualVersion, parseAnnualVersionId, validateVersionDescription, validateVersionMonths } from './inventory-annual-plan-version';
import type { AnnualPlanVersion, AnnualPlanVersionSummary } from './inventory-annual-plan-version';

export const ANNUAL_VERSION_NUMBERS = { ...ANNUAL_PLAN_NUMBERS,
  accountingMarginAmount: 'MARGEN_CONTABLE_MM_CLP', accountingMarginPct: 'MARGEN_CONTABLE_PCT' } as const;
export const ANNUAL_PLAN_VERSION_SCHEMA = [
  ...ANNUAL_PLAN_SCHEMA.filter(field => !['ID_GUARDADO', 'ACTUALIZADO_EN', 'ACTUALIZADO_POR'].includes(field.name)),
  { name: 'MARGEN_CONTABLE_MM_CLP', type: 'FLOAT', mode: 'NULLABLE' },
  { name: 'MARGEN_CONTABLE_PCT', type: 'FLOAT', mode: 'NULLABLE' },
  { name: 'ID_VERSION', type: 'STRING', mode: 'REQUIRED', description: 'UUID compartido por los 12 meses de la versión.' },
  { name: 'CREADO_EN', type: 'TIMESTAMP', mode: 'REQUIRED' },
  { name: 'CREADO_POR', type: 'STRING', mode: 'REQUIRED', description: 'Correo del usuario autenticado; asignado por el servidor.' },
  { name: 'DESCRIPCION', type: 'STRING', mode: 'REQUIRED' },
];
const table = '`' + ANNUAL_PLAN_VERSION_TABLE + '`';
const collectionTable = '`' + ANNUAL_VERSION_COLLECTION_TABLE + '`';
const where = 'ANIO = @year AND MARCA = @brand AND CLASE = @className';
const timestamp = (raw: unknown) => typeof raw === 'string' ? raw : (raw as { value?: string })?.value;
function summary(row: Record<string, unknown>, filters: AnnualPlanFilters): AnnualPlanVersionSummary {
  const createdAt = timestamp(row.CREADO_EN);
  if (typeof row.ID_VERSION !== 'string' || !row.ID_VERSION || !createdAt || !Number.isFinite(Date.parse(createdAt))
    || typeof row.CREADO_POR !== 'string' || !row.CREADO_POR.trim() || Number(row.MESES) !== 12
    || Number(row.MESES_DISTINTOS) !== 12 || Number(row.MES_MIN) !== 1 || Number(row.MES_MAX) !== 12
    || Number(row.METADATOS_DISTINTOS) !== 1) throw new Error('La versión anual guardada está incompleta o es inconsistente.');
  return { ...filters, id: row.ID_VERSION, createdAt, createdBy: row.CREADO_POR, description: validateVersionDescription(row.DESCRIPCION) };
}

export function createAnnualPlanVersionStore(client: Pick<BigQuery, 'query'>, location = 'us-east4') {
  const options = { location, maximumBytesBilled: '1000000000', useQueryCache: false };
  async function list(filters: AnnualPlanFilters): Promise<AnnualPlanVersionSummary[]> {
    const [rows] = await client.query({ ...options, params: { ...filters }, query: `
      SELECT ID_VERSION, ANY_VALUE(CREADO_EN) AS CREADO_EN, ANY_VALUE(CREADO_POR) AS CREADO_POR,
        ANY_VALUE(DESCRIPCION) AS DESCRIPCION, COUNT(*) AS MESES, COUNT(DISTINCT MES) AS MESES_DISTINTOS,
        MIN(MES) AS MES_MIN, MAX(MES) AS MES_MAX,
        COUNT(DISTINCT TO_JSON_STRING(STRUCT(CREADO_EN, CREADO_POR, DESCRIPCION))) AS METADATOS_DISTINTOS
      FROM ${table} WHERE ${where} GROUP BY ID_VERSION ORDER BY CREADO_EN DESC, ID_VERSION DESC
    ` }) as unknown as [Record<string, unknown>[]];
    return rows.map(row => summary(row, filters));
  }
  async function read(filters: AnnualPlanFilters, rawId: unknown): Promise<AnnualPlanVersion | null> {
    const id = parseAnnualVersionId(rawId);
    const [rows] = await client.query({ ...options, params: { ...filters, id },
      query: `SELECT * FROM ${table} WHERE ${where} AND ID_VERSION = @id ORDER BY MES LIMIT 13`,
    }) as unknown as [Record<string, unknown>[]];
    if (!rows.length) return null;
    const first = rows[0], createdAt = timestamp(first.CREADO_EN);
    if (rows.some(row => row.ID_VERSION !== id || row.MARCA !== filters.brand || row.CLASE !== filters.className
      || Number(row.ANIO) !== filters.year || timestamp(row.CREADO_EN) !== createdAt
      || row.CREADO_POR !== first.CREADO_POR || row.DESCRIPCION !== first.DESCRIPCION)) {
      throw new Error('Los registros de la versión son inconsistentes con los filtros.');
    }
    return confirmedAnnualVersion({ ...filters, id, createdAt, createdBy: first.CREADO_POR, description: first.DESCRIPCION,
      months: rows.map(row => {
        const detail = JSON.parse(String(row.DETALLE_JSON));
        return { ...detail, year: Number(row.ANIO), month: Number(row.MES),
          ...Object.fromEntries(Object.entries(ANNUAL_VERSION_NUMBERS).map(([key, column]) => [key,
            row[column] == null ? key === 'royalty' ? detail.royalty ?? null : null : Number(row[column])])),
        };
      }),
    }, filters);
  }
  async function save(filters: AnnualPlanFilters, raw: unknown, rawDescription: unknown, actor: SaveActor): Promise<AnnualPlanVersion> {
    const months = validateVersionMonths(raw, filters.year);
    const description = validateVersionDescription(rawDescription);
    const createdBy = actor.email;
    if (!createdBy.trim()) throw new Error('No se pudo identificar al autor de la versión.');
    const id = randomUUID(), createdAt = new Date().toISOString();
    const audit = saveAuditParams(actor, randomUUID(), id);
    const numbers = Object.entries(ANNUAL_VERSION_NUMBERS);
    const rowsJson = JSON.stringify(months.map(({ year: _year, month, ...detail }) => ({ month, ...detail,
      detail: JSON.stringify({ phase: detail.phase, readOnly: detail.readOnly, sourceLabel: detail.sourceLabel,
        salesOrigin: detail.salesOrigin, receiptsOrigin: detail.receiptsOrigin, marginOrigin: detail.marginOrigin,
        costOrigin: detail.costOrigin, businessDetails: detail.businessDetails, receiptCollectionDetails: detail.receiptCollectionDetails, royalty: detail.royalty, royaltyOverride: detail.royaltyOverride, missing: detail.missing }),
    })));
    // Both inserts and the audit share one transaction; every previous version remains intact.
    await client.query({ ...options, params: { ...filters, ...audit, rowsJson, id, createdAt, createdBy, description }, query: `
      BEGIN TRANSACTION;
      INSERT INTO ${table} (ANIO, MES, MARCA, CLASE, ${numbers.map(([, column]) => column).join(', ')},
        DETALLE_JSON, ID_VERSION, CREADO_EN, CREADO_POR, DESCRIPCION)
      SELECT @year, CAST(JSON_VALUE(row, '$.month') AS INT64), @brand, @className,
        ${numbers.map(([key]) => `CAST(JSON_VALUE(row, '$.${key}') AS FLOAT64)`).join(', ')},
        JSON_VALUE(row, '$.detail'), @id, TIMESTAMP(@createdAt), @createdBy, @description
      FROM UNNEST(JSON_QUERY_ARRAY(@rowsJson)) AS row;
      INSERT INTO ${collectionTable} (ANIO, MES, MARCA, CLASE, COLECCION, INGRESO_MM_CLP, FUENTES, ID_VERSION, CREADO_EN, CREADO_POR)
      SELECT @year, CAST(JSON_VALUE(row, '$.month') AS INT64), @brand, @className,
        JSON_VALUE(collection, '$.collection'), CAST(JSON_VALUE(collection, '$.value') AS FLOAT64),
        ARRAY(SELECT JSON_VALUE(source) FROM UNNEST(JSON_QUERY_ARRAY(collection, '$.sources')) AS source),
        @id, TIMESTAMP(@createdAt), @createdBy
      FROM UNNEST(JSON_QUERY_ARRAY(@rowsJson)) AS row,
        UNNEST(IFNULL(JSON_QUERY_ARRAY(row, '$.receiptCollectionDetails'), [])) AS collection;
      ${saveAuditSql('GUARDAR_VERSION', 'FLUJO_INVENTARIO', '/api/inventory-annual-plan-versions', ANNUAL_PLAN_VERSION_TABLE,
        'CAST(NULL AS JSON)', `TO_JSON(STRUCT(@year AS anio, @brand AS marca, @className AS clase, @description AS descripcion, PARSE_JSON(@rowsJson, wide_number_mode => 'round') AS meses))`)}
      COMMIT TRANSACTION;
    ` });
    return { ...filters, id, createdAt, createdBy, description, months };
  }
  return { list, read, save };
}
