import { GTC_ALL } from '../../../../lib/menus/flujo-inventario-gtc/compartido/gtc-catalog';
import type { ToolboxSalesResponse } from '../../../../lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales';
import type { AccountingMarginResponse } from '../../../../lib/menus/flujo-inventario/planificacion/inventory-accounting-margin';
import type { GtcHistoryFilters } from './gtc-history-model';
import type { createIntermediatePlanningAdapter } from './intermediate-planning-adapter';
import { IntermediatePlanningAdapterError } from './intermediate-planning-adapter';
import { planningFinancialSummary } from './planning-financial-summary-model';
import type { PlanningFinancialSummary } from './planning-financial-summary-model';
import type { MonthlyGridRow, periodValueCell } from './monthly-planning-grid';

/** Bound when the existing historical request completes, never reconstructed from later selections. */
export interface SummaryHistorySource { brand: string; className: string; requestKey: string; versions: Array<string | null> }
export interface GeneralSummaryBinding {
  context: GtcHistoryFilters; sourceContext: GtcHistoryFilters | null;
  revision: string | null; expectedRevision: string | null;
  state: 'ready' | 'loading' | 'error'; error: string | null;
}
export function generalSummaryBinding(input: {
  selected: { brand: string; className: string; year: number };
  history: SummaryHistorySource | null; requestKey: string; historyLoading: boolean; historyError: string | null;
  commercial: ToolboxSalesResponse | null; commercialLoading: boolean; commercialError: string | null;
  accounting: AccountingMarginResponse | null; accountingError: string | null;
  isCurrent: (version: string | null | undefined, source: 'history' | 'toolbox') => boolean;
}): GeneralSummaryBinding {
  const { selected, history: h, commercial: c, accounting: a } = input;
  const context = { ...selected, collection: GTC_ALL, gender: GTC_ALL, type: GTC_ALL };
  const sourceContext = h && c ? { brand: h.brand, className: h.className, year: c.year, collection: GTC_ALL, gender: GTC_ALL, type: GTC_ALL } : null;
  const revision = h && c ? JSON.stringify([h.versions, c.cacheVersion ?? null, a?.cacheVersion ?? null]) : null;
  // The expected token can match only after the existing cache independently validates all original versions.
  const compatible = !!h && !!c && h.requestKey === input.requestKey && h.brand === c.brand && h.className === c.className
    && h.versions.length > 0 && h.versions.every(v => input.isCurrent(v, 'history')) && input.isCurrent(c.cacheVersion, 'toolbox')
    && (!a || a.brand === c.brand && a.className === c.className && a.year === c.year && input.isCurrent(a.cacheVersion, 'toolbox'));
  const error = input.historyError || input.commercialError;
  const loading = input.historyLoading || input.commercialLoading || !h || !c || !a && !input.accountingError;
  return { context, sourceContext, revision, expectedRevision: compatible ? revision : 'incompatible-original-sources',
    state: error ? 'error' : loading ? 'loading' : 'ready', error: error ?? null };
}
export function intermediateSummary(input: {
  scope: GtcHistoryFilters; adapter: ReturnType<typeof createIntermediatePlanningAdapter> | null;
  loading: boolean; error: string | null;
}): PlanningFinancialSummary {
  const base = { context: input.scope, expectedRevision: input.adapter?.revisions ?? null };
  if (input.loading || input.error || !input.adapter) return planningFinancialSummary({ ...base,
    state: input.error ? 'error' : 'loading', error: input.error, source: null });
  try {
    const view = input.adapter.read(input.scope);
    return planningFinancialSummary({ ...base, state: 'ready', source: { kind: 'intermediate', revision: input.adapter.revisions, view } });
  } catch (error) {
    const failed = planningFinancialSummary({ ...base, state: 'error', source: null,
      error: error instanceof Error ? error.message : 'Contexto o revisión incompatible con los indicadores anuales.' });
    // Keep the adapter's typed rejection distinct from a reader/preparation error.
    return error instanceof IntermediatePlanningAdapterError
      ? { ...failed, state: error.kind, indicators: failed.indicators.map(indicator => ({ ...indicator, state: error.kind })) }
      : failed;
  }
}
export function generalSummary(binding: GeneralSummaryBinding, rows: readonly MonthlyGridRow[], resolvePeriodCell: typeof periodValueCell): PlanningFinancialSummary {
  return planningFinancialSummary({ context: binding.context, expectedRevision: binding.expectedRevision, state: binding.state, error: binding.error,
    source: binding.sourceContext ? { kind: 'general', context: binding.sourceContext, revision: binding.revision, rows, resolvePeriodCell } : null });
}
