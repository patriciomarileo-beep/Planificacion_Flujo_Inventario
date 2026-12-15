import type { BigQuery } from '@google-cloud/bigquery';
import type { ToolboxSalesFilters, ToolboxSalesResponse, ToolboxSalesMonth } from '../../../../../lib/menus/flujo-inventario/compartido/flujo-inventario-sales';

export const SALES_TABLE = 'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_CONSOLIDADA_TOOLBOX_CL';
// The business-detail column adds about 44 MB to the current 278 MB totals scan.
export const MAX_SALES_BYTES = 300_000_000;
export const MAX_SALES_DETAILS_BYTES = 350_000_000;
export const MAX_SALES_CLASSES_BYTES = MAX_SALES_BYTES;
function salesQuery(includeBusinessDetails: boolean, includeClasses = false) { return `
  WITH latest AS (
    SELECT * FROM \`${SALES_TABLE}\`
    WHERE SAFE_CAST(ANO AS INT64) = @year
      AND ANO_2 IS NOT NULL AND TRIM(ANO_2) != ''
    QUALIFY FECHA_EJECUCION = MAX(FECHA_EJECUCION) OVER (PARTITION BY ANO_2)
  ), eligible AS (
    SELECT *, IF(ANO_2 = CONCAT(CAST(@year AS STRING), 'E'), ORIGEN_DATO = 'REAL', TRUE) AS salesEligible${includeBusinessDetails ? ", NULLIF(TRIM(NEGOCIO_DETALLE), '') AS businessDetail" : includeClasses ? ', UPPER(TRIM(CLASE)) AS className' : ''}
    FROM latest
  )
  SELECT ANO_2 AS scenario, MES AS month, FECHA_EJECUCION AS executionDate,
    ${includeBusinessDetails ? 'businessDetail, GROUPING(businessDetail) AS isTotal' : includeClasses ? 'className, GROUPING(className) AS isTotal' : '1 AS isTotal'},
    SUM(IF(salesEligible, VENTA_NETA, NULL)) / 1000000 AS sales, COUNT(*) AS records,
    COUNTIF(salesEligible) AS salesRecords,
    COUNTIF(salesEligible AND VENTA_NETA IS NULL) AS nullRecords,
    COUNTIF(ORIGEN_DATO = 'REAL') AS realRecords,
    SUM(VENTA_NETA) / 1000000 AS totalSales,
    COUNTIF(VENTA_NETA IS NULL) AS nullTotalSalesRecords,
    SUM(VENTA_COSTO) / 1000000 AS cost,
    SUM(IF(ORIGEN_DATO = 'REAL', VENTA_COSTO, NULL)) / 1000000 AS realCost,
    COUNTIF(ORIGEN_DATO = 'REAL' AND VENTA_COSTO IS NULL) AS nullRealCostRecords,
    COUNTIF(VENTA_COSTO IS NULL) AS nullCostRecords
  FROM eligible
  WHERE UPPER(TRIM(MARCA)) = @brand
    AND (@className = @totalBrand OR UPPER(TRIM(CLASE)) = @className)
    AND (@className != @totalBrand OR COALESCE(UPPER(TRIM(CLASE)), '') NOT IN ('SERVICIOS', 'UNIFORMES'))
    AND MES BETWEEN 1 AND 12
  GROUP BY ${includeBusinessDetails ? 'GROUPING SETS ((ANO_2, MES, FECHA_EJECUCION), (ANO_2, MES, FECHA_EJECUCION, businessDetail))' : includeClasses ? 'GROUPING SETS ((ANO_2, MES, FECHA_EJECUCION), (ANO_2, MES, FECHA_EJECUCION, className))' : 'ANO_2, MES, FECHA_EJECUCION'}
  ORDER BY ANO_2, MES${includeBusinessDetails ? ', isTotal DESC, businessDetail' : includeClasses ? ', isTotal DESC, className' : ''}
`; }
export const SALES_QUERY = salesQuery(false);
export const SALES_DETAILS_QUERY = salesQuery(true);
export const SALES_CLASSES_QUERY = salesQuery(false, true);
interface QueryRow { scenario: string; month: number; businessDetail: string | null; isTotal: number; executionDate: string | { value: string } | null; sales: number | null; totalSales: number | null; cost: number | null; realCost: number | null; records: number; salesRecords: number; realRecords: number; nullRecords: number; nullTotalSalesRecords: number; nullCostRecords: number; nullRealCostRecords: number }

