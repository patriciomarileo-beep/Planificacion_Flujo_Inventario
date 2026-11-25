'use client';

import { useEffect, useState } from 'react';
import type { InventoryBudget } from '@/lib/menus/flujo-inventario/compartido/inventory-budget';
import { planningFetch } from './planning-data-cache';
import { usePlanningRevision } from './use-planning-cache';

export function useInventoryBudget(active: boolean, brand: string, className: string) {
  const [budget, setBudget] = useState<InventoryBudget | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadedKey, setLoadedKey] = useState('');
  const [loadedSelection, setLoadedSelection] = useState('');
  const [attempt, setAttempt] = useState(0);
  const revision = usePlanningRevision('toolbox');
  const key = `${brand}|${className}|${attempt}|${revision}`;
  const selection = JSON.stringify([brand, className]);
  const response = loadedSelection === selection ? budget : null;

  useEffect(() => {
    if (!active || !brand || !className || loadedKey === key) return;
    const controller = new AbortController();
    setLoading(true); setError(null);
    const params = new URLSearchParams({ marca: brand, clase: className, anio: '2027' });
    planningFetch(`/api/inventory-budget?${params}`, attempt > 0)
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || 'No se pudo consultar Toolbox.');
        if (body.source !== 'bigquery' || body.scenario !== '2027_E' || body.year !== 2027
          || body.brand !== brand || body.className !== className || !Array.isArray(body.rows)) {
          throw new Error('Respuesta Toolbox incompatible con la selección actual.');
        }
        return body as InventoryBudget;
      })
      .then((body) => { if (!controller.signal.aborted) { setBudget(body); setLoadedSelection(selection); setLoadedKey(key); setLoading(false); } })
      .catch((cause: unknown) => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Error de lectura Toolbox.'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [active, brand, className, loadedKey, key, selection]);

  return { budget: response, loading: !response && loading, error, retry: () => setAttempt((value) => value + 1) };
}
