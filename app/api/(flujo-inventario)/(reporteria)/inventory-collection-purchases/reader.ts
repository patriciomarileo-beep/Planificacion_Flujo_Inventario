import type { BigQuery, Query } from '@google-cloud/bigquery';
import type { CollectionPurchaseFilters, CollectionPurchasesResponse } from '../../../../../lib/menus/flujo-inventario/reporteria/inventory-collection-purchases';
import { INVENTORY_PURCHASE_TABLE, PURCHASE_AMOUNT_SQL } from '../../../../../lib/menus/flujo-inventario/compartido/inventory-purchase-query';
import { InventoryReceiptReadError } from '../../(compartido)/inventory-receipts/reader';

export const COLLECTION_PURCHASE_QUERY = `
WITH source AS (
  SELECT UPPER(TRIM(COLECCION)) AS collection, UPPER(TRIM(CLASE)) AS className,
    MES AS month, ${PURCHASE_AMOUNT_SQL} AS amount
  FROM \`${INVENTORY_PURCHASE_TABLE}\`
  WHERE ANIO = @year AND MES BETWEEN 1 AND 12 AND UPPER(TRIM(MARCA)) = @brand
    AND NULLIF(TRIM(CLASE), '') IS NOT NULL AND NULLIF(TRIM(COLECCION), '') IS NOT NULL
    AND (@className = @totalBrand OR UPPER(TRIM(CLASE)) = @className)
    AND (@className != @totalBrand OR UPPER(TRIM(CLASE)) NOT IN ('SERVICIOS', 'UNIFORMES'))
)
SELECT collection, className, month, SUM(amount) / 1000000 AS purchase,
  COUNTIF(amount IS NULL) AS invalidRecords
FROM source GROUP BY collection, className, month ORDER BY collection, className, month
`;
export const MAX_COLLECTION_PURCHASE_BYTES = 25_000_000;
interface QueryRow { collection: string; className: string; month: number; purchase: number | string | null; invalidRecords: number }
export const BATCH_COLLECTION_PURCHASE_QUERY = COLLECTION_PURCHASE_QUERY
  .replace('SELECT UPPER(TRIM(COLECCION)) AS collection', 'SELECT UPPER(TRIM(MARCA)) AS brand, UPPER(TRIM(COLECCION)) AS collection')
  .replace('UPPER(TRIM(MARCA)) = @brand', 'UPPER(TRIM(MARCA)) IN UNNEST(@brands)')
  .replace('SELECT collection, className, month,', 'SELECT brand, collection, className, month,')
  .replace('GROUP BY collection, className, month ORDER BY collection, className, month',
    'GROUP BY brand, collection, className, month ORDER BY brand, collection, className, month');

function collectionRows(rows: QueryRow[]) {
  return [...new Set(rows.map(row => row.collection))].map(collection => {
    const selected = rows.filter(row => row.collection === collection);
    return { collection, classes: [...new Set(selected.map(row => row.className))].map(className => ({
      className, months: Array.from({ length: 12 }, (_, index) => {
        const month = index + 1, matches = selected.filter(row => row.className === className && Number(row.month) === month);
        const row = matches[0];
        const value = matches.length === 0 ? 0 : matches.length === 1 && Number(row.invalidRecords) === 0
          && row.purchase !== null && Number.isFinite(Number(row.purchase)) ? Number(row.purchase) : null;
        return { month, value: value === 0 ? 0 : value };
      }),
    })) };
  });
}
async function queryRows(client: Pick<BigQuery, 'createQueryJob'>, options: Query) {
  const [dry] = await client.createQueryJob({ ...options, dryRun: true });
  const bytes = Number(dry.metadata.statistics?.totalBytesProcessed);
  if (!Number.isFinite(bytes) || bytes > MAX_COLLECTION_PURCHASE_BYTES) throw new InventoryReceiptReadError('La consulta de compras por colección excede el límite de lectura.', 413);
  const [job] = await client.createQueryJob(options), [data] = await job.getQueryResults();
  return data as (QueryRow & { brand?: string })[];
}
export function createCollectionPurchasesReader(client: Pick<BigQuery, 'createQueryJob'>, location: string) {
  return async (filters: CollectionPurchaseFilters): Promise<CollectionPurchasesResponse> => {
    const options = { query: COLLECTION_PURCHASE_QUERY, location, maximumBytesBilled: String(MAX_COLLECTION_PURCHASE_BYTES),
      useQueryCache: false, params: { ...filters, totalBrand: '__TOTAL_BRAND__' } };
    return { ...filters, source: 'bigquery', collections: collectionRows(await queryRows(client, options)) };
  };
}
export function createBatchCollectionPurchasesReader(client: Pick<BigQuery, 'createQueryJob'>, location: string) {
  return async ({ brands, className, year }: { brands: string[]; className: string; year: number }) => {
    const rows = await queryRows(client, { query: BATCH_COLLECTION_PURCHASE_QUERY, location, maximumBytesBilled: String(MAX_COLLECTION_PURCHASE_BYTES),
      useQueryCache: false, params: { brands, className, year, totalBrand: '__TOTAL_BRAND__' } });
    return { source: 'bigquery' as const, className, year, responses: brands.map(brand => ({ brand, className, year,
      source: 'bigquery' as const, collections: collectionRows(rows.filter(row => row.brand === brand)) })) };
  };
}
