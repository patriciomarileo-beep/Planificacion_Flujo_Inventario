'use client';
import { useMemo } from 'react';
import { GTC_ALL } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import { usePlanningDataCache } from './planning-data-cache-context';
import { useSalesBusinessDetails } from './use-sales-business-details';
import { createIntermediateBusinessSession } from './intermediate-business-session';
import type { IntermediateBusinessPresentation } from './intermediate-business-session';
import type { ObservedPlanningSnapshot } from './observed-inventory-planning';
import type { GtcHistoryFilters } from './gtc-history-model';
import type { useIntermediateCommercial } from './use-intermediate-commercial';
const session = createIntermediateBusinessSession();

/** One shared existing detail request and one matrix, independent of Gender/Type, disclosures and display preferences. */
export function useIntermediateBusinesses(scope: GtcHistoryFilters, snapshot: ObservedPlanningSnapshot | null,
  commercial: ReturnType<typeof useIntermediateCommercial>, requested: boolean, sourceLoading: boolean, sourceError: string | null): IntermediateBusinessPresentation {
  const planningDataCache=usePlanningDataCache();
  const active = scope.year === 2026 && scope.collection === GTC_ALL;
  const details = useSalesBusinessDetails(active && requested && !sourceLoading && !sourceError && !commercial.loading && !commercial.error,
    active ? commercial.source : null, commercial.scenario);
  const error = sourceError ?? commercial.error ?? details.readError;
  const current = !!commercial.source && planningDataCache.isCurrent(commercial.source.cacheVersion, 'toolbox');
  const matrix = useMemo(() => {
    if (!active || sourceLoading || commercial.loading || error || !snapshot || !commercial.distribution || !commercial.source || !details.response || !current) return null;
    return session.read({ context: {brand:scope.brand,className:scope.className,year:scope.year},
      totals:commercial.source,detail:details.response,commercial:commercial.distribution,
      revisions:{toolbox:commercial.source.cacheVersion??'',commercial:commercial.distribution.revision,snapshot:snapshot.revision} });
  },[active,scope.brand,scope.className,scope.year,snapshot,commercial.distribution,commercial.source,details.response,current,sourceLoading,commercial.loading,error]);
  const wanted = requested || !!details.response;
  const loading = active && wanted && !error && !matrix && (details.loading || sourceLoading || commercial.loading || !current);
  return useMemo(() => ({ matrix,loading,error,requested:wanted }),[matrix,loading,error,wanted]);
}
