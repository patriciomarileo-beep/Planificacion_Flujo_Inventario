import type { BigQuery } from '@google-cloud/bigquery';
import { FINANCIAL_DAYS_SELECT } from '../../../../../lib/menus/flujo-inventario/compartido/inventory-financial-days';
import type { BrandBudgetSource, BrandPlanSource } from '../../../../../lib/menus/flujo-inventario/compartido/inventory-brand-plan';
import { consolidateHistory } from '../inventory-history/consolidation';
import { BudgetReadError } from '../inventory-budget/reader';
import { readHistoryVersion, stableHistorySource } from '../../../../../lib/menus/flujo-inventario/compartido/inventory-history-evidence';
import type { HistorySourceVersion } from '../../../../../lib/menus/flujo-inventario/compartido/inventory-history-evidence';

export const BRAND_HISTORY_MAX_BYTES = 100_000_000;
export const BRAND_HISTORY_QUERY = [
  'SELECT ANIO AS year, MES AS month, UPPER(TRIM(MARCA)) AS brand,',
  'UPPER(TRIM(CLASE)) AS className, COUNT(*) AS collections,',
  'COUNT(DISTINCT COLECCION) AS distinctCollections,',
  FINANCIAL_DAYS_SELECT + ',',
  'SUM(STOCK_INICIAL_VNUEVO) AS opening, SUM(CTO_ACUM_INGRESO) AS receipts,',
  'SUM(CALCULO_AJUSTE_STOCK) AS adjustments, SUM(COSTO) AS cost,',
  'SUM(STOCK_FINAL_VNUEVO) AS closing, SUM(VENTA_NETA) AS sales,',
  'COUNTIF(COSTO IS NULL) AS costNullRows, COUNTIF(STOCK_FINAL_VNUEVO IS NULL) AS closingNullRows,',
  'COUNTIF(COSTO IS NOT NULL AND COSTO != 0) AS costNonzeroRows,',
  'COUNTIF(STOCK_FINAL_VNUEVO IS NOT NULL AND STOCK_FINAL_VNUEVO != 0) AS closingNonzeroRows,',
  'COUNTIF(VENTA_NETA IS NOT NULL AND VENTA_NETA != 0) AS salesEvidence,',
  'COUNTIF(CTO_ACUM_INGRESO IS NOT NULL AND CTO_ACUM_INGRESO != 0) AS receiptsEvidence,',
  'COUNTIF(STOCK_INICIAL_VNUEVO != 0 OR STOCK_FINAL_VNUEVO != 0 OR CTO_ACUM_INGRESO != 0',
  ' OR CALCULO_AJUSTE_STOCK != 0 OR COSTO != 0) AS signalRows,',
  'COUNTIF(STOCK_INICIAL_VNUEVO IS NULL OR STOCK_FINAL_VNUEVO IS NULL',
  ' OR CTO_ACUM_INGRESO IS NULL OR COSTO IS NULL OR VENTA_NETA IS NULL',
  ' OR CALCULO_AJUSTE_STOCK IS NULL) AS nullRows',
  'FROM \u0060forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_PLAN_FLUJO_INVENTARIO\u0060',
  'WHERE ANIO BETWEEN @firstYear AND @lastYear AND MES BETWEEN 1 AND 12',
  'AND UPPER(TRIM(MARCA)) = @brand AND CLASE IS NOT NULL AND TRIM(CLASE) != @blank',
  "AND UPPER(TRIM(CLASE)) NOT IN ('SERVICIOS', 'UNIFORMES')",
  'GROUP BY year, month, brand, className ORDER BY className, year, month',
].join('\n');

