'use client';

import { useEffect, useRef, useState } from 'react';
import { isGtcCatalog } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import type { GtcCatalog } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import { readOnlyFetch } from './read-only-request';
import { CURRENT_PLANNING_MODEL, planningModelKey } from './planning-data-model';
import type { PlanningModelIdentity } from './planning-data-model';

const CLIENT_CACHE_MS = 60_000;
export function useGtcCatalog(active: boolean, brand: string,identity:PlanningModelIdentity=CURRENT_PLANNING_MODEL) {
  const key=planningModelKey(identity,brand);
  const cache = useRef(new Map<string, { body: GtcCatalog; checkedAt: number }>());
  const [result, setResult] = useState<{ key: string; body: GtcCatalog } | null>(null);
  const [failure, setFailure] = useState<{ key: string; message: string } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [loadingKey, setLoadingKey] = useState<string | null>(null);
  useEffect(() => {
    if (!active || !brand) return;
    const cached = cache.current.get(key);
    if (cached && Date.now() - cached.checkedAt < CLIENT_CACHE_MS && Date.parse(cached.body.expiresAt) > Date.now()) {
      setResult({ key, body: structuredClone(cached.body) }); setFailure(null); setLoadingKey(null); return;
    }
    const controller = new AbortController();
    let timedOut = false;
    const timer = window.setTimeout(() => {
      timedOut = true; controller.abort();
      setFailure({ key, message: 'La consulta del catálogo agotó el tiempo de espera. Reintenta; la hoja agregada permanece conservada.' });
      setLoadingKey(null);
    }, 35_000);
    setLoadingKey(key); setFailure(null);
    readOnlyFetch('/api/flujo-inventario-gtc/options?' + new URLSearchParams({ marca: brand }),
      { signal: controller.signal, cache: 'no-store' })
      .then(async response => {
        const body: unknown = await response.json();
        if (!response.ok) throw new Error(body && typeof body === 'object' && 'error' in body ? String(body.error) : 'No se pudieron consultar las clasificaciones.');
        if (!isGtcCatalog(body, brand)) throw new Error('El catálogo recibido no corresponde a la marca seleccionada.');
        if (!controller.signal.aborted) {
          cache.current.set(key, { body:structuredClone(body), checkedAt: Date.now() });
          if (cache.current.size > 50) cache.current.delete(cache.current.keys().next().value!);
          setResult({ key, body });
        }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted && !timedOut) setFailure({ key, message: error instanceof Error ? error.message : 'No se pudo consultar el catálogo comercial.' });
      })
      .finally(() => { window.clearTimeout(timer); if (!controller.signal.aborted) setLoadingKey(null); });
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [active, brand, attempt,key]);
  useEffect(() => {
    if (!active) return;
    const refresh = () => { if (document.visibilityState === 'visible') setAttempt(value => value + 1); };
    const timer = window.setInterval(refresh, CLIENT_CACHE_MS);
    window.addEventListener('focus', refresh);
    return () => { window.clearInterval(timer); window.removeEventListener('focus', refresh); };
  }, [active,key]);
  const error = failure?.key === key ? failure.message : null;
  return { catalog: result?.key === key ? result.body : null,
    loading: active && Boolean(brand) && !error && (result?.key !== key || loadingKey === key),
    error, retry: () => { cache.current.delete(key); setAttempt(value => value + 1); } };
}
