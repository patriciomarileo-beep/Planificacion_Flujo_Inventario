'use client';

import type { AnnualPlanFilters } from '@/lib/menus/flujo-inventario/compartido/inventory-annual-plan';

const allowedPaths = ['/api/inventory-annual-plan-versions'];

export async function fetchMonthlyPlanVersions(filters: AnnualPlanFilters, signal: AbortSignal, version?: string): Promise<Response> {
  if (typeof window === 'undefined') throw new Error('Las versiones se consultan desde el navegador.');
  const origin = window.location.origin;
  // Filters can only change query values, never the destination's origin or path.
  const url = new URL('/api/inventory-annual-plan-versions', origin);
  url.search = new URLSearchParams({ marca: filters.brand, clase: filters.className, anio: String(filters.year),
    ...(version === undefined ? {} : { version }),
  }).toString();
  if (url.origin !== origin) throw new Error('Origen de consulta de versiones inválido.');
  if (allowedPaths.includes(url.pathname)) {
    return fetch(url, { method: 'GET', signal, cache: 'no-store', mode: 'same-origin',
      credentials: 'same-origin', redirect: 'error' });
  }
  throw new Error('Ruta de consulta de versiones inválida.');
}
