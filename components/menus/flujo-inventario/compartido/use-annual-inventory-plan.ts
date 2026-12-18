'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { AnnualInventoryPlan, AnnualPlanMonth } from '@/lib/menus/flujo-inventario/compartido/inventory-annual-plan';
import { confirmedAnnualPlan } from '../../../../lib/menus/flujo-inventario/compartido/annual-plan-confirmation';
import { planningDataCache } from './planning-data-cache';

interface Entry { plan: AnnualInventoryPlan | null; signature: string }
export const ANNUAL_PLAN_SAVED_EVENT = 'inventory-annual-plan-saved';
export function useAnnualInventoryPlan(active: boolean, brand: string, className: string, year: number, signature: string, comparisonYears: readonly number[] = []) {
  const [entries, setEntries] = useState<Record<number, Entry>>({});
  const [comparisonErrors, setComparisonErrors] = useState<Record<number, string>>({});
  const [readError, setReadError] = useState<{ year: number; message: string } | null>(null);
  const [saveError, setSaveError] = useState<{ year: number; message: string } | null>(null);
  const [savingYear, setSavingYear] = useState<number | null>(null);
  const [confirmation, setConfirmation] = useState<AnnualInventoryPlan | null>(null);
  const pendingSave = useRef(false);
  const [readState, setReadState] = useState<{ key: string; loading: boolean } | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const signatureRef = useRef(signature);
  signatureRef.current = signature;
  const writeRevision = useRef<Record<number, number>>({});
  const selectionKey = JSON.stringify([brand, className, year]);
  const comparisonKey = [...new Set(comparisonYears)].filter(value => value !== year).sort().join(',');
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  useEffect(() => {
    if (!active || !brand || !className) return;
    const controller = new AbortController();
    const revision = writeRevision.current[year] ?? 0;
    setReadState({ key: selectionKey, loading: true });
    setReadError(null);
    const params = new URLSearchParams({ marca: brand, clase: className, anio: String(year) });
    fetch(`/api/inventory-annual-plan?${params}`, { signal: controller.signal, cache: 'no-store' })
      .then(async response => {
        if (response.status === 401 || response.status === 403) planningDataCache.denyAccess();
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || 'No se pudo consultar el plan anual guardado.');
        if (body.source !== 'bigquery' || (body.plan !== null && (!body.plan || body.plan.year !== year
          || body.plan.brand !== brand || body.plan.className !== className || !Array.isArray(body.plan.months)))) {
          throw new Error('Respuesta del plan anual inválida.');
        }
        if (!controller.signal.aborted && revision === (writeRevision.current[year] ?? 0)) {
          const loadedSignature = signatureRef.current;
          setEntries(current => ({ ...current, [year]: {
            plan: body.plan, signature: current[year]?.signature ?? loadedSignature,
          } }));
        }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted && revision === (writeRevision.current[year] ?? 0)) setReadError({ year, message: error instanceof Error ? error.message : 'No se pudo consultar el plan anual.' });
      })
      .finally(() => { if (!controller.signal.aborted) setReadState({ key: selectionKey, loading: false }); });
    return () => controller.abort();
  }, [active, brand, className, year, selectionKey, retryCount]);

  useEffect(() => {
    if (!active || !brand || !className || !comparisonKey) return;
    const controller = new AbortController();
    const years = comparisonKey.split(',').map(Number).filter(value => !entries[value]);
    setComparisonErrors(current => Object.fromEntries(Object.entries(current).filter(([value]) => !years.includes(Number(value)))));
    void Promise.all(years.map(async selectedYear => {
      const revision = writeRevision.current[selectedYear] ?? 0;
      try {
        const params = new URLSearchParams({ marca: brand, clase: className, anio: String(selectedYear) });
        const response = await fetch(`/api/inventory-annual-plan?${params}`, { signal: controller.signal, cache: 'no-store' });
        if (response.status === 401 || response.status === 403) planningDataCache.denyAccess();
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || 'No se pudo consultar la hoja mensual comparada.');
        if (body.source !== 'bigquery' || (body.plan !== null && (!body.plan || body.plan.year !== selectedYear
          || body.plan.brand !== brand || body.plan.className !== className || !Array.isArray(body.plan.months)))) {
          throw new Error('Hoja mensual comparada incompatible con los filtros.');
        }
        if (!controller.signal.aborted && revision === (writeRevision.current[selectedYear] ?? 0)) {
          setEntries(current => current[selectedYear] ? current : { ...current,
            [selectedYear]: { plan: body.plan, signature: signatureRef.current } });
        }
      } catch (reason) {
        if (!controller.signal.aborted) setComparisonErrors(current => ({ ...current,
          [selectedYear]: reason instanceof Error ? reason.message : 'No se pudo consultar la hoja mensual comparada.' }));
      }
    }));
    return () => controller.abort();
  }, [active, brand, className, comparisonKey, retryCount]);

  async function save(months: AnnualPlanMonth[]) {
    if (!entries[year] || pendingSave.current) return false;
    pendingSave.current = true;
    const submittedSignature = signature;
    setSavingYear(year);
    setSaveError(null);
    setConfirmation(null);
    try {
      const response = await fetch('/api/inventory-annual-plan', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ year, brand, className, months, expectedId: entries[year].plan?.id ?? null }) });
      const body = await response.json();
      if (response.status === 401 || response.status === 403) planningDataCache.denyAccess();
      if (!response.ok) throw new Error(typeof body?.error === 'string' ? body.error : 'No se pudo guardar la hoja mensual.');
      if (body?.source !== 'bigquery') throw new Error('No se pudo confirmar el guardado en BigQuery. Se conservan tus cambios.');
      const saved = confirmedAnnualPlan(body.plan, { brand, className, year });
      if (mounted.current) {
        writeRevision.current[year] = (writeRevision.current[year] ?? 0) + 1;
        setEntries(current => ({ ...current, [year]: { plan: saved, signature: submittedSignature } }));
        setConfirmation(saved);
      }
      if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(ANNUAL_PLAN_SAVED_EVENT, { detail: { brand, year } }));
      return signatureRef.current === submittedSignature;
    } catch (error) {
      if (mounted.current) setSaveError({ year, message: error instanceof Error && !(error instanceof TypeError) && !(error instanceof SyntaxError)
        ? error.message : 'No se pudo confirmar el guardado. Revisa la conexión y vuelve a consultar el plan; tus cambios siguen en la hoja.' });
      return false;
    } finally { pendingSave.current = false; if (mounted.current) setSavingYear(null); }
  }

  const entry = entries[year];
  const error = readError?.year === year ? readError.message : null;
  const savedMonths = useMemo(() => Object.values(entries).flatMap(value => value.plan?.months ?? []), [entries]);
  return { plan: entry?.plan ?? null,
    comparisonErrors: Object.fromEntries(Object.entries(comparisonErrors).filter(([value]) => comparisonKey.split(',').includes(value))),
    comparisonPendingYears: active ? comparisonKey.split(',').filter(Boolean).map(Number).filter(value => !entries[value] && !comparisonErrors[value]) : [],
    savedMonths,
    hasLoaded: Boolean(entry),
    loading: active && !entry && Boolean(brand && className) && (readState?.key !== selectionKey || readState.loading) && !error,
    readError: error, saveError: saveError?.year === year ? saveError.message : null,
    confirmation: confirmation?.year === year && confirmation.brand === brand && confirmation.className === className
      && confirmation.id === entry?.plan?.id ? confirmation : null,
    saving: savingYear !== null, pristine: Boolean(entry?.plan && entry.signature === signature),
    dirty: Boolean(entry && entry.signature !== signature), save,
    retry: () => { setSaveError(null); setConfirmation(null); setRetryCount(value => value + 1); },
  };
}
