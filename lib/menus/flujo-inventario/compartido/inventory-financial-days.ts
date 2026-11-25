/** Additional read-only aggregates for the original DIAS_FINAN methodology. Amounts are CLP in SQL and MM CLP in the contract. */
const winter = "UPPER(COLECCION) LIKE '%INVIERNO%'";
const summer = "UPPER(COLECCION) LIKE '%VERANO%'";
const included = `(${winter} OR ${summer})`;
const excluded = `NOT COALESCE(${included}, FALSE)`;

// Shared by the existing individual and grouped historical SELECTs; no additional query.
export const FINANCIAL_DAYS_SELECT = [
  `SUM(IF(${included}, STOCK_FINAL_VNUEVO, NULL)) AS financialStock`,
  `SUM(IF(${included}, COSTO, NULL)) AS financialCost`,
  `COUNTIF(${included}) AS financialRows`,
  `COUNTIF(${winter} AND ${summer}) AS financialAmbiguousRows`,
  `COUNTIF(${included} AND STOCK_FINAL_VNUEVO IS NULL) AS financialClosingNullRows`,
  `COUNTIF(${included} AND COSTO IS NULL) AS financialCostNullRows`,
  `COUNTIF(${included} AND STOCK_FINAL_VNUEVO != 0) AS financialClosingNonzeroRows`,
  `COUNTIF(${included} AND COSTO != 0) AS financialCostNonzeroRows`,
  `COUNTIF(${included} AND STOCK_FINAL_VNUEVO < 0) AS financialNegativeClosingRows`,
  `COUNTIF(${included} AND COSTO < 0) AS financialNegativeCostRows`,
  `COUNTIF(${excluded}) AS financialExcludedRows`,
  `SUM(IF(${excluded}, STOCK_FINAL_VNUEVO, NULL)) AS financialExcludedStock`,
  `SUM(IF(${excluded}, COSTO, NULL)) AS financialExcludedCost`,
  `ARRAY_AGG(DISTINCT IF(${included}, COLECCION, NULL) IGNORE NULLS) AS financialIncludedCollections`,
  `ARRAY_AGG(DISTINCT IF(${excluded}, COLECCION, NULL) IGNORE NULLS) AS financialExcludedCollections`,
].join(',\n');

export interface FinancialDaysQueryEvidence {
  financialStock?: number | null;
  financialCost?: number | null;
  financialRows?: number;
  financialAmbiguousRows?: number;
  financialClosingNullRows?: number;
  financialCostNullRows?: number;
  financialClosingNonzeroRows?: number;
  financialCostNonzeroRows?: number;
  financialNegativeClosingRows?: number;
  financialNegativeCostRows?: number;
  financialExcludedRows?: number;
  financialExcludedStock?: number | null;
  financialExcludedCost?: number | null;
  financialIncludedCollections?: string[];
  financialExcludedCollections?: string[];
}
export interface HistoricalFinancialMonth {
  stock: number | null;
  cost: number | null;
  records: number | null;
  ambiguousRows: number | null;
  closingNullRows: number | null;
  costNullRows: number | null;
  closingNonzeroRows: number | null;
  costNonzeroRows: number | null;
  negativeClosingRows: number | null;
  negativeCostRows: number | null;
  excludedRecords: number | null;
  excludedStock: number | null;
  excludedCost: number | null;
  includedCollections: string[];
  excludedCollections: string[];
  scopes: string[];
  complete: boolean;
}
export function aggregateFinancialDays(rows: FinancialDaysQueryEvidence[], scopes: string[]): HistoricalFinancialMonth | undefined {
  // Old or cached responses remain compatible but cannot produce the new indicator.
  if (rows.length === 0 || rows.some(row => row.financialRows === undefined)) return undefined;
  const counter = (key: keyof FinancialDaysQueryEvidence): number | null => {
    const values = rows.map(row => row[key]);
    return values.every(value => typeof value === 'number' && Number.isInteger(value) && value >= 0)
      ? (values as number[]).reduce((sum, value) => sum + value, 0) : null;
  };
  const amount = (key: keyof FinancialDaysQueryEvidence): number | null => {
    const values = rows.map(row => row[key]);
    if (values.some(value => value !== null && (typeof value !== 'number' || !Number.isFinite(value)))) return null;
    const present = values.filter((value): value is number => typeof value === 'number');
    return present.length ? present.reduce((sum, value) => sum + value, 0) / 1_000_000 : null;
  };
  const names = (key: 'financialIncludedCollections' | 'financialExcludedCollections') =>
    [...new Set(rows.flatMap(row => row[key] ?? []))].sort((a, b) => a.localeCompare(b, 'es-CL'));
  return { stock: amount('financialStock'), cost: amount('financialCost'), records: counter('financialRows'),
    ambiguousRows: counter('financialAmbiguousRows'), closingNullRows: counter('financialClosingNullRows'),
    costNullRows: counter('financialCostNullRows'), closingNonzeroRows: counter('financialClosingNonzeroRows'),
    costNonzeroRows: counter('financialCostNonzeroRows'), negativeClosingRows: counter('financialNegativeClosingRows'),
    negativeCostRows: counter('financialNegativeCostRows'), excludedRecords: counter('financialExcludedRows'),
    excludedStock: amount('financialExcludedStock'), excludedCost: amount('financialExcludedCost'),
    includedCollections: names('financialIncludedCollections'), excludedCollections: names('financialExcludedCollections'),
    scopes: [...new Set(scopes)].sort(), complete: rows.every(row =>
      Array.isArray(row.financialIncludedCollections) && row.financialIncludedCollections.every(name => typeof name === 'string')
      && Array.isArray(row.financialExcludedCollections) && row.financialExcludedCollections.every(name => typeof name === 'string')) };
}
