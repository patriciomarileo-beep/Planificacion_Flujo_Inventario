'use client';

import { useEffect, useState } from 'react';

export const PLANNING_FILTER_DELAY_MS = 500;

export function usePlanningFiltersReady(active: boolean, brand: string, className: string, year: number) {
  const key = JSON.stringify([brand, className, year]);
  const valid = active && Boolean(brand && className) && Number.isInteger(year);
  const [settledKey, setSettledKey] = useState('');

  useEffect(() => {
    if (!valid || key === settledKey) return;
    const timer = setTimeout(() => setSettledKey(key), PLANNING_FILTER_DELAY_MS);
    return () => clearTimeout(timer);
  }, [valid, key, settledKey]);

  // Gate reads immediately during render, before consumers' effects can run
  // with intermediate filters. Matching results remain reusable across views.
  return valid && key === settledKey;
}
