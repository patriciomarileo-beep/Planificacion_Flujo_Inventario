import type { BrandBudgetSource } from '../../../../../lib/menus/flujo-inventario/compartido/inventory-brand-plan';
import { TOTAL_BRAND_VALUE } from '../../../../../lib/menus/flujo-inventario/compartido/inventory-brand-plan';
import type { BigQuery } from '@google-cloud/bigquery';
import { buildInventoryBudget, selectBudgetSnapshot, TOOLBOX_SCENARIO } from '../../../../../lib/menus/flujo-inventario/compartido/inventory-budget';
import type { BudgetQueryRow, BudgetSnapshot, BudgetSnapshotRow, InventoryBudget } from '../../../../../lib/menus/flujo-inventario/compartido/inventory-budget';

export const BUDGET_TABLE = 'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_CONSOLIDADA_TOOLBOX_CL';
export const MAX_BUDGET_BYTES = 200_000_000;
export const BUDGET_CACHE_MS = 5 * 60_000;

export const SNAPSHOT_QUERY = `
  SELECT CURRENT_TIMESTAMP() AS snapshotTime, ANO AS year, ORIGEN_DATO AS origin,
    FECHA_EJECUCION AS executionDate,
    ARRAY_AGG(DISTINCT NEGOCIO_DETALLE IGNORE NULLS) AS businesses
  FROM \`${BUDGET_TABLE}\`
  WHERE ANO_2 = @scenario
  GROUP BY ANO, ORIGEN_DATO, FECHA_EJECUCION
`;

export const MONTHLY_BUDGET_QUERY = `
  SELECT MES AS month, COUNT(*) AS records,
    COUNTIF(VENTA_NETA IS NULL) AS nullRecords,
    COUNTIF(VENTA_NETA = 0) AS zeroRecords,
    COUNTIF(VENTA_NETA < 0) AS negativeRecords,
    SUM(VENTA_NETA) / 1000000 AS sales,
    SUM(VENTA_COSTO) / 1000000 AS costSigned,
    COUNTIF(VENTA_COSTO IS NULL) AS nullCostRecords,
    COUNTIF(VENTA_COSTO > 0) AS positiveCostRecords
  FROM \`${BUDGET_TABLE}\` FOR SYSTEM_TIME AS OF TIMESTAMP(@snapshotTime)
  WHERE ANO_2 = @scenario AND FECHA_EJECUCION = DATE(@executionDate)
    AND UPPER(TRIM(MARCA)) = @brand AND UPPER(TRIM(CLASE)) = @className
    AND MES BETWEEN 1 AND 12
  GROUP BY MES ORDER BY MES
`;

export const MONTHLY_BRAND_BUDGET_QUERY = MONTHLY_BUDGET_QUERY
  .replace('SELECT MES AS month', 'SELECT UPPER(TRIM(CLASE)) AS className, MES AS month')
  .replace(' AND UPPER(TRIM(CLASE)) = @className', " AND COALESCE(UPPER(TRIM(CLASE)), '') NOT IN ('SERVICIOS', 'UNIFORMES')")
  .replace('GROUP BY MES ORDER BY MES', 'GROUP BY className, MES ORDER BY className, MES');

export const MONTHLY_ALL_CLASSES_BUDGET_QUERY = MONTHLY_BUDGET_QUERY
  .replace(' AND UPPER(TRIM(CLASE)) = @className', " AND COALESCE(UPPER(TRIM(CLASE)), '') NOT IN ('SERVICIOS', 'UNIFORMES')");

export class BudgetReadError extends Error {
  public status: number;
  constructor(message: string, status: number) { super(message); this.status = status; }
}

interface ReadMetrics { estimated: number; processed: number; billed: number }
interface SnapshotCache { value: BudgetSnapshot | null; expires: number; metrics: ReadMetrics }

