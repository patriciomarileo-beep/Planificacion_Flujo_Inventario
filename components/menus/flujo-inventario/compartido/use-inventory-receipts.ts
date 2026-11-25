'use client';

import { useEffect, useState } from 'react';
import { inventoryReceiptValues } from '@/lib/menus/flujo-inventario/compartido/inventory-receipts';
import type { InventoryReceiptsResponse } from '@/lib/menus/flujo-inventario/compartido/inventory-receipts';
import { planningFetch } from './planning-data-cache';
import { usePlanningRevision } from './use-planning-cache';

export function useInventoryReceipts(active: boolean, brand: string, className: string) {
  const revision = usePlanningRevision('all');
  const selection = JSON.stringify([brand, className]);
  const [responses, setResponses] = useState<Record<string, { key: string; response: InventoryReceiptsResponse }>>({});
  const [failure, setFailure] = useState<{ key: string; message: string } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const key = JSON.stringify([selection, revision, attempt]);
  const entry = responses[selection];
  const response = entry?.response ?? null;
  const fresh = entry?.key === key;
  const error = failure?.key === key ? failure.message : null;
  useEffect(() => {
    if (!active || !brand || !className || fresh) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ marca: brand, clase: className });
    setFailure(null);
    planningFetch(`/api/inventory-receipts?${params}`, attempt > 0)
      .then(async result => {
        const body = await result.json();
        if (!result.ok || body.source !== 'bigquery' || body.brand !== brand || body.className !== className || !Array.isArray(body.months)) {
          throw new Error(body.error || 'Ingresos incompatibles con los filtros seleccionados.');
        }
        if (!controller.signal.aborted) setResponses(current => ({ ...current, [selection]: { key, response: body } }));
      })
      .catch(cause => { if (!controller.signal.aborted) setFailure({ key, message: cause instanceof Error ? cause.message : 'No se pudieron leer los ingresos.' }); });
    return () => controller.abort();
  }, [active, brand, className, key, fresh, selection, attempt]);
  return { values: inventoryReceiptValues(response), loading: active && !response && !error, error,
    retry: () => { setFailure(null); setAttempt(value => value + 1); } };
}
