import type { CollectionPurchasesResponse } from '@/lib/menus/flujo-inventario/reporteria/inventory-collection-purchases';

export function consolidateCollectionPurchases(responses: readonly CollectionPurchasesResponse[], className: string, year: number): CollectionPurchasesResponse {
  const collections = [...new Set(responses.flatMap(response => response.collections.map(item => item.collection)))].sort();
  return { source: 'bigquery', brand: 'MARCAS SELECCIONADAS', className, year,
    collections: collections.map(collection => {
      const entries = responses.flatMap(response => response.collections.filter(item => item.collection === collection));
      const classes = [...new Set(entries.flatMap(item => item.classes.map(group => group.className)))].sort();
      return { collection, classes: classes.map(name => ({ className: name,
        months: Array.from({ length: 12 }, (_, index) => {
          const month = index + 1;
          const values = entries.flatMap(item => item.classes.filter(group => group.className === name)
            .flatMap(group => group.months.filter(point => point.month === month).map(point => point.value)));
          const value = values.some(amount => typeof amount !== 'number' || !Number.isFinite(amount)) ? null
            : values.reduce<number>((sum, amount) => sum + amount!, 0);
          return { month, value };
        }),
      })) };
    }) };
}