export function createBudgetReader(bigquery: BigQuery, location: string, now = Date.now) {
  let snapshotCache: SnapshotCache | null = null;
  let snapshotRequest: Promise<SnapshotCache> | null = null;
  const cache = new Map<string, { expires: number; value: InventoryBudget }>();
  const requests = new Map<string, Promise<InventoryBudget>>();

  const brandCache = new Map<string, { expires: number; value: BrandBudgetSource }>();
  const brandRequests = new Map<string, Promise<BrandBudgetSource>>();

  async function select<T>(query: string, params: Record<string, string>) {
    const options = { query, params, location, maximumBytesBilled: String(MAX_BUDGET_BYTES) };
    const [dry] = await bigquery.createQueryJob({ ...options, dryRun: true });
    const estimated = Number(dry.metadata.statistics?.totalBytesProcessed);
    if (!Number.isFinite(estimated) || estimated > MAX_BUDGET_BYTES) {
      throw new BudgetReadError('La lectura de Toolbox excede el límite de 200 MB. No se ejecutó la consulta.', 413);
    }
    const [job] = await bigquery.createQueryJob(options);
    const [rows] = await job.getQueryResults();
    const [metadata] = await job.getMetadata();
    return { rows: rows as T[], metrics: { estimated,
      processed: Number(metadata.statistics?.query?.totalBytesProcessed ?? metadata.statistics?.totalBytesProcessed ?? 0),
      billed: Number(metadata.statistics?.query?.totalBytesBilled ?? 0) } };
  }

  async function snapshot() {
    if (snapshotCache && snapshotCache.expires > now()) return snapshotCache;
    if (snapshotRequest) return snapshotRequest;
    snapshotRequest = (async () => {
      const result = await select<BudgetSnapshotRow>(SNAPSHOT_QUERY, { scenario: TOOLBOX_SCENARIO });
      let value: BudgetSnapshot | null;
      try { value = selectBudgetSnapshot(result.rows); }
      catch { throw new BudgetReadError('No se pudo validar el año, origen o fecha del estimado 2027_E. No se consultaron sus importes.', 409); }
      const entry = { value, expires: now() + BUDGET_CACHE_MS, metrics: result.metrics };
      snapshotCache = entry;
      return entry;
    })();
    try { return await snapshotRequest; } finally { snapshotRequest = null; }
  }

  async function readBudget(brand: string, className: string): Promise<InventoryBudget> {
    const selected = await snapshot();
    const key = JSON.stringify([brand, className, selected.value?.snapshotTime ?? null]);
    const saved = cache.get(key);
    if (saved && saved.expires > now()) return structuredClone(saved.value);
    if (requests.has(key)) return structuredClone(await requests.get(key)!);
    const request = (async () => {
      // Year and origin are checked for every mapping at this execution date by selectBudgetSnapshot.
      const allClasses = className === TOTAL_BRAND_VALUE;
      const query = allClasses ? MONTHLY_ALL_CLASSES_BUDGET_QUERY : MONTHLY_BUDGET_QUERY;
      const result = selected.value ? await select<BudgetQueryRow>(query, {
        scenario: TOOLBOX_SCENARIO, snapshotTime: selected.value.snapshotTime,
        executionDate: selected.value.executionDate, brand, ...(allClasses ? {} : { className }),
      }) : null;
      const body = buildInventoryBudget(brand, className, selected.value, result?.rows ?? []);
      body.estimatedBytes = selected.metrics.estimated + (result?.metrics.estimated ?? 0);
      body.processedBytes = selected.metrics.processed + (result?.metrics.processed ?? 0);
      body.billedBytes = selected.metrics.billed + (result?.metrics.billed ?? 0);
      for (const [entryKey, entry] of cache) if (entry.expires <= now()) cache.delete(entryKey);
      if (cache.size >= 100) cache.delete(cache.keys().next().value!);
      cache.set(key, { expires: selected.expires, value: body });
      return body;
    })();
    requests.set(key, request);
    try { return structuredClone(await request); } finally { requests.delete(key); }
  }
﻿
  async function readBrandBudget(brand: string): Promise<BrandBudgetSource> {
    const selected = await snapshot();
    const key = JSON.stringify([brand, selected.value?.snapshotTime ?? null]);
    const saved = brandCache.get(key);
    if (saved && saved.expires > now()) return structuredClone(saved.value);
    if (brandRequests.has(key)) return structuredClone(await brandRequests.get(key)!);
    const request = (async () => {
      const result = selected.value ? await select<BudgetQueryRow & { className: string | null }>(MONTHLY_BRAND_BUDGET_QUERY, {
        scenario: TOOLBOX_SCENARIO, snapshotTime: selected.value.snapshotTime,
        executionDate: selected.value.executionDate, brand,
      }) : null;
      if (result?.rows.some((row) => !row.className?.trim())) {
        throw new BudgetReadError('Toolbox contiene registros sin clase identificable. El total no puede certificarse.', 409);
      }
      const names = [...new Set(result?.rows.map((row) => row.className!) ?? [])].sort((a, b) => a.localeCompare(b, 'es-CL'));
      const classes = names.map((className) => buildInventoryBudget(brand, className, selected.value,
        result?.rows.filter((row) => row.className === className) ?? []));
      const body: BrandBudgetSource = {
        brand, snapshotTime: selected.value?.snapshotTime ?? null, executionDate: selected.value?.executionDate ?? null, classes,
        estimatedBytes: selected.metrics.estimated + (result?.metrics.estimated ?? 0),
        processedBytes: selected.metrics.processed + (result?.metrics.processed ?? 0),
        billedBytes: selected.metrics.billed + (result?.metrics.billed ?? 0),
      };
      for (const [entryKey, entry] of brandCache) if (entry.expires <= now()) brandCache.delete(entryKey);
      if (brandCache.size >= 30) brandCache.delete(brandCache.keys().next().value!);
      brandCache.set(key, { expires: selected.expires, value: body });
      return body;
    })();
    brandRequests.set(key, request);
    try { return structuredClone(await request); } finally { brandRequests.delete(key); }
  }
  return Object.assign(readBudget, { readBrandBudget });

}
