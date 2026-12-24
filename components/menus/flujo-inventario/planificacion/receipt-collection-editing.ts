import type { InventoryReceiptsResponse } from '@/lib/menus/flujo-inventario/compartido/inventory-receipts';
import type { AnnualPlanMonth } from '@/lib/menus/flujo-inventario/compartido/inventory-annual-plan';
import { receiptCollectionName } from '../compartido/receipt-collection-name';

// The key is JSON to avoid collisions with collection names containing separators.
export const collectionDraftKey = (year: number, month: number, name: string | null) => JSON.stringify([year, month, name]);
export type CollectionDrafts = Record<string, string>;

export function effectiveCollectionResponse(response: InventoryReceiptsResponse, year: number, saved: readonly AnnualPlanMonth[], drafts: CollectionDrafts): InventoryReceiptsResponse {
  const names = new Set<string | null>((response.collections ?? []).map(group => receiptCollectionName(group.collection)));
  for (const month of saved) if (month.year === year) for (const entry of month.receiptCollectionDetails ?? []) names.add(receiptCollectionName(entry.collection));
  for (const key of Object.keys(drafts)) { const [y, , name] = JSON.parse(key); if (y === year) names.add(receiptCollectionName(name)); }
  const collections = [...names].map(collection => ({ collection, months: Array.from({ length: 12 }, (_, i) => {
    const month = i + 1, key = collectionDraftKey(year, month, collection);
    const savedMonth = saved.find(row => row.year === year && row.month === month);
    const source = (response.collections ?? []).filter(group => receiptCollectionName(group.collection) === collection)
      .flatMap(group => group.months.filter(point => point.year === year && point.month === month));
    const stored = (savedMonth?.receiptCollectionDetails ?? []).filter(entry => receiptCollectionName(entry.collection) === collection);
    const points = savedMonth?.receiptCollectionDetails !== undefined ? stored : source;
    const present = points.filter(point => typeof point.value === 'number' && Number.isFinite(point.value));
    const valueBeforeDraft = present.length ? present.reduce((sum, point) => sum + point.value!, 0) : null;
    const draft = drafts[key];
    const value = draft === undefined ? valueBeforeDraft : draft.trim() !== '' && Number.isFinite(Number(draft)) && Number(draft) >= 0 ? Number(draft) : null;
    return { year, month, value, sources: draft === undefined ? [...new Set(present.flatMap(point => point.sources ?? []))] : ['MANUAL'] };
  }) }));
  return { ...response, collections };
}

export function collectionMonthTotal(response: InventoryReceiptsResponse, year: number, month: number): number {
  return (response.collections ?? []).reduce((sum, group) => sum + (group.months.find(point => point.year === year && point.month === month)?.value ?? 0), 0);
}
