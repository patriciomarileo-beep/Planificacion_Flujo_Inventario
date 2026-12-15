'use client';

import { useEffect, useState } from 'react';
import type { AccountingMarginResponse } from '@/lib/menus/flujo-inventario/planificacion/inventory-accounting-margin';
import { planningFetch } from './planning-data-cache';
import { usePlanningRevision } from './use-planning-cache';

export function useAccountingMargin(active: boolean, brand: string, className: string, year: number, metric: 'accounting-margin' | 'royalty' = 'accounting-margin', historicalComparison = false) {
  const revision = usePlanningRevision('toolbox');
  const [attempt, setAttempt] = useState(0);
  const selection = JSON.stringify([brand, className, year, metric, historicalComparison]);
  const key = JSON.stringify(['real-fr-estimate-value', brand, className, year, metric, historicalComparison, revision, attempt]);
  const [entry, setEntry] = useState<{ selection: string; key: string; response: AccountingMarginResponse } | null>(null);
  const [failure, setFailure] = useState<{ key: string; message: string } | null>(null);
  const response = entry?.selection === selection ? entry.response : null;
  const error = failure?.key === key ? failure.message : null;
  useEffect(() => {
    if (!active || !brand || !className) return;
    const controller = new AbortController();
    setFailure(null);
    const params = new URLSearchParams({ marca: brand, clase: className, anio: String(year), fuente: 'real-fr-estimate-value' });
    if (metric === 'royalty') {
      params.set('metrica', 'royalty');
      if (year === 2024 || year === 2025) params.set('historico', '1');
    }
    if (historicalComparison) params.set('historico', '1');
    planningFetch(`/api/inventory-accounting-margin?${params}`, attempt > 0)
      .then(async result => {
        const body = await result.json();
        if (!result.ok) throw new Error(body.error || 'No se pudo leer el margen contable.');
        if (body.source !== 'bigquery' || body.brand !== brand || body.className !== className || body.year !== year
          || body.scenario !== `${year}E` || !Array.isArray(body.months) || body.months.length !== 12) {
          throw new Error('Margen contable incompatible con los filtros seleccionados.');
        }
        if (!controller.signal.aborted) setEntry({ selection, key, response: body });
      })
      .catch((reason: unknown) => { if (!controller.signal.aborted) setFailure({ key, message: reason instanceof Error ? reason.message : 'Error al leer el margen contable.' }); });
    return () => controller.abort();
  }, [active, brand, className, year, metric, historicalComparison, revision, attempt, key, selection]);
  return { response, error, loading: active && !response && !error, retry: () => setAttempt(value => value + 1) };
}
