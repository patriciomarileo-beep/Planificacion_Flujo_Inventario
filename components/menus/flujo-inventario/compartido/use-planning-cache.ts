'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { planningDataCache, PLANNING_REVALIDATE_MS } from './planning-data-cache';

export function usePlanningRevision(source: 'history' | 'toolbox' | 'purchases' | 'all') {
  return useSyncExternalStore(planningDataCache.subscribe, () => planningDataCache.revision(source), () => source === 'all' ? '0|0|0|0|0' : '0');
}

export function usePlanningCacheUpdates(active: boolean) {
  const error = useSyncExternalStore(planningDataCache.subscribe, planningDataCache.versionError, () => null);
  useEffect(() => {
    if (!active) return;
    const check = () => { if (document.visibilityState === 'visible') void planningDataCache.poll(); };
    check();
    const timer = window.setInterval(check, PLANNING_REVALIDATE_MS);
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    return () => { window.clearInterval(timer); window.removeEventListener('focus', check); document.removeEventListener('visibilitychange', check); };
  }, [active]);
  return error;
}
