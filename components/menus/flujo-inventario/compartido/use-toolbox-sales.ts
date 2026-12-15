'use client';

import { useEffect, useMemo, useState } from 'react';
import { defaultToolboxSalesScenario, previousMonthBoundary, toolboxScenarioSales, toolboxScenarioCosts, toolboxScenarioMargins } from '@/lib/menus/flujo-inventario/compartido/flujo-inventario-sales';
import type { ToolboxSalesResponse } from '@/lib/menus/flujo-inventario/compartido/flujo-inventario-sales';
import { planningFetch } from './planning-data-cache';
import { usePlanningRevision } from './use-planning-cache';

export function useToolboxSales(active: boolean, brand: string, className: string, year: number, additionalYears: readonly number[] = []) {
  const [responses, setResponses] = useState<Record<string, ToolboxSalesResponse>>({});
  const [selections, setSelections] = useState<Record<string, string>>({});
  const [requested, setRequested] = useState<Record<string, { brand: string; className: string; year: number }>>({});
  const [failure, setFailure] = useState<{ key: string; message: string } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const revision = usePlanningRevision('toolbox');
  const key = `${brand}|${className}|${year}|v${revision}`;
  const error = failure?.key === key ? failure.message : null;
  const boundary = previousMonthBoundary();
  const applicable = year === 2024 || year === 2025 || year >= 2026;
  const selection = `${brand}|${className}|${year}`;
  const cached = responses[key];
  const validScenarios = (scenarios: ToolboxSalesResponse['scenarios'] | undefined) => Array.isArray(scenarios)
    && scenarios.every(item => Array.isArray(item.months)
      && item.months.every(row => row && Number.isFinite(row.realRecords) && 'totalSales' in row && 'realCost' in row));
  const valid = (body: ToolboxSalesResponse | undefined) => validScenarios(body?.scenarios)
    && (className !== '__TOTAL_BRAND__' || Array.isArray(body?.classes)
      && body.classes.every(group => typeof group?.className === 'string' && validScenarios(group.scenarios)));
  const freshResponse = valid(cached) ? cached : null;
  const latest = useMemo(() => {
    const result = new Map<number, ToolboxSalesResponse>();
    for (const body of Object.values(responses)) {
      if (body.brand === brand && body.className === className && valid(body)) result.set(body.year, body);
    }
    return result;
  }, [responses, brand, className]);
  const latestResponses = useMemo(() => [...latest.values()], [latest]);
  const response = freshResponse ?? latest.get(year) ?? null;
  const additionalKey = [...new Set(additionalYears)].filter(value => Number.isInteger(value) && value !== year).sort().join(',');
  useEffect(() => {
    const extraYears = additionalKey.split(',').filter(Boolean).map(Number);
    const extraYearsLoaded = extraYears.every(selectedYear => valid(responses[`${brand}|${className}|${selectedYear}|v${revision}`]));
    if (!active || !applicable || !brand || !className || (freshResponse && extraYearsLoaded && attempt === 0)) return;
    const controller = new AbortController();
    const years = [...new Set([year, ...extraYears, ...Object.values(requested).filter(item => item.brand === brand && item.className === className).map(item => item.year)])];
    setRequested(current => ({ ...current, ...Object.fromEntries(years.map(selectedYear => [`${brand}|${className}|${selectedYear}`, { brand, className, year: selectedYear }])) }));
    setFailure(null);
    Promise.all(years.map(async selectedYear => {
      const params = new URLSearchParams({ marca: brand, clase: className, anio: String(selectedYear) });
      if (className === '__TOTAL_BRAND__') params.set('detalle', 'clase');
      if (attempt > 0) params.set('actualizar', '1');
      const result = await planningFetch(`/api/flujo-inventario-sales?${params}`, Boolean(cached && !freshResponse));
      const body = await result.json();
      if (!result.ok) throw new Error(body.error || 'No se pudieron cargar las ventas y costos Toolbox.');
      if (body.source !== 'bigquery' || body.brand !== brand || body.className !== className || body.year !== selectedYear || !valid(body)) throw new Error('Ventas y costos Toolbox incompatibles con los filtros.');
      if (!controller.signal.aborted) setResponses(current => {
        // Publish each year as it arrives; a slow historical request must not hold the selected year.
        const retained = Object.fromEntries(Object.entries(current).filter(([, body]) =>
          body.brand !== brand || body.className !== className || body.year !== selectedYear));
        return { ...retained, [`${brand}|${className}|${selectedYear}|v${revision}`]: body as ToolboxSalesResponse };
      });
    }))
      .catch((reason: unknown) => { if (!controller.signal.aborted) setFailure({ key, message: reason instanceof Error ? reason.message : 'Error de lectura Toolbox.' }); });
    return () => controller.abort();
  }, [active, applicable, brand, className, year, key, additionalKey, attempt]);
  const scenario = selections[selection] ?? defaultToolboxSalesScenario(response);
  const collectValues = (selectValues: typeof toolboxScenarioSales) => {
    const values = Object.assign({}, ...[...latest.values()]
      .map(body => selectValues(body, selections[`${brand}|${className}|${body.year}`] ?? defaultToolboxSalesScenario(body), body.year, boundary)));
    for (const filters of Object.values(requested)) {
      if (filters.brand === brand && filters.className === className && !latest.has(filters.year)) {
        Object.assign(values, selectValues(null, '', filters.year, boundary));
      }
    }
    // Keep missing Toolbox amounts pending instead of substituting historical guesses.
    if (active && applicable && !response) Object.assign(values, selectValues(null, '', year, boundary));
    return values;
  };
  const additionalYearsPending = additionalKey.split(',').filter(Boolean).map(Number).some(selectedYear => !latest.has(selectedYear));
  return { response, responses: latestResponses, scenario, values: collectValues(toolboxScenarioSales), costValues: collectValues(toolboxScenarioCosts), marginValues: collectValues(toolboxScenarioMargins), boundary, error, loading: active && applicable && (!response || additionalYearsPending) && !error,
    setScenario: (value: string) => setSelections(current => ({ ...current, [selection]: value })),
    retry: () => {
      setFailure(null);
      setAttempt(current => current + 1);
    } };
}
