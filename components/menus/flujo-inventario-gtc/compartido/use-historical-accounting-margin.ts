'use client';
import { useEffect, useState } from 'react';
import type { AccountingMarginResponse } from '../../../../lib/menus/flujo-inventario/planificacion/inventory-accounting-margin';
import { usePlanningDataCache } from './planning-data-cache-context';
import { usePlanningRevision } from './use-planning-cache';
export function useHistoricalAccountingMargin(active: boolean, brand: string, className: string, year: number) {
  const planningDataCache=usePlanningDataCache();
  const planningFetch=planningDataCache.fetch;
  const revision = usePlanningRevision('toolbox'), key = JSON.stringify([brand, className, year, revision]);
  const [entry, setEntry] = useState<{ key: string; response: AccountingMarginResponse } | null>(null);
  const [failure, setFailure] = useState<{ key: string; message: string } | null>(null);
  useEffect(() => {
    if (!active || year !== 2026 || !brand || className.startsWith('__')) return;
    const controller = new AbortController();
    planningFetch('/api/inventory-accounting-margin?' + new URLSearchParams({ marca: brand, clase: className, anio: String(year) }))
      .then(async result => { const body = await result.json();
        if (!result.ok) throw new Error(body.error || 'Margen contable histórico no disponible.');
        if (body.source !== 'bigquery' || body.brand !== brand || body.className !== className || body.year !== year || !Array.isArray(body.months)) throw new Error('Margen contable incompatible con la selección.');
        if (!controller.signal.aborted) { setEntry({ key, response: body }); setFailure(null); }
      }).catch(error => { if (!controller.signal.aborted) setFailure({ key, message: error instanceof Error ? error.message : 'Error de lectura del margen contable.' }); });
    return () => controller.abort();
  }, [active, brand, className, year, key,planningFetch]);
  return { response: active && entry?.key === key && planningDataCache.isCurrent(entry.response.cacheVersion, 'toolbox') ? entry.response : null,
    error: active && failure?.key === key ? failure.message : null };
}
