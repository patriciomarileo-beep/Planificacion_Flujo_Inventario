import type { BigQuery } from '@google-cloud/bigquery';
import type { AccountingMarginFilters, AccountingMarginResponse } from '../../../../../lib/menus/flujo-inventario/planificacion/inventory-accounting-margin';

export const ACCOUNTING_MARGIN_TABLE = 'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_CONSOLIDADA_TOOLBOX_CL';
export const MAX_ACCOUNTING_MARGIN_BYTES = 300_000_000;
export const ACCOUNTING_MARGIN_QUERY = `
  WITH latest AS (
    SELECT * FROM \`${ACCOUNTING_MARGIN_TABLE}\`
    WHERE ANO_2 IN (@scenario, @forecastScenario, @estimateScenario)
    QUALIFY FECHA_EJECUCION = MAX(FECHA_EJECUCION) OVER (PARTITION BY ANO_2)
  ), monthly AS (
    SELECT MES AS month, ANO_2 AS scenario, FECHA_EJECUCION AS executionDate,
      SUM(MARGEN_CONTABILIDAD) / 1000000 AS value, COUNT(*) AS records
    FROM latest
    WHERE ((ANO_2 = @scenario AND ORIGEN_DATO = 'REAL') OR ANO_2 IN (@forecastScenario, @estimateScenario))
      AND UPPER(TRIM(MARCA)) = @brand
      AND (@className = @totalBrand OR UPPER(TRIM(CLASE)) = @className)
      AND (@className != @totalBrand OR COALESCE(UPPER(TRIM(CLASE)), '') NOT IN ('SERVICIOS', 'UNIFORMES'))
      AND MES BETWEEN 1 AND 12
    GROUP BY MES, ANO_2, FECHA_EJECUCION
  )
  SELECT * FROM monthly
  WHERE value IS NOT NULL AND NOT IS_NAN(value) AND NOT IS_INF(value)
  QUALIFY ROW_NUMBER() OVER (PARTITION BY month ORDER BY CASE scenario WHEN @scenario THEN 0 WHEN @forecastScenario THEN 1 ELSE 2 END) = 1
  ORDER BY month
`;
export const ROYALTY_QUERY = ACCOUNTING_MARGIN_QUERY.replace('SUM(MARGEN_CONTABILIDAD)', 'SUM(ROYALTY)');
export const HISTORICAL_ROYALTY_QUERY = `
  WITH latest AS (
    SELECT * FROM \`${ACCOUNTING_MARGIN_TABLE}\`
    WHERE SAFE_CAST(ANO AS INT64) = @year AND ANO_2 = @scenario
    QUALIFY FECHA_EJECUCION = MAX(FECHA_EJECUCION) OVER (PARTITION BY ANO_2)
  )
  SELECT MES AS month, ANO_2 AS scenario, FECHA_EJECUCION AS executionDate,
    SUM(ROYALTY) / 1000000 AS value, COUNT(*) AS records
  FROM latest
  WHERE UPPER(TRIM(MARCA)) = @brand
    AND (@className = @totalBrand OR UPPER(TRIM(CLASE)) = @className)
    AND (@className != @totalBrand OR COALESCE(UPPER(TRIM(CLASE)), '') NOT IN ('SERVICIOS', 'UNIFORMES'))
    AND MES BETWEEN 1 AND 12
  GROUP BY MES, ANO_2, FECHA_EJECUCION
  HAVING value IS NOT NULL AND NOT IS_NAN(value) AND NOT IS_INF(value)
  ORDER BY month
`;
export const HISTORICAL_ACCOUNTING_MARGIN_QUERY = HISTORICAL_ROYALTY_QUERY.replace('SUM(ROYALTY)', 'SUM(MARGEN_CONTABILIDAD)');
interface QueryRow { month: number; scenario: string; executionDate: string | { value: string } | null; value: number | null; records: number }
export class AccountingMarginReadError extends Error {
  public status: number;
  constructor(message: string, status: number) { super(message); this.status = status; }
}

export async function readAccountingMargin(client: Pick<BigQuery, 'createQueryJob'>, location: string,
  filters: AccountingMarginFilters, metric: 'accounting-margin' | 'royalty' = 'accounting-margin', historicalComparison = false): Promise<AccountingMarginResponse> {
  const scenario = `${filters.year}E`;
  const forecastScenario = `${filters.year}FR`;
  const estimateScenario = `${filters.year}_E`;
  const historical = (metric === 'royalty' || historicalComparison) && (filters.year === 2024 || filters.year === 2025);
  const options = { query: historical ? metric === 'royalty' ? HISTORICAL_ROYALTY_QUERY : HISTORICAL_ACCOUNTING_MARGIN_QUERY : metric === 'royalty' ? ROYALTY_QUERY : ACCOUNTING_MARGIN_QUERY, location, maximumBytesBilled: String(MAX_ACCOUNTING_MARGIN_BYTES),
    params: historical ? { brand: filters.brand, className: filters.className, year: filters.year, scenario: String(filters.year), totalBrand: '__TOTAL_BRAND__' }
      : { brand: filters.brand, className: filters.className, scenario, forecastScenario, estimateScenario, totalBrand: '__TOTAL_BRAND__' } };
  const [dry] = await client.createQueryJob({ ...options, dryRun: true });
  const bytes = Number(dry.metadata.statistics?.totalBytesProcessed);
  if (!Number.isFinite(bytes) || bytes > MAX_ACCOUNTING_MARGIN_BYTES) {
    throw new AccountingMarginReadError('La consulta de margen contable excede el límite de lectura.', 413);
  }
  const [job] = await client.createQueryJob(options);
  const [result] = await job.getQueryResults();
  const rows = result as QueryRow[];
  const dateOf = (row: QueryRow) => typeof row.executionDate === 'string' ? row.executionDate : row.executionDate?.value ?? null;
  const allowedScenarios = historical ? [String(filters.year)] : [scenario, forecastScenario, estimateScenario];
  if (rows.some(row => !allowedScenarios.includes(row.scenario))) {
    throw new AccountingMarginReadError('El margen contable corresponde a un escenario incompatible.', 502);
  }
  const scenarioDates = allowedScenarios.map(selected => {
    const dates = [...new Set(rows.filter(row => row.scenario === selected).map(dateOf))];
    if (dates.length > 1) throw new AccountingMarginReadError('El margen contable corresponde a distintas ejecuciones de un mismo escenario de Toolbox.', 502);
    return dates[0] ?? null;
  });
  const months = Array.from({ length: 12 }, (_, index) => {
    const month = index + 1, matches = rows.filter(row => Number(row.month) === month), row = matches[0];
    if (matches.length > 1) throw new AccountingMarginReadError('Toolbox devolvió más de un margen contable para el mismo mes.', 502);
    return { month, scenario: row?.scenario ?? null, executionDate: row ? dateOf(row) : null,
      records: Number(row?.records ?? 0), value: row?.value !== null && row?.value !== undefined
      && Number.isFinite(Number(row.value)) ? Number(row.value) : null };
  });
  return { ...filters, source: 'bigquery', table: ACCOUNTING_MARGIN_TABLE, scenario, executionDate: scenarioDates.find(date => date !== null) ?? null, months };
}
