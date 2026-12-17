import { calculatePlanningCoverageDays, PLANNING_COVERAGE_DAYS_FORMULA } from '../../flujo-inventario/compartido/planning-coverage-days';
import { calculatePlanningGmroi, PLANNING_GMROI_FORMULA } from '../../flujo-inventario/compartido/planning-gmroi';
import type { AccountingMarginResponse } from '../../../../lib/menus/flujo-inventario/planificacion/inventory-accounting-margin';
import type { InventoryBudget } from '../../../../lib/menus/flujo-inventario/compartido/inventory-budget';
import type { ToolboxSalesResponse } from '../../../../lib/menus/flujo-inventario-gtc/compartido/flujo-inventario-sales';
import type { InventoryMonth } from './demo-data';
import type { CalendarScenarioMonth } from './scenario-year';
import type { HybridFinancialPreparation } from './planning-hybrid-financial-preparation';

export const HISTORICAL_RATIO_YEAR = 2026;
export const HISTORICAL_RATIO_LAST_MONTH = 9;
/** Keep V2's validated zero-sale availability policy while reusing V1's accounting calculation. */
export function generalAccountingGmroi(...args: Parameters<typeof calculatePlanningGmroi>) {
  const [rows, , year, month] = args;
  const result = calculatePlanningGmroi(...args);
  const zeroSales = rows.filter(row => row.year === year && row.month >= 1 && row.month <= month && row.sales === 0);
  if (!zeroSales.length) return result;
  return { ...result, value: null, cumulativeMargin: null, annualizedMargin: null,
    status: result.status === 'available' ? 'not-calculable' as const : result.status,
    description: `GMROI contable V2 ${result.status === 'pending' ? 'pendiente' : 'no calculable'} con venta neta cero en los meses: ${zeroSales.map(row => row.month).join(', ')}. `
      + 'Se conserva el criterio de disponibilidad validado en V2; no se sustituyen importes ni se aplica la política de ceros de V1. '
      + result.description };
}
const TABLE = 'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_CONSOLIDADA_TOOLBOX_CL';
const STOCK_TABLE = 'forus-analitica-test-datalake.silver.ft_cl_planificacion_TB_PLAN_FLUJO_INVENTARIO';
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const date = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v));
const count = (v: unknown): v is number => finite(v) && Number.isSafeInteger(v) && v >= 0;
const near = (a: number, b: number) => Math.abs(a - b) <= Math.max(1, Math.abs(a), Math.abs(b)) * Number.EPSILON * 32;
function revision(v?: string | null): string | null {
  try { const key = v ? JSON.parse(v).toolbox : null; return typeof key === 'string' && key ? key : null; } catch { return null; }
}
export interface HistoricalRatioScope { brand: string; className: string; year: number }
export interface HistoricalRatioInputs {
  hybridFinancialPreparation?: HybridFinancialPreparation;
  scope?: HistoricalRatioScope; rows: readonly CalendarScenarioMonth[]; history: readonly InventoryMonth[];
  commercial?: ToolboxSalesResponse | null; budget?: (InventoryBudget & { cacheVersion?: string | null }) | null;
  accounting?: AccountingMarginResponse | null; accountingError?: string | null;
}
/** Observational indicators only. No receipts, stock simulation, source selection or input mutation. */
export function generalHistoricalRatios(input: HistoricalRatioInputs) {
  const { scope, rows, history, commercial: c, budget: b, accounting: a } = input;
  if (!scope || scope.year !== HISTORICAL_RATIO_YEAR || !scope.brand || scope.className.startsWith('__')) return null;
  const key = revision(c?.cacheVersion);
  const commercialReady = !!c && c.source === 'bigquery' && c.table === TABLE && c.brand === scope.brand
    && c.className === scope.className && c.year === scope.year && !!key;
  const actuals = c?.scenarios.filter(s => s.scenario === scope.year + 'E') ?? [], actual = actuals.length === 1 ? actuals[0] : null;
  const stock = (month: number) => {
    const own = rows.filter(r => r.year === scope.year && r.month === month), originals = history.filter(r => r.year === scope.year && r.month === month);
    const r = own[0], h = originals[0], e = h?.daysEvidence;
    return own.length === 1 && originals.length === 1 && r?.readOnly && h?.source === 'bigquery' && h.quality === 'observed'
      && finite(r.closing) && r.closing >= 0 && r.closing === h.closing && e?.table === STOCK_TABLE
      && e.version !== null && Number(e.version) > 0 && e.records > 0 && e.segmentsComplete && e.collectionsUnique && e.closingNullRows === 0 ? r.closing : null;
  };
  // Reuse the already-loaded, validated cost candidates. Do not create a 2027 financial projection.
  const budgetReady = commercialReady && !!b && b.source === 'bigquery' && b.brand === scope.brand && b.className === scope.className
    && b.year === scope.year + 1 && b.scenario === (scope.year + 1) + '_E' && b.origin === 'VENTAS_PRESUPUESTO'
    && revision(b.cacheVersion) === key && date(b.executionDate) && Number.isFinite(Date.parse(b.snapshotTime ?? ''));
  const supportedCost = (month: number, cost: number) => ['E', 'FR'].some(suffix => {
    const candidates = c?.scenarios.filter(s => s.scenario === scope.year + suffix) ?? [], selected = candidates[0];
    if (candidates.length !== 1 || !selected || !date(selected.executionDate)) return false;
    const matches = selected.months.filter(p => p.month === month), p = matches[0], real = suffix === 'E';
    const amount = real ? p?.realCost : p?.cost;
    return matches.length === 1 && p && count(p.records) && count(p.realRecords) && count(p.salesRecords)
      && (real ? p.realRecords > 0 && p.salesRecords === p.realRecords : p.records > 0 && p.salesRecords === p.records && p.realRecords === 0)
      && p.nullCostRecords === 0 && finite(amount) && near(cost, -amount);
  });
  const costs = rows.filter(r => r.year === scope.year).map(r => ({ year: r.year, month: r.month,
    closing: r.month <= HISTORICAL_RATIO_LAST_MONTH ? stock(r.month) : null,
    cost: commercialReady && finite(r.cost) && r.cost >= 0 && !!r.costOrigin && supportedCost(r.month, r.cost) ? r.cost : null }));
  for (let month = 1; month <= HISTORICAL_RATIO_LAST_MONTH; month++) {
    const matches = b?.rows.filter(r => r.year === scope.year + 1 && r.month === month) ?? [], p = matches[0];
    const valid = budgetReady && matches.length === 1 && p && ['available', 'zero'].includes(p.status)
      && count(p.records) && p.records > 0 && p.nullCostRecords === 0 && p.positiveCostRecords === 0
      && finite(p.costSigned) && p.costSigned <= 0 && finite(p.costCandidate) && p.costCandidate >= 0 && near(p.costCandidate, -p.costSigned);
    costs.push({ year: scope.year + 1, month, closing: null, cost: valid ? p.costCandidate : null });
  }
  const accountingReady = commercialReady && !!a && a.source === 'bigquery' && a.table === TABLE && a.brand === scope.brand
    && a.className === scope.className && a.year === scope.year && a.scenario === scope.year + 'E' && revision(a.cacheVersion) === key;
  const gmroiRows = Array.from({ length: HISTORICAL_RATIO_LAST_MONTH }, (_, i) => {
    const month = i + 1, matches = rows.filter(r => r.year === scope.year && r.month === month), r = matches[0];
    const points = actual?.months.filter(p => p.month === month) ?? [], p = points[0];
    const margins = a?.months.filter(p => p.month === month) ?? [], margin = margins[0];
    const compatible = accountingReady && actual && date(actual.executionDate) && points.length === 1 && p
      && count(p.realRecords) && p.realRecords > 0 && p.salesRecords === p.realRecords && p.nullRecords === 0 && p.nullCostRecords === 0 && finite(p.sales) && finite(p.realCost)
      && margins.length === 1 && margin && margin.scenario === scope.year + 'E' && margin.executionDate === actual.executionDate
      && margin.records === p.realRecords && finite(margin.value) && matches.length === 1 && finite(r.sales) && near(r.sales, p.sales)
      && finite(r.cost) && near(r.cost, -p.realCost);
    return { year: scope.year, month, closing: stock(month), sales: compatible ? r.sales : null };
  });
  const coverageReason = !commercialReady ? 'Fuente comercial general no verificable.' : !budgetReady
    ? 'Faltan costos publicados compatibles del presupuesto 2027_E: revisar contexto, ejecución y revisión Toolbox.' : '';
  const gmroiReason = input.accountingError || (!accountingReady ? 'Falta un margen contable original de la misma revisión Toolbox que las ventas.' : '');
  const provenance = 'Indicador histórico Marca/Clase ' + scope.brand + ' / ' + scope.className + '. '
    + 'Costos y ventas de la hoja sin modificar; stocks originales. Revisión Toolbox ' + (key ?? 'pendiente') + '. ';
  return Array.from({ length: HISTORICAL_RATIO_LAST_MONTH }, (_, i) => {
    const month = i + 1, coverage = calculatePlanningCoverageDays(costs, scope.year, month), gmroi = generalAccountingGmroi(gmroiRows, accountingReady ? a! : null, scope.year, month);
    return { month, coverage: { ...coverage, description: provenance + coverage.description + ' ' + coverageReason
      + ' Los costos posteriores al cierre incluyen los importes disponibles de 2026 y el costo publicado de PPTO 2027_E (VENTAS_PRESUPUESTO), ya cargado; ejecución '
      + (b?.executionDate ?? 'pendiente') + '. No usa un margen histórico para inventar costos 2027. Estimación provisional; no es el objetivo de reposición de 30 días.' },
      gmroi: { ...gmroi, description: provenance + gmroi.description + ' ' + gmroiReason
        + ' El numerador es MARGEN_CONTABILIDAD de 2026E / REAL, no venta menos salida comercial. Las ejecuciones, filas REAL y revisión deben coincidir. No usa aperturas en el promedio ni promedia ratios.' } };
  });
}
export { PLANNING_COVERAGE_DAYS_FORMULA, PLANNING_GMROI_FORMULA };
