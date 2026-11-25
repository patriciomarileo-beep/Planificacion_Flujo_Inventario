'use client';

import { planningChartMonths } from './planning-chart-model';
import type { PlanningChartMonth } from './planning-chart-model';
import { calculatePlanningFinancialDays } from './planning-financial-days';
import { MonthlyComparisonChart, StockComparisonChart } from './stock-comparison-chart';
import styles from './flujo-inventario.module.css';

type FinancialMonth = Pick<PlanningChartMonth, 'year' | 'month' | 'closing' | 'cost'>;

export function PlanningCharts({ rows, year, previousRows = [], previousFinancialRows = previousRows }: {
  rows: readonly PlanningChartMonth[]; year: number; previousRows?: readonly PlanningChartMonth[];
  previousFinancialRows?: readonly FinancialMonth[];
}) {
  const calendar = planningChartMonths(rows, year);
  const financialDays = calendar.map(row => ({ month: row.month, value: calculatePlanningFinancialDays(calendar, year, row.month).value }));
  const previousDays = calendar.map(row => ({ month: row.month, value: calculatePlanningFinancialDays(previousFinancialRows, year - 1, row.month).value }));
  return <div className={styles.planningChartsGrid}>
    <StockComparisonChart key={`stock-${year}`} rows={calendar} previousRows={planningChartMonths(previousRows, year - 1)} year={year} />
    <MonthlyComparisonChart key={`financial-days-${year}`} rows={financialDays} previousRows={previousDays} year={year} kind="financial-days" />
  </div>;
}
