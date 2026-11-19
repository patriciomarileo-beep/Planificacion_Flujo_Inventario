import { planningDataCache } from './planning-data-cache';

type Reader = typeof planningDataCache.read;

export function planningPreloadUrls(brand: string, className: string, year: number, historyYears: number[]) {
  if (!brand || !className) return [];
  const url = (path: string, selectedYear: number) => `${path}?${new URLSearchParams({ marca: brand, clase: className, anio: String(selectedYear) })}`;
  return [
    ...[...new Set(historyYears)].map(value => url('/api/inventory-history', value)),
    ...[...new Set([year, 2024, 2025])].map(value => url('/api/flujo-inventario-sales', value)),
    url('/api/inventory-budget', 2027),
  ];
}

// Prefetch failures remain retryable; foreground consumers own the visible error state.
export function preloadPlanningData(brand: string, className: string, year: number, historyYears: number[], read: Reader = planningDataCache.read) {
  return Promise.allSettled(planningPreloadUrls(brand, className, year, historyYears).map(url => read(url)));
}

export function preloadInventoryEntry(read: Reader = planningDataCache.read, year = new Date().getFullYear()) {
  // Only speculate after the server has returned this user's authorized brands.
  return Promise.allSettled([
    read('/api/inventory-history/options').then(body => {
      const options = body.combinations;
      if (body.source !== 'bigquery' || !Array.isArray(options)) return;
      const valid = options.filter((row): row is { brand: string; className: string; year: number } =>
        row && typeof row.brand === 'string' && typeof row.className === 'string' && Number.isInteger(row.year));
      const brands = [...new Set(valid.map(row => row.brand))].sort(new Intl.Collator('es-CL').compare);
      const brand = brands.includes('KEDS') ? 'KEDS' : brands[0];
      const classes = [...new Set(valid.filter(row => row.brand === brand).map(row => row.className))].sort();
      const className = classes.includes('CALZADO') ? 'CALZADO' : classes[0];
      if (!brand || !className) return;
      const years = valid.filter(row => row.brand === brand && row.className === className && row.year >= 2024 && row.year <= 2026).map(row => row.year);
      return preloadPlanningData(brand, className, year, years, read);
    }),
  ]);
}
