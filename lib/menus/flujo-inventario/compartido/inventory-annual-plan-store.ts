import { saveAuditParams, saveAuditSql } from '../../../compartido/save-audit';
import type { SaveActor } from '../../../compartido/save-audit';
import { randomUUID } from 'node:crypto';
import type { BigQuery } from '@google-cloud/bigquery';
import { ANNUAL_PLAN_TABLE, ANNUAL_RECEIPT_COLLECTION_TABLE, validateAnnualPlanMonths } from './inventory-annual-plan';
import type { AnnualInventoryPlan, AnnualPlanFilters } from './inventory-annual-plan';

// Numeric columns are the actual unrounded sheet values in MM CLP (percentages/days excepted).
export const ANNUAL_PLAN_NUMBERS = {
  opening: 'STOCK_INICIAL', sales: 'VENTA_NETA', margin: 'MARGEN_PCT', receipts: 'INGRESOS_PREVISTOS',
  adjustments: 'AJUSTES_PREVISTOS', cost: 'SALIDAS_COSTO', closing: 'STOCK_FINAL',
  previousYearSales: 'VENTA_REFERENCIA_ANTERIOR', variation: 'VARIACION_PCT', inventoryDays: 'DIAS_INVENTARIO',
  coverageDays: 'DIAS_COBERTURA', gmroi: 'GMROI', royalty: 'ROYALTY',
} as const;
export const ANNUAL_PLAN_SCHEMA = [
  { name: 'ANIO', type: 'INTEGER', mode: 'REQUIRED' }, { name: 'MES', type: 'INTEGER', mode: 'REQUIRED' },
  { name: 'MARCA', type: 'STRING', mode: 'REQUIRED' }, { name: 'CLASE', type: 'STRING', mode: 'REQUIRED' },
  ...Object.entries(ANNUAL_PLAN_NUMBERS).map(([key, name]) => ({ name, type: 'FLOAT', mode: 'NULLABLE',
    description: key === 'royalty' ? 'Royalty de la hoja mensual expresado como porcentaje con signo; NULL pendiente.' : key === 'margin' || key === 'variation' ? 'Porcentaje; se conservan márgenes derivados fuera de 0-100.' : key === 'inventoryDays' ? 'Días Financieros de Hoja mensual, acumulados enero-mes.' : key === 'coverageDays' ? 'Stock final / (salidas a costo de los 12 meses siguientes / 360); NULL si faltan datos o no es calculable.' : key === 'gmroi' ? 'Margen contable anualizado / stock final promedio, acumulados enero-mes; veces; NULL si faltan datos o no es calculable.' : 'MM CLP; NULL representa un valor pendiente.' })),
  { name: 'DETALLE_JSON', type: 'STRING', mode: 'REQUIRED', description: 'Fase, procedencia, solo lectura y motivos de valores pendientes.' },
  { name: 'ID_GUARDADO', type: 'STRING', mode: 'REQUIRED' },
  { name: 'ACTUALIZADO_EN', type: 'TIMESTAMP', mode: 'REQUIRED' },
  { name: 'ACTUALIZADO_POR', type: 'STRING', mode: 'REQUIRED' },
];
const table = '`' + ANNUAL_PLAN_TABLE + '`';
const collectionTable = '`' + ANNUAL_RECEIPT_COLLECTION_TABLE + '`';
const where = 'ANIO = @year AND MARCA = @brand AND CLASE = @className';
export class AnnualPlanConflictError extends Error {}

