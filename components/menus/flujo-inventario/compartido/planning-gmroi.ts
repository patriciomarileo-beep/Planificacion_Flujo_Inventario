import { accountingMarginMonthOrigin } from '../../../../lib/menus/flujo-inventario/planificacion/inventory-accounting-margin';
import type { AccountingMarginResponse } from '../../../../lib/menus/flujo-inventario/planificacion/inventory-accounting-margin';
import type { ScenarioMonth } from './projection-model';

type GmroiMonth = Pick<ScenarioMonth, 'year' | 'month' | 'sales' | 'closing'>;
export const PLANNING_GMROI_FORMULA = '((SUM(Margen contable en MM CLP, enero–mes) / mes) × 12) / (SUM(Stock final proyectado, enero–mes) / mes)';
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const format = (value: number | null) => value === null ? 'Pendiente' : new Intl.NumberFormat('es-CL', { maximumFractionDigits: 6 }).format(value);

export function calculatePlanningGmroi(rows: readonly GmroiMonth[], accountingMargin: AccountingMarginResponse | null, year: number, month: number) {
  const validPeriod = Number.isInteger(year) && Number.isInteger(month) && month >= 1 && month <= 12;
  const source = accountingMargin?.year === year && accountingMargin.scenario === `${year}E` ? accountingMargin : null;
  const months = validPeriod ? Array.from({ length: month }, (_, index) => {
    const month = index + 1;
    const matches = rows.filter(row => row.year === year && row.month === month);
    const amounts = source?.months.filter(row => row.month === month) ?? [];
    const row = matches.length === 1 ? matches[0] : undefined;
    const amount = amounts.length === 1 && finite(amounts[0].value) ? amounts[0].value : null;
    const sales = finite(row?.sales) ? row.sales : null;
    const closing = finite(row?.closing) ? row.closing : null;
    // Sales × (accounting amount / sales) equals the accounting amount. Use
    // that amount directly so a zero-sale month retains its accounting adjustments.
    const profit = sales !== null ? amount : null;
    return { month, sales, amount, closing, profit };
  }) : [];
  const missingMonths = months.filter(row => row.sales === null || row.amount === null || row.closing === null).map(row => row.month);
  const cumulativeMargin = validPeriod && months.every(row => row.profit !== null)
    ? months.reduce((sum, row) => sum + row.profit!, 0) : null;
  const cumulativeStock = validPeriod && months.every(row => row.closing !== null)
    ? months.reduce((sum, row) => sum + row.closing!, 0) : null;
  const annualizedMargin = cumulativeMargin !== null ? cumulativeMargin / month * 12 : null;
  const averageStock = cumulativeStock !== null ? cumulativeStock / month : null;
  const candidate = annualizedMargin !== null && averageStock !== null && averageStock !== 0 ? annualizedMargin / averageStock : null;
  const status = !validPeriod ? 'not-calculable' : missingMonths.length > 0 ? 'pending'
    : !finite(annualizedMargin) || !finite(averageStock) || averageStock === 0 || !finite(candidate) ? 'not-calculable' : 'available';
  const value = status === 'available' ? candidate === 0 ? 0 : candidate : null;
  const origins = source ? [...new Set(source.months.filter(point => point.month >= 1 && point.month <= month && point.value !== null)
    .map(point => accountingMarginMonthOrigin(point, year, source.executionDate)))].join(' ') : '';
  const description = `${PLANNING_GMROI_FORMULA}. Acumulado enero–${month} de ${year}; ${month} meses calendario. `
    + `Margen contable acumulado: ${format(cumulativeMargin)} MM CLP. Margen anualizado: ${format(annualizedMargin)} MM CLP. `
    + `Stock final acumulado: ${format(cumulativeStock)} MM CLP. Stock final promedio: ${format(averageStock)} MM CLP. `
    + (source ? `Margen Contable de Toolbox; prioridad REAL, luego ${year}FR y finalmente ${year}_E por mes. ${origins} ` : 'Margen Contable pendiente para el año seleccionado. ')
    + (missingMonths.length ? `Datos pendientes o duplicados en los meses: ${missingMonths.join(', ')}. ` : '')
    + (status === 'not-calculable' ? 'No calculable: período inválido, stock promedio cero o resultado no finito. ' : '')
    + (months.some(row => row.sales === 0) ? 'Los meses con venta cero conservan su importe contable, incluidos los ceros y los ajustes con signo. ' : '')
    + 'Se acumula el importe contable de cada mes, equivalente a Venta × Margen Contable % / 100 cuando la venta es distinta de cero, sin promediar porcentajes ni redondear antes del cálculo. Resultado en veces.';
  return { year, month, status, value, cumulativeMargin, cumulativeStock, annualizedMargin, averageStock, description };
}

export function planningGmroiCell(indicator: ReturnType<typeof calculatePlanningGmroi>) {
  return { kind: 'value' as const, value: indicator.value, unit: 'ratio' as const,
    emptyLabel: indicator.status === 'not-calculable' ? '—' : 'Pendiente',
    provenance: indicator.description, negative: indicator.value !== null && indicator.value < 0 };
}

export function planningGmroiPeriodCells(read: (month: number) => ReturnType<typeof calculatePlanningGmroi>) {
  const june = planningGmroiCell(read(6)), december = planningGmroiCell(read(12));
  return {
    1: { ...june, provenance: 'GMROI al cierre de junio; acumulado enero–junio. ' + june.provenance },
    2: { ...december, provenance: 'GMROI al cierre de diciembre; acumulado enero–diciembre. ' + december.provenance },
    year: { ...december, provenance: 'GMROI al cierre anual de diciembre; acumulado enero–diciembre. ' + december.provenance },
  };
}
