'use client';

import { useEffect, useRef, useState } from 'react';
import { gtcHistoryKey, gtcHistoryParams, isGtcHistoryResponse } from './gtc-history-model';
import type { GtcHistoryFilters, GtcHistoryResponse } from './gtc-history-model';
import { readOnlyFetch } from './read-only-request';

export type GtcHistoryCache = Map<string, { body: GtcHistoryResponse; checkedAt: number }>;

export function useGtcHistory(filters: GtcHistoryFilters | null, active: boolean, retainedCache?: GtcHistoryCache) {
  const key = filters ? gtcHistoryKey(filters) : '';
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; body: GtcHistoryResponse } | null>(null);
  const [failure, setFailure] = useState<{ key: string; message: string } | null>(null);
  const [loadingKey, setLoadingKey] = useState('');
  const ownCache = useRef<GtcHistoryCache>(new Map());
  const cache = retainedCache ?? ownCache.current;
  const refreshKey = useRef<string | null>(null);
  useEffect(() => {
    if (!active || !filters || !key) return;
    const cached = cache.get(key);
    if (cached && Date.now() - cached.checkedAt < 300_000 && Date.parse(cached.body.expiresAt) > Date.now()) {
      setResult({ key, body: structuredClone(cached.body) }); setFailure(null); setLoadingKey(''); return;
    }
    const controller = new AbortController();
    const forceRefresh = refreshKey.current === key;
    if (forceRefresh) refreshKey.current = null;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    setFailure(null); setLoadingKey(key);
    // Avoid billing transient parent/child filter combinations during rapid changes.
    const debounce = setTimeout(() => {
      timeout = setTimeout(() => {
        controller.abort(); setFailure({ key, message: 'La consulta histórica agotó el tiempo de espera. El plan local no cambió.' }); setLoadingKey('');
      }, 25_000);
      const params = gtcHistoryParams(filters);
      if (forceRefresh) params.set('actualizar', '1');
      readOnlyFetch('/api/flujo-inventario-gtc/history?' + params, { signal: controller.signal, cache: 'no-store' })
        .then(async response => {
          const body: unknown = await response.json();
          if (!response.ok) {
            if (response.status === 401 || response.status === 403) cache.clear();
            throw new Error(body && typeof body === 'object' && 'error' in body ? String(body.error) : 'No se pudo consultar el histórico.');
          }
          if (!isGtcHistoryResponse(body, filters)) throw new Error('La respuesta histórica no coincide con los filtros o períodos solicitados.');
          if (!controller.signal.aborted) {
            if (cache.size >= 40) cache.delete(cache.keys().next().value!);
            cache.set(key, { body: structuredClone(body), checkedAt: Date.now() });
            setResult({ key, body });
          }
        })
        .catch(error => { if (!controller.signal.aborted) setFailure({ key, message: error instanceof Error ? error.message : 'Error de lectura histórica.' }); })
        .finally(() => { if (timeout) clearTimeout(timeout); if (!controller.signal.aborted) setLoadingKey(''); });
    }, 250);
    return () => { controller.abort(); clearTimeout(debounce); if (timeout) clearTimeout(timeout); };
    // The key contains every request field; financial edits are intentionally not dependencies.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, key, attempt, cache]);
  const error = failure?.key === key ? failure.message : null;
  return { data: result?.key === key ? result.body : null, error,
    loading: active && Boolean(key) && !error && (result?.key !== key || loadingKey === key),
    retry: () => { refreshKey.current = key; cache.delete(key); setResult(null); setFailure(null); setAttempt(value => value + 1); } };
}