type HistoryRow = Parameters<typeof consolidateHistory>[0][number] & { year: number; nullRows: number };
export function assembleBrandSource(brand: string, budget: BrandBudgetSource, rows: HistoryRow[],
  metrics: { estimated: number; processed: number; billed: number; historySource?: HistorySourceVersion }): BrandPlanSource {
  const names = [...new Set([...rows.map((row) => row.className), ...budget.classes.map((item) => item.className)])]
    .sort((a, b) => a.localeCompare(b, 'es-CL'));
  const classes = names.map((className) => {
    const matching = rows.filter((row) => row.className === className);
    const years = [...new Set(matching.map((row) => Number(row.year)))].sort();
    const warnings: string[] = [];
    const blocked: string[] = [];
    if (matching.some((row) => Number(row.nullRows) > 0)) blocked.push('Histórico con importes nulos: no se convierten en cero para el total.');
    if (matching.some((row) => Number(row.collections) !== Number(row.distinctCollections))) blocked.push('Posible duplicación de colecciones en el histórico.');
    const history = years.flatMap((year) => {
      const group = consolidateHistory(matching.filter((row) => Number(row.year) === year), year, { allBrands: false, allClasses: false }, metrics.historySource);
      warnings.push(...group.warnings.map((warning) => String(year) + ': ' + warning));
      return group.rows.map((row) => ({ ...row, source: 'bigquery' as const, margin: 0 }));
    });
    return { className, history, budget: budget.classes.find((item) => item.className === className) ?? null, warnings, blocked };
  });
  return { source: 'bigquery', brand, year: 2027, scenario: '2027_E',
    executionDate: budget.executionDate, snapshotTime: budget.snapshotTime, classes,
    estimatedBytes: budget.estimatedBytes + metrics.estimated,
    processedBytes: budget.processedBytes + metrics.processed, billedBytes: budget.billedBytes + metrics.billed };
}
export function createBrandPlanReader(bigquery: BigQuery, location: string,
  readBrandBudget: (brand: string) => Promise<BrandBudgetSource>, now = Date.now) {
  const cache = new Map<string, { source: BrandPlanSource; expires: number }>();
  const pending = new Map<string, Promise<BrandPlanSource>>();
  return async function read(brand: string): Promise<BrandPlanSource> {
    const budget = await readBrandBudget(brand);
    const key = JSON.stringify([brand, budget.snapshotTime]);
    const saved = cache.get(key);
    if (saved && saved.expires > now()) return structuredClone(saved.source);
    if (pending.has(key)) return structuredClone(await pending.get(key)!);
    const request = (async () => {
      const options = { query: BRAND_HISTORY_QUERY, params: { brand, firstYear: 2024, lastYear: 2026, blank: '' },
        location, maximumBytesBilled: String(BRAND_HISTORY_MAX_BYTES) };
      const [dry] = await bigquery.createQueryJob({ ...options, dryRun: true });
      const estimated = Number(dry.metadata.statistics?.totalBytesProcessed);
      if (!Number.isFinite(estimated) || estimated > BRAND_HISTORY_MAX_BYTES) throw new BudgetReadError('El histórico de la marca supera el límite de 100 MB; no se ejecutó.', 413);
      const table = 'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_PLAN_FLUJO_INVENTARIO';
      const before = await readHistoryVersion(bigquery, table);
      const [job] = await bigquery.createQueryJob(options);
      const [result] = await job.getQueryResults();
      const [metadata] = await job.getMetadata();
      const historySource = stableHistorySource(table, before, await readHistoryVersion(bigquery, table));
      const source = assembleBrandSource(brand, budget, result as HistoryRow[], {
        historySource, estimated, processed: Number(metadata.statistics?.query?.totalBytesProcessed ?? metadata.statistics?.totalBytesProcessed ?? 0),
        billed: Number(metadata.statistics?.query?.totalBytesBilled ?? 0),
      });
      for (const [cacheKey, item] of cache) if (item.expires <= now()) cache.delete(cacheKey);
      if (cache.size >= 30) cache.delete(cache.keys().next().value!);
      cache.set(key, { source, expires: now() + 5 * 60_000 });
      return source;
    })();
    pending.set(key, request);
    try { return structuredClone(await request); } finally { pending.delete(key); }
  };
}
