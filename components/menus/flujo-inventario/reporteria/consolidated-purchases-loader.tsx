'use client';

import { useEffect } from 'react';
import type { CollectionPurchasesResponse } from '@/lib/menus/flujo-inventario/reporteria/inventory-collection-purchases';
import { planningFetch } from '../compartido/planning-data-cache';
import { usePlanningRevision } from '../compartido/use-planning-cache';

export type ConsolidatedPurchasesState = { loading: boolean; error: string | null; responses: CollectionPurchasesResponse[] | null };

export function ConsolidatedPurchasesLoader({ brands, className, year, attempt, onUpdate }: {
  brands: string[]; className: string; year: number; attempt: number; onUpdate: (state: ConsolidatedPurchasesState) => void;
}) {
  const brandsKey = JSON.stringify([...brands].sort());
  const revision = usePlanningRevision('purchases');
  useEffect(() => {
    let cancelled = false;
    const selected = JSON.parse(brandsKey) as string[];
    const params = new URLSearchParams({ clase: className, anio: String(year) });
    selected.forEach(brand => params.append('marcas', brand));
    onUpdate({ loading: true, error: null, responses: null });
    planningFetch(`/api/inventory-collection-purchases?${params}`, attempt > 0)
      .then(async result => {
        const body = await result.json();
        const responses = body.responses as CollectionPurchasesResponse[];
        if (!result.ok || body.source !== 'bigquery' || body.className !== className || body.year !== year
          || !Array.isArray(responses) || responses.length !== selected.length
          || new Set(responses.map(item => item.brand)).size !== selected.length
          || responses.some(item => !selected.includes(item.brand) || item.source !== 'bigquery' || item.className !== className
            || item.year !== year || !Array.isArray(item.collections))) {
          throw new Error(body.error || 'Compras incompatibles con las marcas seleccionadas.');
        }
        if (!cancelled) onUpdate({ loading: false, error: null, responses });
      }).catch((error: unknown) => { if (!cancelled) onUpdate({ loading: false, responses: null,
        error: error instanceof Error ? error.message : 'No se pudieron cargar las compras por colección.' }); });
    return () => { cancelled = true; };
  }, [brandsKey, className, year, attempt, revision, onUpdate]);
  return null;
}
