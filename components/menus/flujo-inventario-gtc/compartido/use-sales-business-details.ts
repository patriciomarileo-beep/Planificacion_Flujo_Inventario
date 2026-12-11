'use client';

import { useEffect, useState } from 'react';
import { previousMonthBoundary, toolboxScenarioSalesBreakdown, toolboxScenarioCostBreakdown } from '@/lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales';
import type { ToolboxSalesResponse } from '@/lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales';
import { v2CommercialBusinessValues } from '@/lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales-v2';
import { usePlanningDataCache } from './planning-data-cache-context';
import { usePlanningRevision } from './use-planning-cache';

export function useSalesBusinessDetails(expanded: boolean, source: ToolboxSalesResponse | null, scenario: string) {
  const planningDataCache=usePlanningDataCache();
  const planningFetch=planningDataCache.fetch;
  const [responses, setResponses] = useState<Record<string, ToolboxSalesResponse>>({});
  const [failure, setFailure] = useState<{ key: string; message: string } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const revision = usePlanningRevision('toolbox');
  const key = source ? JSON.stringify([source.brand, source.className, source.year,
    source.scenarios.map(item => [item.scenario, item.executionDate]), source.cacheVersion,source.selectionPolicy, revision]) : '';
  const response = responses[key] ?? null;
  const error = failure?.key === key ? failure.message : null;
  useEffect(() => {
    if (!expanded) { if (error) setFailure(null); return; }
    if (!source || response || error || !planningDataCache.isCurrent(source.cacheVersion, 'toolbox')) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ marca: source.brand, clase: source.className, anio: String(source.year), detalle: 'negocio' });
    if(source.selectionPolicy==='real-forecast-2026')params.set('politica',source.selectionPolicy);
    planningFetch(`/api/flujo-inventario-sales?${params}`, attempt > 0)
      .then(async result => {
        const body = await result.json();
        if (!result.ok) throw new Error(body.error || 'No se pudo cargar el desglose por negocio.');
        if (body.brand !== source.brand || body.className !== source.className || body.year !== source.year
          || body.source !== 'bigquery' || !Array.isArray(body.scenarios)
          || body.scenarios.some((item: ToolboxSalesResponse['scenarios'][number]) => !Array.isArray(item.businessDetails))) {
          throw new Error('Detalle por negocio incompatible con los filtros.');
        }
        if (body.selectionPolicy!==source.selectionPolicy||body.cacheVersion !== source.cacheVersion || source.scenarios.some(item => body.scenarios.find((detail: ToolboxSalesResponse['scenarios'][number]) => detail.scenario === item.scenario)?.executionDate !== item.executionDate)) {
          throw new Error('El detalle corresponde a otra ejecución. Actualiza las ventas Toolbox para consultar el mismo período.');
        }
        return body as ToolboxSalesResponse;
      })
      .then(body => { if (!controller.signal.aborted) setResponses(current => ({ ...current, [key]: body })); })
      .catch((reason: unknown) => { if (!controller.signal.aborted) setFailure({ key, message: reason instanceof Error ? reason.message : 'Error al leer el detalle.' }); });
    return () => controller.abort();
  }, [expanded, source, response, error, key, attempt,planningFetch]);
  // Totals always come from the original source; detail responses supply child rows only.
  const combined = source && response ? { ...source, scenarios: source.scenarios.map(item => ({ ...item,
    businessDetails: response.scenarios.find(detail => detail.scenario === item.scenario)?.businessDetails ?? [],
  })) } : null;
  const boundary = previousMonthBoundary();
  const paired=source?.selectionPolicy==='real-forecast-2026'?v2CommercialBusinessValues(source,response):null;
  const warning=paired&&response?Object.entries(paired.states).filter(([,s])=>!s.available).map(([month,s])=>month+': '+s.reason).join(' '):null;
  return { response: response && planningDataCache.isCurrent(response.cacheVersion, 'toolbox') ? response : null,
    readError: error,
    rows: paired?paired.sales:toolboxScenarioSalesBreakdown(combined, scenario, source?.year ?? 0, boundary),
    costs: paired?paired.costs:toolboxScenarioCostBreakdown(combined, scenario, source?.year ?? 0, boundary),
    loading: expanded && (!source || (!response && !error)), error:error??warning,
    retry: () => { setFailure(null); setAttempt(value => value + 1); } };
}
