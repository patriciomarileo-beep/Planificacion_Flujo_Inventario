'use client';
import { isCommercialComposition } from './commercial-distribution';
import type { CommercialComposition } from './commercial-distribution';

import { useEffect, useRef, useState } from 'react';
import { isAllocationResponse } from './gtc-allocation-model';
import type { GtcAllocationResponse } from './gtc-allocation-model';
import { gtcHistoryKey, gtcHistoryParams } from './gtc-history-model';
import type { GtcHistoryFilters } from './gtc-history-model';
import { readOnlyFetch } from './read-only-request';

export type AllocationCache = Map<string, GtcAllocationResponse>;
export type CommercialCompositionCache = Map<string, CommercialComposition>;
export function useCommercialComposition(filters:GtcHistoryFilters|null, retained?:CommercialCompositionCache, revision='') {
  return useAllocationRead(filters,retained,true,revision);
}
export function useAllocationReference(filters: GtcHistoryFilters | null, retained?: AllocationCache) {
  return useAllocationRead(filters,retained,false,'');
}
function useAllocationRead<C extends boolean>(filters: GtcHistoryFilters | null, retained: Map<string, C extends true ? CommercialComposition : GtcAllocationResponse> | undefined, composition:C, revision:string) {
  type Body = C extends true ? CommercialComposition : GtcAllocationResponse;
  const own = useRef<Map<string,Body>>(new Map()), refresh = useRef<string | null>(null);
  const cache = retained ?? own.current, key = filters ? (composition?JSON.stringify([gtcHistoryKey(filters),revision]):gtcHistoryKey(filters)) : '';
  const [result, setResult] = useState<{ key: string; body?: Body; error?: string }>({ key: '' });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!filters) return;
    const cached = cache.get(key);
    if (refresh.current !== key && cached && Date.parse(cached.expiresAt) > Date.now()) {
      setResult({ key, body: structuredClone(cached) }); return;
    }
    const controller = new AbortController(), force = refresh.current === key; if (force) refresh.current = null;
    setResult({ key });
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const debounce = setTimeout(() => {
      timeout = setTimeout(() => { controller.abort(); setResult({ key, error: 'La lectura de participaciones agotó el tiempo de espera. El escenario local no cambió.' }); }, 25_000);
      const params = gtcHistoryParams(filters); params.set('detalle', composition?'composicion-comercial':'participaciones');
      if (force) params.set('actualizar', '1');
      readOnlyFetch('/api/flujo-inventario-gtc/history?' + params, { signal: controller.signal, cache: 'no-store' })
        .then(async response => {
          const body: unknown = await response.json();
          if (!response.ok) {
            if (response.status === 401 || response.status === 403) cache.clear();
            throw new Error(body && typeof body === 'object' && 'error' in body ? String(body.error) : 'No se pudieron consultar las participaciones.');
          }
          if (!(composition ? isCommercialComposition(body, filters) : isAllocationResponse(body, filters))) throw new Error('Participaciones incompatibles con los filtros solicitados.');
          if (!controller.signal.aborted) {
            if (cache.size >= 40) cache.delete(cache.keys().next().value!);
            cache.set(key, structuredClone(body as Body)); setResult({ key, body:body as Body });
          }
        }).catch(error => { if (!controller.signal.aborted) setResult({ key, error: error instanceof Error ? error.message : 'Error de lectura de participaciones.' }); })
        .finally(() => { if (timeout) clearTimeout(timeout); });
    }, 250);
    return () => { controller.abort(); clearTimeout(debounce); if (timeout) clearTimeout(timeout); };
    // The key includes every filter; edits to financial assumptions never trigger a read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, cache, attempt]);
  return { data: result.key === key ? result.body ?? null : null, error: result.key === key ? result.error ?? null : null,
    loading: Boolean(key) && (result.key !== key || !result.body && !result.error),
    retry: () => { cache.delete(key); refresh.current = key; setResult({ key }); setAttempt(value => value + 1); } };
}
