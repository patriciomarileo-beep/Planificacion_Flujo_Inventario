import type { CollectionPurchases } from '@/lib/menus/flujo-inventario/reporteria/inventory-collection-purchases';

const isAsciiDigit = (char: string) => char >= '0' && char <= '9';
function seasonSuffix(collection: string, season: 'VERANO' | 'INVIERNO'): string | undefined {
  const prefix = collection.slice(0, season.length);
  if (prefix.length !== season.length) return undefined;
  const sameLetters = Array.from(prefix).every((char, index) => char === season.charAt(index) || char === season.charAt(index).toLowerCase());
  return sameLetters ? collection.slice(season.length).trimStart() : undefined;
}
function hasSeasonYear(collection: string, season: 'VERANO' | 'INVIERNO'): boolean {
  const suffix = seasonSuffix(collection, season);
  return suffix !== undefined && suffix.length === 4 && Array.from(suffix).every(isAsciiDigit);
}
export function collectionPurchaseMonths(collection: string, fullYear = false): number[] {
  const summer = !fullYear && hasSeasonYear(collection, 'VERANO');
  const start = summer ? 7 : 1;
  const count = !fullYear && (summer || hasSeasonYear(collection, 'INVIERNO')) ? 6 : 12;
  return Array.from({ length: count }, (_, index) => start + index);
}
export function isCollectionForYear(collection: string, year: number): boolean {
  const match = collection.trim().match(/(?:^|\D)(\d{4})$/);
  return Number.isInteger(year) && match?.[1] === String(year);
}
export function defaultPurchaseCollection(collections: readonly CollectionPurchases[], year: number): string {
  const eligible = collections.filter(item => isCollectionForYear(item.collection, year));
  return eligible.find(item => seasonSuffix(item.collection, 'VERANO') === String(year))?.collection
    ?? eligible.find(item => seasonSuffix(item.collection, 'INVIERNO') === String(year))?.collection
    ?? eligible[0]?.collection ?? '';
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
