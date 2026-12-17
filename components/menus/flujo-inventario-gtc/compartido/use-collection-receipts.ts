'use client';

import { useEffect, useRef, useState } from 'react';
import { isReceiptResponse, receiptKey, receiptParams } from './collection-receipts';
import type { ReceiptFilters, ReceiptResponse } from './collection-receipts';
import { isReceiptComposition, receiptCompositionKey, receiptCompositionParams } from './receipt-distribution';
import type { ReceiptComposition, ReceiptCompositionFilters } from './receipt-distribution';
import { readOnlyFetch, planningModelFetcher } from './read-only-request';
import { usePlanningDataCache } from './planning-data-cache-context';

export type ReceiptCache = Map<string, ReceiptResponse>;
export type ReceiptCompositionCache = Map<string, ReceiptComposition>;
function useFinancialReceipts<F,R extends { expiresAt: string }>(filters: F | null, retained: Map<string,R> | undefined,
  contract: {key:(f:F)=>string;params:(f:F)=>URLSearchParams;valid:(body:unknown,f:F)=>body is R}) {
  const {identity}=usePlanningDataCache();
  const own = useRef<Map<string,R>>(new Map()), refresh = useRef<string | null>(null);
  const cache = retained ?? own.current, key = filters ? contract.key(filters) : '';
  const [result, setResult] = useState<{ key: string; body?: R; error?: string }>({ key: '' });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!filters) return;
    const cached = cache.get(key);
    if (refresh.current !== key && cached && Date.parse(cached.expiresAt) > Date.now()) {
      setResult({ key, body: structuredClone(cached) }); return;
    }
    const controller = new AbortController(); if (refresh.current === key) refresh.current = null;
    setResult({ key });
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const debounce = setTimeout(() => {
      timeout = setTimeout(() => { controller.abort(); setResult({ key, error: 'La lectura de ingresos financieros agotó el tiempo de espera. El escenario local no cambió.' }); }, 25_000);
      const params = contract.params(filters);
      if(attempt>0)params.set('actualizar','1');

      planningModelFetcher(readOnlyFetch,identity.model)('/api/flujo-inventario-gtc/receipts?' + params, { signal: controller.signal, cache: 'no-store' })
        .then(async response => {
          const body: unknown = await response.json();
          if (!response.ok) {
            if (response.status === 401 || response.status === 403) cache.clear();
            throw new Error(body && typeof body === 'object' && 'error' in body ? String(body.error) : 'No se pudieron consultar las ingresos financieros.');
          }
          if (!contract.valid(body, filters)) throw new Error('Ingresos financieros incompatibles con los filtros solicitados.');
          if (!controller.signal.aborted) {
            if (cache.size >= 40) cache.delete(cache.keys().next().value!);
            cache.set(key, structuredClone(body)); setResult({ key, body });
          }
        }).catch(error => { if (!controller.signal.aborted) setResult({ key, error: error instanceof Error ? error.message : 'Error de lectura de ingresos financieros.' }); })
        .finally(() => { if (timeout) clearTimeout(timeout); });
    }, 250);
    return () => { controller.abort(); clearTimeout(debounce); if (timeout) clearTimeout(timeout); };
    // The key includes every filter; edits to financial assumptions never trigger a read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, cache, attempt,identity.model]);
  return { data: result.key === key ? result.body ?? null : null, error: result.key === key ? result.error ?? null : null,
    loading: Boolean(key) && (result.key !== key || !result.body && !result.error),
    retry: () => { cache.delete(key); refresh.current = key; setResult({ key }); setAttempt(value => value + 1); } };
}

export function useCollectionReceipts(filters: ReceiptFilters | null, retained?: ReceiptCache) {
  return useFinancialReceipts(filters,retained,{key:receiptKey,params:receiptParams,valid:isReceiptResponse});
}
export function useReceiptComposition(filters: ReceiptCompositionFilters | null, retained?: ReceiptCompositionCache, revision='', expectedVersion?: string) {
  return useFinancialReceipts(filters,retained,{key:f=>receiptCompositionKey(f)+'|'+revision+'|'+(expectedVersion??''),params:receiptCompositionParams,
    valid:(body,f):body is ReceiptComposition=>isReceiptComposition(body,f)&&(!expectedVersion||body.historyVersion===expectedVersion)});
}
