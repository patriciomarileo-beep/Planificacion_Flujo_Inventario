'use client';

import { useEffect, useRef, useState } from 'react';
import type { AnnualPlanFilters } from '@/lib/menus/flujo-inventario/compartido/inventory-annual-plan';
import { confirmedAnnualVersion, confirmedVersionSummary } from '@/lib/menus/flujo-inventario/compartido/inventory-annual-plan-version';
import type { AnnualPlanVersion, AnnualPlanVersionSummary } from '@/lib/menus/flujo-inventario/compartido/inventory-annual-plan-version';
import { planningDataCache } from '../compartido/planning-data-cache';
import { fetchMonthlyPlanVersions } from './monthly-plan-version-request';

export const ORIGINAL_DATA_SELECTION = '__original_data__';
const message = (reason: unknown) => reason instanceof Error && !(reason instanceof TypeError) && !(reason instanceof SyntaxError)
  ? reason.message : 'No se pudieron consultar las versiones. Revisa la conexión e intenta nuevamente.';
export function useMonthlyPlanVersionSelection(scope: { brand: string; className: string } | undefined, year: number, active = true) {
  const brand = scope?.brand ?? '', className = scope?.className ?? '';
  const key = JSON.stringify([brand, className, year]);
  const [history, setHistory] = useState<{ key: string; versions: AnnualPlanVersionSummary[]; loading: boolean; error: string | null } | null>(null);
  const [selected, setSelected] = useState<{ key: string; id: string } | null>(null);
  const [loaded, setLoaded] = useState<{ key: string; version: AnnualPlanVersion | null; error: string | null; loading: boolean } | null>(null);
  const [revision, setRevision] = useState(0);
  const [readRevision, setReadRevision] = useState(0);
  const savedRevision = useRef(0);
  const selection = selected?.key === key ? selected.id : '';
  const originalsOnly = selection === ORIGINAL_DATA_SELECTION;
  const selectedId = originalsOnly ? '' : selection;
  const requestKey = JSON.stringify([key, selectedId]);
  useEffect(() => { setSelected(null); }, [key]);
  useEffect(() => {
    if (!active || !brand || !className || originalsOnly) return;
    const controller = new AbortController();
    const startedRevision = savedRevision.current;
    const filters: AnnualPlanFilters = { brand, className, year };
    setHistory(current => ({ key, versions: current?.key === key ? current.versions : [], loading: true, error: null }));
    fetchMonthlyPlanVersions(filters, controller.signal)
      .then(async response => {
        if (response.status === 401 || response.status === 403) planningDataCache.denyAccess();
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || 'No se pudieron consultar las versiones.');
        if (body.source !== 'bigquery' || !Array.isArray(body.versions)) throw new Error('Respuesta de versiones inválida.');
        const versions = body.versions.map((value: unknown) => confirmedVersionSummary(value, filters));
        if (!controller.signal.aborted && startedRevision === savedRevision.current) setHistory({ key, versions, loading: false, error: null });
      }).catch(reason => { if (!controller.signal.aborted && startedRevision === savedRevision.current) setHistory(current => ({ key,
        versions: current?.key === key ? current.versions : [], loading: false, error: message(reason) })); });
    return () => controller.abort();
  }, [brand, className, year, key, revision, originalsOnly, active]);
  useEffect(() => {
    if (!active || !selectedId) return;
    const controller = new AbortController();
    const filters = { brand, className, year };
    setLoaded({ key: requestKey, version: null, loading: true, error: null });
    fetchMonthlyPlanVersions(filters, controller.signal, selectedId)
      .then(async response => {
        if (response.status === 401 || response.status === 403) planningDataCache.denyAccess();
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || 'No se pudo cargar la versión.');
        if (body.source !== 'bigquery') throw new Error('Respuesta de versión inválida.');
        const version = confirmedAnnualVersion(body.version, filters);
        if (version.id !== selectedId) throw new Error('La respuesta no corresponde a la versión seleccionada.');
        if (!controller.signal.aborted) setLoaded({ key: requestKey, version, loading: false, error: null });
      }).catch(reason => { if (!controller.signal.aborted) setLoaded({ key: requestKey, version: null, loading: false, error: message(reason) }); });
    return () => controller.abort();
  }, [brand, className, year, selectedId, requestKey, readRevision, active]);
  return {
    versions: history?.key === key ? history.versions : [],
    loadingHistory: active && !originalsOnly && Boolean(scope) && (history?.key !== key || history.loading),
    historyError: !originalsOnly && history?.key === key ? history.error : null,
    originalsOnly,
    selectedId,
    version: selectedId && loaded?.key === requestKey ? loaded.version : null,
    loadingVersion: Boolean(selectedId && (loaded?.key !== requestKey || loaded.loading)),
    versionError: selectedId && loaded?.key === requestKey ? loaded.error : null,
    select: (id: string) => setSelected(id ? { key, id } : null),
    refresh: () => setRevision(value => value + 1),
    retryVersion: () => setReadRevision(value => value + 1),
    saved: (version: AnnualPlanVersion) => {
      if (version.brand !== brand || version.className !== className || version.year !== year) return;
      savedRevision.current++;
      setHistory(current => ({ key, versions: [version, ...(current?.key === key ? current.versions : []).filter(point => point.id !== version.id)],
        loading: false, error: null }));
    },
  };
}
export type MonthlyPlanVersionSelection = ReturnType<typeof useMonthlyPlanVersionSelection>;
