import type { InventoryReceiptsResponse } from '@/lib/menus/flujo-inventario/compartido/inventory-receipts';
import type { ReceiptCollectionDetail } from '@/lib/menus/flujo-inventario/compartido/inventory-annual-plan';

/** Preserve the visible reference values, including their original source and precision. */
export function receiptCollectionSnapshot(response: InventoryReceiptsResponse, year: number, month: number): ReceiptCollectionDetail[] {
  return (response.collections ?? []).flatMap(group => {
    if (!group.months.some(point => point.year === year && point.value !== null && (point.value !== 0 || point.sources?.includes('MANUAL')))) return [];
    const point = group.months.find(item => item.year === year && item.month === month);
    return point && typeof point.value === 'number' && Number.isFinite(point.value)
      ? [{ collection: group.collection, value: point.value, sources: [...new Set(point.sources ?? [])] }] : [];
  });
}
