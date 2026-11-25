'use client';

import { useEffect, useState } from 'react';
import { previousMonthBoundary, toolboxScenarioSalesBreakdown, toolboxScenarioCostBreakdown } from '@/lib/menus/flujo-inventario/compartido/flujo-inventario-sales';
import type { ToolboxSalesResponse } from '@/lib/menus/flujo-inventario/compartido/flujo-inventario-sales';
import { planningDataCache, planningFetch } from '../compartido/planning-data-cache';
import { usePlanningRevision } from '../compartido/use-planning-cache';

export function useSalesBusinessDetails(expanded: boolean, source: ToolboxSalesResponse | null, scenario: string) {
  const [responses, setResponses] = useState<Record<string, ToolboxSalesResponse>>({});
  const [failure, setFailure] = useState<{ key: string; message: string } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const revision = usePlanningRevision('toolbox');
  const key = source ? JSON.stringify([source.brand, source.className, source.year,
    source.scenarios.map(item => [item.scenario, item.executionDate]), source.cacheVersion, revision]) : '';
  const freshResponse = responses[key] ?? null;
  const response = freshResponse ?? (source ? Object.values(responses).reverse().find(body =>
    body.brand === source.brand && body.className === source.className && body.year === source.year) ?? null : null);
  const error = failure?.key === key ? failure.message : null;
  useEffect(() => {
    if (!expanded) { if (error) setFailure(null); return; }
    if (!source || freshResponse || error || !planningDataCache.isCurrent(source.cacheVersion, 'toolbox')) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ marca: source.brand, clase: source.className, anio: String(source.year), detalle: 'negocio' });
    planningFetch(`/api/flujo-inventario-sales?${params}`, attempt > 0)
      .then(async result => {
        const body = await result.json();
        if (!result.ok) throw new Error(body.error || 'No se pudo cargar el desglose por negocio.');
        if (body.brand !== source.brand || body.className !== source.className || body.year !== source.year
          || body.source !== 'bigquery' || !Array.isArray(body.scenarios)
          || body.scenarios.some((item: ToolboxSalesResponse['scenarios'][number]) => !Array.isArray(item.businessDetails))) {
          throw new Error('Detalle por negocio incompatible con los filtros.');
        }
        if (body.cacheVersion !== source.cacheVersion || source.scenarios.some(item => body.scenarios.find((detail: ToolboxSalesResponse['scenarios'][number]) => detail.scenario === item.scenario)?.executionDate !== item.executionDate)) {
          throw new Error('El detalle corresponde a otra ejecución. Actualiza las ventas Toolbox para consultar el mismo período.');
        }
        return body as ToolboxSalesResponse;
      })
      .then(body => { if (!controller.signal.aborted) setResponses(current => ({
        ...Object.fromEntries(Object.entries(current).filter(([, previous]) => previous.brand !== body.brand
          || previous.className !== body.className || previous.year !== body.year)), [key]: body,
      })); })
      .catch((reason: unknown) => { if (!controller.signal.aborted) setFailure({ key, message: reason instanceof Error ? reason.message : 'Error al leer el detalle.' }); });
    return () => controller.abort();
  }, [expanded, source, freshResponse, error, key, attempt]);
  // Totals always come from the original source; detail responses supply child rows only.
  const combined = source && response ? { ...source, scenarios: source.scenarios.map(item => ({ ...item,
    businessDetails: response.scenarios.find(detail => detail.scenario === item.scenario)?.businessDetails ?? [],
  })) } : null;
  const boundary = previousMonthBoundary();
  return { rows: toolboxScenarioSalesBreakdown(combined, scenario, source?.year ?? 0, boundary),
    costs: toolboxScenarioCostBreakdown(combined, scenario, source?.year ?? 0, boundary),
    loading: expanded && (!source || (!response && !error)), error,
    retry: () => { setFailure(null); setAttempt(value => value + 1); } };
}
