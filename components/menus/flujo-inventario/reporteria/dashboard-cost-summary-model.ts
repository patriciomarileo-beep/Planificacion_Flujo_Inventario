import type { ToolboxSalesResponse } from '@/lib/menus/flujo-inventario/compartido/flujo-inventario-sales';

interface CostMonth { year: number; month: number; cost: number | null }
export interface CostSummaryRow {
  label: string;
  month?: number;
  values: Array<number | null>;
}

const finite = (value: number | null | undefined): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;

export function dashboardBudgetCosts(response: ToolboxSalesResponse | null, year: number): CostMonth[] {
  const scenarios = response?.year === year ? response.scenarios.filter(item => item.scenario === `${year}_E`) : [];
  return Array.from({ length: 12 }, (_, index) => {
    const month = index + 1;
    const matches = scenarios.length === 1 ? scenarios[0].months.filter(item => item.month === month) : [];
    const row = matches.length === 1 ? matches[0] : undefined;
    const cost = row && row.records > 0 && row.nullCostRecords === 0 ? finite(row.cost) : null;
    return { year, month, cost: cost === null ? null : cost === 0 ? 0 : -cost };
  });
}

// Every requested month must be present once. Missing values never become partial totals.
function sum(values: Array<number | null>): number | null {
  if (values.some(value => value === null)) return null;
  return finite(values.reduce<number>((total, value) => total + value!, 0));
}

export function buildDashboardCostSummary({ year, current, previous, older, budget }: {
  year: number; current: readonly CostMonth[]; previous: readonly CostMonth[];
  older: readonly CostMonth[]; budget: readonly CostMonth[];
}) {
  const calendar = (rows: readonly CostMonth[], targetYear: number) => Array.from({ length: 12 }, (_, index) => {
    const matches = rows.filter(row => row.year === targetYear && row.month === index + 1);
    return matches.length === 1 ? finite(matches[0].cost) : null;
  });
  const series = [calendar(current, year), calendar(previous, year - 1), calendar(budget, year), calendar(older, year - 2)];
  const subtract = (left: number | null, right: number | null) =>
    left === null || right === null ? null : finite(left - right);
  const differences = [
    series[0].map((value, index) => subtract(value, series[1][index])),
    series[0].map((value, index) => subtract(value, series[2][index])),
    series[1].map((value, index) => subtract(value, series[3][index])),
  ];
  const row = (label: string, start: number, end: number): CostSummaryRow => ({ label,
    values: [...series.map(values => sum(values.slice(start, end))),
      ...differences.flatMap(values => [sum(values.slice(start, end)), sum(values.slice(0, end))])],
  });
  return {
    months: Array.from({ length: 12 }, (_, index) => ({ ...row(String(index + 1), index, index + 1), month: index + 1 })),
    annual: row('Total año', 0, 12),
    quarters: Array.from({ length: 4 }, (_, index) => row(`Q${index + 1}`, index * 3, (index + 1) * 3)),
  };
}
