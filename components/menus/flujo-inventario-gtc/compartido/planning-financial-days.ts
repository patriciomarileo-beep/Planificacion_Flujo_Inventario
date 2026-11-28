import type { ScenarioMonth } from './projection-model';

type FinancialMonth = Pick<ScenarioMonth, 'year' | 'month' | 'closing' | 'cost'>;
export const PLANNING_FINANCIAL_DAYS_FORMULA = 'Stock final proyectado / (SUM(Salidas a costo de enero al mes) / (30 × mes))';
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const format = (value: number | null) => value === null ? 'Pendiente' : new Intl.NumberFormat('es-CL', { maximumFractionDigits: 6 }).format(value);

export function calculatePlanningFinancialDays(rows: readonly FinancialMonth[], year: number, month: number) {
  const validPeriod = Number.isInteger(year) && Number.isInteger(month) && month >= 1 && month <= 12;
  const periodDays = validPeriod ? 30 * month : 0;
  const selected = rows.filter(row => row.year === year && row.month >= 1 && row.month <= month);
  const closingRows = selected.filter(row => row.month === month);
  const closing = closingRows.length === 1 && finite(closingRows[0].closing) ? closingRows[0].closing : null;
  const costs = validPeriod ? Array.from({ length: month }, (_, index) => {
    const matches = selected.filter(row => row.month === index + 1);
    return matches.length === 1 && finite(matches[0].cost) ? matches[0].cost : null;
  }) : [];
  const missingMonths = costs.flatMap((cost, index) => cost === null ? [index + 1] : []);
  const cumulativeCost = validPeriod && missingMonths.length === 0 ? costs.reduce<number>((sum, cost) => sum + cost!, 0) : null;
  const dailyCost = cumulativeCost !== null ? cumulativeCost / periodDays : null;
  const candidate = closing !== null && dailyCost !== null && dailyCost !== 0 ? closing / dailyCost : null;
  const status = !validPeriod ? 'not-calculable' : closing === null || cumulativeCost === null ? 'pending'
    : !finite(cumulativeCost) || !finite(dailyCost) || dailyCost === 0 || !finite(candidate) ? 'not-calculable' : 'available';
  const value = status === 'available' ? candidate === 0 ? 0 : candidate : null;
  const description = `${PLANNING_FINANCIAL_DAYS_FORMULA}. ${month}/${year}. `
    + `Stock final: ${format(closing)} MM CLP. Salidas acumuladas enero–${month}: ${format(cumulativeCost)} MM CLP. `
    + `Días acumulados: ${periodDays}. Costo diario: ${format(dailyCost)} MM CLP/día. `
    + (missingMonths.length ? `Costos pendientes o duplicados en los meses: ${missingMonths.join(', ')}. ` : '')
    + (closing === null ? 'Stock final pendiente o duplicado. ' : '')
    + (status === 'not-calculable' ? 'No calculable: período inválido, denominador cero o resultado no finito.' : 'Valores de la Hoja Mensual del año seleccionado, sin redondeo previo.');
  return { year, month, status, value, closing, cumulativeCost, dailyCost, periodDays, description };
}

export function planningFinancialDaysCell(indicator: ReturnType<typeof calculatePlanningFinancialDays>, testId?: string) {
  return { kind: 'value' as const, value: indicator.value, unit: 'days' as const, dayDecimals: 2 as const,
    emptyLabel: indicator.status === 'not-calculable' ? 'No calculable' : 'Pendiente',
    provenance: indicator.description, negative: indicator.value !== null && indicator.value < 0, focusable: true, testId };
}

export function planningFinancialPeriodCells(read: (month: number) => ReturnType<typeof calculatePlanningFinancialDays>) {
  const june = planningFinancialDaysCell(read(6)), december = planningFinancialDaysCell(read(12));
  return {
    1: { ...june, provenance: 'Cierre de junio; acumulado enero–junio. ' + june.provenance },
    2: { ...december, provenance: 'Cierre de diciembre; acumulado enero–diciembre. ' + december.provenance },
    year: { ...december, provenance: 'Cierre anual de diciembre; acumulado enero–diciembre. ' + december.provenance },
  };
}
