import { parseInventoryReceiptFilters } from '../compartido/inventory-receipts';
import type { InventoryReceiptFilters } from '../compartido/inventory-receipts';

export interface CollectionPurchaseFilters extends InventoryReceiptFilters { year: number }
export interface CollectionPurchaseClass { className: string; months: Array<{ month: number; value: number | null }> }
export interface CollectionPurchases { collection: string; classes: CollectionPurchaseClass[] }
export interface CollectionPurchasesResponse extends CollectionPurchaseFilters {
  source: 'bigquery'; collections: CollectionPurchases[]; cacheVersion?: string | null;
}
export function parseCollectionPurchaseFilters(params: URLSearchParams): CollectionPurchaseFilters | null {
  const filters = parseInventoryReceiptFilters(params), year = Number(params.get('anio'));
  return filters && Number.isInteger(year) && year >= 2000 && year <= 2100 ? { ...filters, year } : null;
}
