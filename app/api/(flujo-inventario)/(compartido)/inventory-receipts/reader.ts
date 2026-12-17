import type { BigQuery } from '@google-cloud/bigquery';
import type { InventoryReceiptMonth, InventoryReceiptReadFilters, InventoryReceiptsResponse } from '../../../../../lib/menus/flujo-inventario/compartido/inventory-receipts';
import { RECEIPT_SOURCE_YEARS } from '../../../../../lib/menus/flujo-inventario/compartido/inventory-receipts';
import { INVENTORY_PURCHASE_TABLE, PURCHASE_AMOUNT_SQL } from '../../../../../lib/menus/flujo-inventario/compartido/inventory-purchase-query';

export const RECEIPTS_HISTORY_TABLE = 'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_PLAN_FLUJO_INVENTARIO';
export const RECEIPTS_PURCHASE_TABLE = INVENTORY_PURCHASE_TABLE;
export const MAX_RECEIPT_BYTES = 25_000_000;
export const RECEIPTS_QUERY = `
WITH history AS (
  SELECT ANIO AS year, MES AS month, UPPER(TRIM(CLASE)) AS className,
    SUM(CTO_ACUM_INGRESO) / 1000000 AS receipts,
    COUNTIF(CTO_ACUM_INGRESO IS NOT NULL AND CTO_ACUM_INGRESO != 0) AS receiptEvidence
  FROM \`${RECEIPTS_HISTORY_TABLE}\`
  WHERE ANIO IN UNNEST(@years) AND MES BETWEEN 1 AND 12 AND UPPER(TRIM(MARCA)) = @brand
    AND NULLIF(TRIM(CLASE), '') IS NOT NULL
    AND (@className = @totalBrand OR UPPER(TRIM(CLASE)) = @className)
  GROUP BY year, month, className
), purchase_rows AS (
  SELECT ANIO AS year, MES AS month, UPPER(TRIM(CLASE)) AS className,
    ${PURCHASE_AMOUNT_SQL} AS amount
  FROM \`${RECEIPTS_PURCHASE_TABLE}\`
  WHERE ANIO IN UNNEST(@years) AND MES BETWEEN 1 AND 12 AND UPPER(TRIM(MARCA)) = @brand
    AND NULLIF(TRIM(CLASE), '') IS NOT NULL
    AND (@className = @totalBrand OR UPPER(TRIM(CLASE)) = @className)
), purchases AS (
  SELECT year, month, className, SUM(amount) / 1000000 AS purchase,
    COUNT(*) AS purchaseRecords, COUNTIF(amount IS NULL) AS invalidPurchases
  FROM purchase_rows GROUP BY year, month, className
)
SELECT COALESCE(h.year, p.year) AS year, COALESCE(h.month, p.month) AS month,
  COALESCE(h.className, p.className) AS className, h.receipts, h.receiptEvidence,
  p.purchase, p.purchaseRecords, p.invalidPurchases
FROM history h FULL OUTER JOIN purchases p USING (year, month, className)
ORDER BY year, month, className
`;
interface ReceiptQueryRow {
  year: number; month: number; className: string; receipts: number | null; receiptEvidence: number;
  purchase: number | null; purchaseRecords: number; invalidPurchases: number;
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
    const calendar = (data: ReceiptQueryRow[]) => years.flatMap(year => Array.from({ length: 12 }, (_, i) => {
      const month = i + 1, selected = data.filter(row => Number(row.year) === year && Number(row.month) === month);
      const sources = new Set<string>();
      const values = selected.map(row => {
        if (Number(row.receiptEvidence) > 0 && row.receipts !== null && finite(Number(row.receipts))) {
          sources.add('CTO_ACUM_INGRESO'); return Number(row.receipts);
        }
        if (Number(row.purchaseRecords) > 0) {
          sources.add('COMPRA');
          return Number(row.invalidPurchases) === 0 && row.purchase !== null && finite(Number(row.purchase)) ? Number(row.purchase) : null;
        }
        sources.add('sin datos'); return 0;
      });
      const total = values.some(value => value === null) ? null : values.reduce<number>((sum, value) => sum + value!, 0);
      const availability: InventoryReceiptMonth['availability'] = values.some(value => value === null) ? 'null'
        : !selected.length || sources.size === 1 && sources.has('sin datos') ? 'absent'
        : sources.has('sin datos') ? 'partial' : 'available';
      const origin = `${month}/${year} · ${sources.has('CTO_ACUM_INGRESO') ? 'CTO_ACUM_INGRESO de Plan Flujo Inventario. ' : ''}`
        + (sources.has('COMPRA') ? `Respaldo COMPRA de ${RECEIPTS_PURCHASE_TABLE}; solo clases sin CTO_ACUM_INGRESO utilizable. ` : '')
        + (sources.size === 0 || sources.has('sin datos') ? 'Sin CTO_ACUM_INGRESO ni COMPRA para parte o todo el alcance: 0 en esos segmentos. ' : '')
        + (total === null ? 'Compra nula o no numérica: ingreso pendiente.' : 'MM CLP; suma de las colecciones del mes, sin redondeo previo.');
      return { year, month, value: finite(total) ? total === 0 ? 0 : total : null, origin, availability };
    }));
    const classNames = filters.className === '__TOTAL_BRAND__' ? [...new Set(rows.map(row => row.className))] : [filters.className];
    return { ...filters, years, source: 'bigquery', months: calendar(rows), classes: classNames.map(className => ({
      className, months: calendar(rows.filter(row => row.className === className)),
    })) };
  };
}
