import { formatPlanningPercent } from './planning-number-format';
import type { CommercialComparisonAmount, IntermediateSalesComparison } from './intermediate-sales-comparison';

const months = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
const money = new Intl.NumberFormat('es-CL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const smallMoney = new Intl.NumberFormat('es-CL', { minimumFractionDigits: 2, maximumFractionDigits: 9 });
export interface SalesComparisonLine { key: string; label: string; text: string; value: number | null }
export interface SalesComparisonPresentation { name: string; period: string; currentYear: number; referenceYear: number | null; title: string; unitLabel: string; lines: SalesComparisonLine[]; source: string; notices: string[]; text: string }

/** Formatting only. Nonzero amounts never become a displayed zero, regardless of table precision. */
export function formatCommercialComparisonMoney(value: number): string {
  if (value === 0) return money.format(0);
  if (Math.abs(value) >= 0.005) return money.format(value);
  if (Math.abs(value) >= 0.0000000005) return smallMoney.format(value);
  return value.toExponential(2).replace('.', ',');
}
function amountText(amount: CommercialComparisonAmount): string {
  if (amount.value !== null) return formatCommercialComparisonMoney(amount.value) + ' MM CLP';
  return amount.state === 'absent' ? 'Sin referencia registrada' : amount.state === 'invalid' ? 'Pendiente: controles incompatibles'
    : amount.state === 'incomplete' ? 'Pendiente: información incompleta' : 'Pendiente: no evaluado';
}

/** All amounts and percentages come from F.5.8B. Provenance is only summarized for reading, never parsed for numbers. */
export function typeAnalysisSalesPresentation(comparison: IntermediateSalesComparison, name: string): SalesComparisonPresentation {
  const c = comparison, annual = c.period.kind === 'period';
  const period = c.period.kind === 'month' ? months[c.period.month - 1] : c.period.period === 'year' ? 'Total anual' : 'H' + c.period.period;
  const referenceYear = c.referenceYear ?? 'no disponible';
  const evidence = c.visibleSales.provenance;
  const actual = !annual && evidence.includes('REAL agregado');
  const forecast = !annual && evidence.includes('FORECAST');
  const observed = !annual && evidence.includes('Importe comercial observado');
  const currentLabel = annual ? 'Venta comparable acumulada ' + c.currentYear
    : actual ? 'Venta estimada GT ' + c.currentYear : forecast ? 'Venta proyectada GT ' + c.currentYear
      : observed ? 'Venta registrada GT ' + c.currentYear : 'Venta comparable ' + c.currentYear;
  const lines: SalesComparisonLine[] = [
    { key: 'reference', label: 'Venta histórica ' + referenceYear, text: amountText(c.referenceSales), value: c.referenceSales.value },
    { key: 'current', label: currentLabel, text: amountText(c.comparableSales), value: c.comparableSales.value },
    { key: 'difference', label: 'Diferencia comparable', text: amountText(c.difference), value: c.difference.value },
    { key: 'variation', label: 'Variación', text: c.variation.value === null
      ? c.variation.availability === 'not-calculable' ? 'No calculable' : 'Pendiente' : formatPlanningPercent(c.variation.value) + ' %', value: c.variation.value },
  ];
  if (c.universe.same !== true) lines.unshift({ key: 'visible', label: 'Venta visible ' + c.currentYear, text: amountText(c.visibleSales), value: c.visibleSales.value });
  const source = annual ? 'Acumulado de importes comparables por mes. Histórico GT y atribuciones estimadas conservan su procedencia; no se promedian porcentajes.'
    : actual ? 'REAL comercial agregado; desglose GT estimado. Referencia: histórico GT ' + referenceYear + '.'
      : forecast ? 'Estimación GT desde FORECAST ' + c.currentYear + ' frente a referencia histórica GT ' + referenceYear + '.'
        : observed ? 'Venta GT registrada frente al histórico GT ' + referenceYear + '.'
          : 'Comparación con el histórico GT ' + referenceYear + '; se conserva la procedencia del escenario en el detalle.';
  const notices: string[] = [];
  if (c.referenceEvaluation === 'absent') notices.push('Sin registros de referencia compatibles de ' + referenceYear + '. No se sustituye por otro año.');
  else if (c.referenceEvaluation === 'not-evaluated') notices.push('Referencia no evaluada por falta de insumos compatibles; no significa referencia ausente.');
  else if (c.referenceEvaluation === 'invalid') notices.push('Referencia pendiente por controles inválidos o registros duplicados; no se deduplica ni se completa con cero.');
  else if (c.referenceEvaluation === 'incomplete') {
    const missing = c.referenceEvaluationByMonth.filter(p => p.state !== 'available').map(p => months[p.month - 1]);
    notices.push('Acumulado pendiente o incompleto: existen meses sin comparación validada.' + (missing.length ? ' Meses: ' + missing.join(', ') + '.' : ''));
  }
  if (c.visibleSales.value === null) notices.push('Venta visible actual pendiente.');
  if (c.comparisonValidated && c.universe.same === false) notices.push('La venta visible incluye un universo diferente. La diferencia y la variación utilizan únicamente los miembros comparables.');
  if (c.partial) notices.push('Comparación parcial; no representa todos los Tipos o meses. Los miembros incluidos se conservan en el detalle.');
  if (c.comparisonValidated && c.variation.value === null) notices.push(c.referenceSales.value === 0 ? 'Referencia cero respaldada: variación no calculable.'
    : c.referenceSales.value! < 0 ? 'Referencia negativa conservada: variación no calculable.'
      : c.comparableSales.value! < 0 ? 'Venta actual negativa conservada: variación no calculable.' : 'Variación no calculable según el contrato vigente.');
  if (c.warnings.some(w => w.includes('registros repetidos'))) notices.push('Advertencia de calidad: período con registros repetidos. Se conservan los importes originales.');
  const title = name + ' — ' + period + ' ' + c.currentYear;
  const unitLabel = 'Importes en MM CLP.';
  const text = [title, unitLabel, ...lines.map(line => line.label + ': ' + line.text), 'Procedencia: ' + source, ...notices].join('\n');
  return { name, period, currentYear: c.currentYear, referenceYear: c.referenceYear, title, unitLabel, lines, source, notices, text };
}
