'use client';
import { useEffect, useRef, useState } from 'react';
import { readOnlyFetch } from './read-only-request';
import { gtcHistoryParams } from './gtc-history-model';
import type { GtcHistoryFilters } from './gtc-history-model';
import { is2026SegmentReconstruction } from './segment-reconstruction-2026';
import type { SegmentReconstructionData } from './segment-reconstruction-2026';

export type SegmentReconstructionCache = Map<string, SegmentReconstructionData>;
export function useSegmentReconstruction2026(scope: GtcHistoryFilters, cache: SegmentReconstructionCache, includeSavedPlan = false) {
  const key = JSON.stringify([scope.brand, scope.className, scope.year, includeSavedPlan]);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; data: SegmentReconstructionData } | null>(null);
  const [failure, setFailure] = useState<{ key: string; message: string } | null>(null);
  const [busy, setBusy] = useState('');
  const force = useRef(false);
  useEffect(() => {
    if (!is2026SegmentReconstruction(scope)) return;
    const held = cache.get(key);
    if (!force.current && held?.schemaVersion === 2 && held.savedPlanRequested === includeSavedPlan && Date.parse(held.expiresAt) > Date.now()) { setResult({ key, data: held }); return; }
    const controller = new AbortController();
    setBusy(key); setFailure(null);
    const timer = setTimeout(() => {
      const params = gtcHistoryParams(scope); params.set('detalle', 'reconstruccion-2026');
      if (includeSavedPlan) params.set('recuperarPlan', '1');
      if (force.current) params.set('actualizar', '1');
      force.current = false;
      readOnlyFetch('/api/flujo-inventario-gtc/history?' + params, { signal: controller.signal, cache: 'no-store' })
        .then(async response => {
          const data = await response.json();
          if (!response.ok) {
            if (response.status === 401 || response.status === 403) cache.clear();
            throw new Error(data.error || 'No se pudo consultar la reconstrucción.');
          }
          if (data.schemaVersion !== 2 || data.source !== 'bigquery' || data.kind !== 'reconstruction-2026' || data.brand !== scope.brand
            || data.className !== scope.className || data.year !== 2026
            || !['financial', 'commercial', 'original', 'receipts', 'toolbox', 'plan'].every(k => Array.isArray(data[k]))) {
            throw new Error('La respuesta no corresponde al alcance solicitado.');
          }
          if (!includeSavedPlan) {
            data.plan = []; delete data.sources.plan; delete data.errors.plan; data.savedPlanRequested = false;
          }
          if (!controller.signal.aborted) {
            if (cache.size >= 20) cache.delete(cache.keys().next().value!);
            if (!Object.keys(data.errors).length) cache.set(key, data);
            setResult({ key, data });
          }
        })
        .catch(error => { if (!controller.signal.aborted) setFailure({ key, message: error instanceof Error ? error.message : 'Error de lectura.' }); })
        .finally(() => { if (!controller.signal.aborted) setBusy(''); });
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
    // The bundle contains all segments of this exact Brand/Class/year; switching segments reuses it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, attempt, cache]);
  const error = failure?.key === key ? failure.message : null;
  return { data: error ? null : result?.key === key ? result.data : null, error,
    loading: !error && (busy === key || result?.key !== key),
    retry: () => { force.current = true; cache.delete(key); setResult(null); setFailure(null); setAttempt(n => n + 1); } };
}