export function createAnnualPlanStore(client: Pick<BigQuery, 'query'>, location = 'us-east4') {
  const options = { location, maximumBytesBilled: '1000000000' };
  async function read(filters: AnnualPlanFilters): Promise<AnnualInventoryPlan | null> {
    let rows: Record<string, unknown>[];
    try {
      [rows] = await client.query({ ...options, useQueryCache: false,
        query: `SELECT * FROM ${table} WHERE ${where} ORDER BY MES LIMIT 13`, params: { ...filters } }) as unknown as [Record<string, unknown>[]];
    } catch (error) {
      // Deployments that have not created this table yet retain the original calculation.
      if ((error as { code?: number }).code === 404) return null;
      throw error;
    }
    if (!rows.length) return null;
    return decodePlan(rows, filters);
  }

  async function readBrand({ brand, years }: { brand: string; years: number[] }): Promise<AnnualInventoryPlan[]> {
    let rows: Record<string, unknown>[];
    try {
      [rows] = await client.query({ ...options, useQueryCache: false,
        query: `SELECT * FROM ${table} WHERE MARCA = @brand AND ANIO IN UNNEST(@years) ORDER BY ANIO, CLASE, MES`,
        params: { brand, years }, types: { years: ['INT64'] } }) as unknown as [Record<string, unknown>[]];
    } catch (error) {
      if ((error as { code?: number }).code === 404) return [];
      throw error;
    }
    const groups = new Map<string, Record<string, unknown>[]>();
    for (const row of rows) {
      const key = JSON.stringify([row.ANIO, row.CLASE]);
      groups.set(key, [...groups.get(key) ?? [], row]);
    }
    return [...groups.values()].map(group => {
      const year = Number(group[0].ANIO), className = group[0].CLASE;
      if (!years.includes(year) || typeof className !== 'string' || !className || className.startsWith('__')) {
        throw new Error('El consolidado contiene un plan incompatible con los filtros.');
      }
      return decodePlan(group, { brand, year, className });
    });
  }

  function decodePlan(rows: Record<string, unknown>[], filters: AnnualPlanFilters): AnnualInventoryPlan {
    const first = rows[0];
    const timestamp = (value: unknown) => typeof value === 'string' ? value : (value as { value?: string })?.value;
    const updatedAt = timestamp(first.ACTUALIZADO_EN);
    if (!updatedAt || !Number.isFinite(Date.parse(updatedAt)) || typeof first.ID_GUARDADO !== 'string'
      || typeof first.ACTUALIZADO_POR !== 'string' || rows.some(row => row.ID_GUARDADO !== first.ID_GUARDADO
        || timestamp(row.ACTUALIZADO_EN) !== updatedAt || row.ACTUALIZADO_POR !== first.ACTUALIZADO_POR
        || row.MARCA !== filters.brand || row.CLASE !== filters.className || Number(row.ANIO) !== filters.year)) {
      throw new Error('El plan anual guardado es inconsistente.');
    }
    const months = validateAnnualPlanMonths(rows.map(row => ({
      ...JSON.parse(String(row.DETALLE_JSON)), year: Number(row.ANIO), month: Number(row.MES),
      ...Object.fromEntries(Object.entries(ANNUAL_PLAN_NUMBERS).map(([key, column]) => [key, row[column] == null ? null : Number(row[column])])),
    })), filters.year);
    return { ...filters, id: first.ID_GUARDADO, updatedAt, updatedBy: first.ACTUALIZADO_POR, months };
  }

  async function save(filters: AnnualPlanFilters, raw: unknown, actor: SaveActor, expectedId: string | null): Promise<AnnualInventoryPlan> {
    const months = validateAnnualPlanMonths(raw, filters.year);
    const id = randomUUID(), updatedAt = new Date().toISOString(), updatedBy = actor.email;
    const audit = saveAuditParams(actor, randomUUID(), id);
    const numbers = Object.entries(ANNUAL_PLAN_NUMBERS);
    const rowsJson = JSON.stringify(months.map(({ year: _year, month, ...detail }) => ({ month, ...detail,
      detail: JSON.stringify({ phase: detail.phase, readOnly: detail.readOnly, sourceLabel: detail.sourceLabel,
        salesOrigin: detail.salesOrigin, receiptsOrigin: detail.receiptsOrigin, marginOrigin: detail.marginOrigin, costOrigin: detail.costOrigin,
        businessDetails: detail.businessDetails, receiptCollectionDetails: detail.receiptCollectionDetails, royaltyOverride: detail.royaltyOverride, missing: detail.missing }),
    })));
    try {
      await client.query({ ...options, query: `
        BEGIN TRANSACTION;
        ASSERT (SELECT IF(@expectedId = '', COUNT(*) = 0, COUNT(*) = 12 AND COUNTIF(ID_GUARDADO = @expectedId) = 12)
          FROM ${table} WHERE ${where}) AS 'ANNUAL_PLAN_CONFLICT';
        ${saveAuditSql('GUARDAR_PLAN_ANUAL', 'FLUJO_INVENTARIO', '/api/inventory-annual-plan', ANNUAL_PLAN_TABLE,
          `(SELECT TO_JSON(ARRAY(SELECT AS STRUCT * FROM ${table} WHERE ${where} ORDER BY MES)))`,
          `TO_JSON(STRUCT(@year AS anio, @brand AS marca, @className AS clase, PARSE_JSON(@rowsJson, wide_number_mode => 'round') AS meses))`)}
        DELETE FROM ${table} WHERE ${where};
        DELETE FROM ${collectionTable} WHERE ${where};
        INSERT INTO ${table} (ANIO, MES, MARCA, CLASE, ${numbers.map(([, col]) => col).join(', ')},
          DETALLE_JSON, ID_GUARDADO, ACTUALIZADO_EN, ACTUALIZADO_POR)
        SELECT @year, CAST(JSON_VALUE(row, '$.month') AS INT64), @brand, @className,
          ${numbers.map(([key]) => `CAST(JSON_VALUE(row, '$.${key}') AS FLOAT64)`).join(', ')},
          JSON_VALUE(row, '$.detail'), @id, TIMESTAMP(@updatedAt), @updatedBy
        FROM UNNEST(JSON_QUERY_ARRAY(@rowsJson)) AS row;
        INSERT INTO ${collectionTable} (ANIO, MES, MARCA, CLASE, COLECCION, INGRESO_MM_CLP, FUENTES, ID_GUARDADO, ACTUALIZADO_EN, ACTUALIZADO_POR)
        SELECT @year, CAST(JSON_VALUE(row, '$.month') AS INT64), @brand, @className,
          JSON_VALUE(collection, '$.collection'), CAST(JSON_VALUE(collection, '$.value') AS FLOAT64),
          ARRAY(SELECT JSON_VALUE(source) FROM UNNEST(JSON_QUERY_ARRAY(collection, '$.sources')) AS source),
          @id, TIMESTAMP(@updatedAt), @updatedBy
        FROM UNNEST(JSON_QUERY_ARRAY(@rowsJson)) AS row,
          UNNEST(IFNULL(JSON_QUERY_ARRAY(row, '$.receiptCollectionDetails'), [])) AS collection;
        COMMIT TRANSACTION;
      `, params: { ...filters, ...audit, rowsJson, id, updatedAt, updatedBy, expectedId: expectedId ?? '' } });
    } catch (error) {
      if (/ANNUAL_PLAN_CONFLICT|concurrent update|concurrent transaction/i.test(error instanceof Error ? error.message : String(error))) {
        throw new AnnualPlanConflictError('Otro usuario cambió este plan. Recarga el plan guardado antes de volver a guardar.');
      }
      throw error;
    }
    return { ...filters, id, updatedAt, updatedBy, months };
  }
  return { read, readBrand, save };
}
