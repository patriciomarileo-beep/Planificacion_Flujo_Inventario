'use client';

import { useEffect, useState } from 'react';
import { defaultToolboxSalesScenario, previousMonthBoundary, toolboxScenarioSales, toolboxScenarioCosts, toolboxScenarioMargins } from '@/lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales';
import type { ToolboxSalesResponse } from '@/lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales';
import { v2CommercialValues } from '@/lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales-v2';
import { usePlanningDataCache } from './planning-data-cache-context';
import { usePlanningRevision } from './use-planning-cache';

export function useToolboxSales(active: boolean, brand: string, className: string, year: number, monthlyPolicy=false) {
  const planningDataCache=usePlanningDataCache();
  const planningFetch=planningDataCache.fetch;
  const [responses, setResponses] = useState<Record<string, ToolboxSalesResponse>>({});
  const [selections, setSelections] = useState<Record<string, string>>({});
  const [requested, setRequested] = useState<Record<string, { brand: string; className: string; year: number }>>({});
  const [failure, setFailure] = useState<{ key: string; message: string } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const revision = usePlanningRevision('toolbox');
  const keyFor=(y:number)=>`${brand}|${className}|${y}|${monthlyPolicy&&y===2026?'real-first':'legacy'}|v${revision}`;
  const key=keyFor(year);
  const error = failure?.key === key ? failure.message : null;
  const missingRequested=Object.values(requested).some(f=>f.brand===brand&&f.className===className&&!responses[keyFor(f.year)]);
  const boundary = previousMonthBoundary();
  const applicable = year === 2024 || year === 2025 || year >= boundary.year || monthlyPolicy && year === 2026;
  const cached = responses[key];
  const response = cached?.scenarios.every(item => item.months.every(row => Number.isFinite(row.realRecords) && 'totalSales' in row && 'realCost' in row)) ? cached : null;
  useEffect(() => {
    if (!active || !applicable || !brand || !className || response&&!missingRequested) return;
    const controller = new AbortController();
    const years = [...new Set([year, ...Object.values(requested).filter(item => item.brand === brand && item.className === className).map(item => item.year)])];
    setRequested(current => ({ ...current, ...Object.fromEntries(years.map(selectedYear => [keyFor(selectedYear), { brand, className, year: selectedYear }])) }));
    setFailure(null);
    Promise.all(years.map(async selectedYear => {
      const params = new URLSearchParams({ marca: brand, clase: className, anio: String(selectedYear) });
      if(monthlyPolicy&&selectedYear===2026)params.set('politica','real-forecast-2026');
      if (attempt > 0) params.set('actualizar', '1');
      const result = await planningFetch(`/api/flujo-inventario-sales?${params}`, Boolean(cached && !response));
      const body = await result.json();
      if (!result.ok) throw new Error(body.error || 'No se pudieron cargar las ventas y costos Toolbox.');
      if (body.source !== 'bigquery' || body.brand !== brand || body.className !== className || body.year !== selectedYear || !Array.isArray(body.scenarios)) throw new Error('Ventas y costos Toolbox incompatibles con los filtros.');
      if(monthlyPolicy&&selectedYear===2026&&body.selectionPolicy!=='real-forecast-2026')throw new Error('Contrato mensual de origen comercial no disponible; no se reutiliza una respuesta antigua.');
      return body as ToolboxSalesResponse;
    }))
      .then(bodies => { if (!controller.signal.aborted) setResponses(current => ({ ...current,
        ...Object.fromEntries(bodies.map(body => [keyFor(body.year), body])) })); })
      .catch((reason: unknown) => { if (!controller.signal.aborted) setFailure({ key, message: reason instanceof Error ? reason.message : 'Error de lectura Toolbox.' }); });
    return () => controller.abort();
  }, [active, applicable, brand, className, year, key, response, cached, attempt,monthlyPolicy,missingRequested,planningFetch]);
  const scenario = selections[key] ?? defaultToolboxSalesScenario(response);
  const collectValues = (selectValues: typeof toolboxScenarioSales) => {
    const values = Object.assign({}, ...Object.entries(responses)
      .filter(([storedKey, body]) => storedKey===keyFor(body.year) && body.brand === brand && body.className === className)
      .map(([storedKey, body]) => {if(monthlyPolicy&&body.year===2026){const paired=v2CommercialValues(body,{brand,className,year:body.year});return selectValues===toolboxScenarioSales?paired.sales:selectValues===toolboxScenarioCosts?paired.costs:paired.margins;}return selectValues(body, selections[storedKey] ?? defaultToolboxSalesScenario(body), body.year, boundary);}));
    for (const [requestedKey, filters] of Object.entries(requested)) {
      if (requestedKey===keyFor(filters.year) && filters.brand === brand && filters.className === className && !responses[requestedKey]) {
        const paired=monthlyPolicy&&filters.year===2026?v2CommercialValues(null,filters):null;Object.assign(values,paired?selectValues===toolboxScenarioSales?paired.sales:selectValues===toolboxScenarioCosts?paired.costs:paired.margins:selectValues(null, '', filters.year, boundary));
      }
    }
    // Keep missing Toolbox amounts pending instead of substituting historical guesses.
    if (active && applicable && !response) {const paired=monthlyPolicy&&year===2026?v2CommercialValues(null,{brand,className,year}):null;Object.assign(values,paired?selectValues===toolboxScenarioSales?paired.sales:selectValues===toolboxScenarioCosts?paired.costs:paired.margins:selectValues(null, '', year, boundary));}
    return values;
  };
  return { response, scenario, values: collectValues(toolboxScenarioSales), costValues: collectValues(toolboxScenarioCosts), marginValues: collectValues(toolboxScenarioMargins), boundary, error, loading: active && applicable && !response && !error,
    setScenario: (value: string) => setSelections(current => ({ ...current, [key]: value })),
    retry: () => {
      setResponses(current => { const next = { ...current }; delete next[key]; return next; });
      setFailure(null);
      setAttempt(current => current + 1);
    } };
}
