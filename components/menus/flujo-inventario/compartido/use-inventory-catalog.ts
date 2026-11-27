'use client';

import { useEffect, useState } from 'react';
import { planningFetch, PlanningRequestError } from './planning-data-cache';

interface HistoryOption {
  brand: string;
  className: string;
  year: number;
  rowCount: number;
  monthsWithMovements: number;
}
interface CatalogState { catalog: HistoryOption[] | null; brands: string[] | null; loading: boolean; error: string | null }
const retryable = (cause: unknown) => cause instanceof TypeError
  || (cause instanceof PlanningRequestError && [408, 429, 502, 503, 504].includes(cause.status));

export function useInventoryCatalog(revision: string, read = planningFetch) {
  const [state, setState] = useState<CatalogState>({ catalog: null, brands: null, loading: true, error: null });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    setState(current => ({ ...current, loading: current.catalog === null, error: null }));
    async function load() {
      for (let retry = 0; retry < 3; retry++) {
        try {
          const response = await read('/api/inventory-history/options', attempt > 0 || retry > 0);
          const body = await response.json();
          if (!response.ok) throw new PlanningRequestError(body.error || 'No se pudieron cargar las marcas.', (response as Response).status);
          if (body.source !== 'bigquery' || !Array.isArray(body.combinations)
            || !Array.isArray(body.brands) || !body.brands.every((brand: unknown) => typeof brand === 'string')) throw new Error('No se pudo validar el catálogo de marcas.');
          if (!controller.signal.aborted) setState({ catalog: body.combinations, brands: body.brands, loading: false, error: null });
          return;
        } catch (cause) {
          if (controller.signal.aborted) return;
          if (retry < 2 && retryable(cause)) {
            await new Promise<void>(resolve => {
              const finish = () => { clearTimeout(timer); controller.signal.removeEventListener('abort', finish); resolve(); };
              timer = setTimeout(finish, retry === 0 ? 1000 : 3000);
              controller.signal.addEventListener('abort', finish, { once: true });
            });
            if (controller.signal.aborted) return;
            continue;
          }
          setState(current => ({ ...current, loading: false,
            error: cause instanceof Error ? cause.message : 'No se pudieron cargar las marcas desde BigQuery.' }));
          return;
        }
      }
    }
    void load();
    return () => { controller.abort(); clearTimeout(timer); };
    // The fetched catalog is a result, not a dependency that cancels its own completion.
  }, [revision, attempt, read]);
  return { ...state, error: state.catalog === null ? state.error : null,
    refreshError: state.catalog === null ? null : state.error,
    retry: () => setAttempt(value => value + 1) };
}
