export type SemesterSeries = ReadonlyArray<{ month: number; value: number | null | undefined }>;
export type SemesterRule =
  | { rule: 'sum' | 'opening' | 'closing' | 'days'; values: SemesterSeries }
  | { rule: 'margin'; sales: SemesterSeries; cost: SemesterSeries }
  | { rule: 'variation'; sales: SemesterSeries; reference: SemesterSeries };
export interface SemesterResult {
  value: number | null;
  status: 'available' | 'defaulted' | 'partial' | 'missing' | 'not-calculable';
  description: string;
}
export type PlanningPeriod = 1 | 2 | 'year';
export type PlanningColumn = { kind: 'month'; month: number; index: number } | { kind: 'semester'; semester: 1 | 2 } | { kind: 'year' };
export function planningColumns(months: readonly number[]): PlanningColumn[] {
  return months.flatMap((month, index): PlanningColumn[] => [
    { kind: 'month', month, index },
    ...(month === 6 ? [{ kind: 'semester' as const, semester: 1 as const }] : month === 12 ? [{ kind: 'semester' as const, semester: 2 as const }, { kind: 'year' as const }] : []),
  ]);
}
const finite = (value: number | null | undefined): value is number => value !== null && value !== undefined && Number.isFinite(value);
const point = (series: SemesterSeries, month: number) => {
  const rows = series.filter((row) => row.month === month);
  return rows.length === 1 && finite(rows[0].value) ? rows[0].value : null;
};
export function calculateSemester(spec: SemesterRule | undefined, semester: 1 | 2): SemesterResult {
  return calculatePeriod(spec, semester);
}
export function calculateAnnual(spec: SemesterRule | undefined): SemesterResult {
  return calculatePeriod(spec, 'year');
}
function calculatePeriod(spec: SemesterRule | undefined, selection: PlanningPeriod): SemesterResult {
  const annual = selection === 'year';
  const months = Array.from({ length: annual ? 12 : 6 }, (_, index) => index + (selection === 2 ? 7 : 1));
  const period = annual ? 'Total anual: enero–diciembre' : selection === 1 ? 'H1: enero–junio' : 'H2: julio–diciembre';
  const monthCount = annual ? 'doce' : 'seis';
  const closingMonth = selection === 1 ? 'junio' : 'diciembre';
  const result = (value: number | null, status: SemesterResult['status'], description: string): SemesterResult =>
    ({ value, status, description: period + '. ' + description });
  if (!spec) return result(null, 'missing', 'No hay una regla compatible para esta referencia.');
  const aggregate = (series: SemesterSeries) => {
    const values = months.map((month) => point(series, month));
    const count = values.filter(finite).length;
    return { value: count === months.length ? values.reduce<number>((sum, value) => sum + value!, 0) : null,
      count, missing: months.filter((_, index) => values[index] === null),
      duplicated: months.some(month => series.filter(row => row.month === month).length > 1) };
  };
  if (spec.rule === 'opening' || spec.rule === 'closing' || spec.rule === 'days') {
    const month = spec.rule === 'opening' ? months[0] : months[months.length - 1];
    const value = point(spec.values, month);
    if (value === null) return result(null, aggregate(spec.values).count > 0 ? 'partial' : 'missing', 'Falta el valor requerido del mes ' + month + '; no se sustituye por cero.');
    return result(value, 'available', spec.rule === 'days'
      ? (annual ? 'Días al cierre del año: ' : 'Días al cierre del semestre: ') + closingMonth + '. Reutiliza el indicador provisional mensual; no se calcula una cobertura nueva.'
      : spec.rule === 'opening' ? 'Saldo de apertura de ' + (selection === 2 ? 'julio' : 'enero') + '. No se suman stocks mensuales.'
      : 'Saldo de cierre de ' + closingMonth + '. No se suman stocks mensuales; no certifica los demás meses históricos.');
  }
  if (spec.rule === 'sum') {
    const sum = aggregate(spec.values);
    if (sum.value === null || !finite(sum.value)) return result(null, sum.count > 0 ? 'partial' : 'missing', 'Se requieren ' + monthCount + ' movimientos válidos. Meses pendientes o duplicados: ' + sum.missing.join(', ') + '.');
    return result(sum.value, 'available', 'Suma de los ' + monthCount + ' movimientos mensuales, sin redondear antes de agregar.');
  }
  if (spec.rule !== 'margin' && spec.rule !== 'variation') return result(null, 'missing', 'Regla no compatible.');
  const sales = aggregate(spec.sales);
  const denominator = aggregate(spec.rule === 'margin' ? spec.cost : spec.reference);
  const base = spec.rule === 'margin' ? sales.value : denominator.value;
  if (spec.rule === 'variation' && !sales.duplicated && !denominator.duplicated
    && (base === 0 || sales.value === null || denominator.value === null)) {
    return result(0, 'defaulted', 'Sin datos completos de venta o referencia, o referencia cero: variación 0 por criterio de Hoja mensual.');
  }
  if (base !== null && finite(base) && base <= 0) return result(null, 'not-calculable', spec.rule === 'margin'
    ? (annual ? 'Venta anual' : 'Venta semestral') + ' cero o no positiva: margen no calculable.' : (annual ? 'Referencia anual' : 'Referencia semestral') + ' cero o no positiva: variacion no calculable.');
  if (sales.value === null || denominator.value === null || !finite(sales.value) || !finite(denominator.value)) {
    return result(null, sales.count + denominator.count > 0 ? 'partial' : 'missing', 'Faltan importes comparables para los ' + monthCount + ' meses; no se agregan porcentajes ni se completan valores con cero.');
  }
  const value = spec.rule === 'margin' ? (sales.value - denominator.value) / sales.value * 100 : (sales.value / denominator.value - 1) * 100;
  if (!finite(value)) return result(null, 'not-calculable', 'El resultado no es un porcentaje finito.');
  return result(value, 'available', spec.rule === 'margin'
    ? (annual ? '(Venta anual − costo anual) / venta anual' : '(Venta semestral − costo semestral) / venta semestral') + ' × 100. Se utilizan importes agregados, no promedios de márgenes.'
    : (annual ? '(Plan anual / referencia anual − 1)' : '(Plan semestral / referencia semestral − 1)') + ' × 100. Se suman las mismas referencias mensuales de la fila.');
}
