'use client';
import { useMemo } from 'react';
import type { GtcHistoryFilters } from './gtc-history-model';
import type { ObservedPlanningSnapshot } from './observed-inventory-planning';
import { useToolboxSales } from './use-toolbox-sales';
import { createBaseCommercialCache } from './intermediate-base-planning';
import { createIntermediateCommercialCache } from './intermediate-commercial-distribution';
// Bounded by context AND both source revisions. No per-Gender or per-Type optimization.
const jointCache = createIntermediateCommercialCache();
const baseCache = createBaseCommercialCache({ recoverCoverage: true, alignOctoberActual: true });
export function useIntermediateCommercial(scope: GtcHistoryFilters, snapshot: ObservedPlanningSnapshot | null, prospective = false) {
    const active = scope.year === 2026 && !!snapshot;
    const toolbox = useToolboxSales(active, scope.brand, scope.className, scope.year, true);
    const prepared = useMemo(() => {
        if (!active || !snapshot || !toolbox.response)
            return { distribution: null, error: null };
        try {
            return { distribution: (prospective ? baseCache : jointCache).read(snapshot, toolbox.response), error: null };
        }
        catch {
            return { distribution: null, error: 'Insumos comerciales inválidos o precisión monetaria no verificable; no se sustituyen por cero.' };
        }
    }, [active, snapshot, toolbox.response, prospective]);
    return { source: toolbox.response, scenario: toolbox.scenario, distribution: prepared.distribution, loading: active && toolbox.loading, error: toolbox.error ?? prepared.error };
}
