import type { ToolboxSalesResponse, SourcedSalesValues } from '@/lib/menus/flujo-inventario/compartido/flujo-inventario-sales';
import type { InventoryMonth } from './demo-data';
import type { CalendarScenarioMonth } from './scenario-year';
import type { ScenarioMonth } from './projection-model';
import { scenarioYearMonths } from './scenario-year';
import { dashboardBudgetCosts } from '../reporteria/dashboard-cost-summary-model';

export interface CommercialMonth {
  year: number; month: number; sales: number | null; cost: number | null; margin: number | null;
  salesOrigin?: string; costOrigin?: string; marginOrigin?: string;
}
export interface MonthlySheetCommercialData {
  year: number;
  current: readonly CommercialMonth[];
  previous: readonly CommercialMonth[];
  older: readonly CommercialMonth[];
  budget: readonly CommercialMonth[];
  budgetExecutionDate: string | null;
}
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

export function monthlySheetBudgetMonths(response: ToolboxSalesResponse | null, year: number): CommercialMonth[] {
  const scenarios = response?.year === year ? response.scenarios.filter(item => item.scenario === `${year}_E`) : [];
  return dashboardBudgetCosts(response, year).map(point => {
    const matches = scenarios.length === 1 ? scenarios[0].months.filter(row => row.month === point.month) : [];
    const row = matches.length === 1 ? matches[0] : undefined;
    const sales = row && row.records > 0 && row.nullRecords === 0 && finite(row.sales) ? row.sales : null;
    const margin = sales !== null && sales !== 0 && point.cost !== null ? (sales - point.cost) / sales * 100 : null;
    return { ...point, sales, margin: finite(margin) ? margin : null };
  });
}

export function monthlySheetCommercialData({ year, rows, scenarioMonths, history, sourcedSales, sourcedCosts, sourcedMargins,
  budgetSource = null, unavailableYears = [] }: {
  year: number; rows: readonly CalendarScenarioMonth[]; scenarioMonths: ScenarioMonth[]; history: InventoryMonth[];
  sourcedSales?: SourcedSalesValues; sourcedCosts?: SourcedSalesValues; sourcedMargins?: SourcedSalesValues;
  budgetSource?: ToolboxSalesResponse | null; unavailableYears?: readonly number[];
}): MonthlySheetCommercialData {
  const calendar = (target: number) => unavailableYears.includes(target) ? scenarioYearMonths([], [], target)
    : scenarioYearMonths(scenarioMonths, history, target, sourcedSales, sourcedCosts, sourcedMargins);
  return { year, current: rows, previous: calendar(year - 1), older: calendar(year - 2),
    budget: monthlySheetBudgetMonths(budgetSource, year),
    budgetExecutionDate: budgetSource?.year === year
      ? budgetSource.scenarios.find(item => item.scenario === `${year}_E`)?.executionDate ?? null : null };
}

export function monthlySheetComparison(data: MonthlySheetCommercialData, year: number, month: number, field: 'sales' | 'margin' | 'cost') {
  const rows = year === data.year ? data.current : year === data.year - 1 ? data.previous : year === data.year - 2 ? data.older : [];
  const matches = rows.filter(row => row.year === year && row.month === month);
  const value = matches.length === 1 && finite(matches[0][field]) ? matches[0][field] : null;
  const origin = matches.length === 1 ? matches[0][field === 'sales' ? 'salesOrigin' : field === 'cost' ? 'costOrigin' : 'marginOrigin'] : undefined;
  return { value, comparable: true, reason: `Hoja mensual ${year}, mes ${month}. Mismos valores utilizados en Dashboard; incluye el plan guardado y las ediciones disponibles.${origin ? ' Procedencia: ' + origin : ''}` };
}
