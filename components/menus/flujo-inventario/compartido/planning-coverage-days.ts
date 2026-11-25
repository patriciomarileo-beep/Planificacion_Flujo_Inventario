import type { ScenarioMonth } from './projection-model';

type CoverageMonth = Pick<ScenarioMonth, 'year' | 'month' | 'closing' | 'cost'>;
export const PLANNING_COVERAGE_DAYS_FORMULA = 'Stock final proyectado / (SUM(Salidas a costo de los 12 meses siguientes) / 360)';
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const format = (value: number | null) => value === null ? 'Pendiente' : new Intl.NumberFormat('es-CL', { maximumFractionDigits: 6 }).format(value);

export function calculatePlanningCoverageDays(rows: readonly CoverageMonth[], year: number, month: number) {
  const validPeriod = Number.isInteger(year) && Number.isInteger(month) && month >= 1 && month <= 12;
  const closingRows = rows.filter(row => row.year === year && row.month === month);
  const closing = closingRows.length === 1 && finite(closingRows[0].closing) ? closingRows[0].closing : null;
  const futureMonths = validPeriod ? Array.from({ length: 12 }, (_, offset) => {
    const index = year * 12 + month + offset;
    const futureYear = Math.floor(index / 12), futureMonth = index % 12 + 1;
    const matches = rows.filter(row => row.year === futureYear && row.month === futureMonth);
    return { year: futureYear, month: futureMonth, cost: matches.length === 1 && finite(matches[0].cost) ? matches[0].cost : null };
  }) : [];
  const missingMonths = futureMonths.filter(row => row.cost === null).map(row => `${row.month}/${row.year}`);
  const futureCost = validPeriod && missingMonths.length === 0 ? futureMonths.reduce((sum, row) => sum + row.cost!, 0) : null;
  const dailyCost = futureCost !== null ? futureCost / 360 : null;
  const candidate = closing !== null && dailyCost !== null && dailyCost !== 0 ? closing / dailyCost : null;
  const status = !validPeriod ? 'not-calculable' : closing === null || futureCost === null ? 'pending'
    : !finite(futureCost) || !finite(dailyCost) || dailyCost === 0 || !finite(candidate) ? 'not-calculable' : 'available';
  const value = status === 'available' ? candidate === 0 ? 0 : candidate : null;
  const range = validPeriod ? `${futureMonths[0].month}/${futureMonths[0].year} a ${futureMonths[11].month}/${futureMonths[11].year}` : 'Período inválido';
  const description = `${PLANNING_COVERAGE_DAYS_FORMULA}. ${month}/${year}. Ventana: ${range}. `
    + `Stock final: ${format(closing)} MM CLP. Salidas de los 12 meses siguientes: ${format(futureCost)} MM CLP. `
    + `Costo diario: ${format(dailyCost)} MM CLP/día. `
    + (missingMonths.length ? `Costos pendientes o duplicados: ${missingMonths.join(', ')}. ` : '')
    + (closing === null ? 'Stock final pendiente o duplicado. ' : '')
    + (status === 'not-calculable' ? 'No calculable: período inválido, denominador cero o resultado no finito.' : 'Sin incluir el mes actual ni redondear los importes antes del cálculo.');
  return { year, month, status, value, closing, futureCost, dailyCost, description };
}

export function planningCoverageDaysCell(indicator: ReturnType<typeof calculatePlanningCoverageDays>, testId?: string) {
  return { kind: 'value' as const, value: indicator.value, unit: 'days' as const, dayDecimals: 0 as const,
    emptyLabel: indicator.status === 'not-calculable' ? 'No calculable' : '0',
    provenance: indicator.description + (indicator.status === 'pending' ? ' Se muestra 0 solo para visualización; el cálculo permanece pendiente.' : ''),
    negative: indicator.value !== null && indicator.value < 0, focusable: true, testId };
}

export function planningCoveragePeriodCells(read: (month: number) => ReturnType<typeof calculatePlanningCoverageDays>) {
  const june = planningCoverageDaysCell(read(6)), december = planningCoverageDaysCell(read(12));
  return {
    1: { ...june, provenance: 'Cobertura al cierre de junio. ' + june.provenance },
    2: { ...december, provenance: 'Cobertura al cierre de diciembre. ' + december.provenance },
    year: { ...december, provenance: 'Cobertura al cierre anual de diciembre. ' + december.provenance },
  };
}
