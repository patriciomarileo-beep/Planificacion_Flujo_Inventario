import type { ScenarioMonth } from './projection-model';
import { calculateHistoricalFinancialDays as calculateFinancialDays, historicalDaysStateLabel } from './historical-days';
import type { HistoricalDaysStatus } from './historical-days';

export const PROJECTED_FINANCIAL_DAYS_NOTE = '2027: DIAS_FINAN adaptada sobre la Clase completa. Históricos: INVIERNO + VERANO. Misma metodología de cálculo; alcance de colecciones diferente. Indicadores candidatos, no certificados. Los objetivos de inventario conservan seis meses futuros / 180 y no corresponden a esta fila.';
export interface ProjectedFinancialDays {
  year: number;
  month: number;
  status: HistoricalDaysStatus;
  value: number | null;
  closing: number | null;
  cumulativeCost: number | null;
  dailyCost: number | null;
  periodDays: number;
  errors: string[];
  warnings: string[];
  description: string;
}
interface Options { scope?: string; pendingReasons?: readonly string[] }
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/** A read-only indicator over the existing scenario. It never updates balances or inventory targets. */
export function calculateProjectedFinancialDays(rows: ScenarioMonth[], year: number, month: number, options: Options = {}): ProjectedFinancialDays {
  const errors: string[] = [...(options.pendingReasons ?? [])], warnings: string[] = [];
  let closing: number | null = null, cumulativeCost: number | null = null, dailyCost: number | null = null;
  const periodDays = 30 * month;
  const format = (value: number | null) => value === null ? 'Pendiente' : new Intl.NumberFormat('es-CL', { maximumFractionDigits: 6 }).format(value);
  const result = (status: HistoricalDaysStatus, value: number | null = null): ProjectedFinancialDays => ({
    year, month, status, value, closing, cumulativeCost, dailyCost, periodDays,
    errors: [...new Set(errors)], warnings: [...new Set(warnings)],
    description: 'Días financieros estimados ' + month + '/' + year + '. '
      + 'Estimación basada en el stock final del mes y el costo acumulado desde enero, utilizando la estructura de la fórmula financiera de Patricio. '
      + 'Importes proyectados del escenario; alcance: ' + (options.scope ?? 'Marca/Clase seleccionadas') + ', sin distribución por colección. '
      + 'Stock final: ' + format(closing) + ' MM CLP. Costo acumulado enero–' + month + ': ' + format(cumulativeCost) + ' MM CLP. '
      + 'Días acumulados: ' + periodDays + '. Costo diario acumulado: ' + format(dailyCost) + ' MM CLP/día. '
      + 'Resultado: ' + (value === null ? historicalDaysStateLabel(status) : format(value) + ' días') + '. '
      + [...new Set([...errors, ...warnings])].join(' ') + ' '
      + 'Misma metodología de cálculo; alcance de colecciones diferente: históricos INVIERNO + VERANO, escenario Clase completa. '
      + 'Adaptación candidata, no certificada. Los objetivos de inventario siguen utilizando seis meses futuros / 180.',
  });
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    errors.push('Período inválido.'); return result('not-calculable');
  }
  const selected = rows.filter(row => row.year === year && row.month >= 1 && row.month <= month);
  if (selected.length === 0) {
    errors.push('Sin meses del escenario para el cierre y su acumulado.');
    return result(errors.length > 1 ? 'pending' : 'missing');
  }
  let total = 0;
  for (let current = 1; current <= month; current++) {
    const matches = selected.filter(row => row.month === current);
    if (matches.length !== 1) { errors.push(current + '/' + year + ': ' + (matches.length ? 'mes duplicado' : 'mes ausente') + '.'); continue; }
    const row = matches[0];
    if (!finite(row.cost)) errors.push(current + '/' + year + ': costo pendiente o no finito; no se sustituye por cero.');
    else {
      total += row.cost;
      if (row.cost < 0) warnings.push('Costo negativo conservado con su signo: validar devoluciones o ajustes de costo.');
    }
    if (row.missing?.length) errors.push(current + '/' + year + ': escenario incompleto (' + row.missing.join(', ') + ').');
    if (current === month) {
      if (!finite(row.closing)) errors.push(current + '/' + year + ': stock final pendiente o no finito.');
      else {
        closing = row.closing;
        if (closing < 0) warnings.push('Stock negativo: déficit financiero; los días negativos no representan una duración física del inventario.');
      }
    }
  }
  if (errors.length) return result('pending');
  cumulativeCost = total;
  dailyCost = total / periodDays;
  const value = calculateFinancialDays(closing, cumulativeCost, month);
  if (value === null) {
    errors.push('Denominador cero o resultado matemático no finito.');
    return result('not-calculable');
  }
  if (total < 0 || value < 0) warnings.push('Resultado financieramente cuestionable por signos negativos; no representa una duración física interpretable.');
  return result('available', value);
}

// Shared cell adapters keep individual, brand and closing-period states identical.
export function projectedFinancialDaysCell(indicator: ProjectedFinancialDays, testId?: string) {
  return { kind: 'value' as const, value: indicator.value, unit: 'days' as const, dayDecimals: 2 as const,
    focusable: true, testId, emptyLabel: historicalDaysStateLabel(indicator.status), provenance: indicator.description,
    negative: indicator.value !== null && indicator.value < 0,
    warning: indicator.warnings.length ? 'Revisar signos' : undefined };
}
export function projectedFinancialPeriodCells(read: (month: number) => ProjectedFinancialDays) {
  const june = projectedFinancialDaysCell(read(6)), december = projectedFinancialDaysCell(read(12));
  return {
    1: { ...june, provenance: 'Días al cierre del semestre: junio. ' + june.provenance },
    2: { ...december, provenance: 'Días al cierre del semestre: diciembre. ' + december.provenance },
    year: { ...december, provenance: 'Días al cierre del año: diciembre. ' + december.provenance },
  };
}
