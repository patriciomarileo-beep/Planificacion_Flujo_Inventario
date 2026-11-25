'use client';

import { useEffect, useState } from 'react';
import type { CollectionPurchasesResponse } from '@/lib/menus/flujo-inventario/reporteria/inventory-collection-purchases';
import { planningFetch } from './planning-data-cache';
import { usePlanningRevision } from './use-planning-cache';

export interface CollectionPurchasesState { response: CollectionPurchasesResponse | null; loading: boolean; error: string | null; retry: () => void }
export function useCollectionPurchases(active: boolean, brand: string, className: string, year: number): CollectionPurchasesState {
  const revision = usePlanningRevision('purchases');
  const selection = JSON.stringify([brand, className, year]);
  const [responses, setResponses] = useState<Record<string, { key: string; response: CollectionPurchasesResponse }>>({});
  const [failure, setFailure] = useState<{ key: string; message: string } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const key = JSON.stringify([selection, revision, attempt]);
  const entry = responses[selection];
  const response = entry?.response ?? null, error = failure?.key === key ? failure.message : null;
  const fresh = entry?.key === key;
  useEffect(() => {
    if (!active || !brand || !className || fresh) return;
    const controller = new AbortController(), params = new URLSearchParams({ marca: brand, clase: className, anio: String(year) });
    setFailure(null);
    planningFetch(`/api/inventory-collection-purchases?${params}`, attempt > 0).then(async result => {
      const body = await result.json();
      if (!result.ok || body.source !== 'bigquery' || body.brand !== brand || body.className !== className || body.year !== year || !Array.isArray(body.collections)) {
        throw new Error(body.error || 'Compras incompatibles con los filtros seleccionados.');
      }
      if (!controller.signal.aborted) setResponses(current => ({ ...current, [selection]: { key, response: body } }));
    }).catch(cause => { if (!controller.signal.aborted) setFailure({ key, message: cause instanceof Error ? cause.message : 'No se pudieron leer las compras.' }); });
    return () => controller.abort();
  }, [active, brand, className, year, key, fresh, selection, attempt]);
  return { response, error, loading: active && !response && !error, retry: () => {
    setFailure(null); setAttempt(value => value + 1);
  } };
}
