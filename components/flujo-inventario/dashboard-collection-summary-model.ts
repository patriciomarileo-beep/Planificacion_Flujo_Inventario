import type { CollectionPurchases } from '@/lib/inventory-collection-purchases';

export function collectionPurchaseMonths(collection: string, fullYear = false): number[] {
  const start = !fullYear && /^VERANO\s*\d{4}$/i.test(collection) ? 7 : 1;
  const count = !fullYear && /^(INVIERNO|VERANO)\s*\d{4}$/i.test(collection) ? 6 : 12;
  return Array.from({ length: count }, (_, index) => start + index);
}
export function defaultPurchaseCollection(collections: readonly CollectionPurchases[], year: number): string {
  return collections.find(item => new RegExp(`^VERANO\\s*${year}$`, 'i').test(item.collection))?.collection
    ?? collections.find(item => new RegExp(`^INVIERNO\\s*${year}$`, 'i').test(item.collection))?.collection
    ?? collections.find(item => item.collection.endsWith(String(year)))?.collection ?? collections[0]?.collection ?? '';
}
const sum = (values: Array<number | null>) => {
  if (values.some(value => value === null || !Number.isFinite(value))) return null;
  const result = values.reduce<number>((total, value) => total + value!, 0);
  return Number.isFinite(result) ? result : null;
};
export function buildCollectionPurchaseSummary(data: CollectionPurchases, months: readonly number[]) {
  const order = ['CALZADO', 'VESTUARIO', 'ACCESORIOS'];
  const rows = [...data.classes].sort((a, b) => {
    const aOrder = order.includes(a.className) ? order.indexOf(a.className) : order.length;
    const bOrder = order.includes(b.className) ? order.indexOf(b.className) : order.length;
    return aOrder - bOrder || a.className.localeCompare(b.className, 'es');
  }).map(row => {
    const values = months.map(month => {
      const matches = row.months.filter(item => item.month === month);
      return matches.length === 1 && matches[0].value !== null && Number.isFinite(matches[0].value) ? matches[0].value : null;
    });
    const total = sum(values);
    return { label: row.className, advance: 0, values, total, approved: 0, toOrder: total === null ? null : total - 0 };
  });
  const total = sum(rows.map(row => row.total));
  return { rows, total: { label: 'Compra total', advance: 0, values: months.map((_, index) => sum(rows.map(row => row.values[index]))),
    total, approved: 0, toOrder: total === null ? null : total - 0 } };
}
