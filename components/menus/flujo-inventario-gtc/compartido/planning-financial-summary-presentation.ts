import { HISTORICAL_MEAN_RECEIPT_NOTICE } from './general-receipt-forecast';
import { formatPlanningMargin, formatPlanningMoney } from './planning-number-format';
import type { MoneyDecimals } from './planning-number-format';
import type { PlanningFinancialSummary, PlanningFinancialSummaryIndicator } from './planning-financial-summary-model';

/** Display only; the original value, precision and availability remain in the shared contract. */
export function financialSummaryValue(indicator: PlanningFinancialSummaryIndicator, decimals: MoneyDecimals): string {
  if (indicator.state !== 'available' || indicator.value === null) return indicator.state === 'loading' ? 'Cargando'
    : indicator.state === 'error' ? 'Error' : indicator.state === 'incompatible' ? 'Datos incompatibles'
      : indicator.state === 'expired' ? 'Revisión vencida' : indicator.state === 'not-calculable' ? 'No calculable' : 'Pendiente';
  const value = indicator.value, format = indicator.unit === '%' ? formatPlanningMargin : (n: number) => formatPlanningMoney(n, decimals);
  const text = format(value), zero = format(0);
  return value !== 0 && text === zero ? (value < 0 ? '≈ -' : '≈ ') + zero : text;
}
export function financialSummarySubtitle(indicator: PlanningFinancialSummaryIndicator, summary: PlanningFinancialSummary): string {
  if (summary.presentation === 'historical') {
    const c = indicator.coverage;
    return indicator.state !== 'available' ? 'Insumos compatibles pendientes'
      : (c?.state === 'complete' ? 'Período completo' : 'Acumulado parcial')
        + ' · ' + (c?.months.length ?? 0) + '/' + (c?.expectedMonths.length ?? 12) + ' meses · Hipótesis CLP';
  }
  if (indicator.state !== 'available') return indicator.state === 'loading' ? 'Consultando las fuentes del contexto'
    : indicator.state === 'pending' ? 'Información anual insuficiente' : indicator.state === 'not-calculable' ? 'Sin resultado calculable'
      : 'Consulta el motivo en Procedencia';
  if (indicator.id === 'sales') return summary.level === 'general' ? 'Escenario comercial ' + summary.period.year : 'Histórico + proyección comercial';
  if (indicator.id === 'margin') return summary.level === 'general' ? 'Margen contable del escenario' : 'Margen comercial del escenario';
  if (indicator.id === 'closing') return 'Cierre proyectado';
  if (summary.level !== 'general') return 'Histórico atribuido + asignación';
  return indicator.provenance.some(p => p.includes(HISTORICAL_MEAN_RECEIPT_NOTICE)) ? 'Histórico + estimación' : 'Ingresos anuales del escenario';
}
