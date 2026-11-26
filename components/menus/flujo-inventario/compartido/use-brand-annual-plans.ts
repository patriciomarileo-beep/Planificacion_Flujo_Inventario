'use client';

import { useEffect, useState } from 'react';
import type { AnnualInventoryPlan } from '@/lib/menus/flujo-inventario/compartido/inventory-annual-plan';
import { TOTAL_BRAND_VALUE } from '@/lib/menus/flujo-inventario/compartido/inventory-brand-plan';
import { planningDataCache } from './planning-data-cache';
import { ANNUAL_PLAN_SAVED_EVENT } from './use-annual-inventory-plan';

export function useBrandAnnualPlans(active: boolean, brand: string, year: number, comparisonYears: readonly number[]) {
  const yearsKey = [...new Set([year, ...comparisonYears])].sort().join(',');
  const key = JSON.stringify([brand, yearsKey]);
  const [state, setState] = useState<{ key: string; plans: AnnualInventoryPlan[]; loading: boolean; error: string | null } | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!active) return;
    const refresh = (event: Event) => {
      const detail = (event as CustomEvent<{ brand: string; year: number }>).detail;
      if (detail?.brand === brand && yearsKey.split(',').includes(String(detail.year))) setAttempt(value => value + 1);
    };
    window.addEventListener(ANNUAL_PLAN_SAVED_EVENT, refresh);
    return () => window.removeEventListener(ANNUAL_PLAN_SAVED_EVENT, refresh);
  }, [active, brand, yearsKey]);
  useEffect(() => {
    if (!active || !brand) return;
    const controller = new AbortController();
    setState({ key, plans: [], loading: true, error: null });
    const params = new URLSearchParams({ marca: brand, clase: TOTAL_BRAND_VALUE, anio: String(year), anios: yearsKey });
    fetch(`/api/inventory-annual-plan?${params}`, { signal: controller.signal, cache: 'no-store' })
      .then(async response => {
        if (response.status === 401 || response.status === 403) planningDataCache.denyAccess();
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || 'No se pudieron leer los planes guardados por clase.');
        const scopes = new Set<string>();
        if (body.source !== 'bigquery' || body.brand !== brand || body.className !== TOTAL_BRAND_VALUE || !Array.isArray(body.plans)
          || body.plans.some((plan: AnnualInventoryPlan) => {
            const scope = JSON.stringify([plan?.year, plan?.className]);
            if (!plan || plan.brand !== brand || !yearsKey.split(',').includes(String(plan.year)) || typeof plan.className !== 'string'
              || !plan.className || plan.className.startsWith('__') || !Array.isArray(plan.months) || plan.months.length !== 12 || scopes.has(scope)) return true;
            scopes.add(scope); return false;
          })) throw new Error('Los planes guardados no corresponden al consolidado seleccionado.');
        if (!controller.signal.aborted) setState({ key, plans: body.plans, loading: false, error: null });
      })
      .catch(error => { if (!controller.signal.aborted) setState({ key, plans: [], loading: false,
        error: error instanceof Error ? error.message : 'No se pudieron leer los planes guardados por clase.' }); });
    return () => controller.abort();
  }, [active, brand, year, yearsKey, key, attempt]);
  const current = state?.key === key ? state : null;
  return { plans: current?.plans ?? [], loading: active && (!current || current.loading), error: current?.error ?? null,
    retry: () => setAttempt(value => value + 1) };
}
