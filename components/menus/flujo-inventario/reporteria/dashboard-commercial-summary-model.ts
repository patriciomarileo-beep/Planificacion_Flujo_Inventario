import type { CommercialMonth } from '../compartido/monthly-sheet-commercial-data';
export type { CommercialMonth } from '../compartido/monthly-sheet-commercial-data';
export { monthlySheetBudgetMonths as dashboardBudgetCommercialMonths } from '../compartido/monthly-sheet-commercial-data';
export interface CommercialSummaryRow {
  id: string;
  label: string;
  unit: 'money' | 'margin';
  values: Array<number | null>;
}
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

export function buildDashboardCommercialSummary({ year, current, previous, older, budget, cutoffMonth, winterMonths, summerMonths }: {
  year: number; current: readonly CommercialMonth[]; previous: readonly CommercialMonth[];
  older: readonly CommercialMonth[]; budget: readonly CommercialMonth[]; cutoffMonth: number;
  winterMonths: readonly number[]; summerMonths: readonly number[];
}) {
  if (!Number.isInteger(cutoffMonth) || cutoffMonth < 0 || cutoffMonth > 12) throw new RangeError('Mes de corte inválido.');
  const series = [current, previous, budget, older];
  const years = [year, year - 1, year, year - 2];
  const calendar = Array.from({ length: 12 }, (_, index) => index + 1);
  const sum = (rows: readonly CommercialMonth[], targetYear: number, months: readonly number[]) => {
    const values = months.map(month => {
      const matches = rows.filter(row => row.year === targetYear && row.month === month);
      return matches.length === 1 && finite(matches[0].sales) ? matches[0].sales : null;
    });
    if (values.some(value => value === null)) return null;
    const total = values.reduce<number>((result, value) => result + value!, 0);
    return finite(total) ? total : null;
  };
  const variation = (amount: number | null, base: number | null) => {
    const value = amount !== null && base !== null && base !== 0 ? (amount / base - 1) * 100 : null;
    return finite(value) ? value : null;
  };
  const salesRow = (id: string, label: string, values: Array<number | null>): CommercialSummaryRow =>
    ({ id, label, unit: 'money', values: [...values,
      variation(values[0], values[1]), variation(values[0], values[2]), variation(values[1], values[3])] });
  const salesTotals = (months: readonly number[]) => series.map((rows, index) => sum(rows, years[index], months));
  const annualSales = salesTotals(calendar), ytdSales = salesTotals(calendar.slice(0, cutoffMonth));
  // Rockford Q7:T7: annual sales minus YTD, with neither amount rounded first.
  const ytgSales = annualSales.map((total, index) => total !== null && ytdSales[index] !== null
    && finite(total - ytdSales[index]!) ? total - ytdSales[index]! : null);
  const margins = series.map((rows, index) => {
    // Rockford Q58/S58/W58/U58: SUMPRODUCT(monthly margin %, monthly sales) / annual sales.
    const products = calendar.map(month => {
      const matches = rows.filter(row => row.year === years[index] && row.month === month);
      if (matches.length !== 1 || !finite(matches[0].sales)) return null;
      if (matches[0].sales === 0) return 0;
      return finite(matches[0].margin) ? matches[0].margin * matches[0].sales : null;
    });
    const numerator = products.every(finite) ? products.reduce((total, product) => total + product, 0) : null;
    const sales = annualSales[index];
    const value = numerator !== null && sales !== null && sales !== 0 ? numerator / sales : null;
    return finite(value) ? value : null;
  });
  return {
    annual: [salesRow('annual-sales', 'Venta', annualSales),
      { id: 'annual-margin', label: 'Margen', unit: 'margin' as const, values: [...margins, null, null, null] }],
    progress: [salesRow('ytd', 'YTD', ytdSales), salesRow('ytg', 'YTG', ytgSales)],
    seasons: [salesRow('winter', 'Inv.', salesTotals(winterMonths)), salesRow('summer', 'Ver.', salesTotals(summerMonths))],
  };
}
