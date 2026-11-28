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

export function preloadInventoryEntry(read: Reader = planningDataCache.read, year = new Date().getFullYear(), allowDefaultBrand = true) {
  // Start the existing default selection alongside the catalog instead of waiting for its SQL query.
  return Promise.allSettled([
    read('/api/inventory-history/options'),
    allowDefaultBrand ? preloadPlanningData('KEDS', 'CALZADO', year, [2024, 2025, 2026], read) : Promise.resolve([]),
  ]);
}