function monthlyValues(rows: QueryRow[]): ToolboxSalesMonth[] {
  return Array.from({ length: 12 }, (_, index) => {
    const month = index + 1, matches = rows.filter(row => Number(row.month) === month), row = matches[0];
    return { month, records: Number(row?.records ?? 0), salesRecords: Number(row?.salesRecords ?? 0), nullRecords: Number(row?.nullRecords ?? 0), nullCostRecords: Number(row?.nullCostRecords ?? 0),
      realRecords: Number(row?.realRecords ?? 0),
      realCost: matches.length === 1 && Number(row.realRecords) > 0 && Number(row.nullRealCostRecords) === 0 && row.realCost !== null && row.realCost !== undefined && Number.isFinite(Number(row.realCost)) ? Number(row.realCost) : null,
      totalSales: matches.length === 1 && Number(row.records) > 0 && Number(row.nullTotalSalesRecords) === 0 && row.totalSales !== null && row.totalSales !== undefined && Number.isFinite(Number(row.totalSales)) ? Number(row.totalSales) : null,
      cost: matches.length === 1 && Number(row.records) > 0 && Number(row.nullCostRecords) === 0 && row.cost !== null && row.cost !== undefined && Number.isFinite(Number(row.cost)) ? Number(row.cost) : null,
      sales: matches.length === 1 && Number(row.salesRecords) > 0 && Number(row.nullRecords) === 0 && row.sales !== null && row.sales !== undefined && Number.isFinite(Number(row.sales)) ? Number(row.sales) : null };
  });
}
export class SalesReadError extends Error {
  public status: number;
  constructor(message: string, status: number) { super(message); this.status = status; }
}
export function createToolboxSalesReader(client: Pick<BigQuery, 'createQueryJob'>, location: string, now = Date.now) {
  const cache = new Map<string, { expires: number; value: ToolboxSalesResponse }>();
  const pending = new Map<string, Promise<ToolboxSalesResponse>>();
  return async function read(filters: ToolboxSalesFilters, options: { force?: boolean; includeBusinessDetails?: boolean } = {}): Promise<ToolboxSalesResponse> {
    const includeBusinessDetails = options.includeBusinessDetails === true;
    const includeClasses = filters.className === '__TOTAL_BRAND__' && !includeBusinessDetails;
    const key = JSON.stringify([filters.brand, filters.className, filters.year, includeBusinessDetails]);
    const saved = cache.get(key);
    if (!options.force && saved && saved.expires > now()) return structuredClone(saved.value);
    if (pending.has(key)) return structuredClone(await pending.get(key)!);
    const request = (async () => {
      const limit = includeBusinessDetails ? MAX_SALES_DETAILS_BYTES : includeClasses ? MAX_SALES_CLASSES_BYTES : MAX_SALES_BYTES;
      const options = { query: includeBusinessDetails ? SALES_DETAILS_QUERY : includeClasses ? SALES_CLASSES_QUERY : SALES_QUERY, location, maximumBytesBilled: String(limit),
        params: { ...filters, totalBrand: '__TOTAL_BRAND__' } };
      const [dry] = await client.createQueryJob({ ...options, dryRun: true });
      const bytes = Number(dry.metadata.statistics?.totalBytesProcessed);
      if (!Number.isFinite(bytes) || bytes > limit) throw new SalesReadError(includeBusinessDetails
        ? 'La consulta del detalle por negocio excede el límite de lectura.' : 'La consulta de ventas Toolbox excede el límite de lectura.', 413);
      const [job] = await client.createQueryJob(options);
      const [result] = await job.getQueryResults();
      const rows = result as (QueryRow & { className?: string | null })[];
      const scenariosFor = (scope: QueryRow[], classScope = false) => [...new Set(scope.map(row => row.scenario))].map(scenario => {
        const selected = scope.filter(row => row.scenario === scenario);
        const dates = [...new Set(selected.map(row => typeof row.executionDate === 'string' ? row.executionDate : row.executionDate?.value ?? null))];
        if (dates.length !== 1) throw new SalesReadError('Toolbox devolvió distintas ejecuciones para un mismo ANO_2.', 502);
        const details = includeBusinessDetails ? selected.filter(row => Number(row.isTotal) === 0) : [];
        const names = [...new Set(details.map(row => row.businessDetail ?? null))];
        return { scenario, executionDate: dates[0], months: monthlyValues(classScope ? selected : selected.filter(row => Number(row.isTotal) === 1)),
          businessDetails: names.map(name => ({ name, months: monthlyValues(details.filter(row => (row.businessDetail ?? null) === name)) })) };
      });
      const value: ToolboxSalesResponse = { ...filters, source: 'bigquery', table: SALES_TABLE,
        scenarios: scenariosFor(includeClasses ? rows.filter(row => Number(row.isTotal) === 1) : rows),
        ...(includeClasses ? { classes: [...new Set(rows.filter(row => Number(row.isTotal) === 0).map(row => row.className ?? ''))]
          .map(className => ({ className, scenarios: scenariosFor(rows.filter(row => Number(row.isTotal) === 0 && (row.className ?? '') === className), true) })) } : {}),
      };
      for (const [cacheKey, entry] of cache) if (entry.expires <= now()) cache.delete(cacheKey);
      if (cache.size >= 100) cache.delete(cache.keys().next().value!);
      cache.set(key, { value, expires: now() + 300_000 });
      return value;
    })();
    pending.set(key, request);
    try { return structuredClone(await request); } finally { pending.delete(key); }
  };
}
