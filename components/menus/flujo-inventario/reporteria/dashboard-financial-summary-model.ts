import { calculatePlanningFinancialDays } from '../compartido/planning-financial-days';
import type { PlanningChartMonth } from '../compartido/planning-chart-model';

export type FinancialSummaryMonth = Pick<PlanningChartMonth, 'year' | 'month' | 'closing' | 'cost'>;
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
export function buildDashboardFinancialSummary({ year, current, previous, older }: {
  year: number; current: readonly FinancialSummaryMonth[]; previous: readonly FinancialSummaryMonth[]; older: readonly FinancialSummaryMonth[];
}) {
  const years = [year - 2, year - 1, year];
  const series = [older, previous, current].map((rows, index) => Array.from({ length: 12 }, (_, month) =>
    calculatePlanningFinancialDays(rows, years[index], month + 1).value));
  const average = (values: Array<number | null>) => {
    const available = values.filter(finite), value = available.length ? available.reduce((sum, item) => sum + item, 0) / available.length : null;
    return { value: finite(value) ? value : null, count: available.length, expected: values.length };
  };
  const rotation = (value: number | null) => value !== null && value !== 0 && finite(365 / value) ? 365 / value : null;
  const periods = [{ label: 'Inv.', start: 0, end: 6 }, { label: 'Ver.', start: 6, end: 12 }, { label: 'Anual', start: 0, end: 12 }];
  const rows = periods.map(period => {
    const averages = series.map(values => average(values.slice(period.start, period.end)));
    return { label: period.label, unit: 'days' as 'days' | 'turnover',
      values: [...averages.map(item => item.value), ...series.map(values => values[period.end - 1])],
      completeness: [...averages.map(item => ({ count: item.count, expected: item.expected })), ...series.map(() => ({ count: 1, expected: 1 }))] };
  });
  rows.push({ label: 'Rotación', unit: 'turnover', values: rows[2].values.map(rotation), completeness: rows[2].completeness });
  return { years, rows };
}
