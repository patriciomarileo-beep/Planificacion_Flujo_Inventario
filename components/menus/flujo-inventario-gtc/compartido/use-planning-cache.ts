'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { PLANNING_REVALIDATE_MS } from './planning-data-cache';
import { planningModelKey } from './planning-data-model';
import { usePlanningDataCache } from './planning-data-cache-context';

export function usePlanningRevision(source: 'history' | 'toolbox' | 'all') {
  const planningDataCache=usePlanningDataCache();
  const revision=()=>planningModelKey(planningDataCache.identity,planningDataCache.revision(source));
  return useSyncExternalStore(planningDataCache.subscribe, revision, () => planningModelKey(planningDataCache.identity,source === 'all' ? '0|0' : '0'));
}

export function usePlanningCacheUpdates(active: boolean) {
  const planningDataCache=usePlanningDataCache();
  const error = useSyncExternalStore(planningDataCache.subscribe, planningDataCache.versionError, () => null);
  useEffect(() => {
    if (!active) return;
    const check = () => { if (document.visibilityState === 'visible') void planningDataCache.poll(); };
    check();
    const timer = window.setInterval(check, PLANNING_REVALIDATE_MS);
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    return () => { window.clearInterval(timer); window.removeEventListener('focus', check); document.removeEventListener('visibilitychange', check); };
  }, [active,planningDataCache]);
  return error;
}
