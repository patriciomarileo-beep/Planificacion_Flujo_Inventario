import type { BigQuery } from '@google-cloud/bigquery';
import type { InventoryReceiptReadFilters, InventoryReceiptsResponse } from '../../../../../lib/menus/flujo-inventario/compartido/inventory-receipts';
import { RECEIPT_SOURCE_YEARS } from '../../../../../lib/menus/flujo-inventario/compartido/inventory-receipts';
import { INVENTORY_PURCHASE_TABLE, PURCHASE_AMOUNT_SQL } from '../../../../../lib/menus/flujo-inventario/compartido/inventory-purchase-query';

export const RECEIPTS_HISTORY_TABLE = 'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_PLAN_FLUJO_INVENTARIO';
export const RECEIPTS_PURCHASE_TABLE = INVENTORY_PURCHASE_TABLE;
export const RECEIPTS_REPORT_TABLE = 'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_REPORTE_ACUMULATIVO_E';
export const RECEIPTS_ANNUAL_TABLE = 'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_FLUJO_INVENTARIO_ANUAL';
// External sources can incur BigQuery's minimum billed bytes even for small dry-run estimates.
export const MAX_RECEIPT_BYTES = 100_000_000;
export const RECEIPTS_QUERY = `
WITH history_collections AS (
  SELECT ANIO AS year, MES AS month, UPPER(TRIM(CLASE)) AS className,
    NULLIF(TRIM(CAST(COLECCION AS STRING)), '') AS collection,
    SUM(CTO_ACUM_INGRESO) / 1000000 AS receipts,
    COUNTIF(CTO_ACUM_INGRESO IS NOT NULL AND CTO_ACUM_INGRESO != 0) AS receiptEvidence
  FROM \`${RECEIPTS_HISTORY_TABLE}\`
  WHERE ANIO IN UNNEST(@years) AND MES BETWEEN 1 AND 12 AND UPPER(TRIM(MARCA)) = @brand
    AND NULLIF(TRIM(CLASE), '') IS NOT NULL
    AND (@className = @totalBrand OR UPPER(TRIM(CLASE)) = @className)
    AND (@className != @totalBrand OR UPPER(TRIM(CLASE)) NOT IN ('SERVICIOS', 'UNIFORMES'))
  GROUP BY year, month, className, collection
), history AS (
  SELECT year, month, className, SUM(receipts) AS receipts, SUM(receiptEvidence) AS receiptEvidence,
    ARRAY_AGG(STRUCT(collection, receipts)) AS collectionReceipts
  FROM history_collections GROUP BY year, month, className
), purchase_rows AS (
  SELECT ANIO AS year, MES AS month, UPPER(TRIM(CLASE)) AS className,
    ${PURCHASE_AMOUNT_SQL} AS amount
  FROM \`${RECEIPTS_PURCHASE_TABLE}\`
  WHERE ANIO IN UNNEST(@years) AND MES BETWEEN 1 AND 12 AND UPPER(TRIM(MARCA)) = @brand
    AND NULLIF(TRIM(CLASE), '') IS NOT NULL
    AND (@className = @totalBrand OR UPPER(TRIM(CLASE)) = @className)
    AND (@className != @totalBrand OR UPPER(TRIM(CLASE)) NOT IN ('SERVICIOS', 'UNIFORMES'))
), purchases AS (
  SELECT year, month, className, SUM(amount) / 1000000 AS purchase,
    COUNT(*) AS purchaseRecords, COUNTIF(amount IS NULL) AS invalidPurchases
  FROM purchase_rows GROUP BY year, month, className
), report_collections AS (
  SELECT Anio AS year, Mes AS month, UPPER(TRIM(Clase)) AS className,
    NULLIF(TRIM(CAST(Coleccion AS STRING)), '') AS collection,
    SUM(Ingreso) AS receipts, COUNT(Ingreso) AS reportEvidence
  FROM \`${RECEIPTS_REPORT_TABLE}\`
  WHERE Anio IN UNNEST(@years) AND Mes BETWEEN 1 AND 12 AND UPPER(TRIM(Marca)) = @brand
    AND NULLIF(TRIM(Clase), '') IS NOT NULL
    AND (@className = @totalBrand OR UPPER(TRIM(Clase)) = @className)
    AND (@className != @totalBrand OR UPPER(TRIM(Clase)) NOT IN ('SERVICIOS', 'UNIFORMES'))
  GROUP BY year, month, className, collection
), report AS (
  SELECT year, month, className, SUM(receipts) AS reportReceipts, SUM(reportEvidence) AS reportEvidence,
    ARRAY_AGG(STRUCT(collection, receipts)) AS reportCollectionReceipts
  FROM report_collections GROUP BY year, month, className
), saved_plans AS (
  SELECT DISTINCT ANIO AS year, UPPER(TRIM(CLASE)) AS className
  FROM \`${RECEIPTS_ANNUAL_TABLE}\`
  WHERE ANIO IN UNNEST(@years) AND UPPER(TRIM(MARCA)) = @brand
    AND (@className = @totalBrand OR UPPER(TRIM(CLASE)) = @className)
)
SELECT COALESCE(h.year, p.year, r.year) AS year, COALESCE(h.month, p.month, r.month) AS month,
  COALESCE(h.className, p.className, r.className) AS className, h.receipts, h.receiptEvidence, h.collectionReceipts,
  p.purchase, p.purchaseRecords, p.invalidPurchases, r.reportReceipts, r.reportEvidence, r.reportCollectionReceipts,
  s.year IS NOT NULL AS hasSavedPlan
FROM history h FULL OUTER JOIN purchases p USING (year, month, className)
FULL OUTER JOIN report r USING (year, month, className)
LEFT JOIN saved_plans s ON s.year = COALESCE(h.year, p.year, r.year)
  AND s.className = COALESCE(h.className, p.className, r.className)
ORDER BY year, month, className
`;
interface ReceiptQueryRow {
  year: number; month: number; className: string; receipts: number | null; receiptEvidence: number;
  collectionReceipts?: Array<{ collection: string | null; receipts: number | null }> | null;
  purchase: number | null; purchaseRecords: number; invalidPurchases: number;
  reportReceipts?: number | null; reportEvidence?: number; hasSavedPlan?: boolean;
  reportCollectionReceipts?: Array<{ collection: string | null; receipts: number | null }> | null;
}
export class InventoryReceiptReadError extends Error {
  public status: number;
  constructor(message: string, status = 502) { super(message); this.status = status; }
}
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
export function createInventoryReceiptsReader(client: Pick<BigQuery, 'createQueryJob'>, location: string) {
  return async (filters: InventoryReceiptReadFilters): Promise<InventoryReceiptsResponse> => {
    const years = [...new Set(filters.years ?? RECEIPT_SOURCE_YEARS)].sort((a, b) => a - b);
    if (!years.length || years.length > 10 || years.some(year => !Number.isInteger(year) || year < 2000 || year > 2100)) {
      throw new InventoryReceiptReadError('Selecciona entre 1 y 10 años válidos para los ingresos.', 400);
    }
    const options = { query: RECEIPTS_QUERY, location, maximumBytesBilled: String(MAX_RECEIPT_BYTES), useQueryCache: false,
      params: { ...filters, years, totalBrand: '__TOTAL_BRAND__' } };
    const [dry] = await client.createQueryJob({ ...options, dryRun: true });
    const bytes = Number(dry.metadata.statistics?.totalBytesProcessed);
    if (!Number.isFinite(bytes) || bytes > MAX_RECEIPT_BYTES) throw new InventoryReceiptReadError('La consulta de ingresos excede el límite de lectura.', 413);
    const [job] = await client.createQueryJob(options);
    const [result] = await job.getQueryResults();
    const rows = result as ReceiptQueryRow[];
    const hasInventoryReceipts = (row: ReceiptQueryRow) => Number(row.receiptEvidence) > 0 && row.receipts !== null && finite(Number(row.receipts));
    const hasReportCollections = (row: ReceiptQueryRow) => !hasInventoryReceipts(row)
      && Number(row.reportEvidence) > 0 && row.reportReceipts != null && finite(Number(row.reportReceipts));
    const usesReport = (row: ReceiptQueryRow) => hasReportCollections(row) && !row.hasSavedPlan;
    // The source detail remains a reference even when a saved plan overrides its total.
    const collectionItems = (row: ReceiptQueryRow) => hasReportCollections(row) ? row.reportCollectionReceipts ?? [] : row.collectionReceipts ?? [];
    const calendar = (data: ReceiptQueryRow[]) => years.flatMap(year => Array.from({ length: 12 }, (_, i) => {
      const month = i + 1, selected = data.filter(row => Number(row.year) === year && Number(row.month) === month);
      const sources = new Set<string>();
      const values = selected.map(row => {
        if (Number(row.receiptEvidence) > 0 && row.receipts !== null && finite(Number(row.receipts))) {
          sources.add('CTO_ACUM_INGRESO'); return Number(row.receipts);
        }
        if (usesReport(row)) {
          sources.add('REPORTE_ACUMULATIVO_E'); return Number(row.reportReceipts);
        }
        if (Number(row.purchaseRecords) > 0) {
          sources.add('COMPRA');
          return Number(row.invalidPurchases) === 0 && row.purchase !== null && finite(Number(row.purchase)) ? Number(row.purchase) : null;
        }
        sources.add('sin datos'); return 0;
      });
      const total = values.some(value => value === null) ? null : values.reduce<number>((sum, value) => sum + value!, 0);
      const origin = `${month}/${year} · ${sources.has('CTO_ACUM_INGRESO') ? 'CTO_ACUM_INGRESO de Plan Flujo Inventario. ' : ''}`
        + (sources.has('REPORTE_ACUMULATIVO_E') ? `Ingreso de ${RECEIPTS_REPORT_TABLE}, para clases sin plan guardado ni CTO_ACUM_INGRESO utilizable. ` : '')
        + (sources.has('COMPRA') ? `Respaldo COMPRA de ${RECEIPTS_PURCHASE_TABLE}; solo clases sin CTO_ACUM_INGRESO utilizable. ` : '')
        + (sources.size === 0 || sources.has('sin datos') ? 'Sin CTO_ACUM_INGRESO ni COMPRA para parte o todo el alcance: 0 en esos segmentos. ' : '')
        + (total === null ? 'Compra nula o no numérica: ingreso pendiente.' : 'MM CLP; suma de las colecciones del mes, sin redondeo previo.');
      return { year, month, value: finite(total) ? total === 0 ? 0 : total : null, origin };
    }));
    const classNames = filters.className === '__TOTAL_BRAND__' ? [...new Set(rows.map(row => row.className))] : [filters.className];
    const collectionNames = [...new Set(rows.flatMap(row => collectionItems(row).map(item => item.collection)))];
    const collections = collectionNames.map(collection => ({ collection, months: years.flatMap(year =>
      Array.from({ length: 12 }, (_, i) => {
        const month = i + 1;
        const items = rows.filter(row => Number(row.year) === year && Number(row.month) === month)
          .flatMap(row => collectionItems(row).filter(item => item.collection === collection && item.receipts !== null && finite(Number(item.receipts)))
            .map(item => ({ value: Number(item.receipts), source: hasReportCollections(row) ? 'REPORTE_ACUMULATIVO_E' : 'CTO_ACUM_INGRESO' })));
        return { year, month, value: items.length ? items.reduce((sum, item) => sum + item.value, 0) : null,
          sources: [...new Set(items.map(item => item.source))] };
      })) }));
    return { ...filters, years, source: 'bigquery', months: calendar(rows), collections, classes: classNames.map(className => ({
      className, months: calendar(rows.filter(row => row.className === className)),
    })) };
  };
}
