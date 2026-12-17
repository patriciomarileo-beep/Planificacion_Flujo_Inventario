import type { ScenarioMonth } from './projection-model';

type FinancialMonth = Pick<ScenarioMonth, 'year' | 'month' | 'closing' | 'cost'>;
export const PLANNING_FINANCIAL_DAYS_FORMULA = 'Stock final proyectado / (SUM(Salidas a costo de enero al mes) / (30 × mes))';
export const PLANNING_FINANCIAL_DAYS_RECEIPTS_FORMULA = 'Días objetivo × costo diario acumulado − stock inicial − ajustes + salidas a costo';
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
  const duplicated = selected.some(row => selected.filter(other => other.month === row.month).length > 1);
  const zeroDefault = validPeriod && !duplicated && (closing === null || cumulativeCost === null || dailyCost === 0);
  const status = !validPeriod ? 'not-calculable' : zeroDefault ? 'defaulted' : closing === null || cumulativeCost === null ? 'pending'
    : !finite(cumulativeCost) || !finite(dailyCost) || dailyCost === 0 || !finite(candidate) ? 'not-calculable' : 'available';
  const value = zeroDefault ? 0 : status === 'available' ? candidate === 0 ? 0 : candidate : null;
  const description = `${PLANNING_FINANCIAL_DAYS_FORMULA}. ${month}/${year}. `
    + `Stock final: ${format(closing)} MM CLP. Salidas acumuladas enero–${month}: ${format(cumulativeCost)} MM CLP. `
    + `Días acumulados: ${periodDays}. Costo diario: ${format(dailyCost)} MM CLP/día. `
    + (missingMonths.length ? `Costos pendientes o duplicados en los meses: ${missingMonths.join(', ')}. ` : '')
    + (closing === null ? 'Stock final pendiente o duplicado. ' : '')
    + (zeroDefault ? 'Sin datos suficientes o costo diario cero: se considera 0 por criterio de Hoja mensual.'
      : status === 'not-calculable' ? 'No calculable: período inválido, denominador cero o resultado no finito.' : 'Valores de la Hoja Mensual del año seleccionado, sin redondeo previo.');
  return { year, month, status, value, closing, cumulativeCost, dailyCost, periodDays, description };
}

// Presentation policy only: source-only views cannot present legacy defaults as observed zeroes.
export function planningFinancialDaysAvailability(indicator: ReturnType<typeof calculatePlanningFinancialDays>, missingAsZero = true) {
  if (missingAsZero || indicator.status !== 'defaulted') return indicator;
  return { ...indicator, status: 'pending', value: null,
    description: indicator.description.replace('Sin datos suficientes o costo diario cero: se considera 0 por criterio de Hoja mensual.',
      'Datos originales: insumos incompletos o denominador cero; indicador pendiente, no cero observado.') };
}

type ReceiptTargetMonth = FinancialMonth & Pick<ScenarioMonth, 'opening' | 'adjustments' | 'readOnly'>;
export function calculatePlanningReceiptsFromFinancialDays(rows: readonly ReceiptTargetMonth[], year: number, month: number, targetDays: number | null) {
  const indicator = calculatePlanningFinancialDays(rows, year, month);
  const matches = rows.filter(row => row.year === year && row.month === month);
  const row = matches.length === 1 ? matches[0] : undefined;
  const dailyCost = indicator.dailyCost;
  const unavailable = !row ? 'No hay un único registro para el mes seleccionado.'
    : row.readOnly ? 'Este mes es de solo lectura.'
    : !finite(row.opening) || !finite(row.adjustments) || !finite(row.cost) ? 'Completa el stock inicial, los ajustes y las salidas a costo del mes.'
    : !finite(dailyCost) || dailyCost <= 0 ? 'Se requiere un costo diario acumulado positivo y los costos de todos los meses desde enero.' : null;
  if (unavailable) return { canEdit: false, receipts: null, targetClosing: null, minimumDays: null, error: unavailable };
  const minimumDays = Math.max(0, (row!.opening! + row!.adjustments! - row!.cost!) / dailyCost!);
  if (!finite(targetDays) || targetDays < 0) return { canEdit: true, receipts: null, targetClosing: null, minimumDays,
    error: 'Ingresa un objetivo de días válido, mayor o igual a cero.' };
  const targetClosing = targetDays * dailyCost!;
  const candidate = targetClosing - row!.opening! - row!.adjustments! + row!.cost!;
  if (!finite(targetClosing) || !finite(candidate)) return { canEdit: true, receipts: null, targetClosing: null, minimumDays,
    error: 'El objetivo está fuera del rango calculable.' };
  const tolerance = Number.EPSILON * 8 * Math.max(1, Math.abs(targetClosing), Math.abs(row!.opening!), Math.abs(row!.adjustments!), Math.abs(row!.cost!));
  const receipts = Math.abs(candidate) <= tolerance ? 0 : candidate;
  if (receipts < 0) return { canEdit: true, receipts: null, targetClosing, minimumDays,
    error: `El objetivo requiere ingresos negativos (${format(receipts)} MM CLP). El mínimo para este mes es ${format(minimumDays)} días, con ingresos cero.` };
  return { canEdit: true, receipts, targetClosing, minimumDays, error: null };
}

export function planningFinancialDaysCell(indicator: ReturnType<typeof calculatePlanningFinancialDays>, testId?: string) {
  return { kind: 'value' as const, value: indicator.value, unit: 'days' as const, dayDecimals: 0 as const,
    emptyLabel: indicator.status === 'not-calculable' ? 'No calculable' : 'Pendiente',
    provenance: indicator.description, negative: indicator.value !== null && indicator.value < 0, focusable: true, testId };
}

export function planningFinancialPeriodCells(read: (month: number) => ReturnType<typeof calculatePlanningFinancialDays>) {
  const months = Array.from({ length: 12 }, (_, index) => read(index + 1));
  const averageCell = (start: number, end: number, label: string) => {
    const selected = months.slice(start - 1, end);
    const unavailable = selected.filter(indicator => !finite(indicator.value));
    const average = unavailable.length === 0
      ? selected.reduce((sum, indicator) => sum + indicator.value!, 0) / selected.length : null;
    const value = finite(average) ? average : null;
    const notCalculable = selected.some(indicator => indicator.status === 'not-calculable')
      || (unavailable.length === 0 && value === null);
    const details = selected.filter(indicator => indicator.status !== 'available').map(indicator => indicator.description);
    return { kind: 'value' as const, value, unit: 'days' as const, dayDecimals: 0 as const,
      emptyLabel: notCalculable ? 'No calculable' : 'Pendiente',
      provenance: `${label}. Promedio aritmético de Días Financieros: suma de los ${selected.length} valores mensuales / ${selected.length}, sin redondeo previo. `
        + 'Los valores mensuales considerados 0 por criterio de la hoja se incluyen en el promedio. '
        + (unavailable.length ? `Se requieren todos los meses del período. Meses pendientes o no calculables: ${unavailable.map(indicator => indicator.month).join(', ')}. ` : '')
        + details.join(' '),
      negative: value !== null && value < 0, focusable: true };
  };
  return {
    1: averageCell(1, 6, 'H1: enero–junio'),
    2: averageCell(7, 12, 'H2: julio–diciembre'),
    year: averageCell(1, 12, 'Total anual: enero–diciembre'),
  };
}
